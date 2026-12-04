/**
 * Palette v2 core: a palette is a ground (paper, or null for alpha), a ramp of 2-8 color
 * stops, and 0-2 spot inks. Everything else (ink, tones, previews, gradient maps) is
 * derived here, so studios never index into the ramp themselves.
 *
 * Pure module: no DOM, no bus, safe to import from workers and node tests.
 */

import type { BenchAppId } from './apps';

export const RAMP_MIN_STOPS = 2;
export const RAMP_MAX_STOPS = 8;
export const MAX_SPOTS = 2;

export type RampInterp = 'smooth' | 'stripes';

/** Which end of the ramp is the "ink" (the end that contrasts with the ground). */
export type RampEnd = 'shadow' | 'highlight';

export interface RampStop {
  color: string;
  /** Position 0..1 along the ramp. Omitted = evenly spaced. Only used by smooth sampling. */
  at?: number;
}

export interface BenchPalette {
  id: string;
  name: string;
  /** Library grouping, e.g. 'print', 'duo', 'thermal'. */
  family?: string;
  /** Paper color, or null for a transparent ground. */
  ground: string | null;
  /**
   * Gradient-map order: index 0 is what the image's shadows become, the last stop is
   * what its highlights become. Usually dark to light, but a reversed ramp is allowed.
   */
  ramp: RampStop[];
  /** Accent inks that sit outside the ramp (max 2). */
  spots?: string[];
  /** Default interpolation when the ramp is used as a gradient map. */
  interp?: RampInterp;
  /** Override for which ramp end is the ink. Derived from the ground when omitted. */
  ink?: RampEnd;
  fromApp?: BenchAppId;
  isCustom?: boolean;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

// ---------------------------------------------------------------- color math

export function hexToRgb(hex: string): Rgb {
  const clean = String(hex).trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return { r: 16, g: 16, b: 16 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function normalizeHex(hex: string): string {
  return rgbToHex(hexToRgb(hex));
}

/** Rec.601 luma, 0..1. Same weights the suite already uses for swatch sorting. */
export function luma(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** max - min channel spread, 0..1. */
export function chroma(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

export function mixHex(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const k = Math.max(0, Math.min(1, t));
  return rgbToHex({ r: x.r + (y.r - x.r) * k, g: x.g + (y.g - x.g) * k, b: x.b + (y.b - x.b) * k });
}

// ---------------------------------------------------------------- normalizing

function evenPositions(n: number): number[] {
  return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : i / (n - 1)));
}

/** Stop positions, filled in and forced monotonic, first = 0 and last = 1. */
export function rampPositions(ramp: RampStop[]): number[] {
  const n = ramp.length;
  if (!ramp.some((s) => typeof s.at === 'number')) return evenPositions(n);
  const even = evenPositions(n);
  const out: number[] = [];
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let at = typeof ramp[i].at === 'number' && Number.isFinite(ramp[i].at) ? (ramp[i].at as number) : even[i];
    if (i === 0) at = 0;
    if (i === n - 1) at = 1;
    at = Math.max(prev, Math.min(1, at));
    out.push(at);
    prev = at;
  }
  return out;
}

/** Hex colors along the ramp at t (0..1), linear in sRGB like CSS gradients. */
export function sampleRamp(ramp: RampStop[], t: number): string {
  if (ramp.length === 0) return '#000000';
  if (ramp.length === 1) return normalizeHex(ramp[0].color);
  const pos = rampPositions(ramp);
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < ramp.length; i++) {
    if (x <= pos[i]) {
      const span = pos[i] - pos[i - 1];
      const k = span <= 0 ? 1 : (x - pos[i - 1]) / span;
      if (k <= 0) return normalizeHex(ramp[i - 1].color);
      if (k >= 1) return normalizeHex(ramp[i].color);
      return mixHex(ramp[i - 1].color, ramp[i].color, k);
    }
  }
  return normalizeHex(ramp[ramp.length - 1].color);
}

/**
 * Cleans up a palette from any source (library file, editor, import, old storage):
 * uppercases hex, pads a 1-stop ramp to 2, resamples a ramp past 8 stops down to 8,
 * caps spots at 2.
 */
export function normalizePalette(p: BenchPalette): BenchPalette {
  let ramp: RampStop[] = (p.ramp ?? []).filter((s) => s && typeof s.color === 'string');
  if (ramp.length === 0) ramp = [{ color: '#0D0D0C' }, { color: p.ground ?? '#EBE7DF' }];
  if (ramp.length === 1) ramp = [ramp[0], { color: p.ground ?? ramp[0].color }];
  if (ramp.length > RAMP_MAX_STOPS) {
    const src = ramp;
    ramp = evenPositions(RAMP_MAX_STOPS).map((t) => ({ color: sampleRamp(src, t) }));
  } else {
    const hasAt = ramp.some((s) => typeof s.at === 'number');
    const pos = hasAt ? rampPositions(ramp) : null;
    ramp = ramp.map((s, i) => (pos ? { color: normalizeHex(s.color), at: pos[i] } : { color: normalizeHex(s.color) }));
  }
  const out: BenchPalette = {
    ...p,
    ground: p.ground == null ? null : normalizeHex(p.ground),
    ramp,
  };
  if (p.spots) out.spots = p.spots.slice(0, MAX_SPOTS).map(normalizeHex);
  return out;
}

// ---------------------------------------------------------------- derived views

/** Which ramp end is the ink: the end with more contrast against the ground. */
export function inkEnd(p: BenchPalette): RampEnd {
  if (p.ink) return p.ink;
  const lo = luma(p.ramp[0].color);
  const hi = luma(p.ramp[p.ramp.length - 1].color);
  if (p.ground == null) {
    // No paper to contrast with: a mostly-light ramp is a light ink (white-on-alpha screens).
    const mean = p.ramp.reduce((s, x) => s + luma(x.color), 0) / p.ramp.length;
    const lightEnd: RampEnd = hi >= lo ? 'highlight' : 'shadow';
    const darkEnd: RampEnd = lightEnd === 'highlight' ? 'shadow' : 'highlight';
    return mean > 0.5 ? lightEnd : darkEnd;
  }
  const g = luma(p.ground);
  return Math.abs(lo - g) >= Math.abs(hi - g) ? 'shadow' : 'highlight';
}

/** The main ink: the ramp end farthest from the ground. */
export function inkOf(p: BenchPalette): string {
  return normalizeHex(inkEnd(p) === 'shadow' ? p.ramp[0].color : p.ramp[p.ramp.length - 1].color);
}

export function isLightInk(p: BenchPalette): boolean {
  return luma(inkOf(p)) > 0.5;
}

/**
 * n colors sampled evenly along the ramp, starting at the ink end. With n equal to the
 * stop count (and default spacing) this returns the stops exactly.
 */
export function tonesOf(p: BenchPalette, n: number): string[] {
  const count = Math.max(1, Math.floor(n));
  const fromShadow = inkEnd(p) === 'shadow';
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0 : i / (count - 1);
    return sampleRamp(p.ramp, fromShadow ? t : 1 - t);
  });
}

