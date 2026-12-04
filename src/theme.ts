export type BenchTheme = 'dark' | 'light';

const BENCH_THEME_KEY = 'brutalbench-theme';
const LEGACY_MIMEO_THEME_KEY = 'mimeographist-theme';

function getSavedBenchTheme(): BenchTheme | null {
  try {
    const saved =
      window.localStorage.getItem(BENCH_THEME_KEY) ??
      window.localStorage.getItem(LEGACY_MIMEO_THEME_KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    return null;
  }
}

function getSystemBenchTheme(): BenchTheme {
  try {
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/** The viewer's saved choice, or their OS light/dark setting until they pick one. */
export function getBenchTheme(): BenchTheme {
  const custom = getBenchCustomTheme();
  if (custom) return custom.base;
  return getSavedBenchTheme() ?? getSystemBenchTheme();
}

export function applyBenchThemeToDom(theme: BenchTheme): void {
  if (theme === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  const custom = getBenchCustomTheme();
  applyCustomThemeVars(custom);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', custom?.colors.background ?? (theme === 'light' ? '#d8d2c5' : '#0a0a09'));
  }
}

/** Picks plain dark or light. Drops any loaded theme file, since the viewer chose a built-in. */
export function setBenchTheme(theme: BenchTheme, persist = true): BenchTheme {
  if (persist) writeCustomTheme(null);
  applyBenchThemeToDom(theme);
  if (persist) {
    try {
      window.localStorage.setItem(BENCH_THEME_KEY, theme);
      window.localStorage.setItem(LEGACY_MIMEO_THEME_KEY, theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }
  return theme;
}

export function toggleBenchTheme(): BenchTheme {
  const next: BenchTheme = getBenchTheme() === 'light' ? 'dark' : 'light';
  return setBenchTheme(next, true);
}

/**
 * Applies the saved studio theme immediately and subscribes to cross-tab
 * storage events so toggling dark/light in one brutalbench studio updates all open siblings.
 */
export function initBenchTheme(onChange?: (theme: BenchTheme) => void): () => void {
  const initial = getBenchTheme();
  applyBenchThemeToDom(initial);
  onChange?.(initial);

  const onStorage = (e: StorageEvent) => {
    if (e.key !== BENCH_THEME_KEY && e.key !== LEGACY_MIMEO_THEME_KEY && e.key !== BENCH_CUSTOM_THEME_KEY) return;
    const next = getBenchTheme();
    applyBenchThemeToDom(next);
    onChange?.(next);
  };

  // Follow OS light/dark switches until the viewer explicitly picks a theme
  let media: MediaQueryList | null = null;
  try {
    media = window.matchMedia?.('(prefers-color-scheme: light)') ?? null;
  } catch {
    media = null;
  }
  const onSystemChange = () => {
    if (getSavedBenchTheme() || getBenchCustomTheme()) return;
    const next = getSystemBenchTheme();
    applyBenchThemeToDom(next);
    onChange?.(next);
  };
  media?.addEventListener?.('change', onSystemChange);

  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
    media?.removeEventListener?.('change', onSystemChange);
  };
}

/* ==================== HUNDRED RABBITS THEME FILES ==================== */

/**
 * The 9-color theme format shared by Hundred Rabbits tools (Dotgrid, Ronin, Orca, Left…):
 * an SVG whose elements carry these ids with a `fill`. Drop one on a studio (or use
 * LOAD THEME FILE in the command palette) and every studio picks it up.
 * Format: https://github.com/hundredrabbits/Themes
 */
export const HUNDRED_RABBITS_THEME_IDS = [
  'background',
  'f_high',
  'f_med',
  'f_low',
  'f_inv',
  'b_high',
  'b_med',
  'b_low',
  'b_inv',
] as const;

export type HundredRabbitsThemeId = (typeof HUNDRED_RABBITS_THEME_IDS)[number];
export type HundredRabbitsTheme = Record<HundredRabbitsThemeId, string>;

export interface BenchCustomTheme {
  name: string;
  base: BenchTheme;
  colors: HundredRabbitsTheme;
}

const BENCH_CUSTOM_THEME_KEY = 'brutalbench-custom-theme';
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function readAttr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[1] ?? m[2] ?? null) : null;
}

/** Parses a theme SVG. Returns null unless all 9 ids are present with hex fills. */
export function parseHundredRabbitsTheme(svg: string): HundredRabbitsTheme | null {
  if (!/<svg[\s>]/i.test(svg)) return null;
  const found: Partial<HundredRabbitsTheme> = {};
  for (const m of svg.matchAll(/<[a-z][^>]*>/gi)) {
    const tag = m[0];
    const id = readAttr(tag, 'id') as HundredRabbitsThemeId | null;
    if (!id || !(HUNDRED_RABBITS_THEME_IDS as readonly string[]).includes(id)) continue;
    let fill = readAttr(tag, 'fill');
    if (!fill) {
      const style = readAttr(tag, 'style');
      fill = style?.match(/fill\s*:\s*(#[0-9a-f]{3,6})/i)?.[1] ?? null;
    }
    if (fill && HEX.test(fill.trim())) found[id] = fill.trim().toLowerCase();
  }
  return HUNDRED_RABBITS_THEME_IDS.every((id) => found[id]) ? (found as HundredRabbitsTheme) : null;
}

export function isHundredRabbitsThemeSvg(svg: string): boolean {
  return parseHundredRabbitsTheme(svg) !== null;
}

function luminance(hex: string): number {
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * How the 9 colors land on bench tokens. Foregrounds read on every background
 * (the format's rule), so they map to ink; the `inv` pair maps to the CTA / signal.
 * `--accent-warn` keeps the built-in amber so warnings stay recognizable.
 */
export function mapHundredRabbitsThemeToTokens(t: HundredRabbitsTheme): Record<string, string> {
  return {
    '--bg-stage': t.background,
    '--stage-dot': t.b_med,
    '--bg-app': t.background,
    '--bg-panel': t.b_low,
    '--panel-glass': t.b_low,
    '--bg-elevated': t.b_med,
    '--bg-hover': t.b_med,
    '--border-hard': t.b_med,
    '--border-bright': t.b_high,
    '--ink-primary': t.f_high,
    '--ink-secondary': t.f_med,
    '--ink-muted': t.f_low,
    '--accent-paper': t.f_high,
    '--accent-paper-hover': t.f_high,
    '--accent-void': t.background,
    '--accent-signal': t.b_inv,
    '--cta-bg': t.b_inv,
    '--cta-bg-hover': t.b_inv,
    '--cta-fg': t.f_inv,
    '--drop-bg': t.background,
  };
}

let appliedVars: string[] = [];

function applyCustomThemeVars(custom: BenchCustomTheme | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const v of appliedVars) root.style.removeProperty(v);
  appliedVars = [];
  if (!custom) {
    root.removeAttribute('data-bench-custom-theme');
    return;
  }
  if (custom.base === 'light') root.setAttribute('data-theme', 'light');
  else root.removeAttribute('data-theme');
  const vars = mapHundredRabbitsThemeToTokens(custom.colors);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  appliedVars = Object.keys(vars);
  root.setAttribute('data-bench-custom-theme', custom.name);
}

export function getBenchCustomTheme(): BenchCustomTheme | null {
  try {
    const raw = window.localStorage.getItem(BENCH_CUSTOM_THEME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BenchCustomTheme;
    const ok = parsed && HUNDRED_RABBITS_THEME_IDS.every((id) => HEX.test(parsed.colors?.[id] ?? ''));
    return ok ? parsed : null;
  } catch {
    return null;
  }
}

export function hasBenchCustomTheme(): boolean {
  return getBenchCustomTheme() !== null;
}

function writeCustomTheme(custom: BenchCustomTheme | null): void {
  try {
    if (custom) window.localStorage.setItem(BENCH_CUSTOM_THEME_KEY, JSON.stringify(custom));
    else window.localStorage.removeItem(BENCH_CUSTOM_THEME_KEY);
  } catch {
    // Storage blocked: the theme still applies for this page
  }
}

/** Applies a parsed theme to this studio and saves it so sibling studios follow. */
export function setBenchCustomTheme(colors: HundredRabbitsTheme, name = 'custom'): BenchCustomTheme {
  const custom: BenchCustomTheme = {
    name,
    base: luminance(colors.background) > 0.4 ? 'light' : 'dark',
    colors,
  };
  writeCustomTheme(custom);
  applyBenchThemeToDom(custom.base);
  return custom;
}

export function clearBenchCustomTheme(): void {
  const was = getBenchCustomTheme();
  writeCustomTheme(null);
  applyCustomThemeVars(null);
  applyBenchThemeToDom(getSavedBenchTheme() ?? was?.base ?? getSystemBenchTheme());
}

/** Reads a dropped/picked file. Returns true if it was a theme and is now applied. */
export async function importBenchThemeFile(file: Blob & { name?: string }): Promise<boolean> {
  if (file.size > 256 * 1024) return false;
  const colors = parseHundredRabbitsTheme(await file.text());
  if (!colors) return false;
  setBenchCustomTheme(colors, (file.name ?? 'custom').replace(/\.svg$/i, ''));
  return true;
}
