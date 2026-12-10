'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';

/**
 * Bloom → AgX tone mapping → vignette, driven straight from `postprocessing`.
 * (The @react-three/postprocessing wrapper also bundles an ambient-occlusion pass we don't use.)
 */
export function Effects() {
  const { gl, scene, camera, size } = useThree();

  const composer = useMemo(() => {
    const c = new EffectComposer(gl, { multisampling: 4, frameBufferType: THREE.HalfFloatType });
    c.addPass(new RenderPass(scene, camera));
    c.addPass(new EffectPass(
      camera,
      new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.5, luminanceSmoothing: 0.2, intensity: 0.75, radius: 0.55 }),
      new ToneMappingEffect({ mode: ToneMappingMode.AGX }),
      new VignetteEffect({ offset: 0.32, darkness: 0.55 }),
    ));
    return c;
  }, [gl, scene, camera]);

  useEffect(() => () => composer.dispose(), [composer]);
  useEffect(() => { composer.setSize(size.width, size.height); }, [composer, size]);

  // Priority 1 takes over rendering from R3F for this canvas.
  useFrame((_, dt) => { composer.render(dt); }, 1);
  return null;
}
