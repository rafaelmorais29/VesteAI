import * as THREE from 'three';

/**
 * Anel de controle de uma superfície de revolução com seção elíptica
 * assimétrica (frente/costas e esquerda/direita podem ter raios e
 * achatamentos diferentes, como no corpo humano).
 */
export interface TubeRing {
  y: number;
  /** Raio simétrico (preenche esquerda/direita quando os específicos faltam). */
  rx?: number;
  rz?: number;
  rxLeft?: number;
  rxRight?: number;
  rzFront?: number;
  rzBack?: number;
  /** Deslocamento do centro da seção (linha de centro espacial). */
  cx?: number;
  cz?: number;
  /** Exponente da superelipse simétrico (2 = elipse; >2 = seção mais "quadrada"). */
  p?: number;
  pFront?: number;
  pBack?: number;
}

/**
 * Mapeia um vértice do tubo para o espaço UV da textura.
 * `angle` é o ângulo em radianos a partir da frente (+Z, crescendo para +X);
 * `rowNorm` vai de 0 (anel inferior) a 1 (anel superior).
 */
export type TubeUvMapper = (angle: number, rowNorm: number) => [number, number];

/**
 * UV cilíndrico padrão: a frente (+Z, ângulo 0) cai em u = 0.5, o lado +X em
 * u = 0.75 e as costas em u = 0/1 — o mesmo layout do atlas do backend.
 */
export const cylindricalUv: TubeUvMapper = (angle, rowNorm) => [
  0.5 + angle / (Math.PI * 2),
  rowNorm,
];

/** UV cilíndrico centrado em uma sub-região da textura (manga, perna). */
export function centeredCylindricalUv(center: number): TubeUvMapper {
  return (angle, rowNorm) => [
    center + angle / (Math.PI * 2),
    rowNorm,
  ];
}

