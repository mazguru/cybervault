import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Response } from 'express';
import { loadStore } from '../../server-store.ts';
import type { AuthenticatedRequest, RequireAuth } from './route-types.ts';

const NATIVE_BACKUP_ARCHIVE_REGEX =
  /^backup-[A-Za-z0-9][A-Za-z0-9.-]{0,125}[A-Za-z0-9]-[A-Za-z0-9._-]+\.tar\.gz$/;

export function isNativeCyberPanelBackupForDomain(fileName: string, domain: string): boolean {
  return (
    /^[a-zA-Z0-9][a-zA-Z0-9.-]{0,125}[a-zA-Z0-9]$/.test(domain) &&
    NATIVE_BACKUP_ARCHIVE_REGEX.test(fileName) &&
    fileName.startsWith(`backup-${domain}-`)
  );
}

interface IntegrationsRouterDependencies {
  requireAuth: RequireAuth;
  requireAdmin: RequireAuth;
  discoverLocalCyberPanelWebsites: () => Promise<{
    isCyberPanelHost: boolean;
    source: 'cyberpanel_cli' | 'lsws_vhosts' | 'none';
    websites: Array<{
      domain: string;
      state: string;
      ownerUsername?: string;
      adminEmail?: string;
      packageName?: string;
      docRoot?: string;
      projectRoot?: string;
      framework?: 'laravel' | 'codeigniter' | 'moodle' | 'php' | 'unknown';
    }>;
    message: string;
  }>;
  validateCyberPanelUrl: (rawUrl: string) => URL;
  findRcloneBinary: () => string | null;
  isRcloneRemoteReady: () => Promise<boolean>;
  getRcloneRemoteName: () => string;
  execFileAsync: (
    file: string,
    args: string[],
    options: { timeout: number; maxBuffer?: number }
  ) => Promise<{ stdout: string }>;
}

