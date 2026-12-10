'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useProgress } from '@react-three/drei';
import { assembly, BUILD_LAYERS, flight, input, intro, scroll } from './scene/state';
import { FallbackStage } from './FallbackStage';
import type { Tier } from './scene/Scene';

const Scene = dynamic(() => import('./scene/Scene'), { ssr: false });

const QUOTE_URL = 'https://tronix3d.com/get-a-quote';
const SITE_URL = 'https://tronix3d.com/';

type FullTier = Tier | 'static';

function detectTier(): FullTier {
  const q = new URLSearchParams(location.search).get('tier');
  if (q === 'static' || q === 'lite' || q === 'full') return q;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'static';
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData || (nav.deviceMemory && nav.deviceMemory <= 2)) return 'static';
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse || (navigator.hardwareConcurrency || 4) <= 4 || innerWidth < 900) return 'lite';
  return 'full';
}

/** Camera + part pose for the finished hero shot, per layout. */
function heroPose(mobile: boolean) {
  return mobile
    ? { camX: 0, camY: 0.5, camZ: 15, tX: 0.2, tY: 3.25, tZ: 0, yaw: -0.62, pitch: 0.42, roll: 0 }
    : { camX: 0, camY: 0.5, camZ: 11.2, tX: -1.05, tY: 0.3, tZ: 0, yaw: -0.62, pitch: 0.42, roll: 0 };
}

