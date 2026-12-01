import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express, { type Response } from 'express';
import { loadStorageUsageHistory, saveStorageUsageReport } from '../lib/storage-usage-store.ts';
import type { StorageUsageHistoryResponse, StorageUsageReport } from '../types/backup.ts';
import type { AuthenticatedRequest, RequireAuth } from './route-types.ts';

const DOMAIN_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9.-]{0,125}[a-zA-Z0-9]$/;
const MAX_ENTRIES_PER_SCAN = 25000;
const MAX_CONCURRENT_TARGETS = 3;
const SERVER_STORAGE_PATHS = [
  { category: 'Cache sistem', path: '/var/cache' },
  { category: 'Cache sementara', path: '/var/tmp' },
  { category: 'Cache sementara', path: '/tmp' },
  { category: 'Cache OpenLiteSpeed', path: '/usr/local/lsws/cachedata' },
  { category: 'Cache OpenLiteSpeed', path: '/usr/local/lsws/cache' },
  { category: 'Log sistem', path: '/var/log' },
  { category: 'Log OpenLiteSpeed', path: '/usr/local/lsws/logs' },
  { category: 'Log CyberPanel', path: '/usr/local/CyberCP/logs' },
];
const CACHE_PATHS = [
  'storage/framework/cache',
  'storage/framework/views',
  'bootstrap/cache',
  'application/cache',
  'writable/cache',
  'writable/debugbar',
  'cache',
  'localcache',
  'tmp',
  'temp',
  'trashdir',
];

export interface StorageTarget {
  domain: string;
  path: string;
  additionalPaths?: string[];
}

export interface DatabaseUsage {
  status: 'available' | 'not_detected' | 'unavailable';
  database: string | null;
  sizeBytes: number | null;
  message?: string;
}

interface StorageRouterDependencies {
  requireAuth: RequireAuth;
  requireAdmin: RequireAuth;
  getTargets: () => StorageTarget[];
  getDatabaseUsage: (projectPath: string) => Promise<DatabaseUsage>;
}

export interface DirectoryScan {
  sizeBytes: number;
  cacheBytes: number;
  entriesScanned: number;
  partial: boolean;
  issues: string[];
}

interface ServerStoragePath {
  category: string;
  path: string;
}

