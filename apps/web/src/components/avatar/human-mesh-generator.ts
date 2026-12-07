import { fitHairUnderCap } from './cap-geometry';
import type { PortraitPalette } from './portrait-material';
/**
 * Gerador de Malha Humana Anatômica 3D de Alta Qualidade para VesteAI.
 *
 * Constrói uma representação tridimensional de um corpo humano adulto
 * realista, contínuo e proporcional, abandonando completamente a estrutura de
 * manequim rígido articulado.
 *
 * As seções do tronco, braços, pernas e pés vêm de `body-profile.ts` — a
 * MESMA fonte usada pelas roupas (`garment-geometry.ts`). Assim, uma peça
 * inflada a partir da seção do corpo o envolve por construção, em vez de
 * disputar com ele (peitoral, glúteos e panturrilha atravessavam as roupas
 * porque cada malha tinha seu próprio perfil).
 *
 * Anatomia modelada nas seções: caixa torácica com peitorais e arco costal,
 * cintura com lordose lombar, quadril com glúteos volumétricos, capa
 * deltoídica orgânica, bíceps/tríceps, olécrano, quadríceps, patela,
 * panturrilha com projeção posterior e pés com arco e dedos.
 */

import * as THREE from 'three';
import { mergeBufferGeometries } from 'three-stdlib';
import { DEFAULT_FACE_SHAPE, type AvatarRig } from '@/lib/avatar';
import { buildFaceSurface } from './face-surface';
import canonicalLandmarks from './canonical-face-surface.json';

import {
  armSections,
  legSections,
  poseArmPoint,
  torsoSections,
  type BodySection,
} from './body-profile';

// MediaPipe canonical face, normalized into head coordinates (Apache-2.0).
const canonicalDepth = buildFaceSurface(canonicalLandmarks)!;

export interface AnatomicalBodyGeometry {
  torsoHeadGeometry: THREE.BufferGeometry;
  leftArmGeometry: THREE.BufferGeometry;
  rightArmGeometry: THREE.BufferGeometry;
  leftLegGeometry: THREE.BufferGeometry;
  rightLegGeometry: THREE.BufferGeometry;
}

interface ContourPoint {
  x: number;
  y: number;
  z: number;
}

interface HeadRingSpec {
  y: number;
  rx: number;
  rzFront: number;
  rzBack: number;
  cz: number;
  pFront: number;
  pBack: number;
}

const RING_SUBDIVISIONS = 3;

function smoothRings(
  rings: ContourPoint[][],
  subdivisions: (row: number) => number = () => RING_SUBDIVISIONS,
  fitByHeightFrom = Infinity,
): ContourPoint[][] {
  const result: ContourPoint[][] = [];
  for (let index = 0; index < rings.length - 1; index += 1) {
    const before = rings[Math.max(0, index - 1)];
    const start = rings[index];
    const end = rings[index + 1];
    const after = rings[Math.min(rings.length - 1, index + 2)];
    const steps = subdivisions(index);
    const fitByHeight = index >= fitByHeightFrom;
    const rise = Math.abs(end[0].y - start[0].y);
    const beforeRise = Math.abs(start[0].y - before[0].y);
    const afterRise = Math.abs(after[0].y - end[0].y);
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const smooth = (previous: number, from: number, to: number, next: number) => {
        const tangent = (adjacentChange: number, adjacentRise: number) => {
          const change = to - from;
          if (adjacentRise < 1e-6 || rise < 1e-6) return change;
          const adjacent = adjacentChange * rise / adjacentRise;
          return adjacent * change > 0 ? 2 * adjacent * change / (adjacent + change) : 0;
        };
        const startTangent = fitByHeight ? tangent(from - previous, beforeRise) : (to - previous) * 0.5;
        const endTangent = fitByHeight ? tangent(next - to, afterRise) : (next - from) * 0.5;
        return (2 * t3 - 3 * t2 + 1) * from + (t3 - 2 * t2 + t) * startTangent
          + (-2 * t3 + 3 * t2) * to + (t3 - t2) * endTangent;
      };
      result.push(start.map((point, side) => ({
        x: smooth(before[side].x, point.x, end[side].x, after[side].x),
        y: THREE.MathUtils.lerp(point.y, end[side].y, t),
        z: smooth(before[side].z, point.z, end[side].z, after[side].z),
      })));
    }
  }
  result.push(rings[rings.length - 1]);
  return result;
}

/**
 * Gera um anel anatômico fechado com perfil assimétrico (frente, costas,
 * laterais). Usado pelas regiões que são exclusivas do corpo (pescoço, cabeça
 * e mão); as demais vêm de `ringFromSection`.
 */
function generateAnatomicalRing(
  y: number,
  rxLeft: number,
  rxRight: number,
  rzFront: number,
  rzBack: number,
  cx = 0,
  cz = 0,
  segments = 36,
  frontFlatness = 2.2,
  backFlatness = 2.0
): ContourPoint[] {
  const points: ContourPoint[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const sinA = Math.sin(angle); // lateral: positivo = esquerda (+X)
    const cosA = Math.cos(angle); // profundidade: positivo = frente (+Z)

    const rx = sinA >= 0 ? rxLeft : rxRight;
    const rz = cosA >= 0 ? rzFront : rzBack;
    const p = cosA >= 0 ? frontFlatness : backFlatness;
    const exp = 2 / p;

    const x = cx + Math.sign(sinA) * Math.pow(Math.abs(sinA), exp) * rx;
    const z = cz + Math.sign(cosA) * Math.pow(Math.abs(cosA), exp) * rz;

    points.push({ x, y, z });
  }
  return points;
}

/** Converte uma seção compartilhada no anel de pontos do corpo. */
function ringFromSection(section: BodySection, segments = 40): ContourPoint[] {
  return generateAnatomicalRing(
    section.y,
    section.rxLeft,
    section.rxRight,
    section.rzFront,
    section.rzBack,
    0,
    section.cz,
    segments,
    section.pFront,
    section.pBack
  );
}

/**
 * Constrói uma BufferGeometry a partir de uma sequência de anéis anatômicos.
 */