/** Spot i, else the most saturated ramp stop (ties go to the stop nearest the ink). */
export function spotOf(p: BenchPalette, i = 0): string {
  const s = p.spots?.[i];
  if (s) return normalizeHex(s);
  const order = tonesOf(p, p.ramp.length);
  let best = order[Math.min(1, order.length - 1)];
  let bestC = -1;
  for (const hex of order) {
    const c = chroma(hex);
    if (c > bestC + 1e-9) {
      bestC = c;
      best = hex;
    }
  }
  return best;
}

/** Swatch chip colors for pickers. A gray ramp with a colored spot shows the spot. */
export function previewOf(p: BenchPalette): { bg: string; fg: string } {
  const bg = p.ground ?? 'transparent';
  const rampIsGray = p.ramp.every((s) => chroma(s.color) < 0.12);
  const spot = p.spots?.[0];
  const fg = rampIsGray && spot && chroma(spot) >= 0.12 ? normalizeHex(spot) : inkOf(p);
  return { bg, fg };
}

/**
 * Swaps paper and ink. With a ground: the old ground becomes the ink end and the old ink
 * becomes the ground (this matches mimeographist's invert: tones [bg, t3, t2, t1] on t0).
 * Without a ground: the ramp flips ends.
 */
export function invertPalette(p: BenchPalette): BenchPalette {
  const n = p.ramp.length;
  const inkFirst = tonesOf(p, n);
  if (p.ground == null) {
    const ramp = [...p.ramp].reverse().map((s) => (typeof s.at === 'number' ? { color: s.color, at: 1 - s.at } : { color: s.color }));
    // Same end label on a reversed ramp = the other color becomes the ink.
    return { ...p, ramp, ink: inkEnd(p) };
  }
  const nextInkFirst = [p.ground, ...inkFirst.slice(1).reverse()];
  const nextGround = inkFirst[0];
  // Store dark-to-light so the ramp still reads as a gradient map.
  const ramp = luma(nextInkFirst[0]) <= luma(nextInkFirst[nextInkFirst.length - 1])
    ? nextInkFirst.map((color) => ({ color: normalizeHex(color) }))
    : [...nextInkFirst].reverse().map((color) => ({ color: normalizeHex(color) }));
  const { ink: _ink, ...rest } = p;
  return { ...rest, ground: normalizeHex(nextGround), ramp };
}

