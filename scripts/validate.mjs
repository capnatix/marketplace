// Validates every reports/<key>/<version>.json against the pinned app validator and the
// repository rules. Prints file names and validator messages only; never file contents.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, KEY_RE, SEMVER_RE, LICENSES, MAX_ENTRIES, sha256, loadValidator, readRef, walkReports, readJsonFile,
} from './lib.mjs';

const PATH_RE = /^reports\/([^/]+)\/([^/]+)\.json$/;
const REQUIRED = ['key', 'version', 'name', 'category', 'description', 'minAppVersion', 'license', 'publisher'];
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const URL_RE = /https?:\/\/|\bwww\./i;

function textProblems(buf, maxBytes) {
  const out = [];
  if (buf.length > maxBytes) out.push(`larger than ${maxBytes / 1024} KB`);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) out.push('starts with a byte-order mark');
  try { new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { out.push('is not valid UTF-8'); }
  if (buf.includes(0x0d)) out.push('contains CR characters (use LF line endings only)');
  return out;
}

// Customer-data guard: only warns. Reports the path of the value, never the value.
function hygieneWarnings(filters, where, warn) {
  const walk = (v, p) => {
    if (typeof v === 'string') {
      if (EMAIL_RE.test(v)) warn(`${where}: ${p} looks like an email address`);
      else if (URL_RE.test(v)) warn(`${where}: ${p} looks like a URL`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${p}.${k}`);
  };
  if (filters && typeof filters === 'object') walk(filters, 'config.filters');
}

export function readYanked(root) {
  const file = path.join(root, 'yanked.json');
  if (!fs.existsSync(file)) return { list: [], problems: [] };
  const problems = [];
  let doc;
  try { doc = readJsonFile(file); } catch { return { list: [], problems: ['yanked.json: not valid JSON'] }; }
  if (!doc || !Array.isArray(doc.yanked)) return { list: [], problems: ['yanked.json: must be {"yanked": [...]}'] };
  const list = [];
  doc.yanked.forEach((y, i) => {
    const ok = y && KEY_RE.test(y.key) && SEMVER_RE.test(y.version) && typeof y.reason === 'string' && y.reason.trim()
      && /^[0-9a-f]{64}$/.test(y.sha256 || '');
    if (!ok) problems.push(`yanked.json: entry ${i} needs key, version, reason and the sha256 of the file when it was yanked`);
    else list.push(y);
  });
  return { list, problems };
}

export function readPreviousIndex(file) {
  if (!file) return null;
  const doc = readJsonFile(file);
  if (!doc || doc.format !== 'capnatix-marketplace-index' || !Array.isArray(doc.reports)) throw new Error('PREVIOUS_INDEX is not a marketplace index.');
  return doc;
}

export function validateTree({ root = ROOT, validator, ref, previousIndex = null }) {
  const problems = [];
  const warnings = [];
  const fail = (m) => problems.push(m);
  const warn = (m) => warnings.push(m);
  const { definition, registry, categories, maxBytes } = validator;

  for (const name of ['index.json', 'index.json.sig']) {
    if (fs.existsSync(path.join(root, name))) fail(`${name}: must not be in the repository; the publish Action generates it`);
  }
  const yanked = readYanked(root);
  yanked.problems.forEach(fail);

  const reports = [];
  const seen = new Map();
  for (const f of walkReports(root)) {
    const m = PATH_RE.exec(f.rel);
    if (f.kind !== 'file' || !m) { fail(`${f.rel}: only reports/<key>/<version>.json is allowed under reports/`); continue; }
    const [, dirKey, fileVersion] = m;
    const buf = fs.readFileSync(f.abs);
    const textIssues = textProblems(buf, maxBytes);
    textIssues.forEach((t) => fail(`${f.rel}: ${t}`));
    if (textIssues.length) continue;
    const text = buf.toString('utf8');

    const parsed = definition.parse(text);
    if (!parsed.ok) { parsed.errors.forEach((e) => fail(`${f.rel}: ${e.message}`)); continue; }
    const projected = definition.project(parsed.doc);
    if (projected.errors.length) { projected.errors.forEach((e) => fail(`${f.rel}: ${e.message}`)); continue; }
    if (projected.reports.length !== 1) { fail(`${f.rel}: must hold exactly one report`); continue; }
    projected.warnings.forEach((w) => warn(`${f.rel}: ${w.message}`));
    const { report, problems: own } = projected.reports[0];
    if (own.length || !report) { own.forEach((p) => fail(`${f.rel}: ${p.path} ${p.message}`)); continue; }
    const raw = parsed.doc.reports[0];

    let ok = true;
    for (const k of REQUIRED) if (typeof raw[k] !== 'string' || !raw[k].trim()) { fail(`${f.rel}: '${k}' is required`); ok = false; }
    if (!ok) continue;
    if (!categories.includes(raw.category)) fail(`${f.rel}: category must be exactly one of ${categories.join(', ')}`);
    if (!LICENSES.includes(raw.license)) fail(`${f.rel}: license must be one of ${LICENSES.join(', ')}`);
    if (!KEY_RE.test(raw.key) || !SEMVER_RE.test(raw.version)) fail(`${f.rel}: key or version is not in the allowed form`);
    if (raw.key !== dirKey || raw.version !== fileVersion) fail(`${f.rel}: key and version must match the file location (found ${raw.key}@${raw.version})`);

    const compat = definition.checkCompat(report, { getDataset: registry.getDataset, appVersion: ref.appVersion, path: 'report' });
    compat.problems.forEach((p) => fail(`${f.rel}: ${p.path} ${p.message}`));
    compat.warnings.forEach((w) => {
      if (w.code === 'newer_app_suggested') fail(`${f.rel}: minAppVersion ${raw.minAppVersion} is above the pinned app version ${ref.appVersion}`);
      else warn(`${f.rel}: ${w.message}`);
    });
    hygieneWarnings(raw.config && raw.config.filters, f.rel, warn);

    const id = `${raw.key}@${raw.version}`;
    if (seen.has(id)) fail(`${f.rel}: duplicate ${id} (also in ${seen.get(id)})`);
    else seen.set(id, f.rel);
    reports.push({
      id, rel: f.rel, abs: f.abs, bytes: buf.length, sha256: sha256(buf), key: raw.key, version: raw.version,
      name: report.name, category: raw.category, description: report.description, dataset: report.dataset,
      minAppVersion: report.minAppVersion,
    });
  }

  const yankedIds = new Map(yanked.list.map((y) => [`${y.key}@${y.version}`, y]));
  for (const r of reports) {
    const y = yankedIds.get(r.id);
    if (y && y.sha256 !== r.sha256) fail(`${r.rel}: a yanked version cannot be changed`);
  }
  if (previousIndex) {
    const byId = new Map(reports.map((r) => [r.id, r]));
    for (const p of previousIndex.reports) {
      const id = `${p.key}@${p.version}`;
      const now = byId.get(id);
      if (yankedIds.has(id)) continue;
      if (!now) fail(`${p.path}: published version ${id} was removed or renamed (yank it in yanked.json instead)`);
      else if (now.sha256 !== p.sha256) fail(`${p.path}: published version ${id} was edited (publish a new version instead)`);
    }
  }
  const live = reports.filter((r) => !yankedIds.has(r.id));
  if (live.length > MAX_ENTRIES) fail(`more than ${MAX_ENTRIES} reports`);
  return { problems, warnings, reports, live, yanked: yanked.list };
}

export function report(result) {
  const gh = !!process.env.GITHUB_ACTIONS;
  result.warnings.forEach((w) => console.log(gh ? `::warning::${w}` : `warning: ${w}`));
  result.problems.forEach((p) => console.log(gh ? `::error::${p}` : `error: ${p}`));
  console.log(`${result.reports.length} report file(s), ${result.warnings.length} warning(s), ${result.problems.length} problem(s)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const result = validateTree({
      validator: loadValidator(process.env.CAPNATIX_DIR),
      ref: readRef(),
      previousIndex: readPreviousIndex(process.env.PREVIOUS_INDEX),
    });
    report(result);
    process.exit(result.problems.length ? 1 : 0);
  } catch (err) {
    console.log(`error: ${err.message}`);
    process.exit(1);
  }
}
