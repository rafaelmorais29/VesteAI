import { MathUtils } from 'three';
/**
 * Seções corporais anatômicas CANÔNICAS do VesteAI.
 *
 * Este módulo é a única fonte da verdade da forma do corpo: a malha do avatar
 * (`human-mesh-generator.ts`) e as malhas de roupa (`garment-geometry.ts`)
 * derivam das MESMAS seções. Uma roupa é a seção do corpo inflada pela folga
 * da categoria — com folga ≥ 0 ela envolve o corpo por construção, em vez de
 * disputar com ele (peitoral, glúteos e panturrilha atravessavam a roupa
 * porque cada malha tinha seu próprio perfil).
 *
 * Cada seção descreve a assimetria real: raios por lado (frente/costas e
 * esquerda/direita), deslocamento em Z (glúteos, peitoral, quadríceps) e
 * achatamento de superelipse por metade.
 */

import type { AvatarRig } from '@/lib/avatar';

export interface BodySection {
  y: number;
  rxLeft: number;
  rxRight: number;
  rzFront: number;
  rzBack: number;
  /** Deslocamento do centro da seção em Z (glúteos para trás, peitoral à frente). */
  cz: number;
  /** Exponente da superelipse: 2 = elipse; >2 = seção mais "quadrada". */
  pFront: number;
  pBack: number;
}

/**
 * Tronco: entrepernas → quadril/glúteos → cintura → tórax/peitoral →
 * ombros/trapézio → base do pescoço (11 seções, como no avatar).
 */
export function torsoSections(rig: AvatarRig): BodySection[] {
  const { height, shoulderHalf, chestR, waistR, hipsR, neckR } = rig;
  const { crotchY, pelvisY, waistY, chestY, shoulderY, neckBottom } = rig;
  const midTorsoY = waistY + (chestY - waistY) * 0.5;
  const upperChestY = chestY + (shoulderY - chestY) * 0.45;
  const feminine = rig.bodyShape === 'feminine';
  const athletic = rig.bodyType === 'athletic';
  const fuller = rig.bodyType === 'plus';
  const chestDepth = feminine ? 1.045 : athletic ? 1.02 : 0.96;
  const hipDepth = feminine || rig.bodyType === 'curvy' ? 0.98 : 0.92;

  return [
    {
      y: crotchY - height * 0.015,
      rxLeft: hipsR * 0.52,
      rxRight: hipsR * 0.52,
      rzFront: hipsR * 0.44,
      rzBack: hipsR * 0.48,
      cz: -hipsR * 0.05,
      pFront: 2.1,
      pBack: 2.2,
    },
    {
      y: crotchY + height * 0.015,
      rxLeft: hipsR * 0.88,
      rxRight: hipsR * 0.88,
      rzFront: hipsR * 0.62,
      rzBack: hipsR * 0.76 * hipDepth,
      cz: -hipsR * 0.12,
      pFront: 2.2,
      pBack: 2.5,
    },
    {
      y: pelvisY,
      rxLeft: hipsR * 0.99,
      rxRight: hipsR * 0.99,
      rzFront: hipsR * 0.72,
      rzBack: hipsR * 0.86 * hipDepth,
      cz: -hipsR * 0.12,
      pFront: 2.3,
      pBack: 2.6,
    },
    {
      y: pelvisY + (waistY - pelvisY) * 0.45,
      rxLeft: hipsR * 0.92,
      rxRight: hipsR * 0.92,
      rzFront: hipsR * 0.68,
      rzBack: hipsR * 0.76,
      cz: -hipsR * 0.08,
      pFront: 2.4,
      pBack: 2.4,
    },
    {
      y: waistY,
      rxLeft: waistR * 0.98,
      rxRight: waistR * 0.98,
      rzFront: waistR * (fuller ? 0.87 : 0.78),
      rzBack: waistR * 0.76,
      cz: -waistR * 0.04,
      pFront: 2.6,
      pBack: 2.3,
    },
    {
      y: midTorsoY,
      rxLeft: waistR + (chestR - waistR) * 0.39,
      rxRight: waistR + (chestR - waistR) * 0.39,
      rzFront: chestR * 0.81,
      rzBack: chestR * 0.74,
      cz: -chestR * 0.02,
      pFront: 2.35,
      pBack: 2.4,
    },
    {
      y: chestY,
      rxLeft: chestR * 0.99,
      rxRight: chestR * 0.99,
      rzFront: chestR * 0.92 * chestDepth,
      rzBack: chestR * 0.76,
      cz: chestR * 0.03,
      pFront: feminine ? 2.25 : 2.45,
      pBack: 2.5,
    },
    {
      y: upperChestY,
      rxLeft: Math.max(chestR * 1.06, shoulderHalf * 0.82),
      rxRight: Math.max(chestR * 1.06, shoulderHalf * 0.82),
      rzFront: chestR * 0.88 * (feminine ? 0.93 : chestDepth),
      rzBack: chestR * 0.72,
      cz: chestR * 0.01,
      pFront: 2.7,
      pBack: 2.6,
    },
    {
      y: shoulderY - height * 0.020,
      rxLeft: shoulderHalf * 0.99,
      rxRight: shoulderHalf * 0.99,
      rzFront: chestR * 0.76,
      rzBack: chestR * 0.68,
      cz: -chestR * 0.02,
      pFront: 2.6,
      pBack: 2.4,
    },
    {
      y: shoulderY + height * 0.006,
      rxLeft: shoulderHalf * 0.65,
      rxRight: shoulderHalf * 0.65,
      rzFront: neckR * 1.6,
      rzBack: neckR * 1.45,
      cz: -neckR * 0.04,
      pFront: 2.3,
      pBack: 2.2,
    },
    {
      y: neckBottom,
      rxLeft: neckR * 1.15,
      rxRight: neckR * 1.15,
      rzFront: neckR * 1.12,
      rzBack: neckR * 1.08,
      cz: -neckR * 0.03,
      pFront: 2.1,
      pBack: 2.1,
    },
  ];
}