// ---------------------------------------------------------------- gradient maps

function stripeIndex(t: number, n: number): number {
  return Math.min(n - 1, Math.max(0, Math.floor(t * n)));
}

/**
 * 256-entry RGB lookup table (768 bytes): entry L is the color for image luma L/255.
 * 'smooth' blends between stops; 'stripes' cuts the range into equal bands, one per stop
 * (stop positions are ignored), which matches SVG `feFunc type="discrete"`.
 */
export function rampLut(p: BenchPalette, mode: RampInterp = p.interp ?? 'smooth'): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 3);
  const stops = p.ramp.map((s) => hexToRgb(s.color));
  for (let L = 0; L < 256; L++) {
    const t = L / 255;
    const c = mode === 'stripes' ? stops[stripeIndex(t, stops.length)] : hexToRgb(sampleRamp(p.ramp, t));
    lut[L * 3] = c.r;
    lut[L * 3 + 1] = c.g;
    lut[L * 3 + 2] = c.b;
  }
  return lut;
}

/** Recolors pixels in place by luma through the ramp. Alpha is kept. */
export function applyRampToPixels(
  data: Uint8ClampedArray,
  p: BenchPalette,
  mode: RampInterp = p.interp ?? 'smooth'
): Uint8ClampedArray {
  const lut = rampLut(p, mode);
  for (let i = 0; i < data.length; i += 4) {
    const L = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    const o = Math.max(0, Math.min(255, L)) * 3;
    data[i] = lut[o];
    data[i + 1] = lut[o + 1];
    data[i + 2] = lut[o + 2];
  }
  return data;
}

function fmt(n: number): string {
  const r = Math.round(n * 10000) / 10000;
  return String(r);
}

/**
 * An SVG `<filter>` that gradient-maps whatever it's applied to: luma via feColorMatrix,
 * then feComponentTransfer (table = smooth, discrete = stripes). Filtering happens in
 * sRGB so it matches `rampLut`. Note: some vector editors ignore SVG filters on import.
 */
