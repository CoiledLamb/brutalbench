import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Manages sibling studio dependencies across the BRUTALBENCH suite:
 *
 *   node scripts/switch-deps.mjs link
 *     Zero-git-churn mode: links `node_modules/brutalbench` and `node_modules/mimeographist`
 *     directly to local sibling folders using junctions/symlinks WITHOUT modifying `package.json`
 *     or `package-lock.json`.
 *
 *   node scripts/switch-deps.mjs local
 *     Rewrites sibling `package.json` dependencies to `file:../brutalbench` / `file:../mimeographist`
 *     and refreshes `node_modules` links.
 *
 *   node scripts/switch-deps.mjs github
 *     Rewrites sibling `package.json` dependencies to `github:CoiledLamb/<repo>#main` for GitHub CI.
 */
const mode = process.argv[2];
if (mode !== 'github' && mode !== 'local' && mode !== 'link') {
  console.error('Usage: node scripts/switch-deps.mjs <link|local|github>');
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const suiteRoot = path.resolve(__dirname, '..', '..');

const STUDIOS = ['mimeographist', 'tesselator', 'bricoleur', 'geometer'];
const LOCAL_TARGETS = {
  brutalbench: path.join(suiteRoot, 'brutalbench'),
  mimeographist: path.join(suiteRoot, 'mimeographist'),
};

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

function ensureLocalLink(studioDir, depName, targetDir) {
  if (!fs.existsSync(targetDir)) return false;
  const nmDir = path.join(studioDir, 'node_modules');
  if (!fs.existsSync(nmDir)) {
    fs.mkdirSync(nmDir, { recursive: true });
  }
  const linkPath = path.join(nmDir, depName);
  fs.rmSync(linkPath, { recursive: true, force: true });
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(targetDir, linkPath, linkType);
  return true;
}

const touchedRepos = [];

for (const repo of STUDIOS) {
  const studioDir = path.join(suiteRoot, repo);
  const pkgPath = path.join(studioDir, 'package.json');
  if (!fs.existsSync(pkgPath)) continue;

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (!pkg.dependencies) continue;

  if (mode === 'link') {
    const linked = [];
    for (const [dep, targetDir] of Object.entries(LOCAL_TARGETS)) {
      if (dep === repo) continue;
      if (dep in pkg.dependencies && ensureLocalLink(studioDir, dep, targetDir)) {
        linked.push(dep);
      }
    }
    if (linked.length > 0) {
      console.log(`Linked ${repo}/node_modules -> local [${linked.join(', ')}] (package.json untouched)`);
      touchedRepos.push(repo);
    }
    continue;
  }

  let changed = false;
  for (const dep of ['brutalbench', 'mimeographist']) {
    if (dep === repo) continue;
    if (dep in pkg.dependencies && pkg.dependencies[dep] !== MAP[mode][dep]) {
      pkg.dependencies[dep] = MAP[mode][dep];
      changed = true;
    }
    if (mode === 'local' && dep in pkg.dependencies) {
      ensureLocalLink(studioDir, dep, LOCAL_TARGETS[dep]);
    }
  }

  if (changed) {
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
    console.log(`Updated ${repo}/package.json -> ${mode} deps`);
    touchedRepos.push(repo);
  }
}

if (mode === 'github') {
  console.log(
    `Next: run \`npm install\` inside [${STUDIOS.join(', ')}] to refresh package-lock.json before pushing, then \`npm run deps:link\` to resume local dev without dirtying git.`
  );
} else if (mode === 'local') {
  console.log(`Local file:../ links active across [${STUDIOS.join(', ')}].`);
} else {
  console.log(`Zero-churn local junctions active across [${touchedRepos.join(', ')}].`);
}
