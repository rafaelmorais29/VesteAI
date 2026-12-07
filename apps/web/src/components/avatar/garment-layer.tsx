'use client';

import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';

import type { AvatarRig } from '@/lib/avatar';
import { colorHex, type Garment, type GarmentMeasurements } from '@/lib/types';
import {
  buildFootwearGeometry,
  buildNeckBinding,
  buildSkirtGeometry,
  buildSleeveGeometry,
  buildTorsoGarmentGeometry,
  buildTrouserHipGeometry,
  buildTrouserHipSections,
  buildTrouserLegGeometry,
  torsoFrontZ,
  torsoRingAxes,
  upperGarmentShape,
} from './garment-geometry';
import { WHITE_TEXTURE, useGarmentTexture } from './garment-texture';
import { useTrouserPanels } from './trouser-panels';
import { BaseballCap } from './baseball-cap';
import { PhotoFootwear } from './sneakers';
import { sleeveFit } from './sleeve-fit';
import { inflateSection, poseArmPoint, sliceSections, torsoSections } from './body-profile';

/**
 * Camada de roupas 3D construída sobre `garment-geometry`: toda peça é a
 * seção corporal compartilhada (`body-profile`) inflada pela folga da
 * categoria. Roupa e corpo derivam do MESMO perfil, então o atravessamento
 * (peitoral, glúteos, coxa) é estruturalmente impossível com folga ≥ 0 — em
 * vez de números mágicos por peça que estouravam em poses.
 *
 * Mangas e pernas são montadas NO ESPAÇO LOCAL do grupo do membro (mesmo
 * transform do corpo), logo são coaxiais por definição.
 */

/**
 * Textura da peça (atlas multi-ângulo gerado a partir das fotos reais enviadas).
 * `null` = sem foto: usa a cor cadastrada.
 */
const GarmentTextureContext = createContext<THREE.Texture | null>(null);
const SleeveFitContext = createContext<ReturnType<typeof sleeveFit>>({
  coverage: 0.29, lengthCm: null, leftBands: null, rightBands: null, leftColor: null, rightColor: null,
});

interface FabricProps {
  color: string;
  roughness?: number;
  metalness?: number;
  side?: THREE.Side;
  usePhoto?: boolean;
}

/**
 * Material PBR de tecido: com foto aplica o mapa de textura sem distorcer cores;
 * sem foto, exibe a cor cadastrada da peça.
 */
function Fabric({
  color,
  roughness = 0.72,
  metalness = 0.03,
  side = THREE.FrontSide,
  usePhoto = true,
}: FabricProps) {
  const texture = useContext(GarmentTextureContext);
  const map = usePhoto ? texture : null;
  return (
    <meshStandardMaterial
      color={map ? '#ffffff' : color}
      map={map ?? WHITE_TEXTURE}
      roughness={roughness}
      metalness={metalness}
      side={side}
    />
  );
}

function easeFromMeasurements(
  measured: number | null | undefined,
  bodyRadius: number
): number {
  if (!measured) return 0;
  const measuredRadius = measured / 100 / (2 * Math.PI);
  return Math.max(-0.012, Math.min(0.06, measuredRadius - bodyRadius));
}

