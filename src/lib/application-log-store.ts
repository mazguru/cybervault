import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ApplicationLogEntry } from '../types/backup.ts';

export const MAX_APPLICATION_LOGS = 1000;

const APPLICATION_LOGS_FILE = path.resolve(process.cwd(), 'data', 'application-logs.json');

function isApplicationLogEntry(value: unknown): value is ApplicationLogEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.timestamp === 'string' &&
    ['INFO', 'WARN', 'ERROR'].includes(String(entry.level)) &&
    typeof entry.message === 'string'
  );
}

function writeLogFile(filePath: string, entries: ApplicationLogEntry[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp.${process.pid}.${crypto.randomUUID()}`;
  fs.writeFileSync(tempPath, JSON.stringify(entries, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tempPath, filePath);
}

export function readApplicationLogs(filePath = APPLICATION_LOGS_FILE): ApplicationLogEntry[] {
  if (!fs.existsSync(filePath)) return [];
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  if (!Array.isArray(parsed) || !parsed.every(isApplicationLogEntry)) {
    throw new Error('File data/application-logs.json berisi format log yang tidak valid.');
  }
  return parsed.slice(0, MAX_APPLICATION_LOGS);
}

export function appendApplicationLog(
  message: string,
  level: ApplicationLogEntry['level'] = 'INFO',
  filePath = APPLICATION_LOGS_FILE
): ApplicationLogEntry {
  const entry: ApplicationLogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    level,
    message,
  };
  writeLogFile(filePath, [entry, ...readApplicationLogs(filePath)].slice(0, MAX_APPLICATION_LOGS));
  return entry;
}
