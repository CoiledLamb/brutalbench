import type { BenchAppId } from './apps';
import {
  type BenchPalette,
  type LegacyPaletteFields,
  type RampStop,
  chroma,
  fromLegacyFields,
  luma,
  normalizeHex,
  normalizePalette,
  toLegacyFields,
} from './ramp';
import {
  type StoredBenchPalette,
  createBenchId,
  deleteBenchPalette,
  listBenchPalettes,
  putBenchPalette,
  subscribeBenchEvents,
} from './bus';
import { BENCH_PALETTE_LIBRARY } from './palette-library';

export type BuiltinBenchPaletteId =
  | 'paper-ink'
  | 'noir-chalk'
  | 'stark-bw'
  | 'concrete'
  | 'newsprint'
  | 'transparent'
  | 'alpha-white'
  | 'muted-ocean'
  | 'riso-vermilion'
  | 'federal-blue'
  | 'acid-lime'
  | 'phosphor-cyan';

export type BenchPaletteId = BuiltinBenchPaletteId | (string & {});

/**
 * A palette as studios receive it: the v2 fields (ground, ramp, spots; see `./ramp`)
 * plus the legacy fields (bg, 4 ink-first tones, spotInk, previews) derived from them.
 * New code should read it through the `./ramp` helpers (`inkOf`, `tonesOf`, `spotOf`,
 * `rampLut`, ...) instead of indexing `tones`.
 */
export interface BenchPaletteSpec extends BenchPalette, LegacyPaletteFields {
  id: BenchPaletteId;
}

function stops(...colors: string[]): RampStop[] {
  return colors.map((color) => ({ color }));
}

/** Built-in palettes in v2 form. Ramps run dark to light (gradient-map order). */
export const BENCH_PALETTE_DEFS: BenchPalette[] = [
  {
    id: 'paper-ink',
    name: 'PAPER / INK',
    family: 'print',
    ground: '#EBE7DF',
    ramp: stops('#0D0D0C', '#3A3936', '#76736C', '#B6B1A7'),
    spots: ['#4A4843'],
  },
  {
    id: 'noir-chalk',
    name: 'NOIR / CHALK',
    family: 'print',
    ground: '#0A0A0A',
    ramp: stops('#33322F', '#6B6964', '#B2AFA8', '#ECEAE4'),
    spots: ['#C4C1B8'],
  },
  {
    id: 'stark-bw',
    name: 'STARK B&W',
    family: 'print',
    ground: '#FFFFFF',
    ramp: stops('#000000', '#383838', '#7A7A7A', '#BEBEBE'),
    spots: ['#444444'],
  },
  {
    id: 'concrete',
    name: 'CONCRETE',
    family: 'print',
    ground: '#C8C6BF',
    ramp: stops('#111110', '#3E3D3A', '#6D6B66', '#9B9991'),
    spots: ['#4E4C47'],
  },
  {
    id: 'newsprint',
    name: 'NEWSPRINT',
    family: 'print',
    ground: '#DDD7C8',
    ramp: stops('#181715', '#47443E', '#817C71', '#B5AF9F'),
    spots: ['#59544B'],
  },
  {
    id: 'transparent',
    name: 'ALPHA BLK / INK',
    family: 'print',
    ground: null,
    ramp: stops('#0A0A0A', '#3D3D3D', '#787878', '#B4B4B4'),
    spots: ['#3D3D3D'],
  },
  {
    id: 'alpha-white',
    name: 'ALPHA WHT / SCREEN',
    family: 'print',
    ground: null,
    ramp: stops('#66635C', '#9A968D', '#CFCBC2', '#F4F2EC'),
    spots: ['#FFFFFF'],
  },
  {
    id: 'muted-ocean',
    name: 'OCEAN / WASH',
    family: 'duo',
    ground: '#E8E6DF',
    ramp: stops('#22454B', '#4B7479', '#7FA0A2', '#B7C8C6'),
    spots: ['#8C6A52'],
  },
  {
    id: 'riso-vermilion',
    name: 'RISO RED / DUO',
    family: 'duo',
    ground: '#EFEBE1',
    ramp: stops('#141413', '#42403C', '#7C7870', '#B8B3A8'),
    spots: ['#D93B26'],
  },
  {
    id: 'federal-blue',
    name: 'FED BLUE / DUO',
    family: 'duo',
    ground: '#EFEBE1',
    ramp: stops('#15429A', '#3C64B4', '#7494CC', '#B2C3E0'),
    spots: ['#E02A3B'],
  },
  {
    id: 'acid-lime',
    name: 'ACID LIME / INK',
    family: 'acid',
    ground: '#DDF928',
    ramp: stops('#171E0B', '#3E4D16', '#728A21', '#B2CA25'),
    spots: ['#0A6E36'],
  },
  {
    id: 'phosphor-cyan',
    name: 'CYANO / INK',
    family: 'phosphor',
    ground: '#0B1628',
    ramp: stops('#103D64', '#1576A3', '#2BB4D8', '#5BE0FF'),
    spots: ['#4AF27D'],
  },
];

