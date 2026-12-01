import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('Google self-registration waits for Super Admin approval before issuing a session', async () => {
  const originalCwd = process.cwd();
  const originalFetch = globalThis.fetch;
  const originalAllowedEmails = process.env.ALLOWED_GOOGLE_EMAILS;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-google-registration-'));
  process.chdir(dir);
  delete process.env.ALLOWED_GOOGLE_EMAILS;

  const [{ createAuthRouter }, storeModule] = await Promise.all([
    import('../src/server-routes/auth.ts'),
    import('../server-store.ts'),
  ]);
  const app = express();
  app.use(express.json());
  app.use(createAuthRouter({
    requireAuth: (_req, _res, next) => next(),
    getEnvAdminCredentials: () => null,
    getGoogleClientId: () => 'test-client-id',
    signSessionToken: () => 'test-session-token',
    timingSafeTextEqual: (left, right) => left === right,
    isCyberPanelHost: () => false,
    isRcloneRemoteReady: async () => false,
  }));
  const server = app.listen(0, '127.0.0.1');
  const address = server.address();
  assert(address && typeof address !== 'string');

  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith('https://www.googleapis.com/')) {
      return Response.json({
        sub: 'google-subject-1',
        email: 'new.user@example.com',
        email_verified: true,
        name: 'New User',
      });
    }
    return originalFetch(input, init);
  };

  try {
    const endpoint = `http://127.0.0.1:${address.port}/api/auth/google`;
    const request = () => originalFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: 'short-lived-test-token' }),
    });

    const pending = await request();
    assert.equal(pending.status, 202);
    assert.deepEqual(await pending.json(), {
      pendingApproval: true,
      message: 'Pendaftaran diterima dan menunggu persetujuan Super Admin.',
    });

    const store = storeModule.loadStore();
    assert.equal(store.users.length, 1);
    assert.equal(store.users[0].status, 'pending');
    assert.equal(store.users[0].role, 'user');
    assert.equal(store.users[0].googleAccount?.subject, 'google-subject-1');

    const repeatedPending = await request();
    assert.equal(repeatedPending.status, 202);
    assert.equal(storeModule.loadStore().users.length, 1);

    store.users[0].status = 'active';
    storeModule.saveStore(store);
    const approvedLogin = await request();
    assert.equal(approvedLogin.status, 200);
    const session = await approvedLogin.json() as { token: string; user: { role: string } };
    assert.equal(session.token, 'test-session-token');
    assert.equal(session.user.role, 'user');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve())
    );
    globalThis.fetch = originalFetch;
    if (originalAllowedEmails === undefined) delete process.env.ALLOWED_GOOGLE_EMAILS;
    else process.env.ALLOWED_GOOGLE_EMAILS = originalAllowedEmails;
    process.chdir(originalCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
