import * as THREE from 'three';
import type { AvatarRig } from '@/lib/avatar';
import type { GarmentMeasurements } from '@/lib/types';
import {
  armSections,
  footSections,
  plantedFootY,
  legSections,
  sectionAtY,
  sliceSections,
  poseArmPoint,
  torsoSections,
  inflateSection,
  type BodySection,
} from './body-profile';
import {
  buildTubeGeometry,
  cylindricalUv,
  vRangeUv,
  centeredCylindricalUv,
  type TubeRing,
  type TubeUvMapper,
} from './tube-geometry';

/**
 * Construtores de malha de roupas derivados DAS MESMAS seções do corpo
 * (`body-profile`). Toda peça é a seção corporal inflada pela folga da
 * categoria: com folga ≥ 0 ela envolve o corpo por construção — o
 * atravessamento (peitoral, glúteos, coxa) deixa de ser possível, em vez de
 * ser evitado com números mágicos por peça.
 *
 * Convenções (as mesmas do avatar):
 * - Avatar encara +Z; ângulo 0 = frente, +X = u 0.75 no atlas do backend.
 * - Mangas/calçados/pernas são construídos NO ESPAÇO LOCAL do grupo do
 *   membro (mesmo transform do corpo), então são coaxiais por definição.
 *
 * Regiões UV (heurística honesta sobre as fotos do produto, documentada):
 * o atlas tem 4 slots — back (u≈0), left (0.25), front (0.5), right (0.75).
 * Casco usa o slot da frente inteiro; manga e perna usam sub-regiões da
 * frente e herdam laterais/costas pela volta cilíndrica completa.
 */

function toRing(section: BodySection): TubeRing {
  return {
    y: section.y,
    rxLeft: section.rxLeft,
    rxRight: section.rxRight,
    rzFront: section.rzFront,
    rzBack: section.rzBack,
    cz: section.cz,
    pFront: section.pFront,
    pBack: section.pBack,
  };
}

function toRings(sections: BodySection[], easeAt: (y: number) => number): TubeRing[] {
  return sections.map((section) => toRing(inflateSection(section, easeAt(section.y))));
}

/**
 * Frente (+Z) do casco em uma altura, já com a folga: gola, placket e lapela
 * seguem A SUPERFÍCIE DA PEÇA em cada altura, em vez de um z fixo que ficava
 * enterrado no peitoral (defeito C: carcela invisível).
 */
export function torsoFrontZ(rig: AvatarRig, y: number, ease: number): number {
  const section = sectionAtY(torsoSections(rig), y);
  return section.cz + section.rzFront + ease;
}

/**
 * Eixos do anel do casco em uma altura, já com a folga: a gola é um anel
 * elíptico no anel superior da peça (raio fixo circular flutuava fora da
 * abertura do ombro).
 */
export function torsoRingAxes(
  rig: AvatarRig,
  y: number,
  ease: number
): { rx: number; rz: number } {
  const section = sectionAtY(torsoSections(rig), y);
  return {
    rx: Math.max(section.rxLeft, section.rxRight) + ease,
    rz: (section.rzFront + section.rzBack) / 2 + ease,
  };
}

/** Raio máximo lateral da coxa (corpo) em uma altura mundial — 0 acima da coxa. */
function bodyLegOuterX(rig: AvatarRig, worldY: number): number {
  const sections = legSections(rig, true);
  const localY = worldY - rig.leg.hipY;
  // Acima do topo da coxa não há restrição de perna (o tronco já é mais largo).
  if (localY > sections[0].y) return 0;
  const section = sectionAtY(sections, localY);
  return rig.leg.x + Math.sin(rig.leg.rotationZ) * localY + Math.max(section.rxLeft, section.rxRight);
}

/* ------------------------------------------------------------------ */
/* Casco do torso: camiseta, camisa, polo, blusa, jaqueta, vestido     */
/* ------------------------------------------------------------------ */

