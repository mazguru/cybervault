import express, { type Response } from 'express';
import {
  hashPassword,
  loadStore,
  saveStore,
  verifyPassword,
  type StoredGoogleAccount,
  type StoredUser,
} from '../../server-store.ts';
import type { AuthenticatedRequest, RequireAuth } from './route-types.ts';

interface ProfileRouterDependencies {
  requireAuth: RequireAuth;
}

function getProfile(user: StoredUser, authMethod?: 'local' | 'google') {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    googleLinked: Boolean(user.googleAccount),
    googleEmail: user.googleAccount?.email || null,
    googleLinkedAt: user.googleAccount?.linkedAt || null,
    hasLocalPassword: Boolean(user.passwordHash),
    canChangePassword: user.accountSource !== 'environment',
    canUnlinkGoogle: Boolean(user.passwordHash && authMethod !== 'google'),
  };
}

export function createProfileRouter(dependencies: ProfileRouterDependencies) {
  const router = express.Router();
  const { requireAuth } = dependencies;

  router.get('/api/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = loadStore().users.find((item) => item.id === req.sessionUser?.userId);
    if (!user || user.status !== 'active') {
      res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ profile: getProfile(user, req.sessionUser?.authMethod) });
  });

  router.patch('/api/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const store = loadStore();
    const user = store.users.find((item) => item.id === req.sessionUser?.userId);
    if (!user || user.status !== 'active') {
      res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
      return;
    }
    const displayName = String(req.body?.displayName || '').trim();
    if (displayName.length < 2 || displayName.length > 64) {
      res.status(400).json({ error: 'Nama tampilan harus 2–64 karakter.' });
      return;
    }
    user.displayName = displayName;
    saveStore(store);
    res.json({ profile: getProfile(user, req.sessionUser?.authMethod) });
  });

  router.patch('/api/profile/password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const store = loadStore();
    const user = store.users.find((item) => item.id === req.sessionUser?.userId);
    if (!user || user.status !== 'active') {
      res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
      return;
    }
    if (user.accountSource === 'environment') {
      res.status(409).json({ error: 'Kredensial akun environment dikelola melalui konfigurasi server.' });
      return;
    }

    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (user.passwordHash && !verifyPassword(currentPassword, user.passwordHash)) {
      res.status(401).json({ error: 'Kata sandi saat ini tidak sesuai.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'Kata sandi baru harus 8–128 karakter.' });
      return;
    }
    if (user.passwordHash && verifyPassword(newPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Kata sandi baru harus berbeda dari kata sandi saat ini.' });
      return;
    }

    user.passwordHash = hashPassword(newPassword);
    saveStore(store);
    res.json({ profile: getProfile(user, req.sessionUser?.authMethod) });
  });

  router.put('/api/profile/google', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const accessToken = String(req.body?.accessToken || '').trim();
    if (!accessToken) {
      res.status(400).json({ error: 'Token Google tidak tersedia.' });
      return;
    }
    try {
      const googleResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!googleResponse.ok) {
        res.status(401).json({ error: 'Token Google tidak valid atau kedaluwarsa.' });
        return;
      }
      const googleUser = (await googleResponse.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
      };
      if (!googleUser.sub || !googleUser.email || !googleUser.email_verified) {
        res.status(401).json({ error: 'Akun Google harus memiliki email terverifikasi.' });
        return;
      }

      const store = loadStore();
      const user = store.users.find((item) => item.id === req.sessionUser?.userId);
      if (!user || user.status !== 'active') {
        res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
        return;
      }
      const email = googleUser.email.toLowerCase();
      const accountAlreadyLinked = store.users.some(
        (item) =>
          item.id !== user.id &&
          (item.googleAccount?.subject === googleUser.sub ||
            item.googleAccount?.email.toLowerCase() === email)
      );
      if (accountAlreadyLinked) {
        res.status(409).json({ error: 'Akun Google sudah terhubung ke pengguna lain.' });
        return;
      }

      const linkedAccount: StoredGoogleAccount = {
        subject: googleUser.sub,
        email,
        linkedAt: new Date().toISOString(),
      };
      user.googleAccount = linkedAccount;
      saveStore(store);
      res.json({ profile: getProfile(user, req.sessionUser?.authMethod) });
    } catch (error) {
      console.error('Gagal menghubungkan akun Google:', error);
      res.status(502).json({ error: 'Tidak dapat memverifikasi akun Google saat ini.' });
    }
  });

  router.delete('/api/profile/google', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const store = loadStore();
    const user = store.users.find((item) => item.id === req.sessionUser?.userId);
    if (!user || user.status !== 'active') {
      res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
      return;
    }
    if (!user.googleAccount) {
      res.status(409).json({ error: 'Belum ada akun Google yang terhubung.' });
      return;
    }
    if (req.sessionUser?.authMethod === 'google') {
      res.status(409).json({
        error: 'Masuk menggunakan username dan kata sandi sebelum memutuskan tautan Google.',
      });
      return;
    }
    if (!user.passwordHash) {
      res.status(409).json({
        error: 'Akun ini masuk menggunakan Google saja. Hubungi Super Admin sebelum memutuskan koneksi.',
      });
      return;
    }
    user.googleAccount = null;
    saveStore(store);
    res.json({ profile: getProfile(user, req.sessionUser?.authMethod) });
  });

  return router;
}
