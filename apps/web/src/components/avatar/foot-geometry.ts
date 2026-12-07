import * as THREE from 'three';
import { MarchingCubes } from 'three-stdlib';
import type { AvatarRig } from '@/lib/avatar';
import { footSections, plantedFootY } from './body-profile';

function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  return (Math.sqrt((x/rx)**2 + (y/ry)**2 + (z/rz)**2) - 1) * Math.min(rx, ry, rz);
}

function join(a: number, b: number, radius: number) {
  const overlap = Math.max(radius - Math.abs(a-b), 0);
  return Math.min(a,b) - overlap*overlap / (4*radius);
}

/** One continuous surface from the heel to the five toe pads. Dimensions are
 * normalized to foot length while the ankle and ball follow the shared shoe last. */
export function buildFootGeometry(rig: AvatarRig, side: -1 | 1) {
  const sections = footSections(rig, side === -1);
  const ankle = sections[0];
  const sole = sections[sections.length - 1].y;
  const length = rig.leg.footLength;
  const w = Math.max(...sections.map(section => section.rxLeft)) / length;
  const ankleHeight = (ankle.y - sole) / length;
  const ankleWidth = ankle.rxLeft / length;
  const ankleDepth = ankle.rzFront / length;
  const digits = [[-.65,.285,.79],[-.17,.21,.79],[.21,.19,.75],[.53,.16,.705],[.79,.14,.645]];
  const size = 44;
  const mx = Math.max(w*1.17, ankleWidth*1.22);
  const my = (ankleHeight + .19)/2;
  const mz = .59;
  const cy = my - .055, cz = .285;
  const material = new THREE.MeshBasicMaterial();
  const volume = new MarchingCubes(size, material, false, false, 28000);
  volume.isolation = 0;
  for (let iz = 0; iz < size; iz++) {
    const z = (2*iz/size - 1)*mz + cz;
    for (let iy = 0; iy < size; iy++) {
      const y = (2*iy/size - 1)*my + cy;
      for (let ix = 0; ix < size; ix++) {
        const x = side * (2*ix/size - 1)*mx;
        let d = ellipsoid(x,y-.115,z+.070,w*.71,.138,.149);
        d = join(d, ellipsoid(x-.055*w, y-.15+.24*(z-.13), z-.16,w*.72,.127,.30), .043);
        d = join(d, ellipsoid(x, y-.078+.055*(z-.43), z-.435,w,.084,.18), .039);
        const ankleTube = (Math.hypot(x/ankleWidth,(z-ankle.cz/length)/ankleDepth)-1)*ankleWidth;
        const taper = Math.max(0, y-ankleHeight)*.28;
        const ankleSdf = Math.max(ankleTube + taper, .10-y, y-ankleHeight-.043);
        d = join(d,ankleSdf,.042);
        if (z > .35 && y < .19) {
          for (const [center,radius,tip] of digits) {
            const root = .44 - .045*Math.abs(center);
            const halfLength = (tip-root)/2;
            const pad = w*radius;
            const toe = ellipsoid(x-w*center, y-pad*.79-.005, z-tip+halfLength,
              pad, pad*.81, halfLength);
            d = join(d,toe,.010);
          }
        }
        const arch = .038*Math.exp(-(((z-.16)/.17)**2))*THREE.MathUtils.smoothstep(-x/w,0,.8);
        volume.field[ix+size*(iy+size*iz)] = -Math.max(d, arch-y);
      }
    }
  }
  volume.update();
  const positions = volume.positionArray.slice(0,volume.count*3);
  const normals = volume.normalArray.slice(0,volume.count*3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions,3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals,3));
  geometry.scale(mx*length,my*length,mz*length);
  geometry.translate(0,sole+cy*length,cz*length);
  const vertices = geometry.getAttribute('position');
  for (let i=0;i<vertices.count;i++)
    vertices.setY(i,plantedFootY(rig,side,vertices.getX(i),vertices.getY(i)));
  volume.geometry.dispose();
  material.dispose();
  return geometry;
}
