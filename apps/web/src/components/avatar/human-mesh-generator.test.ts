import { buildFootGeometry } from './foot-geometry';
import { Color } from 'three';
import { poseArmPoint } from './body-profile';
import { buildSleeveGeometry } from './garment-geometry';
import { buildFaceSurface } from './face-surface';
import { DEFAULT_AVATAR, DEFAULT_FACE_SHAPE, estimateFromHeightWeight, toRig } from '@/lib/avatar';
import {
  buildAnatomicalArmGeometry,
  smoothHairCoverage,
  buildAnatomicalLegGeometry,
  buildAnatomicalTorsoHeadGeometry,
} from './human-mesh-generator';

test('keeps outward-facing normals on descending arm and leg rings', () => {
  const rig = toRig(DEFAULT_AVATAR);
  for (const [mesh, stride] of [
    [buildAnatomicalArmGeometry(rig), 33],
    [buildAnatomicalLegGeometry(rig, true), 37],
  ] as const) {
    const normal = mesh.getAttribute('normal');
    const segment = (stride - 1) / 2;
    expect(normal.getZ(4 * stride)).toBeGreaterThan(0.7);
    expect(normal.getZ(4 * stride + segment)).toBeLessThan(-0.7);
    expect(normal.getZ(4 * stride)).toBeCloseTo(normal.getZ(5 * stride - 1));
    mesh.dispose();
  }
});

test('portrait measurements change the 3D jaw and nose and color the torso', () => {
  const rig = toRig({ ...DEFAULT_AVATAR, skin_tone: '#8A583B' });
  const shape = { ...DEFAULT_FACE_SHAPE, jawWidth: 0.94, noseDepth: 0.16 };
  const adaptedRig = toRig({
    ...DEFAULT_AVATAR,
    skin_tone: rig.skinTone,
    face_metrics: { model_version: 3, shape },
  });
  const original = buildAnatomicalTorsoHeadGeometry(rig);
  const adapted = buildAnatomicalTorsoHeadGeometry(adaptedRig);
  const positions = adapted.skin.getAttribute('position');
  const originalPositions = original.skin.getAttribute('position');
  const colors = adapted.skin.getAttribute('color');
  const skin = new Color(rig.skinTone);
  // Check the duplicated UV seam through the forehead, bridge and chin.
  for(let i=0;i+168<positions.count-2;i+=169){
    expect(positions.getZ(i)).toBe(positions.getZ(i+168));
    expect(positions.getX(i)).toBe(positions.getX(i+168));
  }

  // Use corresponding surface points because the rising mandibular angle
  // puts the widest point of the two jaws at different heights.
  let jawExpansion = 0;
  for (let i = 0; i < positions.count; i++) {
    const y = (positions.getY(i) - rig.headY) / rig.headR;
    if (y > -.88 && y < -.35) jawExpansion = Math.max(jawExpansion, positions.getX(i) - originalPositions.getX(i));
  }
  expect(jawExpansion).toBeGreaterThan(adapted.widthScale * rig.headR * .07);

  const nose = Array.from({ length: positions.count }, (_, index) => index).find(
    (index) => Math.abs(positions.getX(index)) < 1e-6
      && Math.abs(positions.getY(index) - (rig.headY - rig.headR * 0.30)) < rig.headR * 0.014
      && positions.getZ(index) > rig.headR,
  )!;
  expect(positions.getZ(nose) - originalPositions.getZ(nose)).toBeGreaterThan(rig.headR * 0.07);
  expect(adapted.skin.getAttribute('faceWeight')).toBeUndefined();
  expect(colors.getX(0)).toBeCloseTo(skin.r);
  expect(colors.getY(0)).toBeCloseTo(skin.g);
  expect(colors.getZ(0)).toBeCloseTo(skin.b);
  expect(adapted.eyes.getAttribute('position').count).toBeGreaterThan(1000);
  expect(adapted.hair?.getAttribute('position').count).toBeGreaterThan(1000);
  expect(adapted.skin.getAttribute('photoWeight').count).toBe(positions.count);
  expect(adapted.skin.getAttribute('photoWeight').getX(84)).toBe(0);
  for (const part of [adapted.eyes, adapted.contours]) {
    part.computeBoundingBox();
    expect(part.boundingBox!.min.y).toBeGreaterThan(rig.neckTop);
    expect(part.boundingBox!.min.z).toBeGreaterThan(0);
    expect(part.getAttribute('color').count).toBe(part.getAttribute('position').count);
  }
  [original, adapted].forEach(({ skin, eyes, contours, hair }) => {
    contours.dispose();
    skin.dispose();
    eyes.dispose();
    hair?.dispose();
  });
});

test('shape, build and measurements produce independent changes', () => {
  const male = estimateFromHeightWeight(172, 70, 'average', 'masculine');
  const female = estimateFromHeightWeight(172, 70, 'average', 'feminine');
  const plus = estimateFromHeightWeight(172, 95, 'plus', 'feminine');
  expect(male.shoulders_cm).toBeGreaterThan(female.shoulders_cm);
  expect(female.hips_cm).toBeGreaterThan(male.hips_cm);
  expect(plus.waist_cm).toBeGreaterThan(female.waist_cm);
  expect(toRig({ ...DEFAULT_AVATAR, height_cm: 195 }).height).toBeCloseTo(1.95);
});

