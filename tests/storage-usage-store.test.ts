import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  loadStorageUsageHistory,
  MAX_STORAGE_USAGE_HISTORY,
  saveStorageUsageReport,
} from '../src/lib/storage-usage-store.ts';
import type { StorageUsageReport } from '../src/types/backup.ts';

function makeReport(index: number): StorageUsageReport {
  return {
    scannedAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    auditMode: 'read-only',
    websites: [],
    serverPaths: [],
    recommendations: [`Hasil pemeriksaan ${index}`],
  };
}

test('persists storage report contents for loading after a page reload', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-storage-history-'));
  const filePath = path.join(root, 'storage-usage-history.json');
  try {
    const report = makeReport(0);
    saveStorageUsageReport(report, filePath);

    assert.deepEqual(loadStorageUsageHistory(filePath), [report]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('keeps only the latest 20 storage reports in newest-first order', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-storage-history-'));
  const filePath = path.join(root, 'storage-usage-history.json');
  try {
    for (let index = 0; index < MAX_STORAGE_USAGE_HISTORY + 3; index += 1) {
      saveStorageUsageReport(makeReport(index), filePath);
    }

    const history = loadStorageUsageHistory(filePath);
    assert.equal(history.length, MAX_STORAGE_USAGE_HISTORY);
    assert.deepEqual(history[0], makeReport(MAX_STORAGE_USAGE_HISTORY + 2));
    assert.deepEqual(history.at(-1), makeReport(3));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
