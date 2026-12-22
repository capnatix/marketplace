import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../lib.mjs';
import { addReports } from '../add-report.mjs';
import { SKIP, validator, report, text, makeRepo } from './helpers.mjs';

// An export has no version, license or publisher.
const exported = (over = {}, cfg = {}) => {
  const { version, license, publisher, ...rest } = report(over, cfg).reports[0];
  return { format: 'capnatix-report', formatVersion: 1, reports: [rest] };
};
const input = (doc, name = 'export.json') => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'exp-')), name);
  fs.writeFileSync(file, typeof doc === 'string' ? doc : text(doc));
  return file;
};
const add = (file, root, ...args) => addReports([file, ...args], { root, validator: validator() });
const read = (root, rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')).reports[0];
const emptyRepo = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-'));

test('a new key gets 1.0.0 with default license and publisher', { skip: SKIP }, () => {
  const root = emptyRepo();
  const r = add(input(exported()), root);
  assert.equal(r.code, 0, r.lines.join('\n'));
  const e = read(root, 'reports/sample-report/1.0.0.json');
  assert.equal(e.version, '1.0.0');
  assert.equal(e.license, 'Apache-2.0');
  assert.equal(e.publisher, 'Capnatix');
});

test('an existing key bumps the patch above the highest version', { skip: SKIP }, () => {
  const mk = (v) => text({ ...report(), reports: [{ ...report().reports[0], version: v }] });
  const root = makeRepo({ 'reports/sample-report/1.0.0.json': mk('1.0.0'), 'reports/sample-report/1.2.3.json': mk('1.2.3') });
  const r = add(input(exported()), root);
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.deepEqual(r.written, ['reports/sample-report/1.2.4.json']);
});

test('--version, --publisher and --category are honoured', { skip: SKIP }, () => {
  const root = emptyRepo();
  const r = add(input(exported()), root, '--version', '2.1.0', '--publisher', 'Acme', '--category', 'Other');
  assert.equal(r.code, 0, r.lines.join('\n'));
  const e = read(root, 'reports/sample-report/2.1.0.json');
  assert.equal(e.publisher, 'Acme');
  assert.equal(e.category, 'Other');
});

test('an existing target is refused and nothing is written', { skip: SKIP }, () => {
  const root = emptyRepo();
  assert.equal(add(input(exported()), root).code, 0);
  const before = fs.readFileSync(path.join(root, 'reports/sample-report/1.0.0.json'));
  const two = exported();
  two.reports.push({ ...two.reports[0], key: 'other-report' });
  const r = add(input(two), root, '--version', '1.0.0');
  assert.equal(r.code, 1);
  assert.match(r.lines.join('\n'), /already exists/);
  assert.deepEqual(fs.readFileSync(path.join(root, 'reports/sample-report/1.0.0.json')), before);
  assert.equal(fs.existsSync(path.join(root, 'reports/other-report')), false);
});

test('two reports with one key are refused', { skip: SKIP }, () => {
  const root = emptyRepo();
  const doc = exported();
  doc.reports.push({ ...doc.reports[0] });
  const r = add(input(doc), root);
  assert.equal(r.code, 1);
  assert.match(r.lines.join('\n'), /share the key/);
  assert.equal(fs.existsSync(path.join(root, 'reports')), false);
});

test('YAML input works', { skip: SKIP }, () => {
  const root = emptyRepo();
  const yml = validator().definition.serialize(exported(), 'yaml');
  const r = add(input(yml, 'export.yaml'), root);
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.equal(read(root, 'reports/sample-report/1.0.0.json').config.groupBy[0], 'stage');
});

test('several reports in one file are split', { skip: SKIP }, () => {
  const root = emptyRepo();
  const doc = exported();
  doc.reports.push({ ...doc.reports[0], key: 'other-report' });
  const r = add(input(doc), root);
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.deepEqual(r.written.sort(), ['reports/other-report/1.0.0.json', 'reports/sample-report/1.0.0.json']);
});

test('a bad license is rejected before anything is written', { skip: SKIP }, () => {
  const root = emptyRepo();
  const r = add(input(exported()), root, '--license', 'MIT');
  assert.equal(r.code, 1);
  assert.match(r.lines.join('\n'), /license must be one of/);
  assert.equal(fs.existsSync(path.join(root, 'reports')), false);
});

test('an invalid report writes nothing', { skip: SKIP }, () => {
  const root = emptyRepo();
  const r = add(input(exported({ dataset: 'nope' })), root);
  assert.equal(r.code, 1);
  assert.equal(fs.existsSync(path.join(root, 'reports')), false);
});

test('--dry-run writes nothing', { skip: SKIP }, () => {
  const root = emptyRepo();
  const r = add(input(exported()), root, '--dry-run');
  assert.equal(r.code, 0);
  assert.equal(fs.existsSync(path.join(root, 'reports')), false);
});

test('a filter value that looks like an email only warns', { skip: SKIP }, () => {
  const root = emptyRepo();
  const r = add(input(exported({}, { filters: { stage: ['a@b.co'] } })), root);
  assert.match(r.lines.join('\n'), /warning:.*email address/);
  assert.equal(r.code, 0, r.lines.join('\n'));
});

test('output is byte-identical to an existing sample', { skip: SKIP }, () => {
  const rel = 'reports/holdings-by-sector/1.0.0.json';
  const sample = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const { version, license, publisher, ...rest } = JSON.parse(sample).reports[0];
  const root = emptyRepo();
  const r = add(input({ format: 'capnatix-report', formatVersion: 1, reports: [rest] }), root);
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.equal(fs.readFileSync(path.join(root, rel), 'utf8'), sample);
});