test('keeps conflicting stored measurements proportional to height', () => {
  const rig = toRig({
    ...DEFAULT_AVATAR,
    height_cm: 105,
    shoulders_cm: 100,
    arm_length_cm: 95,
    chest_cm: 180,
    neck_cm: 59,
  });
  expect(rig.arm.x).toBeLessThan(rig.height * 0.18);
  expect(rig.arm.upperLength + rig.arm.lowerLength).toBeCloseTo(rig.height * 0.46);
  expect(rig.chestR).toBeLessThanOrEqual(rig.height * 0.16);
  expect(rig.neckR).toBeLessThanOrEqual(rig.height * 0.057);
});

test('measured vertices interpolate relief in the face and fade into the head at the edges', () => {
  const landmarks = Array(468 * 3).fill(0);
  const a = 173 * 3;
  const b = 155 * 3;
  const c = 133 * 3;
  landmarks.splice(a, 3, -0.70, 0.14, 0.75);
  landmarks.splice(b, 3, 0.70, 0.14, 0.75);
  landmarks.splice(c, 3, 0, 0.90, 1.35);

  const depth = buildFaceSurface(landmarks)!;
  expect(depth(0, 0.53, 0.74)).toBeCloseTo(1.001, 2);
  expect(depth(0.9, 0.53, 0.74)).toBe(0.74);
  expect(depth(0, 0, 0.74)).toBe(0.74);
  expect(depth(0, 0.01, 0.74)).toBeCloseTo(0.74, 1);
});

test('a long sleeve follows the flexed forearm on both sides of the relaxed pose', () => {
  const rig = toRig(DEFAULT_AVATAR);
  expect(rig.arm.rotationZ).toBeLessThan(Math.PI / 6);
  const cuffY = -rig.arm.upperLength - rig.arm.lowerLength * .92;
  for (const side of [-1, 1] as const) {
    const sleeve = buildSleeveGeometry(rig, { side, cuffY, ease: .01 });
    const vertices = sleeve.getAttribute('position');
    const center = poseArmPoint(rig, side, 0, cuffY, 0);
    // The first sleeve ring is the cuff. Average opposite sides to remove its radius.
    const cuffDepth = (vertices.getZ(0) + vertices.getZ(18)) / 2;
    expect(center.z).toBeGreaterThan(rig.arm.rWrist);
    expect(Math.abs(cuffDepth - center.z)).toBeLessThan(rig.arm.rWrist * .18);
    sleeve.dispose();
  }
});

test('bare feet are mirrored and their soles rest on the same floor after leg rotation', () => {
  const rig = toRig(DEFAULT_AVATAR);
  const boxes = ([-1,1] as const).map(side => {
    const foot = buildFootGeometry(rig, side);
    foot.rotateZ(-side * rig.leg.rotationZ);
    foot.translate(side * rig.leg.x, rig.leg.hipY, 0);
    foot.computeBoundingBox();
    const box = foot.boundingBox!;
    expect(box.min.y).toBeCloseTo(.003, 3);
    expect(box.max.z - box.min.z).toBeGreaterThan(rig.leg.footLength * .94);
    expect(box.max.z - box.min.z).toBeLessThan(rig.leg.footLength * 1.05);
    foot.dispose();
    return box;
  });
  expect(boxes[0].min.x).toBeCloseTo(-boxes[1].max.x, 3);
});

test('closes a small crown gap and preserves the open space outside the hairline', () => {
  const width = 19;
  const rows = Array.from({length: width}, (_, y) =>
    Int32Array.from({length: width}, (_, x) =>
      y >= 3 && y <= 11 && x >= 3 && x <= 15 && !(x === 9 && y === 7) ? 0x29201c : -1));
  const coverage = smoothHairCoverage(rows, width);
  expect(coverage[7 * width + 9]).toBeGreaterThan(.9);
  expect(coverage[15 * width + 9]).toBe(0);
  expect(coverage[12 * width + 9]).toBeLessThan(.34);
});

test('closes the mesh at the crown when a frontal photo misses part of the top', () => {
  const rig = toRig(DEFAULT_AVATAR);
  rig.appearance = { ...rig.appearance, hair: 'photo' };
  rig.portraitHair = {
    kind: 'measured', color: '#29201c', width: 48, bounds: [-1.3, 1.3, -.34, .85],
    rows: Array.from({ length: 30 }, (_, row) => {
      if (row === 0) return [[27, '29201c'.repeat(8)]];
      if (row < 6) return [[12, '29201c'.repeat(9)], [27, '29201c'.repeat(9)]];
      return row < 15 ? [[10, '29201c'.repeat(28)]] : [];
    }),
  };
  const { hair, skin, eyes, contours } = buildAnatomicalTorsoHeadGeometry(rig);
  const positions = hair!.getAttribute('position');
  const colors = hair!.getAttribute('color');
  for (let start = 0; start + 168 < positions.count - 2; start += 169) {
    expect(positions.getX(start)).toBe(positions.getX(start + 168));
    expect(positions.getZ(start)).toBe(positions.getZ(start + 168));
    expect(colors.getW(start)).toBe(colors.getW(start + 168));
  }
  const top = rig.headY + rig.headR * 1.11;
  let crownVertices = 0;
  for (let index = 0; index < positions.count; index++) {
    if (positions.getY(index) >= top) {
      expect(colors.getW(index)).toBeCloseTo(1);
      crownVertices++;
    }
  }
  expect(crownVertices).toBeGreaterThan(168);
  [hair, skin, eyes, contours].forEach(geometry => geometry?.dispose());
});