export function rampSvgFilter(p: BenchPalette, id: string, mode: RampInterp = p.interp ?? 'smooth'): string {
  let colors: Rgb[];
  if (mode === 'stripes') {
    colors = p.ramp.map((s) => hexToRgb(s.color));
  } else if (!p.ramp.some((s) => typeof s.at === 'number')) {
    colors = p.ramp.map((s) => hexToRgb(s.color)); // even stops: exact
  } else {
    colors = evenPositions(33).map((t) => hexToRgb(sampleRamp(p.ramp, t))); // uneven: resampled
  }
  const type = mode === 'stripes' ? 'discrete' : 'table';
  const values = (ch: keyof Rgb) => colors.map((c) => fmt(c[ch] / 255)).join(' ');
  const row = '0.299 0.587 0.114 0 0';
  return (
    `<filter id="${id}" color-interpolation-filters="sRGB">` +
    `<feColorMatrix type="matrix" values="${row} ${row} ${row} 0 0 0 1 0"/>` +
    `<feComponentTransfer>` +
    `<feFuncR type="${type}" tableValues="${values('r')}"/>` +
    `<feFuncG type="${type}" tableValues="${values('g')}"/>` +
    `<feFuncB type="${type}" tableValues="${values('b')}"/>` +
    `</feComponentTransfer>` +
    `</filter>`
  );
}

/** CSS linear-gradient for swatch bars (smooth, or hard bands for stripes). */
export function rampCss(p: BenchPalette, mode: RampInterp = p.interp ?? 'smooth', direction = 'to right'): string {
  if (mode === 'stripes') {
    const n = p.ramp.length;
    const parts = p.ramp.map((s, i) => {
      const a = fmt((i / n) * 100);
      const b = fmt(((i + 1) / n) * 100);
      return `${normalizeHex(s.color)} ${a}% ${b}%`;
    });
    return `linear-gradient(${direction}, ${parts.join(', ')})`;
  }
  const pos = rampPositions(p.ramp);
  return `linear-gradient(${direction}, ${p.ramp.map((s, i) => `${normalizeHex(s.color)} ${fmt(pos[i] * 100)}%`).join(', ')})`;
}

// ---------------------------------------------------------------- legacy shape

/** The pre-v2 palette shape (bg + 4 ink-first tones + spot) that studios read today. */
export interface LegacyPaletteFields {
  bg: string | null;
  tones: [string, string, string, string];
  spotInk?: string;
  isLightInk?: boolean;
  previewBg: string;
  previewFg: string;
}

/** v2 -> legacy fields. Studios that still index `tones` keep working through this. */
export function toLegacyFields(p: BenchPalette): LegacyPaletteFields {
  const t = tonesOf(p, 4) as [string, string, string, string];
  const { bg, fg } = previewOf(p);
  const out: LegacyPaletteFields = {
    bg: p.ground,
    tones: t,
    spotInk: spotOf(p, 0),
    previewBg: bg,
    previewFg: fg,
  };
  if (isLightInk(p)) out.isLightInk = true;
  return out;
}

/**
 * legacy -> v2. Old tones are ink-first; the ramp is stored dark-to-light. Old fields
 * that can't be derived exactly are kept as overrides only where they'd otherwise change.
 */
export function fromLegacyFields(
  base: { id: string; name: string; fromApp?: BenchAppId; isCustom?: boolean },
  legacy: Pick<LegacyPaletteFields, 'bg' | 'tones' | 'spotInk' | 'isLightInk'>
): BenchPalette {
  const tones = (legacy.tones ?? []).map(normalizeHex);
  const darkFirst = tones.length > 1 && luma(tones[0]) > luma(tones[tones.length - 1]) ? [...tones].reverse() : tones;
  const p: BenchPalette = normalizePalette({
    id: base.id,
    name: base.name,
    ground: legacy.bg ?? null,
    ramp: darkFirst.map((color) => ({ color })),
    spots: legacy.spotInk ? [legacy.spotInk] : undefined,
    fromApp: base.fromApp,
    isCustom: base.isCustom,
  });
  if (!p.spots) delete p.spots;
  if (p.fromApp === undefined) delete p.fromApp;
  if (p.isCustom === undefined) delete p.isCustom;
  // Pin the ink end if derivation disagrees with what the old palette said.
  const wantLight = !!legacy.isLightInk;
  if (isLightInk(p) !== wantLight) {
    const lightEnd: RampEnd = luma(p.ramp[p.ramp.length - 1].color) >= luma(p.ramp[0].color) ? 'highlight' : 'shadow';
    p.ink = wantLight ? lightEnd : lightEnd === 'highlight' ? 'shadow' : 'highlight';
  }
  return p;
}

