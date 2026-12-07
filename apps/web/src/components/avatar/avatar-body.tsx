'use client';

import { useEffect, useMemo, useState } from 'react';

import * as THREE from 'three';
import { api } from '@/lib/api';
import { portraitPalette, type PortraitPalette } from './portrait-material';
import { buildFootGeometry } from './foot-geometry';
import type { AvatarRig } from '@/lib/avatar';
import {
  buildAnatomicalTorsoHeadGeometry,
  buildAnatomicalArmGeometry,
  buildEarGeometry,
  buildAnatomicalLegGeometry,
} from './human-mesh-generator';

function shadeSkin(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    'outgoingLight = mix(diffuseColor.rgb, outgoingLight, 0.72);\n#include <opaque_fragment>'
  );
}

function shadePortrait(
  shader: Parameters<THREE.Material['onBeforeCompile']>[0],
  reference: THREE.Color[],
  baseSkin: THREE.Color
) {
  shadeSkin(shader);
  shader.uniforms.portraitReference = { value: reference };
  shader.uniforms.portraitSkin = { value: baseSkin };
  shader.vertexShader = 'attribute float photoWeight; varying float vPhotoWeight;\n'
    + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPhotoWeight = photoWeight;');
  shader.fragmentShader = 'uniform vec3 portraitReference[3]; uniform vec3 portraitSkin; varying float vPhotoWeight;\n'
    + shader.fragmentShader
      .replace('#include <map_fragment>', '')
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 uv = clamp(vMapUv, 0., 1.);
      vec4 portrait = texture2D(map, uv);
      float blend = smoothstep(.035,.29,uv.y)
        * smoothstep(.03,.27,min(uv.x,1.-uv.x))
        * (1.-smoothstep(.88,1.,uv.y));
      vec3 cheek = mix(portraitReference[0],portraitReference[1],smoothstep(.20,.80,uv.x));
      vec3 captureLight = mix(cheek,portraitReference[2],smoothstep(.57,.89,uv.y));
      vec3 relative = portrait.rgb / max(vec3(.006), captureLight);
      vec3 weights = vec3(.2126, .7152, .0722);
      float lightRatio = dot(portrait.rgb,weights) / max(.006,dot(captureLight,weights));
      // Treat the broad lighting in the selfie as exposure. Keep local
      // contrast and pigment so the eyes and expression remain recognizable.
      float detail = pow(clamp(lightRatio,.001,2.5), mix(.83,.40,smoothstep(.62,1.,lightRatio)));
      vec3 pigment = portraitSkin * detail;
      // Blend chroma more strongly than luminance. Preserve color in the
      // darker detail around the eyes, lips and facial hair.
      vec3 highlights = pigment + portraitSkin * detail * clamp(relative - vec3(lightRatio), -.40, .40);
      vec3 corrected = mix(pigment, highlights, mix(.34,.11,smoothstep(.37,.79,lightRatio)));
      diffuseColor.rgb = mix(diffuseColor.rgb, corrected, portrait.a * blend * vPhotoWeight);
    `);
}

export function AvatarBody({
  rig,
  feetCovered = false,
  capOn = false,
}: {
  rig: AvatarRig;
  feetCovered?: boolean;
  capOn?: boolean;
}) {
  const [sample, setSample] = useState<{ url: string; palette: PortraitPalette | null; texture: THREE.Texture } | null>(
    null
  );
  const url = rig.faceMaterial,
    points = rig.faceSurface;
  useEffect(() => {
    if (!url || !points) return;
    let active = true;
    let objectUrl: string | undefined;
    let texture: THREE.Texture | undefined;
    async function load() {
      const { blob } = await api.download(url!.replace(/^\/api\/v1/, ''));
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      if (!active) return;
      const palette = portraitPalette(image, points!);
      texture = new THREE.Texture(image);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      setSample({ url: url!, palette, texture });
    }
    void load().catch(() => {
      if (active) setSample(null);
    });
    return () => {
      active = false;
      texture?.dispose();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, points]);
  const portrait = sample?.url === url ? sample : null;
  const palette = portrait?.palette;
  const baseSkin = useMemo(() => new THREE.Color(rig.skinTone), [rig.skinTone]);
  const reference = useMemo(() => {
    const [left, right] = palette?.cheeks ?? [baseSkin, baseSkin];
    const middle = left.clone().lerp(right, .5);
    return [left, right, palette?.forehead ?? middle];
  }, [palette, baseSkin]);
  const torsoHead = useMemo(() => buildAnatomicalTorsoHeadGeometry(rig, palette, capOn), [rig, palette, capOn]);
  const ears = useMemo(() => [buildEarGeometry(rig, -1), buildEarGeometry(rig, 1)], [rig]);
  const leftArm = useMemo(() => buildAnatomicalArmGeometry(rig, -1), [rig]);
  const rightArm = useMemo(() => buildAnatomicalArmGeometry(rig, 1), [rig]);
  const feet = useMemo(() => [buildFootGeometry(rig, -1), buildFootGeometry(rig, 1)], [rig]);
  const leftLeg = useMemo(() => buildAnatomicalLegGeometry(rig, true), [rig]);
  const rightLeg = useMemo(() => buildAnatomicalLegGeometry(rig, false), [rig]);
  useEffect(
    () => () => {
      [...feet, ...ears, leftArm, rightArm, leftLeg, rightLeg].forEach((g) => g.dispose());
    },
    [feet, ears, leftArm, rightArm, leftLeg, rightLeg]
  );
  useEffect(
    () => () => {
      [torsoHead.skin, torsoHead.eyes, torsoHead.contours, torsoHead.hair].forEach((g) =>
        g?.dispose()
      );
    },
    [torsoHead]
  );
  const { arm, leg, headR, headY } = rig;
  const skin = {
    color: rig.skinTone,
    roughness: 0.79,
    metalness: 0,
    toneMapped: false,
    onBeforeCompile: shadeSkin,
  };
  return (
    <group name="avatar-body">
      <mesh name="body-torso-head" geometry={torsoHead.skin} castShadow>
        <meshStandardMaterial
          key={portrait ? portrait.texture.uuid + rig.skinTone : 'skin'} {...skin} color="white" vertexColors
          map={portrait?.texture ?? null}
          onBeforeCompile={portrait ? (shader) => shadePortrait(shader, reference, baseSkin) : shadeSkin}
        />
      </mesh>
      <mesh visible={!portrait} name="facial-contours" geometry={torsoHead.contours}>
        <meshStandardMaterial
          vertexColors
          roughness={0.78}
          toneMapped={false}
          onBeforeCompile={shadeSkin}
        />
      </mesh>
      <mesh visible={!portrait} name="eyes" geometry={torsoHead.eyes}>
        <meshStandardMaterial
          vertexColors
          roughness={0.46}
          toneMapped={false}
          onBeforeCompile={shadeSkin}
        />
      </mesh>
      {torsoHead.hair && (
        <mesh name="hair" geometry={torsoHead.hair} castShadow>
          <meshStandardMaterial
            vertexColors
            roughness={0.92}
            metalness={0}
            side={THREE.DoubleSide}
            toneMapped={false}
            alphaTest={0.34}
            alphaToCoverage
          />
        </mesh>
      )}
      {rig.appearance.hair === 'tied' && (
        <mesh
          position={[0, headY + headR * 0.4, -headR * 0.99]}
          scale={[headR * 0.37, headR * 0.39, headR * 0.34]}
          castShadow
        >
          <sphereGeometry args={[1, 32, 20]} />
          <meshStandardMaterial color={rig.appearance.hair_color} roughness={0.74} />
        </mesh>
      )}

      {([-1, 1] as const).map((side) => (
        <group key={side}>
          <mesh
            geometry={ears[side === -1 ? 0 : 1]}
            castShadow
            position={[
              side * headR * 0.895 * torsoHead.widthScale,
              headY - headR * 0.025,
              -headR * 0.105,
            ]}
            rotation={[0, side * 0.2, side * -0.1]}
          >
            <meshStandardMaterial {...skin} color="white" vertexColors />
          </mesh>
          <group position={[side * arm.x, arm.attachY, 0]} rotation={[0, 0, side * arm.rotationZ]}>
            <mesh
              name={side === -1 ? 'body-arm-left' : 'body-arm-right'}
              geometry={side === -1 ? leftArm : rightArm}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial {...skin} />
            </mesh>
          </group>
          <group position={[side * leg.x, leg.hipY, 0]} rotation={[0, 0, -side * leg.rotationZ]}>
            <mesh
              name="foot"
              visible={!feetCovered}
              geometry={feet[side === -1 ? 0 : 1]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial {...skin} />
            </mesh>
            <mesh
              name={side === -1 ? 'body-leg-left' : 'body-leg-right'}
              geometry={side === -1 ? leftLeg : rightLeg}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial {...skin} />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}