interface SafeScanResult {
  scan: DirectoryScan | null;
  error?: string;
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

async function safeScanDirectory(root: string, allowListedSystemPath = false): Promise<SafeScanResult> {
  try {
    return { scan: await scanDirectoryUsage(root, allowListedSystemPath) };
  } catch (error) {
    return {
      scan: null,
      error: error instanceof Error ? error.message : 'Direktori tidak dapat diperiksa.',
    };
  }
}

function isWithinBlockedSystemPath(target: string): boolean {
  if (process.platform !== 'linux') return false;
  const resolved = path.resolve(target);
  if (['/home', '/opt', '/root', '/tmp', '/var'].includes(resolved)) return true;
  const blockedPaths = ['/bin', '/boot', '/dev', '/etc', '/proc', '/root', '/sbin', '/sys', '/usr'];
  return blockedPaths.some((blockedPath) => {
    const relative = path.relative(blockedPath, resolved);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
}

function isCacheFile(relativePath: string): boolean {
  const normalized = relativePath.split(path.sep).join('/');
  return CACHE_PATHS.some(
    (cachePath) => normalized === cachePath || normalized.startsWith(`${cachePath}/`)
  );
}

export async function scanDirectoryUsage(
  root: string,
  allowListedSystemPath = false
): Promise<DirectoryScan | null> {
  let realRoot: string;
  try {
    realRoot = await fs.realpath(root);
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return null;
    throw error;
  }

  const rootStats = await fs.stat(realRoot);
  if (!rootStats.isDirectory()) return null;
  const isAllowedSystemPath = allowListedSystemPath && path.resolve(realRoot) === path.resolve(root);
  if (
    realRoot === path.parse(realRoot).root ||
    (!isAllowedSystemPath && isWithinBlockedSystemPath(realRoot))
  ) {
    throw new Error('Direktori terlalu luas atau termasuk direktori sistem.');
  }

  const result: DirectoryScan = {
    sizeBytes: 0,
    cacheBytes: 0,
    entriesScanned: 0,
    partial: false,
    issues: [],
  };
  const pendingDirectories = [realRoot];

  while (pendingDirectories.length > 0) {
    const currentDirectory = pendingDirectories.pop();
    if (!currentDirectory) continue;

    let entries;
    try {
      entries = await fs.readdir(currentDirectory, { withFileTypes: true });
    } catch (error) {
      result.partial = true;
      if (result.issues.length < 5) {
        result.issues.push(
          isNodeError(error) && error.code ? `Tidak dapat membaca folder (${error.code}).` : 'Tidak dapat membaca folder.'
        );
      }
      continue;
    }

    for (const entry of entries) {
      result.entriesScanned += 1;
      if (result.entriesScanned > MAX_ENTRIES_PER_SCAN) {
        result.partial = true;
        result.issues.push(`Pemindaian dibatasi pada ${MAX_ENTRIES_PER_SCAN} file/folder.`);
        pendingDirectories.length = 0;
        break;
      }

      const entryPath = path.join(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        pendingDirectories.push(entryPath);
        continue;
      }
      if (!entry.isFile()) continue;

      try {
        const stats = await fs.lstat(entryPath);
        if (!stats.isFile()) continue;
        result.sizeBytes += stats.size;
        if (isCacheFile(path.relative(realRoot, entryPath))) {
          result.cacheBytes += stats.size;
        }
      } catch (error) {
        result.partial = true;
        if (result.issues.length < 5) {
          result.issues.push(
            isNodeError(error) && error.code ? `Tidak dapat membaca sebagian file (${error.code}).` : 'Tidak dapat membaca sebagian file.'
          );
        }
      }
    }
  }

  return result;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await mapper(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

function getOptimizationRecommendations(
  targets: Array<{
    websiteBytes: number | null;
    cacheBytes: number | null;
    partial: boolean;
    database: DatabaseUsage;
    emailStatus: 'available' | 'not_found' | 'unavailable';
  }>,
  serverPaths: Array<{ category: string; sizeBytes: number | null; partial: boolean }>,
  disk: { total: number; available: number } | null
): string[] {
  const recommendations: string[] = [];
  const memoryTotal = os.totalmem();
  const memoryFree = os.freemem();

  if (memoryTotal > 0 && memoryFree / memoryTotal < 0.1) {
    recommendations.push('RAM tersedia di bawah 10%; periksa proses yang menggunakan memori.');
  }
  if (disk && disk.total > 0 && disk.available / disk.total < 0.1) {
    recommendations.push('Ruang disk tersedia di bawah 10%; tinjau retensi arsip dan penggunaan disk.');
  }
  if (targets.some((target) => target.partial)) {
    recommendations.push('Sebagian pemindaian dibatasi atau tidak dapat dibaca; periksa izin/path website.');
  }
  if (targets.some((target) => target.database.status === 'unavailable' || target.emailStatus === 'unavailable')) {
    recommendations.push('Sebagian ukuran database/email tidak dapat diakses; periksa layanan dan izin baca.');
  }
  if (targets.some((target) => (target.cacheBytes || 0) > 1024 ** 3)) {
    recommendations.push('Cache lebih dari 1 GB terdeteksi; tinjau manual sebelum membersihkannya.');
  }
  if (serverPaths.some((target) => target.partial)) {
    recommendations.push('Sebagian cache/log server dibatasi atau tidak dapat dibaca; periksa izin/path.');
  }
  if (serverPaths.some((target) => (target.sizeBytes || 0) > 1024 ** 3)) {
    recommendations.push('Cache atau log server lebih dari 1 GB terdeteksi; tinjau rotasi log dan retensi.');
  }
  if (recommendations.length === 0) {
    recommendations.push('Tidak ada ambang peringatan yang terlewati pada pemeriksaan ini.');
  }

  return recommendations;
}

export function createStorageUsageRouter(dependencies: StorageRouterDependencies) {
  const router = express.Router();
  const { requireAuth, requireAdmin, getTargets, getDatabaseUsage } = dependencies;

  router.get('/api/storage-usage', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    try {
      const history = loadStorageUsageHistory();
      const response: StorageUsageHistoryResponse = { latest: history[0] || null, history };
      res.setHeader('Cache-Control', 'no-store');
      res.json(response);
    } catch (error) {
      console.error('Gagal membaca riwayat penggunaan penyimpanan:', error);
      res.status(500).json({ error: 'Gagal membaca riwayat penggunaan penyimpanan.' });
    }
  });

  router.post('/api/storage-usage/scan', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const targets = getTargets().filter(
        (target) => DOMAIN_REGEX.test(target.domain) && path.isAbsolute(target.path)
      );
      const websites: StorageUsageReport['websites'] = await mapWithConcurrency(
        targets,
        MAX_CONCURRENT_TARGETS,
        async (target) => {
          const websitePromise = safeScanDirectory(target.path);
          const domainHomePath = path.join('/home', target.domain);
          const domainHomePromise = safeScanDirectory(domainHomePath);
          const emailPromise = safeScanDirectory(path.join('/home', target.domain, 'mail'));
          const additionalPathPromises = (target.additionalPaths || [])
            .filter((additionalPath) => path.isAbsolute(additionalPath))
            .map((additionalPath) => safeScanDirectory(additionalPath));
          const databasePromise = getDatabaseUsage(target.path);
          const [websiteResult, domainHomeResult, emailResult, additionalPathResults, databaseResult] = await Promise.all([
            websitePromise,
            domainHomePromise,
            emailPromise,
            Promise.all(additionalPathPromises),
            databasePromise.catch((): DatabaseUsage => ({
              status: 'unavailable',
              database: null,
              sizeBytes: null,
              message: 'Gagal memeriksa ukuran database.',
            })),
          ]);
          const website = websiteResult.scan;
          const email = emailResult.scan;
          const additionalScans = additionalPathResults
            .map((result, index) => ({ ...result, path: target.additionalPaths?.[index] || '' }));
          const scanIssues = [
            ...(website?.issues ?? []),
            ...(websiteResult.error ? [websiteResult.error] : []),
            ...additionalScans.flatMap((result) => result.scan?.issues || []),
            ...additionalScans.flatMap((result) => result.error ? [result.error] : []),
          ];
          if (!website && !websiteResult.error) {
            scanIssues.push('Direktori website tidak ditemukan.');
          }
          const websiteStatus: 'available' | 'unavailable' | 'not_found' = website
            ? 'available'
            : websiteResult.error
              ? 'unavailable'
              : 'not_found';
          const emailStatus: 'available' | 'not_found' | 'unavailable' = emailResult.error
            ? 'unavailable'
            : email
              ? 'available'
              : 'not_found';
          return {
            domain: target.domain,
            path: target.path,
            additionalPaths: additionalScans.filter((result) => result.scan).map((result) => result.path),
            websiteStatus,
            websiteBytes: website
              ? website.sizeBytes + additionalScans.reduce((sum, result) => sum + (result.scan?.sizeBytes || 0), 0)
              : null,
            domainHomePath,
            domainHomeBytes: domainHomeResult.scan?.sizeBytes ?? null,
            domainHomeStatus: domainHomeResult.error
              ? 'unavailable'
              : domainHomeResult.scan
                ? 'available'
                : 'not_found',
            domainHomePartial: domainHomeResult.scan?.partial ?? Boolean(domainHomeResult.error),
            domainHomeIssues: [
              ...(domainHomeResult.scan?.issues ?? []),
              ...(domainHomeResult.error ? [domainHomeResult.error] : []),
            ],
            cacheBytes: website
              ? website.cacheBytes + additionalScans.reduce((sum, result) => sum + (result.scan?.cacheBytes || 0), 0)
              : null,
            entriesScanned: (website?.entriesScanned ?? 0) +
              additionalScans.reduce((sum, result) => sum + (result.scan?.entriesScanned || 0), 0),
            partial:
              (website?.partial ?? Boolean(websiteResult.error)) ||
              (domainHomeResult.scan?.partial ?? Boolean(domainHomeResult.error)) ||
              additionalScans.some((result) => result.scan?.partial || result.error),
            scanIssues,
            database: databaseResult,
            emailBytes: email?.sizeBytes ?? null,
            emailStatus,
            emailMessage: emailResult.error,
          };
        }
      );

      const serverStorageLocations: ServerStoragePath[] = process.platform === 'linux'
        ? [
            ...SERVER_STORAGE_PATHS,
            ...targets.map((target) => ({
              category: `Log website · ${target.domain}`,
              path: path.join('/home', target.domain, 'logs'),
            })),
          ]
        : [];
      const serverPaths: StorageUsageReport['serverPaths'] = await mapWithConcurrency(
        serverStorageLocations,
        MAX_CONCURRENT_TARGETS,
        async (location) => {
          const result = await safeScanDirectory(location.path, true);
          return {
            ...location,
            sizeBytes: result.scan?.sizeBytes ?? null,
            status: result.error ? 'unavailable' : result.scan ? 'available' : 'not_found',
            partial: result.scan?.partial ?? Boolean(result.error),
            entriesScanned: result.scan?.entriesScanned ?? 0,
            issues: [...(result.scan?.issues ?? []), ...(result.error ? [result.error] : [])],
          };
        }
      );

      let disk: { total: number; available: number } | null = null;
      try {
        const stats = await fs.statfs(process.cwd());
        disk = {
          total: stats.blocks * stats.bsize,
          available: stats.bavail * stats.bsize,
        };
      } catch (error) {
        console.error('Gagal membaca kapasitas disk untuk audit optimasi:', error);
      }

      const report: StorageUsageReport = {
        scannedAt: new Date().toISOString(),
        auditMode: 'read-only',
        websites,
        serverPaths,
        recommendations: getOptimizationRecommendations(websites, serverPaths, disk),
      };
      const history = saveStorageUsageReport(report);
      const response: StorageUsageHistoryResponse = { latest: history[0] || null, history };
      res.setHeader('Cache-Control', 'no-store');
      res.json(response);
    } catch (error) {
      console.error('Gagal memindai penggunaan penyimpanan website:', error);
      res.status(500).json({ error: 'Gagal memindai penggunaan penyimpanan website.' });
    }
  });

  return router;
}
