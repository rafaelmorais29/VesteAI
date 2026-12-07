import * as THREE from 'three';
import { mediaUrl } from '@/lib/api';
import type { GarmentImage } from '@/lib/types';

export type Angle = 'front' | 'back' | 'left' | 'right';
export type ShoeView = { map: THREE.CanvasTexture; rows: [number, number][]; aspect: number };
export type ShoeViews = Partial<Record<Angle, ShoeView>>;

async function readImage(url: string) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

// Isolate the connected silhouette. A small dilation reconnects thin outlines
// across anti-aliased gaps (especially the white rubber in illustrations).
export function shoeOutline(mask: Uint8Array, w: number, h: number) {
  const expanded = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h)
            expanded[(y + dy) * w + x + dx] = 1;
        }
    }
  const labels = new Int32Array(mask.length),
    queue = new Int32Array(mask.length);
  let label = 0,
    best = 0,
    maxCount = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!expanded[i] || labels[i]) continue;
    label++;
    let head = 0,
      tail = 1,
      count = 0;
    queue[0] = i;
    labels[i] = label;
    while (head < tail) {
      const p = queue[head++];
      count += mask[p];
      const neighbors = [p - w, p + w];
      if (p % w) neighbors.push(p - 1);
      if (p % w < w - 1) neighbors.push(p + 1);
      for (const n of neighbors)
        if (n >= 0 && n < mask.length && expanded[n] && !labels[n]) {
          labels[n] = label;
          queue[tail++] = n;
        }
    }
    if (count > maxCount) {
      maxCount = count;
      best = label;
    }
  }
  if (maxCount < 20) throw new Error('Silhueta insuficiente');
  const rows: [number, number][] = Array.from({ length: h }, () => [w, -1]);
  const columns: [number, number][] = Array.from({ length: w }, () => [h, -1]);
  for (let i = 0; i < mask.length; i++)
    if (mask[i] && labels[i] === best) {
      const row = rows[Math.floor(i / w)],
        x = i % w;
      const y = Math.floor(i / w);
      columns[x][0] = Math.min(columns[x][0], y);
      columns[x][1] = Math.max(columns[x][1], y);
      row[0] = Math.min(row[0], x);
      row[1] = Math.max(row[1], x);
    }
  return { rows, columns };
}

export function readShoeView(photo: GarmentImage, angle: Angle) {
  return readPhotoRows(photo, angle === 'left' || angle === 'right', true);
}

