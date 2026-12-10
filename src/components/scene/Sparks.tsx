'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { scroll } from './state';
import type { SharedUniforms } from './materials';

const COUNT = 160;

/**
 * Laser powder-bed feel during the build: the melt pool jumps between real points on the
 * current layer (sampled from the mesh itself, so it never fires into empty air) and
 * throws short-lived sparks. Lives in model space, inside the rotating part group.
 */
export function Sparks({ points: slice, u, enabled }: { points: Float32Array; u: SharedUniforms; enabled: boolean }) {
  const pts = useRef<THREE.Points>(null);
  const clock = useRef({ jump: 0 });

  const findLayer = (y: number) => {
    let lo = 0, hi = slice.length / 3 - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (slice[mid * 3 + 1] < y) lo = mid + 1; else hi = mid; }
    return lo;
  };

  const sim = useMemo(() => ({
    pos: new Float32Array(COUNT * 3),
    vel: new Float32Array(COUNT * 3),
    life: new Float32Array(COUNT),
    next: 0,
  }), []);

  const material = useMemo(() => new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uPx: { value: 1 } },
    vertexShader: `attribute float aLife;varying float vLife;uniform float uPx;
void main(){vLife=aLife;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;
gl_PointSize=(aLife>0.?(2.+aLife*7.):0.)*uPx*(10./-mv.z);}`,
    fragmentShader: `varying float vLife;void main(){if(vLife<=0.)discard;vec2 c=gl_PointCoord-.5;float d=length(c);
float a=smoothstep(.5,.0,d);vec3 hot=mix(vec3(1.,.28,.06),vec3(1.,.85,.55),vLife);gl_FragColor=vec4(hot*6.*vLife,a);}`,
  }), []);

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(sim.pos, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(sim.life, 1));
    return g;
  }, [sim]);

  useFrame((state, dt) => {
    material.uniforms.uPx.value = state.gl.getPixelRatio();
    const building = enabled && scroll.build > 0.002 && scroll.build < 0.998;
    const y = u.uMinY.value + scroll.build * (u.uMaxY.value - u.uMinY.value);

    if (building) {
      clock.current.jump -= dt;
      if (clock.current.jump <= 0) {
        // Galvo jump: next melt point is a real vertex on (or just below) the current layer.
        clock.current.jump = 0.035 + Math.random() * 0.03;
        const a = findLayer(y - 0.012), b = Math.max(a, findLayer(y));
        const i = a + Math.floor(Math.random() * Math.max(1, b - a));
        const sx = slice[i * 3], sz = slice[i * 3 + 2];
        u.uScan.value.set(sx, y, sz);
        for (let k = 0; k < 7; k++) {
          const p = sim.next; sim.next = (sim.next + 1) % COUNT;
          sim.pos[p * 3] = sx; sim.pos[p * 3 + 1] = y; sim.pos[p * 3 + 2] = sz;
          const ang = Math.random() * Math.PI * 2, sp = 0.3 + Math.random() * 0.8;
          sim.vel[p * 3] = Math.cos(ang) * sp * 0.6;
          sim.vel[p * 3 + 1] = 0.5 + Math.random() * 1.2;
          sim.vel[p * 3 + 2] = Math.sin(ang) * sp * 0.6;
          sim.life[p] = 0.6 + Math.random() * 0.4;
        }
      }
    } else {
      u.uScan.value.set(0, -9, 0);
    }

    let alive = false;
    for (let p = 0; p < COUNT; p++) {
      if (sim.life[p] <= 0) continue;
      alive = true;
      sim.vel[p * 3 + 1] -= 4.2 * dt; // gravity
      sim.pos[p * 3] += sim.vel[p * 3] * dt;
      sim.pos[p * 3 + 1] += sim.vel[p * 3 + 1] * dt;
      sim.pos[p * 3 + 2] += sim.vel[p * 3 + 2] * dt;
      sim.life[p] = Math.max(0, sim.life[p] - dt * 1.5);
    }
    if (pts.current) pts.current.visible = alive;
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.aLife.needsUpdate = true;
  });

  return <points ref={pts} geometry={geometry} material={material} frustumCulled={false} renderOrder={3} />;
}