function buildMeshFromRings(
  rings: ContourPoint[][],
  capTop = false,
  capBottom = false
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const ringCount = rings.length;
  if (ringCount < 2) return new THREE.BufferGeometry();

  const segCount = rings[0].length - 1;

  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r];
    const v = r / (ringCount - 1);
    for (let s = 0; s <= segCount; s++) {
      const pt = ring[s];
      const u = s / segCount;
      positions.push(pt.x, pt.y, pt.z);
      uvs.push(u, v);
    }
  }

  const stride = segCount + 1;
  const descending = rings[0][0].y > rings[ringCount - 1][0].y;
  for (let r = 0; r < ringCount - 1; r++) {
    for (let s = 0; s < segCount; s++) {
      const a = r * stride + s;
      const b = r * stride + (s + 1);
      const c = (r + 1) * stride + s;
      const d = (r + 1) * stride + (s + 1);

      if (descending) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }

  // Tampas superior e inferior quando solicitadas
  if (capBottom) {
    const centerIdx = positions.length / 3;
    const bottomRing = rings[0];
    let avgX = 0;
    let avgZ = 0;
    const avgY = bottomRing[0].y;
    for (let s = 0; s < segCount; s++) {
      avgX += bottomRing[s].x;
      avgZ += bottomRing[s].z;
    }
    avgX /= segCount;
    avgZ /= segCount;
    positions.push(avgX, avgY, avgZ);
    uvs.push(0.5, 0);

    for (let s = 0; s < segCount; s++) {
      const a = s;
      const b = s + 1;
      if (descending) indices.push(centerIdx, a, b);
      else indices.push(centerIdx, b, a);
    }
  }

  if (capTop) {
    const centerIdx = positions.length / 3;
    const topRing = rings[ringCount - 1];
    let avgX = 0;
    let avgZ = 0;
    const avgY = topRing[0].y;
    for (let s = 0; s < segCount; s++) {
      avgX += topRing[s].x;
      avgZ += topRing[s].z;
    }
    avgX /= segCount;
    avgZ /= segCount;
    positions.push(avgX, avgY, avgZ);
    uvs.push(0.5, 1);

    const baseIdx = (ringCount - 1) * stride;
    for (let s = 0; s < segCount; s++) {
      const a = baseIdx + s;
      const b = baseIdx + s + 1;
      if (descending) indices.push(centerIdx, b, a);
      else indices.push(centerIdx, a, b);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  smoothSeamNormals(geometry, ringCount, segCount);
  return geometry;
}

function smoothSeamNormals(geometry: THREE.BufferGeometry, ringCount: number, segCount: number) {
  geometry.computeVertexNormals();
  const stride = segCount + 1;
  const normals = geometry.getAttribute('normal');
  const seam = new THREE.Vector3();
  for (let ring = 0; ring < ringCount; ring += 1) {
    const first = ring * stride;
    const last = first + segCount;
    seam.set(normals.getX(first) + normals.getX(last), normals.getY(first) + normals.getY(last),
      normals.getZ(first) + normals.getZ(last)).normalize();
    normals.setXYZ(first, seam.x, seam.y, seam.z);
    normals.setXYZ(last, seam.x, seam.y, seam.z);
  }
}

type FacialLine = { x:number; y:number }[];
function lineY(line:FacialLine,x:number) {
  const next=line.findIndex(p=>p.x>=x);
  if(next===0)return line[0].y;
  if(next<0)return line[line.length-1].y;
  const a=line[next-1],b=line[next];
  return THREE.MathUtils.lerp(a.y,b.y,(x-a.x)/Math.max(.00001,b.x-a.x));
}
interface EyeShape {
  lids?: [FacialLine,FacialLine];
  x: number;
  y: number;
  halfWidth: number;
  opening: number;
  tilt: number;
}

function interpolateHeight(rings: ContourPoint[][], y: number) {
  let low = 0;
  let high = rings.length - 1;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (rings[mid][0].y <= y) low = mid;
    else high = mid;
  }
  const span = rings[high][0].y - rings[low][0].y;
  const t = THREE.MathUtils.clamp((y - rings[low][0].y) / Math.max(1e-6, span), 0, 1);
  return { lower: rings[low], upper: rings[high], t };
}

function frontDepth(rings: ContourPoint[][], x: number, y: number) {
  const { lower, upper, t } = interpolateHeight(rings, y);
  const depthAt = (ring: ContourPoint[]) => {
    const sides = ring.length - 1;
    const index = (i: number) => (i + sides) % sides;
    let left = -sides / 4;
    let right = sides / 4;
    while (right - left > 1) {
      const middle = Math.floor((left + right) / 2);
      if (ring[index(middle)].x <= x) left = middle;
      else right = middle;
    }
    const a = ring[index(left)];
    const b = ring[index(right)];
    return THREE.MathUtils.lerp(a.z, b.z, THREE.MathUtils.clamp((x - a.x) / Math.max(1e-6, b.x - a.x), 0, 1));
  };
  return THREE.MathUtils.lerp(depthAt(lower), depthAt(upper), t);
}

function eyeEdge(eye:EyeShape,dx:number,up:boolean){
  if(eye.lids)return lineY(eye.lids[up?1:0],eye.x+dx)-eye.tilt*dx;
  const contour=Math.max(.008,1-(dx/eye.halfWidth)**2);
  return eye.opening*contour*(up?1.02:-.82);
}
function modelEyes(rig: AvatarRig, rings: ContourPoint[][], eyes: EyeShape[]) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const sclera = new THREE.Color('#E8DCD1');
  const iris = new THREE.Color(rig.appearance.eye_color);
  const limbal = iris.clone().multiplyScalar(0.48);
  const pupil = new THREE.Color('#16101B');
  const color = new THREE.Color();
  const columns = 56;
  const rows = 14;

  for (const eye of eyes) {
    const start = positions.length / 3;
    for (let col = 0; col <= columns; col++) {
      const across = 2 * col / columns - 1;
      const dx = across * eye.halfWidth;
      const x = (eye.x + dx) * rig.headR;
      const contour = Math.max(0.012, 1 - across * across);
      for (let row = 0; row <= rows; row++) {
        const vertical = 2 * row / rows - 1;
        const dy = THREE.MathUtils.lerp(eyeEdge(eye,dx,false),eyeEdge(eye,dx,true),(vertical+1)/2);
        const y = eye.y + rig.headR * (dy + eye.tilt * dx);
        const projection = 0.009 + 0.028 * contour * (1 - vertical * vertical);
        const z = frontDepth(rings, x, y) + rig.headR * projection;
        positions.push(x, y, z);

        const r = Math.hypot(dx - 0.004, dy - 0.003) * .076 / THREE.MathUtils.clamp(eye.halfWidth*.40,.052,.092);
        color.copy(sclera).multiplyScalar(1 - 0.17 * Math.abs(vertical));
        const irisEdge = 1 - THREE.MathUtils.smoothstep(r, 0.076, 0.084);
        color.lerp(limbal, irisEdge);
        color.lerp(iris, 1 - THREE.MathUtils.smoothstep(r, 0.068, 0.075));
        color.lerp(pupil, 1 - THREE.MathUtils.smoothstep(r, 0.034, 0.043));
        const glint = Math.hypot(dx + 0.012, dy - 0.020);
        color.lerp(sclera, 0.9 * (1 - THREE.MathUtils.smoothstep(glint, 0.009, 0.018)));
        colors.push(color.r, color.g, color.b);
        if (col < columns && row < rows) {
          const vertex = start + col * (rows + 1) + row;
          const next = vertex + rows + 1;
          indices.push(vertex, next, vertex + 1, next, next + 1, vertex + 1);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Small rounded strips follow the actual face depth through an orbit. Their
// edges meet the head surface, including on an asymmetric measured face.
function facialContours(rig:AvatarRig, rings:ContourPoint[][], eyes:EyeShape[],
  brows:{x:number;y:number}[][]|null, lip:THREE.Color, mouthCenter:number,
  mouthHalf:number, mouthY:number, smile:number, lipHeight:number, lipLines:FacialLine[]|null, forehead:number, chin:number, palette?:PortraitPalette|null) {
  const positions:number[]=[],colors:number[]=[],indices:number[]=[];
  const R=rig.headR,skin=new THREE.Color(rig.skinTone);
  const hair=(palette?.brow?.clone()??new THREE.Color(rig.appearance.hair_color)).lerp(skin,.13);
  const lash=skin.clone().multiplyScalar(.33);
  const pigment=new THREE.Color();
  function strip(sample:(t:number,v:number)=>{x:number;y:number;lift:number}){
    const start=positions.length/3,columns=72,rows=14;
    for(let i=0;i<=columns;i++)for(let j=0;j<=rows;j++){
      const {x,y,lift}=sample(i/columns,j/rows);
      positions.push(x,y,frontDepth(rings,x,y)+R*lift);
      colors.push(pigment.r,pigment.g,pigment.b);
      if(i<columns && j<rows){
        const k=start+i*(rows+1)+j,n=k+rows+1;indices.push(k,n,k+1,n,n+1,k+1);
      }
    }
  }
  eyes.forEach((eye,i)=>{
    const line=brows?.[i];
    const curve=line && new THREE.SplineCurve(line.map(p=>new THREE.Vector2(p.x,p.y)));
    strip((t,v)=>{
      const a=2*t-1, taper=Math.sin(Math.PI*t)**.52,inner=eye.x<0?t:1-t;
      const p=curve?.getPoint(t);
      const x=(p?.x ?? eye.x+a*eye.halfWidth*1.16)*R;
      const center=(p?.y ?? eye.y+R*(.17+.045*(1-a*a)))-R*.014;
      const y=center+(2*v-1)*R*.018*taper*(.6+.4*inner);
      pigment.copy(hair).multiplyScalar(.9+.14*v);
      return {x,y,lift:.002+.006*taper*Math.sin(Math.PI*v)};
    });
    for(const upper of [false,true]){
      strip((t,v)=>{
        const a=t*2-1,dx=a*eye.halfWidth,taper=Math.max(.012,1-a*a);
        const edge=eyeEdge(eye,dx,upper);
        const fromEdge=upper?v:1-v;
        const dy=edge+(upper?1:-1)*((upper?.021:.011)*taper)*fromEdge;
        pigment.copy(skin).lerp(lash,(upper?.50:.12)*(1-fromEdge)**2);
        return {x:R*(eye.x+dx),y:eye.y+R*(dy+eye.tilt*dx),lift:.009*(1-fromEdge)+.006*taper*Math.sin(Math.PI*v)};
      });
    }
  });
  const express=lipLines && palette?.mouthColor;
  if(lipLines && express){
    const lines=lipLines;
    strip((t,v)=>{
      const x=mouthCenter+(2*t-1)*mouthHalf;
      const low=lineY(lines[2],x),high=Math.max(low,lineY(lines[1],x));
      const y=THREE.MathUtils.lerp(low,high,v);
      pigment.copy(express(x,(forehead-y)/(forehead-chin))).multiplyScalar(.89);
      return {x:R*x,y,lift:.008};
    });
  }
  for(const upper of [false,true]){
    strip((t,v)=>{
      const a=t*2-1, taper=1-a*a, away=upper?v:1-v;
      const x=mouthCenter+a*mouthHalf;
      const bow=upper ? .68+.22*Math.exp(-((Math.abs(a)-.3)**2)/.025) : .93;
      let center=mouthY+R*smile*a*a, thickness=R*lipHeight*taper*bow;
      if(lipLines){
        const [top,topInner,bottomInner,bottom]=lipLines.map(l=>lineY(l,x));
        center=express ? (upper?topInner:bottomInner) : (topInner+bottomInner)*.5;
        thickness=Math.max(0,upper?top-topInner:bottomInner-bottom);
      }
      pigment.copy(lip).lerp(skin,.19+.72*away**2).multiplyScalar(.83+.17*Math.min(1,away*4));
      return {x:R*x,y:center+(upper?1:-1)*away*thickness,
        lift:.008*(1-away)+.010*taper*Math.sin(Math.PI*away)};
    });
  }
  const mesh=new THREE.BufferGeometry();
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  mesh.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  mesh.setIndex(indices);mesh.computeVertexNormals();return mesh;
}

// A morphological close fills small gaps in the segmentation without
// flattening the hairline or joining separate, longer locks.
export function smoothHairCoverage(pixels: Int32Array[], width: number) {
  const height = pixels.length;
  const mask = pixels.flatMap(row => Array.from(row, color => Number(color >= 0)));
  const filter = (input: number[], grow: boolean) => {
    return input.map((value, index) => {
      const y = Math.floor(index / width), x = index % width;
      if (x < 2 || x >= width - 2 || y < 2 || y >= height - 2) return value;
      const neighbors = [input[index - 2], input[index + 2], input[index - 2 * width], input[index + 2 * width]];
      return grow ? Math.max(value, ...neighbors) : Math.min(value, ...neighbors);
    });
  };
  const closed = filter(filter(mask, true), false);
  return closed.map((value, index) => {
    const x = index % width;
    const left = x > 0 ? closed[index - 1] : value;
    const right = x < width - 1 ? closed[index + 1] : value;
    return (.46 * value + .135 * (left + right + (closed[index - width] ?? value)
      + (closed[index + width] ?? value)));
  });
}

/** Wrap the measured mask around the scalp, inferring rear coverage from the sides. */
function buildPortraitHair(rig: AvatarRig, surface: ContourPoint[][], segments: number, chin: number) {
  const profile = rig.portraitHair;
  if (profile?.kind !== 'measured') return null;
  const { rows, width, bounds, color } = profile;
  const [left, right, top, bottom] = bounds;
  const pixels = rows.map(runs => {
    const colors = new Int32Array(width).fill(-1);
    for (const [start, hex] of runs) {
      for (let i = 0; i < hex.length; i += 6) colors[start + i / 6] = parseInt(hex.slice(i, i + 6), 16);
    }
    return colors;
  });
  const hairCoverage = smoothHairCoverage(pixels, width);
  const first = pixels.findIndex(row => row.some(value => value >= 0));
  if (first < 0) return null;
  const last = pixels.length - 1 - [...pixels].reverse().findIndex(row => row.some(value => value >= 0));
  const sourceX = (column: number) => left + (right - left) * (column + .5) / width;
  const fraction = (row: number) => top + (bottom - top) * (row + .5) / rows.length;
  const crown = surface[surface.length - 1][0].y;
  const forehead = rig.headY + rig.headR * .80;
  const faceHeight = forehead - chin;
  const peak = Math.max(crown + rig.headR * .024, forehead - fraction(first) * faceHeight);
  const topFraction = fraction(first);
  const upperEnd = Math.max(0, topFraction + .02);
  const rgb = new THREE.Color();
  const fallback = new THREE.Color(color);
  const tmp = new THREE.Color();
  const tones: number[] = [];
  const rings: ContourPoint[][] = [];
  const observedEnd = fraction(last);
  const nape = Math.min(bottom, Math.max(.71, observedEnd + .07));
  const rearLast = Math.min(rows.length - 1, Math.ceil((nape-top)/(bottom-top)*rows.length));
  const extents = pixels.map(line => {
    const lo = line.findIndex(v => v >= 0);
    let hi = width - 1;
    while (hi > 0 && line[hi] < 0) hi--;
    return [lo,hi];
  });
  for (let row = first; row <= rearLast; row++) {
    const line = pixels[row];
    let lx = 0, rx = 0, weight = 0;
    for (let k=-3; k<=3; k++) {
      const edge = extents[Math.max(first, Math.min(last,row+k))];
      if (edge[0] < 0) continue;
      const mass = 4-Math.abs(k);
      lx += -sourceX(edge[0])*mass; rx += sourceX(edge[1])*mass; weight += mass;
    }
    lx = Math.max(0,lx/(weight || 1))*rig.headR;
    rx = Math.max(0,rx/(weight || 1))*rig.headR;
    const f = fraction(row);
    const y = f <= upperEnd
      ? THREE.MathUtils.lerp(peak, forehead - upperEnd * faceHeight, (f - topFraction) / (upperEnd - topFraction))
      : forehead - f * faceHeight;
    const at = interpolateHeight(surface, y);
    const scalp = at.lower.map((p, i) => ({
      x: THREE.MathUtils.lerp(p.x, at.upper[i].x, at.t),
      z: THREE.MathUtils.lerp(p.z, at.upper[i].z, at.t),
    }));
    const sx = Math.max(.001, scalp[segments / 4].x);
    const cz = (scalp[0].z + scalp[segments / 2].z) / 2;
    const crownDepth = .56 + .29 * THREE.MathUtils.smoothstep(y,crown-rig.headR*.28,crown+rig.headR*.18);
    // A single frontal mask cannot describe the crown from above. Close the
    // upper shell, then blend back to the measured hairline at the temples.
    const crownCoverage = THREE.MathUtils.smoothstep(y, crown - rig.headR * .32, crown - rig.headR * .14);
    const ringToneStart = tones.length;
    const ring: ContourPoint[] = [];
    for (let i = 0; i < segments; i++) {
      const angle = i / segments * Math.PI * 2;
      const sin = Math.sin(angle), cos = Math.cos(angle);
      const extent = (sin < 0 ? lx : rx) * (1 - .24 * THREE.MathUtils.smoothstep(f,observedEnd,nape));
      const lateral = Math.max(sx + rig.headR * .018, extent);
      const x = sin * lateral;
      const u = THREE.MathUtils.clamp((x / rig.headR - left) / (right - left) * width - .5, 0, width - 1);
      const column = Math.floor(u);
      let mass = 0;
      rgb.setRGB(0,0,0);
      for (const [offset, sampleWeight] of [[0,1-u+column],[1,u-column]]) {
        const pigment = line[Math.min(width-1,column+offset)];
        if (pigment < 0 || sampleWeight <= 0) continue;
        tmp.setHex(pigment);
        rgb.r += tmp.r*sampleWeight; rgb.g += tmp.g*sampleWeight; rgb.b += tmp.b*sampleWeight;
        mass += sampleWeight;
      }
      if (mass > 0) rgb.multiplyScalar(1/mass); else rgb.copy(fallback);
      // Taper behind the ears, with a lower center at the nape. Use the measured
      // pigment as the rear base instead of stretching a border pixel across it.
      const behind = THREE.MathUtils.smoothstep(-cos, -.06, .51);
      const rearEdge = nape - Math.min(.32, Math.max(.10,nape-observedEnd+.09)) * Math.abs(sin)**3;
      const rearCoverage = 1-THREE.MathUtils.smoothstep(f,rearEdge-.022,rearEdge);
      const maskOffset = row * width + column;
      const frontCoverage = THREE.MathUtils.lerp(hairCoverage[maskOffset],
        hairCoverage[row * width + Math.min(width - 1, column + 1)], u - column);
      const coverage = Math.max(crownCoverage, THREE.MathUtils.lerp(frontCoverage, rearCoverage, behind));
      rgb.lerp(fallback, Math.max(behind, .83 * (1-THREE.MathUtils.smoothstep(Math.abs(cos),.08,.55))));
      const grain = 1 + .065*Math.sin(angle*49+f*37)*Math.cos(f*27-angle*19);
      rgb.lerp(fallback,.67).multiplyScalar(grain);
      // Share depth at the front and back centerlines, even for an asymmetric cut.
      const depthRadius = THREE.MathUtils.lerp(Math.max(sx, (lx + rx) / 2), lateral, Math.abs(sin));
      const depth = Math.max(Math.abs(scalp[i].z - cz), Math.abs(cos) * depthRadius * crownDepth);
      const z = cz + Math.sign(cos) * (depth + Math.abs(cos) * rig.headR * (.032 + .025 * crownCoverage))
        - Math.max(0, chin - y) * .17;
      // Attach the front shell at the actual boundary. Keeping the hair
      // slightly outside the scalp avoids holes when the head is rotated.
      const root = (1 - THREE.MathUtils.smoothstep(coverage, .30, .92)) * (1 - behind)
        * THREE.MathUtils.smoothstep(y, rig.headY, rig.headY + rig.headR * .23)
        * (1 - THREE.MathUtils.smoothstep(y, crown - rig.headR * .22, crown));
      ring.push({
        x: THREE.MathUtils.lerp(x, scalp[i].x * 1.03, root),
        y,
        z: THREE.MathUtils.lerp(z, scalp[i].z + cos * rig.headR * .025, root),
      });
      tones.push(rgb.r, rgb.g, rgb.b, coverage);
    }
    ring.push({ ...ring[0] });
    tones.push(...tones.slice(ringToneStart, ringToneStart + 4));
    rings.push(ring);
  }
  if (rings.length < 2) return null;
  const mesh = buildMeshFromRings(rings, true, true);
  tones.push(fallback.r, fallback.g, fallback.b, 1, fallback.r, fallback.g, fallback.b, 0);
  mesh.setAttribute('color', new THREE.Float32BufferAttribute(tones, 4));
  return mesh;
}

function modelHair(rig: AvatarRig, surface: ContourPoint[][], sides: number) {
  const style = rig.appearance.hair;
  if (style === 'none') return null;
  const crown = surface.at(-1)![0].y;
  const color = new THREE.Color(rig.appearance.hair_color);
  const strands: number[] = [];
  const rings: ContourPoint[][] = [];
  const steps = 36;
  for (let row = 0; row <= steps; row++) {
    const progress = row / steps;
    const ring: ContourPoint[] = [];
    for (let side = 0; side <= sides; side++) {
      const theta = side / sides * Math.PI * 2;
      const front = Math.max(0, Math.cos(theta));
      const back = Math.max(0, -Math.cos(theta));
      const sweep = style === 'swept' ? -0.15 * Math.sin(theta * 2) * front : 0;
      const recess = style === 'short' ? -0.10 * Math.sin(theta * 2) ** 2 * front : 0;
      const hairline = rig.headY + rig.headR * (
        0.14 + 0.68 * front ** 1.05 - 0.43 * back + sweep + recess
          + .021 * Math.sin(theta * 17 + .8) + .012 * Math.sin(theta * 31)
      );
      const y = THREE.MathUtils.lerp(crown, hairline, progress);
      const { lower, upper, t } = interpolateHeight(surface, y);
      const edge = 1 - 0.86 * THREE.MathUtils.smoothstep(progress, 0.81, 1);
      const thickness = (style === 'swept' ? 0.11 : style === 'tied' ? 0.067 : 0.081)
        * (0.24 + 0.76 * Math.sin(progress * Math.PI * 0.85)) * edge;
      const strandAngle = theta + (style === 'swept' ? 0.40 * progress ** 2 : 0.11 * progress);
      const flow = strandAngle + .17 * Math.sin(theta * 2 + progress * 2.6) + .10 * progress;
      const ridges = .50 * Math.cos(flow * 29) + .29 * Math.cos(flow * 47 + 1.2)
        + .16 * Math.sin(flow * 71 + progress * 2);
      const offsets = rig.headR * (thickness + 0.008 * ridges * Math.sin(progress * Math.PI * 0.9));
      const wave = 1 + .36 * ridges + .09 * Math.sin(flow * 7);
      const fringe = (1 - progress) ** 1.5 * (style === 'swept' ? 0.105 : 0.043);
      ring.push({
        x: THREE.MathUtils.lerp(lower[side].x, upper[side].x, t) + offsets * Math.sin(theta),
        y: y + rig.headR * fringe,
        z: THREE.MathUtils.lerp(lower[side].z, upper[side].z, t) + offsets * Math.cos(theta),
      });
      strands.push(color.r * wave, color.g * wave, color.b * wave);
    }
    rings.push(ring);
  }
  const geometry = buildMeshFromRings(rings, false, true);
  strands.push(color.r, color.g, color.b);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(strands, 3));
  return geometry;
}

/**
 * Constrói a geometria contínua do Tronco, Pescoço e Cabeça com anatomia
 * humana completa. Tronco vem das seções compartilhadas; pescoço e cabeça
 * são exclusivos do corpo.
 */
export function buildAnatomicalTorsoHeadGeometry(rig: AvatarRig, palette?: PortraitPalette | null, capOn=false) {
  const { neckR, headR, headY } = rig;
  const neckBottom = rig.neckBottom;
  const neckTop = rig.neckTop;
  const headHalfH = headR * 1.25;

  const segments = 168;
  const rings = torsoSections(rig).map((section) => ringFromSection(section, segments));
  const face = rig.faceShape ?? DEFAULT_FACE_SHAPE;
  const measuredDepth = buildFaceSurface(rig.faceSurface);
  const landmarks = measuredDepth ? rig.faceSurface : null;

  const nape = Math.min(neckR * .96, headR * .65) + headR * .02;
  const neckMid = neckBottom + (neckTop - neckBottom) * 0.5;
  rings.push(generateAnatomicalRing(neckMid, neckR * 0.98, neckR * 0.98,
    neckR, neckR * 0.94, 0, -headR * 0.02, segments, 2.1, 2.1));
  rings.push(generateAnatomicalRing(neckTop - headR * 0.06, neckR * 0.94, neckR * 0.94,
    neckR + headR * 0.09, nape - headR * .055, 0, -headR * .055, segments, 2.1, 2.1));
  const headStart = rings.length;
  const chin = Math.max(neckTop + headR * 0.05, headY - headR * (0.95 + (face.faceHeight - 1.29) * 0.75));
  const forehead = headY + headR * 0.80;
  const faceY = (fraction: number) => THREE.MathUtils.lerp(forehead, chin, fraction);
  const jawScale = !rig.faceShape && rig.bodyShape === 'feminine' ? 0.93 : 1;

  const headSpecs: HeadRingSpec[] = [
    { y: chin, rx: headR * (0.41 + face.chinWidth * 0.40) * jawScale, rzFront: headR * 0.74, rzBack: nape + headR * .12, cz: headR * 0.075, pFront: 2.3, pBack: 2.1 },
    { y: faceY(0.83), rx: headR * face.jawWidth * 0.99 * jawScale, rzFront: headR * 0.88, rzBack: nape + headR * .26, cz: headR * 0.10, pFront: 2.4, pBack: 2.2 },
    { y: faceY(0.60), rx: headR * 0.92, rzFront: headR * 0.96, rzBack: headR * 0.92, cz: headR * 0.04, pFront: 2.3, pBack: 2.2 },
    { y: faceY(0.40), rx: headR * 0.94, rzFront: headR * 0.92, rzBack: headR * 0.95, cz: -headR * 0.01, pFront: 2.2, pBack: 2.1 },
    { y: headY + headR * 0.48, rx: headR * 0.93, rzFront: headR * 0.92, rzBack: headR * 0.94, cz: -headR * 0.035, pFront: 2.1, pBack: 2.1 },
    { y: forehead, rx: headR * 0.86, rzFront: headR * 0.84, rzBack: headR * 0.88, cz: -headR * 0.04, pFront: 2.1, pBack: 2.1 },
    { y: headY + headHalfH * 0.84, rx: headR * 0.68, rzFront: headR * 0.69, rzBack: headR * 0.73, cz: -headR * 0.05, pFront: 2.1, pBack: 2.0 },
    { y: headY + headHalfH * 0.98, rx: headR * 0.29, rzFront: headR * 0.29, rzBack: headR * 0.31, cz: -headR * 0.05, pFront: 2.0, pBack: 2.0 },
    { y: headY + headHalfH, rx: headR * 0.05, rzFront: headR * 0.05, rzBack: headR * 0.05, cz: -headR * 0.05, pFront: 2.0, pBack: 2.0 },
  ];
  // Constrain the cheek and mandibular silhouette before projecting features
  // onto it. The forehead and the neck remain continuous with the cranium.
  const outline = landmarks && [[10,109,67,103,54,21,162,127,234,93,132,58,172,136,150,149,176,148,152],
    [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152]].map(ids=>
      ids.map(id=>({x:landmarks[3*id+1],y:Math.abs(landmarks[3*id])})).sort((a,b)=>a.x-b.x));
  for (const spec of headSpecs) {
    const fraction=(forehead-spec.y)/(forehead-chin);
    const blend=.74*THREE.MathUtils.smoothstep(fraction,.10,.38)*(1-THREE.MathUtils.smoothstep(fraction,.88,1));
    const width=(side:number)=>outline ? THREE.MathUtils.lerp(spec.rx,headR*lineY(outline[side],fraction),blend) : spec.rx;
    rings.push(generateAnatomicalRing(spec.y, width(1), width(0), spec.rzFront, spec.rzBack, 0,
      spec.cz, segments, spec.pFront, spec.pBack));
  }

  const smooth = smoothRings(rings, (row) => row >= headStart
    ? Math.max(3, Math.ceil((rings[row + 1][0].y - rings[row][0].y) / (headR * 0.015)))
    : RING_SUBDIVISIONS, headStart - 2);
  const colors: number[] = [];
  const skin = new THREE.Color(rig.skinTone);
  const color = new THREE.Color();
  const socketShade = skin.clone().multiplyScalar(0.86);
  const browTone = skin.clone().lerp(new THREE.Color(rig.appearance.hair_color), 0.61);
  const lipShade = skin.clone().lerp(palette?.lip ?? new THREE.Color('#A15B56'), palette ? .70 : .53);
  const upperLipTone = lipShade.clone().multiplyScalar(0.86);
  const lipSeam = lipShade.clone().multiplyScalar(0.48);
  const nostrilShade = skin.clone().multiplyScalar(.24);
  const eyelid = skin.clone().multiplyScalar(0.73);
  const eyeY = faceY(face.eyeHeight);
  const noseY = faceY(face.noseHeight);
  const mouthY = faceY(face.mouthHeight);
  const line=(ids:number[]):FacialLine=>ids.map(id=>({x:landmarks![id*3],y:faceY(landmarks![id*3+1])})).sort((a,b)=>a.x-b.x);
  const eyes:EyeShape[] = [[33, 133, 159, 145], [362, 263, 386, 374]].map(([inner, outer, upper, lower], i) => {
    if (!landmarks) return {
      x: (i * 2 - 1) * face.eyeSpacing * 0.92,
      y: eyeY,
      halfWidth: face.eyeWidth * 0.92,
      opening: 0.094,
      tilt: 0,
    };
    const a = landmarks[inner * 3];
    const b = landmarks[outer * 3];
    const aY = landmarks[inner * 3 + 1];
    const bY = landmarks[outer * 3 + 1];
    const top = faceY(landmarks[upper * 3 + 1]);
    const bottom = faceY(landmarks[lower * 3 + 1]);
    const centerY=(top+bottom)/2;
    const lids=i===0?[[33,144,145,153,133],[33,160,159,158,133]]:[[362,380,374,373,263],[362,385,386,387,263]];
    return {
      lids:lids.map(ids=>line(ids).map(p=>({...p,y:(p.y-centerY)/headR}))) as [FacialLine,FacialLine],
      x: (a + b) / 2,
      y: (top + bottom) / 2,
      halfWidth: Math.max(.07, Math.abs(b - a) / 2),
      opening: THREE.MathUtils.clamp((top - bottom) / (1.42 * headR), 0.070, 0.115),
      tilt: THREE.MathUtils.clamp((faceY(bY) - faceY(aY)) * (Math.sign(b-a) || 1) / Math.max(.10, Math.abs(b-a)) / headR, -.28, .28),
    };
  });
  const noseHalfWidth = face.noseWidth * 0.92;
  const leftMouth = landmarks?.[61 * 3] ?? -face.mouthWidth * .92;
  const rightMouth = landmarks?.[291 * 3] ?? face.mouthWidth * .92;
  const mouthCenter = (leftMouth + rightMouth) / 2;
  const mouthHalfWidth = Math.max(.15, (rightMouth - leftMouth) / 2);
  const mouthMidY = landmarks ? faceY((landmarks[13 * 3 + 1] + landmarks[14 * 3 + 1]) / 2) : mouthY;
  const mouthCornerY = landmarks ? faceY((landmarks[61 * 3 + 1] + landmarks[291 * 3 + 1]) / 2) : mouthY + headR * .021;
  const cornersRise = THREE.MathUtils.clamp((mouthCornerY - mouthMidY) / headR, -.045, .065);
  const brows = landmarks && [[70, 63, 105, 66, 107], [336, 296, 334, 293, 300]].map((ids) =>
    ids.map((id) => ({ x: landmarks[id * 3], y: faceY(landmarks[id * 3 + 1]) }))
      .sort((a, b) => a.x - b.x));
  const lipHalfHeight = THREE.MathUtils.clamp(face.lipFullness * 0.86, 0.050, 0.094);
  const templateBands = [0, canonicalLandmarks[33 * 3 + 1], canonicalLandmarks[1 * 3 + 1],
    (canonicalLandmarks[13 * 3 + 1] + canonicalLandmarks[14 * 3 + 1]) / 2, 1];
  const faceBands = [0, face.eyeHeight, face.noseHeight, face.mouthHeight, 1];
  const bridgeHeight = Math.max(0.16, (eyeY - noseY) / headR);
  const falloff = (x: number, y: number) => Math.exp(-(x * x + y * y));

  const photoUv: number[] = [];
  const photoWeight: number[] = [];
  for (const ring of smooth) {
    ring.forEach((point, side) => {
      photoUv.push(.5 + point.x / (1.84 * headR), (point.y - chin) / (forehead - chin));
      photoWeight.push(THREE.MathUtils.smoothstep(Math.cos(side * Math.PI * 2 / segments), .06, .42));
      color.copy(skin);
      if (point.y >= chin && (side <= segments / 4 || side >= segments * 3 / 4)) {
        const signedX = point.x / headR;
        const x = Math.abs(signedX);
        const sideOfFace = signedX < 0 ? 0 : 1;
        const eyeShape = eyes[sideOfFace];
        const eyeX = signedX - eyeShape.x;
        const eyeHalfWidth = eyeShape.halfWidth;
        const eye = (point.y - eyeShape.y) / headR - eyeShape.tilt * eyeX;
        const nose = (point.y - noseY) / headR;
        const mouth = (point.y - mouthMidY) / headR;
        const socket = falloff(eyeX / (eyeHalfWidth * 1.45), eye / 0.16);
        const lidCurve = (1 - Math.min(1, (eyeX / eyeHalfWidth) ** 2)) * eyeShape.opening;
        const eyeOpening = THREE.MathUtils.smoothstep(lidCurve - Math.abs(eye), -0.017, 0.017)
          * (1 - THREE.MathUtils.smoothstep(Math.abs(eyeX), eyeHalfWidth * 0.91, eyeHalfWidth));
        const browLine = 0.133 + 0.034 * Math.exp(-(((x - Math.abs(eyeShape.x) - 0.052) / 0.11) ** 2));
        const brow = falloff(eyeX / (eyeHalfWidth * 1.25), (eye - 0.135) / 0.066);
        const bridge = falloff(x / (noseHalfWidth * 0.56), (nose - bridgeHeight * 0.57) / (bridgeHeight * 0.77));
        const tip = falloff(x / (noseHalfWidth * 0.77), nose / 0.16);
        const wings = falloff((x - noseHalfWidth * 0.64) / (noseHalfWidth * 0.48), (nose + 0.065) / 0.075);
        const relativeMouthX = Math.abs(signedX - mouthCenter);
        const mouthPosition = Math.min(1, relativeMouthX / mouthHalfWidth);
        const mouthTaper = Math.max(0.02, 1 - mouthPosition ** 2);
        const cupidBow = 0.015 * Math.exp(-(((mouthPosition - 0.29) / 0.18) ** 2));
        const mouthLine = cornersRise * mouthPosition ** 2;
        const mouthOffset = mouth - mouthLine;
        const lipThickness = mouthOffset >= 0 ? lipHalfHeight * 0.79 + cupidBow : lipHalfHeight * 1.09;
        const fadeAtCorners = 1 - THREE.MathUtils.smoothstep(mouthPosition, 0.84, 1);
        const lip = falloff(mouthPosition / 0.84, mouthOffset / (lipThickness * mouthTaper)) * fadeAtCorners;
        const lipEdge = (1 - THREE.MathUtils.smoothstep(Math.abs(mouthOffset), lipThickness * mouthTaper * 0.59,
          lipThickness * mouthTaper)) * fadeAtCorners;
        const seam = falloff(relativeMouthX / (mouthHalfWidth * 0.83), mouthOffset / 0.015);
        const nostril = falloff((x - noseHalfWidth * 0.53) / (noseHalfWidth * 0.24), (nose + 0.09) / 0.034);
        const cheek=falloff((x-.49)/.29,(point.y-eyeY+headR*.30)/(headR*.26));
        const proceduralDepth = point.z / headR + (0.066*cheek +
          face.noseDepth * (1.05 * bridge + 1.30 * tip + 0.56 * wings)
          + 0.044 * brow - 0.063 * socket + 0.031 * eyeOpening
          + 0.061 * lip - 0.020 * seam - 0.013 * nostril
        );
        const fraction = (forehead - point.y) / (forehead - chin);
        let measured;
        if (measuredDepth) {
          measured = measuredDepth(signedX, fraction, proceduralDepth);
        } else {
          const region = fraction < face.eyeHeight ? 0 : fraction < face.noseHeight ? 1 : fraction < face.mouthHeight ? 2 : 3;
          const t = (fraction - faceBands[region]) / (faceBands[region + 1] - faceBands[region]);
          const templateY = THREE.MathUtils.lerp(templateBands[region], templateBands[region + 1], t);
          measured = canonicalDepth(signedX, templateY, proceduralDepth);
        }
        const depth = THREE.MathUtils.lerp(proceduralDepth, measured, (measuredDepth ? .65 : .40) - .22 * lip);
        point.z = headR * depth;
        if (palette) {
          if(palette.cheeks)color.lerp(palette.cheeks[sideOfFace],.48*cheek);
          const jaw = THREE.MathUtils.smoothstep(fraction,.64,.90) * (1-THREE.MathUtils.smoothstep(fraction,.96,1.02));
          const upper = falloff(relativeMouthX / (mouthHalfWidth*.85),(mouthOffset-.085)/.050);
          color.lerp(palette.facialHair, (.68*palette.beard*jaw + .82*palette.moustache*upper)*(1-lipEdge));
        }
        color.lerp(socketShade, 0.16 * socket + 0.17 * brow);
        color.lerp(eyelid, 0.24 * falloff(eyeX / eyeHalfWidth, eye / 0.043));
        const browLength = Math.abs(eyeX) / (eyeHalfWidth * 1.15);
        const points = brows?.[sideOfFace];
        const segment = points?.findIndex((sample, i) => i > 0 && signedX >= points[i - 1].x && signedX <= sample.x) ?? -1;
        let browColor = 0;
        if (points && segment > 0) {
          const a = points[segment - 1];
          const b = points[segment];
          const eyebrowY = THREE.MathUtils.lerp(a.y, b.y, (signedX - a.x) / Math.max(.0001, b.x - a.x));
          browColor = falloff(0, (point.y - eyebrowY) / (headR * .038));
        } else if (!points) {
          browColor = (1 - THREE.MathUtils.smoothstep(browLength, 0.74, 1))
            * falloff(0, (eye - browLine) / (0.033 + 0.012 * (1 - Math.min(1, browLength))));
        }
        color.lerp(browTone, 0.30 * browColor);
        color.lerp(mouthOffset >= 0 ? upperLipTone : lipShade, lipEdge * .53);
        color.lerp(lipSeam, (landmarks?.length ? .27 : .60) * seam);
        color.lerp(nostrilShade, .38 * nostril);
      }
      if (point.y > neckBottom && point.y < chin && point.z > 0) {
        const along = (point.y - neckBottom) / (chin - neckBottom);
        const tendon = Math.exp(-(((Math.abs(point.x) / neckR - .29 - .41 * along) / .19) ** 2));
        point.z += neckR * .055 * tendon * Math.sin(Math.PI * along);
      }
      colors.push(color.r, color.g, color.b);
    });
    // Both UV seam vertices occupy the same point on the bridge of the nose.
    // A tiny negative sine at 2π otherwise selects the opposite measured eye.
    Object.assign(ring[segments],ring[0]);
    const last=colors.length-3, first=last-segments*3;
    for(let c=0;c<3;c++) colors[last+c]=colors[first+c];
  }

  const geometry = buildMeshFromRings(smooth, true, true);
  photoUv.push(0,0,0,0);
  photoWeight.push(0,0);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(photoUv, 2));
  geometry.setAttribute('photoWeight', new THREE.Float32BufferAttribute(photoWeight, 1));
  colors.push(skin.r, skin.g, skin.b, skin.r, skin.g, skin.b);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const headSurface = smooth.filter((ring) => ring[0].y >= chin - headR * 0.02);
  const eyeMesh = modelEyes(rig, headSurface, eyes);
  const lipLines=landmarks?[
    [61,40,37,0,267,270,291],[61,80,82,13,312,310,291],
    [61,88,87,14,317,318,291],[61,91,84,17,314,321,291],
  ].map(line):null;
  const contours=facialContours(rig,headSurface,eyes,brows,lipShade,mouthCenter,mouthHalfWidth,mouthMidY,cornersRise,lipHalfHeight,lipLines,forehead,chin,palette);
  const hair = rig.appearance.hair === 'photo' && rig.portraitHair
    ? buildPortraitHair(rig, headSurface, segments, chin) ?? modelHair(rig, headSurface, segments)
    : modelHair(rig, headSurface, segments);
  const widthScale = THREE.MathUtils.clamp((forehead - chin) / (1.84 * headR * face.faceHeight), .72, 1);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const blend = THREE.MathUtils.smoothstep(positions.getY(i), neckBottom, chin);
    positions.setX(i, positions.getX(i) * THREE.MathUtils.lerp(1, widthScale, blend));
  }
  // Lift the mandibular angle toward the ears and preserve the lower chin in front.
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i);
    const lowerJaw = THREE.MathUtils.smoothstep(y, neckTop - headR * .14, chin + headR * .04)
      * (1 - THREE.MathUtils.smoothstep(y, chin + headR * .10, chin + headR * .67));
    const rear = 1 - THREE.MathUtils.smoothstep(positions.getZ(i) / headR, -.36, .85);
    positions.setY(i, y + headR * .14 * lowerJaw * rear);
  }
  smoothSeamNormals(geometry, smooth.length, segments);
  eyeMesh.scale(widthScale, 1, 1);
  contours.scale(widthScale,1,1);
  hair?.scale(widthScale, 1, 1);
  if(capOn && hair)fitHairUnderCap(hair,rig,widthScale);
  return { skin: geometry, eyes: eyeMesh, contours, hair, widthScale };
}

