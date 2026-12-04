import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clamp01, hashString, Noise2D, PRNG, randomSeedString, smoothstep } from '../src/prng';

// Recorded from mimeographist/src/engine/{prng,noise}.ts before the move (2026-12-04).
// If this fails, saved seeds across the suite would draw different art: fix the code, not the fixture.
const golden = JSON.parse(readFileSync(new URL('./fixtures/prng-golden.json', import.meta.url), 'utf8'));

function record() {
  const seeds: Array<string | number> = ['GEO-404', 'MG-1A2B3C', 'mesh:GEO-404', '', 'é ünï', 12345, 0];
  const out: { hash: Record<string, number>; prng: Record<string, unknown[]>; noise: Record<string, unknown[]>; helpers: number[] } =
    { hash: {}, prng: {}, noise: {}, helpers: [] };
  for (const s of ['GEO-404', 'MG-1A2B3C', '', 'a', 'é ünï']) out.hash[s] = hashString(s);
  for (const s of seeds) {
    const r = new PRNG(s);
    const seq: unknown[] = [];
    for (let i = 0; i < 64; i++) seq.push(r.next());
    seq.push(r.range(-3, 7), r.int(0, 9), r.pick(['a', 'b', 'c', 'd']), r.weightedIndex([1, 3, 0.5, 2]));
    const f = r.fork('salt');
    seq.push(f.next(), f.next());
    out.prng[String(s)] = seq;
    const n = new Noise2D(s);
    const vals: unknown[] = [];
    for (let i = 0; i < 24; i++) {
      const x = i * 0.37 - 3.1;
      const y = i * 0.53 + 1.7;
      vals.push([n.simplex(x, y), n.fbm(x, y), n.fbm(x, y, 3, 2.2, 0.4), n.ridged(x, y), n.worley(x, y), n.curl(x, y), n.domainWarp(x, y, 1.8)]);
    }
    out.noise[String(s)] = vals;
  }
  for (const v of [-1, 0, 0.3, 1.2]) out.helpers.push(clamp01(v), smoothstep(0.2, 0.8, v));
  // round-trip through JSON so -0 / object shapes compare like the fixture
  return JSON.parse(JSON.stringify(out));
}

test('prng + noise reproduce mimeographist outputs bit for bit', () => {
  assert.deepEqual(record(), golden);
});

test('randomSeedString takes a studio prefix', () => {
  assert.ok(/^MG-[0-9A-F]{6}$/.test(randomSeedString('MG-')));
  assert.ok(/^GEO-[0-9A-F]{4}$/.test(randomSeedString('GEO-', 4)));
});