// ---------------------------------------------------------------- import / export

/** Every 6-digit hex code in any text (any separators, with or without #), in order. */
export function parseHexList(text: string): string[] {
  return (String(text).match(/#?\b[0-9a-f]{6}\b/gi) ?? []).map(normalizeHex);
}

/** Colors from a GIMP palette (.gpl): one `R G B [name]` line per color. */
export function parseGpl(text: string): string[] {
  const out: string[] = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.trim().match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s|$)/);
    if (m) out.push(rgbToHex({ r: +m[1], g: +m[2], b: +m[3] }));
  }
  return out;
}

/**
 * Pasted text (hex codes, or a .gpl file) to a palette: unique colors sorted dark to
 * light, evenly thinned to 8 if there are more, lightest one as paper. Null if fewer
 * than 2 colors.
 */
export function paletteFromText(text: string, name = 'IMPORTED'): Omit<BenchPalette, 'id'> | null {
  const raw = /GIMP Palette/i.test(text) ? parseGpl(text) : parseHexList(text);
  let colors = [...new Set(raw)].sort((a, b) => luma(a) - luma(b));
  if (colors.length < RAMP_MIN_STOPS) return null;
  if (colors.length > RAMP_MAX_STOPS) {
    const src = colors;
    colors = Array.from({ length: RAMP_MAX_STOPS }, (_, i) => src[Math.round((i * (src.length - 1)) / (RAMP_MAX_STOPS - 1))]);
  }
  return { name, family: 'custom', ground: colors[colors.length - 1], ramp: colors.map((color) => ({ color })) };
}

/** GIMP palette text for the ramp (then spots), readable by GIMP, Inkscape, Krita, Aseprite. */
export function paletteToGpl(p: BenchPalette): string {
  const line = (hex: string) => {
    const { r, g, b } = hexToRgb(hex);
    return `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${normalizeHex(hex)}`;
  };
  return [
    'GIMP Palette',
    `Name: ${p.name}`,
    `Columns: ${p.ramp.length}`,
    '#',
    ...p.ramp.map((s) => line(s.color)),
    ...(p.spots ?? []).map(line),
  ].join('\n') + '\n';
}

/** Portable JSON for one palette (no id, so importing it always makes a new custom). */
export function paletteToJson(p: BenchPalette): string {
  const out: Record<string, unknown> = { name: p.name, ground: p.ground, ramp: p.ramp };
  if (p.spots?.length) out.spots = p.spots;
  if (p.interp) out.interp = p.interp;
  return JSON.stringify(out, null, 2);
}

/** Reads `paletteToJson` output. Null if it isn't a palette. */
export function paletteFromJson(text: string): Omit<BenchPalette, 'id'> | null {
  try {
    const o = JSON.parse(text);
    if (!o || !Array.isArray(o.ramp)) return null;
    const ramp = o.ramp
      .map((s: unknown) => (typeof s === 'string' ? { color: s } : s))
      .filter((s: { color?: unknown }) => s && typeof s.color === 'string' && /^#?[0-9a-f]{6}$/i.test(s.color));
    if (ramp.length < RAMP_MIN_STOPS) return null;
    const p = normalizePalette({
      id: 'tmp',
      name: typeof o.name === 'string' ? o.name.slice(0, 24) : 'IMPORTED',
      family: 'custom',
      ground: typeof o.ground === 'string' && /^#?[0-9a-f]{6}$/i.test(o.ground) ? o.ground : null,
      ramp,
      spots: Array.isArray(o.spots) ? o.spots.filter((s: unknown) => typeof s === 'string' && /^#?[0-9a-f]{6}$/i.test(s)) : undefined,
      interp: o.interp === 'stripes' ? 'stripes' : o.interp === 'smooth' ? 'smooth' : undefined,
    });
    const { id: _id, ...rest } = p;
    if (!rest.spots?.length) delete rest.spots;
    if (!rest.interp) delete rest.interp;
    return rest;
  } catch {
    return null;
  }
}
