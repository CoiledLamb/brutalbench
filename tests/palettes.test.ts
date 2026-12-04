import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BENCH_PALETTES,
  BENCH_PALETTE_DEFS,
  benchPaletteToStored,
  storedToBenchPaletteSpec,
  swatchesToBenchPalette,
  toBenchPaletteSpec,
} from '../src/palettes';
import {
  type BenchPalette,
  RAMP_MAX_STOPS,
  applyRampToPixels,
  inkOf,
  invertPalette,
  normalizePalette,
  rampCss,
  rampLut,
  rampSvgFilter,
  sampleRamp,
  spotOf,
  tonesOf,
} from '../src/ramp';

// Recorded from bench main before palette v2 (2026-12-04). Studios still read these
// legacy fields, so if this fails every saved recipe across the suite changes color.
const legacy = JSON.parse(readFileSync(new URL('./fixtures/palettes-legacy.json', import.meta.url), 'utf8'));

test('built-ins: legacy view is byte-identical to pre-v2 bench', () => {
  assert.equal(BENCH_PALETTES.length, legacy.length);
  for (let i = 0; i < legacy.length; i++) {
    const want = legacy[i];
    const got = BENCH_PALETTES[i];
    assert.equal(got.id, want.id);
    assert.equal(got.name, want.name);
    assert.equal(got.bg, want.bg, `${want.id} bg`);
    assert.deepEqual(got.tones, want.tones, `${want.id} tones`);
    assert.equal(got.spotInk, want.spotInk, `${want.id} spotInk`);
    assert.equal(!!got.isLightInk, !!want.isLightInk, `${want.id} isLightInk`);
    assert.equal(got.previewBg, want.previewBg, `${want.id} previewBg`);
    assert.equal(got.previewFg, want.previewFg, `${want.id} previewFg`);
  }
});

test('built-ins: ramps are dark to light and within the stop cap', () => {
  for (const p of BENCH_PALETTE_DEFS) {
    assert.ok(p.ramp.length >= 2 && p.ramp.length <= RAMP_MAX_STOPS, p.id);
    assert.equal(p.ink, undefined, `${p.id} should not need an ink override`);
  }
});

test('tonesOf: n = stop count returns the stops, ink end first', () => {
  const noir = BENCH_PALETTE_DEFS.find((p) => p.id === 'noir-chalk')!;
  assert.deepEqual(tonesOf(noir, 4), ['#ECEAE4', '#B2AFA8', '#6B6964', '#33322F']);
  assert.equal(inkOf(noir), '#ECEAE4');
  const two = tonesOf(noir, 2);
  assert.deepEqual(two, ['#ECEAE4', '#33322F']);
});

test('tonesOf: samples between stops for more plates than stops', () => {
  const duo: BenchPalette = { id: 'x', name: 'x', ground: '#FFFFFF', ramp: [{ color: '#000000' }, { color: '#FFFFFF' }] };
  assert.deepEqual(tonesOf(duo, 3), ['#000000', '#808080', '#FFFFFF']);
});

test('sampleRamp honours stop positions', () => {
  const ramp = [{ color: '#000000', at: 0 }, { color: '#FF0000', at: 0.25 }, { color: '#FFFFFF', at: 1 }];
  assert.equal(sampleRamp(ramp, 0.25), '#FF0000');
  assert.equal(sampleRamp(ramp, 0.125), '#800000');
});

test('normalizePalette: pads 1 stop, resamples past 8, caps spots at 2', () => {
  const one = normalizePalette({ id: 'a', name: 'a', ground: '#fff', ramp: [{ color: '#000' }] });
  assert.deepEqual(one.ramp.map((s) => s.color), ['#000000', '#FFFFFF']);
  const many = normalizePalette({
    id: 'b',
    name: 'b',
    ground: null,
    ramp: Array.from({ length: 12 }, (_, i) => ({ color: i % 2 ? '#FFFFFF' : '#000000' })),
    spots: ['#f00', '#0f0', '#00f'],
  });
  assert.equal(many.ramp.length, RAMP_MAX_STOPS);
  assert.equal(many.ramp[0].color, '#000000');
  assert.equal(many.ramp[7].color, '#FFFFFF');
  assert.deepEqual(many.spots, ['#FF0000', '#00FF00']);
});

test('spotOf falls back to the most saturated stop', () => {
  const p: BenchPalette = {
    id: 'acid',
    name: 'acid',
    ground: '#F2F0EA',
    ramp: ['#120E14', '#E8337A', '#F08A2A', '#D9C36A', '#3FC7C1', '#F2F0EA'].map((color) => ({ color })),
  };
  assert.equal(spotOf(p), '#F08A2A'); // highest max-min channel spread
  assert.equal(spotOf({ ...p, spots: ['#00ff00'] }), '#00FF00');
});

