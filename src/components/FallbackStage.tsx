'use client';

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from 'react';

const FRAMES = 16;
const src = (set: 'frame', i: number) => `/fallback/${set}-${String(i).padStart(2, '0')}.webp`;

/**
 * Static alternative to the WebGL hero for devices without WebGL2, data-saver users,
 * or a lost GPU context: a pre-rendered 16-frame turntable that still rotates on drag.
 */
export function FallbackStage() {
  const set = 'frame';
  const [angle, setAngle] = useState(0);
  const drag = useRef<{ x: number; a: number } | null>(null);

  useEffect(() => {
    // Warm the cache so rotation is instant.
    for (let i = 0; i < FRAMES; i++) { const im = new Image(); im.src = src('frame', i); }
  }, []);

  const i = ((Math.round(angle) % FRAMES) + FRAMES) % FRAMES;
  return (
    <div
      className="fallback"
      role="img"
      aria-label="Pre-rendered turntable of the illustrative 3D-printed drone. Drag or use arrow keys to rotate."
      tabIndex={0}
      onPointerDown={(e) => { drag.current = { x: e.clientX, a: angle }; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (drag.current) setAngle(drag.current.a + (e.clientX - drag.current.x) / 28); }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') setAngle((a) => a - 1);
        if (e.key === 'ArrowRight') setAngle((a) => a + 1);
      }}
    >
      <img src={src(set, i)} alt="" draggable={false} width={640} height={640} />
    </div>
  );
}
