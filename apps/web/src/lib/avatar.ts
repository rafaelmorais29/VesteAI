/**
 * Avatar paramétrico do VesteAI.
 *
 * O avatar NÃO é uma reconstrução fotorrealista do corpo do usuário: é um
 * manequim tridimensional gerado a partir de medidas antropométricas
 * informadas (ou estimadas). As circunferências viram seções elípticas e as
 * alturas viram pontos de articulação, de modo que o manequim muda de silhueta
 * quando as medidas mudam.
 *
 * Todos os cálculos usam centímetros na entrada e metros na cena 3D.
 */

import type { TubeRing } from '@/components/avatar/tube-geometry';

export type AvatarBodyType = 'slim' | 'average' | 'athletic' | 'curvy' | 'plus';
export type AvatarBodyShape = 'neutral' | 'masculine' | 'feminine';
export type AvatarAppearance = {
  hair: 'none' | 'short' | 'swept' | 'tied' | 'photo';
  hair_color: string;
  eye_color: string;
};

const DEFAULT_APPEARANCE: AvatarAppearance = { hair: 'short', hair_color: '#30221C', eye_color: '#62432D' };
export const DEFAULT_FACE_SHAPE = {
  faceHeight: 1.29,
  jawWidth: 0.81,
  chinWidth: 0.48,
  eyeSpacing: 0.44,
  eyeWidth: 0.21,
  eyeHeight: 0.41,
  noseWidth: 0.24,
  noseHeight: 0.63,
  noseDepth: 0.10,
  mouthWidth: 0.39,
  mouthHeight: 0.80,
  lipFullness: 0.07,
};

export type FaceShape = typeof DEFAULT_FACE_SHAPE;

export interface AvatarProfile {
  id: string;
  user_id: string;
  name: string;
  is_default: boolean;
  base_model_id: string;
  body_shape?: AvatarBodyShape;
  body_type: AvatarBodyType;
  height_cm: number;
  weight_kg: number;
  shoulders_cm: number | null;
  chest_cm: number | null;
  waist_cm: number | null;
  hips_cm: number | null;
  arm_length_cm: number | null;
  leg_length_cm: number | null;
  bicep_cm: number | null;
  thigh_cm: number | null;
  calf_cm: number | null;
  /** Linha do entrepernas como % da altura (proporção tronco × pernas). */
  leg_proportion: number | null;
  neck_cm: number | null;
  skin_tone: string;
  appearance?: AvatarAppearance | null;
  created_at: string;
  updated_at: string;
  face_photo_url?: string | null;
  face_texture_url?: string | null;
  face_metrics?: FaceMetrics | null;
}

/** Proporções do rosto derivadas da foto facial (blend do crânio). */
export type PortraitHair = { kind: 'bare' } | {
  kind: 'measured'; color: string; width: number; bounds: [number, number, number, number];
  rows: [number, string][][];
};

export interface FaceMetrics {
  model_version?: number;
  shape?: FaceShape;
  skin_tone?: string;
  surface?: number[];
  material_revision?: string;
  hair?: PortraitHair | null;
}

export interface AvatarDraft {
  name: string;
  body_type: AvatarBodyType;
  body_shape: AvatarBodyShape;
  height_cm: number;
  weight_kg: number;
  shoulders_cm: number;
  chest_cm: number;
  waist_cm: number;
  hips_cm: number;
  arm_length_cm: number;
  leg_length_cm: number;
  bicep_cm: number;
  thigh_cm: number;
  calf_cm: number;
  leg_proportion: number;
  neck_cm: number;
  skin_tone: string;
  appearance: AvatarAppearance;
  face_photo_url?: string | null;
  face_texture_url?: string | null;
  face_metrics?: FaceMetrics | null;
}