/**
 * Braço (local ao grupo do braço; y = 0 na articulação, +0.04 topo do
 * deltoide): deltoide → bíceps/tríceps → cotovelo → antebraço → punho.
 * A mão (que é só do corpo) fica fora daqui.
 */
/** Round the top of the shoulder in world space for both skin and sleeves. */
export function shoulderDrop(rig: AvatarRig, side: -1 | 1, x: number, y: number): number {
  const sin = Math.sin(rig.arm.rotationZ);
  const cos = Math.cos(rig.arm.rotationZ);
  const worldX = side * rig.arm.x + cos * x - side * sin * y;
  const worldY = rig.arm.attachY + side * sin * x + cos * y;
  const roof = rig.shoulderY + rig.height * .013 - Math.max(0, Math.abs(worldX) - rig.neckR * 1.12) * .32;
  const overshoot = worldY - roof;
  if (rig.arm.rotationZ > 1) {
    const cap = Math.max(0, worldY - rig.shoulderY + rig.height*.012);
    return cap * .63 * (1-MathUtils.smoothstep(-y,0,rig.arm.rUpper*3));
  }
  return 0.72 * (overshoot + Math.hypot(overshoot, 0.007)) / 2;
}

/** Elbow flexion shared by the skin, sleeves, hand and wrist accessories. */
export function poseArmPoint(rig: AvatarRig, side: -1 | 1, x: number, y: number, z: number) {
  const below = Math.max(0, -y - rig.arm.upperLength);
  const bend = Math.min(1, below / (rig.arm.lowerLength * .22));
  const flex = (.16 + side * .025) * bend;
  const drop = shoulderDrop(rig, side, x, y);
  return {
    x: x - side * (Math.sin(rig.arm.rotationZ) * drop + .055 * below),
    y: y + below * (1 - Math.cos(flex)) + z * Math.sin(flex) - Math.cos(rig.arm.rotationZ) * drop,
    z: z * Math.cos(flex) + below * Math.sin(flex),
  };
}

