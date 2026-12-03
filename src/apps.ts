export type BenchAppId = 'mimeographist' | 'tesselator' | 'bricoleur' | 'geometer' | (string & {});

export type BenchAssetKind = 'texture-recipe' | 'cover-preview' | 'plate-image';

export interface BenchAppEntry {
  id: BenchAppId;
  name: string;
  shortLabel: string;
  tagline: string;
  /** Relative sibling path when hosted under the same origin (e.g. GitHub Pages) */
  basePath: string;
  acceptsKinds: BenchAssetKind[];
}

export const BENCH_APPS: BenchAppEntry[] = [
  {
    id: 'mimeographist',
    name: 'MIMEOGRAPHIST',
    shortLabel: 'MIMEO',
    tagline: 'Procedural analog print, 1-bit dithering & SVG texture studio',
    basePath: '../mimeographist/',
    acceptsKinds: ['cover-preview', 'plate-image', 'texture-recipe'],
  },
  {
    id: 'tesselator',
    name: 'TESSELATOR',
    shortLabel: 'TESSEL',
    tagline: 'Cellular brutalist grids, typography, primitives & color composer',
    basePath: '../tesselator/',
    acceptsKinds: ['plate-image', 'texture-recipe'],
  },
  {
    id: 'bricoleur',
    name: 'BRICOLEUR',
    shortLabel: 'BRICO',
    tagline: 'Archival foraging, inspiration board & brutalist plate lab',
    basePath: '../bricoleur/',
    acceptsKinds: ['texture-recipe', 'plate-image'],
  },
  {
    id: 'geometer',
    name: 'GEOMETER',
    shortLabel: 'GEOM',
    tagline: 'Parametric brutalist SVG wireframes, globes, signals & emblems',
    basePath: '../geometer/',
    acceptsKinds: ['plate-image'],
  },
];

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
 * Resolves the target URL for a sibling brutalbench app, preserving same-origin
 * relative paths (`../bricoleur/`, `../mimeographist/`) on GitHub Pages and unified
 * local preview servers, with optional localStorage overrides for custom hosts.
 */
export function resolveSiblingUrl(
  appId: BenchAppId,
  hashParams?: Record<string, string | undefined>
): string {
  const overrides = getBenchUrlOverrides();
  const app = findBenchApp(appId);
  const rawBase = overrides[appId] || app?.basePath || `../${appId}/`;

  let resolved: URL;
  try {
    resolved = new URL(rawBase, window.location.href);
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
