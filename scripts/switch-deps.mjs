import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Switches sibling studio package.json dependencies between local development
 * (`file:../brutalbench`, `file:../mimeographist`) and GitHub Pages CI
 * (`github:CoiledLamb/brutalbench#main`, `github:CoiledLamb/mimeographist#main`).
 *
 * Usage:
 *   node scripts/switch-deps.mjs github
 *   node scripts/switch-deps.mjs local
 */
const mode = process.argv[2];
if (mode !== 'github' && mode !== 'local') {
  console.error('Usage: node scripts/switch-deps.mjs <github|local>');
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scratchRoot = path.resolve(__dirname, '..', '..');

const MAP = {
  local: {
    brutalbench: 'file:../brutalbench',
    mimeographist: 'file:../mimeographist',
  },
  github: {
    brutalbench: 'github:CoiledLamb/brutalbench#main',
    mimeographist: 'github:CoiledLamb/mimeographist#main',
  },
};

for (const repo of ['mimeographist', 'tesselator', 'bricoleur', 'geometer']) {
  const pkgPath = path.join(scratchRoot, repo, 'package.json');
  if (!fs.existsSync(pkgPath)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (!pkg.dependencies) continue;
  let changed = false;
  for (const dep of ['brutalbench', 'mimeographist']) {
    if (dep in pkg.dependencies) {
      pkg.dependencies[dep] = MAP[mode][dep];
      changed = true;
    }
  }
  if (changed) {
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
    console.log(`Updated ${repo}/package.json -> ${mode} deps`);
  }
}

console.log(
  mode === 'github'
    ? 'Next: run `npm install` inside mimeographist/ and bricoleur/ to update package-lock.json before pushing.'
    : 'Next: run `npm install` inside mimeographist/ and bricoleur/ to re-link local folders.'
);
