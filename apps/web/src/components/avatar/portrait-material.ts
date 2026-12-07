import * as THREE from 'three';

export interface PortraitPalette {
  lip: THREE.Color;
  cheeks?: [THREE.Color,THREE.Color];
  brow?: THREE.Color;
  forehead?: THREE.Color;
  mouthColor?: (x: number, fraction: number) => THREE.Color;
  facialHair: THREE.Color;
  beard: number;
  moustache: number;
}

// Sample small landmark-relative regions. Only material parameters leave this
// function; the portrait itself is never mapped onto the mesh.
export function portraitPalette(image: HTMLImageElement, points: number[]): PortraitPalette | null {
  if (points.length !== 468 * 3) return null;
  const canvas = document.createElement('canvas');
  const w = (canvas.width = image.naturalWidth),
    h = (canvas.height = image.naturalHeight);
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, w, h).data;
  function sample(a: number, b: number, mix: number) {
    const x = Math.round(
      (0.5 + THREE.MathUtils.lerp(points[a * 3], points[b * 3], mix) / 1.84) * w
    );
    const y = Math.round(THREE.MathUtils.lerp(points[a * 3 + 1], points[b * 3 + 1], mix) * h);
    const colors: THREE.Color[] = [];
    for (let j = -3; j <= 3; j++)
      for (let i = -4; i <= 4; i++) {
        const px = x + i, py = y + j;
        if (px < 0 || px >= w || py < 0 || py >= h) continue;
        const k = (py * w + px) * 4;
        if (pixels[k + 3] > 160)
          colors.push(
            new THREE.Color().setRGB(
              pixels[k] / 255,
              pixels[k + 1] / 255,
              pixels[k + 2] / 255,
              THREE.SRGBColorSpace
            )
          );
      }
    colors.sort((a, b) => light(a) - light(b));
    return colors[Math.floor(colors.length / 2)];
  }
  function light(c: THREE.Color) {
    return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  }
  const left = sample(50, 205, 0.35),
    right = sample(280, 425, 0.35);
  const lip = sample(14, 17, 0.48),
    chin = sample(17, 152, 0.58),
    philtrum = sample(2, 0, 0.65);
  if (!left || !right || !lip || !chin || !philtrum) return null;
  const base = Math.max(0.012, light(left.clone().lerp(right, 0.5)));
  const density = (c: THREE.Color) => 1 - THREE.MathUtils.smoothstep(light(c) / base, 0.2, 0.62);
  return {
    lip,
    cheeks: [left,right],
    forehead: sample(10, 9, .63),
    brow: sample(105, 52, 0.48),
    mouthColor: (x, fraction) => {
      const px = Math.max(1, Math.min(w - 2, Math.round((0.5 + x / 1.84) * w)));
      const py = Math.max(1, Math.min(h - 2, Math.round(fraction * h)));
      const rgb = [0, 0, 0];
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const k = ((py + j) * w + px + i) * 4;
          for (let c = 0; c < 3; c++) rgb[c] += pixels[k + c];
        }
      return new THREE.Color().setRGB(
        rgb[0] / 2295,
        rgb[1] / 2295,
        rgb[2] / 2295,
        THREE.SRGBColorSpace
      );
    },
    facialHair: chin.clone().lerp(philtrum, 0.4),
    beard: density(chin),
    moustache: density(philtrum),
  };
}
