// Tiny static server for previewing the panel in demo mode: node dev/serve.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 5178;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2'
};

http.createServer((req, res) => {
  const parsed = new URL(req.url, 'http://x');
  if (parsed.pathname === '/proxy') {
    // dev-only: mimics the extension's host permissions (no CORS) for demo mode
    const target = parsed.searchParams.get('url');
    if (!/^https?:\/\//.test(target || '')) { res.writeHead(400); return res.end(); }
    const headers = {};
    if (req.headers['x-ua']) headers['User-Agent'] = req.headers['x-ua'];
    fetch(target, { headers }).then(async (r) => {
      res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'Access-Control-Allow-Origin': '*' });
      res.end(Buffer.from(await r.arrayBuffer()));
    }).catch(() => { res.writeHead(502); res.end(); });
    return;
  }
  let p = decodeURIComponent(parsed.pathname);
  if (p === '/') p = '/panel/panel.html';
  const file = path.join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(port, () => console.log(`Pluck dev server on http://localhost:${port}`));
