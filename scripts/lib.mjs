// Shared helpers: load the app's own report validator, find the validator commit, hash, order, serialise.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const INDEX_FORMAT = 'capnatix-marketplace-index';
export const MAX_INDEX_BYTES = 1024 * 1024;
export const MAX_ENTRIES = 500;
export const LICENSES = ['Apache-2.0'];
export const KEY_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
export const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// Loads definition.js and registry.js from a checkout of capnatix/capnatix; js-yaml resolves
// from that checkout's app/backend/node_modules.
export function loadValidator(capnatixDir) {
  if (!capnatixDir) throw new Error('CAPNATIX_DIR is not set (path to a checkout of capnatix/capnatix).');
  const dir = path.join(path.resolve(capnatixDir), 'app/backend/src/reports');
  const req = createRequire(path.join(dir, 'x.js'));
  const definition = req('./definition.js');
  const registry = req('./registry.js');
  return { definition, registry, categories: definition.CATEGORIES, maxBytes: definition.MAX_BYTES };
}

// The capnatix/capnatix commit the validator was loaded from: CAPNATIX_COMMIT (set by CI), else the
// checkout's own HEAD for local runs.
export function validatorCommit(env = process.env) {
  let commit = env.CAPNATIX_COMMIT;
  if (!commit) {
    if (!env.CAPNATIX_DIR) throw new Error('CAPNATIX_DIR is not set (path to a checkout of capnatix/capnatix).');
    commit = execFileSync('git', ['-C', path.resolve(env.CAPNATIX_DIR), 'rev-parse', 'HEAD']).toString().trim();
  }
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('The capnatix/capnatix commit must be a full 40-character sha.');
  return commit;
}

const core = (v) => v.split(/[-+]/)[0].split('.').map(Number);
export function compareVersions(a, b) {
  const [ca, cb] = [core(a), core(b)];
  for (let i = 0; i < 3; i++) if (ca[i] !== cb[i]) return ca[i] - cb[i];
  const [pa, pb] = [a.split('+')[0].split('-').slice(1).join('-'), b.split('+')[0].split('-').slice(1).join('-')];
  if (pa === pb) return 0;
  if (!pa) return 1;
  if (!pb) return -1;
  return pa < pb ? -1 : 1;
}

export const compareEntries = (x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : compareVersions(x.version, y.version));

// Fixed key order is set by the caller; this only fixes indentation, LF and the trailing newline.
export const canonicalJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

// Every file under reports/ as { rel, abs, kind }; kind is 'file' or 'other' (dir symlink, socket...).
export function walkReports(root) {
  const out = [];
  const base = path.join(root, 'reports');
  if (!fs.existsSync(base)) return out;
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const abs = path.join(dir, name);
      const st = fs.lstatSync(abs);
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (st.isDirectory()) walk(abs);
      else out.push({ rel, abs, kind: st.isFile() ? 'file' : 'other' });
    }
  };
  walk(base);
  return out;
}

export function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