export function armSections(rig: AvatarRig): BodySection[] {
  const { arm } = rig;
  const { upperLength: upperL, lowerLength: lowerL } = arm;
  const rU = arm.rUpper;
  const rE = arm.rElbow;
  const rF = arm.rForearm;
  const rW = arm.rWrist;

  return [
    {
      y: 0.04,
      rxLeft: rU * 1.25,
      rxRight: rU * 1.22,
      rzFront: rU * 1.18,
      rzBack: rU * 1.16,
      cz: 0,
      pFront: 2.3,
      pBack: 2.3,
    },
    {
      y: -upperL * 0.16,
      rxLeft: rU * 1.18,
      rxRight: rU * 1.16,
      rzFront: rU * 1.14,
      rzBack: rU * 1.12,
      cz: 0,
      pFront: 2.3,
      pBack: 2.2,
    },
    {
      y: -upperL * 0.38,
      rxLeft: rU * 1.05,
      rxRight: rU * 1.04,
      rzFront: rU * 1.1,
      rzBack: rU * 1.04,
      cz: rU * 0.04,
      pFront: 2.2,
      pBack: 2.2,
    },
    {
      y: -upperL * 0.65,
      rxLeft: rU * 0.98,
      rxRight: rU * 0.96,
      rzFront: rU * 1.06,
      rzBack: rU * 1.02,
      cz: rU * 0.03,
      pFront: 2.2,
      pBack: 2.1,
    },
    {
      y: -upperL * 0.9,
      rxLeft: rE * 1.06,
      rxRight: rE * 1.04,
      rzFront: rE * 0.96,
      rzBack: rE * 1.08,
      cz: -rE * 0.04,
      pFront: 2.1,
      pBack: 2.4,
    },
    {
      y: -upperL,
      rxLeft: rE * 1.02,
      rxRight: rE * 1.02,
      rzFront: rE * 0.94,
      rzBack: rE * 1.14,
      cz: -rE * 0.06,
      pFront: 2.1,
      pBack: 2.5,
    },
    {
      y: -upperL - lowerL * 0.22,
      rxLeft: rF * 1.08,
      rxRight: rF * 1.04,
      rzFront: rF * 0.98,
      rzBack: rF * 0.96,
      cz: 0,
      pFront: 2.3,
      pBack: 2.2,
    },
    {
      y: -upperL - lowerL * 0.55,
      rxLeft: rF * 0.88,
      rxRight: rF * 0.86,
      rzFront: rF * 0.82,
      rzBack: rF * 0.82,
      cz: 0,
      pFront: 2.3,
      pBack: 2.2,
    },
    {
      y: -(upperL + lowerL),
      rxLeft: rW * 1.04,
      rxRight: rW * 1.02,
      rzFront: rW * 0.85,
      rzBack: rW * 0.84,
      cz: 0,
      pFront: 2.4,
      pBack: 2.3,
    },
  ];
}

/**
 * Perna (local ao grupo da perna; y = 0 na articulação do quadril):
 * raiz da coxa → quadríceps → joelho/patela → panturrilha → tornozelo.
 */
