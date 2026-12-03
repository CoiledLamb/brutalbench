export type BenchFormatId =
  | '4:5'
  | 'A4'
  | 'LETTER'
  | 'A5'
  | '5x8'
  | '6x9'
  | '11x17'
  | '1:1'
  | '16:9'
  | 'custom';

export interface BenchFormatSpec {
  id: Exclude<BenchFormatId, 'custom'>;
  label: string;
  category: 'poster' | 'book' | 'sleeve' | 'screen';
  width: number;
  height: number;
  printNote?: string;
  physicalWidth?: string;
  physicalHeight?: string;
}

export const BENCH_FORMATS: BenchFormatSpec[] = [
  { id: '4:5', label: '4:5 POSTER', category: 'poster', width: 880, height: 1100 },
  {
    id: 'A4',
    label: 'A4',
    category: 'poster',
    width: 840,
    height: 1188,
    printNote: '210×297mm',
    physicalWidth: '210mm',
    physicalHeight: '297mm',
  },
  {
    id: 'LETTER',
    label: 'US LTR',
    category: 'poster',
    width: 850,
    height: 1100,
    printNote: '8.5×11in',
    physicalWidth: '8.5in',
    physicalHeight: '11in',
  },
  {
    id: '11x17',
    label: '11×17 TABLOID',
    category: 'poster',
    width: 880,
    height: 1360,
    printNote: '11×17in',
    physicalWidth: '11in',
    physicalHeight: '17in',
  },
  {
    id: 'A5',
    label: 'A5 ZINE',
    category: 'book',
    width: 840,
    height: 1190,
    printNote: '148×210mm',
    physicalWidth: '148mm',
    physicalHeight: '210mm',
  },
  {
    id: '5x8',
    label: '5×8 BOOK',
    category: 'book',
    width: 750,
    height: 1200,
    printNote: '5×8in',
    physicalWidth: '5in',
    physicalHeight: '8in',
  },
  {
    id: '6x9',
    label: '6×9 TRADE',
    category: 'book',
    width: 800,
    height: 1200,
    printNote: '6×9in',
    physicalWidth: '6in',
    physicalHeight: '9in',
  },
  {
    id: '1:1',
    label: '1:1 SLEEVE',
    category: 'sleeve',
    width: 1000,
    height: 1000,
    printNote: '12×12in',
    physicalWidth: '12in',
    physicalHeight: '12in',
  },
  { id: '16:9', label: '16:9 WIDE', category: 'screen', width: 1280, height: 720 },
];

export function getBenchFormat(id: string): BenchFormatSpec {
  return BENCH_FORMATS.find((f) => f.id === id) ?? BENCH_FORMATS[0];
}
