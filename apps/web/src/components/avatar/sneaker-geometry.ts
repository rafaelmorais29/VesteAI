import * as THREE from 'three';
import type { AvatarRig } from '@/lib/avatar';
import type { ShoeViews, ShoeView } from './shoe-photo';

function bounds(view: ShoeView | undefined, y: number): [number, number] {
  if (!view) return [0, 1];
  const t = (1 - y) * (view.rows.length - 1),
    i = Math.floor(t),
    f = t - i;
  const a = view.rows[i],
    b = view.rows[Math.min(i + 1, view.rows.length - 1)];
  return [THREE.MathUtils.lerp(a[0], b[0], f), THREE.MathUtils.lerp(a[1], b[1], f)];
}

// Every horizontal section is constrained by the front and side silhouettes.
// The rounded cross-section approximates the unobserved space between cameras.
export function photoShoeGeometry(
  rig: AvatarRig,
  views: ShoeViews,
  footLength?: number | null,
  footWidth?: number | null
) {
  const profile = views.left ?? views.right,
    face = views.front ?? views.back;
  const length = footLength && footLength > 0 ? footLength / 100 : rig.leg.footLength * 1.04;
  const height = profile ? length / profile.aspect : rig.leg.rAnkle * 2.55;
  const width =
    footWidth && footWidth > 0
      ? footWidth / 100
      : face
        ? height * face.aspect
        : rig.leg.rAnkle * 2.7;
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const levels = 96,
    sides = 80;
  for (let row = 0; row <= levels; row++) {
    const y = row / levels;
    const [left, right] = bounds(face, y),
      [heel, toe] = bounds(profile, y);
    for (let col = 0; col <= sides; col++) {
      const theta = (2 * Math.PI * col) / sides;
      const round = (n: number) => Math.sign(n) * Math.abs(n) ** 0.77;
      const x = (round(Math.sin(theta)) + 1) / 2,
        z = (round(Math.cos(theta)) + 1) / 2;
      pos.push(
        (THREE.MathUtils.lerp(left, right, x) - 0.5) * width,
        y * height,
        (THREE.MathUtils.lerp(heel, toe, z) - 0.24) * length
      );
      uv.push(col / sides, y);
      if (row && col) {
        const i = row * (sides + 1) + col,
          a = i - sides - 2;
        indices.push(a, a + 1, i, a, i, i - 1);
      }
    }
  }
  for (const row of [0, levels]) {
    const start = row * (sides + 1);
    for (let i = 1; i < sides - 1; i++) {
      if (row === 0) indices.push(start, start + i + 1, start + i);
      else indices.push(start, start + i, start + i + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
