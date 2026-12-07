import { useEffect, useState } from 'react';
import * as THREE from 'three';
import type { GarmentImage } from '@/lib/types';
import { mediaUrl } from '@/lib/api';

type Span = [number, number];
async function legRows(url: string) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  const h = (canvas.height = 384),
    w = (canvas.width = Math.max(2, Math.min(512, Math.round((h * image.width) / image.height))));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const rows: { y: number; legs: Span[] }[] = [];
  for (let y = 0; y < h; y++) {
    const spans: Span[] = [];
    let left = -1;
    for (let x = 0; x <= w; x++) {
      if (x < w && pixels[(y * w + x) * 4 + 3] > 160) {
        if (left < 0) left = x;
      } else if (left >= 0) {
        if (x - left > w * 0.055) spans.push([left, x - 1]);
        left = -1;
      }
    }
    if (spans.length < 2) continue;
    const legs = spans
      .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))
      .slice(0, 2)
      .sort((a, b) => a[0] - b[0]);
    if (legs[0][1] < w * 0.65 && legs[1][0] > w * 0.32) rows.push({ y, legs });
  }
  return rows.length > h * 0.23 ? { rows, pixels, w } : null;
}

// Lay each photographed leg around its own cylinder. Normalized row spans
// preserve the hem, wash and seams even when the flat-lay legs are splayed.
export function useTrouserPanels(images: GarmentImage[] | undefined, shorts: boolean) {
  const front = mediaUrl(images?.find((i) => i.angle === 'front')?.processed_url);
  const back = mediaUrl(images?.find((i) => i.angle === 'back')?.processed_url);
  const [panels, setPanels] = useState<THREE.Texture[] | null>(null);
  useEffect(() => {
    let active = true;
    const maps: THREE.Texture[] = [];
    setPanels(null);
    if (!front && !back) return;
    async function load() {
      const [f, b] = await Promise.all(
        [front, back].map((url) => (url ? legRows(url).catch(() => null) : null))
      );
      if (!active || (!f && !b)) return;
      for (let leg = 0; leg < 2; leg++) {
        const canvas = document.createElement('canvas');
        const w = (canvas.width = 256),
          h = (canvas.height = 384),
          ctx = canvas.getContext('2d')!;
        const output = ctx.createImageData(w, h);
        for (let x = 0; x < w; x++) {
          const theta = (x / w - 0.5) * Math.PI * 2;
          const facing = Math.cos(theta),
            sine = Math.sin(theta);
          const mix = THREE.MathUtils.smoothstep(facing, -0.15, 0.15);
          for (let y = 0; y < h; y++) {
            const sample = (src: NonNullable<typeof f>, isBack: boolean) => {
              const row = src.rows[Math.round((y / (h - 1)) * (src.rows.length - 1))];
              const span = row.legs[isBack ? 1 - leg : leg];
              const at = Math.round(
                THREE.MathUtils.lerp(span[0], span[1], 0.5 + 0.46 * sine * (isBack ? -1 : 1))
              );
              return (row.y * src.w + at) * 4;
            };
            const a = (f ?? b)!,
              z = (b ?? f)!;
            const ai = sample(a, !f),
              zi = sample(z, !!b),
              out = (y * w + x) * 4;
            for (let c = 0; c < 3; c++)
              output.data[out + c] = THREE.MathUtils.lerp(z.pixels[zi + c], a.pixels[ai + c], mix);
            output.data[out + 3] = 255;
          }
        }
        ctx.putImageData(output, 0, 0);
        const map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = THREE.RepeatWrapping;
        map.anisotropy = 4;
        map.offset.x = leg === 0 ? 0.05 : -0.05;
        map.repeat.y = 1 / ((shorts ? 0.5 : 0.55) - 0.05);
        map.offset.y = -0.05 * map.repeat.y;
        maps.push(map);
      }
      if (active) setPanels(maps);
    }
    void load().catch(() => {
      if (active) setPanels(null);
    });
    return () => {
      active = false;
      maps.forEach((m) => m.dispose());
    };
  }, [front, back, shorts]);
  return panels;
}