export default function HeroExperience() {
  const stage = useRef<HTMLElement>(null);
  const layerOut = useRef<HTMLSpanElement>(null);
  const buildOut = useRef<HTMLSpanElement>(null);
  const buildTl = useRef<gsap.core.Timeline | null>(null);

  const [tier, setTier] = useState<FullTier | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [ready, setReady] = useState(false);
  const [building, setBuilding] = useState(false);
  const [exploded, setExploded] = useState(false);
  const [hotspots, setHotspots] = useState(true);
  const [activeHotspot, setActiveHotspot] = useState<string | null>(null);
  const [inView, setInView] = useState(true);
  const { progress } = useProgress();

  useEffect(() => {
    const rm = matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(rm.matches);
    setTier(detectTier());
    const on = () => setReducedMotion(rm.matches);
    rm.addEventListener('change', on);
    return () => rm.removeEventListener('change', on);
  }, []);

  // Pause rendering when the hero is off screen.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  /**
   * The signature sequence, played on load and on "Replay build":
   * digital model on the build plate → layer-by-layer formation → finished metal part,
   * with the camera travelling from a high build-chamber angle down to the hero shot.
   */
  const playBuild = useCallback(() => {
    buildTl.current?.kill();
    setExploded(false);
    setActiveHotspot(null);
    const mobile = innerWidth <= 760;
    const pose = heroPose(mobile);

    if (reducedMotion) {
      gsap.set(scroll, { ...pose, reveal: 1, ghost: 0, slice: 0, plate: 0, build: 1, layers: 0, spin: 0 });
      gsap.set(intro, { reveal: 1, ghost: 0, dolly: 0 });
      gsap.set(assembly, { fit: 1 });
      gsap.set(flight, { spin: 0, hover: 0 });
      setBuilding(false);
      return;
    }

    setBuilding(true);
    // Start: blueprint hologram, sliced, standing on the plate, seen from above.
    gsap.set(intro, { reveal: 1, ghost: 0, dolly: 0 });
    gsap.set(assembly, { fit: 0 });
    gsap.set(flight, { spin: 0, hover: 0 });
    gsap.set(scroll, {
      camX: mobile ? 3.2 : 4.6, camY: 6.2, camZ: mobile ? 12.5 : 13.5,
      tX: pose.tX * 1.08, tY: pose.tY - 0.4, tZ: 0,
      yaw: 0.35, pitch: 0, roll: 0,
      reveal: 1, ghost: 1, slice: 1, plate: 1, build: 0, layers: 1, spin: 0,
    });

    const tl = gsap.timeline({ defaults: { ease: 'power2.inOut' }, onComplete: () => setBuilding(false) });
    // Layer formation with a slow orbit around the build plate.
    tl.to(scroll, { build: 1, duration: 3.6, ease: 'none' }, 0.5)
      .to(scroll, { camX: mobile ? -2.6 : -4.2, camY: 1.6, camZ: mobile ? 11.5 : 12, yaw: 0.05, duration: 3.6, ease: 'sine.inOut' }, 0.3)
      // Finish: hologram and plate fall away, layer lines polish out, camera settles on the hero shot.
      .to(scroll, { ghost: 0, slice: 0, plate: 0, duration: 0.9 }, 3.9)
      .to(scroll, { layers: 0, duration: 1.2, ease: 'power1.out' }, 4.1)
      .to(scroll, { ...pose, duration: 1.8, ease: 'power3.inOut' }, 3.9)
      // Motors, electronics, battery and props aren't printed: they fit once the frame comes off the plate.
      .to(assembly, { fit: 1, duration: 2.0, ease: 'power1.inOut' }, 4.5)
      // Then it comes alive: props spin up and it lifts into a hover.
      .to(flight, { spin: 1, duration: 1.0, ease: 'power2.in' }, 6.4)
      .to(flight, { hover: 1, duration: 1.6, ease: 'power2.inOut' }, 6.9);
    buildTl.current = tl;
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __build: gsap.core.Timeline }).__build = tl;
  }, [reducedMotion]);

  useEffect(() => {
    if (ready) playBuild();
    return () => { buildTl.current?.kill(); };
  }, [ready, playBuild]);

  // Keep framing right if the layout flips between desktop and mobile.
  useEffect(() => {
    const mq = matchMedia('(max-width: 760px)');
    const on = () => { if (!buildTl.current?.isActive()) gsap.to(scroll, { ...heroPose(mq.matches), duration: 0.8 }); };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Live build readout.
  useEffect(() => {
    let last = -1;
    const tick = () => {
      const layer = Math.round(scroll.build * BUILD_LAYERS);
      if (layer === last) return;
      last = layer;
      if (layerOut.current) layerOut.current.textContent = String(layer).padStart(4, '0');
      if (buildOut.current) buildOut.current.textContent = `${Math.round(scroll.build * 100)}%`;
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  // Drag to inspect. Touch keeps vertical page scroll (touch-action: pan-y).
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let lx = 0, ly = 0, id = -1;
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, a')) return;
      id = e.pointerId; lx = e.clientX; ly = e.clientY; input.dragging = true;
      el.classList.add('is-dragging');
    };
    const move = (e: PointerEvent) => {
      input.px = (e.clientX / innerWidth - 0.5) * 2;
      input.py = (e.clientY / innerHeight - 0.5) * 2;
      if (e.pointerId !== id) return;
      input.dragYaw += (e.clientX - lx) * 0.008;
      if (e.pointerType !== 'touch') input.dragPitch = Math.max(-0.9, Math.min(0.9, input.dragPitch + (e.clientY - ly) * 0.006));
      lx = e.clientX; ly = e.clientY;
    };
    const up = () => { id = -1; input.dragging = false; el.classList.remove('is-dragging'); };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  const resetView = () => { gsap.to(input, { dragYaw: 0, dragPitch: 0, duration: 0.9, ease: 'power3.inOut' }); };

  const onStageKey = (e: React.KeyboardEvent) => {
    const step = 0.15;
    if (e.key === 'ArrowLeft') input.dragYaw -= step;
    else if (e.key === 'ArrowRight') input.dragYaw += step;
    else if (e.key === 'ArrowUp') input.dragPitch = Math.max(-0.9, input.dragPitch - step);
    else if (e.key === 'ArrowDown') input.dragPitch = Math.min(0.9, input.dragPitch + step);
    else if (e.key.toLowerCase() === 'e') setExploded((x) => !x);
    else if (e.key === '0') resetView();
    else return;
    e.preventDefault();
  };

  const is3D = tier === 'full' || tier === 'lite';
  const controlsOn = is3D && ready && !building;

  return (
    <>
      <header className="site-header">
        <a className="brand" href={SITE_URL} aria-label="Tronix3D home">tronix<span>3D</span></a>
        <nav aria-label="Primary" className="site-nav">
          <a href={SITE_URL}>Capabilities</a>
          <a href={SITE_URL}>Industries</a>
          <a href="https://tronix3d.com/about-us/">Company</a>
        </nav>
        <a className="btn btn-ghost header-cta" href={QUOTE_URL}>Start your project <Arrow /></a>
      </header>

      <section
        ref={stage}
        className={`hero-stage ${ready || tier === 'static' ? 'is-ready' : ''} ${exploded ? 'is-exploded' : ''} ${building ? 'is-building' : ''}`}
        aria-label="Tronix3D: engineering beyond limits"
      >
        <div className="stage-gl">
          {is3D && (
            <Scene
              tier={tier as Tier}
              active={inView}
              exploded={exploded}
              showHotspots={hotspots && controlsOn}
              activeHotspot={activeHotspot}
              onHotspot={setActiveHotspot}
              reducedMotion={reducedMotion}
              onReady={() => setReady(true)}
              onContextLost={() => setTier('static')}
            />
          )}
          {tier === 'static' && <FallbackStage />}
        </div>

        {is3D && !ready && (
          <div className="loader" role="status" aria-live="polite">
            <span className="mono">Loading component</span>
            <span className="loader-bar"><span style={{ transform: `scaleX(${progress / 100})` }} /></span>
            <span className="mono">{Math.round(progress)}%</span>
          </div>
        )}

        <div className="frame" aria-hidden>
          <span className="tick tl" /><span className="tick tr" /><span className="tick bl" /><span className="tick br" />
        </div>

        <div className="fig mono" aria-hidden>
          <span>Fig. 01</span>
          <span>Printed FPV quadcopter</span>
          <span className="dim">Illustrative component</span>
        </div>

        {/* Live readout while the part forms */}
        <div className={`readout mono ${building ? 'is-on' : ''}`} aria-hidden>
          <div><span className="dim">Layer</span> <span ref={layerOut}>0000</span><span className="dim"> / {BUILD_LAYERS}</span></div>
          <div><span className="dim">Build</span> <span ref={buildOut}>0%</span></div>
          <div className="dim">Simulated build</div>
        </div>

        <div className="hero-copy">
          <p className="eyebrow mono">Additive manufacturing for defense &amp; UAS <span>·</span> Pittsburgh, PA</p>
          <h1 className="display" data-gl-headline>
            <span className="line"><span>Engineering</span></span>
            <span className="line"><span>beyond limits.</span></span>
          </h1>
          <p className="lede">Drone airframe parts, printed in Pittsburgh: lighter, stronger and ready to fly, from prototype to production.</p>
          <div className="actions">
            <a className="btn btn-primary" href={QUOTE_URL}>Start your project <Arrow /></a>
            <a className="btn btn-link" href={SITE_URL}>Explore our capabilities</a>
          </div>
        </div>

        {is3D && (
          <div className={`inspect ${controlsOn ? 'is-on' : ''}`} role="group" aria-label="Inspect the component">
            <div className="seg" role="group" aria-label="Assembly view">
              <button type="button" aria-pressed={!exploded} onClick={() => setExploded(false)}>Assembled</button>
              <button type="button" aria-pressed={exploded} onClick={() => setExploded(true)}>Exploded</button>
            </div>
            <button type="button" className="icon-btn" aria-pressed={hotspots} onClick={() => setHotspots((h) => !h)} title="Toggle annotations">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="8.5" strokeDasharray="2 3" /></svg>
              <span className="sr-only">Annotations</span>
            </button>
            <button type="button" className="icon-btn" onClick={playBuild} title="Replay build">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M4 20h16M6 16h12M8 12h8M10 8h4" /></svg>
              <span className="sr-only">Replay build</span>
            </button>
            <button type="button" className="icon-btn" onClick={resetView} title="Reset view">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M4 11a8 8 0 1 1 2 6M4 4v7h7" /></svg>
              <span className="sr-only">Reset view</span>
            </button>
            <button type="button" className="hint mono" onKeyDown={onStageKey} aria-label="Rotate the component: focus here and use arrow keys. E toggles the exploded view, 0 resets.">
              Drag to inspect <span className="dim">· ← → keys</span>
            </button>
          </div>
        )}
      </section>
    </>
  );
}

function Arrow() {
  return (
    <svg className="arrow" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <path d="M5 19 19 5M8 5h11v11" />
    </svg>
  );
}
