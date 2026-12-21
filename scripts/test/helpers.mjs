import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadValidator, readRef } from '../lib.mjs';

export const SKIP = process.env.CAPNATIX_DIR ? false : 'CAPNATIX_DIR is not set (checkout of capnatix/capnatix); skipped';
export const validator = () => loadValidator(process.env.CAPNATIX_DIR);
export const ref = () => readRef();

export function report(over = {}, configOver = {}) {
  return {
    format: 'capnatix-report',
    formatVersion: 1,
    reports: [{
      key: 'sample-report', version: '1.0.0', name: 'Sample', category: 'Pipeline', description: 'A sample.',
      minAppVersion: '1.0.0', license: 'Apache-2.0', publisher: 'Capnatix', dataset: 'dealflow_pipeline',
      config: { columns: ['stage', 'companies'], groupBy: ['stage'], limit: 100, ...configOver },
      ...over,
    }],
  };
}

export const text = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

// files: { 'reports/<key>/<version>.json': string | Buffer | object }
export function makeRepo(files, extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-'));
  const all = { ...files, ...extra };
  for (const [rel, body] of Object.entries(all)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, typeof body === 'string' || Buffer.isBuffer(body) ? body : text(body));
  }
  return root;
}

export const good = () => makeRepo({ 'reports/sample-report/1.0.0.json': text(report()) });
