import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const port = Number(process.env.PORT || 4173);

const mounts = {
  '/mimeographist': path.join(rootDir, 'mimeographist', 'dist'),
  '/tesselator': path.join(rootDir, 'tesselator', 'dist'),
  '/bricoleur': path.join(rootDir, 'bricoleur', 'dist'),
  '/geometer': path.join(rootDir, 'geometer', 'dist'),
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${port}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/' || pathname === '') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html><head><meta charset="utf-8"><title>BRUTALBENCH // Local Studio Suite</title>
<style>body{margin:0;padding:48px;background:#0a0a09;color:#ebe7df;font:13px/1.6 'IBM Plex Mono',monospace}
a{display:inline-block;margin:8px 12px 0 0;padding:10px 16px;border:1px solid #494741;color:#ebe7df;text-decoration:none}
a:hover{background:#2f9a93;color:#081211;border-color:#2f9a93}</style></head>
<body><h1>BRUTALBENCH // SAME-ORIGIN LOCAL SUITE</h1>
<p>Both studios share <code>http://localhost:${port}</code> (IndexedDB + BroadcastChannel + theme sync).</p>
<a href="/mimeographist/">OPEN MIMEOGRAPHIST →</a>
<a href="/tesselator/">OPEN TESSELATOR →</a>
<a href="/bricoleur/">OPEN BRICOLEUR →</a>
<a href="/geometer/">OPEN GEOMETER →</a></body></html>`);
    return;
  }

  for (const [prefix, dir] of Object.entries(mounts)) {
    if (pathname === prefix) {
      res.writeHead(302, { Location: `${prefix}/` });
      res.end();
      return;
    }
    if (pathname.startsWith(`${prefix}/`)) {
      const rel = pathname.slice(prefix.length + 1) || 'index.html';
      const candidate = path.resolve(dir, rel);
      if (!candidate.startsWith(dir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const target =
        fs.existsSync(candidate) && fs.statSync(candidate).isFile()
          ? candidate
          : path.join(dir, 'index.html');
      if (!fs.existsSync(target)) {
        res.writeHead(404);
        res.end(`Not built yet: ${target}`);
        return;
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
      return;
    }
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(port, () => {
  console.log(`BRUTALBENCH same-origin preview running at http://localhost:${port}/`);
  console.log(`  MIMEOGRAPHIST -> http://localhost:${port}/mimeographist/`);
  console.log(`  TESSELATOR    -> http://localhost:${port}/tesselator/`);
  console.log(`  BRICOLEUR     -> http://localhost:${port}/bricoleur/`);
  console.log(`  GEOMETER      -> http://localhost:${port}/geometer/`);
});
