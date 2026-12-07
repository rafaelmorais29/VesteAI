import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import type { AvatarRig } from '@/lib/avatar';
import type { Garment } from '@/lib/types';
import { capGeometry, capWidth } from './cap-geometry';
import { readPhotoRows } from './shoe-photo';

type Panel = { image: HTMLCanvasElement; data: Uint8ClampedArray; seam: number; aspect: number };
async function photographCap(garment: Garment) {
  const panels = new Map<string, Panel>();
  await Promise.all(
    ['front', 'back', 'left', 'right'].map(async (angle) => {
      const photo = garment.images.find((i) => i.angle === angle);
      if (!photo) return;
      // All panels use image-space left/right; never apply the shoe toe orientation.
      const pic = await readPhotoRows(photo, false, false, true).catch(() => null);
      if (!pic) return;
      const image = pic.map.image as HTMLCanvasElement;
      const { width: w, height: h } = image;
      const data = image.getContext('2d')!.getImageData(0, 0, w, h).data;
      let seam = 0.61;
      if (angle === 'front') {
        let best = 0;
        for (let y = Math.floor(h * 0.38); y < h * 0.79; y++) {
          let sum = 0;
          for (let x = Math.floor(w * 0.22); x < w * 0.78; x += 3) {
            const k = 4 * (y * w + x),
              delta = w * 4 * Math.max(1, Math.round(h * 0.015));
            sum += data[k - delta] + data[k + delta] - 2 * data[k];
          }
          if (sum > best) {
            best = sum;
            seam = y / h;
          }
        }
      }
      panels.set(angle, { image, data, seam, aspect: pic.aspect });
      pic.map.dispose();
    })
  );
  if (!panels.size) return null;
  const front = panels.get('front'),
    back = panels.get('back');
  const primary = front ?? back ?? panels.values().next().value!;
  function pixel(panel: Panel, u: number, v: number) {
    const { width, height } = panel.image;
    const x = Math.round(THREE.MathUtils.clamp(u, 0.018, 0.982) * (width - 1));
    const y = Math.round(THREE.MathUtils.clamp(v, 0.015, 0.985) * (height - 1));
    return (y * width + x) * 4;
  }
  function make(w: number, h: number, paint: (u: number, v: number, channel: number) => number) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!,
      out = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) out.data[k + c] = paint(x / (w - 1), y / (h - 1), c);
        out.data[k + 3] = 255;
      }
    ctx.putImageData(out, 0, 0);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  }
  const crown = make(512, 192, (u, v, c) => {
    const theta = (u - 0.5) * Math.PI * 2,
      cs = Math.cos(theta),
      sn = Math.sin(theta);
    const end = cs >= 0 ? front : back;
    const side = panels.get(sn > 0 ? 'right' : 'left');
    const panel = end ?? side ?? primary;
    const endY = panel === front ? panel.seam - 0.015 : panel === back ? 0.98 : 0.72;
    const row = 0.018 + (1 - Math.cos((v * Math.PI) / 2)) * (endY - 0.018);
    const color = panel.data[pixel(panel, 0.5 + 0.475 * sn * (cs >= 0 ? 1 : -1), row) + c];
    if (!side || side === panel) return color;
    const lateral =
      side.data[pixel(side, 0.52 + 0.23 * cs, 0.04 + 0.64 * (1 - Math.cos((v * Math.PI) / 2))) + c];
    return THREE.MathUtils.lerp(
      color,
      lateral,
      THREE.MathUtils.smoothstep(Math.abs(sn), 0.52, 0.94)
    );
  });
  crown.wrapS = THREE.RepeatWrapping;
  const bill = make(
    256,
    128,
    (u, v, c) =>
      primary.data[
        pixel(
          primary,
          0.05 + 0.9 * u,
          front ? THREE.MathUtils.lerp(0.86, primary.seam + 0.018, v) : 0.47
        ) + c
      ]
  );
  const under = new THREE.Color().setRGB(
    ...([0, 1, 2].map((c) => primary.data[pixel(primary, 0.5, 0.946) + c] / 255) as [
      number,
      number,
      number,
    ]),
    THREE.SRGBColorSpace
  );
  const depth = front
    ? THREE.MathUtils.clamp(((1 - front.seam) / front.aspect) * 1.85, 0.36, 1)
    : 0.65;
  return { crown, bill, under, depth };
}

export function BaseballCap({
  rig,
  garment,
  color,
}: {
  rig: AvatarRig;
  garment: Garment;
  color: string;
}) {
  const [photo, setPhoto] = useState<Awaited<ReturnType<typeof photographCap>>>(null);
  useEffect(() => {
    let active = true;
    let release = () => {};
    setPhoto(null);
    void photographCap(garment)
      .then((p) => {
        if (!p) return;
        release = () => {
          p.crown.dispose();
          p.bill.dispose();
        };
        if (active) setPhoto(p);
        else release();
      })
      .catch(() => {});
    return () => {
      active = false;
      release();
    };
  }, [garment]);
  const width = capWidth(rig);
  const mesh = useMemo(() => capGeometry(width, photo?.depth ?? 0.65), [width, photo?.depth]);
  useEffect(() => () => Object.values(mesh).forEach((g) => g.dispose()), [mesh]);
  return (
    <group key={photo?.crown.uuid ?? "plain"} name="baseball-cap" scale={rig.headR} position={[0, rig.headY, 0]}>
      <mesh geometry={mesh.crown} castShadow>
        <meshStandardMaterial
          side={THREE.DoubleSide}
          color={photo ? 'white' : color}
          map={photo?.crown}
          roughness={0.9}
        />
      </mesh>
      <mesh geometry={mesh.top} castShadow>
        <meshStandardMaterial
          side={THREE.DoubleSide}
          color={photo ? 'white' : color}
          map={photo?.bill}
          roughness={0.86}
        />
      </mesh>
      {[mesh.underside, mesh.edge].map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshStandardMaterial
            color={photo?.under ?? color}
            side={THREE.DoubleSide}
            roughness={0.89}
          />
        </mesh>
      ))}
    </group>
  );
}