/** UV cilíndrico com faixa vertical própria (a região da foto da peça). */
export function vRangeUv(base: TubeUvMapper, v0: number, v1: number): TubeUvMapper {
  return (angle, rowNorm) => {
    const [u] = base(angle, rowNorm);
    return [u, v0 + (v1 - v0) * rowNorm];
  };
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

interface NormalizedRing {
  y: number;
  rxLeft: number;
  rxRight: number;
  rzFront: number;
  rzBack: number;
  cx: number;
  cz: number;
  pFront: number;
  pBack: number;
}

function normalizeRing(ring: TubeRing): NormalizedRing {
  const rx = ring.rx ?? 0;
  const rz = ring.rz ?? 0;
  return {
    y: ring.y,
    rxLeft: ring.rxLeft ?? rx,
    rxRight: ring.rxRight ?? rx,
    rzFront: ring.rzFront ?? rz,
    rzBack: ring.rzBack ?? rz,
    cx: ring.cx ?? 0,
    cz: ring.cz ?? 0,
    pFront: ring.pFront ?? ring.p ?? 2,
    pBack: ring.pBack ?? ring.p ?? 2,
  };
}

function lerpRing(
  p0: NormalizedRing,
  p1: NormalizedRing,
  p2: NormalizedRing,
  p3: NormalizedRing,
  t: number
): NormalizedRing {
  const cr = (a: number, b: number, c: number, d: number) =>
    catmullRom(a, b, c, d, t);
  return {
    y: cr(p0.y, p1.y, p2.y, p3.y),
    rxLeft: cr(p0.rxLeft, p1.rxLeft, p2.rxLeft, p3.rxLeft),
    rxRight: cr(p0.rxRight, p1.rxRight, p2.rxRight, p3.rxRight),
    rzFront: cr(p0.rzFront, p1.rzFront, p2.rzFront, p3.rzFront),
    rzBack: cr(p0.rzBack, p1.rzBack, p2.rzBack, p3.rzBack),
    cx: cr(p0.cx, p1.cx, p2.cx, p3.cx),
    cz: cr(p0.cz, p1.cz, p2.cz, p3.cz),
    pFront: cr(p0.pFront, p1.pFront, p2.pFront, p3.pFront),
    pBack: cr(p0.pBack, p1.pBack, p2.pBack, p3.pBack),
  };
}

/**
 * Amostra os anéis de controle com Catmull-Rom para não ficarem facetados.
 * Cada sub-passo interpola entre os anéis vizinhos reais (p0..p3), então a
 * curva passa exatamente por cada anel de controle em t = 0.
 */
function sampleRings(rings: TubeRing[], stepsPerSegment = 4): NormalizedRing[] {
  const normalized = rings.map(normalizeRing);
  if (normalized.length < 2) return normalized;

  const samples: NormalizedRing[] = [];
  for (let index = 0; index < normalized.length - 1; index += 1) {
    const p0 = normalized[Math.max(0, index - 1)];
    const p1 = normalized[index];
    const p2 = normalized[index + 1];
    const p3 = normalized[Math.min(normalized.length - 1, index + 2)];
    const steps = index === normalized.length - 2 ? stepsPerSegment + 1 : stepsPerSegment;

    for (let step = 0; step < steps; step += 1) {
      const t = step / stepsPerSegment;
      samples.push(lerpRing(p0, p1, p2, p3, t));
    }
  }
  return samples;
}

export interface TubeGeometryOptions {
  thetaStart?: number;
  thetaLength?: number;
  /** Padrão: frente (+Z) em u = 0.5, layout do atlas do backend. */
  uv?: TubeUvMapper;
  capTop?: boolean;
  capBottom?: boolean;
}

/**
 * Superfície de revolução com seção superelíptica assimétrica, linha de centro
 * espacial e UVs mapeados para o atlas cilíndrico das fotos reais.
 *
 * Normalidades: a orientação dos triângulos é a mesma do gerador do corpo
 * (vista de fora, anti-horário), então as normais apontam para fora e a peça
 * renderiza com FrontSide sem efeitos de oco.
 */
export function buildTubeGeometry(
  rings: TubeRing[],
  radialSegments = 48,
  options: TubeGeometryOptions = {}
): THREE.BufferGeometry {
  const {
    thetaStart = 0,
    thetaLength = Math.PI * 2,
    uv = cylindricalUv,
    capTop = false,
    capBottom = false,
  } = options;

  const samples = sampleRings(rings);
  if (samples.length < 2) return new THREE.BufferGeometry();

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  samples.forEach((sample, row) => {
    const rowNorm = row / (samples.length - 1);
    for (let column = 0; column <= radialSegments; column += 1) {
      const angle = thetaStart + (column / radialSegments) * thetaLength;
      const sine = Math.sin(angle);
      const cosine = Math.cos(angle);
      // Lado por seno (como no corpo): +X usa rxLeft, −X usa rxRight.
      const rxSide = sine >= 0 ? sample.rxLeft : sample.rxRight;
      const rzSide = cosine >= 0 ? sample.rzFront : sample.rzBack;
      const pSide = cosine >= 0 ? sample.pFront : sample.pBack;
      const exponent = 2 / Math.max(0.5, pSide);

      positions.push(
        sample.cx + Math.sign(sine) * Math.pow(Math.abs(sine), exponent) * rxSide,
        sample.y,
        sample.cz + Math.sign(cosine) * Math.pow(Math.abs(cosine), exponent) * rzSide
      );
      const [u, v] = uv(angle, rowNorm);
      uvs.push(u, v);
    }
  });

  const stride = radialSegments + 1;
  for (let row = 0; row < samples.length - 1; row += 1) {
    for (let column = 0; column < radialSegments; column += 1) {
      const a = row * stride + column;
      const b = row * stride + column + 1;
      const c = (row + 1) * stride + column;
      const d = (row + 1) * stride + column + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const addCap = (row: number, atTop: boolean) => {
    const centerIndex = positions.length / 3;
    const sample = samples[row];
    positions.push(sample.cx, sample.y, sample.cz);
    uvs.push(0.5, atTop ? 1 : 0);
    for (let column = 0; column < radialSegments; column += 1) {
      const a = row * stride + column;
      const b = row * stride + column + 1;
      if (atTop) indices.push(centerIndex, b, a);
      else indices.push(centerIndex, a, b);
    }
  };
  if (capBottom) addCap(0, false);
  if (capTop) addCap(samples.length - 1, true);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
