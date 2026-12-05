import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNativeCyberPanelBackupForDomain } from '../src/server-routes/integrations.ts';

test('native CyberPanel restore archives must match the selected domain', () => {
  assert.equal(
    isNativeCyberPanelBackupForDomain('backup-example.com-20261205-1713.tar.gz', 'example.com'),
    true
  );
  assert.equal(
    isNativeCyberPanelBackupForDomain('backup-example.com-20261205-1713.tar.gz', 'other.example.com'),
    false
  );
});

test('native CyberPanel restore rejects unsafe filenames and invalid domains', () => {
  assert.equal(
    isNativeCyberPanelBackupForDomain('../backup-example.com-20261205.tar.gz', 'example.com'),
    false
  );
  assert.equal(
    isNativeCyberPanelBackupForDomain('backup-example.com-20261205.tar.gz', '../example.com'),
    false
  );
  assert.equal(
    isNativeCyberPanelBackupForDomain('cyberpanel-backup-example.com.tar.gz', 'example.com'),
    false
  );
});
