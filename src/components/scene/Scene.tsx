'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { StudioEnv } from './StudioEnv';
import { Effects } from './Effects';
import { Part } from './Part';
import { Headline } from './Headline';
import { backdropUrl } from '../backdrop';
import { createBackdropMaterial } from './materials';
import { input, intro, scroll, focus } from './state';

export type Tier = 'full' | 'lite';

type Props = {
  tier: Tier;
  active: boolean;
  exploded: boolean;
  showHotspots: boolean;
  activeHotspot: string | null;
  onHotspot: (id: string | null) => void;
  reducedMotion: boolean;
  onReady: () => void;
  onProgress?: (p: number) => void;
  onContextLost: () => void;
};

const damp = THREE.MathUtils.damp;

const poi = new THREE.Vector3(), close = new THREE.Vector3(), look = new THREE.Vector3();

function CameraRig() {
  const { camera, size } = useThree();
  const target = useRef(new THREE.Vector3(scroll.tX, scroll.tY, scroll.tZ));
  useFrame((_, dt) => {
    // Narrow viewports pull the camera back so the part never crops.
    // Portrait viewports have a narrow horizontal field of view: back off so the part fits the width.
    const fit = Math.max(1, 0.85 / (size.width / size.height));
    camera.position.x = damp(camera.position.x, scroll.camX, 3, dt);
    camera.position.y = damp(camera.position.y, scroll.camY, 3, dt);
    camera.position.z = damp(camera.position.z, scroll.camZ * fit + intro.dolly + input.explode * 4.2, 3, dt);
    target.current.set(
      damp(target.current.x, scroll.tX * (1 + input.explode * 0.35), 3, dt),
      damp(target.current.y, scroll.tY, 3, dt),
      damp(target.current.z, scroll.tZ, 3, dt),
    );
    // Optional push-in on a point of interest (the lattice cut-away).
    focus.amount = damp(focus.amount, focus.want, 2.4, dt);
    if (focus.amount > 0.001) {
      const f = focus.amount * focus.amount * (3 - 2 * focus.amount);
      poi.set(focus.x, focus.y, focus.z);
      close.copy(camera.position).sub(poi).normalize().multiplyScalar(2.1).add(poi);
      camera.position.lerp(close, f);
      look.copy(target.current).lerp(poi, f);
      camera.lookAt(look);
    } else {
      camera.lookAt(target.current);
    }
  });
  return null;
}

function Backdrop() {
  const mat = useMemo(createBackdropMaterial, []);
  const { size } = useThree();
  // Loads outside Suspense so the photo never delays the drone; it fades in when ready.
  useEffect(() => {
    let tex: THREE.Texture | null = null;
    new THREE.TextureLoader().setCrossOrigin('anonymous').load(backdropUrl(innerWidth * Math.min(devicePixelRatio || 1, 2)), (t) => {
      tex = t;
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      mat.uniforms.uMap.value = t;
      mat.uniforms.uImgAspect.value = t.image.width / t.image.height;
    });
    return () => { tex?.dispose(); };
  }, [mat]);
  useFrame((_, dt) => {
    if (mat.uniforms.uMap.value) mat.uniforms.uMix.value = Math.min(1, mat.uniforms.uMix.value + dt / 0.8);
    mat.uniforms.uAspect.value = size.width / size.height;
    mat.uniforms.uCenter.value.set(size.width < 760 ? 0.5 : 0.64, size.width < 760 ? 0.42 : 0.52);
  });
  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <planeGeometry args={[2, 2]} />
      <primitive object={mat} attach="material" />
    </mesh>
  );
}

/** Reports model download progress to the DOM loader. */
function ProgressReporter({ onProgress }: { onProgress?: (p: number) => void }) {
  useEffect(() => {
    const m = THREE.DefaultLoadingManager;
    m.onProgress = (_url, loaded, total) => onProgress?.((loaded / Math.max(total, 1)) * 100);
    return () => { m.onProgress = () => {}; };
  }, [onProgress]);
  return null;
}

