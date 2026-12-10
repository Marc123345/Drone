'use client';

import { useEffect } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';

type Panel = { form: 'rect' | 'ring'; intensity: number; color: string; position: [number, number, number]; scale: [number, number]; rotX?: number; target?: boolean };

/** Softbox layout of the studio: a big key, a tall strip fill, a low ring, and a top bar. */
const PANELS: Panel[] = [
  { form: 'rect', intensity: 4, color: '#ffffff', position: [-4, 3, 3], scale: [3, 5], target: true },
  { form: 'rect', intensity: 1.6, color: '#dfe6ee', position: [5, 1, -2], scale: [2, 8], target: true },
  { form: 'ring', intensity: 0.6, color: '#cfd8e3', position: [0, -4, 2], scale: [2.5, 2.5], target: true },
  { form: 'rect', intensity: 0.8, color: '#ffffff', position: [0, 6, 0], scale: [10, 2], rotX: Math.PI / 2 },
];

/**
 * Bakes the studio lighting into a prefiltered environment map once, on load.
 * Replaces drei's <Environment>/<Lightformer>, which also bundle HDR and EXR file loaders this page never uses.
 */
export function StudioEnv({ size = 256, intensity = 0.85 }: { size?: number; intensity?: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    const studio = new THREE.Scene();
    const disposables: { dispose(): void }[] = [];
    for (const p of PANELS) {
      const geo = p.form === 'ring' ? new THREE.RingGeometry(0.5, 1, 48) : new THREE.PlaneGeometry(1, 1);
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.intensity), side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...p.position);
      mesh.scale.set(p.scale[0], p.scale[1], 1);
      if (p.target) mesh.lookAt(0, 0, 0);
      if (p.rotX) mesh.rotation.x = p.rotX;
      studio.add(mesh);
      disposables.push(geo, mat);
    }
    const pmrem = new THREE.PMREMGenerator(gl);
    const rt = pmrem.fromScene(studio, 0, 0.1, 100, { size });
    pmrem.dispose();
    disposables.forEach((d) => d.dispose());
    scene.environment = rt.texture;
    scene.environmentIntensity = intensity;
    return () => { if (scene.environment === rt.texture) scene.environment = null; rt.dispose(); };
  }, [gl, scene, size, intensity]);

  return null;
}
