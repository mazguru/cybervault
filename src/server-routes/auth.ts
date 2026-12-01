import express, { type Request, type Response } from 'express';
import { hashPassword, loadStore, saveStore, verifyPassword } from '../../server-store.ts';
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

export function createAuthRouter(dependencies: AuthRouterDependencies) {
  const router = express.Router();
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
    res.json({
      needsFirstRunSetup: !envAdmin && !store.adminCredential,
      envAdminConfigured: Boolean(envAdmin),
      googleClientId: getGoogleClientId(),
      allowedEmailsConfigured: Boolean((process.env.ALLOWED_GOOGLE_EMAILS || '').trim()),
      isCyberPanelHost: isCyberPanelHost(),
      rcloneConfigured: rcloneReady,
    });
  });

  // First-run admin bootstrap (atomically locks once claimed or when ADMIN_PASSWORD is set)

  router.post('/api/auth/bootstrap', (req: Request, res: Response) => {
    const envAdmin = getEnvAdminCredentials();
    const store = loadStore();
    if (envAdmin || store.adminCredential) {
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

    store.adminCredential = {
      username,
      passwordHash: hashPassword(password),
      claimedAt: new Date().toISOString(),
    };
    saveStore(store);

    const token = signSessionToken({
      sub: `local:${username}`,
      authMethod: 'local',
      displayName: username,
    });

    res.json({
      token,
      user: {
        id: `local:${username}`,
        username,
        displayName: username,
        authMethod: 'local',
      },
    });
  });

  // Local username + password login

  router.post('/api/auth/login', (req: Request, res: Response) => {
    const body = (req.body || {}) as { username?: string; password?: string };
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const envAdmin = getEnvAdminCredentials();
    const store = loadStore();

    if (envAdmin) {
      const userOk = timingSafeTextEqual(username, envAdmin.username);
      const passOk = timingSafeTextEqual(password, envAdmin.password);
      if (!userOk || !passOk) {
        res.status(401).json({ error: 'Username atau password salah.' });
        return;
      }
    } else if (store.adminCredential) {
      const userOk = timingSafeTextEqual(username, store.adminCredential.username);
      const passOk = verifyPassword(password, store.adminCredential.passwordHash);
      if (!userOk || !passOk) {
        res.status(401).json({ error: 'Username atau password salah.' });
        return;
      }
    } else {
      res.status(409).json({ error: 'Akun admin pertama belum dibuat.' });
      return;
    }

    const token = signSessionToken({
      sub: `local:${username}`,
      authMethod: 'local',
      displayName: username,
    });

    res.json({
      token,
      user: {
        id: `local:${username}`,
        username,
        displayName: username,
        authMethod: 'local',
      },
    });
  });

  // Google Drive OAuth Login (verifies Google access token via Google userinfo endpoint)

  router.post('/api/auth/google', async (req: Request, res: Response) => {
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

      const token = signSessionToken({
        sub: `google:${info.sub || info.email}`,
        authMethod: 'google',
        displayName: info.name || info.email,
        email: info.email,
      });

      res.json({
        token,
        user: {
          id: `google:${info.sub || info.email}`,
          email: info.email,
          displayName: info.name || info.email,
          authMethod: 'google',
        },
      });
    } catch {
      res.status(500).json({ error: 'Gagal memverifikasi sesi Google.' });
    }
  });

  router.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.sessionUser });
  });
  return router;
}