/** Drops to the lite path once if the frame rate stays low for ~2s after the intro settles in. */
function FrameBudget({ onDecline }: { onDecline: () => void }) {
  const st = useRef({ t: 0, frames: 0, slow: 0, warm: 0, done: false });
  useFrame((_, dt) => {
    const s = st.current;
    if (s.done) return;
    s.warm += dt;
    if (s.warm < 2) return; // ignore shader compiles and the first frames
    s.t += dt; s.frames++;
    if (s.t < 0.5) return;
    const fps = s.frames / s.t;
    s.t = 0; s.frames = 0;
    s.slow = fps < 38 ? s.slow + 1 : 0;
    if (s.slow >= 4) { s.done = true; onDecline(); }
  });
  return null;
}

/** Compiles every shader off the main thread where supported, then reveals: no stutter on the first frames. */
function ReadySignal({ onReady }: { onReady: () => void }) {
  const fired = useRef(false);
  const { gl, scene, camera } = useThree();
  useFrame(() => {
    if (fired.current) return;
    fired.current = true;
    gl.compileAsync(scene, camera).catch(() => {}).finally(() => requestAnimationFrame(onReady));
  });
  return null;
}

/** A light the visitor moves: it rides the cursor just in front of the part, sweeping highlights across the metal. */
function CursorLight({ reducedMotion }: { reducedMotion: boolean }) {
  const light = useRef<THREE.PointLight>(null);
  const pos = useRef(new THREE.Vector3(2, 1.5, 3.5));
  useFrame((_, dt) => {
    const l = light.current;
    if (!l) return;
    const px = reducedMotion ? 0.4 : input.px, py = reducedMotion ? -0.3 : input.py;
    pos.current.set(
      damp(pos.current.x, scroll.tX * -0.15 + px * 5.2, 4, dt),
      damp(pos.current.y, -py * 3.4 + 0.4, 4, dt),
      3.2,
    );
    l.position.copy(pos.current);
    l.intensity = damp(l.intensity, 34 * (1 - scroll.plate * 0.7), 3, dt);
  });
  return <pointLight ref={light} color="#fff4ea" intensity={0} distance={14} decay={2} />;
}

/** Polished floor far below the part: soft, blurred reflection that fades into the dark. */
export default function Scene(props: Props) {
  const { tier, active, onContextLost } = props;
  const [degraded, setDegraded] = useState(false);
  const lite = tier === 'lite' || degraded;
  const [dpr, setDpr] = useState<number>(1.5);

  useEffect(() => {
    const max = lite ? 1.5 : 2;
    setDpr(Math.min(window.devicePixelRatio || 1, max));
  }, [lite]);

  return (
    <Canvas
      className="hero-canvas"
      frameloop={active ? 'always' : 'never'}
      dpr={dpr}
      camera={{ fov: 30, near: 0.1, far: 60, position: [scroll.camX, scroll.camY, scroll.camZ + intro.dolly] }}
      gl={{ antialias: lite, alpha: false, powerPreference: 'high-performance', stencil: false }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onContextLost(); });
        gl.toneMapping = THREE.AgXToneMapping;
      }}
      aria-hidden
    >
      <color attach="background" args={['#080a0c']} />
      <FrameBudget onDecline={() => { setDegraded(true); setDpr(1); }} />
      <Backdrop />
      <CameraRig />
      <ProgressReporter onProgress={props.onProgress} />
      <Suspense fallback={null}>
        <StudioEnv size={lite ? 128 : 256} />
        <Part {...props} />
        <Headline />
        <ReadySignal onReady={props.onReady} />
      </Suspense>
      {/* Hard rim from behind: a bright edge traces the silhouette against the black */}
      <directionalLight position={[-3, 5, -7]} intensity={3.2} color="#e9f0f8" />
      <directionalLight position={[6, -1, -4]} intensity={1.4} color="#d7e2ee" />
      <CursorLight reducedMotion={props.reducedMotion} />
      {!lite && <Effects />}
    </Canvas>
  );
}