export async function readPhotoRows(photo: GarmentImage, orientHeelFirst: boolean, trimInk: boolean, maskedOnly = false): Promise<ShoeView> {
  if (maskedOnly && (!photo.background_removed || !photo.processed_url)) {
    throw new Error('A imagem ainda precisa de um recorte');
  }
  const original = await readImage(mediaUrl(maskedOnly ? photo.processed_url : photo.url)!);
  const maskImage = maskedOnly ? original : photo.processed_url
    ? await readImage(mediaUrl(photo.processed_url)!).catch(() => null)
    : null;
  const scale = Math.min(1, 640 / Math.max(original.width, original.height));
  const canvas = document.createElement('canvas');
  const w = (canvas.width = Math.max(2, Math.round(original.width * scale)));
  const h = (canvas.height = Math.max(2, Math.round(original.height * scale)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(original, 0, 0, w, h);
  const rgb = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  if (maskImage) {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(maskImage, 0, 0, w, h);
    const cut = ctx.getImageData(0, 0, w, h).data;
    const threshold = maskedOnly ? 210 : 64;
    for (let i = 0; i < mask.length; i++) mask[i] = Number(cut[4 * i + 3] > threshold);
  } else {
    const corners = [0, w - 1, w * (h - 1), w * h - 1];
    const bg = [0, 1, 2].map((c) => corners.map((i) => rgb[4 * i + c]).sort((a, b) => a - b)[1]);
    for (let i = 0; i < mask.length; i++)
      mask[i] = Number(bg.some((v, c) => Math.abs(rgb[4 * i + c] - v) > 30));
  }
  // Some segmented illustrations carry a white margin. Locate the ink edge
  // on uniform white backgrounds, retaining interior white via the envelopes.
  const corners = [0, w - 1, (h - 1) * w, w * h - 1];
  if (trimInk && corners.every((i) => Math.min(rgb[i * 4], rgb[i * 4 + 1], rgb[i * 4 + 2]) > 241)) {
    const ink = mask.map((v, i) =>
      Number(v && Math.min(rgb[i * 4], rgb[i * 4 + 1], rgb[i * 4 + 2]) < 236)
    );
    if (ink.reduce((a, b) => a + b, 0) > mask.reduce((a, b) => a + b, 0) * 0.25) mask.set(ink);
  }
  if (maskedOnly && !mask.some(value => value === 0)) throw new Error('Recorte sem transparência');
  const { rows: silhouette, columns } = shoeOutline(mask, w, h);
  const top = silhouette.findIndex((r) => r[1] >= 0);
  let bottom = h - 1;
  while (bottom > top && silhouette[bottom][1] < 0) bottom--;
  const valid = silhouette.slice(top, bottom + 1);
  const min = Math.min(...valid.map((r) => r[0])),
    max = Math.max(...valid.map((r) => r[1]));
  if (valid.length < 3 || max - min < 3) throw new Error('Recorte insuficiente');
  // In profile the vamp tapers towards the toe. Normalize both sides so
  // increasing U always goes from heel to toe, independent of upload direction.
  let lean = 0;
  valid.slice(0, Math.ceil(valid.length * 0.52)).forEach(([l, r]) => {
    if (r >= l) lean += (r - l + 1) * (l + r - min - max);
  });
  const flip = orientHeelFirst && lean > 0;
  const width = max - min + 1,
    height = valid.length;
  canvas.width = width;
  canvas.height = height;
  const strip = ctx.createImageData(width, height);
  const rows: [number, number][] = [];
  for (let y = 0; y < height; y++) {
    const [l, r] = valid[y][1] >= 0 ? valid[y] : valid[Math.max(0, y - 1)];
    rows.push(
      flip ? [(max - r) / width, (max - l + 1) / width] : [(l - min) / width, (r - min + 1) / width]
    );
    const rowOffset = (top + y) * w;
    const foreground = maskedOnly ? mask.subarray(rowOffset + l, rowOffset + r + 1) : null;
    const nearest = foreground?.some(Boolean) ? nearestForeground(foreground) : null;
    if (maskedOnly && !nearest) {
      if (y > 0) strip.data.copyWithin(y * width * 4, (y - 1) * width * 4, y * width * 4);
      continue;
    }
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const source = Math.round((r - l) * (flip ? 1 - u : u));
      const sx = nearest ? nearest[source] + l : Math.max(0, Math.min(w - 1, l + source));
      const from = ((top + y) * w + sx) * 4,
        to = (y * width + x) * 4;
      strip.data.set(rgb.subarray(from, from + 3), to);
      strip.data[to + 3] = maskedOnly || top + y >= columns[sx][0] && top + y <= columns[sx][1] ? 255 : 0;
    }
  }
  ctx.putImageData(strip, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { map, rows, aspect: width / height };
}

// Extend only colors belonging to the cutout into gaps in a material row.
export function nearestForeground(row: Uint8Array) {
  const samples = new Int32Array(row.length);
  let previous = -row.length;
  for (let x = 0; x < row.length; x++) {
    if (row[x]) previous = x;
    samples[x] = previous;
  }
  let next = row.length * 2;
  for (let x = row.length - 1; x >= 0; x--) {
    if (row[x]) next = x;
    if (samples[x] < 0 || next - x < x - samples[x]) samples[x] = next;
  }
  return samples;
}
