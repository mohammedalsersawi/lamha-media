// Serves the built content on the local network, to try the app before publishing.
//   node tools/serve.mjs [port]
// Only catalog.json, videos/ and thumbnails/ can be read.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] ?? process.env.PORT) || 8090;
const ALLOWED = /^\/(catalog\.json|videos\/[\w-]+\.mp4|thumbnails\/[\w-]+\.jpg)$/;
const TYPES = { json: 'application/json; charset=utf-8', mp4: 'video/mp4', jpg: 'image/jpeg' };

createServer((req, res) => {
  const path = (req.url ?? '').split('?')[0];
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  let size;
  try {
    if (!ALLOWED.test(path) || !['GET', 'HEAD'].includes(req.method)) throw new Error('not allowed');
    size = statSync(join(root, path)).size;
  } catch {
    res.writeHead(404).end('Not found');
    return;
  }
  const headers = { 'Content-Type': TYPES[path.split('.').pop()], 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };

  // Video players ask for parts of the file.
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const start = range ? Number(range[1]) : 0;
  const end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (range && start > end) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    return;
  }
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') res.end();
  else createReadStream(join(root, path), { start, end }).on('error', () => res.destroy()).pipe(res);
}).listen(port, () => {
  const lan = Object.values(networkInterfaces()).flat().filter((n) => n?.family === 'IPv4' && !n.internal);
  console.log(`On this computer: http://localhost:${port}`);
  for (const n of lan) console.log(`On the phone:     http://${n.address}:${port}`);
});