export interface TorsoGarmentOptions {
  topY: number;
  bottomY: number;
  easeAt: (y: number) => number;
  /** Abertura frontal em radianos (jaquetas/blazers abertos). */
  openFront?: number;
  /** Faixa v da foto da peça ocupada por esta região (ex.: barra→gola). */
  vRange?: [number, number];
  uv?: TubeUvMapper;
  neckline?: { depth: number; pointed: boolean };
  underlayer?: BodySection[];
}

export function upperGarmentShape(rig: AvatarRig, measurements?: GarmentMeasurements | null) {
  const fit = measurements?.photo_fit;
  const topY = rig.shoulderY + rig.height * .017;
  const chestWidth = measurements?.chest_width_cm ? measurements.chest_width_cm / 100 : rig.chestR * 2 + .027;
  const length = measurements?.garment_length_cm ? measurements.garment_length_cm / 100
    : fit ? fit.length_to_width * chestWidth : topY - rig.pelvisY - .018;
  const bottomY = Math.max(rig.crotchY + rig.height * .02,
    topY - THREE.MathUtils.clamp(length, rig.height * .18, rig.height * .44));
  const body = torsoSections(rig);
  const halfChest = chestWidth / 2;
  const waist = measurements?.waist_width_cm ? measurements.waist_width_cm / 200
    : fit ? halfChest * fit.waist_to_chest : null;
  const hem = fit ? halfChest * fit.hem_to_chest : null;
  const radius = (y: number) => sectionAtY(body, y).rxLeft;
  const clearance = (target: number | null, y: number) =>
    target === null ? .014 : THREE.MathUtils.clamp(target - radius(y), .010, .065);
  const chestEase = clearance(halfChest, rig.chestY);
  const waistEase = clearance(waist, rig.waistY);
  const hemEase = clearance(hem, bottomY);
  function easeAt(y: number) {
    if (y < rig.waistY && bottomY < rig.waistY) {
      return THREE.MathUtils.lerp(hemEase, waistEase, (y - bottomY) / (rig.waistY - bottomY));
    }
    return THREE.MathUtils.lerp(waistEase, chestEase,
      THREE.MathUtils.smoothstep(y, rig.waistY, rig.chestY));
  }
  return { topY, bottomY, easeAt, neckline: {
    depth: fit && fit.neckline !== 'crew'
      ? THREE.MathUtils.clamp(fit.neck_depth * length, .032, rig.height * .081) : rig.height * .014,
    pointed: fit?.neckline === 'v',
  } };
}

