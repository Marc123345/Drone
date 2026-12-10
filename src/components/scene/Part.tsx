'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useGLTF, Html } from '@react-three/drei';
import { Sparks } from './Sparks';
import { assembly, flight, focus, input, intro, scroll } from './state';
import { EXPLODED_SPOTS, HARDWARE, HOTSPOTS, MODEL_SCALE, MODEL_URL, PROP_R, PROP_Y, ROTORS, type Hotspot } from './model';
import { createGhostMaterial, createPlateMaterial, createSharedUniforms, createSolidMaterial } from './materials';

type Props = {
  exploded: boolean;
  showHotspots: boolean;
  activeHotspot: string | null;
  onHotspot: (id: string | null) => void;
  reducedMotion: boolean;
};

const damp = THREE.MathUtils.damp;
const ease = (t: number) => t * t * (3 - 2 * t);
const PRINTED_OWNERS = new Set(['Body_Printed_Frame', 'Camera', 'Antenna_Stub']);

/** Soft motion-blur disc shown while the props spin. */
function makeBlurTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 14, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.12, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  grad.addColorStop(0.92, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function useDrone() {
  const { scene: source } = useGLTF(MODEL_URL);
  return useMemo(() => {
    // Work on a copy: this setup re-parents and re-materials nodes, so it must never run twice on the cached scene.
    const scene = source.clone(true);
    const u = createSharedUniforms();
    const solid = createSolidMaterial(u);
    const machined = createSolidMaterial(u);
    machined.roughness = 0.12;
    machined.color.set('#d4d7db');
    const ghost = createGhostMaterial(u);
    scene.updateMatrixWorld(true);

    const owner = (o: THREE.Object3D) => {
      let p = o;
      while (p.parent && p.parent !== scene) p = p.parent;
      return p;
    };
    const body = scene.getObjectByName('Body_Printed_Frame')!;
    const wires = new THREE.Group();
    wires.name = 'Wires';
    scene.add(wires);

    // Sort meshes: printed titanium builds on the plate; everything else is bought-in hardware.
    const printed: THREE.Mesh[] = [];
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const m of meshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      const top = owner(m);
      const isPrinted = PRINTED_OWNERS.has(top.name) && (top.name === 'Body_Printed_Frame' ? mat.name.startsWith('Ti64') : mat.name === 'Ti64_Printed');
      if (isPrinted) {
        if (top !== body) body.attach(m); // camera cage + antenna stub belong to the printed frame
        m.material = mat.name === 'Ti64_Machined' ? machined : solid;
        const g = new THREE.Mesh(m.geometry, ghost);
        g.renderOrder = 2;
        m.add(g);
        printed.push(m);
      } else {
        if (top === body) wires.attach(m); // wiring in the cut-away channel
        mat.envMapIntensity = 1.1;
        if (mat.name === 'Prop_SmokedPC') {
          const pm = mat as THREE.MeshPhysicalMaterial;
          pm.transmission = 0;
          pm.transparent = true;
          pm.depthWrite = false;
          pm.opacity = 0.88;
        }
      }
    }

    // Build range + spark sampling points, in root space.
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const pts: number[] = [];
    const v = new THREE.Vector3();
    for (const m of printed) {
      box.expandByObject(m);
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).multiplyScalar(MODEL_SCALE);
        pts.push(v.x, v.y, v.z);
      }
    }
    u.uMinY.value = box.min.y * MODEL_SCALE;
    u.uMaxY.value = box.max.y * MODEL_SCALE;
    const order = Array.from({ length: pts.length / 3 }, (_, i) => i).sort((a, b) => pts[a * 3 + 1] - pts[b * 3 + 1]);
    const points = new Float32Array(order.length * 3);
    order.forEach((o, i) => { points[i * 3] = pts[o * 3]; points[i * 3 + 1] = pts[o * 3 + 1]; points[i * 3 + 2] = pts[o * 3 + 2]; });

    // Props spin about their hub: re-parent each into a pivot at the motor axis.
    const blurTex = makeBlurTexture();
    const blurMat = new THREE.MeshBasicMaterial({ color: '#2a2f35', alphaMap: blurTex, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide });
    const propMats = new Set<THREE.Material>();
    const parts: Record<string, { obj: THREE.Object3D; base: THREE.Vector3 }> = {};
    const spinners: { pivot: THREE.Object3D; dir: number }[] = [];
    for (const [k, r] of Object.entries(ROTORS)) {
      const prop = scene.getObjectByName('Prop_' + k);
      if (!prop) continue;
      const pivot = new THREE.Group();
      pivot.name = 'Pivot_' + k;
      pivot.position.set(r.x, PROP_Y, r.z);
      scene.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(prop);
      prop.traverse((o) => { if ((o as THREE.Mesh).isMesh) propMats.add((o as THREE.Mesh).material as THREE.Material); });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(PROP_R, 64), blurMat);
      disc.rotation.x = -Math.PI / 2;
      disc.renderOrder = 4;
      pivot.add(disc);
      spinners.push({ pivot, dir: r.dir });
      parts['Prop_' + k] = { obj: pivot, base: pivot.position.clone() };
    }
    for (const name of Object.keys(HARDWARE)) {
      if (parts[name]) continue;
      const obj = name === 'Wires' ? wires : scene.getObjectByName(name);
      if (obj) parts[name] = { obj, base: obj.position.clone() };
    }
    return { scene, u, ghost, plate: createPlateMaterial(), parts, spinners, blurMat, propMats: [...propMats], points, body };
  }, [source]);
}

