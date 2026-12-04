import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Same-origin Vite HMR reverse proxy for the BRUTALBENCH studio suite.
 *
 * Mounts all four studios under one origin (`http://localhost:5170` by default) so
 * IndexedDB, BroadcastChannel, localStorage theme sync, and relative `../<studio>/`
 * links work live with Vite HMR — without rebuilding `dist/`.
 *
 * Usage:
 *   node scripts/dev-suite.mjs                       # spawns all installed studios + proxy
 *   node scripts/dev-suite.mjs mimeographist bricoleur # spawn subset + proxy all routes
 *   node scripts/dev-suite.mjs --no-spawn            # proxy only (bring your own Vite servers)
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const suiteRoot = path.resolve(__dirname, '..', '..');
const proxyPort = Number(process.env.PORT || 5170);
const proxyHost = process.env.HOST || '127.0.0.1';

const STUDIOS = [
  { id: 'mimeographist', name: 'MIMEOGRAPHIST', prefix: '/mimeographist', port: 5173 },
  { id: 'bricoleur', name: 'BRICOLEUR', prefix: '/bricoleur', port: 5174 },
  { id: 'tesselator', name: 'TESSELATOR', prefix: '/tesselator', port: 5175 },
  { id: 'geometer', name: 'GEOMETER', prefix: '/geometer', port: 5177 },
];

const args = process.argv.slice(2);
const noSpawn = args.includes('--no-spawn');
const requestedIds = new Set(args.filter((a) => !a.startsWith('-')));

/** @type {import('node:child_process').ChildProcess[]} */
const children = [];
let shuttingDown = false;

function cleanupChildren() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    try {
      child.kill();
    } catch {
      // Ignore already-exited child
    }
  }
}

process.on('SIGINT', () => {
  cleanupChildren();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanupChildren();
  process.exit(0);
});
process.on('exit', cleanupChildren);

if (!noSpawn) {
  for (const studio of STUDIOS) {
    if (requestedIds.size > 0 && !requestedIds.has(studio.id)) continue;
    const studioDir = path.join(suiteRoot, studio.id);
    const viteBin = path.join(studioDir, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!fs.existsSync(viteBin)) {
      console.warn(`[dev-suite] Skipping ${studio.id}: vite binary not found at ${viteBin}`);
      continue;
    }

    const child = spawn(
      process.execPath,
      [
        viteBin,
        '--host',
        '127.0.0.1',
        '--port',
        String(studio.port),
        '--strictPort',
        '--base',
        `${studio.prefix}/`,
      ],
      {
        cwd: studioDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, FORCE_COLOR: '1' },
      }
    );

    const tag = `[${studio.id.slice(0, 6).padEnd(6)}]`;
    child.stdout?.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.trim()) console.log(`${tag} ${line}`);
      }
    });
    child.stderr?.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.trim()) console.error(`${tag} ${line}`);
      }
    });
    child.on('exit', (code) => {
      if (!shuttingDown && code !== 0 && code !== null) {
        console.error(`${tag} exited with code ${code}`);
      }
    });

    children.push(child);
  }
}

function matchStudio(pathname) {
  for (const s of STUDIOS) {
    if (pathname === s.prefix || pathname.startsWith(`${s.prefix}/`)) {
      return s;
    }
  }
  return null;
}

function renderIndexHtml() {
  const cards = STUDIOS.map((s) => {
    const dirExists = fs.existsSync(path.join(suiteRoot, s.id, 'package.json'));
    return `<a href="${s.prefix}/" class="${dirExists ? '' : 'missing'}">
      <strong>${s.name} →</strong>
      <span>${s.prefix}/ · upstream 127.0.0.1:${s.port}</span>
    </a>`;
  }).join('\n      ');

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>BRUTALBENCH // Live HMR Suite</title>
<style>
  body{margin:0;padding:48px;background:#0a0a09;color:#ebe7df;font:13px/1.6 'IBM Plex Mono',ui-monospace,monospace}
  h1{font-size:16px;letter-spacing:.08em;margin:0 0 8px}
  p{color:#a8a399;margin:0 0 24px;max-width:68ch}
  code{color:#35a8a1}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;max-width:860px}
  a{display:flex;flex-direction:column;gap:4px;padding:14px 16px;border:1px solid #494741;background:#131311;color:#ebe7df;text-decoration:none}
  a span{font-size:11px;color:#848077}
  a:hover{background:#2f9a93;color:#081211;border-color:#2f9a93}
  a:hover span{color:#081211}
  a.missing{opacity:.45;pointer-events:none}
</style></head>
<body>
  <h1>BRUTALBENCH // LIVE HMR SAME-ORIGIN SUITE</h1>
  <p>All studios share <code>http://localhost:${proxyPort}</code> so IndexedDB, BroadcastChannel, shared fonts/palettes, theme sync, and relative sibling links work live with Vite HMR.</p>
  <div class="grid">
    ${cards}
  </div>
</body></html>`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${proxyPort}`);
  const pathname = url.pathname;

  if (pathname === '/' || pathname === '') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderIndexHtml());
    return;
  }

  const studio = matchStudio(pathname);
  if (!studio) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`BRUTALBENCH dev-suite: no studio mounted at ${pathname}`);
    return;
  }

  if (pathname === studio.prefix) {
    res.writeHead(302, { Location: `${studio.prefix}/${url.search}` });
    res.end();
    return;
  }

  const upstreamReq = http.request(
    {
      hostname: '127.0.0.1',
      port: studio.port,
      method: req.method,
      path: req.url,
      headers: {
        ...req.headers,
        host: `localhost:${proxyPort}`,
      },
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    }
  );

  upstreamReq.on('error', (err) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="2">
<style>body{margin:0;padding:48px;background:#0a0a09;color:#ebe7df;font:12px/1.6 monospace}</style></head>
<body><strong>${studio.name}</strong> Vite server on 127.0.0.1:${studio.port} is starting or offline (${err.message}). Retrying in 2s…</body></html>`);
  });

  req.pipe(upstreamReq);
});

server.on('upgrade', (req, clientSocket, head) => {
  clientSocket.on('error', () => {});
  const url = new URL(req.url || '/', `http://localhost:${proxyPort}`);
  const studio = matchStudio(url.pathname);
  if (!studio) {
    clientSocket.destroy();
    return;
  }

  const upstreamSocket = net.connect(studio.port, '127.0.0.1', () => {
    const headerLines = [`${req.method || 'GET'} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      headerLines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    }
    headerLines.push('', '');
    upstreamSocket.write(headerLines.join('\r\n'));
    if (head && head.length > 0) {
      upstreamSocket.write(head);
    }
    upstreamSocket.pipe(clientSocket);
    clientSocket.pipe(upstreamSocket);
  });

  upstreamSocket.on('error', () => {
    clientSocket.destroy();
  });
});

server.listen(proxyPort, proxyHost, () => {
  console.log(`\nBRUTALBENCH live HMR suite proxy ready -> http://localhost:${proxyPort}/`);
  for (const s of STUDIOS) {
    console.log(`  ${s.name.padEnd(14)} -> http://localhost:${proxyPort}${s.prefix}/ (upstream :${s.port})`);
  }
  console.log('');
});