export const DEFAULT_AVATAR: AvatarDraft = {
  name: 'Meu avatar',
  body_type: 'average',
  body_shape: 'masculine',
  height_cm: 172,
  weight_kg: 70,
  shoulders_cm: 45,
  chest_cm: 94,
  waist_cm: 78,
  hips_cm: 97,
  arm_length_cm: 59,
  leg_length_cm: 80,
  bicep_cm: 31,
  thigh_cm: 56,
  calf_cm: 37,
  leg_proportion: 46.5,
  neck_cm: 38,
  skin_tone: '#d8ad90',
  appearance: DEFAULT_APPEARANCE,
  face_photo_url: null,
  face_texture_url: null,
  face_metrics: null,
};

export const SKIN_TONES = [
  { value: '#e8e8e8', label: 'Estúdio neutro' },
  { value: '#e7e2db', label: 'Manequim claro' },
  { value: '#cfc9c1', label: 'Manequim cinza' },
  { value: '#f2d3b6', label: 'Muito clara' },
  { value: '#e8c5a0', label: 'Clara' },
  { value: '#d8a97a', label: 'Média' },
  { value: '#c98d63', label: 'Morena' },
  { value: '#a86a44', label: 'Parda' },
  { value: '#7a4a2e', label: 'Negra' },
  { value: '#54331f', label: 'Negra retinta' },
];

export const BODY_TYPES: Array<{ value: AvatarBodyType; label: string; hint: string }> = [
  { value: 'slim', label: 'Esguia', hint: 'Ombros e quadril estreitos' },
  { value: 'average', label: 'Média', hint: 'Proporções equilibradas' },
  { value: 'athletic', label: 'Atlética', hint: 'Ombros largos, cintura marcada' },
  { value: 'curvy', label: 'Curvilínea', hint: 'Cintura fina, quadril amplo' },
  { value: 'plus', label: 'Plus size', hint: 'Volume distribuído' },
];

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Estimativa antropométrica a partir de altura, peso e tipo de corpo.
 * É uma aproximação para pré-preencher o formulário — não substitui uma
 * medição real com fita métrica, e a interface diz isso ao usuário.
 */
export function estimateFromHeightWeight(
  heightCm: number,
  weightKg: number,
  bodyType: AvatarBodyType,
  bodyShape: AvatarBodyShape = 'neutral'
): Pick<
  AvatarDraft,
  | 'shoulders_cm'
  | 'chest_cm'
  | 'waist_cm'
  | 'hips_cm'
  | 'arm_length_cm'
  | 'leg_length_cm'
  | 'bicep_cm'
  | 'thigh_cm'
  | 'calf_cm'
  | 'leg_proportion'
  | 'neck_cm'
> {
  const height = clamp(heightCm, 100, 250);
  const bmi = weightKg / Math.pow(height / 100, 2);
  const delta = bmi - 22;

  const factors: Record<
    AvatarBodyType,
    { chest: number; waist: number; hips: number; shoulder: number }
  > = {
    slim: { chest: 0.96, waist: 0.91, hips: 0.95, shoulder: 0.97 },
    average: { chest: 1, waist: 1, hips: 1, shoulder: 1 },
    athletic: { chest: 1.06, waist: 0.93, hips: 1.01, shoulder: 1.08 },
    curvy: { chest: 1.04, waist: 0.89, hips: 1.13, shoulder: 1 },
    plus: { chest: 1.09, waist: 1.17, hips: 1.15, shoulder: 1.04 },
  };
  const factor = factors[bodyType];

  const feminine = bodyShape === 'feminine';
  const masculine = bodyShape === 'masculine';
  const chest = (height * (masculine ? 0.56 : feminine ? 0.535 : 0.54) + delta * 1.7) * factor.chest;
  const waist = (height * (feminine ? 0.405 : 0.44) + delta * 3.1) * factor.waist;
  const hips = (height * (feminine ? 0.59 : masculine ? 0.54 : 0.55) + delta * 2.5) * factor.hips;
  const shoulders = (height * (feminine ? 0.23 : masculine ? 0.265 : 0.26) + delta * 0.5) * factor.shoulder;
  const neck = height * (feminine ? 0.19 : 0.215) + delta * 0.4;

  const legLength = clamp(height * (feminine ? 0.48 : 0.465), 55, 105);
  const thigh = clamp(hips / 1.72, 38, 90);

  return {
    shoulders_cm: Math.round(clamp(shoulders, 32, 62)),
    chest_cm: Math.round(clamp(chest, 66, 150)),
    waist_cm: Math.round(clamp(waist, 52, 150)),
    hips_cm: Math.round(clamp(hips, 70, 160)),
    arm_length_cm: Math.round(clamp(height * 0.345, 44, 82)),
    leg_length_cm: Math.round(legLength),
    bicep_cm: Math.round(clamp(chest / 3.1, 22, 52)),
    thigh_cm: Math.round(thigh),
    // Panturrilha ≈ 68% da coxa; proporção das pernas = entrepernas ÷ altura.
    calf_cm: Math.round(clamp(thigh * 0.68, 24, 58)),
    leg_proportion: round1(clamp((legLength / height) * 100, 42, 58)),
    neck_cm: Math.round(clamp(neck, 28, 50)),
  };
}