test('invertPalette matches mimeographist invert on paper-ink', () => {
  const paper = BENCH_PALETTE_DEFS.find((p) => p.id === 'paper-ink')!;
  const inv = toBenchPaletteSpec(invertPalette(paper));
  const old = legacy.find((p: { id: string }) => p.id === 'paper-ink');
  // mimeographist exporter.ts: bg = tones[0], tones = [bg, t3, t2, t1]
  assert.equal(inv.bg, old.tones[0]);
  assert.deepEqual(inv.tones, [old.bg, old.tones[3], old.tones[2], old.tones[1]]);
  assert.equal(inv.isLightInk, true);
});

test('invertPalette on an alpha palette flips the ink end', () => {
  const alpha = BENCH_PALETTE_DEFS.find((p) => p.id === 'transparent')!;
  const inv = invertPalette(alpha);
  assert.equal(inv.ground, null);
  assert.equal(inkOf(inv), '#B4B4B4');
});

test('rampLut: stripes are equal bands, smooth hits the stops', () => {
  const p: BenchPalette = {
    id: 'q',
    name: 'q',
    ground: null,
    ramp: ['#000000', '#FF0000', '#00FF00', '#0000FF'].map((color) => ({ color })),
  };
  const stripes = rampLut(p, 'stripes');
  const at = (lut: Uint8ClampedArray, L: number) => [lut[L * 3], lut[L * 3 + 1], lut[L * 3 + 2]];
  assert.deepEqual(at(stripes, 0), [0, 0, 0]);
  assert.deepEqual(at(stripes, 63), [0, 0, 0]);
  assert.deepEqual(at(stripes, 64), [255, 0, 0]);
  assert.deepEqual(at(stripes, 128), [0, 255, 0]);
  assert.deepEqual(at(stripes, 255), [0, 0, 255]);
  const smooth = rampLut(p, 'smooth');
  assert.deepEqual(at(smooth, 0), [0, 0, 0]);
  assert.deepEqual(at(smooth, 85), [255, 0, 0]);
  assert.deepEqual(at(smooth, 255), [0, 0, 255]);
});

test('applyRampToPixels maps by luma and keeps alpha', () => {
  const p: BenchPalette = { id: 'd', name: 'd', ground: null, ramp: [{ color: '#112233' }, { color: '#FFEEDD' }] };
  const px = new Uint8ClampedArray([0, 0, 0, 10, 255, 255, 255, 200]);
  applyRampToPixels(px, p, 'smooth');
  assert.deepEqual([...px], [0x11, 0x22, 0x33, 10, 0xff, 0xee, 0xdd, 200]);
});

test('rampSvgFilter: discrete for stripes, table for smooth, sRGB space', () => {
  const p: BenchPalette = { id: 'd', name: 'd', ground: null, ramp: [{ color: '#000000' }, { color: '#FF8000' }] };
  const s = rampSvgFilter(p, 'map', 'stripes');
  assert.ok(/^<filter id="map" color-interpolation-filters="sRGB">/.test(s));
  assert.ok(/<feFuncR type="discrete" tableValues="0 1"\/>/.test(s));
  assert.ok(/<feFuncG type="discrete" tableValues="0 0.502"\/>/.test(s));
  assert.ok(/<feFuncB type="table" tableValues="0 0"\/>/.test(rampSvgFilter(p, 'map', 'smooth')));
});

test('rampCss draws hard bands for stripes', () => {
  const p: BenchPalette = { id: 'd', name: 'd', ground: null, ramp: [{ color: '#000' }, { color: '#fff' }] };
  assert.equal(rampCss(p, 'stripes'), 'linear-gradient(to right, #000000 0% 50%, #FFFFFF 50% 100%)');
  assert.equal(rampCss(p, 'smooth'), 'linear-gradient(to right, #000000 0%, #FFFFFF 100%)');
});

test('stored records: pre-v2 custom palettes migrate to a ramp', () => {
  const old = {
    id: 'pal-old',
    name: 'DUSTY ★',
    bg: '#E9E1D0',
    tones: ['#1B1A17', '#5A4E3F', '#8C7B62', '#B9A88A'] as [string, string, string, string],
    spotInk: '#8C3B2A',
    isLightInk: false,
    previewBg: '#E9E1D0',
    previewFg: '#1B1A17',
    fromApp: 'bricoleur' as const,
    addedAt: 1,
  };
  const spec = storedToBenchPaletteSpec(old);
  assert.equal(spec.isCustom, true);
  assert.equal(spec.ground, '#E9E1D0');
  assert.deepEqual(spec.ramp.map((s) => s.color), old.tones);
  assert.deepEqual(spec.tones, old.tones);
  assert.equal(spec.spotInk, '#8C3B2A');
});

