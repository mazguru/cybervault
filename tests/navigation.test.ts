import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getViewFromPath, VIEW_PATHS } from '../src/lib/navigation.ts';

test('resolves every page from its reload-safe URL', () => {
  for (const [view, pathname] of Object.entries(VIEW_PATHS)) {
    assert.equal(getViewFromPath(pathname), view);
  }
});

test('unknown paths fall back to the dashboard', () => {
  assert.equal(getViewFromPath('/unknown'), 'overview');
});

test('resolves the server users page from its reload-safe URL', () => {
  assert.equal(getViewFromPath('/server-users'), 'serverUsers');
});
