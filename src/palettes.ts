import type { BenchAppId } from './apps';
import {
  type StoredBenchPalette,
  createBenchId,
  deleteBenchPalette,
  listBenchPalettes,
  putBenchPalette,
  subscribeBenchEvents,
} from './bus';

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

export interface BenchPaletteSpec {
  id: BenchPaletteId;
  name: string;
  bg: string | null;
  tones: [string, string, string, string];
  spotInk?: string;
  isLightInk?: boolean;
  isCustom?: boolean;
  fromApp?: BenchAppId;
  previewBg: string;
  previewFg: string;
}

export const BENCH_PALETTES: BenchPaletteSpec[] = [
  {
    id: 'paper-ink',
    name: 'PAPER / INK',
    bg: '#EBE7DF',
    tones: ['#0D0D0C', '#3A3936', '#76736C', '#B6B1A7'],
    spotInk: '#4A4843',
    previewBg: '#EBE7DF',
    previewFg: '#0D0D0C',
  },
  {
    id: 'noir-chalk',
    name: 'NOIR / CHALK',
    bg: '#0A0A0A',
    tones: ['#ECEAE4', '#B2AFA8', '#6B6964', '#33322F'],
    spotInk: '#C4C1B8',
    isLightInk: true,
    previewBg: '#0A0A0A',
    previewFg: '#ECEAE4',
  },
  {
    id: 'stark-bw',
    name: 'STARK B&W',
    bg: '#FFFFFF',
    tones: ['#000000', '#383838', '#7A7A7A', '#BEBEBE'],
    spotInk: '#444444',
    previewBg: '#FFFFFF',
    previewFg: '#000000',
  },
  {
    id: 'concrete',
    name: 'CONCRETE',
    bg: '#C8C6BF',
    tones: ['#111110', '#3E3D3A', '#6D6B66', '#9B9991'],
    spotInk: '#4E4C47',
    previewBg: '#C8C6BF',
    previewFg: '#111110',
  },
  {
    id: 'newsprint',
    name: 'NEWSPRINT',
    bg: '#DDD7C8',
    tones: ['#181715', '#47443E', '#817C71', '#B5AF9F'],
    spotInk: '#59544B',
    previewBg: '#DDD7C8',
    previewFg: '#181715',
  },
  {
    id: 'transparent',
    name: 'ALPHA BLK / INK',
    bg: null,
    tones: ['#0A0A0A', '#3D3D3D', '#787878', '#B4B4B4'],
    spotInk: '#3D3D3D',
    previewBg: 'transparent',
    previewFg: '#0A0A0A',
  },
  {
    id: 'alpha-white',
    name: 'ALPHA WHT / SCREEN',
    bg: null,
    tones: ['#F4F2EC', '#CFCBC2', '#9A968D', '#66635C'],
    spotInk: '#FFFFFF',
    isLightInk: true,
    previewBg: 'transparent',
    previewFg: '#F4F2EC',
  },
  {
    id: 'muted-ocean',
    name: 'OCEAN / WASH',
    bg: '#E8E6DF',
    tones: ['#22454B', '#4B7479', '#7FA0A2', '#B7C8C6'],
    spotInk: '#8C6A52',
    previewBg: '#E8E6DF',
    previewFg: '#22454B',
  },
  {
    id: 'riso-vermilion',
    name: 'RISO RED / DUO',
    bg: '#EFEBE1',
    tones: ['#141413', '#42403C', '#7C7870', '#B8B3A8'],
    spotInk: '#D93B26',
    previewBg: '#EFEBE1',
    previewFg: '#D93B26',
  },
  {
    id: 'federal-blue',
    name: 'FED BLUE / DUO',
    bg: '#EFEBE1',
    tones: ['#15429A', '#3C64B4', '#7494CC', '#B2C3E0'],
    spotInk: '#E02A3B',
    previewBg: '#EFEBE1',
    previewFg: '#15429A',
  },
  {
    id: 'acid-lime',
    name: 'ACID LIME / INK',
    bg: '#DDF928',
    tones: ['#171E0B', '#3E4D16', '#728A21', '#B2CA25'],
    spotInk: '#0A6E36',
    previewBg: '#DDF928',
    previewFg: '#171E0B',
  },
  {
    id: 'phosphor-cyan',
    name: 'CYANO / INK',
    bg: '#0B1628',
    tones: ['#5BE0FF', '#2BB4D8', '#1576A3', '#103D64'],
    spotInk: '#4AF27D',
    isLightInk: true,
    previewBg: '#0B1628',
    previewFg: '#5BE0FF',
  },
];

const hydratedCustomPalettes = new Map<string, BenchPaletteSpec>();

function parseHexRgb(hex: string): { r: number; g: number; b: number; lum: number; chroma: number } {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) {
    return { r: 16, g: 16, b: 16, lum: 0.06, chroma: 0 };
  }
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  return { r, g, b, lum, chroma };
}

function normalizeHex(hex: string): string {
  const { r, g, b } = parseHexRgb(hex);
  const toHex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Resolves any built-in or hydrated custom bus palette by ID (falling back to `paper-ink`).
 */
export function getBenchPalette(id: string): BenchPaletteSpec {
  return (
    hydratedCustomPalettes.get(id) ??
    BENCH_PALETTES.find((p) => p.id === id) ??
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
    hydratedCustomPalettes.set(p.id, {
      ...p,
      isCustom: true,
    });
  }
  return getAllBenchPalettes();
}

/**
 * Converts a set of sampled hex swatches (such as Bricoleur's 5-tone archival photo
 * swatches) into a print-ready `StoredBenchPalette` (assigning paper stock to the
 * lightest swatch, 4 progressive ink tones, and the highest-chroma swatch as `spotInk`),
 * stores it on the shared bus, and broadcasts `palette-updated` to all open studios.
 */
export async function publishSwatchesAsBenchPalette(
  label: string,
  swatches: string[],
  fromApp?: BenchAppId
): Promise<BenchPaletteSpec> {
  const normalized = (swatches.length > 0 ? swatches : ['#0D0D0C', '#4A4843', '#848077', '#C8C6BF', '#EBE7DF'])
    .map(normalizeHex);

  const sortedByLum = [...normalized].sort((a, b) => parseHexRgb(a).lum - parseHexRgb(b).lum);
  while (sortedByLum.length < 5) {
    sortedByLum.push(sortedByLum[sortedByLum.length - 1] ?? '#EBE7DF');
  }

  const paperBg = sortedByLum[sortedByLum.length - 1];
  const inkCandidates = sortedByLum.slice(0, 4) as [string, string, string, string];

  let spotInk = inkCandidates[1];
  let bestChroma = -1;
  for (const hex of inkCandidates) {
    const { chroma } = parseHexRgb(hex);
    if (chroma > bestChroma) {
      bestChroma = chroma;
      spotInk = hex;
    }
  }

  const cleanName =
    label
      .replace(/^PALETTE\s*\/\/\s*/i, '')
      .trim()
      .toUpperCase()
      .slice(0, 22) || 'FORAGED STOCK';

  const id = createBenchId('pal');
  const stored: StoredBenchPalette = {
    id,
    name: `${cleanName} ★`,
    bg: paperBg,
    tones: inkCandidates,
    spotInk,
    isLightInk: false,
    previewBg: paperBg,
    previewFg: inkCandidates[0],
    fromApp,
    addedAt: Date.now(),
  };

  hydratedCustomPalettes.set(id, { ...stored, isCustom: true });
  await putBenchPalette(stored);
  return { ...stored, isCustom: true };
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