/** Upgrades a v2 palette into the full spec (adds the derived legacy fields). */
export function toBenchPaletteSpec(p: BenchPalette): BenchPaletteSpec {
  const clean = normalizePalette(p);
  return { ...clean, ...toLegacyFields(clean), id: clean.id };
}

/** Legacy view of the built-ins (bg + tones + spotInk). Byte-identical to pre-v2 bench. */
export const BENCH_PALETTES: BenchPaletteSpec[] = BENCH_PALETTE_DEFS.map(toBenchPaletteSpec);

const hydratedCustomPalettes = new Map<string, BenchPaletteSpec>();

/**
 * Reads a stored record of either generation. Pre-v2 records (bg + tones only) are
 * migrated to a ramp; v2 records keep their ramp and get fresh derived legacy fields.
 */
export function storedToBenchPaletteSpec(stored: StoredBenchPalette): BenchPaletteSpec {
  const base = { id: stored.id, name: stored.name, fromApp: stored.fromApp, isCustom: true };
  const v2: BenchPalette =
    Array.isArray(stored.ramp) && stored.ramp.length > 0
      ? {
          ...base,
          family: stored.family,
          ground: stored.ground === undefined ? stored.bg ?? null : stored.ground,
          ramp: stored.ramp,
          spots: stored.spots,
          interp: stored.interp,
          ink: stored.ink,
        }
      : fromLegacyFields(base, {
          bg: stored.bg ?? null,
          tones: stored.tones,
          spotInk: stored.spotInk,
          isLightInk: stored.isLightInk,
        });
  for (const k of ['family', 'spots', 'interp', 'ink', 'fromApp'] as const) {
    if (v2[k] === undefined) delete v2[k];
  }
  return toBenchPaletteSpec({ ...v2, isCustom: true });
}

/**
 * Builds the record written to IndexedDB. It carries both the v2 fields and the legacy
 * fields, so studio builds that predate v2 (same origin, same database) can still read it.
 */
export function benchPaletteToStored(p: BenchPalette, addedAt = Date.now()): StoredBenchPalette {
  const spec = toBenchPaletteSpec(p);
  const { isCustom: _isCustom, ...rest } = spec;
  return { ...rest, id: spec.id, addedAt };
}

let libraryCache: Map<string, BenchPaletteSpec> | null = null;
function libraryById(): Map<string, BenchPaletteSpec> {
  if (!libraryCache) libraryCache = new Map(BENCH_PALETTE_LIBRARY.map((p) => [p.id, toBenchPaletteSpec(p)]));
  return libraryCache;
}

/** The full library (built-ins first, then the expanded families), as specs. */
export function getBenchPaletteLibrary(): BenchPaletteSpec[] {
  return [...BENCH_PALETTES, ...libraryById().values()];
}

/**
 * Resolves any built-in or hydrated custom bus palette by ID (falling back to `paper-ink`).
 */
export function getBenchPalette(id: string): BenchPaletteSpec {
  return (
    hydratedCustomPalettes.get(id) ??
    BENCH_PALETTES.find((p) => p.id === id) ??
    libraryById().get(id) ??
    BENCH_PALETTES[0]
  );
}

