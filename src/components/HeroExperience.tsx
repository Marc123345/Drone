'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { assembly, BUILD_LAYERS, flight, input, intro, scroll } from './scene/state';
import { FallbackStage } from './FallbackStage';
import type { Tier } from './scene/Scene';

const loadScene = () => import('./scene/Scene');
// Start fetching the 3D bundle as soon as this module runs, not after the tier check re-renders.
if (typeof window !== 'undefined') void loadScene();
const Scene = dynamic(loadScene, { ssr: false });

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

/** Timeline marks (s) where each caption step starts; the last entry is the end of step 03. */
const STEP_TIMES = [0, 3.0, 4.7, 6.3];
const STEPS = [
  { n: '01', title: 'Print', body: 'One-piece frame, printed layer by layer.' },
  { n: '02', title: 'Assemble', body: 'Motors, electronics and battery bolt on.' },
  { n: '03', title: 'Fly', body: 'Lighter airframe, ready for the mission.' },
];

/** Fills each caption's progress bar from the timeline clock (no React re-render per frame). */
function paintSteps(list: HTMLOListElement | null, t: number) {
  list?.querySelectorAll<HTMLLIElement>('.step').forEach((li, i) => {
    const f = Math.min(1, Math.max(0, (t - STEP_TIMES[i]) / (STEP_TIMES[i + 1] - STEP_TIMES[i])));
    li.style.setProperty('--p', f.toFixed(3));
    li.classList.toggle('is-active', f > 0 && f < 1);
    li.classList.toggle('is-done', f >= 1);
  });
}

/** Camera + part pose for the finished hero shot, per layout. */
function heroPose(mobile: boolean) {
  return mobile
    ? { camX: 0, camY: 0.5, camZ: 15, tX: 0.2, tY: 3.25, tZ: 0, yaw: -0.62, pitch: 0.42, roll: 0 }
    : { camX: 0, camY: 0.5, camZ: 11.4, tX: -1.4, tY: 0.2, tZ: 0, yaw: -0.62, pitch: 0.42, roll: 0 };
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
  const [activeHotspot, setActiveHotspot] = useState<string | null>(null);
  const [inView, setInView] = useState(true);
  const [progress, setProgress] = useState(0);
  const stepsEl = useRef<HTMLOListElement>(null);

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
    input.dragYaw = 0; input.dragPitch = 0;
    setExploded(false);
    setActiveHotspot(null);
    const mobile = innerWidth <= 760;
    const pose = heroPose(mobile);

    if (reducedMotion) {
      gsap.set(scroll, { ...pose, reveal: 1, ghost: 0, slice: 0, plate: 0, build: 1, layers: 0, spin: 0 });
      paintSteps(stepsEl.current, STEP_TIMES[3]);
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
    // 01 Print: layer formation with a slow orbit around the build plate.
    tl.to(scroll, { build: 1, duration: 2.6, ease: 'none' }, 0.3)
      .to(scroll, { camX: mobile ? -2.6 : -4.2, camY: 1.6, camZ: mobile ? 11.5 : 12, yaw: 0.05, duration: 2.8, ease: 'sine.inOut' }, 0.2)
      .to(scroll, { ghost: 0, slice: 0, plate: 0, duration: 0.7 }, 2.7)
      .to(scroll, { layers: 0, duration: 1.0, ease: 'power1.out' }, 2.9)
      .to(scroll, { ...pose, duration: 1.6, ease: 'power3.inOut' }, 2.7)
      // 02 Assemble: bought-in hardware fits once the frame comes off the plate.
      .to(assembly, { fit: 1, duration: 1.7, ease: 'power1.inOut' }, STEP_TIMES[1])
      // 03 Fly: props spin up, it lifts into a hover, then slowly turns to show every side.
      .to(flight, { spin: 1, duration: 0.8, ease: 'power2.in' }, STEP_TIMES[2])
      .to(flight, { hover: 1, duration: 1.3, ease: 'power2.inOut' }, STEP_TIMES[2] + 0.3)
      .to(scroll, { spin: 0.14, duration: 1.5, ease: 'power1.in' }, STEP_TIMES[3] - 0.4);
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

  // Static tier has no timeline: show every step as complete.
  useEffect(() => { if (tier === 'static') paintSteps(stepsEl.current, STEP_TIMES[3]); }, [tier]);

  // Step captions follow the timeline: 01 Print → 02 Assemble → 03 Fly.
  useEffect(() => {
    const tick = () => { const tl = buildTl.current; if (tl) paintSteps(stepsEl.current, tl.isActive() || tl.progress() < 1 ? tl.time() : STEP_TIMES[3]); };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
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

  const is3D = tier === 'full' || tier === 'lite';

  return (
    <>
      <header className="site-header">
        <a className="brand" href={SITE_URL} aria-label="Tronix3D home">tronix<span>3D</span></a>
        <nav aria-label="Primary" className="site-nav">
          <a href={SITE_URL}>Capabilities</a>
          <a href={SITE_URL}>Industries</a>
          <a href="https://tronix3d.com/about-us/">Company</a>
        </nav>
      </header>

      <section
        ref={stage}
        className={`hero-stage ${tier ? 'is-ready' : ''} ${ready || tier === 'static' ? 'is-gl-ready' : ''} ${building ? 'is-building' : ''}`}
        aria-label="Tronix3D: from powder to flight"
      >
        <div className="stage-gl">
          {is3D && (
            <Scene
              tier={tier as Tier}
              active={inView}
              exploded={exploded}
              showHotspots={false}
              activeHotspot={activeHotspot}
              onHotspot={setActiveHotspot}
              reducedMotion={reducedMotion}
              onReady={() => setReady(true)}
              onProgress={setProgress}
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
            <span className="line"><span>From powder</span></span>
            <span className="line"><span>to flight.</span></span>
          </h1>
          <p className="lede">We 3D print drone frames and airframe parts for defense and UAS teams. One-piece designs, fewer fasteners, lighter builds.</p>
          <div className="actions">
            <a className="cta" href={QUOTE_URL}>
              <span className="cta-body">
                <span className="cta-rim" aria-hidden />
                <span className="cta-face" aria-hidden />
                <span className="cta-chev" aria-hidden><Chevrons /></span>
                <span className="cta-label">Start your project</span>
                <span className="cta-hatch" aria-hidden><i /><i /><i /></span>
                <span className="cta-line" aria-hidden />
              </span>
            </a>
          </div>
        </div>

        <div className="story">
          <ol className="steps" ref={stepsEl} aria-label="What you are watching">
            {STEPS.map((st) => (
              <li key={st.n} className="step">
                <span className="step-bar" aria-hidden><span /></span>
                <span className="step-head mono"><span className="step-n"><b>[</b>{st.n}<b>]</b></span> {st.title}</span>
                <span className="step-body">{st.body}</span>
              </li>
            ))}
          </ol>
          {is3D && !reducedMotion && (
            <button type="button" className="cta-2 mono" onClick={playBuild} disabled={!ready} aria-label="Replay build">
              <span className="cta-2-body">
                <span className="cta-2-face" aria-hidden />
                <span className="cta-2-accent" aria-hidden />
                <span className="cta-2-ticks" aria-hidden />
                <span className="cta-2-label">Replay build</span>
                <svg className="cta-2-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden><path d="M4 11a8 8 0 1 1 2 6M4 4v7h7" /></svg>
              </span>
            </button>
          )}
        </div>
      </section>
    </>
  );
}

function Chevrons() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" aria-hidden>
      <path d="M4 6l6 6-6 6M12 6l6 6-6 6" />
    </svg>
  );
}