export function profileToDraft(profile: AvatarProfile): AvatarDraft {
  const bodyShape = profile.body_shape ?? 'neutral';
  const fallback = estimateFromHeightWeight(
    profile.height_cm,
    profile.weight_kg,
    profile.body_type,
    bodyShape
  );
  return {
    name: profile.name,
    body_type: profile.body_type,
    body_shape: bodyShape,
    height_cm: profile.height_cm,
    weight_kg: profile.weight_kg,
    shoulders_cm: Math.round(profile.shoulders_cm ?? fallback.shoulders_cm),
    chest_cm: Math.round(profile.chest_cm ?? fallback.chest_cm),
    waist_cm: Math.round(profile.waist_cm ?? fallback.waist_cm),
    hips_cm: Math.round(profile.hips_cm ?? fallback.hips_cm),
    arm_length_cm: Math.round(profile.arm_length_cm ?? fallback.arm_length_cm),
    leg_length_cm: Math.round(profile.leg_length_cm ?? fallback.leg_length_cm),
    bicep_cm: Math.round(profile.bicep_cm ?? fallback.bicep_cm),
    thigh_cm: Math.round(profile.thigh_cm ?? fallback.thigh_cm),
    // Perfis salvos antes da Tarefa 2 não têm panturrilha/proporção: a
    // estimativa assume os mesmos números de antes, então a silhueta não muda.
    calf_cm: Math.round(profile.calf_cm ?? fallback.calf_cm),
    leg_proportion: profile.leg_proportion ?? fallback.leg_proportion,
    neck_cm: Math.round(profile.neck_cm ?? fallback.neck_cm),
    skin_tone: profile.skin_tone && (profile.skin_tone.toLowerCase() !== '#e8e8e8' || profile.appearance)
      ? profile.skin_tone : DEFAULT_AVATAR.skin_tone,
    appearance: profile.appearance ?? { ...DEFAULT_APPEARANCE, hair: bodyShape === 'feminine' ? 'tied' : 'short' },
    face_photo_url: profile.face_photo_url ?? null,
    face_texture_url: profile.face_texture_url ?? null,
    face_metrics: profile.face_metrics ?? null,
  };
}

export interface TorsoRing {
  y: number;
  rx: number;
  rz: number;
  /** Fator de profundidade usado por roupas que acompanham a seção do torso. */
  depth: number;
  /** Deslocamento da seção no eixo Z (ex.: glúteos projetados para trás). */
  cz?: number;
  /** Superelipse: 2 = elipse; >2 = frente/costas mais achatados (caixa torácica). */
  p?: number;
}

export interface AvatarRig {
  height: number;
  skinTone: string;
  appearance: AvatarAppearance;
  bmi: number;
  bodyShape: AvatarBodyShape;
  bodyType: AvatarBodyType;

  /** Proporções e relevo do rosto medidos no retrato. */
  faceShape: FaceShape | null;
  faceSurface: number[] | null;
  portraitHair?: PortraitHair | null;
  faceMaterial?: string | null;

