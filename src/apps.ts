export type BenchAppId = 'mimeographist' | 'tesselator' | 'bricoleur' | 'geometer' | (string & {});

export type BenchAssetKind = 'texture-recipe' | 'cover-preview' | 'plate-image';

export interface BenchAppEntry {
  id: BenchAppId;
  name: string;
  shortLabel: string;
  tagline: string;
  /** Relative sibling path when hosted under the same origin (e.g. GitHub Pages, dev-suite, preview-suite) */
  basePath: string;
  /** Default standalone Vite dev port when running a single studio outside `dev-suite.mjs` */
  devPort?: number;
  acceptsKinds: BenchAssetKind[];
}

export const BENCH_APPS: BenchAppEntry[] = [
  {
    id: 'mimeographist',
    name: 'MIMEOGRAPHIST',
    shortLabel: 'MIMEO',
    tagline: 'Procedural analog print, 1-bit dithering & SVG texture studio',
    basePath: '../mimeographist/',
    devPort: 5173,
    acceptsKinds: ['cover-preview', 'plate-image', 'texture-recipe'],
  },
  {
    id: 'tesselator',
    name: 'TESSELATOR',
    shortLabel: 'TESSEL',
    tagline: 'Cellular brutalist grids, typography, primitives & color composer',
    basePath: '../tesselator/',
    devPort: 5175,
    acceptsKinds: ['plate-image', 'texture-recipe'],
  },
  {
    id: 'bricoleur',
    name: 'BRICOLEUR',
    shortLabel: 'BRICO',
    tagline: 'Archival foraging, inspiration board & brutalist plate lab',
    basePath: '../bricoleur/',
    devPort: 5174,
    acceptsKinds: ['texture-recipe', 'plate-image'],
  },
  {
    id: 'geometer',
    name: 'GEOMETER',
    shortLabel: 'GEOM',
    tagline: 'Parametric brutalist SVG wireframes, globes, signals & emblems',
    basePath: '../geometer/',
    devPort: 5177,
    acceptsKinds: ['plate-image'],
  },
];

const STANDALONE_DEV_PORTS = new Set(
  BENCH_APPS.map((a) => a.devPort).filter((p): p is number => typeof p === 'number')
);

const URL_OVERRIDES_KEY = 'brutalbench-urls';

export function getBenchUrlOverrides(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(URL_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function setBenchUrlOverride(appId: BenchAppId, url: string): void {
  try {
    const current = getBenchUrlOverrides();
    if (!url.trim()) {
      delete current[appId];
    } else {
      current[appId] = url.trim();
    }
    window.localStorage.setItem(URL_OVERRIDES_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function findBenchApp(appId: BenchAppId): BenchAppEntry | undefined {
  return BENCH_APPS.find((a) => a.id === appId);
}

/**
 * Returns all registered sibling studios that declare support for `kind` in `acceptsKinds`.
 */
export function getAcceptingBenchApps(
  kind: BenchAssetKind,
  excludeApp?: BenchAppId
): BenchAppEntry[] {
  return BENCH_APPS.filter(
    (app) => app.id !== excludeApp && app.acceptsKinds.includes(kind)
  );
}

/**
 * Resolves the target URL for a sibling brutalbench app, preserving same-origin
 * relative paths (`../bricoleur/`, `../mimeographist/`) on GitHub Pages, `dev-suite.mjs`,
 * and `preview-suite.mjs`, while automatically falling back to standalone Vite dev ports
 * when running a single studio directly at `http://localhost:<devPort>/`.
 */
export function resolveSiblingUrl(
  appId: BenchAppId,
  hashParams?: Record<string, string | undefined>
): string {
  const overrides = getBenchUrlOverrides();
  const app = findBenchApp(appId);
  let rawBase = overrides[appId];

  if (!rawBase && typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, port, pathname } = window.location;
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
    const numericPort = Number(port);
    if (
      isLocalHost &&
      (pathname === '/' || pathname === '/index.html') &&
      STANDALONE_DEV_PORTS.has(numericPort) &&
      app?.devPort
    ) {
      rawBase = `${protocol}//${hostname}:${app.devPort}/`;
    }
  }

  const effectiveBase = rawBase || app?.basePath || `../${appId}/`;

  let resolved: URL;
  try {
    resolved = new URL(effectiveBase, window.location.href);
  } catch {
    resolved = new URL(`../${appId}/`, 'https://coiledlamb.github.io/mimeographist/');
  }

  if (hashParams) {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(hashParams)) {
      if (v !== undefined && v !== '') {
        parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
      }
    }
    if (parts.length > 0) {
      resolved.hash = parts.join('&');
    }
  }

  return resolved.toString();
}