/** Returns built-in palettes followed by any custom palettes synced on the Transfer Bus. */
export function getAllBenchPalettes(): BenchPaletteSpec[] {
  return [...BENCH_PALETTES, ...Array.from(hydratedCustomPalettes.values())];
}

export async function hydrateBenchPalettes(): Promise<BenchPaletteSpec[]> {
  const stored = await listBenchPalettes();
  hydratedCustomPalettes.clear();
  for (const p of stored) {
    hydratedCustomPalettes.set(p.id, storedToBenchPaletteSpec(p));
  }
  return getAllBenchPalettes();
}

/**
 * Saves a custom palette (new or edited) to the shared bus and broadcasts
 * `palette-updated`. Pass an existing custom id to overwrite it; omit `id` for a new one.
 */
export async function saveCustomBenchPalette(
  palette: Omit<BenchPalette, 'id'> & { id?: string }
): Promise<BenchPaletteSpec> {
  const id = palette.id && hydratedCustomPalettes.has(palette.id) ? palette.id : createBenchId('pal');
  const stored = benchPaletteToStored({ ...palette, id, isCustom: true });
  const spec = storedToBenchPaletteSpec(stored);
  hydratedCustomPalettes.set(id, spec);
  await putBenchPalette(stored);
  return spec;
}

/**
 * Builds a palette from sampled swatches without dropping any: every swatch goes into
 * the ramp (dark to light, resampled to 8 if there are more), the lightest is also the
 * ground, and the most saturated non-ground swatch is the spot.
 */
export function swatchesToBenchPalette(label: string, swatches: string[], fromApp?: BenchAppId): Omit<BenchPalette, 'id'> {
  const normalized = (swatches.length > 0 ? swatches : ['#0D0D0C', '#4A4843', '#848077', '#C8C6BF', '#EBE7DF'])
    .map(normalizeHex);
  const sorted = [...normalized].sort((a, b) => luma(a) - luma(b));
  if (sorted.length === 1) sorted.push(sorted[0]);
  const ground = sorted[sorted.length - 1];
  let spot = sorted[0];
  let best = -1;
  for (const hex of sorted.slice(0, -1)) {
    const c = chroma(hex);
    if (c > best) {
      best = c;
      spot = hex;
    }
  }
  const cleanName =
    label
      .replace(/^PALETTE\s*\/\/\s*/i, '')
      .trim()
      .toUpperCase()
      .slice(0, 22) || 'FORAGED STOCK';
  const out: Omit<BenchPalette, 'id'> = {
    name: `${cleanName} ★`,
    family: 'custom',
    ground,
    ramp: sorted.map((color) => ({ color })),
    spots: [spot],
  };
  if (fromApp) out.fromApp = fromApp;
  return out;
}

/**
 * Publishes sampled hex swatches (such as Bricoleur's archival photo swatches) as a
 * custom palette on the shared bus. Since v2 nothing is dropped: all swatches form the
 * ramp (see `swatchesToBenchPalette`).
 */
export async function publishSwatchesAsBenchPalette(
  label: string,
  swatches: string[],
  fromApp?: BenchAppId
): Promise<BenchPaletteSpec> {
  return saveCustomBenchPalette(swatchesToBenchPalette(label, swatches, fromApp));
}

export async function removeCustomBenchPalette(id: string): Promise<BenchPaletteSpec[]> {
  hydratedCustomPalettes.delete(id);
  await deleteBenchPalette(id);
  return getAllBenchPalettes();
}

export function subscribeBenchPalettes(
  onChange: (palettes: BenchPaletteSpec[]) => void
): () => void {
  void hydrateBenchPalettes().then(onChange);
  return subscribeBenchEvents((ev) => {
    if (ev.type === 'palette-updated') {
      void hydrateBenchPalettes().then(onChange);
    }
  });
}

export * from './ramp';
export { BENCH_PALETTE_LIBRARY, BENCH_PALETTE_FAMILIES } from './palette-library';
