import { toRig, DEFAULT_AVATAR } from '@/lib/avatar';
import { buildNeckBinding, buildSleeveGeometry, buildTorsoGarmentGeometry, buildTrouserHipSections, upperGarmentShape } from './garment-geometry';
import { sectionAtY } from './body-profile';
import { sleeveFit } from './sleeve-fit';

test('short-sleeve shirts end on the upper arm even with stale long measurements', () => {
  const garment = { name: 'Camisa azul de manga curta', category: 'tops' as const, subcategory: null };
  const fit = sleeveFit({ ...garment, measurements: { sleeve_length_cm: 55 } });
  expect(fit.lengthCm).toBeNull();
  const { arm } = toRig(DEFAULT_AVATAR);
  const cuffY = 0.025 - (arm.upperLength + arm.lowerLength) * fit.coverage;
  const sleeve = buildSleeveGeometry(toRig(DEFAULT_AVATAR), { side: 1, cuffY, ease: 0.009 });
  sleeve.computeBoundingBox();
  expect(sleeve.boundingBox!.min.y).toBeGreaterThan(-arm.upperLength);
  sleeve.dispose();
});

test('a manual sleeve style overrides the photo, and explicit long sleeves reach the wrist', () => {
  const garment = { name: 'Camisa de botões', category: 'tops' as const, subcategory: null };
  expect(sleeveFit({ ...garment, measurements: { photo_sleeve_style: 'short' } }).coverage).toBeLessThan(0.4);
  expect(sleeveFit({ ...garment, measurements: { sleeve_style: 'long', photo_sleeve_style: 'short' } }).coverage).toBeGreaterThan(0.90);
});

test('a measured V neckline changes the mesh opening and a manual length controls the hem', () => {
  const rig = toRig(DEFAULT_AVATAR);
  const shape = upperGarmentShape(rig, {
    garment_length_cm: 39,
    photo_fit: { neckline: 'v', neck_depth: .22, length_to_width: 1.65,
      waist_to_chest: .9, hem_to_chest: 1.15, sleeve_end: .34 },
  });
  expect(shape.topY - shape.bottomY).toBeCloseTo(.39);
  const body = buildTorsoGarmentGeometry(rig, shape);
  const vertices = body.getAttribute('position');
  const front = vertices.getY(vertices.count - 49);
  const back = vertices.getY(vertices.count - 25);
  expect(back - front).toBeCloseTo(shape.neckline.depth);
  const binding = buildNeckBinding(body);
  expect(binding.getAttribute('position').count).toBeGreaterThan(500);
  body.dispose();
  binding.dispose();
});

test('a long top clears the trousers at the hem without raising the hem', () => {
  const rig = toRig(DEFAULT_AVATAR);
  const shape = upperGarmentShape(rig, { garment_length_cm: 65 });
  const underlayer = buildTrouserHipSections(rig, {
    topY: rig.pelvisY + .065, bottomY: rig.crotchY - .013, easeAt: () => .032,
  });
  const surface = buildTorsoGarmentGeometry(rig, { ...shape, underlayer });
  const hem = surface.getAttribute('position');
  const trousers = sectionAtY(underlayer, shape.bottomY);
  expect(hem.getY(0)).toBeCloseTo(shape.bottomY);
  expect(hem.getZ(0)).toBeGreaterThan(trousers.cz + trousers.rzFront);
  expect(hem.getX(12)).toBeGreaterThan(trousers.rxLeft);
  surface.dispose();
});
