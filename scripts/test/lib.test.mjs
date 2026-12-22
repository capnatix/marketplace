import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, compareEntries, canonicalJson, sha256, validatorCommit } from '../lib.mjs';

test('versions order numerically, releases after pre-releases', () => {
  assert.ok(compareVersions('1.2.0', '1.10.0') < 0);
  assert.ok(compareVersions('1.0.0-rc.1', '1.0.0') < 0);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
});

test('entries sort by key then version', () => {
  const rows = [{ key: 'b', version: '1.0.0' }, { key: 'a', version: '1.10.0' }, { key: 'a', version: '1.2.0' }];
  assert.deepEqual(rows.sort(compareEntries).map((r) => `${r.key}@${r.version}`), ['a@1.2.0', 'a@1.10.0', 'b@1.0.0']);
});

test('canonical JSON is 2-space, LF, one trailing newline', () => {
  assert.equal(canonicalJson({ a: [1] }), '{\n  "a": [\n    1\n  ]\n}\n');
  assert.equal(sha256(Buffer.from('a')).length, 64);
});

test('the validator commit comes from CAPNATIX_COMMIT, else the checkout', () => {
  const sha = 'a'.repeat(40);
  assert.equal(validatorCommit({ CAPNATIX_COMMIT: sha }), sha);
  assert.throws(() => validatorCommit({ CAPNATIX_COMMIT: 'main' }), /40-character/);
  assert.throws(() => validatorCommit({}), /CAPNATIX_DIR/);
  if (process.env.CAPNATIX_DIR) assert.match(validatorCommit({ CAPNATIX_DIR: process.env.CAPNATIX_DIR }), /^[0-9a-f]{40}$/);
});

test('the live index baseline: 404 is allowed, other failures stop', async () => {
  const { fetchPrevious } = await import('../fetch-previous.mjs');
  const reply = (status, body = '') => async () => ({ status, text: async () => body });
  assert.equal(await fetchPrevious({ host: 'h', fetchFn: reply(404) }), null);
  assert.equal(await fetchPrevious({ host: 'h', fetchFn: reply(200, '{}') }), '{}');
  await assert.rejects(fetchPrevious({ host: 'h', fetchFn: reply(503) }), /503/);
});
