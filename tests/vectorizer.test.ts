import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  extractFilledContours,
  extractIsolines,
  rdpSimplify,
  polygonSignedArea,
  pointsToPathD,
  fmt,
  type FbmNoise,
} from '../src/vectorizer';
import { Noise2D } from '../src/prng';

const golden = JSON.parse(readFileSync(new URL('./fixtures/vectorizer-golden.json', import.meta.url), 'utf8'));

/** Same inputs used to record the fixture from mimeographist's engine/vectorizer.ts (29e3c11). */
function cases() {
  const out: Record<string, unknown> = {};
  const noise = new Noise2D(7);
  const cols = 48, rows = 36, W = 480, H = 360;
  const f = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = c / (cols - 1), y = r / (rows - 1);
      const d1 = Math.hypot(x - 0.3, y - 0.5), d2 = Math.hypot(x - 0.75, y - 0.4);
      f[r * cols + c] = Math.max(1 - d1 * 4, Math.abs(d2 - 0.15) < 0.06 ? 1 : 0) + (noise.fbm(x * 6, y * 6, 3) - 0.5) * 0.3;
    }
  for (const smooth of [0, 1, 2]) {
    out[`filled-s${smooth}`] = extractFilledContours(f, cols, rows, W, H, 0.5, { simplifyTolerance: 0.8, smoothPasses: smooth, minArea: 20 });
    out[`iso-s${smooth}`] = extractIsolines(f, cols, rows, W, H, 0.5, { simplifyTolerance: 0.8, smoothPasses: smooth, minLength: 8 });
  }
  out['filled-rough'] = extractFilledContours(f, cols, rows, W, H, 0.5, {
    simplifyTolerance: 0.5, smoothPasses: 0, minArea: 10, edgeRoughness: 3, roughnessNoise: new Noise2D(42), roughnessFreq: 0.05,
    bounds: { width: W, height: H },
    transform: (p) => ({ x: p.x * 0.5 + 10, y: p.y * 0.5 + 10 }),
  });
  return out;
}

test('output is byte-identical to mimeographist\'s vectorizer', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(cases())), golden);
});

function disc(cols: number, rows: number, cx: number, cy: number, r: number, hole = 0) {
  const f = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const d = Math.hypot(x - cx, y - cy);
      f[y * cols + x] = d < r && d >= hole ? 1 : 0;
    }
  return f;
}

/** Pulls each `M ... Z` loop out of a straight-segment path as points. */
function loops(d: string) {
  return d.split('M').filter(Boolean).map((s) => {
    const n = s.replace(/[LZ]/g, ' ').trim().split(/[\s,]+/).map(Number);
    const pts = [];
    for (let i = 0; i + 1 < n.length; i += 2) pts.push({ x: n[i], y: n[i + 1] });
    return pts;
  });
}

test('a filled disc traces to one closed loop with about the right area', () => {
  // 101x101 field over a 100x100 canvas: 1 field cell = 1px
  const { paths } = extractFilledContours(disc(101, 101, 50, 50, 30), 101, 101, 100, 100, 0.5, { simplifyTolerance: 0, smoothPasses: 0, minArea: 0 });
  const ls = paths.flatMap(loops);
  assert.equal(ls.length, 1);
  const area = Math.abs(polygonSignedArea(ls[0]));
  assert.ok(Math.abs(area - Math.PI * 30 * 30) / (Math.PI * 900) < 0.05, `area ${area}`);
});

test('a ring traces outer + inner loops for evenodd', () => {
  const { paths } = extractFilledContours(disc(101, 101, 50, 50, 30, 15), 101, 101, 100, 100, 0.5, { simplifyTolerance: 0, smoothPasses: 0, minArea: 0 });
  assert.equal(paths.flatMap(loops).length, 2);
});

test('empty field and minArea drop everything', () => {
  const empty = extractFilledContours(new Float32Array(100), 10, 10, 100, 100, 0.5, { simplifyTolerance: 0, smoothPasses: 0, minArea: 0 });
  assert.deepEqual(empty, { paths: [], vertexCount: 0 });
  const tiny = extractFilledContours(disc(101, 101, 50, 50, 3), 101, 101, 100, 100, 0.5, { simplifyTolerance: 0, smoothPasses: 0, minArea: 500 });
  assert.equal(tiny.paths.length, 0);
});

test('a full field stays inside the canvas bounds', () => {
  const full = new Float32Array(100).fill(1);
  const { paths } = extractFilledContours(full, 10, 10, 200, 150, 0.5, { simplifyTolerance: 0, smoothPasses: 0, minArea: 0 });
  for (const p of paths.flatMap(loops).flat()) {
    assert.ok(p.x >= 0 && p.x <= 200 && p.y >= 0 && p.y <= 150, JSON.stringify(p));
  }
});

test('any object with fbm works as roughness noise (studios keep their own noise class)', () => {
  const flat: FbmNoise = { fbm: () => 0.5 }; // zero displacement
  const opts = { simplifyTolerance: 0, smoothPasses: 0, minArea: 0 };
  const f = disc(41, 41, 20, 20, 12);
  const plain = extractFilledContours(f, 41, 41, 40, 40, 0.5, opts);
  const rough = extractFilledContours(f, 41, 41, 40, 40, 0.5, { ...opts, edgeRoughness: 2, roughnessNoise: flat, roughnessFreq: 0.1 });
  assert.deepEqual(rough, plain);
});

test('rdp, path and fmt helpers', () => {
  const line = [{ x: 0, y: 0 }, { x: 3, y: 0.1 }, { x: 5, y: -0.1 }, { x: 7, y: 0.1 }, { x: 10, y: 0 }];
  assert.equal(rdpSimplify(line, 0.5, false).length, 2);
  assert.equal(pointsToPathD([{ x: 0, y: 0 }, { x: 1.04, y: 2 }], false), 'M0 0L1 2');
  assert.equal(fmt(-0.04), '0');
  assert.equal(fmt(12.345), '12.3');
});