/**
 * Constrói a geometria anatômica do Braço (Ombro Deltoide, Bíceps, Cotovelo,
 * Antebraço e Mão esculpida com dedos relaxados).
 */
export function buildEarGeometry(rig: AvatarRig, side: -1 | 1) {
  const ear = new THREE.SphereGeometry(1, 40, 32);
  const pos = ear.getAttribute('position');
  const colors: number[] = [];
  const skin = new THREE.Color(rig.skinTone);
  for (let i = 0; i < pos.count; i++) {
    const outer = THREE.MathUtils.smoothstep(side * pos.getX(i), 0, .45);
    const y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(y, z);
    const rim = Math.exp(-(((r - .78) / .13) ** 2));
    const bowl = Math.exp(-((y / .49) ** 2 + ((z - .14) / .47) ** 2));
    const fold = Math.exp(-(((r - .46) / .12) ** 2)) * Math.max(0, -z + .36);
    const lobe = Math.max(0, -y);
    const relief = outer * (.32 * rim + .30 * fold - .60 * bowl);
    pos.setXYZ(i, rig.headR * .125 * (pos.getX(i) + side * relief),
      rig.headR * .255 * y, rig.headR * (.156 * z * (1 - .24 * lobe) - .052 * y));
    const shade = 1 - outer * (.17 * bowl + .05 * (1 - rim));
    colors.push(skin.r * shade, skin.g * shade, skin.b * shade);
  }
  ear.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  ear.computeVertexNormals();
  return ear;
}

