import {
  type StoredBenchFont,
  deleteBenchFont,
  listBenchFonts,
  putBenchFont,
  subscribeBenchEvents,
} from './bus';

export interface BenchFontEntry {
  id: string;
  label: string;
  family: string;
  category: 'mono' | 'sans' | 'serif' | 'display' | 'pixel' | 'custom';
  isCustom?: boolean;
  fileName?: string;
}

export const CURATED_BENCH_FONTS: BenchFontEntry[] = [
  {
    id: 'inter',
    label: 'INTER (GROTESQUE)',
    family: "'Inter', 'Helvetica Neue', Arial, sans-serif",
    category: 'sans',
  },
  {
    id: 'ibm-plex-mono',
    label: 'IBM PLEX MONO',
    family: "'IBM Plex Mono', ui-monospace, monospace",
    category: 'mono',
  },
  {
    id: 'space-grotesk',
    label: 'SPACE GROTESK',
    family: "'Space Grotesk', sans-serif",
    category: 'sans',
  },
  {
    id: 'silkscreen',
    label: 'SILKSCREEN (PIXEL)',
    family: "'Silkscreen', 'IBM Plex Mono', monospace",
    category: 'pixel',
  },
  {
    id: 'dotgothic',
    label: 'DOTGOTHIC16 (PIXEL/CJK)',
    family: "'DotGothic16', 'IBM Plex Mono', monospace",
    category: 'pixel',
  },
  {
    id: 'syne',
    label: 'SYNE (DISPLAY)',
    family: "'Syne', sans-serif",
    category: 'display',
  },
  {
    id: 'instrument-serif',
    label: 'INSTRUMENT SERIF',
    family: "'Instrument Serif', Georgia, serif",
    category: 'serif',
  },
  {
    id: 'newsreader',
    label: 'NEWSREADER (BOOK)',
    family: "'Newsreader', Georgia, serif",
    category: 'serif',
  },
];

const loadedCustomFonts = new Map<string, { stored: StoredBenchFont; face?: FontFace }>();

function inferFontMime(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.otf')) return 'font/otf';
  return 'font/ttf';
}

function cleanFontFamilyName(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/[^a-zA-Z0-9 ]/g, '')
      .trim()
      .slice(0, 36) || 'Custom Font'
  );
}

function toBenchFontEntry(stored: StoredBenchFont): BenchFontEntry {
  return {
    id: stored.id,
    label: `${stored.family.toUpperCase()} (CUSTOM)`,
    family: `'${stored.family}', sans-serif`,
    category: 'custom',
    isCustom: true,
    fileName: stored.fileName,
  };
}

async function registerFontFace(stored: StoredBenchFont): Promise<void> {
  if (loadedCustomFonts.has(stored.id)) return;
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') {
    loadedCustomFonts.set(stored.id, { stored });
    return;
  }
  const face = new FontFace(stored.family, stored.data.slice(0));
  const loaded = await face.load();
  document.fonts.add(loaded);
  loadedCustomFonts.set(stored.id, { stored, face: loaded });
}

/**
 * Hydrates all custom studio fonts from IndexedDB into `document.fonts`, removing any
 * fonts deleted in sibling tabs, and returns the combined curated + custom list.
 */
export async function hydrateBenchFonts(): Promise<BenchFontEntry[]> {
  const storedList = await listBenchFonts();
  const activeIds = new Set(storedList.map((f) => f.id));

  for (const [id, entry] of loadedCustomFonts.entries()) {
    if (!activeIds.has(id)) {
      if (entry.face && typeof document !== 'undefined') {
        try {
          document.fonts.delete(entry.face);
        } catch {
          // Ignore FontFaceSet removal quirks
        }
      }
      loadedCustomFonts.delete(id);
    }
  }

  for (const f of storedList) {
    try {
      await registerFontFace(f);
    } catch {
      // Skip corrupt font files
    }
  }

  return getAllBenchFonts();
}

export async function importBenchFontFiles(files: FileList | File[]): Promise<BenchFontEntry[]> {
  const added: BenchFontEntry[] = [];
  for (const file of Array.from(files)) {
    if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) continue;
    const data = await file.arrayBuffer();
    const family = cleanFontFamilyName(file.name);
    const id = `custom-${family.toLowerCase().replace(/\s+/g, '-')}-${Date.now().toString(36)}`;
    const stored: StoredBenchFont = {
      id,
      family,
      fileName: file.name,
      mimeType: file.type || inferFontMime(file.name),
      data,
      addedAt: Date.now(),
    };
    await registerFontFace(stored);
    await putBenchFont(stored);
    added.push(toBenchFontEntry(stored));
  }
  return added;
}

export async function removeBenchFont(id: string): Promise<BenchFontEntry[]> {
  const existing = loadedCustomFonts.get(id);
  if (existing?.face && typeof document !== 'undefined') {
    try {
      document.fonts.delete(existing.face);
    } catch {
      // Ignore
    }
  }
  loadedCustomFonts.delete(id);
  await deleteBenchFont(id);
  return getAllBenchFonts();
}

export function getAllBenchFonts(): BenchFontEntry[] {
  const custom = Array.from(loadedCustomFonts.values()).map(({ stored }) =>
    toBenchFontEntry(stored)
  );
  return [...CURATED_BENCH_FONTS, ...custom];
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/** Builds self-contained `@font-face` CSS rules for standalone SVG exports. */
export function buildEmbeddedBenchFontCss(usedFamilies: string[]): string {
  const rules: string[] = [];
  for (const { stored } of loadedCustomFonts.values()) {
    if (!usedFamilies.some((fam) => fam.includes(stored.family))) continue;
    const b64 = arrayBufferToBase64(stored.data);
    rules.push(
      `@font-face { font-family: '${stored.family}'; src: url('data:${stored.mimeType};base64,${b64}'); font-weight: 100 900; font-style: normal; }`
    );
  }
  return rules.join('\n');
}

/**
 * Hydrates studio fonts immediately and subscribes to live `font-updated` events so
 * custom fonts imported or deleted in any open sibling studio sync automatically.
 */
export function subscribeBenchFonts(onChange: (fonts: BenchFontEntry[]) => void): () => void {
  void hydrateBenchFonts().then(onChange);
  return subscribeBenchEvents((ev) => {
    if (ev.type === 'font-updated') {
      void hydrateBenchFonts().then(onChange);
    }
  });
}
