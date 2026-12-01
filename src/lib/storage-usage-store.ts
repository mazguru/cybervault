import fs from 'node:fs';
import path from 'node:path';
import type { StorageUsageReport } from '../types/backup.ts';

export const MAX_STORAGE_USAGE_HISTORY = 20;

const STORAGE_USAGE_FILE = path.resolve(process.cwd(), 'data', 'storage-usage-history.json');

function isStorageUsageReport(value: unknown): value is StorageUsageReport {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const report = value as Record<string, unknown>;
  return (
    typeof report.scannedAt === 'string' &&
    report.auditMode === 'read-only' &&
    Array.isArray(report.websites) &&
    Array.isArray(report.serverPaths) &&
    Array.isArray(report.recommendations)
  );
}

function writeJsonFile(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tempPath, JSON.stringify(value, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tempPath, filePath);
}

export function loadStorageUsageHistory(filePath = STORAGE_USAGE_FILE): StorageUsageReport[] {
  if (!fs.existsSync(filePath)) return [];

  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  if (!Array.isArray(parsed) || !parsed.every(isStorageUsageReport)) {
    throw new Error('File data/storage-usage-history.json berisi format riwayat yang tidak valid.');
  }
  return parsed.slice(0, MAX_STORAGE_USAGE_HISTORY);
}

export function saveStorageUsageReport(
  report: StorageUsageReport,
  filePath = STORAGE_USAGE_FILE
): StorageUsageReport[] {
  const history = [
    report,
    ...loadStorageUsageHistory(filePath).filter((item) => item.scannedAt !== report.scannedAt),
  ].slice(0, MAX_STORAGE_USAGE_HISTORY);
  writeJsonFile(filePath, history);
  return history;
}
