import { useEffect, useMemo, useState } from 'react';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { AvatarRig } from '@/lib/avatar';
import type { Garment } from '@/lib/types';
import { photoShoeGeometry } from './sneaker-geometry';
import { readShoeView, type Angle, type ShoeViews } from './shoe-photo';

const angles: Angle[] = ['front', 'back', 'left', 'right'];
const vertexShader = `
varying vec2 shoeUV;
varying vec3 worldPoint;
varying vec3 surfaceNormal;
void main(){
  shoeUV=uv;
  surfaceNormal=mat3(modelMatrix)*normal;
  vec4 p=modelMatrix*vec4(position,1.);
  worldPoint=p.xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;
const fragmentShader = `
uniform sampler2D frontMap,backMap,outerMap,innerMap;
uniform float footSide,hasProfile,hasFace;
varying vec2 shoeUV;
varying vec3 worldPoint;
varying vec3 surfaceNormal;
void main(){
  float angle=shoeUV.x*6.283185307;
  vec2 ring=vec2(sin(angle),cos(angle));
  vec2 samplePos=sign(ring)*pow(abs(ring),vec2(.77))*.5+.5;
  vec2 eye=cameraPosition.xz-worldPoint.xz;
  eye/=max(length(eye),.001);
  // At the recorded angle use its pixels directly. During orbit, change
  // source on the curved surface instead of superimposing two entire shoes.
  vec2 facing=abs(ring)*pow(.05+abs(eye),vec2(1.75));
  float mixSide=smoothstep(-.12,.12,facing.x-facing.y);
  if(hasProfile<.5)mixSide=0.;
  if(hasFace<.5)mixSide=1.;
  float u=footSide>0.?samplePos.x:1.-samplePos.x;
  vec4 endColor=ring.y>=0.?texture2D(frontMap,vec2(u,shoeUV.y)):texture2D(backMap,vec2(1.-u,shoeUV.y));
  vec2 sideUV=vec2(samplePos.y,shoeUV.y);
  vec4 sideColor=ring.x*footSide>=0.?texture2D(outerMap,sideUV):texture2D(innerMap,sideUV);
  gl_FragColor=mix(endColor,sideColor,mixSide);
  float wrap=dot(normalize(surfaceNormal),normalize(vec3(.42,.82,.50)))*.5+.5;
  gl_FragColor.rgb*=mix(.81,1.05,wrap);
  if(gl_FragColor.a<.45)discard;
  #include <colorspace_fragment>
}`;

function PhotoPair({
  rig,
  garment,
  views,
}: {
  rig: AvatarRig;
  garment: Garment;
  views: ShoeViews;
}) {
  const m = garment.measurements;
  const geometry = useMemo(
    () => photoShoeGeometry(rig, views, m?.foot_length_cm, m?.foot_width_cm),
    [rig, views, m]
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  const uniforms = useMemo(() => {
    const front = views.front ?? views.back,
      back = views.back ?? front;
    const outer = views.left ?? views.right,
      inner = views.right ?? outer;
    const any = (front ?? outer)!;
    return [-1, 1].map((side) => ({
      footSide: { value: side },
      hasFace: { value: Number(!!front) },
      hasProfile: { value: Number(!!outer) },
      frontMap: { value: (front ?? any).map },
      backMap: { value: (back ?? any).map },
      outerMap: { value: (outer ?? any).map },
      innerMap: { value: (inner ?? any).map },
    }));
  }, [views]);
  const { leg } = rig;
  const ankleX = leg.x - Math.sin(leg.rotationZ) * (leg.thighLength + leg.calfLength);
  return (
    <group name="photographed-footwear">
      {uniforms.map((uniform, i) => (
        <mesh key={i} geometry={geometry} position={[(i * 2 - 1) * ankleX, 0.002, 0]} castShadow>
          <shaderMaterial
            uniforms={uniform}
            vertexShader={vertexShader}
            fragmentShader={fragmentShader}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

export function PhotoFootwear({ rig, garment }: { rig: AvatarRig; garment: Garment }) {
  const [result, setResult] = useState<{ images: Garment['images']; views: ShoeViews } | null>(
    null
  );
  useEffect(() => {
    let active = true;
    const views: ShoeViews = {};
    async function load() {
      await Promise.all(
        angles.map(async (angle) => {
          const image =
            garment.images.find((i) => i.angle === angle && i.url) ??
            (angle === 'front' && !garment.images.some((i) => angles.includes(i.angle as Angle))
              ? garment.images[0]
              : undefined);
          if (!image) return;
          try {
            const view = await readShoeView(image, angle);
            if (active) views[angle] = view;
            else view.map.dispose();
          } catch {
            /* Remaining views still constrain the visible shoe. */
          }
        })
      );
      if (active) setResult({ images: garment.images, views });
    }
    void load();
    return () => {
      active = false;
      Object.values(views).forEach((v) => v.map.dispose());
    };
  }, [garment.images]);
  if (!result || result.images !== garment.images) return null;
  return Object.keys(result.views).length ? (
    <PhotoPair rig={rig} garment={garment} views={result.views} />
  ) : (
    <Html center position={[0, 0.16, 0]}>
      <span role="status" className="block w-52 rounded bg-white p-2 text-center text-xs">
        Não foi possível carregar as fotos deste calçado.
      </span>
    </Html>
  );
}
