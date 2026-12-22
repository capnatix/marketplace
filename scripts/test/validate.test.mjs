import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateTree } from '../validate.mjs';
import { buildIndex } from '../build-index.mjs';
import { SKIP, validator, report, text, makeRepo, good } from './helpers.mjs';

const run = (root, previousIndex = null) => validateTree({ root, validator: validator(), previousIndex });
const has = (r, re) => r.problems.some((p) => re.test(p));
const F = 'reports/sample-report/1.0.0.json';

test('a good report passes', { skip: SKIP }, () => {
  const r = run(good());
  assert.deepEqual(r.problems, []);
  assert.equal(r.live.length, 1);
});

test('a bad category fails, including a different letter case', { skip: SKIP }, () => {
  for (const category of ['Sales', 'pipeline']) {
    const r = run(makeRepo({ [F]: text(report({ category })) }));
    assert.ok(has(r, /category must be exactly/), category);
  }
});

test('an unknown dataset fails', { skip: SKIP }, () => {
  assert.ok(has(run(makeRepo({ [F]: text(report({ dataset: 'nope' })) })), /model/i));
});

test('CRLF and a BOM fail', { skip: SKIP }, () => {
  const t = text(report());
  assert.ok(has(run(makeRepo({ [F]: t.replace(/\n/g, '\r\n') })), /CR characters/));
  assert.ok(has(run(makeRepo({ [F]: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(t)]) })), /byte-order mark/));
});

test('key and version must match the path, and duplicates fail', { skip: SKIP }, () => {
  const t = text(report());
  const r = run(makeRepo({ [F]: t, 'reports/other-report/1.0.0.json': t }));
  assert.ok(has(r, /must match the file location/));
  assert.ok(has(r, /duplicate sample-report@1.0.0/));
});

test('missing license, wrong license and missing publisher fail', { skip: SKIP }, () => {
  assert.ok(has(run(makeRepo({ [F]: text(report({ license: undefined })) })), /'license' is required/));
  assert.ok(has(run(makeRepo({ [F]: text(report({ license: 'MIT' })) })), /license must be one of/));
  assert.ok(has(run(makeRepo({ [F]: text(report({ publisher: undefined })) })), /'publisher' is required/));
});

test('minAppVersion must be a version; a high one is left to the app', { skip: SKIP }, () => {
  assert.ok(has(run(makeRepo({ [F]: text(report({ minAppVersion: 'latest' })) })), /minAppVersion is not in the expected form/));
  assert.equal(run(makeRepo({ [F]: text(report({ minAppVersion: '99.0.0' })) })).problems.length, 0);
});

test('index.json in the repository and stray files under reports/ fail', { skip: SKIP }, () => {
  const root = makeRepo({ [F]: text(report()), 'index.json': '{}', 'reports/sample-report/notes.txt': 'x' });
  const r = run(root);
  assert.ok(has(r, /index\.json: must not be/));
  assert.ok(has(r, /only reports\/<key>\/<version>\.json/));
});

test('an email or URL in a filter value only warns', { skip: SKIP }, () => {
  const r = run(makeRepo({ [F]: text(report({}, { filters: { stage: ['a@b.co', 'https://x.example'] } })) }));
  assert.deepEqual(r.problems, []);
  assert.ok(r.warnings.some((w) => /email address/.test(w)));
  assert.ok(r.warnings.some((w) => /URL/.test(w)));
  assert.ok(!r.warnings.join('\n').includes('x.example'));
});

const previousOf = (root) => {
  const r = run(root);
  return { format: 'capnatix-marketplace-index', sequence: 4, reports: r.live.map((x) => ({ key: x.key, version: x.version, path: x.rel, sha256: x.sha256 })) };
};

test('editing a published version fails; the same bytes pass', { skip: SKIP }, () => {
  const prev = previousOf(good());
  assert.deepEqual(run(good(), prev).problems, []);
  const edited = makeRepo({ [F]: text(report({ description: 'Changed.' })) });
  assert.ok(has(run(edited, prev), /was edited/));
});

