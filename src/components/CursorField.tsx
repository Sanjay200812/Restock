import { useEffect, useRef } from 'react';

/**
 * Home page background: a field of short dashes that turn to point at the mouse,
 * brightest in a soft ring around it, in the site's greens and a little amber.
 *
 * Kept light on purpose:
 *  - only with a mouse (not on phones or tablets) and never with "reduce motion";
 *  - draws only while the mouse moves or the ring is fading, then stops completely;
 *  - one small canvas the size of the window, at most 2× pixel density;
 *  - only the dashes near the mouse are drawn each frame.
 */
const GAP = 30; // space between dashes
const RING = 150; // ring radius
const SPREAD = 85; // ring softness
const REACH = RING + SPREAD * 2.4;
const COLORS = ['#18794e', '#2a9a66', '#46b583', '#7cc49a', '#d4a43a', '#2a9a66'];

export function CursorField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!fine.matches || calm.matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0;
    let h = 0;
    let points: { x: number; y: number }[] = [];
    const target = { x: -9999, y: -9999 };
    const cur = { x: -9999, y: -9999 };
    let strength = 0; // 0 = hidden, 1 = shown
    let wanted = 0;
    let frame = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // A grid with a small fixed wobble, so it looks hand-placed but never moves.
      points = [];
      let seed = 7;
      const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
      for (let y = GAP / 2; y < h + GAP; y += GAP) {
        for (let x = GAP / 2; x < w + GAP; x += GAP) points.push({ x: x + rand() * 10, y: y + rand() * 10 });
      }
      draw();
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      if (strength < 0.01) return;
      ctx.lineCap = 'round';
      for (const p of points) {
        const dx = p.x - cur.x;
        const dy = p.y - cur.y;
        if (dx > REACH || dx < -REACH || dy > REACH || dy < -REACH) continue;
        const d = Math.hypot(dx, dy);
        if (d > REACH || d < 6) continue;
        const ring = Math.exp(-((d - RING) * (d - RING)) / (2 * SPREAD * SPREAD));
        const a = ring * strength;
        if (a < 0.04) continue;
        const angle = Math.atan2(dy, dx);
        const len = 1.5 + 6.5 * ring;
        const ux = Math.cos(angle) * len * 0.5;
        const uy = Math.sin(angle) * len * 0.5;
        // Colour follows the angle around the mouse, like a soft colour wheel.
        const c = COLORS[Math.floor(((angle + Math.PI) / (Math.PI * 2)) * COLORS.length) % COLORS.length];
        ctx.globalAlpha = Math.min(0.85, a);
        ctx.strokeStyle = c;
        ctx.lineWidth = 1.4 + ring * 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x - ux, p.y - uy);
        ctx.lineTo(p.x + ux, p.y + uy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    const tick = () => {
      frame = 0;
      // Follow the mouse with a gentle lag, and fade in or out.
      cur.x += (target.x - cur.x) * 0.16;
      cur.y += (target.y - cur.y) * 0.16;
      strength += (wanted - strength) * 0.1;
      draw();
      const moving = Math.abs(target.x - cur.x) > 0.4 || Math.abs(target.y - cur.y) > 0.4 || Math.abs(wanted - strength) > 0.01;
      if (moving && !document.hidden) frame = requestAnimationFrame(tick);
      else if (wanted === 0) {
        strength = 0;
        draw();
      }
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (strength < 0.01) {
        // Start where the mouse is, instead of sliding in from a corner.
        cur.x = e.clientX;
        cur.y = e.clientY;
      }
      target.x = e.clientX;
      target.y = e.clientY;
      wanted = 1;
      wake();
    };
    const onLeave = () => {
      wanted = 0;
      wake();
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
    };
  }, []);

  return <canvas ref={ref} className="cursor-field" aria-hidden="true" data-testid="cursor-field" />;
}

/**
 * A soft light that follows the mouse across cards marked "spot" (store cards,
 * item cards, search results). One listener for the whole page, at most one
 * update per frame, mouse only.
 */
export function useSpotlight() {
  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    let last: { el: HTMLElement; x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = (e.target as Element | null)?.closest?.('.spot') as HTMLElement | null;
      if (!el) return;
      last = { el, x: e.clientX, y: e.clientY };
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!last) return;
        const r = last.el.getBoundingClientRect();
        last.el.style.setProperty('--mx', `${last.x - r.left}px`);
        last.el.style.setProperty('--my', `${last.y - r.top}px`);
      });
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onMove);
    };
  }, []);
}