function lowerFit(rig: AvatarRig, measurements?: GarmentMeasurements | null) {
  const waist = easeFromMeasurements(measurements?.waistband_cm, rig.waistR);
  const hips = easeFromMeasurements(measurements?.hip_circumference_cm, rig.hipsR);
  return {
    skirtEase: .014 + (waist + hips) / 2,
    hipOptions: {
      topY: rig.pelvisY + .065,
      bottomY: rig.crotchY - .013,
      easeAt: () => .018 + (waist + hips) / 2,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Mangas — coaxiais com o braço (espaço local do grupo do braço)       */
/* ------------------------------------------------------------------ */

/**
 * Mangas anatômicas derivadas das seções do braço: envolvem o deltoide a
 * partir do topo dele e fecham a capa de ombro migrando para dentro do
 * casco (sem tubo aberto no ombro).
 */
function SleeveMaterial({ bands, color }: { bands: string | null; color: string }) {
  const texture = useMemo(() => {
    if (!bands || !/^[0-9a-f]{384}$/.test(bands)) return null;
    const pixels = new Uint8Array(64 * 4);
    for (let row = 0; row < 64; row++) {
      const rgb = parseInt(bands.slice(row * 6, row * 6 + 6), 16);
      pixels.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], (63 - row) * 4);
    }
    const map = new THREE.DataTexture(pixels, 1, 64);
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return map;
  }, [bands]);
  useEffect(() => () => texture?.dispose(), [texture]);
  return <meshStandardMaterial map={texture ?? WHITE_TEXTURE} color={texture ? 'white' : color}
    roughness={.74} side={THREE.DoubleSide} />;
}

function Sleeves({ rig, color, ease = 0.009 }: { rig: AvatarRig; color: string; ease?: number }) {
  const { coverage, lengthCm, leftColor, rightColor, leftBands, rightBands } = useContext(SleeveFitContext);
  const { arm } = rig;
  const armTotal = arm.upperLength + arm.lowerLength;
  const length = Math.min(armTotal, lengthCm ? Math.max(0.06, lengthCm / 100) : armTotal * coverage);
  const cuffY = 0.025 - length;
  const sleeveEase = coverage <= 0.29 ? Math.min(0.009, ease) : ease;
  const geometries = useMemo(() => coverage > 0 ? ([-1, 1] as const).map((side) =>
    buildSleeveGeometry(rig, { side, cuffY, ease: sleeveEase })) : [], [rig, cuffY, sleeveEase, coverage]);
  useEffect(() => () => geometries.forEach((geometry) => geometry.dispose()), [geometries]);

  return geometries.map((geometry, index) => {
    const side = index === 0 ? -1 : 1;
    return (
      <group key={side} position={[side * arm.x, arm.attachY, 0]} rotation={[0, 0, side * arm.rotationZ]}>
        <mesh name={side === -1 ? 'left-sleeve' : 'right-sleeve'} geometry={geometry} castShadow>
          <SleeveMaterial color={(side === -1 ? leftColor : rightColor) ?? color}
            bands={side === -1 ? leftBands : rightBands} />
        </mesh>
      </group>
    );
  });
}

/* ------------------------------------------------------------------ */
/* Golas — anel elíptico no anel superior do casco + placket na frente  */
/* ------------------------------------------------------------------ */

/**
 * Gola como anel elíptico calculado DO ANEL SUPERIOR DA PEÇA: acompanha a
 * abertura do ombro/pescoço em vez de um torus de raio fixo que flutuava
 * fora (ou enterrado dentro) da casca. `arc` < 2π abre a gola; o vão é
 * girado para a FRENTE (antes o vão da gola social ficava nas costas).
 */
function NeckRing({
  rig,
  color,
  topY,
  ease,
  tube = 0.012,
  arc = Math.PI * 2,
  tilt = 0,
}: {
  rig: AvatarRig;
  color: string;
  topY: number;
  ease: number;
  tube?: number;
  arc?: number;
  tilt?: number;
}) {
  const axes = useMemo(() => torsoRingAxes(rig, topY, ease), [rig, topY, ease]);
  const rx = Math.max(axes.rx, 0.02);
  const rz = Math.max(axes.rz, 0.02);
  // Centro do vão do arco → girar até z positivo (frente).
  const gapShift = arc < Math.PI * 2 ? Math.PI / 2 - (arc + Math.PI * 2) / 2 : 0;

  return (
    <group position={[0, topY, 0]} rotation={[Math.PI / 2 + tilt, 0, 0]}>
      {/* Ordem importa: primeiro o girado (vão na frente), depois a escala
          elíptica (eixos alinhados a X/Z do mundo), depois o tilt. */}
      <group scale={[rx / rz, 1, 1]}>
        <mesh rotation={[0, 0, gapShift]}>
          <torusGeometry args={[rz, tube, 10, 40, arc]} />
          <Fabric color={color} side={THREE.DoubleSide} usePhoto={false} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Carcela/placket segmentado: cada segmento é posicionado na frente REAL do
 * casco naquela altura (`torsoFrontZ`), então acompanha peitoral → cintura
 * em vez de um z fixo que ficava enterrado no peitoral (era invisível).
 */
function Placket({
  rig,
  color,
  topY,
  height,
  width,
  ease,
  segments,
  roughness,
}: {
  rig: AvatarRig;
  color: string;
  topY: number;
  height: number;
  width: number;
  ease: number;
  segments: number;
  roughness: number;
}) {
  const texture = useContext(GarmentTextureContext);
  if (texture) return null;
  const segmentHeight = height / segments;
  return (
    <>
      {Array.from({ length: segments }, (_, index) => {
        const y = topY - segmentHeight * (index + 0.5);
        const z = torsoFrontZ(rig, y, ease) + 0.002;
        return (
          <mesh key={`placket-${index}`} position={[0, y, z]}>
            <boxGeometry args={[width, segmentHeight + 0.004, 0.004]} />
            <meshStandardMaterial color={color} roughness={roughness} />
          </mesh>
        );
      })}
    </>
  );
}

/** Colarinho social com vão à frente, pontas dobradas e carcela de botões */
function ShirtCollar({
  rig,
  color,
  topY,
  ease,
}: {
  rig: AvatarRig;
  color: string;
  topY: number;
  ease: number;
}) {
  const axes = useMemo(() => torsoRingAxes(rig, topY, ease), [rig, topY, ease]);
  const tipY = topY - 0.012;
  const tipZ = torsoFrontZ(rig, tipY, ease);

  return (
    <group>
      <NeckRing
        rig={rig}
        color={color}
        topY={topY}
        ease={ease}
        arc={Math.PI * 1.85}
        tilt={0.1}
        tube={0.006}
      />
      {/* Pontas do colarinho dobradas à frente, sobre a superfície da peça */}
      {[-1, 1].map((side) => (
        <mesh
          key={`collar-tip-${side}`}
          position={[side * axes.rx * 0.6, tipY, tipZ + 0.002]}
          rotation={[0.3, side * 0.2, side * 0.4]}
        >
          <boxGeometry args={[0.025, 0.04, 0.005]} />
          <Fabric color={color} side={THREE.DoubleSide} usePhoto={false} />
        </mesh>
      ))}
      {/* Vista frontal de botões (placket) colada na superfície */}
      <Placket
        rig={rig}
        color={color}
        topY={topY - 0.014}
        height={0.22}
        width={0.026}
        ease={ease}
        segments={7}
        roughness={0.68}
      />
    </group>
  );
}

/** Gola polo dobrada com carcela frontal curta */
function PoloCollar({
  rig,
  color,
  topY,
  ease,
}: {
  rig: AvatarRig;
  color: string;
  topY: number;
  ease: number;
}) {
  return (
    <group>
      <NeckRing
        rig={rig}
        color={color}
        topY={topY}
        ease={ease}
        arc={Math.PI * 1.85}
        tilt={0.08}
        tube={0.006}
      />
      <Placket
        rig={rig}
        color={color}
        topY={topY - 0.014}
        height={0.12}
        width={0.03}
        ease={ease}
        segments={4}
        roughness={0.7}
      />
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Peças por categoria                                                 */
/* ------------------------------------------------------------------ */


function UpperPiece({ rig, color, measurements, variant, lower }: {
  rig: AvatarRig;
  color: string;
  measurements?: GarmentMeasurements | null;
  variant: 'tee' | 'shirt' | 'polo';
  lower?: Garment;
}) {
  const shape = useMemo(() => upperGarmentShape(rig, measurements), [rig, measurements]);
  const underlayer = useMemo(() => {
    if (!lower) return undefined;
    const { hipOptions, skirtEase } = lowerFit(rig, lower.measurements);
    if (/saia|skirt/i.test(`${lower.name} ${lower.subcategory ?? ''}`)) {
      return sliceSections(torsoSections(rig), rig.crotchY + .01, rig.waistY + .06)
        .map((section) => inflateSection(section, skirtEase));
    }
    return buildTrouserHipSections(rig, hipOptions);
  }, [rig, lower]);
  const geometry = useMemo(() => buildTorsoGarmentGeometry(rig, {
    ...shape,
    neckline: variant === 'tee' ? shape.neckline : undefined,
    underlayer,
  }), [rig, shape, variant, underlayer]);
  const binding = useMemo(() => variant === 'tee' ? buildNeckBinding(geometry) : null, [geometry, variant]);
  useEffect(() => () => { geometry.dispose(); binding?.dispose(); }, [geometry, binding]);
  const topEase = shape.easeAt(shape.topY);
  const collar = { rig, color, topY: shape.topY, ease: topEase };

  return (
    <group>
      <mesh name="garment-body" geometry={geometry} castShadow receiveShadow>
        <Fabric color={color} side={THREE.DoubleSide} />
      </mesh>
      <Sleeves rig={rig} color={color} ease={Math.min(.022, topEase)} />
      {binding && (
        <mesh name="neck-binding" geometry={binding}>
          <Fabric color={color} usePhoto={false} />
        </mesh>
      )}
      {variant === 'shirt' && <ShirtCollar {...collar} />}
      {variant === 'polo' && <PoloCollar {...collar} />}
    </group>
  );
}

/**
 * Casaco / Jaqueta / Blazer (Outerwear): Camada externa sobreposta com folga superior.
 */
function OuterwearPiece({
  rig,
  color,
  isBlazer = false,
  measurements,
}: {
  rig: AvatarRig;
  color: string;
  isBlazer?: boolean;
  measurements?: GarmentMeasurements | null;
}) {
  const chestEase = easeFromMeasurements(measurements?.chest_width_cm && measurements.chest_width_cm * 2, rig.chestR);
  const topY = rig.shoulderY + 0.034;
  const bottomY = rig.pelvisY - 0.04;
  const ease = 0.032;

  const geometry = useMemo(
    () =>
      buildTorsoGarmentGeometry(rig, {
        topY,
        bottomY,
        easeAt: (y) => ease + chestEase * Math.max(0, Math.min(1, (y - rig.waistY) / 0.2)),
        openFront: 0.7,
        vRange: [0.05, 0.95],
      }),
    [rig, topY, bottomY, ease, chestEase]
  );

  // Lapela assentada na superfície da peça (elipse do casco na altura dela).
  const lapelY = rig.shoulderY - 0.045;
  const lapelX = rig.chestR * 0.35;
  const lapelAxes = torsoRingAxes(rig, lapelY, ease);
  const lapelZ =
    lapelAxes.rz * Math.sqrt(Math.max(0, 1 - (lapelX / Math.max(lapelAxes.rx, 0.01)) ** 2));

  return (
    <group>
      <mesh geometry={geometry} castShadow receiveShadow>
        <Fabric color={color} side={THREE.DoubleSide} />
      </mesh>
      <Sleeves
        rig={rig}
        color={color}
        ease={0.03}
      />
      {/* Lapela do blazer ou gola da jaqueta, na frente real do casco */}
      {isBlazer && (
        <group position={[0, lapelY, 0]}>
          {[-1, 1].map((side) => (
            <mesh
              key={`lapel-${side}`}
              position={[side * lapelX, 0, lapelZ + 0.004]}
              rotation={[0.25, 0, side * 0.25]}
            >
              <boxGeometry args={[0.045, 0.16, 0.008]} />
              <Fabric color={color} side={THREE.DoubleSide} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

/**
 * Calça, Bermuda ou Saia (Bottoms) com cós anatômico derivado do tronco.
 * Cós e pernas compartilham o MESMO perfil inflado: a perna é limitada pela
 * silhueta do cós, então não há degrau nem borbulha na virilha.
 */
function BottomsPiece({
  rig,
  color,
  isShorts = false,
  isSkirt = false,
  measurements,
  images,
}: {
  rig: AvatarRig;
  images: Garment['images'];
  color: string;
  isShorts?: boolean;
  isSkirt?: boolean;
  measurements?: GarmentMeasurements | null;
}) {
  const { leg } = rig;
  const panels=useTrouserPanels(isSkirt ? undefined : images,isShorts);
  const { hipOptions, skirtEase } = useMemo(() => lowerFit(rig, measurements), [rig, measurements]);
  const thighEase = easeFromMeasurements(measurements?.thigh_circumference_cm, leg.rThigh);

  const ankleLocal = rig.ankleY - leg.hipY;
  const legBottomLocal = isShorts
    ? -(leg.thighLength * 0.72)
    : measurements?.inseam_cm
      ? -measurements.inseam_cm / 100
      : ankleLocal + 0.018;
  // Nunca além de 5 cm do tornozelo (medição mal preenchida não afunda no piso).
  const legBottomY = Math.max(legBottomLocal, ankleLocal - 0.05);

  const parts = useMemo(() => {
    if (isSkirt) {
      return {
        hip: null,
        legs: null,
        skirt: buildSkirtGeometry(rig, {
          topY: rig.waistY + 0.06,
          bottomY: rig.kneeY + 0.04,
          ease: skirtEase,
          flare: 1.48,
          vRange: [0.05, 0.95] as [number, number],
        }),
      };
    }
    const hipSections = buildTrouserHipSections(rig, hipOptions);
    return {
      hip: buildTrouserHipGeometry(rig, {
        ...hipOptions,
        vRange: isShorts ? ([0.5, 0.96] as [number, number]) : undefined,
      }),
      legs: ([-1, 1] as const).map((side) =>
        buildTrouserLegGeometry(rig, {
          side,
          topLocalY: 0.075,
          bottomLocalY: legBottomY,
          ease: 0.016 + thighEase,
          hipSections,
          vRange: isShorts ? ([0.05, 0.5] as [number, number]) : undefined,
        })
      ),
      skirt: null,
    };
  }, [rig, isSkirt, isShorts, thighEase, legBottomY, hipOptions, skirtEase]);

  if (parts.skirt) {
    return (
      <mesh geometry={parts.skirt} castShadow receiveShadow>
        <Fabric color={color} roughness={0.76} metalness={0.02} side={THREE.DoubleSide} />
      </mesh>
    );
  }

  return (
    <group>
      {/* Cós pélvico (quadril e glúteos pelas mesmas seções do corpo) */}
      {parts.hip && (
        <mesh geometry={parts.hip} castShadow receiveShadow>
          <Fabric color={color} side={THREE.DoubleSide} />
        </mesh>
      )}
      {/* Pernas no espaço local de cada perna — coaxiais com o corpo */}
      {(parts.legs ?? []).map((geometry, index) => {
        const side = index === 0 ? -1 : 1;
        return (
          <group
            key={`trouser-${side}`}
            position={[side * leg.x, leg.hipY, 0]}
            rotation={[0, 0, -side * leg.rotationZ]}
          >
            <mesh geometry={geometry} castShadow receiveShadow>
              {panels ? <meshStandardMaterial map={panels[index]} roughness={.88} side={THREE.DoubleSide}/> : <Fabric color={color} roughness={0.76} metalness={0.02} side={THREE.DoubleSide} />}
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Vestido (Dress) com corpete adaptado ao torso e saia drapeada.
 */
function DressPiece({
  rig,
  color,
  measurements,
  cut,
}: {
  rig: AvatarRig;
  color: string;
  measurements?: GarmentMeasurements | null;
  cut?: string | null;
}) {
  const bustEase = easeFromMeasurements(measurements?.bust_cm, rig.chestR);
  const bodiceTopY = rig.shoulderY + 0.03;
  const bodiceBottomY = rig.waistY + 0.01;
  const hemY = measurements?.garment_length_cm
    ? THREE.MathUtils.clamp(bodiceTopY - measurements.garment_length_cm / 100, 0.035, rig.crotchY)
    : rig.kneeY + 0.02;
  const silhouette = (cut ?? '').toLowerCase();
  const flare = /reto|reta|tubinho|justo|justa/.test(silhouette) ? 1.08 : /rodad|evas/.test(silhouette) ? 1.65 : 1.38;

  const bodice = useMemo(
    () =>
      buildTorsoGarmentGeometry(rig, {
        topY: bodiceTopY,
        bottomY: bodiceBottomY,
        easeAt: (y) => 0.016 + bustEase * Math.max(0, Math.min(1, (y - rig.waistY) / 0.2)),
        vRange: [0.55, 0.95],
      }),
    [rig, bodiceTopY, bodiceBottomY, bustEase]
  );

  const skirt = useMemo(
    () =>
      buildSkirtGeometry(rig, {
        topY: rig.waistY + 0.03,
        bottomY: hemY,
        ease: 0.014,
        flare,
        vRange: [0.03, 0.6] as [number, number],
      }),
    [rig, hemY, flare]
  );

  return (
    <group>
      <mesh geometry={bodice} castShadow receiveShadow>
        <Fabric color={color} side={THREE.DoubleSide} />
      </mesh>
      {/* Saia começa com folga menor que o corpete: sem z-fighting na sobreposição */}
      <mesh geometry={skirt} castShadow receiveShadow>
        <Fabric color={color} roughness={0.76} metalness={0.02} side={THREE.DoubleSide} />
      </mesh>
      <Sleeves rig={rig} color={color} ease={0.009} />
    </group>
  );
}

/**
 * Calçado (Footwear): construído no espaço local da perna a partir das seções
 * do pé do corpo (envolve o pé por construção) + sola de borracha separada.
 */
function FootwearPiece({
  rig,
  color,
  isBoot = false,
  measurements,
}: {
  rig: AvatarRig;
  color: string;
  isBoot?: boolean;
  measurements?: GarmentMeasurements | null;
}) {
  const { leg } = rig;
  // Adaptação de medidas: escala sobre a anatomia, nunca forma genérica.
  const lengthScale = measurements?.foot_length_cm
    ? Math.max(1, measurements.foot_length_cm / 100 / leg.footLength)
    : 1;
  const widthScale = measurements?.foot_width_cm
    ? Math.max(1, measurements.foot_width_cm / 100 / (leg.rAnkle * 2.32))
    : 1;
  const bootShaft = isBoot ? 0.14 : 0;

  const pairs = useMemo(
    () =>
      ([-1, 1] as const).map((side) =>
        buildFootwearGeometry(rig, {
          side,
          lengthScale,
          widthScale,
          ease: 0.012,
          bootShaft,
        })
      ),
    [rig, lengthScale, widthScale, bootShaft]
  );

  return (
    <group>
      {([-1, 1] as const).map((side, index) => (
        <group
          key={`shoe-${side}`}
          position={[side * leg.x, leg.hipY, 0]}
          rotation={[0, 0, -side * leg.rotationZ]}
        >
          <mesh geometry={pairs[index].upper} castShadow receiveShadow>
            <Fabric color={color} roughness={0.55} metalness={0.05} />
          </mesh>
          {/* Solado com borracha texturizada escura */}
          <mesh geometry={pairs[index].sole} receiveShadow>
            <meshStandardMaterial color="#3a3632" roughness={0.88} metalness={0.02} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Boné / Chapéu com aba frontal */
function HeadwearPiece({ rig, color, brim }: { rig: AvatarRig; color: string; brim: 'front' | 'full' | 'none' }) {
  const radius = rig.headR;
  const crownAngle = Math.PI * 0.44;
  const rimY = radius * 1.34 * Math.cos(crownAngle);
  return (
    <group position={[0, rig.headY, -radius * 0.025]}>
      <mesh scale={[1.02, 1.34, 1.06]} castShadow>
        <sphereGeometry args={[radius, 36, 20, 0, Math.PI * 2, 0, crownAngle]} />
        <Fabric color={color} roughness={0.8} side={THREE.DoubleSide} />
      </mesh>
      {brim !== 'none' && (
        <mesh position={[0, rimY, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 2]} castShadow>
          <ringGeometry args={[radius * 0.92, radius * 1.58, 40, 2,
            brim === 'front' ? -Math.PI * 0.27 : 0, brim === 'front' ? Math.PI * 0.54 : Math.PI * 2]} />
          <Fabric color={color} roughness={0.78} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
}

/** Óculos com aros, ponte nasal e hastes */
function EyewearPiece({ rig, color }: { rig: AvatarRig; color: string }) {
  return (
    <group position={[0, rig.headY + rig.headR * 0.225, rig.headR * 0.91]}>
      {/* Aros frontais */}
      {[-1, 1].map((side) => (
        <mesh key={`rim-${side}`} position={[side * (rig.headR * 0.42), 0, 0]}>
          <torusGeometry args={[rig.headR * 0.22, 0.005, 8, 24]} />
          <meshStandardMaterial color={color} roughness={0.2} metalness={0.6} />
        </mesh>
      ))}
      {/* Ponte nasal */}
      <mesh position={[0, 0.004, 0]}>
        <boxGeometry args={[rig.headR * 0.2, 0.006, 0.006]} />
        <meshStandardMaterial color={color} roughness={0.2} metalness={0.6} />
      </mesh>
      {/* Hastes laterais */}
      {[-1, 1].map((side) => (
        <mesh key={`arm-${side}`} position={[side * (rig.headR * 0.68), 0, -rig.headR * 0.38]}>
          <boxGeometry args={[0.005, 0.006, rig.headR * 0.8]} />
          <meshStandardMaterial color={color} roughness={0.2} metalness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

function BagPiece({ rig, color }: { rig: AvatarRig; color: string }) {
  const bagX = rig.hipsR + 0.065;
  const bagY = rig.pelvisY - 0.05;
  const strapStart = new THREE.Vector3(rig.shoulderHalf * 0.44, rig.shoulderY - 0.01, 0);
  const strapEnd = new THREE.Vector3(bagX - 0.02, bagY + 0.1, 0.015);
  const strapMid = strapStart.clone().add(strapEnd).multiplyScalar(0.5);
  const strapDir = strapEnd.clone().sub(strapStart);
  const strapLength = strapDir.length();
  const strapQuaternion = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    strapDir.normalize()
  );

  return (
    <group>
      <mesh position={[bagX, bagY, 0.03]} castShadow>
        <boxGeometry args={[0.16, 0.18, 0.07]} />
        <Fabric color={color} roughness={0.62} metalness={0.04} />
      </mesh>
      <mesh position={[bagX, bagY + 0.035, 0.067]}>
        <boxGeometry args={[0.162, 0.1, 0.012]} />
        <Fabric color={color} roughness={0.5} metalness={0.05} />
      </mesh>
      <mesh position={[strapMid.x, strapMid.y, strapMid.z]} quaternion={strapQuaternion}>
        <cylinderGeometry args={[0.008, 0.008, strapLength, 8]} />
        <Fabric color={color} roughness={0.66} />
      </mesh>
    </group>
  );
}

function JewelryPiece({ rig, color }: { rig: AvatarRig; color: string }) {
  return (
    <mesh position={[0, rig.neckBottom - 0.012, 0]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[rig.neckR * 1.4, 0.004, 10, 44]} />
      <meshStandardMaterial color={color} roughness={0.28} metalness={0.75} />
    </mesh>
  );
}

function WatchPiece({ rig, color }: { rig: AvatarRig; color: string }) {
  const { arm, height } = rig;
  const radius = arm.rWrist + height * 0.005;
  const width = height * 0.011;
  const wrist = poseArmPoint(rig, -1, 0, -arm.upperLength - arm.lowerLength + width, 0);
  return (
    <group position={[-arm.x, arm.attachY, 0]} rotation={[0, 0, -arm.rotationZ]}>
      <group position={[wrist.x, wrist.y, wrist.z]} rotation={[-.135, 0, 0]}>
        <mesh scale={[1, 1, 0.9]}>
          <cylinderGeometry args={[radius, radius, width, 24, 1, true]} />
          <meshStandardMaterial color={color} roughness={0.48} />
        </mesh>
        <mesh position={[0, 0, radius * 0.91]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[width * 0.72, width * 0.72, width * 0.25, 24]} />
          <meshStandardMaterial color="#232830" roughness={0.28} metalness={0.65} />
        </mesh>
      </group>
    </group>
  );
}

export function garmentRenderCategory(garment: Garment): string | null {
  if (garment.category === 'other') return null;
  const name = `${garment.name} ${garment.subcategory ?? ''}`
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (['accessories', 'jewelry'].includes(garment.category) && /\b(relogio|watch)\b/.test(name)) return 'watch';
  if (garment.category !== 'accessories') return garment.category;
  if (/\b(oculos|glasses)\b/.test(name)) return 'eyewear';
  if (/\b(chapeu|bone|gorro|cap|hat)\b/.test(name)) return 'headwear';
  if (/\b(bolsa|bag)\b/.test(name)) return 'bags';
  if (/\b(colar|corrente|necklace)\b/.test(name)) return 'jewelry';
  if (/\b(cinto|belt)\b/.test(name)) return 'belt';
  return null;
}

interface GarmentLayerProps {
  rig: AvatarRig;
  garment: Garment;
  lower?: Garment;
}

/**
 * Camada de roupa tridimensional que veste o avatar anatômico.
 * Seleciona a geometria adequada para a categoria (camiseta, camisa, polo,
 * blazer, calça, bermuda, vestido, calçado, boné, etc.).
 */
export function GarmentLayer({ rig, garment, lower }: GarmentLayerProps) {
  const texture = useGarmentTexture(garment);
  const color = colorHex(garment.primary_color);
  const name = `${garment.name} ${garment.subcategory ?? ''}`.toLowerCase();

  const isSkirt = /saia|skirt/.test(name);
  const isShorts = /short|bermuda/.test(name);
  const isPolo = /polo/.test(name);
  const photoNeck = garment.measurements?.photo_fit?.neckline;
  const isShirt = /social|bot[oõ]es|button|oxford|colarinho/.test(name)
    || (/\bcamisa\b/.test(name) && !photoNeck && !/futebol|esport|time|jersey/.test(name));
  const isBlazer = /blazer|paletó|paleto|terno/.test(name);
  const isCap = /boné|bone|cap/.test(name);
  const isBoot = /bota|boot|coturno/.test(name);

  const measurements = garment.measurements;

  let piece: ReactNode;
  switch (garmentRenderCategory(garment)) {

    case 'tops':
      piece = <UpperPiece rig={rig} color={color} measurements={measurements} lower={lower}
        variant={isPolo ? 'polo' : isShirt ? 'shirt' : 'tee'} />;
      break;

    case 'dresses':
      piece = <DressPiece rig={rig} color={color} measurements={measurements} cut={garment.cut} />;
      break;

    case 'bottoms':
      piece = (
        <BottomsPiece
          images={garment.images}
          rig={rig}
          color={color}
          isShorts={isShorts}
          isSkirt={isSkirt}
          measurements={measurements}
        />
      );
      break;

    case 'outerwear':
      piece = (
        <OuterwearPiece
          rig={rig}
          color={color}
          isBlazer={isBlazer}
          measurements={measurements}
        />
      );
      break;

    case 'footwear':
      piece = <FootwearPiece rig={rig} color={color} isBoot={isBoot} measurements={measurements} />;
      if (garment.images.length) {
        piece = <PhotoFootwear rig={rig} garment={garment} />;
      }
      break;

    case 'watch':
      piece = <WatchPiece rig={rig} color={color} />;
      break;
    case 'jewelry':
      piece = <JewelryPiece rig={rig} color={color} />;
      break;

    case 'bags':
      piece = <BagPiece rig={rig} color={color} />;
      break;

    case 'headwear':
      piece = isCap ? <BaseballCap rig={rig} garment={garment} color={color} /> : <HeadwearPiece rig={rig} color={color} brim={/gorro|beanie/.test(name) ? 'none' : 'full'} />;
      break;

    case 'eyewear':
      piece = <EyewearPiece rig={rig} color={color} />;
      break;

    case 'belt':
      piece = (
        <mesh position={[0, rig.waistY - 0.02, -rig.waistR * 0.03]} rotation={[Math.PI / 2, 0, 0]}
          scale={[rig.waistR + 0.022, rig.waistR * 0.82 + 0.022, 1.4]}>
          <torusGeometry args={[1, 0.009, 8, 64]} />
          <meshStandardMaterial color={color} roughness={0.7} />
        </mesh>
      );
      break;

    default:
      piece = null;
  }

  if (!piece) return null;
  return (
    <GarmentTextureContext.Provider value={texture}>
      <SleeveFitContext.Provider value={sleeveFit(garment)}>{piece}</SleeveFitContext.Provider>
    </GarmentTextureContext.Provider>
  );
}
