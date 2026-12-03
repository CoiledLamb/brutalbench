export type BenchPaletteId =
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

export interface BenchPaletteSpec {
  id: BenchPaletteId;
  name: string;
  bg: string | null;
  tones: [string, string, string, string];
  spotInk?: string;
  isLightInk?: boolean;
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

export function getBenchPalette(id: string): BenchPaletteSpec {
  return BENCH_PALETTES.find((p) => p.id === id) ?? BENCH_PALETTES[0];
}