test('stored records: v2 writes keep legacy fields for older studio builds', () => {
  const p = swatchesToBenchPalette('palette // dusk', ['#2B2233', '#E04E39', '#F6EFE2', '#6B5B7A', '#C9A66B'], 'bricoleur');
  const stored = benchPaletteToStored({ ...p, id: 'pal-x' }, 5);
  assert.equal(stored.bg, '#F6EFE2');
  assert.equal(stored.tones.length, 4);
  assert.ok(stored.spotInk);
  assert.equal(stored.ramp!.length, 5, 'no swatch dropped');
  const back = storedToBenchPaletteSpec(stored);
  assert.deepEqual(back.ramp, stored.ramp);
  assert.equal(back.name, 'DUSK ★');
  assert.equal(back.spotInk, '#E04E39');
});

test('library: unique ids, valid ramps, resolvable by id', async () => {
  const { BENCH_PALETTE_LIBRARY, BENCH_PALETTE_FAMILIES, getBenchPalette, getBenchPaletteLibrary } = await import('../src/palettes');
  const ids = new Set(BENCH_PALETTE_DEFS.map((p) => p.id));
  for (const p of BENCH_PALETTE_LIBRARY) {
    assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
    ids.add(p.id);
    assert.ok(p.ramp.length >= 2 && p.ramp.length <= RAMP_MAX_STOPS, p.id);
    assert.ok((p.spots ?? []).length <= 2, p.id);
    assert.ok((BENCH_PALETTE_FAMILIES as readonly string[]).includes(p.family!), `${p.id} family`);
    for (const s of p.ramp) assert.ok(/^#[0-9A-F]{6}$/.test(s.color), `${p.id} ${s.color}`);
    assert.equal(getBenchPalette(p.id).id, p.id);
    assert.equal(getBenchPalette(p.id).tones.length, 4);
  }
  assert.equal(getBenchPaletteLibrary().length, BENCH_PALETTE_DEFS.length + BENCH_PALETTE_LIBRARY.length);
});

test('import: hex lists in any format, sorted dark to light, thinned to 8', async () => {
  const { paletteFromText, parseHexList } = await import('../src/ramp');
  assert.deepEqual(parseHexList('#ff3e9a, 1a1a1a\n2e9bef;F2EA3C foo #12345'), ['#FF3E9A', '#1A1A1A', '#2E9BEF', '#F2EA3C']);
  const p = paletteFromText('#ff3e9a, 1a1a1a 2e9bef f2ea3c #1A1A1A')!;
  assert.deepEqual(p.ramp.map((s) => s.color), ['#1A1A1A', '#FF3E9A', '#2E9BEF', '#F2EA3C']);
  assert.equal(p.ground, '#F2EA3C');
  assert.equal(paletteFromText('#123456'), null);
  const many = paletteFromText(Array.from({ length: 20 }, (_, i) => (i * 12).toString(16).padStart(2, '0').repeat(3)).join(' '))!;
  assert.equal(many.ramp.length, 8);
  assert.equal(many.ramp[0].color, '#000000');
  assert.equal(many.ramp[7].color, '#E4E4E4');
});

test('gpl round trip', async () => {
  const { paletteToGpl, paletteFromText, parseGpl } = await import('../src/ramp');
  const p: BenchPalette = { id: 'g', name: 'G', ground: '#F2F0EA', ramp: ['#120E14', '#E8337A', '#F2F0EA'].map((color) => ({ color })), spots: ['#00FF00'] };
  const gpl = paletteToGpl(p);
  assert.ok(gpl.startsWith('GIMP Palette\nName: G\nColumns: 3\n#\n 18  14  20\t#120E14\n'));
  assert.deepEqual(parseGpl(gpl), ['#120E14', '#E8337A', '#F2F0EA', '#00FF00']);
  assert.equal(paletteFromText(gpl)!.ramp.length, 4);
});

test('json round trip, junk rejected', async () => {
  const { paletteToJson, paletteFromJson } = await import('../src/ramp');
  const p: BenchPalette = { id: 'j', name: 'J', ground: null, ramp: [{ color: '#000000' }, { color: '#FF0000', at: 0.3 }, { color: '#FFFFFF' }], spots: ['#00FF00'], interp: 'stripes' };
  const back = paletteFromJson(paletteToJson(p))!;
  assert.equal(back.ground, null);
  assert.deepEqual(back.ramp, [{ color: '#000000', at: 0 }, { color: '#FF0000', at: 0.3 }, { color: '#FFFFFF', at: 1 }]);
  assert.deepEqual(back.spots, ['#00FF00']);
  assert.equal(back.interp, 'stripes');
  assert.equal(paletteFromJson('{"ramp":["#000000"]}'), null);
  assert.equal(paletteFromJson('nope'), null);
  assert.deepEqual(paletteFromJson('{"name":"S","ground":"#ffffff","ramp":["#000000","#ffffff"]}')!.ramp.map((s) => s.color), ['#000000', '#FFFFFF']);
});
