import crypto from 'node:crypto';
import express, { type Response } from 'express';
import { hashPassword, loadStore, saveStore, type StoredUser, type UserRole } from '../../server-store.ts';
import type { AuthenticatedRequest, RequireAuth } from './route-types.ts';

interface UsersRouterDependencies {
  requireSuperAdmin: RequireAuth;
}

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,32}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES: UserRole[] = ['super_admin', 'admin', 'user'];

function toManagedUser(user: StoredUser) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.displayName,
    authMethod: user.accountSource === 'google' ? 'google' as const : 'local' as const,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    accountSource: user.accountSource,
    hasLocalPassword: Boolean(user.passwordHash),
    googleAccount: user.googleAccount
      ? { email: user.googleAccount.email, linkedAt: user.googleAccount.linkedAt }
      : null,
  };
}

function activeSuperAdminCount(users: StoredUser[]): number {
  return users.filter((user) => user.role === 'super_admin' && user.status === 'active').length;
}

export function createUsersRouter(dependencies: UsersRouterDependencies) {
  const router = express.Router();
  const { requireSuperAdmin } = dependencies;

  router.get('/api/users', requireSuperAdmin, (_req: AuthenticatedRequest, res: Response) => {
    const users = loadStore().users.map(toManagedUser);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ users });
  });

  router.post('/api/users', requireSuperAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as {
      username?: string;
      displayName?: string;
      email?: string;
      password?: string;
      role?: UserRole;
    };
    const username = String(body.username || '').trim();
    const displayName = String(body.displayName || username).trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const role = body.role;

    if (!USERNAME_PATTERN.test(username)) {
      res.status(400).json({ error: 'Username harus 3–32 karakter (huruf, angka, titik, underscore, atau tanda hubung).' });
      return;
    }
    if (displayName.length < 2 || displayName.length > 64) {
      res.status(400).json({ error: 'Nama tampilan harus 2–64 karakter.' });
      return;
    }
    if (email && !EMAIL_PATTERN.test(email)) {
      res.status(400).json({ error: 'Alamat email tidak valid.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Kata sandi harus 8–128 karakter.' });
      return;
    }
    if (!role || !VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Role pengguna tidak valid.' });
      return;
    }

    const store = loadStore();
    if (store.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
      res.status(409).json({ error: 'Username sudah digunakan.' });
      return;
    }
    if (email && store.users.some((user) => user.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'Email sudah digunakan.' });
      return;
    }

    const user: StoredUser = {
      id: crypto.randomUUID(),
      username,
      displayName,
      email,
      passwordHash: hashPassword(password),
      role,
      status: 'active',
      createdAt: new Date().toISOString(),
      accountSource: 'local',
      googleAccount: null,
    };
    store.users.push(user);
    saveStore(store);
    res.status(201).json({ user: toManagedUser(user) });
  });

  router.patch('/api/users/:id', requireSuperAdmin, (req: AuthenticatedRequest, res: Response) => {
    const store = loadStore();
    const user = store.users.find((item) => item.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    if (user.accountSource === 'environment') {
      res.status(409).json({ error: 'Akun yang dikelola environment tidak dapat diubah dari panel.' });
      return;
    }
    const role = req.body?.role;
    const status = req.body?.status;
    if (role !== undefined && !VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Role pengguna tidak valid.' });
      return;
    }
    if (status !== undefined && !['pending', 'active', 'rejected'].includes(status)) {
      res.status(400).json({ error: 'Status pengguna tidak valid.' });
      return;
    }
    if (status === 'active' && !user.passwordHash && !user.googleAccount) {
      res.status(409).json({ error: 'Akun ini belum memiliki metode login.' });
      return;
    }
    const nextRole = role ?? user.role;
    const nextStatus = status ?? user.status;
    if (
      user.role === 'super_admin' &&
      user.status === 'active' &&
      (nextRole !== 'super_admin' || nextStatus !== 'active') &&
      activeSuperAdminCount(store.users) <= 1
    ) {
      res.status(409).json({ error: 'Tidak dapat menonaktifkan atau menurunkan role Super Admin terakhir.' });
      return;
    }
    user.role = nextRole;
    user.status = nextStatus;
    saveStore(store);
    res.json({ user: toManagedUser(user) });
  });

  router.delete('/api/users/:id', requireSuperAdmin, (req: AuthenticatedRequest, res: Response) => {
    const store = loadStore();
    const user = store.users.find((item) => item.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    if (user.id === req.sessionUser?.userId) {
      res.status(409).json({ error: 'Anda tidak dapat menghapus akun yang sedang digunakan.' });
      return;
    }
    if (user.accountSource === 'environment') {
      res.status(409).json({ error: 'Akun yang dikelola environment tidak dapat dihapus dari panel.' });
      return;
    }
    if (user.role === 'super_admin' && user.status === 'active' && activeSuperAdminCount(store.users) <= 1) {
      res.status(409).json({ error: 'Super Admin terakhir tidak dapat dihapus.' });
      return;
    }
    store.users = store.users.filter((item) => item.id !== user.id);
    saveStore(store);
    res.status(204).end();
  });

  return router;
}