  headR: number;
  headY: number;
  neckR: number;
  neckBottom: number;
  neckTop: number;

  shoulderY: number;
  shoulderHalf: number;
  chestY: number;
  waistY: number;
  pelvisY: number;
  crotchY: number;
  kneeY: number;
  ankleY: number;

  chestR: number;
  waistR: number;
  hipsR: number;

  torsoRings: TorsoRing[];

  arm: {
    x: number;
    attachY: number;
    upperLength: number;
    lowerLength: number;
    rUpper: number;
    rElbow: number;
    /** Raio máximo do antebraço (logo abaixo do cotovelo). */
    rForearm: number;
    rWrist: number;
    /** Comprimento punho→ponta dos dedos. */
    handLength: number;
    rotationZ: number;
  };

  leg: {
    x: number;
    hipY: number;
    thighLength: number;
    calfLength: number;
    rThigh: number;
    rKnee: number;
    rCalf: number;
    rAnkle: number;
    footLength: number;
    rotationZ: number;
  };

  /**
   * Malha do tronco estendida: cintura→ombros→pescoço→cabeça em um único
   * tubo (sem cabeça de esfera solta). As roupas continuam usando
   * `torsoRings` — este array é só para o corpo.
   */
  bodyRings: TubeRing[];
}

/**
 * Converte as medidas em um "esqueleto" de medidas da cena.
 * Circunferência -> raio por r = C / 2π; a profundidade (eixo Z) é menor que a
 * largura (eixo X) porque o corpo humano não é cilíndrico.
 */
export function faceAssetPath(avatarId: string): string {
  return `/users/me/avatars/${avatarId}/face-assets/original`;
}

