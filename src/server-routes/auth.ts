import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { hashPassword, loadStore, saveStore, verifyPassword, type StoredUser } from '../../server-store.ts';
import type { AuthenticatedRequest, RequireAuth, SessionPayload } from './route-types.ts';

interface AuthRouterDependencies {
  requireAuth: RequireAuth;
  getEnvAdminCredentials: () => { username: string; password: string } | null;
  getGoogleClientId: () => string;
  signSessionToken: (payload: Omit<SessionPayload, 'exp'>) => string;
  timingSafeTextEqual: (a: string, b: string) => boolean;
  isCyberPanelHost: () => boolean;
  isRcloneRemoteReady: () => Promise<boolean>;
}

const AUTH_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_AUTH_FAILURES_PER_IP = 30;
const MAX_AUTH_FAILURES_PER_IDENTITY = 5;
const MAX_AUTH_RATE_LIMIT_KEYS = 10000;

function createAuthRateLimiter() {
  const failures = new Map<string, number[]>();
  const keySecret = crypto.randomBytes(32);
  let lastPrunedAt = 0;
  const keyFor = (value: string) =>
    crypto.createHmac('sha256', keySecret).update(value).digest('hex');

  const prune = (now: number) => {
    for (const [key, timestamps] of failures) {
      const current = timestamps.filter((timestamp) => now - timestamp < AUTH_FAILURE_WINDOW_MS);
      if (current.length) failures.set(key, current);
      else failures.delete(key);
    }
  };

  const recordFailure = (key: string, now: number) => {
    let timestamps = failures.get(key);
    if (!timestamps) {
      if (failures.size >= MAX_AUTH_RATE_LIMIT_KEYS) {
        const oldestKey = failures.keys().next().value;
        if (oldestKey) failures.delete(oldestKey);
      }
      timestamps = [];
      failures.set(key, timestamps);
    }
    timestamps.push(now);
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (now - lastPrunedAt >= 60_000) {
      prune(now);
      lastPrunedAt = now;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const identity = typeof req.body?.username === 'string'
      ? req.body.username.trim().toLowerCase().slice(0, 128)
      : '';
    const ipKey = `ip:${keyFor(ip)}`;
    const identityKey = identity ? `identity:${keyFor(`${ip}\0${identity}`)}` : '';
    const ipFailures = failures.get(ipKey) || [];
    const identityFailures = identityKey ? failures.get(identityKey) || [] : [];
    const retryAt = Math.max(
      ipFailures.length >= MAX_AUTH_FAILURES_PER_IP
        ? ipFailures[0] + AUTH_FAILURE_WINDOW_MS
        : now,
      identityFailures.length >= MAX_AUTH_FAILURES_PER_IDENTITY
        ? identityFailures[0] + AUTH_FAILURE_WINDOW_MS
        : now
    );
    if (retryAt > now) {
      res.setHeader('Retry-After', String(Math.ceil((retryAt - now) / 1000)));
      res.status(429).json({ error: 'Terlalu banyak percobaan masuk. Coba lagi setelah beberapa menit.' });
      return;
    }

    res.once('finish', () => {
      if (res.statusCode === 401 || res.statusCode === 403) {
        recordFailure(ipKey, Date.now());
        if (identityKey) recordFailure(identityKey, Date.now());
      } else if (res.statusCode >= 200 && res.statusCode < 300 && identityKey) {
        failures.delete(identityKey);
      }
    });
    next();
  };
}

function createSession(
  user: StoredUser,
  authMethod: 'local' | 'google',
  signSessionToken: AuthRouterDependencies['signSessionToken']
) {
  const sub = authMethod === 'google'
    ? `google:${user.googleAccount?.subject || user.id}`
    : `local:${user.username}`;
  const token = signSessionToken({
    sub,
    userId: user.id,
    authMethod,
    displayName: user.displayName,
    email: user.googleAccount?.email || undefined,
    role: user.role,
  });
  return {
    token,
    user: {
      id: user.id,
      username: user.username,
      email: user.googleAccount?.email || undefined,
      displayName: user.displayName,
      authMethod,
      role: user.role,
    },
  };
}

function ensureEnvironmentAdminUser(
  store: ReturnType<typeof loadStore>,
  username: string
): StoredUser | null {
  const existing = store.users.find(
    (user) => user.username.toLowerCase() === username.toLowerCase()
  );
  if (existing) {
    if (existing.status !== 'active' || existing.role !== 'super_admin') {
      return null;
    }
    existing.accountSource = 'environment';
    existing.role = 'super_admin';
    existing.status = 'active';
    existing.displayName = existing.displayName || username;
    existing.passwordHash = null;
    return existing;
  }

  const user: StoredUser = {
    id: `environment:${username.toLowerCase()}`,
    username,
    displayName: username,
    email: '',
    passwordHash: null,
    role: 'super_admin',
    status: 'active',
    createdAt: new Date().toISOString(),
    accountSource: 'environment',
    googleAccount: null,
  };
  store.users.push(user);
  return user;
}

function createUniqueGoogleUsername(email: string, users: StoredUser[]): string {
  const localPart = email.split('@')[0] || 'google-user';
  const base = localPart.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 24) || 'google-user';
  let username = base.length >= 3 ? base : `user-${base}`;
  let suffix = 1;
  while (users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
    const tail = `-${suffix}`;
    username = `${base.slice(0, 32 - tail.length)}${tail}`;
    suffix += 1;
  }
  return username;
}

