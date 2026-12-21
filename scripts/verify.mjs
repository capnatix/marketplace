// Verifies dist/index.json.sig against the committed public keys. A signature that exists must
// verify; no signature is only allowed while REQUIRE_SIGNING is not true.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib.mjs';
import { parseKeysFile, verifyIndex } from './signing.mjs';

export function verifyDist({ dist = path.join(ROOT, 'dist'), keysFile = path.join(ROOT, 'keys/marketplace-public-keys.json'), env = process.env } = {}) {
  const keys = parseKeysFile(fs.readFileSync(keysFile, 'utf8'));
  const sigPath = path.join(dist, 'index.json.sig');
  const required = env.REQUIRE_SIGNING === 'true';
  if (!fs.existsSync(sigPath)) {
    return required ? { ok: false, message: 'REQUIRE_SIGNING is true but dist/index.json.sig is missing' }
      : { ok: true, verified: false, message: 'no signature to verify' };
  }
  if (!keys.length) return { ok: false, message: 'dist/index.json.sig exists but no public key is committed to verify it' };
  const r = verifyIndex(fs.readFileSync(path.join(dist, 'index.json')), fs.readFileSync(sigPath, 'utf8'), keys);
  return r.ok ? { ok: true, verified: true, message: `index.json.sig verified (key ${r.kid})` } : { ok: false, message: r.reason };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const r = verifyDist();
    console.log(r.ok ? r.message : `error: ${r.message}`);
    process.exit(r.ok ? 0 : 1);
  } catch (err) {
    console.log(`error: ${err.message}`);
    process.exit(1);
  }
}
