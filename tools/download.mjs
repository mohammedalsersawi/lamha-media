// Downloads the original videos listed in content.mjs into originals/.
//   node tools/download.mjs        all of them
//   node tools/download.mjs 20     stops once 20 are there
// Safe to stop and run again: finished files are skipped, the others continue where they stopped.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { videos } from './content.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = join(root, 'originals');
const HOSTS = new Set(['images-assets.nasa.gov', 'upload.wikimedia.org']);
const wanted = new Set(videos.map((v) => v.file));
const list = JSON.parse(readFileSync(join(root, 'tools/sources.json'), 'utf8')).filter((s) => wanted.has(s.file));
const limit = Math.min(Number(process.argv[2]) || list.length, list.length);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
mkdirSync(folder, { recursive: true });

let count = list.filter((s) => existsSync(join(folder, s.file))).length;
const failed = [];
console.log(`${count}/${limit} already here`);

const curl = (url, path) =>
  new Promise((done) => {
    const args = ['-sSfL', '--proto', '=https', '-C', '-', '--connect-timeout', '20', '--speed-limit', '500', '--speed-time', '45'];
    const child = spawn('curl', [...args, '-A', 'lamha-media-download/1.0', '-o', path, url], { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    child.stderr.on('data', (d) => (error += d));
    child.on('error', (e) => done(e.message));
    child.on('close', (code) => done(code === 0 ? null : error.trim() || `curl exit ${code}`));
  });

async function download(source) {
  const path = join(folder, source.file);
  if (!HOSTS.has(new URL(source.download).host)) throw new Error(`Unexpected host for ${source.file}`);
  let error = null;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    error = await curl(source.download, `${path}.part`);
    if (!error) {
      renameSync(`${path}.part`, path);
      count += 1;
      console.log(`${count}/${limit}  ${source.file}`);
      return;
    }
    if (error.includes('429')) {
      // Too many requests. Asking again too soon only makes the wait longer.
      console.log(`${new URL(source.download).host} asks for a pause: waiting 11 minutes`);
      await sleep(11 * 60_000);
    } else {
      await sleep(3_000);
    }
  }
  failed.push(`${source.file}: ${error}`);
}

// Wikimedia asks for few requests at a time, so it gets a single, slower line.
async function line(queue, pause) {
  while (queue.length > 0 && count < limit) {
    const source = queue.shift();
    if (existsSync(join(folder, source.file))) continue;
    await download(source);
    if (pause) await sleep(pause);
  }
}
const nasa = list.filter((s) => s.download.includes('nasa.gov'));
const commons = list.filter((s) => !s.download.includes('nasa.gov'));
await Promise.all([line(nasa, 0), line(nasa, 0), line(nasa, 0), line(nasa, 0), line(commons, 8000)]);

console.log(failed.length ? `Not finished, run it again:\n${failed.join('\n')}` : `Done: ${count} videos. Next: node tools/build.mjs`);
process.exitCode = failed.length ? 1 : 0;
