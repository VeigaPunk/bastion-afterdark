/* Tiny static server for the game's assets. Standalone: node tests/server.mjs [port] */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../app/src/main/assets/game');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

export const serve = (port = 0) => new Promise(done => {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/$/, '/index.html');
    try { const body = await readFile(join(ROOT, path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body); }
    catch { res.writeHead(404).end(); }
  });
  server.listen(port, '127.0.0.1', () => done({ url: `http://localhost:${server.address().port}`, close: () => server.close() }));
});
if (process.argv[1] === fileURLToPath(import.meta.url)) serve(Number(process.argv[2]) || 8080).then(s => console.log(s.url));