export function Part({ exploded, showHotspots, activeHotspot, onHotspot, reducedMotion }: Props) {
  const d = useDrone();
  const root = useRef<THREE.Group>(null);
  const plate = useRef<THREE.Mesh>(null);
  const explode = useRef(0);
  const rot = useRef({ yaw: scroll.yaw, pitch: scroll.pitch, roll: scroll.roll });
  const turn = useRef(0);
  const anchors = useRef<Record<string, THREE.Group | null>>({});
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const spinAngle = useRef(0);

  useFrame((state, dt) => {
    const g = root.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    const { u } = d;
    u.uTime.value = t;
    const k = reducedMotion ? 0 : 1;

    // Exploded view (only once the drone is finished on the plate).
    const target = exploded && scroll.plate < 0.02 && scroll.build > 0.999 ? 1 : 0;
    explode.current = damp(explode.current, target, reducedMotion ? 30 : 3.2, dt);
    const e = ease(explode.current);
    input.explode = e;

    const hover = flight.hover * (1 - e) * k;
    turn.current += dt * scroll.spin * k;
    rot.current.yaw = damp(rot.current.yaw, scroll.yaw - e * 0.35 + input.dragYaw + input.px * 0.22 * k + turn.current, 4, dt);
    rot.current.pitch = damp(rot.current.pitch, scroll.pitch + input.dragPitch + input.py * 0.1 * k, 4, dt);
    // In flight it banks gently toward the cursor.
    rot.current.roll = damp(rot.current.roll, scroll.roll - input.px * 0.12 * hover, 3, dt);
    g.rotation.set(rot.current.pitch + input.py * 0.06 * hover, rot.current.yaw, rot.current.roll, 'YXZ');
    g.position.y = hover * (0.32 + Math.sin(t * 1.7) * 0.05) + Math.sin(t * 0.6) * 0.02 * k * (1 - scroll.plate);
    g.updateMatrixWorld();
    u.uRootInv.value.copy(g.matrixWorld).invert();

    u.uReveal.value = intro.reveal * scroll.reveal;
    u.uGhost.value = Math.max(intro.ghost, scroll.ghost);
    u.uSlice.value = scroll.slice;
    u.uBuild.value = scroll.build;
    u.uLayers.value = scroll.layers;
    d.plate.uniforms.uOpacity.value = scroll.plate;
    if (plate.current) plate.current.visible = scroll.plate > 0.002;

    // Hardware flies in part by part, then pulls apart in the exploded view.
    for (const [name, p] of Object.entries(d.parts)) {
      const spec = HARDWARE[name];
      const f = ease(THREE.MathUtils.clamp((assembly.fit - spec.delay) / 0.38, 0, 1));
      p.obj.visible = f > 0.001;
      const a = 1 - f;
      const ox = spec.away[0] * a + spec.explode[0] * e;
      const oy = spec.away[1] * a + spec.explode[1] * e;
      const oz = spec.away[2] * a + spec.explode[2] * e;
      p.obj.position.set(p.base.x + ox, p.base.y + oy, p.base.z + oz);
      const anchor = anchors.current[name];
      if (anchor) anchor.position.set(ox, oy, oz);
    }

    // Props: spin up with a motion-blur disc; they idle down in the exploded view.
    const spin = flight.spin * (1 - e) * k;
    spinAngle.current += dt * spin * 70;
    for (const s of d.spinners) s.pivot.rotation.y = spinAngle.current * s.dir;
    for (const m of d.propMats) m.opacity = 0.88 - 0.7 * spin;
    d.blurMat.opacity = spin * 0.5;

    // Camera push-in on the lattice cut-away while its annotation is open.
    focus.want = activeHotspot === 'lattice' && !exploded ? 1 : 0;
    const latticeAnchor = anchors.current.lattice;
    if (latticeAnchor) {
      latticeAnchor.getWorldPosition(tmp);
      focus.x = tmp.x; focus.y = tmp.y; focus.z = tmp.z;
    }
  });

  const spots = exploded ? EXPLODED_SPOTS : HOTSPOTS;
  const anchorParts = ['Body', ...Object.keys(HARDWARE)];

  return (
    <group ref={root} dispose={null}>
      <Sparks points={d.points} u={d.u} enabled={!reducedMotion} />
      <mesh ref={plate} rotation-x={-Math.PI / 2} position-y={d.u.uMinY.value - 0.004} renderOrder={-1}>
        <planeGeometry args={[9, 9]} />
        <primitive object={d.plate} attach="material" />
      </mesh>
      <group scale={MODEL_SCALE}>
        <primitive object={d.scene} />
        {/* lattice focus anchor (always present for the camera push-in) */}
        <group ref={(el) => { anchors.current.lattice = el; }} position={HOTSPOTS.find((h) => h.id === 'lattice')!.pos} />
        {showHotspots && anchorParts.map((part) => (
          <group key={part} ref={part === 'Body' ? undefined : (el) => { anchors.current[part] = el; }}>
            {spots.filter((h) => h.part === part).map((h) => (
              <HotspotMarker key={h.id} h={h} active={exploded || activeHotspot === h.id} onToggle={onHotspot} compact={exploded} />
            ))}
          </group>
        ))}
      </group>
    </group>
  );
}

function HotspotMarker({ h, active, onToggle, compact }: { h: Hotspot; active: boolean; onToggle: (id: string | null) => void; compact?: boolean }) {
  return (
    <Html position={h.pos} zIndexRange={[30, 10]} style={{ pointerEvents: 'none' }}>
      <div className={`hotspot ${active ? 'is-active' : ''} ${h.side === 'left' ? 'left' : ''}`}>
        <button
          type="button"
          className="hotspot-dot"
          aria-expanded={active}
          aria-label={compact ? h.title : `${h.title}: ${h.body}`}
          onClick={() => onToggle(active ? null : h.id)}
        >
          <span />
        </button>
        <div className="hotspot-card" aria-hidden={!active}>
          <span className="hotspot-title">{h.title}</span>
          {!compact && <span className="hotspot-body">{h.body}</span>}
        </div>
      </div>
    </Html>
  );
}

useGLTF.preload(MODEL_URL);
