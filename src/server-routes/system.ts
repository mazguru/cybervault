import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { loadStore } from '../../server-store.ts';
import type { AuthenticatedRequest, RequireAuth } from './route-types.ts';

interface SystemRouterDependencies {
  requireAuth: RequireAuth;
  isRcloneRemoteReady: () => Promise<boolean>;
  getRcloneRemoteName: () => string;
  isCyberPanelHost: () => boolean;
}

export function createSystemRouter(dependencies: SystemRouterDependencies) {
  const router = express.Router();
  const { requireAuth, isRcloneRemoteReady, getRcloneRemoteName, isCyberPanelHost } = dependencies;
  const LOCAL_BACKUPS_DIR = path.resolve(process.cwd(), 'data', 'backups');
  router.get('/api/health', async (_req: Request, res: Response) => {
    const rcloneReady = await isRcloneRemoteReady();
    res.json({
      ok: true,
      mode: 'standalone',
      service: 'cybervault-backup-api',
      isCyberPanelHost: isCyberPanelHost(),
      rcloneConfigured: rcloneReady,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/api/server-info', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    try {
      let model: string | null = null;
      if (process.platform === 'linux') {
        try {
          model = fs.readFileSync('/sys/devices/virtual/dmi/id/product_name', 'utf8').trim() || null;
        } catch {
          // Hardware model may be unavailable on virtualized or restricted hosts.
        }
      }

      const diskPath = fs.existsSync(LOCAL_BACKUPS_DIR)
        ? LOCAL_BACKUPS_DIR
        : fs.existsSync(path.dirname(LOCAL_BACKUPS_DIR))
          ? path.dirname(LOCAL_BACKUPS_DIR)
          : process.cwd();
      let disk: { path: string; total: number; used: number; available: number } | null = null;
      try {
        const stats = fs.statfsSync(diskPath);
        disk = {
          path: diskPath,
          total: stats.blocks * stats.bsize,
          used: (stats.blocks - stats.bfree) * stats.bsize,
          available: stats.bavail * stats.bsize,
        };
      } catch (error) {
        console.error('Gagal membaca kapasitas disk backup:', error);
      }

      const cpus = os.cpus();
      const addresses = Object.entries(os.networkInterfaces()).flatMap(([name, interfaces]) =>
        (interfaces || [])
          .filter((address) => !address.internal)
          .map((address) => ({ interface: name, family: address.family, address: address.address }))
      );
      res.json({
        application: {
          name: 'CyberVault',
          environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
          runtime: `Node.js ${process.version}`,
          uptime: process.uptime(),
        },
        hostname: os.hostname(),
        model,
        cpuModel: cpus[0]?.model || null,
        logicalCores: cpus.length,
        memoryTotal: os.totalmem(),
        memoryFree: os.freemem(),
        uptime: os.uptime(),
        disk,
        addresses,
      });
    } catch (error) {
      console.error('Gagal membaca informasi server:', error);
      res.status(500).json({ error: 'Gagal membaca informasi server.' });
    }
  });

  // Persistent State API (stored permanently in data/cybervault-db.json)

  router.get('/api/state', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    const store = loadStore();
    const rcloneReady = await isRcloneRemoteReady();
    const isReadOnlyUser = _req.sessionUser?.role === 'user';
    const config = isReadOnlyUser
      ? {
          ...store.config,
          cyberpanelUrl: '',
          cyberpanelUsername: '',
          domains: [],
          domainPaths: {},
          driveFolderId: '',
        }
      : store.config;
    const schedule = isReadOnlyUser
      ? { ...store.schedule, notifyEmail: '' }
      : store.schedule;
    res.json({
      config,
      schedule,
      runs: store.runs.map(({ logs: _logs, ...run }) => run),
      hostInfo: {
        isCyberPanelHost: isCyberPanelHost(),
        rcloneConfigured: rcloneReady,
        rcloneRemote: getRcloneRemoteName(),
      },
    });
  });
  return router;
}