export function buildTorsoGarmentGeometry(
  rig: AvatarRig,
  options: TorsoGarmentOptions
): THREE.BufferGeometry {
  const body = torsoSections(rig);
  let sections = sliceSections(body, options.bottomY, options.topY);
  const underlayer = options.underlayer;
  if (underlayer?.length) {
    const top = underlayer[underlayer.length - 1].y;
    const transition = .045;
    const heights = new Set(sections.map((section) => section.y));
    for (const y of [...underlayer.map((section) => section.y), top + transition]) {
      if (y > options.bottomY && y < options.topY) heights.add(y);
    }
    sections = [...heights].sort((a, b) => a - b).map((y) => {
      const base = sections.find((section) => section.y === y) ?? { ...sectionAtY(body, y), y };
      const layer = sectionAtY(underlayer, y);
      const fade = 1 - THREE.MathUtils.smoothstep(y, top, top + transition);
      const expand = (radius: number, target: number) => radius + fade * Math.max(0, target + .018 - radius);
      const outer = inflateSection(base, options.easeAt(y));
      return {
        ...base,
        rxLeft: base.rxLeft + expand(outer.rxLeft, layer.rxLeft) - outer.rxLeft,
        rxRight: base.rxRight + expand(outer.rxRight, layer.rxRight) - outer.rxRight,
        rzFront: base.rzFront + expand(outer.rzFront, layer.cz + layer.rzFront - base.cz) - outer.rzFront,
        rzBack: base.rzBack + expand(outer.rzBack, layer.rzBack - layer.cz + base.cz) - outer.rzBack,
      };
    });
  }
  const open = (options.openFront ?? 0) > 0;
  let uv = options.uv ?? cylindricalUv;
  if (options.vRange) uv = vRangeUv(uv, options.vRange[0], options.vRange[1]);
  const segments = 48;
  const geometry = buildTubeGeometry(toRings(sections, options.easeAt), segments, {
    thetaStart: open ? (options.openFront ?? 0) / 2 : 0,
    thetaLength: open ? Math.PI * 2 - (options.openFront ?? 0) : Math.PI * 2,
    uv,
  });
  const texCoords = geometry.getAttribute('uv');
  const vertices = geometry.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const height = (vertices.getY(i) - options.bottomY) / (options.topY - options.bottomY);
    const angle = (i % (segments + 1)) * Math.PI * 2 / segments;
    texCoords.setY(i, uv(angle, height)[1]);
  }
  if (!options.neckline || open) return geometry;
  const positions = geometry.getAttribute('position');
  const start = options.topY - (options.topY - rig.chestY) * .82;
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i);
    if (y < start) continue;
    const angle = (i % (segments + 1)) * Math.PI * 2 / segments;
    const frontal = Math.max(0, Math.cos(angle));
    const profile = options.neckline.pointed
      ? Math.max(0, 1 - Math.abs(Math.sin(angle)) * 1.52) * frontal
      : frontal ** 2.5;
    const newY = y - options.neckline.depth * profile * (y - start) / (options.topY - start);
    const before = inflateSection(sectionAtY(body, y), options.easeAt(y));
    const after = inflateSection(sectionAtY(body, newY), options.easeAt(newY));
    positions.setXYZ(i, positions.getX(i) * after.rxLeft / before.rxLeft, newY,
      after.cz + (positions.getZ(i) - before.cz) * after.rzFront / before.rzFront);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function buildNeckBinding(surface: THREE.BufferGeometry) {
  const vertices = surface.getAttribute('position');
  const end = vertices.count - 1;
  const points = Array.from({ length: 48 }, (_, i) => {
    const index = end - 48 + i;
    return new THREE.Vector3(vertices.getX(index), vertices.getY(index), vertices.getZ(index));
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true, 'centripetal'), 72, .0032, 8, true);
}

/* ------------------------------------------------------------------ */
/* Manga — coaxial com o braço do corpo (espaço local do grupo do braço)*/
/* ------------------------------------------------------------------ */

export interface SleeveOptions {
  side: -1 | 1;
  /**
   * Barra da manga em Y local do braço (0.025 − comprimento medida, como no
   * componente antigo — preserva o comprimento visual de cada categoria).
   * Limitada ao punho por baixo e ao topo do deltoide por cima.
   */
  cuffY: number;
  ease: number;
}

/**
 * Manga sobre as seções do braço: envolve o deltoide a partir do topo dele
 * (o braço estourava a manga porque ela começava abaixo e era fina) e fecha
 * a capa de ombro com anéis que migram para dentro do casco do torso — a
 * abertura final fica oculta dentro do tronco, sem tubo aberto no ombro.
 */
