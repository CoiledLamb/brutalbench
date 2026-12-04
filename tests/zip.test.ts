import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipBytes, crc32 } from '../src/zip';

const enc = new TextEncoder();

test('crc32 matches the IEEE reference values', () => {
  assert.equal(crc32(enc.encode('')), 0);
  assert.equal(crc32(enc.encode('hello')), 0x3610a686);
  assert.equal(crc32(enc.encode('The quick brown fox jumps over the lazy dog')), 0x414fa339);
});

/** Minimal reader: walks the central directory and slices each stored entry back out. */
function readZip(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  assert.equal(v.getUint32(eocd, true), 0x06054b50, 'end of central directory signature');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: Array<{ name: string; data: Uint8Array; crc: number; time: number; date: number }> = [];
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50, 'central header signature');
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    assert.equal(v.getUint32(local, true), 0x04034b50, 'local header signature');
    const dataStart = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    out.push({
      name,
      data: bytes.subarray(dataStart, dataStart + size),
      crc,
      time: v.getUint16(p + 12, true),
      date: v.getUint16(p + 14, true),
    });
    p += 46 + nameLen;
  }
  return out;
}

test('round-trips text and binary entries, including UTF-8 names and folders', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255, 1, 2]);
  const entries = [
    { name: 'README.txt', data: 'CC0 pack ✦' },
    { name: 'svg/GEO-404.svg', data: '<svg/>' },
    { name: 'png/ünï.png', data: png },
  ];
  const files = readZip(buildZipBytes(entries));
  assert.deepEqual(files.map((f) => f.name), entries.map((e) => e.name));
  assert.equal(new TextDecoder().decode(files[0].data), 'CC0 pack ✦');
  assert.deepEqual(Array.from(files[2].data), Array.from(png));
  for (const f of files) assert.equal(f.crc, crc32(f.data));
});

test('a fixed date gives byte-identical archives and a correct DOS timestamp', () => {
  const date = new Date(2026, 11, 4, 13, 8, 30);
  const a = buildZipBytes([{ name: 'a.txt', data: 'x' }], { date });
  const b = buildZipBytes([{ name: 'a.txt', data: 'x' }], { date });
  assert.deepEqual(Array.from(a), Array.from(b));
  const [f] = readZip(a);
  assert.equal(f.date, ((2026 - 1980) << 9) | (12 << 5) | 4);
  assert.equal(f.time, (13 << 11) | (8 << 5) | 15);
});

test('an empty archive is just the end record', () => {
  const z = buildZipBytes([]);
  assert.equal(z.length, 22);
  assert.equal(readZip(z).length, 0);
});
