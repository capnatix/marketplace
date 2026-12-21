import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { generateKeyPairSync } from 'node:crypto';
import { signDist } from '../sign.mjs';
import { verifyDist } from '../verify.mjs';
import { KEYS_FORMAT, parseKeysFile, publicKeyOf } from '../signing.mjs';

const pair = () => {
  const { privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  return { pem, ...publicKeyOf(pem) };
};
const keysFile = (dir, keys) => {
  const f = path.join(dir, 'keys.json');
  fs.writeFileSync(f, JSON.stringify({ format: KEYS_FORMAT, formatVersion: 1, keys }));
  return f;
};
function dist() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-sign-'));
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'dist/index.json'), '{"format":"capnatix-marketplace-index","sequence":1}\n');
  return { dir, dist: path.join(dir, 'dist') };
}

test('the committed keys file is valid and holds the production key', () => {
  const keys = parseKeysFile(fs.readFileSync(new URL('../../keys/marketplace-public-keys.json', import.meta.url), 'utf8'));
  assert.equal(keys.length, 1);
  assert.equal(keys[0], 'MCowBQYDK2VwAyEAyrrWQbIODBRLzwmC3oTGEOWpmIKncST3z3Nch4rrFmg=');
});

test('sign then verify round-trips against the matching public key', () => {
  const k = pair(); const d = dist();
  assert.equal(signDist({ dist: d.dist, env: { MARKETPLACE_SIGNING_KEY: k.pem } }).signed, true);
  const sig = JSON.parse(fs.readFileSync(path.join(d.dist, 'index.json.sig'), 'utf8'));
  assert.equal(sig.signatures[0].kid, k.kid);
  assert.equal(k.kid.length, 16);
  assert.equal(verifyDist({ dist: d.dist, keysFile: keysFile(d.dir, [k.spki]), env: {} }).verified, true);
});

test('verify fails on tampered bytes, a different key, or no committed key', () => {
  const k = pair(); const other = pair(); const d = dist();
  signDist({ dist: d.dist, env: { MARKETPLACE_SIGNING_KEY: k.pem } });
  assert.equal(verifyDist({ dist: d.dist, keysFile: keysFile(d.dir, [other.spki]), env: {} }).ok, false);
  assert.equal(verifyDist({ dist: d.dist, keysFile: keysFile(d.dir, []), env: {} }).ok, false);
  fs.appendFileSync(path.join(d.dist, 'index.json'), ' ');
  assert.equal(verifyDist({ dist: d.dist, keysFile: keysFile(d.dir, [k.spki]), env: {} }).ok, false);
});

test('rotation: either of two committed keys verifies', () => {
  const a = pair(); const b = pair(); const d = dist();
  signDist({ dist: d.dist, env: { MARKETPLACE_SIGNING_KEY: b.pem } });
  assert.equal(verifyDist({ dist: d.dist, keysFile: keysFile(d.dir, [a.spki, b.spki]), env: {} }).ok, true);
});

test('without a key: skipped by default, a failure when REQUIRE_SIGNING=true', () => {
  const d = dist(); const kf = keysFile(d.dir, []);
  assert.deepEqual([signDist({ dist: d.dist, env: {} }).ok, signDist({ dist: d.dist, env: {} }).signed], [true, false]);
  assert.equal(signDist({ dist: d.dist, env: { REQUIRE_SIGNING: 'true' } }).ok, false);
  assert.equal(verifyDist({ dist: d.dist, keysFile: kf, env: {} }).ok, true);
  assert.equal(verifyDist({ dist: d.dist, keysFile: kf, env: { REQUIRE_SIGNING: 'true' } }).ok, false);
  assert.equal(fs.existsSync(path.join(d.dist, 'index.json.sig')), false);
});

const APP_VERIFIER = process.env.CAPNATIX_DIR && path.join(path.resolve(process.env.CAPNATIX_DIR), 'app/backend/src/services/reports/marketplace-signature.js');
const APP_SKIP = !process.env.CAPNATIX_DIR ? 'CAPNATIX_DIR is not set; skipped'
  : (fs.existsSync(APP_VERIFIER) ? false : 'marketplace-signature.js is not in this checkout; skipped');

test('the app verifier accepts what sign.mjs writes', { skip: APP_SKIP }, () => {
  const req = createRequire(path.join(path.resolve(process.env.CAPNATIX_DIR), 'app/backend/src/services/reports/x.js'));
  const { verify } = req('./marketplace-signature.js');
  const k = pair(); const d = dist();
  signDist({ dist: d.dist, env: { MARKETPLACE_SIGNING_KEY: k.pem } });
  const bytes = fs.readFileSync(path.join(d.dist, 'index.json'));
  const out = verify(bytes, fs.readFileSync(path.join(d.dist, 'index.json.sig'), 'utf8'), [k.spki]);
  assert.deepEqual(out, { ok: true, kid: k.kid });
});