export function createAuthRouter(dependencies: AuthRouterDependencies) {
  const router = express.Router();
  const authRateLimiter = createAuthRateLimiter();
  const {
    requireAuth,
    getEnvAdminCredentials,
    getGoogleClientId,
    signSessionToken,
    timingSafeTextEqual,
    isCyberPanelHost,
    isRcloneRemoteReady,
  } = dependencies;
  // Public auth status endpoint (never leaks secrets)
  router.get('/api/auth/status', async (_req: Request, res: Response) => {
    const store = loadStore();
    const envAdmin = getEnvAdminCredentials();
    const rcloneReady = await isRcloneRemoteReady();
    const hasSuperAdmin = store.users.some(
      (user) => user.status === 'active' && user.role === 'super_admin'
    );
    res.json({
      needsFirstRunSetup: !envAdmin && !hasSuperAdmin,
      envAdminConfigured: Boolean(envAdmin),
      googleClientId: getGoogleClientId(),
      allowedEmailsConfigured: Boolean((process.env.ALLOWED_GOOGLE_EMAILS || '').trim()),
      isCyberPanelHost: isCyberPanelHost(),
      rcloneConfigured: rcloneReady,
    });
  });

  // First-run admin bootstrap (atomically locks once claimed or when ADMIN_PASSWORD is set)

  router.post('/api/auth/bootstrap', authRateLimiter, (req: Request, res: Response) => {
    const envAdmin = getEnvAdminCredentials();
    const store = loadStore();
    if (
      envAdmin ||
      store.users.some((user) => user.status === 'active' && user.role === 'super_admin')
    ) {
      res.status(409).json({
        error: 'Akun admin lokal sudah dikonfigurasi. Silakan masuk menggunakan Login Lokal.',
      });
      return;
    }

    const body = (req.body || {}) as { username?: string; password?: string };
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
      res.status(400).json({ error: 'Username harus 3–32 karakter (huruf, angka, titik, atau underscore).' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password minimal 8 karakter.' });
      return;
    }

    const user: StoredUser = {
      id: crypto.randomUUID(),
      username,
      displayName: username,
      email: '',
      passwordHash: hashPassword(password),
      role: 'super_admin',
      status: 'active',
      createdAt: new Date().toISOString(),
      accountSource: 'local',
      googleAccount: null,
    };
    store.users.push(user);
    saveStore(store);
    res.json(createSession(user, 'local', signSessionToken));
  });

  // Local username + password login

  router.post('/api/auth/login', authRateLimiter, (req: Request, res: Response) => {
    const body = (req.body || {}) as { username?: string; password?: string };
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const store = loadStore();
    const envAdmin = getEnvAdminCredentials();
    if (envAdmin && timingSafeTextEqual(username, envAdmin.username)) {
      if (!timingSafeTextEqual(password, envAdmin.password)) {
        res.status(401).json({ error: 'Username atau password salah.' });
        return;
      }
      const user = ensureEnvironmentAdminUser(store, envAdmin.username);
      if (!user) {
        res.status(409).json({
          error: 'Username environment sudah digunakan akun non-Super Admin. Atur ADMIN_USERNAME ke username yang belum dipakai.',
        });
        return;
      }
      saveStore(store);
      res.json(createSession(user, 'local', signSessionToken));
      return;
    }

    const user = store.users.find(
      (candidate) =>
        candidate.username.toLowerCase() === username.toLowerCase() &&
        candidate.accountSource !== 'environment'
    );
    if (
      !user ||
      user.status !== 'active' ||
      !user.passwordHash ||
      !verifyPassword(password, user.passwordHash)
    ) {
      res.status(401).json({ error: 'Username atau password salah, atau akun belum disetujui.' });
      return;
    }
    res.json(createSession(user, 'local', signSessionToken));
  });

  // Google login and self-registration; new users remain pending until Super Admin approval.

  router.post('/api/auth/google', authRateLimiter, async (req: Request, res: Response) => {
    const body = (req.body || {}) as { accessToken?: string };
    const accessToken = String(body.accessToken || '').trim();
    if (!accessToken) {
      res.status(400).json({ error: 'Token Google tidak tersedia.' });
      return;
    }

    try {
      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!infoRes.ok) {
        res.status(401).json({ error: 'Token Google tidak valid atau kedaluwarsa.' });
        return;
      }

      const info = (await infoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
      };

      if (!info.email || !info.email_verified) {
        res.status(401).json({ error: 'Akun Google belum memiliki email terverifikasi.' });
        return;
      }
      if (!info.sub) {
        res.status(401).json({ error: 'Identitas akun Google tidak valid.' });
        return;
      }

      const allowRaw = (process.env.ALLOWED_GOOGLE_EMAILS || '').trim();
      if (allowRaw) {
        const allowed = allowRaw
          .split(',')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean);
        if (allowed.length > 0 && !allowed.includes(info.email.toLowerCase())) {
          res.status(403).json({
            error: `Akun ${info.email} tidak terdaftar dalam daftar operator yang diizinkan.`,
          });
          return;
        }
      }

      const store = loadStore();
      const user = store.users.find(
        (candidate) => candidate.googleAccount?.subject === info.sub
      );
      if (!user) {
        const existingEmail = store.users.find(
          (candidate) =>
            candidate.googleAccount?.email.toLowerCase() === info.email?.toLowerCase() ||
            candidate.email.toLowerCase() === info.email?.toLowerCase()
        );
        if (existingEmail) {
          res.status(403).json({
            error: 'Email ini sudah terdaftar. Masuk dengan akun lokal lalu hubungkan Google dari Profil.',
          });
          return;
        }
        const pendingUser: StoredUser = {
          id: crypto.randomUUID(),
          username: createUniqueGoogleUsername(info.email, store.users),
          displayName: info.name || info.email.split('@')[0],
          email: info.email.toLowerCase(),
          passwordHash: null,
          role: 'user',
          status: 'pending',
          createdAt: new Date().toISOString(),
          accountSource: 'google',
          googleAccount: {
            subject: info.sub,
            email: info.email.toLowerCase(),
            linkedAt: new Date().toISOString(),
          },
        };
        store.users.push(pendingUser);
        saveStore(store);
        res.status(202).json({
          pendingApproval: true,
          message: 'Pendaftaran diterima dan menunggu persetujuan Super Admin.',
        });
        return;
      }

      if (user.status === 'pending') {
        res.status(202).json({
          pendingApproval: true,
          message: 'Akun masih menunggu persetujuan Super Admin.',
        });
        return;
      }
      if (user.status !== 'active') {
        res.status(403).json({ error: 'Akun ini tidak diizinkan masuk.' });
        return;
      }
      res.json(createSession(user, 'google', signSessionToken));
    } catch {
      res.status(500).json({ error: 'Gagal memverifikasi sesi Google.' });
    }
  });

  router.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.sessionUser });
  });
  return router;
}
