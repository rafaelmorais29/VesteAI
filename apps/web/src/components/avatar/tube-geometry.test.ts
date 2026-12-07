import { buildTubeGeometry, centeredCylindricalUv } from './tube-geometry';

describe('garment texture projection', () => {
  it('interpolates across the back of the garment without sampling the front logo', () => {
    const tube = buildTubeGeometry([{ y: 0, rx: 1, rz: 1 }, { y: 1, rx: 1, rz: 1 }], 16, {
      uv: centeredCylindricalUv(0.5),
    });
    const uv = tube.getAttribute('uv');
    expect(uv.getX(0)).toBeCloseTo(0.5);
    expect(uv.getX(8)).toBeCloseTo(1);
    expect(uv.getX(16)).toBeCloseTo(1.5);
    for (let column = 1; column <= 16; column += 1) {
      expect(uv.getX(column) - uv.getX(column - 1)).toBeCloseTo(1 / 16);
    }
    tube.dispose();
  });
});
