import express, { type Response } from 'express';
import { readApplicationLogs } from '../lib/application-log-store.ts';
import type { ApplicationLogEntry } from '../types/backup.ts';
import type { AuthenticatedRequest, RequireAuth } from './route-types.ts';

interface ApplicationLogsRouterDependencies {
  requireAdmin: RequireAuth;
}

export function createApplicationLogsRouter(dependencies: ApplicationLogsRouterDependencies) {
  const router = express.Router();
  router.get(
    '/api/application-logs',
    dependencies.requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      try {
        const logs: ApplicationLogEntry[] = readApplicationLogs();
        res.setHeader('Cache-Control', 'no-store');
        res.json({ logs });
      } catch (error) {
        console.error('Gagal membaca log aplikasi:', error);
        res.status(500).json({ error: 'Gagal membaca log aplikasi.' });
      }
    }
  );
  return router;
}