export function legSections(rig: AvatarRig, isLeft: boolean): BodySection[] {
  const { leg } = rig;
  const { thighLength: thighL, calfLength: calfL } = leg;
  const rT = leg.rThigh;
  const rK = leg.rKnee;
  const rC = leg.rCalf;
  const rA = leg.rAnkle;

  return [
    {
      y: 0.05,
      rxLeft: rT * 1.08,
      rxRight: rT * 1.06,
      rzFront: rT * 1.04,
      rzBack: rT * 1.06,
      cz: 0,
      pFront: 2.3,
      pBack: 2.3,
    },
    {
      y: -thighL * 0.2,
      rxLeft: rT * 1.02,
      rxRight: rT * 1.01,
      rzFront: rT * 1.04,
      rzBack: rT * 1.10,
      cz: -rT * 0.19,
      pFront: 2.3,
      pBack: 2.2,
    },
    {
      y: -thighL * 0.5,
      rxLeft: rT * 0.94,
      rxRight: rT * 0.93,
      rzFront: rT * 0.98,
      rzBack: rT * 0.96,
      cz: -rT * 0.02,
      pFront: 2.3,
      pBack: 2.2,
    },
    {
      y: -thighL * 0.82,
      rxLeft: rK + (rT - rK) * .28,
      rxRight: rK + (rT - rK) * .25,
      rzFront: rK * 1.08,
      rzBack: rK * 0.98,
      cz: rK * 0.04,
      pFront: 2.4,
      pBack: 2.2,
    },
    {
      y: -thighL,
      rxLeft: rK * 1.02,
      rxRight: rK * 1.01,
      rzFront: rK * 1.12,
      rzBack: rK * 0.94,
      cz: rK * 0.05,
      pFront: 2.6,
      pBack: 2.1,
    },
    {
      y: -thighL - calfL * 0.12,
      rxLeft: rC * 0.96,
      rxRight: rC * 0.94,
      rzFront: rC * 0.94,
      rzBack: rC * 0.98,
      cz: rC * 0.01,
      pFront: 2.4,
      pBack: 2.2,
    },
    {
      y: -thighL - calfL * 0.32,
      rxLeft: rC * 1.02,
      rxRight: rC * 1.0,
      rzFront: rC * 0.88,
      rzBack: rC * 1.16,
      cz: -rC * 0.12,
      pFront: 2.3,
      pBack: 2.4,
    },
    {
      y: -thighL - calfL * 0.62,
      rxLeft: rC * 0.82,
      rxRight: rC * 0.8,
      rzFront: rC * 0.74,
      rzBack: rC * 0.88,
      cz: -rC * 0.08,
      pFront: 2.3,
      pBack: 2.3,
    },
    {
      y: -thighL - calfL * 0.88,
      rxLeft: rA * 1.04,
      rxRight: rA * 1.02,
      rzFront: rA * 0.88,
      rzBack: rA * 0.94,
      cz: -rA * 0.04,
      pFront: 2.3,
      pBack: 2.3,
    },
    {
      y: -(thighL + calfL),
      rxLeft: isLeft ? rA * 1.15 : rA * 1.08,
      rxRight: isLeft ? rA * 1.08 : rA * 1.15,
      rzFront: rA * 0.96,
      rzBack: rA * 1.06,
      cz: 0,
      pFront: 2.4,
      pBack: 2.4,
    },
  ];
}

/**
 * Pé (continuação da perna a partir do tornozelo): calcanhar, arco e sola.
 * Compartilhado com o calçado, que envolve estas seções com folga.
 */
export function footSections(rig: AvatarRig, isLeft: boolean): BodySection[] {
  const { leg } = rig;
  const ankleLocal = -(leg.thighLength + leg.calfLength);
  const soleLocal = 0.003 - leg.hipY;
  const footHeight = Math.abs(ankleLocal - soleLocal);
  const rA = leg.rAnkle;
  const footL = leg.footLength;

  const ankle = legSections(rig, isLeft).at(-1)!;
  const halfWidth = Math.min(footL * .22, Math.max(footL * .165, rA * 1.32));
  // height above sole, half-width, front and rear extents as fractions of length.
  // Roll the plantar edge inward on the last ring so the heel meets the floor softly.
  const levels = [[.78,.70,.23,.16],[.53,.82,.38,.195],[.34,.91,.55,.21],
    [.20,1,.72,.22],[.115,1,.79,.218],[.045,.96,.78,.20],[0,.85,.74,.17]];
  return [ankle, ...levels.map(([h,w,front,back]) => {
    const cz = (front - back) * footL / 2;
    const rz = (front + back) * footL / 2;
    return { y: soleLocal + footHeight*h, rxLeft: halfWidth*w, rxRight: halfWidth*w,
      rzFront: rz, rzBack: rz, cz, pFront: 3.35, pBack: 2.0 };
  })];
}

