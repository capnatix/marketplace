// Signs dist/index.json with MARKETPLACE_SIGNING_KEY (PEM) and writes dist/index.json.sig.
// Without the key it skips, unless REQUIRE_SIGNING=true, which makes that a failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib.mjs';
import { signIndex } from './signing.mjs';

export function signDist({ dist = path.join(ROOT, 'dist'), env = process.env } = {}) {
  const pem = (env.MARKETPLACE_SIGNING_KEY || '').trim();
  if (!pem) {
    if (env.REQUIRE_SIGNING === 'true') return { ok: false, message: 'REQUIRE_SIGNING is true but MARKETPLACE_SIGNING_KEY is not set' };
    return { ok: true, signed: false, message: 'no signing key; index.json is published unsigned' };
  }
  const sigText = signIndex(fs.readFileSync(path.join(dist, 'index.json')), pem);
  fs.writeFileSync(path.join(dist, 'index.json.sig'), sigText);
  return { ok: true, signed: true, message: `signed dist/index.json (key ${JSON.parse(sigText).signatures[0].kid})` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const r = signDist();
    console.log(r.ok ? r.message : `error: ${r.message}`);
    process.exit(r.ok ? 0 : 1);
  } catch (err) {
    console.log(`error: ${err.message}`);
    process.exit(1);
  }
}
