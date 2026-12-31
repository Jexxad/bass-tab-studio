import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findFirst, nearbyHosts } from '../utils/findServer.ts';

test('nearby hosts cover the home network without the phone itself', () => {
  const hosts = nearbyHosts('192.168.1.20');
  assert.equal(hosts.length, 253);
  assert.ok(hosts.includes('192.168.1.1') && hosts.includes('192.168.1.254') && !hosts.includes('192.168.1.20'));
  for (const ip of ['0.0.0.0', '8.8.8.8', '172.32.0.1', '100.64.0.9', '', 'fe80::1']) assert.deepEqual(nearbyHosts(ip), []);
});

test('the search returns the server without waiting for silent hosts', async () => {
  const hosts = nearbyHosts('10.0.2.16');
  const probe = (host: string) =>
    host === '10.0.2.2' ? Promise.resolve(host) : new Promise<string>((_, reject) => setTimeout(reject, 200));
  const started = performance.now();
  assert.equal(await findFirst(hosts, probe), '10.0.2.2');
  assert.ok(performance.now() - started < 150);
});

test('the search tries every host and reports when none answers', async () => {
  let tried = 0;
  assert.equal(await findFirst(nearbyHosts('10.0.0.5'), async () => { tried++; throw new Error('silent'); }), null);
  assert.equal(tried, 253);
});