/** Level the plantar surface in world coordinates while retaining the leg angle above the ankle. */
export function plantedFootY(rig: AvatarRig, side: -1 | 1, x: number, y: number) {
  const angle = -side * rig.leg.rotationZ;
  const ankle = -(rig.leg.thighLength + rig.leg.calfLength);
  const blend = 1 - Math.max(0, Math.min(1, (y - ankle + rig.height * .035) / (rig.height * .035)));
  return y + blend * ((y - Math.sin(angle) * x) / Math.cos(angle) - y);

}

/** Interpola linearmente todos os campos de uma seção (para extremos exatos). */
export function lerpSection(a: BodySection, b: BodySection, t: number): BodySection {
  const mix = (x: number, y: number) => x + (y - x) * t;
  return {
    y: mix(a.y, b.y),
    rxLeft: mix(a.rxLeft, b.rxLeft),
    rxRight: mix(a.rxRight, b.rxRight),
    rzFront: mix(a.rzFront, b.rzFront),
    rzBack: mix(a.rzBack, b.rzBack),
    cz: mix(a.cz, b.cz),
    pFront: mix(a.pFront, b.pFront),
    pBack: mix(a.pBack, b.pBack),
  };
}

/**
 * Seções de um intervalo vertical, com extremos interpolados para bater
 * exatamente em `bottomY`/`topY` (barra e gola onde a peça precisa).
 * Sempre devolve ao menos dois anéis, com os extremos exatos do intervalo.
 */
export function sliceSections(
  sections: BodySection[],
  bottomY: number,
  topY: number
): BodySection[] {
  const sorted = [...sections].sort((a, b) => a.y - b.y);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  const at = (y: number): BodySection => {
    if (y <= first.y + 1e-9) return { ...first, y };
    if (y >= last.y - 1e-9) return { ...last, y };
    const below = [...sorted].reverse().find((section) => section.y < y);
    const above = sorted.find((section) => section.y > y);
    if (!below || !above) return { ...first, y };
    const t = (y - below.y) / (above.y - below.y);
    return lerpSection(below, above, t);
  };

  const middle = sorted.filter(
    (section) => section.y > bottomY + 1e-6 && section.y < topY - 1e-6
  );
  if (topY <= bottomY) return [at(bottomY), at(bottomY + 1e-3)];
  return [at(bottomY), ...middle, at(topY)];
}

/**
 * Interpola a seção mais próxima de uma altura (para limitar raios de peças
 * filhas pela silhueta do cós, por exemplo).
 */
export function sectionAtY(sections: BodySection[], y: number): BodySection {
  const sorted = [...sections].sort((a, b) => a.y - b.y);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (y <= first.y) return first;
  if (y >= last.y) return last;
  const exact = sorted.find((section) => section.y === y);
  if (exact) return exact;
  const below = [...sorted].reverse().find((section) => section.y < y);
  const above = sorted.find((section) => section.y > y);
  if (!below || !above) return first;
  return lerpSection(below, above, (y - below.y) / (above.y - below.y));
}

/**
 * Inflação de seção para roupa: os raios crescem pela folga da categoria e o
 * deslocamento/anatomia são preservados. Com folga ≥ 0 a seção da roupa
 * ENVELOPA a do corpo em todos os ângulos (superelipse com o mesmo expoente e
 * raios maiores é estritamente maior) — atravessamento estruturalmente
 * impossível, em vez de uma corrida de números mágicos.
 */
export function inflateSection(section: BodySection, ease: number): BodySection {
  const eased = Math.max(0, ease);
  return {
    ...section,
    rxLeft: section.rxLeft + eased,
    rxRight: section.rxRight + eased,
    rzFront: section.rzFront + eased,
    rzBack: section.rzBack + eased,
  };
}
