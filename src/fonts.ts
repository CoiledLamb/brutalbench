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

/**
 * Builds `@font-face` rules for **custom** (user-imported) fonts only.
 * @deprecated Use `embedBenchFontCss()`, which also embeds the curated fonts. An SVG
 * rasterized through an image element cannot see the page's web fonts, so curated
 * families silently fall back to a default face without embedding.
 */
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

/* ==================== SELF-CONTAINED EXPORT EMBEDDING ==================== */

const embeddedSrcCache = new Map<string, Promise<string | null>>();

function primaryFamilyName(family: string): string {
  return family.split(',')[0].trim().replace(/^['"]|['"]$/g, '').toLowerCase();
}

/** Parses a CSS `unicode-range` descriptor into inclusive [start, end] code point pairs. */
function parseUnicodeRange(range: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const raw of range.split(',')) {
    const part = raw.trim().replace(/^u\+/i, '');
    if (!part) continue;
    if (part.includes('?')) {
      out.push([parseInt(part.replace(/\?/g, '0'), 16), parseInt(part.replace(/\?/g, 'F'), 16)]);
    } else if (part.includes('-')) {
      const [a, b] = part.split('-');
      out.push([parseInt(a, 16), parseInt(b, 16)]);
    } else {
      const cp = parseInt(part, 16);
      out.push([cp, cp]);
    }
  }
  return out.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
}

function rangeCoversText(range: string, text: string): boolean {
  if (!range.trim()) return true;
  const spans = parseUnicodeRange(range);
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (spans.some(([a, b]) => cp >= a && cp <= b)) return true;
  }
  return false;
}

function collectFontFaceRules(): Array<{ rule: CSSFontFaceRule; baseHref: string }> {
  const found: Array<{ rule: CSSFontFaceRule; baseHref: string }> = [];
  if (typeof document === 'undefined') return found;
  const walk = (rules: CSSRuleList | undefined, baseHref: string) => {
    if (!rules) return;
    for (const rule of Array.from(rules)) {
      if (typeof CSSFontFaceRule !== 'undefined' && rule instanceof CSSFontFaceRule) {
        found.push({ rule, baseHref });
      } else if (typeof CSSImportRule !== 'undefined' && rule instanceof CSSImportRule) {
        try {
          walk(rule.styleSheet?.cssRules, rule.styleSheet?.href || baseHref);
        } catch {
          // Cross-origin import: unreadable, skip
        }
      } else if ('cssRules' in rule) {
        walk((rule as CSSGroupingRule).cssRules, baseHref);
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules, sheet.href || document.baseURI);
    } catch {
      // Cross-origin stylesheet (e.g. a CDN font sheet): unreadable, skip
    }
  }
  return found;
}

function firstWoffUrl(src: string): string | null {
  const urls = Array.from(src.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)).map((m) => m[2]);
  return urls.find((u) => /\.woff2?(\?|#|$)/i.test(u)) ?? urls[0] ?? null;
}

async function fetchAsDataUrl(url: string): Promise<string | null> {
  let pending = embeddedSrcCache.get(url);
  if (!pending) {
    pending = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        const mime = /\.woff2(\?|#|$)/i.test(url)
          ? 'font/woff2'
          : /\.woff(\?|#|$)/i.test(url)
            ? 'font/woff'
            : res.headers.get('content-type') || 'font/ttf';
        return `data:${mime};base64,${arrayBufferToBase64(buf)}`;
      } catch {
        return null;
      }
    })();
    embeddedSrcCache.set(url, pending);
  }
  return pending;
}

export interface EmbedBenchFontOptions {
  /**
   * The text actually drawn with these fonts. When given, only `@font-face` chunks whose
   * `unicode-range` covers at least one of its characters are embedded (keeps
   * DotGothic16's Japanese chunks out of Latin-only exports). Defaults to Latin coverage.
   */
  text?: string;
}

/**
 * Builds self-contained `@font-face` CSS (fonts inlined as base64 data URLs) for every
 * family in `usedFamilies`: the self-hosted curated set from `brutalbench/fonts.css` plus
 * any custom fonts imported through `importBenchFontFiles()`.
 *
 * Use it for every SVG export and for every SVG you rasterize through an image element:
 * an SVG loaded as an image cannot reach the page's web fonts or the network, so
 * un-embedded families render in a default fallback face.
 */
export async function embedBenchFontCss(
  usedFamilies: string[],
  opts?: EmbedBenchFontOptions
): Promise<string> {
  const wanted = new Set(usedFamilies.map(primaryFamilyName).filter(Boolean));
  if (wanted.size === 0) return '';
  const coverageText = opts?.text ?? 'Aa0';

  const rules: string[] = [];
  const customFamilies = new Set<string>();
  for (const { stored } of loadedCustomFonts.values()) {
    const fam = stored.family.toLowerCase();
    if (!wanted.has(fam)) continue;
    customFamilies.add(fam);
    rules.push(
      `@font-face { font-family: '${stored.family}'; src: url('data:${stored.mimeType};base64,${arrayBufferToBase64(stored.data)}'); font-weight: 100 900; font-style: normal; }`
    );
  }

  const jobs: Array<Promise<string | null>> = [];
  for (const { rule, baseHref } of collectFontFaceRules()) {
    const family = primaryFamilyName(rule.style.getPropertyValue('font-family'));
    if (!wanted.has(family) || customFamilies.has(family)) continue;
    const range = rule.style.getPropertyValue('unicode-range');
    if (!rangeCoversText(range, coverageText)) continue;
    const rawUrl = firstWoffUrl(rule.style.getPropertyValue('src'));
    if (!rawUrl) continue;
    let absUrl: string;
    try {
      absUrl = new URL(rawUrl, baseHref).href;
    } catch {
      continue;
    }
    const weight = rule.style.getPropertyValue('font-weight') || '400';
    const style = rule.style.getPropertyValue('font-style') || 'normal';
    const familyDecl = rule.style.getPropertyValue('font-family');
    jobs.push(
      fetchAsDataUrl(absUrl).then((dataUrl) =>
        dataUrl
          ? `@font-face { font-family: ${familyDecl}; src: url('${dataUrl}'); font-weight: ${weight}; font-style: ${style};${range ? ` unicode-range: ${range};` : ''} }`
          : null
      )
    );
  }

  for (const rule of await Promise.all(jobs)) {
    if (rule) rules.push(rule);
  }
  return rules.join('\n');
}