export function buildSleeveGeometry(rig: AvatarRig, options: SleeveOptions): THREE.BufferGeometry {
  const sections = armSections(rig);
  const wristY = sections.reduce((min, section) => Math.min(min, section.y), Infinity);
  const cuffY = Math.max(wristY, options.cuffY);
  const armRings = toRings(sliceSections(sections, cuffY, 0.04), () => options.ease);

  // Capa de ombro: no braço inclinado, +X local aponta para o corpo no
  // braço esquerdo e para fora no direito — daí o sinal por lado.
  const inward = -options.side;
  const rDelt = rig.arm.rUpper * 1.20 + options.ease * 0.65;
  const capRings: TubeRing[] = [
    { y: 0.048, rx: rDelt, rz: rDelt, cx: 0, cz: 0 },
    { y: 0.058, rx: rDelt * 0.82, rz: rDelt * 0.82, cx: inward * 0.012, cz: 0 },
    { y: 0.066, rx: rDelt * 0.58, rz: rDelt * 0.58, cx: inward * 0.028, cz: 0 },
    { y: 0.07, rx: rDelt * 0.34, rz: rDelt * 0.34, cx: inward * 0.042, cz: 0 },
  ];

  const geometry = buildTubeGeometry([...armRings, ...capRings], 36, { capTop: true });
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    geometry.getAttribute('uv').setY(i, THREE.MathUtils.clamp((y - cuffY) / (.07 - cuffY), 0, 1));
    const point = poseArmPoint(rig, options.side, x, y, positions.getZ(i));
    positions.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/* ------------------------------------------------------------------ */
/* Calça: cós/quadril (tronco) + pernas (espaço local da perna)        */
/* ------------------------------------------------------------------ */

export interface TrouserHipOptions {
  topY: number;
  bottomY: number;
  easeAt: (y: number) => number;
  /** Faixa v da foto (padrão calça: cintura→virilha). Bermuda/short recorta. */
  vRange?: [number, number];
}

/**
 * Seções do cós já infladas (mesma folga da geometria): as pernas as usam
 * como limite para nunca borbulharem além da silhueta do quadril, garantindo
 * que cós e pernas derivem do MESMO perfil — em vez de números independentes.
 */
export function buildTrouserHipSections(
  rig: AvatarRig,
  options: TrouserHipOptions
): BodySection[] {
  const leftLeg = legSections(rig, true);
  const rightLeg = legSections(rig, false);
  return sliceSections(torsoSections(rig), options.bottomY, options.topY).map(
    (section) => {
      const inflated = inflateSection(section, options.easeAt(section.y));
      // Abaixo do entrepernas a calça envolve TAMBÉM o topo das coxas: sem
      // isso o cós afinava até o tubo estreito da entrepernas e terminava
      // numa "bolsa" arredondada solta sobre as pernas (visto de perfil).
      // O envelope da perna entra pelo max das bordas — a base do cós passa
      // a coincidir com a superfície das pernas e o assento flui para elas.
      // Acima do entrepernas a perna já é limitada pela silhueta do cós
      // (buildTrouserLegGeometry), então a união seria um no-op.
      if (section.y > rig.leg.hipY + 0.035) {
        return inflated;
      }
      const legLocal = section.y - rig.leg.hipY;
      const legEnvelope = (sections: BodySection[]) =>
        inflateSection(sectionAtY(sections, legLocal), options.easeAt(section.y));
      const left = legEnvelope(leftLeg);
      const right = legEnvelope(rightLeg);
      const legOuter = (s: BodySection) =>
        rig.leg.x + Math.max(s.rxLeft, s.rxRight);
      return {
        y: section.y,
        rxLeft: Math.max(inflated.rxLeft, legOuter(left)),
        rxRight: Math.max(inflated.rxRight, legOuter(right)),
        rzFront: Math.max(
          inflated.cz + inflated.rzFront,
          left.cz + left.rzFront * 1.12,
          right.cz + right.rzFront * 1.12
        ),
        rzBack: Math.max(
          inflated.rzBack - inflated.cz,
          left.rzBack * 1.12 - left.cz,
          right.rzBack * 1.12 - right.cz
        ),
        cz: 0,
        pFront: inflated.pFront,
        pBack: inflated.pBack,
      };
    }
  );
}

/** Cós/calça sobre o tronco: quadril e glúteos cobertos pelas mesmas seções. */
export function buildTrouserHipGeometry(
  rig: AvatarRig,
  options: TrouserHipOptions
): THREE.BufferGeometry {
  // Foto da frente: região cintura→virilha (v 0.48..0.96).
  const [v0, v1] = options.vRange ?? [0.48, 0.96];
  return buildTubeGeometry(buildTrouserHipSections(rig, options).map(toRing), 48, {
    uv: vRangeUv(cylindricalUv, v0, v1),
  });
}

export interface TrouserLegOptions {
  side: -1 | 1;
  /** Topo no espaço local da perna (acima do topo do corpo = embutido no cós). */
  topLocalY: number;
  /** Base no espaço local da perna (negativo; negativo maior = mais comprida). */
  bottomLocalY: number;
  ease: number;
  /** Cós já inflado — limite para a perna não borbulhar além da silhueta. */
  hipSections: BodySection[];
  /** Faixa v da foto (padrão calça: virilha→barra). Bermuda/short recorta. */
  vRange?: [number, number];
}

export function buildTrouserLegGeometry(
  rig: AvatarRig,
  options: TrouserLegOptions
): THREE.BufferGeometry {
  const sections = legSections(rig, options.side === -1);
  const easeAt = (localY: number) => {
    // Folga chega a zero dentro do cós (topo), folga chega na coxa/joelho.
    if (localY <= 0) return options.ease;
    return options.ease * Math.max(0.3, 1 - (localY / 0.08) * 0.7);
  };
  const sliced = sliceSections(sections, options.bottomLocalY, options.topLocalY);
  const rings = sliced.map((section) => {
    const inflated = inflateSection(section, easeAt(section.y));
    // Onde a perna está dentro do cós, a borda externa não ultrapassa o cós.
    const worldY = rig.leg.hipY + section.y;
    if (worldY > rig.crotchY) {
      const hip = sectionAtY(options.hipSections, worldY);
      const limit = Math.max(section.rxLeft, section.rxRight, hip.rxLeft - rig.leg.x - 0.004);
      const maxR = Math.max(inflated.rxLeft, inflated.rxRight);
      if (maxR > limit) {
        const scale = limit / maxR;
        inflated.rxLeft *= scale;
        inflated.rxRight *= scale;
      }
    }
    return toRing(inflated);
  });
  // Foto da frente: cada perna usa a metade própria (−X ≈ 0.45, +X ≈ 0.55).
  const u = options.side === -1 ? 0.45 : 0.55;
  const [v0, v1] = options.vRange ?? [0.05, 0.55];
  return buildTubeGeometry(rings, 36, {
    uv: vRangeUv(centeredCylindricalUv(u), v0, v1),
  });
}

/* ------------------------------------------------------------------ */
/* Saia / saia de vestido: quadril + leque abaixo da virilha           */
/* ------------------------------------------------------------------ */

export interface SkirtOptions {
  topY: number;
  /** Altura do acabamento (ex.: joelho). */
  bottomY: number;
  ease: number;
  /** Raio máximo do acabamento em frações de hipsR. */
  flare: number;
  vRange: [number, number];
}

export function buildSkirtGeometry(rig: AvatarRig, options: SkirtOptions): THREE.BufferGeometry {
  const hipBottomY = rig.crotchY + 0.01;
  // Da virilha para cima: mesmas seções do tronco (quadril/glúteos cobertos).
  const hipSections = sliceSections(torsoSections(rig), hipBottomY, options.topY);
  const hipBottom = hipSections[0];
  const legEase = 0.016;

  // Anéis ASCENDENTES: acabamento (v 0) → leque → virilha → cintura (v 1).
  // Uma saia é um tubo único; o leque garante que as coxas nunca apareçam.
  const rings: TubeRing[] = [];
  const flareSteps = 6;
  for (let step = 0; step < flareSteps; step += 1) {
    const t = step / (flareSteps - 1); // 0 = acabamento, 1 = virilha
    const y = options.bottomY + (hipBottomY - options.bottomY) * t;
    const hemRx = rig.hipsR * options.flare + options.ease;
    const joinRx = hipBottom.rxLeft + options.ease;
    let rx = hemRx + (joinRx - hemRx) * Math.pow(t, 0.8);
    rx = Math.max(rx, bodyLegOuterX(rig, y) + legEase + 0.014);
    rings.push({ y, rx, rz: rx * 0.86, cz: hipBottom.cz * t, p: 2.2 });
  }
  for (const section of toRings(hipSections, () => options.ease)) rings.push(section);

  return buildTubeGeometry(rings, 48, {
    uv: vRangeUv(cylindricalUv, options.vRange[0], options.vRange[1]),
  });
}

/* ------------------------------------------------------------------ */
/* Calçado — espaço local da perna; envolve o pé do corpo + sola        */
/* ------------------------------------------------------------------ */

export interface ShoeOptions {
  side: -1 | 1;
  /** Adaptação de medidas: comprimento e largura do calçado. */
  lengthScale?: number;
  widthScale?: number;
  ease?: number;
  /** Bota: altura do cano acima do tornozelo (0 = sapato baixo). */
  bootShaft?: number;
}

export function buildFootwearGeometry(
  rig: AvatarRig,
  options: ShoeOptions
): { upper: THREE.BufferGeometry; sole: THREE.BufferGeometry } {
  const ease = options.ease ?? 0.012;
  const lengthScale = THREE.MathUtils.clamp(options.lengthScale ?? 1, 0.85, 1.3);
  const widthScale = THREE.MathUtils.clamp(options.widthScale ?? 1, 0.85, 1.25);

  // Pé do corpo adaptado às medidas do calçado (mesma anatomia, outra caixa).
  const foot = footSections(rig, options.side === -1).map((section) => ({
    ...section,
    rxLeft: section.rxLeft * widthScale,
    rxRight: section.rxRight * widthScale,
    rzFront: section.rzFront * lengthScale,
    rzBack: section.rzBack * lengthScale,
    cz: section.cz * lengthScale,
  }));

  const ankleY = foot[0].y;
  const sole = foot[foot.length - 1];
  const soleY = sole.y;

  // Upper: do bico (linha da sola) pelo dorso até o tornozelo (+ colarinho/cano).
  const upperRings = [...foot].reverse().map(section =>
    toRing(inflateSection({ ...section, y: Math.max(soleY + .004, section.y) }, ease)));
  if (options.bootShaft && options.bootShaft > 0) {
    const leg = legSections(rig, options.side === -1);
    const topY = Math.min(ankleY + options.bootShaft, leg[0].y - 0.01);
    for (const section of sliceSections(leg, ankleY + 0.001, topY)) {
      upperRings.push(toRing(inflateSection(section, ease * 1.2)));
    }
  } else {
    upperRings.push(toRing(inflateSection({ ...foot[0], y: ankleY + 0.03 }, ease)));
  }

  // Sola: lâmina de borracha abaixo da linha da sola, levemente mais larga,
  // com base no piso (mundo y ≈ 1 mm — encosta no chão).
  const soleRings: TubeRing[] = [
    toRing({ ...sole, y: soleY - 0.002, rxLeft: sole.rxLeft * 1.04, rxRight: sole.rxRight * 1.04, rzFront: sole.rzFront * 1.04, rzBack: sole.rzBack * 1.04 }),
    toRing({ ...sole, y: soleY + 0.004, rxLeft: sole.rxLeft * 1.06, rxRight: sole.rxRight * 1.06, rzFront: sole.rzFront * 1.06, rzBack: sole.rzBack * 1.06 }),
  ];

  const shoe = {
    upper: buildTubeGeometry(upperRings, 32, {
      uv: vRangeUv(cylindricalUv, 0.25, 0.85),
    }),
    sole: buildTubeGeometry(soleRings, 32, {
      capBottom: true,
      uv: vRangeUv(cylindricalUv, 0.2, 0.3),
    }),
  };
  for (const mesh of [shoe.upper, shoe.sole]) {
    const vertices = mesh.getAttribute('position');
    for (let i = 0; i < vertices.count; i++)
      vertices.setY(i, plantedFootY(rig, options.side, vertices.getX(i), vertices.getY(i)));
    mesh.computeVertexNormals();
  }
  return shoe;
}
