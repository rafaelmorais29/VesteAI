import { MathUtils } from 'three';
import triangles from './face-triangles.json';

const VERTICES = 468;
const SIZE = 128;
const LAST = SIZE - 1;
const HALF_WIDTH = 1.06;
const xToGrid = (x: number) => ((x + HALF_WIDTH) / (2 * HALF_WIDTH)) * LAST;

/** Interpolate the measured surface so it can be joined to the continuous head mesh. */
export function buildFaceSurface(surface: number[] | null) {
  if (!surface || surface.length !== VERTICES * 3 || !surface.every(Number.isFinite)) return null;
  const depth = new Float32Array(SIZE * SIZE).fill(NaN);

  for (const [a, b, c] of triangles) {
    const ax = xToGrid(surface[a * 3]);
    const bx = xToGrid(surface[b * 3]);
    const cx = xToGrid(surface[c * 3]);
    const ay = surface[a * 3 + 1] * LAST;
    const by = surface[b * 3 + 1] * LAST;
    const cy = surface[c * 3 + 1] * LAST;
    const az = surface[a * 3 + 2];
    const bz = surface[b * 3 + 2];
    const cz = surface[c * 3 + 2];
    const area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(area) < 1e-6) continue;
    const minX = Math.max(0, Math.ceil(Math.min(ax, bx, cx)));
    const maxX = Math.min(LAST, Math.floor(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.ceil(Math.min(ay, by, cy)));
    const maxY = Math.min(LAST, Math.floor(Math.max(ay, by, cy)));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / area;
        const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / area;
        const w = 1 - u - v;
        if (Math.min(u, v, w) < -1e-5) continue;
        const z = u * az + v * bz + w * cz;
        const index = y * SIZE + x;
        if (!Number.isFinite(depth[index]) || z > depth[index]) depth[index] = z;
      }
    }
  }

  // Smooth the triangulated relief and fill small gaps around the eyelids and lips.
  // Normalize by valid samples so missing depth cannot create a ridge on the oval.
  const kernel = [1, 4, 6, 4, 1];
  const filtered = new Float32Array(depth.length);
  const coverage = new Float32Array(depth.length);
  for (let y = 2; y < SIZE - 2; y++) {
    for (let x = 2; x < SIZE - 2; x++) {
      let total = 0;
      let mass = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const sample = depth[(y + dy) * SIZE + x + dx];
          if (!Number.isFinite(sample)) continue;
          const weight = kernel[dy + 2] * kernel[dx + 2];
          total += sample * weight;
          mass += weight;
        }
      }
      filtered[y * SIZE + x] = mass ? total / mass : 0;
      coverage[y * SIZE + x] = mass / 256;
    }
  }

  return (x: number, y: number, fallback: number): number => {
    const gx = xToGrid(x);
    const gy = y * LAST;
    if (gx < 0 || gx >= LAST || gy < 0 || gy >= LAST) return fallback;
    const col = Math.floor(gx);
    const row = Math.floor(gy);
    const weight = (1 - MathUtils.smoothstep(Math.abs(x), 0.54, 0.90))
      * MathUtils.smoothstep(y, 0.035, 0.23) * (1 - MathUtils.smoothstep(y, 0.79, 0.99));
    if (!weight) return fallback;
    const index = row * SIZE + col;
    const read = (sample: number) => MathUtils.lerp(fallback, filtered[sample],
      MathUtils.smoothstep(coverage[sample], 0.10, 0.82));
    const top = MathUtils.lerp(read(index), read(index + 1), gx - col);
    const bottom = MathUtils.lerp(read(index + SIZE), read(index + SIZE + 1), gx - col);
    return MathUtils.lerp(fallback, MathUtils.lerp(top, bottom, gy - row), weight * 0.82);
  };
}
