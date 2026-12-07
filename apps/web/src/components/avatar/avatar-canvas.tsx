'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { RotateCw, ZoomIn, ZoomOut } from 'lucide-react';

import type { AvatarRig } from '@/lib/avatar';
import type { Garment } from '@/lib/types';
import { AvatarBody } from './avatar-body';
import { GarmentLayer, garmentRenderCategory } from './garment-layer';

export type AvatarView = 'front' | 'back' | 'left' | 'right' | 'three_quarter' | 'face';

interface AvatarCanvasProps {
  rig: AvatarRig;
  garments?: Garment[];
  className?: string;
  /** Mostra o piso e a sombra de contato (útil no editor). */
  showStage?: boolean;
  /** Vista predefinida externa (opcional). */
  view?: AvatarView | null;
  /** Exibe barra de controles de ângulo e zoom sobre o canvas. */
  showControls?: boolean;
  viewRevision?: number;
  allowSnapshot?: boolean;
}

const VIEW_DISTANCE_FACTOR = 2.18;

/** Posição da câmera para cada vista, em função da altura do modelo humano. */
function viewPosition(rig: AvatarRig, view: AvatarView): [number, number, number] {
  const distance = rig.height * VIEW_DISTANCE_FACTOR;
  const eye = rig.height * 0.58;
  switch (view) {
    case 'front':
      return [0, eye, distance];
    case 'back':
      return [0, eye, -distance];
    case 'left':
      return [-distance, eye, 0.001];
    case 'right':
      return [distance, eye, 0.001];
    case 'three_quarter':
      return [distance * 0.65, eye + rig.height * 0.04, distance * 0.72];
    case 'face':
      return [0, rig.headY, rig.headR * 6.4];
  }
}

/**
 * Interpola suavemente a câmera até a vista selecionada.
 */
function CameraDirector({
  rig,
  view,
  revision,
}: {
  rig: AvatarRig;
  view: AvatarView | null;
  revision: number;
}) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const controls = useThree(
    (state) => state.controls as unknown as OrbitControlsImpl | null
  );
  const lookAt = useRef(new THREE.Vector3());
  const offset = useRef(new THREE.Vector3());
  const currentOrbit = useRef(new THREE.Spherical());
  const targetOrbit = useRef(new THREE.Spherical());
  const target = useRef<{ position: [number, number, number]; y: number; active: boolean }>({
    position: viewPosition(rig, 'front'),
    y: rig.height * 0.52,
    active: false,
  });

  useEffect(() => {
    if (!view) {
      target.current.active = false;
      return;
    }
    const [x, y, z] = viewPosition(rig, view);
    const scale = Math.max(1, (size.height / Math.max(1, size.width)) * (rig.arm.rotationZ > 1 && view !== 'face' ? .91 : .64));
    target.current = { position: [x * scale, y, z * scale], y: view === 'face' ? rig.headY : rig.height * 0.52, active: true };
  }, [view, revision, size.width, size.height, rig]);

  useFrame((_, delta) => {
    if (!target.current.active || !controls) return;
    const factor = 1 - Math.pow(0.0012, delta);
    lookAt.current.set(0, target.current.y, 0);
    const orbit = currentOrbit.current.setFromVector3(offset.current.copy(camera.position).sub(controls.target));
    const destination = targetOrbit.current.setFromVector3(offset.current.set(...target.current.position).sub(lookAt.current));
    const turn = Math.atan2(Math.sin(destination.theta - orbit.theta), Math.cos(destination.theta - orbit.theta));
    orbit.theta += turn * factor;
    orbit.phi = THREE.MathUtils.lerp(orbit.phi, destination.phi, factor);
    orbit.radius = THREE.MathUtils.lerp(orbit.radius, destination.radius, factor);
    controls.target.lerp(lookAt.current, factor);
    camera.position.copy(offset.current.setFromSpherical(orbit).add(controls.target));
    controls.update();
    if (Math.abs(turn) < 0.007 && camera.position.distanceTo(offset.current.set(...target.current.position)) < 0.015) {
      target.current.active = false;
    }
  });

  return null;
}

