import express, { type Response } from 'express';
import { loadStore, saveStore, type StoredBackupRun } from '../../server-store.ts';
import type { AuthenticatedRequest, BackupRunPayload, RequireAuth } from './route-types.ts';

interface BackupPipelineResult {
  archiveName: string;
  archiveSizeBytes: number;
  driveFileId: string;
  driveFolderId: string;
  driveFolderName: string;
  createdTime: string;
  sha256: string;
  durationMs: number;
  storageTarget: 'google_drive_oauth' | 'rclone' | 'local_snapshot';
}

interface BackupRouterDependencies {
  requireAuth: RequireAuth;
  requireAdmin: RequireAuth;
  isBackgroundJobRunning: () => boolean;
  setBackgroundJobRunning: (value: boolean) => void;
  sanitizeDomainPathsMap: (
    rawMap: unknown,
    allowedDomains: string[],
    fallbackMap: Record<string, string>
  ) => Record<string, string>;
  DOMAIN_REGEX: RegExp;
  startBackupRecord: (payload: BackupRunPayload) => StoredBackupRun;
  recordBackupProgress: (runId: string, progress: number, stage: string) => void;
  recordBackupLog: (
    runId: string,
    level: 'INFO' | 'OK' | 'WARN' | 'ERROR',
    message: string
  ) => { id: string; timestamp: string; level: 'INFO' | 'OK' | 'WARN' | 'ERROR'; message: string };
  updateBackupRecord: (runId: string, update: (run: StoredBackupRun) => void) => void;
  executeBackupPipeline: (options: {
    payload: BackupRunPayload;
    operatorLabel: string;
    driveToken?: string;
    onProgress?: (progress: number, stage: string) => void;
    onLog?: (level: 'INFO' | 'OK' | 'WARN' | 'ERROR', message: string) => void;
  }) => Promise<BackupPipelineResult>;
  sendSse: (res: Response, event: string, data: Record<string, unknown>) => void;
}

