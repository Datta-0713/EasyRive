// SPA static server for the built app (dist): serves files, falls back to index.html for
// extension-less routes such as /editor. Usage: node rea/app-serve.mjs [dir=dist] [port=4182]
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const dir = resolve(process.argv[2] || 'dist');
const port = Number(process.argv[3] || 4182);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.rml': 'application/xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
};
createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  let rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  let file = join(dir, rel);
  let ok = file.startsWith(dir) && existsSync(file) && statSync(file).isFile();
  if (!ok && !extname(rel)) { file = join(dir, 'index.html'); ok = existsSync(file); }
  if (!ok) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(file));
}).listen(port, '127.0.0.1', () => console.log(`app ${dir} on http://127.0.0.1:${port}/`));