export function createIntegrationsRouter(dependencies: IntegrationsRouterDependencies) {
  const router = express.Router();
  let isRestoreStagingRunning = false;
  const {
    requireAuth,
    requireAdmin,
    discoverLocalCyberPanelWebsites,
    validateCyberPanelUrl,
    findRcloneBinary,
    isRcloneRemoteReady,
    getRcloneRemoteName,
    execFileAsync,
  } = dependencies;
  // CyberPanel Website Auto-Discovery
  router.post('/api/cyberpanel/websites', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const discovery = await discoverLocalCyberPanelWebsites();
      res.json(discovery);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengambil daftar website CyberPanel.',
      });
    }
  });

  router.post('/api/cyberpanel/probe', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { cyberpanelUrl } = req.body as { cyberpanelUrl?: string };
      const parsed = validateCyberPanelUrl(cyberpanelUrl || '');

      const started = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);

      try {
        const probeRes = await fetch(parsed.origin, {
          method: 'GET',
          signal: controller.signal,
          redirect: 'manual',
        });
        clearTimeout(timer);
        const latencyMs = Date.now() - started;
        res.json({
          reachable: true,
          statusCode: probeRes.status,
          latencyMs,
          serverHeader: probeRes.headers.get('server') || 'CyberPanel / OpenLiteSpeed',
          message: `Endpoint merespons HTTP ${probeRes.status} dalam ${latencyMs} ms.`,
        });
      } catch (fetchErr) {
        clearTimeout(timer);
        const errMsg = fetchErr instanceof Error ? fetchErr.message : 'Timeout / Connection Refused';
        res.json({
          reachable: false,
          statusCode: 0,
          latencyMs: Date.now() - started,
          serverHeader: '',
          message: `Host tidak terjangkau dari runner eksternal (${errMsg}). Mode lokal/Snapshot tetap siap digunakan.`,
        });
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memeriksa endpoint CyberPanel.',
      });
    }
  });

  // VPS rclone Google Drive File Management Bridge

  router.get('/api/rclone/files', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const rcloneBin = findRcloneBinary();
    if (!rcloneBin || !(await isRcloneRemoteReady())) {
      res.status(404).json({ error: 'rclone belum terkonfigurasi di server ini.' });
      return;
    }

    const store = loadStore();
    const folderName = String(req.query.folder || store.config.driveFolderName || 'CyberPanel-Backups')
      .replace(/[^a-zA-Z0-9_ -]/g, '')
      .trim() || 'CyberPanel-Backups';
    const remotePath = `${getRcloneRemoteName()}:${folderName}`;

    try {
      const { stdout } = await execFileAsync(rcloneBin, ['lsjson', remotePath, '--files-only'], {
        timeout: 15000,
        maxBuffer: 4 * 1024 * 1024,
      });
      const items = JSON.parse(stdout || '[]') as Array<{
        ID?: string;
        Name: string;
        Size: number;
        ModTime: string;
        MimeType?: string;
      }>;
      const files = items.map((item) => ({
        id: item.ID || item.Name,
        name: item.Name,
        mimeType: item.MimeType || 'application/gzip',
        size: Number(item.Size || 0),
        createdTime: item.ModTime,
        modifiedTime: item.ModTime,
        description: `Folder ${folderName} (via rclone)`,
      }));
      res.json({ files });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membaca file dari rclone.',
      });
    }
  });

  router.delete('/api/rclone/files', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const rcloneBin = findRcloneBinary();
    if (!rcloneBin || !(await isRcloneRemoteReady())) {
      res.status(404).json({ error: 'rclone belum terkonfigurasi di server ini.' });
      return;
    }

    const body = (req.body || {}) as { fileName?: string; folderName?: string };
    const fileName = path.basename(String(body.fileName || '').trim());
    if (!fileName || fileName === '.' || fileName === '..' || fileName.includes('/')) {
      res.status(400).json({ error: 'Nama file tidak valid.' });
      return;
    }

    const store = loadStore();
    const folderName = String(body.folderName || store.config.driveFolderName || 'CyberPanel-Backups')
      .replace(/[^a-zA-Z0-9_ -]/g, '')
      .trim() || 'CyberPanel-Backups';
    const targetFile = `${getRcloneRemoteName()}:${folderName}/${fileName}`;

    try {
      await execFileAsync(rcloneBin, ['deletefile', targetFile], { timeout: 15000 });
      res.json({ ok: true, deleted: fileName });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus file melalui rclone.',
      });
    }
  });

  router.post('/api/rclone/restore/stage', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const rcloneBin = findRcloneBinary();
    if (!rcloneBin || !(await isRcloneRemoteReady())) {
      res.status(404).json({ error: 'rclone belum terkonfigurasi di server ini.' });
      return;
    }

    const body = (req.body || {}) as { fileName?: string; folderName?: string; domain?: string };
    const fileName = String(body.fileName || '').trim();
    const domain = String(body.domain || '').trim();
    if (!isNativeCyberPanelBackupForDomain(fileName, domain)) {
      res.status(400).json({
        error: 'Pilih arsip native CyberPanel yang cocok dengan domain tujuan.',
      });
      return;
    }
    if (isRestoreStagingRunning) {
      res.status(409).json({ error: 'Penyiapan arsip restore lain sedang berjalan.' });
      return;
    }

    const store = loadStore();
    const folderName = String(body.folderName || store.config.driveFolderName || 'CyberPanel-Backups')
      .replace(/[^a-zA-Z0-9_ -]/g, '')
      .trim() || 'CyberPanel-Backups';
    const remoteFile = `${getRcloneRemoteName()}:${folderName}/${fileName}`;
    const cyberPanelBackupDir = path.resolve('/home/backup');
    let temporaryPath = '';

    try {
      const backupDirStat = fs.lstatSync(cyberPanelBackupDir);
      if (!backupDirStat.isDirectory() || backupDirStat.isSymbolicLink()) {
        throw new Error('Direktori /home/backup CyberPanel tidak tersedia atau bukan direktori biasa.');
      }
      fs.accessSync(cyberPanelBackupDir, fs.constants.W_OK);

      const destinationPath = path.join(cyberPanelBackupDir, fileName);
      if (fs.existsSync(destinationPath)) {
        res.status(409).json({
          error: `Arsip ${fileName} sudah ada di /home/backup. Hapus atau pindahkan arsip tersebut sebelum menyiapkan salinan baru.`,
        });
        return;
      }

      isRestoreStagingRunning = true;
      temporaryPath = path.join(cyberPanelBackupDir, `.cybervault-restore-${randomUUID()}.tmp`);
      await execFileAsync(rcloneBin, ['copyto', remoteFile, temporaryPath], {
        timeout: 30 * 60 * 1000,
        maxBuffer: 1024 * 1024,
      });

      const stagedArchive = fs.statSync(temporaryPath);
      if (!stagedArchive.isFile() || stagedArchive.size === 0) {
        throw new Error('File arsip yang diunduh kosong atau tidak valid.');
      }
      fs.linkSync(temporaryPath, destinationPath);
      fs.rmSync(temporaryPath, { force: true });
      temporaryPath = '';

      res.json({
        ok: true,
        fileName,
        domain,
        stagedPath: destinationPath,
        message: 'Arsip sudah disiapkan. Lanjutkan pemulihan melalui CyberPanel → Backups → Restore Backup.',
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        res.status(409).json({
          error: `Arsip ${fileName} sudah ada di /home/backup. Arsip yang ada tidak ditimpa.`,
        });
        return;
      }
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        res.status(400).json({
          error: 'Direktori /home/backup tidak ditemukan. Fitur ini harus dijalankan pada server CyberPanel.',
        });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyiapkan arsip untuk restore.',
      });
    } finally {
      if (temporaryPath) {
        fs.rmSync(temporaryPath, { force: true });
      }
      isRestoreStagingRunning = false;
    }
  });

  return router;
}
