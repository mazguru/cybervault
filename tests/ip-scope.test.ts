import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getIpScope } from '../src/lib/ip-scope.ts';

test('labels local IPv4 and IPv6 interface addresses', () => {
  assert.equal(getIpScope('172.16.0.2', 'IPv4'), 'local');
  assert.equal(getIpScope('192.168.100.37', 'IPv4'), 'local');
  assert.equal(getIpScope('fe80::5aab:95a9:5c8a:5307', 'IPv6'), 'local');
});

test('labels globally routable IPv4 and IPv6 interface addresses as public', () => {
  assert.equal(getIpScope('8.8.8.8', 'IPv4'), 'public');
  assert.equal(getIpScope('2606:4700:cf1:1000::1', 'IPv6'), 'public');
});

test('does not label special-purpose or invalid addresses as public', () => {
  assert.equal(getIpScope('100.64.0.1', 'IPv4'), 'unknown');
  assert.equal(getIpScope('2001:db8::1', 'IPv6'), 'unknown');
  assert.equal(getIpScope('not-an-ip', 'IPv4'), 'unknown');
});
