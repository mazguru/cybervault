import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

test('backup status survives disconnect and interrupted runs are recorded on restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-backup-test-'));
  const binary = path.resolve('dist', 'server.cjs');
  const password = randomBytes(24).toString('hex');
  const secret = randomBytes(32).toString('hex');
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
      env: { ...process.env, NODE_ENV: 'production', PORT: String(port), ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: password, SESSION_SECRET: secret },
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
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password }),
    });
    assert.equal(login.status, 200);
    const { token } = await login.json() as { token: string };
    const headers = { Authorization: `Bearer ${token}` };
    const request = () => fetch(`${base}/api/backup/run`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domains: ['example.com'], cyberpanelUrl: '', includeFiles: false, includeDatabases: false,
        includeEmails: false, includeSslDns: false,
      }),
    });
    const response = await request();
    assert.equal(response.status, 200);
    const status = await fetch(`${base}/api/backup/status`, { headers });
    const running = await status.json() as { run: { id: string; status: string; logs: unknown[] } };
    assert.equal(running.run.status, 'running');
    assert(running.run.logs.length > 0);
    assert.equal((await request()).status, 409);
    assert.equal((await fetch(`${base}/api/backup/logs`, { method: 'DELETE', headers })).status, 409);
    await response.body?.cancel();

    let completed: { id: string; status: string; logs: unknown[] } | undefined;
    for (let i = 0; i < 100; i++) {
      const state = await (await fetch(`${base}/api/backup/status`, { headers })).json() as { run: typeof running.run };
      if (state.run.status !== 'running') {
        completed = state.run;
        break;
      }
      await delay(50);
    }
    assert(completed, 'backup did not finish after the client disconnected');
    assert.equal(completed.id, running.run.id);
    assert.equal(completed.status, 'completed');
    assert(completed.logs.length > 0);

    const dbPath = path.join(dir, 'data', 'cybervault-db.json');
    const logsPath = path.join(dir, 'data', 'backup-logs.json');
    const persistedDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    assert.equal(persistedDb.runs[0].id, completed.id);
    assert.equal('logs' in persistedDb.runs[0], false);
    const persistedLogs = JSON.parse(fs.readFileSync(logsPath, 'utf8'));
    assert.deepEqual(persistedLogs[completed.id], completed.logs);

    await stop();
    const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    db.runs[0].status = 'running';
    fs.writeFileSync(dbPath, JSON.stringify(db));
    await start();
    const restored = await (await fetch(`${base}/api/backup/status`, { headers })).json() as { run: typeof running.run };
    assert.equal(restored.run.status, 'failed');
    assert(restored.run.logs.length > completed.logs.length);
    assert.equal((await fetch(`${base}/api/backup/logs`, { method: 'DELETE', headers })).status, 204);
    const cleared = await (await fetch(`${base}/api/backup/status`, { headers })).json() as { run: typeof running.run };
    assert.equal(cleared.run.logs.length, 0);
    const clearedDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    assert.equal('logs' in clearedDb.runs[0], false);
    const clearedLogs = JSON.parse(fs.readFileSync(logsPath, 'utf8'));
    assert.deepEqual(clearedLogs[restored.run.id], []);
  } finally {
    await stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
