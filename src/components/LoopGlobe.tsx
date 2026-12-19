import { useEffect, useRef } from 'react';

/**
 * Home page picture: a 3D globe of dots (nearby shops), a few shops linked by
 * arcs with small parcels moving along them, and a golden loop ring around it.
 * It turns slowly and tilts toward the mouse.
 *
 * Kept light on purpose:
 *  - lives only inside the home page's top section (not fixed to the window);
 *  - draws only while that section is on screen and the tab is open;
 *  - with "reduce motion" it draws one still picture and stops;
 *  - about 800 dots a frame on one canvas, at most 2x pixel density.
 */
const N = 620;
const GREEN = [24, 121, 78];
const LIGHT = [140, 200, 165];
const GOLD = [212, 164, 58];

type V = [number, number, number];

function sphere(n: number): V[] {
  const pts: V[] = [];
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    pts.push([Math.cos(g * i) * r, y, Math.sin(g * i) * r]);
  }
  return pts;
}

function slerp(a: V, b: V, t: number): V {
  const dot = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const om = Math.acos(dot) || 1e-6;
  const sa = Math.sin((1 - t) * om) / Math.sin(om);
  const sb = Math.sin(t * om) / Math.sin(om);
  // Lift the middle of the arc a little off the surface.
  const lift = 1 + Math.sin(Math.PI * t) * 0.12;
  return [(a[0] * sa + b[0] * sb) * lift, (a[1] * sa + b[1] * sb) * lift, (a[2] * sa + b[2] * sb) * lift];
}

const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
const mix = (a: number[], b: number[], t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t));

export function LoopGlobe() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    if (!canvas || !box) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const dots = sphere(N);
    // Shops on the globe and the trades between them.
    const nodes = [40, 131, 205, 288, 377, 450, 533].map((i) => dots[i]);
    const links: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0], [1, 4], [2, 5]];
    const arcs = links.map(([a, b]) => Array.from({ length: 25 }, (_, k) => slerp(nodes[a], nodes[b], k / 24)));

    let w = 0, h = 0, cx = 0, cy = 0, R = 0, fade = 1;
    let rotY = 0.6, tiltX = 0, tiltY = 0, wantX = 0, wantY = 0, t = 0;
    let frame = 0, visible = true, last = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = box.clientWidth;
      h = box.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const wide = w >= 760;
      cx = wide ? w * 0.74 : w * 0.8;
      cy = wide ? h * 0.5 : h * 0.34;
      R = wide ? Math.min(h * 0.34, w * 0.2) : Math.min(w * 0.3, h * 0.3);
      fade = wide ? 1 : 0.55; // on phones it sits behind the words, so softer
      draw();
    };

    const project = (p: V, ca: number, sa: number, cb: number, sb: number) => {
      // turn around the up axis, then tilt toward the viewer
      const x1 = p[0] * ca + p[2] * sa;
      const z1 = -p[0] * sa + p[2] * ca;
      const y2 = p[1] * cb - z1 * sb;
      const z2 = p[1] * sb + z1 * cb;
      const s = 3 / (3 - z2);
      return { x: cx + x1 * R * s, y: cy + y2 * R * s, z: z2, s };
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const ay = rotY + tiltY, ax = -0.32 + tiltX;
      const ca = Math.cos(ay), sa = Math.sin(ay), cb = Math.cos(ax), sb = Math.sin(ax);

      // The loop ring (tilted, turning the other way). Back half first.
      const ring: { x: number; y: number; z: number; s: number }[] = [];
      const ringTilt = 0.42, rr = 1.42;
      for (let i = 0; i < 110; i++) {
        const a = (i / 110) * Math.PI * 2 - t * 0.25;
        const p: V = [Math.cos(a) * rr, Math.sin(a) * rr * Math.sin(ringTilt), Math.sin(a) * rr * Math.cos(ringTilt)];
        ring.push(project(p, Math.cos(0.3), Math.sin(0.3), cb, sb));
      }
      const ringDot = (q: { x: number; y: number; z: number; s: number }) => {
        const front = (q.z + rr) / (2 * rr);
        ctx.fillStyle = rgba(GOLD, (0.18 + 0.7 * front) * fade);
        ctx.beginPath();
        ctx.arc(q.x, q.y, (0.9 + 1.6 * front) * q.s, 0, Math.PI * 2);
        ctx.fill();
      };
      for (const q of ring) if (q.z < 0) ringDot(q);

      // Soft body so the globe reads as a solid ball.
      const glow = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
      glow.addColorStop(0, `rgba(255,255,255,${0.75 * fade})`);
      glow.addColorStop(1, `rgba(206,234,218,${0.35 * fade})`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();

      const pts = dots.map((d) => project(d, ca, sa, cb, sb));
      const dot = (q: { x: number; y: number; z: number; s: number }) => {
        const front = (q.z + 1) / 2;
        ctx.fillStyle = rgba(mix(LIGHT, GREEN, front), (0.15 + 0.75 * front) * fade);
        ctx.beginPath();
        ctx.arc(q.x, q.y, (0.6 + 1.5 * front) * q.s, 0, Math.PI * 2);
        ctx.fill();
      };
      for (const q of pts) if (q.z < 0) dot(q);
      for (const q of pts) if (q.z >= 0) dot(q);

      // Trades: arcs between shops, with a parcel moving along each.
      ctx.lineWidth = 1.3;
      arcs.forEach((arc, k) => {
        const ps = arc.map((p) => project(p, ca, sa, cb, sb));
        for (let i = 1; i < ps.length; i++) {
          const z = (ps[i].z + ps[i - 1].z) / 2;
          if (z < -0.1) continue;
          ctx.strokeStyle = rgba(GREEN, (0.12 + 0.4 * (z + 1) / 2) * fade);
          ctx.beginPath();
          ctx.moveTo(ps[i - 1].x, ps[i - 1].y);
          ctx.lineTo(ps[i].x, ps[i].y);
          ctx.stroke();
        }
        const u = (t * 0.18 + k * 0.37) % 1;
        const q = project(slerp(arc[0], arc[arc.length - 1], u), ca, sa, cb, sb);
        if (q.z > -0.05) {
          ctx.fillStyle = rgba(GOLD, 0.95 * fade);
          ctx.beginPath();
          ctx.arc(q.x, q.y, 2.4 * q.s, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      for (const n of nodes) {
        const q = project(n, ca, sa, cb, sb);
        if (q.z < 0) continue;
        ctx.fillStyle = rgba(GREEN, 0.16 * fade);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 9 * q.s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(GREEN, 0.95 * fade);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 3.6 * q.s, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const q of ring) if (q.z >= 0) ringDot(q);
    };

    const tick = (now: number) => {
      frame = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      t += dt;
      rotY += dt * 0.18;
      tiltX += (wantX - tiltX) * 0.06;
      tiltY += (wantY - tiltY) * 0.06;
      draw();
      if (visible && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const start = () => {
      if (calm || frame || !visible || document.hidden) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = box.getBoundingClientRect();
      wantY = ((e.clientX - r.left) / r.width - 0.5) * 0.9;
      wantX = ((e.clientY - r.top) / r.height - 0.5) * 0.5;
    };
    const onLeave = () => {
      wantX = 0;
      wantY = 0;
    };
    const onVis = () => (document.hidden ? stop() : start());

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(box);
    box.addEventListener('pointermove', onMove, { passive: true });
    box.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVis);
    start();
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  return <canvas ref={ref} className="loop-globe" aria-hidden="true" data-testid="loop-globe" />;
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