export function AvatarCanvas({
  rig: fittedRig,
  garments = [],
  className,
  showStage = true,
  view: controlledView = null,
  showControls = true,
  allowSnapshot = false,
  viewRevision: requestedRevision = 0,
}: AvatarCanvasProps) {
  const [armsOpen,setArmsOpen]=useState(true);
  const rig=useMemo(()=>armsOpen ? {...fittedRig,arm:{...fittedRig.arm,rotationZ:Math.PI/2}} : fittedRig,[fittedRig,armsOpen]);
  const [activeView, setActiveView] = useState<AvatarView | null>(controlledView ?? 'front');
  const [viewRevision, setViewRevision] = useState(0);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  useEffect(() => {
    if (controlledView !== undefined && controlledView !== null) {
      setActiveView(controlledView);
    }
  }, [controlledView, requestedRevision]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 200);
    return () => window.clearTimeout(timer);
  }, []);

  const handleSelectView = (v: AvatarView) => {
    setActiveView(v);
    setViewRevision((revision) => revision + 1);
  };

  const handleZoom = (inOut: 'in' | 'out') => {
    if (!controlsRef.current) return;
    const factor = inOut === 'in' ? 0.85 : 1.18;
    const camera = controlsRef.current.object;
    const target = controlsRef.current.target;
    const offset = camera.position.clone().sub(target).multiplyScalar(factor);
    camera.position.copy(target).add(offset);
    controlsRef.current.update();
  };

  const handleResetOrbit = () => {
    handleSelectView('front');
  };

  return (
    <div className={`relative min-w-0 ${className ?? ''}`}>
      <Canvas
        fallback={<p role="status" className="p-6 text-sm text-muted-foreground">O provador precisa de WebGL para mostrar o avatar 3D.</p>}
        shadows
        dpr={[1, 2]}
        camera={{ position: [0.75, 1.15, 3.2], fov: 35, near: 0.04, far: 50 }}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: allowSnapshot }}
      >
        {/* Iluminação de estúdio profissional: 4 pontos */}
        <color attach="background" args={['#27282c']} />
        <fog attach="fog" args={['#27282c', 8, 16]} />
        <hemisphereLight args={['#ffffff', '#777782', 0.95]} />

        {/* Key light frontal-alta com sombra suave */}
        <directionalLight
          position={[2.4, 4.6, 3.4]}
          intensity={1.9}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0004}
        >
          <orthographicCamera attach="shadow-camera" args={[-2.2, 2.2, 3.6, -1.2, 0.1, 14]} />
        </directionalLight>

        {/* Fill light azulado suave à esquerda */}
        <directionalLight position={[-3.5, 2.4, 2.2]} intensity={0.55} color="#f5f7ff" />

        {/* Rim light posterior para destacar o contorno da silhueta */}
        <directionalLight position={[-1.2, 3.2, -3.5]} intensity={1.12} color="#ffffff" />

        <Suspense fallback={null}>
          <group>
            <AvatarBody rig={rig} capOn={garments.some(g=>garmentRenderCategory(g)==='headwear' && /bon[e\u00e9]|cap/i.test(g.name+' '+(g.subcategory??'')))} feetCovered={garments.some(piece => piece.category === 'footwear')} />
            {garments.map((garment) => (
              <GarmentLayer key={garment.id} rig={rig} garment={garment}
                lower={garment.category === 'tops' ? garments.find((piece) => piece.category === 'bottoms') : undefined} />
            ))}
          </group>

          {showStage && (
            <>
              {/* Cyclorama com sombra de contato suave e difusa */}
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.003, 0]} receiveShadow>
                <circleGeometry args={[24, 96]} />
                <meshStandardMaterial color="#343539" roughness={0.96} metalness={0} />
              </mesh>
              <ContactShadows
                position={[0, 0.001, 0]}
                opacity={0.38}
                scale={5.2}
                blur={2.8}
                far={1.8}
                color="#111116"
              />
            </>
          )}
        </Suspense>

        <CameraDirector rig={rig} view={activeView} revision={viewRevision + requestedRevision} />

        <OrbitControls
          makeDefault
          ref={controlsRef}
          target={[0, rig.height * 0.52, 0]}
          enablePan={true}
          panSpeed={0.8}
          minDistance={rig.height * 0.24}
          maxDistance={rig.height * 3.4}
          minPolarAngle={Math.PI * 0.05}
          maxPolarAngle={Math.PI * 0.54}
          enableDamping
          dampingFactor={0.08}
          onStart={() => {
            // Quando o usuário orbita manualmente, desativa a vista fixa
            setActiveView(null);
          }}
        />
      </Canvas>

      {/* Controles visuais de ângulo e navegação em 3D */}
      {showControls && (
        <div className="absolute inset-x-2 bottom-4 z-10 mx-auto flex w-max max-w-[calc(100%_-_1rem)] flex-wrap items-center justify-center gap-1 rounded-2xl border border-black/5 bg-white/90 p-1.5 text-xs font-medium shadow-md backdrop-blur">
          <button
            type="button"
            onClick={() => handleSelectView('front')}
            className={`px-3 py-1.5 rounded-full transition-all ${
              activeView === 'front'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-foreground/80 hover:bg-black/5'
            }`}
          >
            Frente
          </button>
          <button
            type="button"
            onClick={() => handleSelectView('back')}
            className={`px-3 py-1.5 rounded-full transition-all ${
              activeView === 'back'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-foreground/80 hover:bg-black/5'
            }`}
          >
            Costas
          </button>
          <button
            type="button"
            onClick={() => handleSelectView('left')}
            className={`px-3 py-1.5 rounded-full transition-all ${
              activeView === 'left'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-foreground/80 hover:bg-black/5'
            }`}
          >
            Esquerda
          </button>
          <button
            type="button"
            onClick={() => handleSelectView('right')}
            className={`px-3 py-1.5 rounded-full transition-all ${
              activeView === 'right'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-foreground/80 hover:bg-black/5'
            }`}
          >
            Direita
          </button>
          <button
            type="button"
            onClick={() => handleSelectView('three_quarter')}
            className={`px-3 py-1.5 rounded-full transition-all ${
              activeView === 'three_quarter'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-foreground/80 hover:bg-black/5'
            }`}
          >
            3/4
          </button>
          <button type="button" onClick={() => handleSelectView('face')}
            aria-pressed={activeView === 'face'}
            className={`rounded-full px-3 py-1.5 transition-all ${activeView === 'face' ? 'bg-primary text-primary-foreground' : 'hover:bg-black/5'}`}>
            Rosto
          </button>

          <button type="button" aria-pressed={armsOpen} onClick={()=>setArmsOpen(value=>!value)}
            className="rounded-full px-3 py-1.5 text-foreground/80 hover:bg-black/5">
            {armsOpen ? 'Relaxar braços' : 'Abrir braços'}
          </button>
          <div className="h-4 w-[1px] bg-black/10 mx-0.5" />

          <button
            type="button"
            onClick={() => handleZoom('in')}
            title="Aproximar câmera"
            className="p-1.5 rounded-full text-foreground/70 hover:bg-black/5 transition-colors"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom('out')}
            title="Afastar câmera"
            className="p-1.5 rounded-full text-foreground/70 hover:bg-black/5 transition-colors"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetOrbit}
            title="Resetar câmera"
            className="p-1.5 rounded-full text-foreground/70 hover:bg-black/5 transition-colors"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
