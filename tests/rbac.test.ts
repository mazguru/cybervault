import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

test('enforces user roles on protected routes and profile access', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-rbac-test-'));
  const binary = path.resolve('dist', 'server.cjs');
  const adminPassword = randomBytes(24).toString('hex');
  const portServer = net.createServer();
  await new Promise<void>((resolve) => portServer.listen(0, '127.0.0.1', resolve));
  const address = portServer.address();
  assert(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) => portServer.close((err) => err ? reject(err) : resolve()));

  let server: ChildProcess | undefined;
  let output = '';
  const base = `http://127.0.0.1:${port}`;
  const start = async () => {
    server = spawn(process.execPath, [binary], {
      cwd: dir,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        ADMIN_USERNAME: 'rootadmin',
        ADMIN_PASSWORD: adminPassword,
        SESSION_SECRET: randomBytes(32).toString('hex'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout?.on('data', (data: Buffer) => { output += data.toString(); });
    server.stderr?.on('data', (data: Buffer) => { output += data.toString(); });
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw new Error(`Server exited: ${output}`);
      try {
        const response = await fetch(`${base}/api/auth/status`);
        if (response.ok) return;
      } catch {
        await delay(50);
      }
    }
    throw new Error(`Server did not start: ${output}`);
  };
  const stop = async () => {
    if (!server || server.exitCode !== null) return;
    const processToStop = server;
    const exited = new Promise<void>((resolve) => processToStop.once('exit', () => resolve()));
    processToStop.kill();
    await exited;
  };

  try {
    await start();
    const adminLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rootadmin', password: adminPassword }),
    });
    assert.equal(adminLogin.status, 200);
    const { token: adminToken, user: adminUser } = await adminLogin.json() as {
      token: string;
      user: { id: string };
    };
    const adminHeaders = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };

    const anonymousUsers = await fetch(`${base}/api/users`);
    assert.equal(anonymousUsers.status, 401);
    assert.equal((await fetch(`${base}/api/server-users`)).status, 401);

    const readerPassword = randomBytes(12).toString('hex');
    const createUser = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        username: 'reader',
        displayName: 'Read User',
        password: readerPassword,
        role: 'user',
      }),
    });
    assert.equal(createUser.status, 201);
    const createdUser = (await createUser.json() as { user: { id: string } }).user;

    const readerLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'reader',
        password: readerPassword,
      }),
    });
    assert.equal(readerLogin.status, 200);
    const { token: readerToken } = await readerLogin.json() as { token: string };
    const readerHeaders = { Authorization: `Bearer ${readerToken}`, 'Content-Type': 'application/json' };

    const configResponse = await fetch(`${base}/api/config`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        cyberpanelUrl: 'https://panel.example.com',
        cyberpanelUsername: 'panel-admin',
        domains: ['site.example.com'],
      }),
    });
    assert.equal(configResponse.status, 200);

    assert.equal((await fetch(`${base}/api/users`, { headers: readerHeaders })).status, 403);
    assert.equal((await fetch(`${base}/api/server-users`, { headers: readerHeaders })).status, 403);
    assert.equal((await fetch(`${base}/api/application-logs`, { headers: readerHeaders })).status, 403);
    assert.equal((await fetch(`${base}/api/storage-usage/scan`, {
      method: 'POST',
      headers: readerHeaders,
    })).status, 403);
    assert.equal((await fetch(`${base}/api/config`, {
      method: 'PUT',
      headers: readerHeaders,
      body: JSON.stringify({ serverName: 'unauthorized' }),
    })).status, 403);

    const profileResponse = await fetch(`${base}/api/profile`, { headers: readerHeaders });
    assert.equal(profileResponse.status, 200);
    const profile = await profileResponse.json() as { profile: { role: string; displayName: string } };
    assert.equal(profile.profile.role, 'user');
    assert.equal(profile.profile.displayName, 'Read User');

    const serverUsersResponse = await fetch(`${base}/api/server-users`, { headers: adminHeaders });
    if (process.platform === 'linux') {
      assert.equal(serverUsersResponse.status, 200);
      const serverUsers = await serverUsersResponse.json() as {
        users: Array<{ username: string; uid: number; gid: number; home: string; shell: string }>;
      };
      assert(Array.isArray(serverUsers.users));
    } else {
      assert.equal(serverUsersResponse.status, 501);
    }

    const stateResponse = await fetch(`${base}/api/state`, { headers: readerHeaders });
    assert.equal(stateResponse.status, 200);
    const state = await stateResponse.json() as {
      config: { cyberpanelUrl: string; cyberpanelUsername: string; domains: string[] };
    };
    assert.equal(state.config.cyberpanelUrl, '');
    assert.equal(state.config.cyberpanelUsername, '');
    assert.deepEqual(state.config.domains, []);

    const changedPassword = randomBytes(16).toString('hex');
    const wrongPassword = await fetch(`${base}/api/profile/password`, {
      method: 'PATCH',
      headers: readerHeaders,
      body: JSON.stringify({ currentPassword: 'incorrect-password', newPassword: changedPassword }),
    });
    assert.equal(wrongPassword.status, 401);
    const passwordUpdate = await fetch(`${base}/api/profile/password`, {
      method: 'PATCH',
      headers: readerHeaders,
      body: JSON.stringify({ currentPassword: readerPassword, newPassword: changedPassword }),
    });
    assert.equal(passwordUpdate.status, 200);
    const oldPasswordLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'reader', password: readerPassword }),
    });
    assert.equal(oldPasswordLogin.status, 401);
    const newPasswordLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'reader', password: changedPassword }),
    });
    assert.equal(newPasswordLogin.status, 200);

    for (let attempt = 0; attempt < 5; attempt++) {
      const failedLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'reader', password: 'wrong-password' }),
      });
      assert.equal(failedLogin.status, 401);
    }
    const limitedLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'reader', password: changedPassword }),
    });
    assert.equal(limitedLogin.status, 429);
    assert(Number(limitedLogin.headers.get('retry-after')) > 0);

    const updateProfile = await fetch(`${base}/api/profile`, {
      method: 'PATCH',
      headers: readerHeaders,
      body: JSON.stringify({ displayName: 'Updated Reader' }),
    });
    assert.equal(updateProfile.status, 200);

    const protectedLastAdmin = await fetch(`${base}/api/users/${encodeURIComponent(adminUser.id)}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(protectedLastAdmin.status, 409);

    const activateAdmin = await fetch(`${base}/api/users/${encodeURIComponent(createdUser.id)}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(activateAdmin.status, 200);
    const activatedUser = (await activateAdmin.json() as { user: { id: string } }).user;
    assert.equal((await fetch(`${base}/api/application-logs`, { headers: readerHeaders })).status, 200);
    assert.equal((await fetch(`${base}/api/users`, { headers: readerHeaders })).status, 403);

    const revokeAdmin = await fetch(`${base}/api/users/${encodeURIComponent(activatedUser.id)}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'rejected' }),
    });
    assert.equal(revokeAdmin.status, 200);
    assert.equal((await fetch(`${base}/api/application-logs`, { headers: readerHeaders })).status, 401);
  } finally {
    await stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
