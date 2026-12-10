'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';

/**
 * Draws the hero headline INTO the 3D scene, pixel-aligned with the real <h1>,
 * on a camera-locked plane behind the part — so the metal passes in front of the type.
 * The DOM <h1> stays in place (transparent) for layout, selection, SEO and screen readers.
 */
export const HEADLINE_LAYER = 1;

export function Headline({ selector = '[data-gl-headline]' }: { selector?: string }) {
  const { camera, size, gl } = useThree();
  const mesh = useRef<THREE.Mesh>(null);
  const shown = useRef(0);
  const born = useRef<number | null>(null);

  const { canvas, texture, material } = useMemo(() => {
    const canvas = document.createElement('canvas');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uMap: { value: texture }, uShow: { value: 0 }, uGain: { value: 1.42 } },
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D uMap;uniform float uShow,uGain;varying vec2 vUv;
void main(){
  // Wipe up from the bottom with a slight rise, like the type is being printed in.
  float edge=smoothstep(vUv.y-.06,vUv.y,uShow*1.15-.08);
  vec4 c=texture2D(uMap,vUv+vec2(0.,-(1.-uShow)*.012));
  gl_FragColor=vec4(c.rgb*uGain,c.a*edge);
  #include <colorspace_fragment>
}`,
    });
    return { canvas, texture, material };
  }, []);

  useEffect(() => {
    camera.layers.enable(HEADLINE_LAYER);
    let cancelled = false;
    const draw = async () => {
      await document.fonts.ready;
      if (cancelled) return;
      const h1 = document.querySelector<HTMLElement>(selector);
      const host = gl.domElement.getBoundingClientRect();
      if (!h1 || !host.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(host.width * dpr);
      canvas.height = Math.round(host.height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const cs = getComputedStyle(h1);
      const fontSize = parseFloat(cs.fontSize);
      const lineHeight = parseFloat(cs.lineHeight) || fontSize * 0.9;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, host.width, host.height);
      ctx.font = `${cs.fontWeight} ${fontSize}px ${cs.fontFamily}`;
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'alphabetic';
      h1.querySelectorAll<HTMLElement>('.line').forEach((line) => {
        const r = line.getBoundingClientRect();
        // Text starts at the inner span (after any indent); its transform only moves it vertically.
        const left = (line.firstElementChild ?? line).getBoundingClientRect().left;
        const text = line.textContent ?? '';
        const m = ctx.measureText(text);
        const asc = m.fontBoundingBoxAscent ?? fontSize * 0.9;
        const desc = m.fontBoundingBoxDescent ?? fontSize * 0.25;
        const baseline = r.top - host.top + (lineHeight - (asc + desc)) / 2 + asc;
        ctx.fillText(text, left - host.left, baseline);
      });
      texture.needsUpdate = true;
      h1.classList.add('is-gl');
    };
    draw();
    const ro = new ResizeObserver(() => draw());
    ro.observe(gl.domElement);
    return () => { cancelled = true; ro.disconnect(); document.querySelector(selector)?.classList.remove('is-gl'); };
  }, [camera, gl, canvas, texture, selector, size.width, size.height]);

  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame((state, dt) => {
    const m = mesh.current;
    if (!m) return;
    const cam = camera as THREE.PerspectiveCamera;
    // Sit well behind the part, scaled to exactly fill the viewport at that depth.
    const d = cam.position.length() + 3.2;
    const h = 2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    m.scale.set(h * cam.aspect, h, 1);
    cam.getWorldDirection(tmp);
    m.position.copy(cam.position).addScaledVector(tmp, d);
    m.quaternion.copy(cam.quaternion);
    if (born.current === null) born.current = state.clock.elapsedTime;
    const t = state.clock.elapsedTime - born.current;
    shown.current = THREE.MathUtils.damp(shown.current, t > 0.25 ? 1 : 0, 2.4, dt);
    material.uniforms.uShow.value = shown.current;
  });

  return (
    <mesh ref={mesh} layers={HEADLINE_LAYER} renderOrder={-5} frustumCulled={false} material={material}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
