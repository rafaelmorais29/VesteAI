import type { Garment, SleeveStyle } from '@/lib/types';

export const SLEEVE_OPTIONS: { value: SleeveStyle; label: string }[] = [
  { value: 'sleeveless', label: 'Sem manga' },
  { value: 'short', label: 'Curta' },
  { value: 'elbow', label: 'Até o cotovelo' },
  { value: 'long', label: 'Longa' },
];

const COVERAGE: Record<SleeveStyle, number> = { sleeveless: 0, short: 0.29, elbow: 0.56, long: 0.96 };

export function sleeveFit(garment: Pick<Garment, 'name' | 'subcategory' | 'category' | 'measurements'>) {
  const text = `${garment.subcategory ?? ''} ${garment.name}`.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const named = /sem manga|regata|sleeveless/.test(text) ? 'sleeveless'
    : /mangas? curtas?|short[- ]sleeve/.test(text) ? 'short'
    : /manga 3\/4|manga media|manga ate o cotovelo/.test(text) ? 'elbow'
    : /mangas? longas?|long[- ]sleeve/.test(text) ? 'long'
    : null;
  const measurements = garment.measurements;
  const lengthCm = measurements?.sleeve_length_cm ?? null;
  const measured = lengthCm === null ? null : lengthCm <= 26 ? 'short' : lengthCm <= 43 ? 'elbow' : 'long';
  const style = measurements?.sleeve_style ?? named ?? measured ?? measurements?.photo_sleeve_style
    ?? (garment.category === 'outerwear' || /\b(moletom|sueter|cardiga|sweatshirt)\b/.test(text) ? 'long' : 'short');
  const fromPhoto = !measurements?.sleeve_style && !named && !measured && measurements?.photo_fit;
  const detected = style === 'short' ? 0.16 + 0.38 * (fromPhoto ? fromPhoto.sleeve_end : .34)
    : style === 'elbow' ? 0.47 + 0.16 * (fromPhoto ? fromPhoto.sleeve_end : .56)
    : style === 'long' ? Math.min(.98, .82 + .19 * (fromPhoto ? fromPhoto.sleeve_end : .74)) : 0;
  return {
    coverage: fromPhoto ? detected : COVERAGE[style],
    lengthCm: style === measured ? lengthCm : null,
    leftBands: measurements?.photo_fit?.left_sleeve_bands ?? null,
    rightBands: measurements?.photo_fit?.right_sleeve_bands ?? null,
    leftColor: measurements?.photo_fit?.left_sleeve_color ?? null,
    rightColor: measurements?.photo_fit?.right_sleeve_color ?? null,
  };
}
