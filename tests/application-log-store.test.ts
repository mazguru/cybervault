import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  appendApplicationLog,
  MAX_APPLICATION_LOGS,
  readApplicationLogs,
} from '../src/lib/application-log-store.ts';

test('persists application activity and keeps the newest 1,000 entries', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-app-logs-'));
  const filePath = path.join(root, 'application-logs.json');
  try {
    const existing = Array.from({ length: MAX_APPLICATION_LOGS }, (_, arrayIndex) => {
      const index = MAX_APPLICATION_LOGS - arrayIndex - 1;
      return {
        id: `existing-${index}`,
        timestamp: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
        level: 'INFO' as const,
        message: `Aktivitas ${index}`,
      };
    });
    fs.writeFileSync(filePath, JSON.stringify(existing));

    const added = appendApplicationLog('POST /api/config selesai dengan HTTP 200.', 'INFO', filePath);
    const logsAfterReload = readApplicationLogs(filePath);

    assert.equal(logsAfterReload.length, MAX_APPLICATION_LOGS);
    assert.deepEqual(logsAfterReload[0], added);
    assert.equal(logsAfterReload.at(-1)?.id, 'existing-1');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