export function createBackupRouter(dependencies: BackupRouterDependencies) {
  const router = express.Router();
  const {
    requireAuth,
    requireAdmin,
    isBackgroundJobRunning,
    setBackgroundJobRunning,
    sanitizeDomainPathsMap,
    DOMAIN_REGEX,
    startBackupRecord,
    recordBackupProgress,
    recordBackupLog,
    updateBackupRecord,
    executeBackupPipeline,
    sendSse,
  } = dependencies;
  router.get('/api/backup/status', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const store = loadStore();
    const latestRun = store.runs[0] || null;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      run: latestRun && _req.sessionUser?.role === 'user'
        ? (({ logs: _logs, ...run }) => run)(latestRun)
        : latestRun,
      runs: store.runs.map(({ logs: _logs, ...run }) => run),
    });
  });

  router.delete('/api/backup/logs', requireAuth, requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    const store = loadStore();
    const run = store.runs[0];
    if (run?.status === 'running') {
      res.status(409).json({ error: 'Log tidak dapat dibersihkan saat backup sedang berjalan.' });
      return;
    }
    if (run) {
      run.logs = [];
      saveStore(store);
    }
    res.status(204).end();
  });

  // Real-time Backup Now SSE endpoint
  router.post('/api/backup/run', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    if (isBackgroundJobRunning()) {
      res.status(409).json({ error: 'Backup lain sedang berjalan. Tunggu hingga selesai.' });
      return;
    }
    const driveToken = String(req.headers['x-drive-token'] || '').trim() || undefined;
    const store = loadStore();
    const body = (req.body || {}) as Partial<BackupRunPayload>;

    const domains = Array.isArray(body.domains)
      ? body.domains.map((d) => String(d).trim()).filter((d) => DOMAIN_REGEX.test(d)).slice(0, 100)
      : store.config.domains;

    const payload: BackupRunPayload = {
      serverName: String(body.serverName || store.config.serverName).slice(0, 100),
      cyberpanelUrl: String(body.cyberpanelUrl ?? store.config.cyberpanelUrl).slice(0, 256),
      cyberpanelUsername: String(body.cyberpanelUsername || store.config.cyberpanelUsername).slice(0, 64),
      backupMode: body.backupMode === 'api_and_drive' ? 'api_and_drive' : store.config.backupMode,
      domains,
      domainPaths: sanitizeDomainPathsMap(body.domainPaths, domains, store.config.domainPaths || {}),
      includeFiles: Boolean(body.includeFiles ?? store.config.includeFiles),
      includeDatabases: Boolean(body.includeDatabases ?? store.config.includeDatabases),
      includeEmails: Boolean(body.includeEmails ?? store.config.includeEmails),
      includeSslDns: Boolean(body.includeSslDns ?? store.config.includeSslDns),
      excludeHeavyDeps: Boolean(body.excludeHeavyDeps ?? store.config.excludeHeavyDeps ?? true),
      driveFolderName:
        String(body.driveFolderName || store.config.driveFolderName).trim().slice(0, 100) || 'CyberPanel-Backups',
      driveFolderId: String(body.driveFolderId ?? store.config.driveFolderId).trim().slice(0, 128),
      compressionFormat: body.compressionFormat === 'tar.zst' ? 'tar.zst' : 'tar.gz',
      triggerType: body.triggerType === 'scheduled' ? 'scheduled' : 'manual',
      autoPruneDrive: Boolean(body.autoPruneDrive ?? store.schedule.autoPruneDrive),
      maxRetentionFiles: Math.min(
        100,
        Math.max(1, Number(body.maxRetentionFiles ?? store.schedule.maxRetentionFiles) || 14)
      ),
    };

    setBackgroundJobRunning(true);
    let runId: string | null = null;
    let startedAt = Date.now();
    const operatorLabel = req.sessionUser?.email || req.sessionUser?.displayName || 'Operator';

    try {
      const run = startBackupRecord(payload);
      runId = run.id;
      startedAt = Date.parse(run.createdAt);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const result = await executeBackupPipeline({
        payload,
        operatorLabel,
        driveToken,
        onProgress: (progress: number, stage: string) => {
          recordBackupProgress(run.id, progress, stage);
          sendSse(res, 'progress', { progress, stage });
        },
        onLog: (level: 'INFO' | 'OK' | 'WARN' | 'ERROR', message: string) => {
          const entry = recordBackupLog(run.id, level, message);
          sendSse(res, 'log', entry);
        },
      });

      const freshStore = loadStore();
      if (result.driveFolderId && result.driveFolderId !== freshStore.config.driveFolderId) {
        freshStore.config.driveFolderId = result.driveFolderId;
        freshStore.config.updatedAt = new Date().toISOString();
      }
      const runRecord = freshStore.runs.find((item) => item.id === run.id);
      if (!runRecord) throw new Error('Catatan backup tidak ditemukan.');
      Object.assign(runRecord, {
        status: 'completed' as const,
        progress: 100,
        archiveName: result.archiveName,
        archiveSizeBytes: result.archiveSizeBytes,
        driveFileId: result.driveFileId,
        summaryMessage:
          result.storageTarget === 'google_drive_oauth'
            ? `${payload.domains.length} website terunggah ke Drive (${result.driveFolderName})`
            : result.storageTarget === 'rclone'
              ? `${payload.domains.length} website tersinkron via rclone (${result.driveFolderName})`
              : `${payload.domains.length} website tersimpan di snapshot lokal server`,
        durationMs: result.durationMs,
        updatedAt: new Date().toISOString(),
      });
      saveStore(freshStore);

      sendSse(res, 'complete', {
        ...result,
        runRecord,
      });
      res.end();
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses backup.';
      console.error('Backup manual gagal:', err);
      if (runId) {
        const entry = recordBackupLog(runId, 'ERROR', errorMsg);
        updateBackupRecord(runId, (run: StoredBackupRun) => {
          run.status = 'failed';
          run.stage = 'Eksekusi backup gagal';
          run.summaryMessage = errorMsg.slice(0, 290);
          run.durationMs = Date.now() - startedAt;
        });
        sendSse(res, 'log', entry);
      }
      if (!res.headersSent) {
        res.status(500).json({ error: errorMsg });
        return;
      }
      sendSse(res, 'error', { message: errorMsg });
      res.end();
    } finally {
      setBackgroundJobRunning(false);
    }
  });
  return router;
}
