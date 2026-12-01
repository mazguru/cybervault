import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { scanDirectoryUsage } from '../src/server-routes/storage-usage.ts';

test('scans website bytes and recognized cache directories', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-storage-test-'));
  try {
    fs.mkdirSync(path.join(root, 'public'), { recursive: true });
    fs.mkdirSync(path.join(root, 'storage', 'framework', 'cache'), { recursive: true });
    fs.mkdirSync(path.join(root, 'bootstrap', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(root, 'public', 'index.php'), Buffer.alloc(7));
    fs.writeFileSync(path.join(root, 'storage', 'framework', 'cache', 'entry'), Buffer.alloc(13));
    fs.writeFileSync(path.join(root, 'bootstrap', 'cache', 'config.php'), Buffer.alloc(5));

    const result = await scanDirectoryUsage(root);

    assert(result);
    assert.equal(result.sizeBytes, 25);
    assert.equal(result.cacheBytes, 18);
    assert.equal(result.partial, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('returns no usage for an unconfigured directory', async () => {
  const missingPath = path.join(os.tmpdir(), `cybervault-missing-${Date.now()}`);
  assert.equal(await scanDirectoryUsage(missingPath), null);
});
