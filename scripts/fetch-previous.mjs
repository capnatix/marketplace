// Downloads the live index.json so the immutability check can compare against it.
// 404 means nothing is published yet and is allowed; any other failure stops the job.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib.mjs';

export async function fetchPrevious({ host, fetchFn = globalThis.fetch }) {
  const res = await fetchFn(`https://${host}/index.json`, { headers: { 'Cache-Control': 'no-cache' } });
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`live index.json answered ${res.status}; not continuing without a baseline`);
  return res.text();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const host = fs.readFileSync(path.join(ROOT, 'CNAME'), 'utf8').trim();
    const body = await fetchPrevious({ host });
    if (body === null) console.log('no published index yet; skipping the immutability baseline');
    else {
      const out = path.join(process.env.RUNNER_TEMP || ROOT, 'previous-index.json');
      fs.writeFileSync(out, body);
      if (process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV, `PREVIOUS_INDEX=${out}\n`);
      console.log('fetched the live index.json as the immutability baseline');
    }
  } catch (err) {
    console.log(`error: ${err.message}`);
    process.exit(1);
  }
}
