import { nearestForeground } from './shoe-photo';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { DEFAULT_AVATAR, toRig } from '@/lib/avatar';
import { capGeometry, capWidth, fitHairUnderCap } from './cap-geometry';

test('the curved visor projects in front of the brow and its underside has thickness', () => {
  const parts = capGeometry(0.86, 0.75);
  const top = parts.top.getAttribute('position'),
    bottom = parts.underside.getAttribute('position');
  const near = 26,
    far = top.count - 27;
  expect(top.getZ(far) - top.getZ(near)).toBeCloseTo(0.775);
  expect(top.getY(far)).toBeLessThan(top.getY(near));
  expect(top.getY(far) - bottom.getY(far)).toBeCloseTo(0.036);
  expect(top.getY(top.count - 1)).toBeLessThan(top.getY(far));
  Object.values(parts).forEach((g) => g.dispose());
});

test('a cap tucks the crown in while leaving locks below the rim in place', () => {
  const rig = toRig(DEFAULT_AVATAR),
    r = rig.headR;
  const hair = new BufferGeometry();
  hair.setAttribute(
    'position',
    new Float32BufferAttribute(
      [0, rig.headY + 2 * r, 0, r, rig.headY - 0.5 * r, 0, -r, rig.headY - 0.5 * r, 0],
      3
    )
  );
  fitHairUnderCap(hair, rig, capWidth(rig));
  const p = hair.getAttribute('position');
  expect((p.getY(0) - rig.headY) / r).toBeCloseTo(1.32);
  expect(p.getX(1)).toBeCloseTo(r);
  hair.dispose();
});

test('only opaque foreground samples fill gaps in a cap material row', () => {
  const mask = Uint8Array.from([0, 0, 1, 0, 0, 1, 0]);
  const pixels = ['pink', 'pink', 'blue', 'pink', 'pink', 'white', 'pink'];
  const colors = Array.from(nearestForeground(mask), (index) => pixels[index]);
  expect(colors).toEqual(['blue', 'blue', 'blue', 'blue', 'white', 'white', 'white']);
});
