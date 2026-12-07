import { CanvasTexture } from 'three';
import { DEFAULT_AVATAR, toRig } from '@/lib/avatar';
import { photoShoeGeometry } from './sneaker-geometry';
import { shoeOutline, type ShoeView } from './shoe-photo';

test('a detached mark does not change the footwear outline and white holes retain their extent', () => {
  const w = 40,
    h = 30,
    mask = new Uint8Array(w * h);
  for (let x = 3; x < 30; x++)
    for (let y = 14; y < 24; y++) {
      if (x === 3 || x === 29 || y === 14 || y === 23) mask[y * w + x] = 1;
    }
  mask[w + 37] = 1;
  const { rows } = shoeOutline(mask, w, h);
  expect(rows[1][1]).toBe(-1);
  expect(rows[18]).toEqual([3, 29]);
});

test('the toe follows the uploaded profile and the sole rests at zero', () => {
  const rig = toRig(DEFAULT_AVATAR);
  const view: ShoeView = {
    map: new CanvasTexture(),
    aspect: 2,
    rows: [
      [0, 0.4],
      [0, 0.7],
      [0, 1],
    ],
  };
  const first = photoShoeGeometry(rig, { left: view }, 26, 10);
  const second = photoShoeGeometry(
    rig,
    {
      left: {
        ...view,
        rows: [
          [0, 0.8],
          [0, 0.9],
          [0, 1],
        ],
      },
    },
    26,
    10
  );
  const a = first.getAttribute('position'),
    b = second.getAttribute('position');
  expect(a.getY(0)).toBe(0);
  const top = a.count - 1;
  expect(a.getY(top)).toBeCloseTo(0.13);
  expect(b.getZ(top) - a.getZ(top)).toBeCloseTo(0.26 * 0.4);
  first.dispose();
  second.dispose();
  view.map.dispose();
});