test('removing a published version fails unless it is yanked with its hash', { skip: SKIP }, () => {
  const prev = previousOf(good());
  const bare = makeRepo({ 'reports/other-report/1.0.0.json': text(report({ key: 'other-report' })) });
  assert.ok(has(run(bare, prev), /was removed or renamed/));
  const sha = prev.reports[0].sha256;
  const yanked = makeRepo({ 'reports/other-report/1.0.0.json': text(report({ key: 'other-report' })) },
    { 'yanked.json': { yanked: [{ key: 'sample-report', version: '1.0.0', reason: 'wrong', sha256: sha }] } });
  assert.deepEqual(run(yanked, prev).problems, []);
});

test('a yanked version stays out of the index and cannot be edited', { skip: SKIP }, () => {
  const sha = previousOf(good()).reports[0].sha256;
  const y = { yanked: [{ key: 'sample-report', version: '1.0.0', reason: 'wrong', sha256: sha }] };
  const other = { 'reports/other-report/1.0.0.json': text(report({ key: 'other-report' })) };
  const ok = makeRepo({ [F]: text(report()), ...other }, { 'yanked.json': y });
  const out = path.join(ok, 'dist');
  const built = buildIndex({ root: ok, out, validator: validator(), validatedAgainst: 'd'.repeat(40), commit: 'c'.repeat(40) });
  assert.deepEqual(built.index.reports.map((r) => r.key), ['other-report']);
  assert.ok(!fs.existsSync(path.join(out, F)));
  const edited = makeRepo({ [F]: text(report({ description: 'Changed.' })), ...other }, { 'yanked.json': y });
  assert.ok(has(run(edited), /yanked version cannot be changed/));
});

test('the build is deterministic, lists every version and copies bytes unchanged', { skip: SKIP }, () => {
  const files = {
    [F]: text(report()),
    'reports/sample-report/1.1.0.json': text(report({ version: '1.1.0' })),
    'reports/aaa-report/1.0.0.json': text(report({ key: 'aaa-report' })),
  };
  const root = makeRepo(files, { CNAME: 'templates.example\n' });
  const a = buildIndex({ root, out: path.join(root, 'dist'), validator: validator(), validatedAgainst: 'd'.repeat(40), commit: 'c'.repeat(40), previousIndex: { format: 'capnatix-marketplace-index', sequence: 6, reports: [] } });
  const b = buildIndex({ root, out: path.join(root, 'dist2'), validator: validator(), validatedAgainst: 'd'.repeat(40), commit: 'c'.repeat(40), previousIndex: { format: 'capnatix-marketplace-index', sequence: 6, reports: [] } });
  assert.equal(a.text, b.text);
  assert.equal(a.index.sequence, 7);
  assert.deepEqual(a.index.reports.map((r) => `${r.key}@${r.version}`), ['aaa-report@1.0.0', 'sample-report@1.0.0', 'sample-report@1.1.0']);
  assert.ok(!('signature' in a.index) && !('generatedAt' in a.index));
  for (const r of a.index.reports) assert.deepEqual(fs.readFileSync(path.join(root, 'dist', r.path)), fs.readFileSync(path.join(root, r.path)));
  assert.ok(fs.existsSync(path.join(root, 'dist/.nojekyll')) && fs.existsSync(path.join(root, 'dist/CNAME')));
});

test('the index passes the app parseIndex when a full checkout is available', { skip: SKIP }, (t) => {
  const mod = path.join(process.env.CAPNATIX_DIR, 'app/backend/src/services/reports/marketplace.js');
  if (!fs.existsSync(mod)) return t.skip('marketplace.js is not in this sparse checkout');
  return import('node:module').then(({ createRequire }) => {
    const { parseIndex } = createRequire(mod)(mod);
    const root = good();
    const built = buildIndex({ root, out: path.join(root, 'dist'), validator: validator(), validatedAgainst: 'd'.repeat(40), commit: 'c'.repeat(40) });
    assert.equal(parseIndex(built.text).reports.length, 1);
  });
});
