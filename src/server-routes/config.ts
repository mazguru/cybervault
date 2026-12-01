import express, { type Response } from 'express';
import { loadStore, saveStore, type StoredBackupConfig, type StoredBackupSchedule } from '../../server-store.ts';
import type { AuthenticatedRequest, RequireAuth } from './route-types.ts';

interface ConfigRouterDependencies {
  requireAuth: RequireAuth;
  requireAdmin: RequireAuth;
  sanitizeDomainPathsMap: (
    rawMap: unknown,
    allowedDomains: string[],
    fallbackMap: Record<string, string>
  ) => Record<string, string>;
  DOMAIN_REGEX: RegExp;
  TIME_REGEX: RegExp;
}

export function createConfigRouter(dependencies: ConfigRouterDependencies) {
  const router = express.Router();
  const { requireAuth, requireAdmin, sanitizeDomainPathsMap, DOMAIN_REGEX, TIME_REGEX } = dependencies;
  router.put('/api/config', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Partial<StoredBackupConfig>;
    const store = loadStore();

    const domains = Array.isArray(body.domains)
      ? body.domains.map((d) => String(d).trim()).filter((d) => DOMAIN_REGEX.test(d)).slice(0, 100)
      : store.config.domains;

    const domainPaths = sanitizeDomainPathsMap(
      body.domainPaths,
      domains,
      store.config.domainPaths || {}
    );

    const updated: StoredBackupConfig = {
      id: store.config.id,
      serverName: String(body.serverName ?? store.config.serverName).trim().slice(0, 100) || 'CyberPanel Server',
      cyberpanelUrl: String(body.cyberpanelUrl ?? store.config.cyberpanelUrl).trim().slice(0, 256),
      cyberpanelUsername:
        String(body.cyberpanelUsername ?? store.config.cyberpanelUsername).trim().slice(0, 64) || 'admin',
      backupMode: body.backupMode === 'api_and_drive' ? 'api_and_drive' : 'snapshot_and_drive',
      domains,
      domainPaths,
      includeFiles: Boolean(body.includeFiles ?? store.config.includeFiles),
      includeDatabases: Boolean(body.includeDatabases ?? store.config.includeDatabases),
      includeEmails: Boolean(body.includeEmails ?? store.config.includeEmails),
      includeSslDns: Boolean(body.includeSslDns ?? store.config.includeSslDns),
      excludeHeavyDeps: Boolean(body.excludeHeavyDeps ?? store.config.excludeHeavyDeps ?? true),
      driveFolderName:
        String(body.driveFolderName ?? store.config.driveFolderName).trim().slice(0, 100) || 'CyberPanel-Backups',
      driveFolderId: String(body.driveFolderId ?? store.config.driveFolderId).trim().slice(0, 128),
      compressionFormat: body.compressionFormat === 'tar.zst' ? 'tar.zst' : 'tar.gz',
      retentionCount: Math.min(365, Math.max(1, Number(body.retentionCount ?? store.config.retentionCount) || 14)),
      updatedAt: new Date().toISOString(),
    };

    store.config = updated;
    saveStore(store);
    res.json({ config: updated });
  });

  router.put('/api/schedule', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Partial<StoredBackupSchedule>;
    const store = loadStore();

    const validFreqs = ['daily', 'weekly', 'monthly', 'interval_6h', 'interval_12h'];
    const validTzs = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'UTC'];
    const timeOfDay = String(body.timeOfDay ?? store.schedule.timeOfDay);
    if (!TIME_REGEX.test(timeOfDay)) {
      res.status(400).json({ error: 'Format jam eksekusi harus HH:MM (00:00–23:59).' });
      return;
    }

    const updated: StoredBackupSchedule = {
      id: store.schedule.id,
      enabled: Boolean(body.enabled ?? store.schedule.enabled),
      frequency: validFreqs.includes(String(body.frequency))
        ? (body.frequency as StoredBackupSchedule['frequency'])
        : store.schedule.frequency,
      timeOfDay,
      dayOfWeek: Math.min(6, Math.max(0, Number(body.dayOfWeek ?? store.schedule.dayOfWeek) || 0)),
      dayOfMonth: Math.min(28, Math.max(1, Number(body.dayOfMonth ?? store.schedule.dayOfMonth) || 1)),
      timezone: validTzs.includes(String(body.timezone))
        ? (body.timezone as StoredBackupSchedule['timezone'])
        : store.schedule.timezone,
      autoPruneDrive: Boolean(body.autoPruneDrive ?? store.schedule.autoPruneDrive),
      maxRetentionFiles: Math.min(
        100,
        Math.max(1, Number(body.maxRetentionFiles ?? store.schedule.maxRetentionFiles) || 14)
      ),
      notifyEmail: String(body.notifyEmail ?? store.schedule.notifyEmail).trim().slice(0, 128),
      lastTriggeredAt: store.schedule.lastTriggeredAt,
      updatedAt: new Date().toISOString(),
    };

    store.schedule = updated;
    saveStore(store);
    res.json({ schedule: updated });
  });

  return router;
}
