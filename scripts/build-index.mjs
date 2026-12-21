// Validates, then writes the publishable tree to dist/: index.json, reports/, CNAME, .nojekyll.
// The sign job adds dist/index.json.sig after this script; nothing here touches keys.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  ROOT, INDEX_FORMAT, MAX_INDEX_BYTES, sha256, loadValidator, validatorCommit, canonicalJson, compareEntries,
} from './lib.mjs';
import { validateTree, readPreviousIndex, report } from './validate.mjs';

export function buildIndex({ root = ROOT, out = path.join(root, 'dist'), validator, validatedAgainst, previousIndex = null, commit, tag }) {
  const result = validateTree({ root, validator, previousIndex });
  if (result.problems.length) return { ...result, built: false };

  const entries = result.live.slice().sort(compareEntries).map((r) => ({
    key: r.key, version: r.version, name: r.name, category: r.category, description: r.description,
    dataset: r.dataset, minAppVersion: r.minAppVersion, path: r.rel, sha256: r.sha256,
  }));
  const build = { commit, validatedAgainst };
  if (tag) build.tag = tag;
  const index = {
    format: INDEX_FORMAT,
    formatVersion: 1,
    sequence: previousIndex && Number.isInteger(previousIndex.sequence) ? previousIndex.sequence + 1 : 1,
    build,
    categories: validator.categories,
    reports: entries,
  };
  const text = canonicalJson(index);
  const problems = [];
  if (Buffer.byteLength(text) > MAX_INDEX_BYTES) problems.push('index.json would be over 1 MB');

  fs.rmSync(out, { recursive: true, force: true });
  for (const r of result.live) {
    const dest = path.join(out, r.rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(r.abs, dest);
    if (sha256(fs.readFileSync(dest)) !== r.sha256) problems.push(`${r.rel}: the copied file does not match its hash`);
  }
  fs.writeFileSync(path.join(out, 'index.json'), text);
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  if (fs.existsSync(path.join(root, 'CNAME'))) fs.copyFileSync(path.join(root, 'CNAME'), path.join(out, 'CNAME'));
  return { ...result, problems, built: problems.length === 0, index, text };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const commit = process.env.GITHUB_SHA || execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD']).toString().trim();
    const result = buildIndex({
      validator: loadValidator(process.env.CAPNATIX_DIR),
      validatedAgainst: validatorCommit(),
      previousIndex: readPreviousIndex(process.env.PREVIOUS_INDEX),
      commit,
      tag: process.env.PUBLISH_TAG || undefined,
    });
    report(result);
    if (result.built) console.log(`wrote dist/ with ${result.index.reports.length} report(s), sequence ${result.index.sequence}`);
    process.exit(result.built ? 0 : 1);
  } catch (err) {
    console.log(`error: ${err.message}`);
    process.exit(1);
  }
}
