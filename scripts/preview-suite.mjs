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
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${port}`);
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request: malformed URL path');
    return;
  }

  if (pathname === '/' || pathname === '') {
    const links = Object.entries(mounts)
      .map(([prefix, dir]) => {
        const built = fs.existsSync(path.join(dir, 'index.html'));
        const name = prefix.slice(1).toUpperCase();
        return `<a href="${prefix}/" style="${built ? '' : 'opacity:.5'}">OPEN ${name} ${built ? '→' : '(NOT BUILT)'}</a>`;
      })
      .join('\n');

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html><head><meta charset="utf-8"><title>BRUTALBENCH // Local Studio Suite</title>
<style>body{margin:0;padding:48px;background:#0a0a09;color:#ebe7df;font:13px/1.6 'IBM Plex Mono',ui-monospace,monospace}
p{color:#a8a399}code{color:#35a8a1}
a{display:inline-block;margin:8px 12px 0 0;padding:10px 16px;border:1px solid #494741;background:#131311;color:#ebe7df;text-decoration:none}
a:hover{background:#2f9a93;color:#081211;border-color:#2f9a93}</style></head>
<body><h1>BRUTALBENCH // SAME-ORIGIN PRODUCTION SUITE</h1>
<p>All four studios share <code>http://localhost:${port}</code> (IndexedDB v2 + BroadcastChannel + shared fonts/palettes + theme sync).</p>
${links}</body></html>`);
    return;
  }

  for (const [prefix, dir] of Object.entries(mounts)) {
    if (pathname === prefix) {
      res.writeHead(302, { Location: `${prefix}/${url.search}` });
      res.end();
      return;
    }
    if (pathname.startsWith(`${prefix}/`)) {
      const rel = pathname.slice(prefix.length + 1) || 'index.html';
      const resolvedDir = path.resolve(dir);
      const dirPrefix = resolvedDir.endsWith(path.sep) ? resolvedDir : resolvedDir + path.sep;
      const candidate = path.resolve(resolvedDir, rel);

      if (candidate !== resolvedDir && !candidate.startsWith(dirPrefix)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const requestedExt = path.extname(rel).toLowerCase();
      let target = candidate;

      if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
        if (requestedExt && requestedExt !== '.html') {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`Asset not found: ${pathname}`);
          return;
        }
        target = path.join(resolvedDir, 'index.html');
      }

      if (!fs.existsSync(target)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Not built yet: ${target}`);
        return;
      }

      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
      return;
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(port, () => {
  console.log(`BRUTALBENCH same-origin preview running at http://localhost:${port}/`);
  console.log(`  MIMEOGRAPHIST -> http://localhost:${port}/mimeographist/`);
  console.log(`  TESSELATOR    -> http://localhost:${port}/tesselator/`);
  console.log(`  BRICOLEUR     -> http://localhost:${port}/bricoleur/`);
  console.log(`  GEOMETER      -> http://localhost:${port}/geometer/`);
});