export function toRig(draft: AvatarDraft): AvatarRig {
  const height = clamp(draft.height_cm, 100, 250) / 100;
  const bodyRadius = (circumference: number, minRatio: number, maxRatio: number) =>
    clamp(circumference / (2 * Math.PI * 100), height * minRatio, height * maxRatio);
  const chestR = bodyRadius(draft.chest_cm, 0.055, 0.16);
  const waistR = bodyRadius(draft.waist_cm, 0.045, 0.15);
  const hipsR = bodyRadius(draft.hips_cm, 0.06, 0.16);

  const headR = height * (draft.body_shape === 'feminine' ? 0.061 : 0.063);
  const headHalfHeight = headR * 1.25;
  const headY = height - headHalfHeight;
  const neckR = bodyRadius(draft.neck_cm, 0.024, 0.057);
  // Pescoço visível entre a mandíbula e a clavícula (o comprimento antigo
  // deixava a cabeça praticamente apoiada nos ombros).
  const neckLength = height * 0.029;

  // O pescoço nasce abaixo da cabeça e entra nela: sem essa sobreposição o
  // manequim parece ter a cabeça flutuando.
  const neckTop = headY - headHalfHeight + height * 0.012;
  const neckBottom = neckTop - neckLength;
  const shoulderY = neckBottom - height * 0.018;

  const shoulderHalf = clamp(draft.shoulders_cm / 200, height * 0.085, height * 0.18);

  // Proporção tronco × pernas: a linha do entrepernas como % da altura
  // (draft.leg_proportion). Os dois campos são mantidos sincronizados na tela,
  // e o fallback por comprimento cobre rascunhos antigos.
  const legProportion = clamp(draft.leg_proportion, 42, 58) / 100;
  const crotchY = clamp(
    height * legProportion,
    height * 0.36,
    height * 0.55
  );
  const hipJointY = clamp(crotchY + height * 0.055, height * 0.44, height * 0.56);
  const pelvisY = hipJointY + height * 0.012;
  const waistY = Math.min(
    pelvisY + (shoulderY - pelvisY) * 0.42,
    height * 0.66
  );
  // Os anéis do tronco são distribuídos em frações da distância cintura→ombro.
  // Com deslocamentos absolutos eles podiam ficar fora de ordem (e a malha
  // dobrava em uma faixa horizontal na cintura).
  const torsoSpan = shoulderY - waistY;
  const chestY = waistY + torsoSpan * 0.3;
  const upperChestY = waistY + torsoSpan * 0.62;

  const armLength = clamp(draft.arm_length_cm / 100, height * 0.28, height * 0.46);
  const upperLength = armLength * 0.52;
  const lowerLength = armLength * 0.48;
  const rUpper = bodyRadius(draft.bicep_cm, 0.018, 0.062);

  const thighR = bodyRadius(draft.thigh_cm, 0.034, 0.096);
  // Panturrilha medida (Tarefa 2); sem medida, deriva da coxa como antes.
  const calfR = bodyRadius(draft.calf_cm, 0.024, 0.065);
  const kneeY = Math.min(crotchY * 0.62, height * 0.3);
  const ankleY = height * 0.055;
  const thighLength = Math.max(0.12, hipJointY - kneeY);
  const calfLength = Math.max(0.12, kneeY - ankleY);

  const torsoRings: TorsoRing[] = [
    { y: crotchY - 0.01, rx: hipsR * 0.6, rz: hipsR * 0.52, depth: 0.85 },
    // Seções pélvicas deslocadas para trás: o corpo ganha glúteos sem peça
    // extra solta. As roupas usam só rx/rz (torsoAt) e seguem centradas.
    { y: pelvisY - height * 0.035, rx: hipsR * 0.93, rz: hipsR * 0.75, cz: -hipsR * 0.16, depth: 0.8 },
    { y: pelvisY + height * 0.005, rx: hipsR, rz: hipsR * 0.8, cz: -hipsR * 0.14, depth: 0.78 },
    { y: pelvisY + height * 0.05, rx: hipsR * 0.94, rz: hipsR * 0.75, cz: -hipsR * 0.08, depth: 0.8 },
    { y: waistY, rx: waistR, rz: waistR * 0.75, depth: 0.75, p: 2.3 },
    { y: chestY, rx: chestR * 0.99, rz: chestR * 0.74, depth: 0.73, p: 2.6 },
    { y: upperChestY, rx: Math.max(chestR, shoulderHalf * 0.8), rz: chestR * 0.74, depth: 0.72, p: 2.6 },
    { y: shoulderY - height * 0.02, rx: shoulderHalf * 0.99, rz: chestR * 0.66, depth: 0.7, p: 2.4 },
    { y: shoulderY + height * 0.008, rx: shoulderHalf * 0.62, rz: chestR * 0.52, depth: 0.78 },
    { y: shoulderY + height * 0.026, rx: neckR * 1.5, rz: neckR * 1.35, depth: 0.9 },
    { y: neckBottom + height * 0.012, rx: neckR, rz: neckR * 0.96, depth: 0.96 },
  ];

  /**
   * Malha do corpo: o mesmo tronco acima, mais pescoço e cabeça em um único
   * tubo contínuo. A cabeça não é uma esfera solta — as seções descrevem
   * maxilar, maçãs do rosto e crânio com a face levemente projetada (+Z).
   * Uma única superfície fechada, sem emendas entre partes.
   */
  const bodyRings: TubeRing[] = [
    ...torsoRings.map(({ y, rx, rz, cz, p }) => ({ y, rx, rz, cx: 0, cz: cz ?? 0, p: p ?? 2 })),
    // Pescoço subindo até entrar na base do crânio.
    { y: neckBottom + neckLength * 0.4, rx: neckR * 0.97, rz: neckR * 0.94, cz: -headR * 0.04 },
    { y: neckTop, rx: neckR * 0.95, rz: neckR * 0.94, cz: -headR * 0.04 },
    // Mandíbula/queixo (projeta para a frente).
    {
      y: headY - headHalfHeight * 0.72,
      rx: headR * 0.6,
      rz: headR * 0.64,
      cz: headR * 0.16,
      p: 2.4,
    },
    {
      y: headY - headR * 0.42,
      rx: headR * 0.76,
      rz: headR * 0.8,
      cz: headR * 0.08,
      p: 2.4,
    },
    // Maçãs do rosto / orelhas.
    { y: headY - headR * 0.02, rx: headR * 0.85, rz: headR * 0.9, cz: headR * 0.02, p: 2.3 },
    // Têmpora e alto do crânio.
    { y: headY + headR * 0.5, rx: headR * 0.84, rz: headR * 0.9, cz: -headR * 0.04, p: 2.2 },
    { y: headY + headHalfHeight * 0.82, rx: headR * 0.62, rz: headR * 0.66, cz: -headR * 0.05 },
    { y: headY + headHalfHeight, rx: headR * 0.16, rz: headR * 0.17, cz: -headR * 0.05 },
  ];

  return {
    height,
    skinTone: draft.skin_tone,
    appearance: draft.appearance,
    bmi: draft.weight_kg / Math.pow(draft.height_cm / 100, 2),
    bodyShape: draft.body_shape,
    bodyType: draft.body_type,
    faceShape: (draft.face_metrics?.model_version ?? 0) >= 3 ? draft.face_metrics?.shape ?? null : null,
    portraitHair: draft.face_metrics?.hair,
    faceMaterial: draft.face_metrics?.material_revision ? draft.face_texture_url : null,
    faceSurface: draft.face_metrics?.model_version === 4 ? draft.face_metrics.surface ?? null : null,
    headR,
    headY,
    neckR,
    neckBottom,
    neckTop,
    shoulderY,
    shoulderHalf,
    chestY,
    waistY,
    pelvisY,
    crotchY,
    kneeY,
    ankleY,
    chestR,
    waistR,
    hipsR,
    torsoRings,
    arm: {
      x: shoulderHalf * 0.86,
      attachY: shoulderY - height * 0.025,
      upperLength,
      lowerLength,
      rUpper,
      rElbow: rUpper * 0.82,
      rForearm: rUpper * 0.9,
      rWrist: rUpper * 0.58,
      handLength: clamp(height * 0.096, 0.09, 0.22),
      // Leave clearance at the hip for each build in the relaxed standing pose.
      rotationZ: clamp(.16 + (hipsR + rUpper - shoulderHalf) / upperLength, .16, .34),
    },
    leg: {
      x: hipsR * 0.49,
      hipY: hipJointY,
      thighLength,
      calfLength,
      rThigh: thighR,
      rKnee: clamp(thighR * .71, calfR * .86, calfR * 1.12),
      rCalf: calfR,
      rAnkle: clamp(thighR * .39, calfR * .51, calfR * .66),
      footLength: clamp(height * 0.15, 0.18, 0.32),
      rotationZ: -0.035,
    },
    bodyRings,
  };
}

