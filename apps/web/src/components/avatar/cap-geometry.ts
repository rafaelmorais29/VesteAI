import * as THREE from 'three';
import type { AvatarRig } from '@/lib/avatar';
import { DEFAULT_FACE_SHAPE } from '@/lib/avatar';

export function capWidth(rig: AvatarRig) {
  const face = rig.faceShape ?? DEFAULT_FACE_SHAPE;
  const chin = Math.max(
    rig.neckTop + rig.headR * 0.05,
    rig.headY - rig.headR * (0.95 + (face.faceHeight - 1.29) * 0.75)
  );
  return THREE.MathUtils.clamp(
    (rig.headY + rig.headR * 0.8 - chin) / (1.84 * rig.headR * face.faceHeight),
    0.72,
    1
  );
}
function surface(cols: number, rows: number, point: (u: number, v: number) => number[]) {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      positions.push(...point(i / cols, j / rows));
      uv.push(i / cols, j / rows);
      if (i && j) {
        const k = j * (cols + 1) + i,
          a = k - cols - 2;
        indices.push(a, a + 1, k, a, k, k - 1);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
// Keep the front band above the eyebrows and let the back sit below the crown.
function bandHeight(angle: number) {
  return .48 + .27 * Math.cos(angle);
}

export function capGeometry(width: number, depth: number) {
  const crown = surface(96, 28, (u, v) => {
    const a = (u - 0.5) * 2 * Math.PI,
      phi = (v * Math.PI) / 2;
    const radius = Math.max(0.002, Math.cos(phi) ** 0.76);
    const base = bandHeight(a);
    return [
      width * 1.045 * Math.sin(a) * radius,
      base + (1.45 - base) * Math.sin(phi),
      -0.045 + 1.12 * Math.cos(a) * radius,
    ];
  });
  function bill(u: number, v: number, under = false) {
    const a = (u - 0.5) * 2.37;
    const widthFactor = Math.cos(((a / 1.185) * Math.PI) / 2);
    const reach = 0.025 + depth * Math.pow(Math.max(0, widthFactor), 0.66);
    const x = Math.sin(a) * width * (1.045 + v * 0.115 * widthFactor);
    const z = -0.045 + Math.cos(a) * 1.12 + v * reach - 0.035;
    const y =
      bandHeight(a) - 0.045 * v * widthFactor - 0.07 * v * Math.sin(a) ** 2 - (under ? 0.036 : 0);
    return [x, y, z];
  }
  const top = surface(52, 12, (u, v) => bill(u, v));
  const underside = surface(52, 12, (u, v) => bill(1 - u, v, true));
  const edge = surface(52, 1, (u, v) => {
    const [x, y, z] = bill(u, 1);
    return [x, y - 0.036 * (1 - v), z];
  });
  return { crown, top, underside, edge };
}

// Tuck only the part of the hair enclosed by the crown under the cap.
export function fitHairUnderCap(g: THREE.BufferGeometry, rig: AvatarRig, width: number) {
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / rig.headR,
      z = pos.getZ(i) / rig.headR + 0.045,
      y = (pos.getY(i) - rig.headY) / rig.headR;
    const a = Math.atan2(x / width, z / 1.12),
      base = bandHeight(a);
    const blend = THREE.MathUtils.smoothstep(y, base - 0.14, base + 0.015);
    if (!blend) continue;
    const h = Math.min(1.32, y),
      f = THREE.MathUtils.clamp((h - base) / (1.45 - base), 0, 1);
    const maxR = 0.965 * (1 - f * f) ** 0.38;
    const scale = THREE.MathUtils.lerp(
      1,
      Math.min(1, maxR / Math.max(0.001, Math.hypot(x / (width * 1.045), z / 1.12))),
      blend
    );
    pos.setXYZ(
      i,
      x * scale * rig.headR,
      rig.headY + rig.headR * h,
      (z * scale - 0.045) * rig.headR
    );
  }
  g.computeVertexNormals();
}