export function buildAnatomicalArmGeometry(rig: AvatarRig, side: -1 | 1 = 1): THREE.BufferGeometry {
  const { arm } = rig;
  const upperL = arm.upperLength;
  const lowerL = arm.lowerLength;
  const handL = arm.handLength;
  const totalL = upperL + lowerL;
  const rW = arm.rWrist;

  const rings: ContourPoint[][] = armSections(rig).slice(1).map((section) =>
    ringFromSection(section, 32)
  );
  const segments = 32;
  const shoulderR = arm.rUpper;
  // The first cap sits under the torso. The following ring opens at the deltoid.
  rings.unshift(
    generateAnatomicalRing(0.069, shoulderR * 0.44, shoulderR * 0.44, shoulderR * 0.48, shoulderR * 0.48,
      -side * shoulderR * 0.54, 0, segments),
    generateAnatomicalRing(0.017, shoulderR * 0.97, shoulderR * 0.97, shoulderR * 1.03, shoulderR * 0.99,
      -side * shoulderR * 0.12, 0, segments),
  );

  // The hand rotates progressively below the wrist so the palm faces the thigh.
  // Its knuckles share the palm surface, with individually tapered phalanges.
  function pose(ring: ContourPoint[]) {
    return ring.map(({ x, y, z }) => {
      const twist = side * 1.04 * THREE.MathUtils.smoothstep(-y, totalL - lowerL * .6, totalL + handL * .20);
      return poseArmPoint(rig, side, x * Math.cos(twist) + z * Math.sin(twist), y,
        z * Math.cos(twist) - x * Math.sin(twist));
    });
  }
  const palmW = Math.min(handL * .24, rW * 1.65);
  for (const [length, width, depth] of [[.10,.79,.48],[.31,1,.50],[.47,.99,.42],[.55,.88,.27]]) {
    rings.push(generateAnatomicalRing(-totalL - handL * length, palmW * width, palmW * width,
      palmW * depth, palmW * depth, 0, 0, segments, 2.5, 2.3));
  }
  const parts = [buildMeshFromRings(smoothRings(rings).map(pose), true, true)];
  // The index is next to the thumb, the middle finger extends furthest.
  const digits = [
    [-.72, .49, .43, .244], [-.23, .50, .48, .246],
    [.26, .49, .445, .228], [.70, .46, .36, .203],
  ];
  for (const [lateral, root, length, radius] of digits) {
    const finger = [[0,.84],[.14,1],[.43,.86],[.51,.90],[.72,.70],[.81,.72],[.94,.58],[1,.12]]
      .map(([t, width]) => generateAnatomicalRing(-totalL - handL * (root + length * t),
        palmW * radius * width, palmW * radius * width, palmW * radius * width * .86,
        palmW * radius * width * .86, side * palmW * lateral * (1 + .17 * t),
        -palmW * (.06 + (.39 + .24 * lateral) * t * t), 16));
    parts.push(buildMeshFromRings(smoothRings(finger).map(pose), true, true));
  }
  const thumb = [[.18,.65,.30],[.26,.90,.35],[.37,1.11,.30],[.48,1.21,.26],[.58,1.25,.21],[.63,1.23,.05]]
    .map(([length, lateral, radius]) => generateAnatomicalRing(-totalL - handL * length,
      palmW * radius, palmW * radius, palmW * radius, palmW * radius,
      -side * palmW * lateral, -palmW * (.02 + length * .51), 18));
  parts.push(buildMeshFromRings(smoothRings(thumb).map(pose), true, true));
  const handAndArm = mergeBufferGeometries(parts)!;
  parts.forEach(part => part.dispose());
  return handAndArm;
}

/**
 * Constrói a geometria anatômica da Perna (Quadríceps, Patela/Joelho,
 * Panturrilha com ventres gastrocnêmios, Maléolos e Pé esculpido com arco e
 * dedos). Perna e pé vêm das seções compartilhadas — o calçado envolve as
 * mesmas seções com folga.
 */
export function buildAnatomicalLegGeometry(
  rig: AvatarRig,
  isLeft: boolean
): THREE.BufferGeometry {
  const legParts = legSections(rig, isLeft);
  const segments = 36;
  const sections = legParts.slice(1);
  const rings = sections.map(section => ringFromSection(section, segments));
  const hip = rig.leg.rThigh;
  const side = isLeft ? -1 : 1;
  rings.unshift(
    generateAnatomicalRing(.077, hip*.52, hip*.52, hip*.60, hip*.60, -side*hip*.18, -hip*.10, segments),
    generateAnatomicalRing(.012, hip*.88, hip*.88, hip*.99, hip*1.12, -side*hip*.07, -hip*.22, segments),
  );
  return buildMeshFromRings(smoothRings(rings), true, true);
}
