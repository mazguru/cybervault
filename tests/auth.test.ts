import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { clearAllTokens, getSessionToken, restoreSession, setSessionToken } from '../src/lib/auth.ts';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'window', {
  value: {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  },
  configurable: true,
});
const originalFetch = globalThis.fetch;

afterEach(() => {
  clearAllTokens();
  storage.clear();
  globalThis.fetch = originalFetch;
});

test('restores a persisted session using the verified server identity', async () => {
  storage.set('cybervault_session_token', 'saved-token');
  globalThis.fetch = async (input, init) => {
    assert.equal(input, '/api/auth/me');
    assert.deepEqual(init?.headers, { Authorization: 'Bearer saved-token' });
    return Response.json({
      user: {
        sub: 'local:admin',
        userId: 'user-123',
        authMethod: 'local',
        displayName: 'admin',
        role: 'super_admin',
      },
    });
  };
  assert.deepEqual(await restoreSession(), {
    token: 'saved-token',
    user: {
      id: 'user-123',
      username: 'admin',
      authMethod: 'local',
      displayName: 'admin',
      role: 'super_admin',
    },
  });
});

test('removes expired sessions and clears stored credentials on logout', async () => {
  setSessionToken('expired-token');
  globalThis.fetch = async () => new Response(null, { status: 401 });
  assert.equal(await restoreSession(), null);
  assert.equal(getSessionToken(), null);
  setSessionToken('new-token');
  clearAllTokens();
  assert.equal(getSessionToken(), null);
  assert.equal(storage.size, 0);
});

test('keeps the session for retry when the server is unavailable', async () => {
  setSessionToken('saved-token');
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(restoreSession(), /HTTP 503/);
  assert.equal(getSessionToken(), 'saved-token');
});
