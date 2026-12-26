// Turns a report exported from the Capnatix Report Builder into reports/<key>/<version>.json files.
// Usage: node scripts/add-report.mjs <file> [--version X.Y.Z] [--publisher P] [--license L] [--category C] [--dry-run]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  ROOT, KEY_RE, SEMVER_RE, LICENSES, compareVersions, canonicalJson, loadValidator,
} from './lib.mjs';
import { validateTree } from './validate.mjs';

const FIELD_ORDER = ['key', 'version', 'name', 'category', 'description', 'minAppVersion', 'license', 'publisher', 'dataset', 'config'];
const OPTIONS = {
  version: { type: 'string' }, publisher: { type: 'string' }, license: { type: 'string' },
  category: { type: 'string' }, 'dry-run': { type: 'boolean' },
};

// Highest published version of a key under reports/<key>/, or null when the key is new.
function highestVersion(root, key) {
  const dir = path.join(root, 'reports', key);
  if (!fs.existsSync(dir)) return null;
  const versions = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)).filter((v) => SEMVER_RE.test(v));
  return versions.length ? versions.sort(compareVersions).pop() : null;
}

function nextPatch(version) {
  const [maj, min, pat] = version.split(/[-+]/)[0].split('.').map(Number);
  return `${maj}.${min}.${pat + 1}`;
}

// Orders the known fields first, as in the published samples; anything else keeps its place after them.
function entryFor(raw, set) {
  const merged = { ...raw, ...set };
  const out = {};
  for (const k of FIELD_ORDER) if (k in merged) out[k] = merged[k];
  for (const k of Object.keys(merged)) if (!(k in out)) out[k] = merged[k];
  return out;
}

const singleFile = (entry, formatVersion) => canonicalJson({ format: 'capnatix-report', formatVersion, reports: [entry] });

// Returns { code, written, lines }; writes nothing unless every report validates first.
export function addReports(argv, { root = ROOT, validator } = {}) {
  const lines = [];
  const say = (m) => lines.push(m);
  const refuse = (m) => { say(`error: ${m}`); return { code: 1, written: [], lines }; };

  let parsedArgs;
  try { parsedArgs = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true }); } catch (e) { return refuse(e.message); }
  const { values, positionals } = parsedArgs;
  if (positionals.length !== 1) return refuse('usage: add-report <file> [--version X.Y.Z] [--publisher P] [--license L] [--category C] [--dry-run]');
  const license = values.license ?? 'Apache-2.0';
  const publisher = values.publisher ?? 'Capnatix';
  if (!LICENSES.includes(license)) return refuse(`license must be one of ${LICENSES.join(', ')}`);
  if (!publisher.trim()) return refuse('publisher must not be empty');
  if (values.version !== undefined && !SEMVER_RE.test(values.version)) return refuse('--version must be a version such as 1.0.0');

  let text;
  try { text = fs.readFileSync(positionals[0], 'utf8'); } catch { return refuse(`cannot read ${positionals[0]}`); }
  const parsed = validator.definition.parse(text);
  if (!parsed.ok) return refuse(parsed.errors.map((e) => e.message).join(' '));
  const raws = parsed.doc && parsed.doc.reports;
  if (!Array.isArray(raws) || !raws.length) return refuse('the file has no reports');
  // A document-level problem (such as a version newer than the app reads) must not be rewritten as version 1.
  const docErrors = validator.definition.project(parsed.doc).errors;
  if (docErrors.length) return refuse(docErrors.map((e) => e.message).join(' '));
  const sourceVersion = parsed.doc.formatVersion;

  const seen = new Set();
  const planned = [];
  for (const [i, raw] of raws.entries()) {
    if (!raw || typeof raw !== 'object' || typeof raw.key !== 'string' || !KEY_RE.test(raw.key)) return refuse(`report ${i + 1}: key is missing or not in the allowed form`);
    if (seen.has(raw.key)) return refuse(`two reports share the key ${raw.key}`);
    seen.add(raw.key);
    const latest = highestVersion(root, raw.key);
    const version = values.version ?? (latest ? nextPatch(latest) : '1.0.0');
    const rel = `reports/${raw.key}/${version}.json`;
    if (fs.existsSync(path.join(root, rel))) return refuse(`${rel} already exists; published versions are never edited (use --version for a new one)`);
    const set = { version, license, publisher };
    if (values.category !== undefined) set.category = values.category;
    // Version 2 only for a version 2 source report that chose an aggregate; a version 1 file with aggs stays 1 and is refused.
    const aggs = raw.config && typeof raw.config === 'object' ? raw.config.aggs : undefined;
    const formatVersion = sourceVersion === 2 && aggs && typeof aggs === 'object' && Object.keys(aggs).length ? 2 : 1;
    planned.push({ rel, body: singleFile(entryFor(raw, set), formatVersion) });
  }

  // Validate everything in a scratch tree first, so a bad report leaves the repository untouched.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'add-report-'));
  let pre;
  try {
    for (const p of planned) {
      fs.mkdirSync(path.dirname(path.join(scratch, p.rel)), { recursive: true });
      fs.writeFileSync(path.join(scratch, p.rel), p.body);
    }
    pre = validateTree({ root: scratch, validator });
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
  pre.warnings.forEach((w) => say(`warning: ${w}`));
  if (pre.problems.length) {
    pre.problems.forEach((p) => say(`error: ${p}`));
    return { code: 1, written: [], lines };
  }

  if (values['dry-run']) {
    planned.forEach((p) => say(`would write ${p.rel}`));
    return { code: 0, written: [], lines };
  }
  for (const p of planned) {
    fs.mkdirSync(path.dirname(path.join(root, p.rel)), { recursive: true });
    fs.writeFileSync(path.join(root, p.rel), p.body, { flag: 'wx' });
    say(`wrote ${p.rel}`);
  }

  // Same check the CI runs, narrowed to the new files.
  const post = validateTree({ root, validator });
  const mine = (m) => planned.some((p) => m.startsWith(`${p.rel}:`));
  const problems = post.problems.filter(mine);
  problems.forEach((p) => say(`error: ${p}`));
  if (problems.length) return { code: 1, written: planned.map((p) => p.rel), lines };
  say('Next: review the file(s), then git add reports/ and open a pull request.');
  return { code: 0, written: planned.map((p) => p.rel), lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let result;
  try {
    result = addReports(process.argv.slice(2), { validator: loadValidator(process.env.CAPNATIX_DIR) });
  } catch (err) {
    result = { code: 1, lines: [`error: ${err.message}`] };
  }
  result.lines.forEach((l) => console.log(l));
  process.exit(result.code);
}