export function describeRig(rig: AvatarRig): string {
  return `${Math.round(rig.height * 100)} cm · IMC ${round1(rig.bmi)}`;
}

/**
 * Raio do tronco em uma altura qualquer, interpolado entre os anéis do rig.
 * As roupas usam esse perfil para acompanhar ombro, tórax e cintura em vez de
 * virarem cilindros rígidos.
 */
export function torsoAt(
  rig: AvatarRig,
  y: number
): { rx: number; rz: number; depth: number } {
  const rings = rig.torsoRings;
  if (y <= rings[0].y) {
    return { rx: rings[0].rx, rz: rings[0].rz, depth: rings[0].depth };
  }
  const last = rings[rings.length - 1];
  if (y >= last.y) {
    return { rx: last.rx, rz: last.rz, depth: last.depth };
  }

  for (let index = 0; index < rings.length - 1; index += 1) {
    const bottom = rings[index];
    const top = rings[index + 1];
    if (y >= bottom.y && y <= top.y) {
      const span = top.y - bottom.y || 1;
      const t = (y - bottom.y) / span;
      return {
        rx: bottom.rx + (top.rx - bottom.rx) * t,
        rz: bottom.rz + (top.rz - bottom.rz) * t,
        depth: bottom.depth + (top.depth - bottom.depth) * t,
      };
    }
  }

  return { rx: last.rx, rz: last.rz, depth: last.depth };
}
