/**
 * Palette library (palette v2). Draft 2026-12-04, tuned with Cleo: the mono, signal and pop
 * families come from her references. Proof sheet: mimeographist's cover plate run through
 * each ramp. Kept separate from the 12 built-ins so studio pickers don't change until the
 * shared palette editor/browser lands; `getBenchPalette(id)` already resolves these ids.
 */
import type { BenchPalette } from './ramp';

function r(...colors: string[]) {
  return colors.map((color) => ({ color }));
}

export const BENCH_PALETTE_LIBRARY: BenchPalette[] = [
  { id: 'concrete-teal', name: 'CONCRETE TEAL', family: 'mono', ground: '#010403', ramp: r('#010403', '#052C2A', '#0B7870', '#17D9CB') },
  { id: 'concrete-orange', name: 'CONCRETE ORANGE', family: 'mono', ground: '#050302', ramp: r('#050302', '#3A1404', '#A8400E', '#FF6A1F') },
  { id: 'concrete-ultramarine', name: 'CONCRETE ULTRAMARINE', family: 'mono', ground: '#020309', ramp: r('#020309', '#0B1A4A', '#2340C8', '#6F8CFF') },
  { id: 'concrete-red', name: 'CONCRETE RED', family: 'mono', ground: '#060202', ramp: r('#060202', '#3A0708', '#B01A1C', '#FF3B30') },
  { id: 'concrete-lime', name: 'CONCRETE LIME', family: 'mono', ground: '#030401', ramp: r('#030401', '#26330A', '#6E9A0F', '#C6F31A') },
  { id: 'signal-orange', name: 'SIGNAL ORANGE', family: 'signal', ground: '#F36015', ramp: r('#0A0A0A', '#F36015', '#F7F2EF'), interp: 'stripes' },
  { id: 'signal-red', name: 'SIGNAL RED', family: 'signal', ground: '#F12D2B', ramp: r('#0A0A0A', '#F12D2B', '#F7F2EF'), interp: 'stripes' },
  { id: 'signal-lime', name: 'SIGNAL LIME', family: 'signal', ground: '#0A0A0A', ramp: r('#0A0A0A', '#A6F01C'), spots: ['#F12D2B'], interp: 'stripes' },
  { id: 'signal-cobalt', name: 'SIGNAL COBALT', family: 'signal', ground: '#F7F2EF', ramp: r('#0A0A0A', '#1F3FE0', '#F7F2EF'), spots: ['#F12D2B', '#2FBF4A'], interp: 'stripes' },
  { id: 'signal-colony', name: 'SIGNAL COLONY', family: 'signal', ground: '#E9E6E1', ramp: r('#0A0A0A', '#2E9A62', '#E9E6E1'), interp: 'stripes' },
  { id: 'pop-six', name: 'POP SIX', family: 'pop', ground: '#C8CAC5', ramp: r('#1E2257', '#3D1A9E', '#2FAA4A', '#2E9BEF', '#F07AA0', '#F2EA3C'), interp: 'stripes' },
  { id: 'pop-trio', name: 'POP TRIO', family: 'pop', ground: '#C8CAC5', ramp: r('#1E2257', '#F07AA0', '#F2EA3C'), spots: ['#2E9BEF'], interp: 'stripes' },
  { id: 'pop-mint-violet', name: 'POP MINT / VIOLET', family: 'pop', ground: '#CACBC4', ramp: r('#24166C', '#25A098', '#F2EA3C'), interp: 'stripes' },
  { id: 'kraft', name: 'KRAFT / INK', family: 'print', ground: '#C9A77A', ramp: r('#1C150E', '#4A3826', '#7D6446', '#A88A62'), spots: ['#F3EDE1'] },
  { id: 'carbon-copy', name: 'CARBON COPY', family: 'print', ground: '#ECEBE6', ramp: r('#1E2A52', '#4A557A', '#8990A8', '#C4C7D2') },
  { id: 'photostat', name: 'PHOTOSTAT', family: 'print', ground: '#1A1A1A', ramp: r('#1A1A1A', '#555451', '#A8A69F', '#F0EEE6') },
  { id: 'gocco-red', name: 'GOCCO RED / INK', family: 'print', ground: '#F4F0E6', ramp: r('#121212', '#3F3D3A', '#7E7A72', '#BDB8AE'), spots: ['#E0301E', '#1F4FB5'] },
  { id: 'riso-teal-brick', name: 'TEAL / BRICK', family: 'duo', ground: '#F0ECE2', ramp: r('#0F4E52', '#2F7B7C', '#86B3AE', '#D6E3DC'), spots: ['#C2502F'] },
  { id: 'fluoro-pink', name: 'FLUORO PINK / DUO', family: 'duo', ground: '#F2EFE8', ramp: r('#1A1A1A', '#4A4848', '#8A8784', '#C4C0BA'), spots: ['#FF3E9A'] },
  { id: 'sunflower-navy', name: 'SUNFLOWER / NAVY', family: 'duo', ground: '#F6D24A', ramp: r('#14213D', '#2E3D63', '#6B7392', '#B7B293'), spots: ['#E4572E'] },
  { id: 'moss-cream', name: 'MOSS / CREAM', family: 'duo', ground: '#EFEADA', ramp: r('#2B3A1E', '#55693A', '#93A36E', '#C9CFA9'), spots: ['#B5651D'] },
  { id: 'plum-mint', name: 'PLUM / MINT', family: 'duo', ground: '#DDF2E6', ramp: r('#3A1840', '#6C3A6E', '#A983A6', '#D3C3D1'), spots: ['#18A77A'] },
  { id: 'cyanotype', name: 'CYANOTYPE', family: 'blueprint', ground: '#F1EEE4', ramp: r('#0B2A4A', '#1B4F7A', '#4C7FA6', '#A9C3D6', '#F1EEE4') },
  { id: 'blueprint', name: 'BLUEPRINT', family: 'blueprint', ground: '#1C4E8C', ramp: r('#123A6B', '#3B6FAE', '#9FBDE0', '#F2F5F8') },
  { id: 'whiteprint', name: 'WHITEPRINT / DIAZO', family: 'blueprint', ground: '#F3EFE2', ramp: r('#2E2A6E', '#5B57A0', '#A8A6CF', '#F3EFE2'), spots: ['#B23A48'] },
  { id: 'van-dyke', name: 'VAN DYKE', family: 'blueprint', ground: '#EFE6D2', ramp: r('#2A1A10', '#5C3A22', '#9A6E4A', '#D4B993', '#EFE6D2') },
  { id: 'sepia-plate', name: 'SEPIA PLATE', family: 'blueprint', ground: '#EADFC8', ramp: r('#231A12', '#5A4632', '#937A5C', '#C7B08E') },
  { id: 'ironheat', name: 'IRONHEAT', family: 'thermal', ground: '#000000', ramp: r('#000000', '#2A0B5E', '#8E1A8A', '#E2412C', '#F7A21B', '#FFF3B0'), interp: 'smooth' },
  { id: 'spectral-heat', name: 'SPECTRAL HEAT', family: 'thermal', ground: '#000000', ramp: r('#000000', '#1D2BB8', '#14B5D6', '#38C24A', '#F2E21B', '#E8321E', '#FFFFFF') },
  { id: 'cold-front', name: 'COLD FRONT', family: 'thermal', ground: '#F4F4F2', ramp: r('#0A1F44', '#1F5FA8', '#7FC1E6', '#F4F4F2', '#F2A36B', '#B8321E') },
  { id: 'clinic', name: 'CLINIC', family: 'thermal', ground: '#0B0B10', ramp: r('#0B0B10', '#253A8C', '#2BB3B1', '#B7E04A', '#F9F871'), interp: 'stripes' },
  { id: 'night-scope', name: 'NIGHT SCOPE', family: 'thermal', ground: '#020A04', ramp: r('#020A04', '#0B3B16', '#2E8C3A', '#9BEA8C', '#E9FFE4') },
  { id: 'acid-dusk', name: 'ACID DUSK', family: 'acid', ground: '#F2F0EA', ramp: r('#120E14', '#E8337A', '#F08A2A', '#D9C36A', '#3FC7C1', '#F2F0EA'), interp: 'stripes' },
  { id: 'rave-flyer', name: 'RAVE FLYER', family: 'acid', ground: '#0A0A0A', ramp: r('#0A0A0A', '#3A1AE0', '#FF2BD6', '#FFE600', '#C8FF00'), interp: 'stripes' },
  { id: 'chrome-y2k', name: 'CHROME Y2K', family: 'acid', ground: '#E9EEF2', ramp: r('#12161C', '#5B6B7E', '#B7C6D6', '#7BE3FF', '#F5F9FC') },
  { id: 'bubblegum-tox', name: 'BUBBLEGUM TOX', family: 'acid', ground: '#FFE3F1', ramp: r('#2A0E3A', '#7A1FA8', '#FF5FB0', '#9BFF4A', '#FFF6FA'), interp: 'stripes' },
  { id: 'sour-candy', name: 'SOUR CANDY', family: 'acid', ground: '#111111', ramp: r('#111111', '#0A7B5E', '#29E3A8', '#FFB000', '#FF4F2E', '#FFF1D6'), interp: 'stripes' },
  { id: 'solar-flare', name: 'SOLAR FLARE', family: 'acid', ground: '#1A0710', ramp: r('#1A0710', '#7A0C3B', '#E8203F', '#FF8A00', '#FFE27A') },
  { id: 'p1-green', name: 'P1 GREEN', family: 'phosphor', ground: '#040A05', ramp: r('#040A05', '#0E3A12', '#1F8A2A', '#4CF25C', '#C8FFC8') },
  { id: 'p3-amber', name: 'P3 AMBER', family: 'phosphor', ground: '#0C0702', ramp: r('#0C0702', '#3E2006', '#A15A0B', '#FFB000', '#FFE7A8') },
  { id: 'p4-white', name: 'P4 WHITE', family: 'phosphor', ground: '#08090B', ramp: r('#08090B', '#2A2E36', '#7D8594', '#DDE4EE', '#FFFFFF') },
  { id: 'terminal-violet', name: 'TERMINAL VIOLET', family: 'phosphor', ground: '#07040F', ramp: r('#07040F', '#2A1259', '#6E3BD9', '#B79BFF', '#F1EAFF') },
];

export const BENCH_PALETTE_FAMILIES = ['mono', 'signal', 'pop', 'print', 'duo', 'blueprint', 'thermal', 'acid', 'phosphor'] as const;
