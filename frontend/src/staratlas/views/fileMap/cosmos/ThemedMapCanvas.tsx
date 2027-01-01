import { useEffect, useRef } from 'react';
import { DEPTH_OF, LAYER_OF, MAP_THEMES } from '../mapThemes';
import type { CosmosData, CosmosLayer, CosmosLevel, CosmosNode } from './cosmosModel';
import type { FlatContext, FlatPoint, FlatRenderer } from './flatTypes';
import { tideRenderer } from './renderers/tide';
import { orangeRenderer } from './renderers/orange';
import type { MotifKey } from '../../../domain/types';

const TAU = Math.PI * 2;
const CAM = 4.4;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (t: number) => t * t * (3 - 2 * t);
const BASE_UNIT: Record<CosmosLevel, number> = { 0: 0.32, 1: 0.37, 2: 0.48, 3: 0.82 };
const SHELL_V: Record<CosmosLayer, number> = { inner: 0.015, middle: -0.012, tools: 0.022, outer: 0.008, field: -0.006 };

const SPRITES = new Map<string, HTMLCanvasElement>();
function hexRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}
function sprite(hex: string, hot = false) {
  const id = hex + (hot ? ':hot' : '');
  let s = SPRITES.get(id);
  if (!s) {
    const size = 128, c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    const rgb = hexRgb(hex);
    const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gr.addColorStop(0, hot ? 'rgba(255,255,255,1)' : `rgba(${rgb},1)`);
    gr.addColorStop(0.18, `rgba(${rgb},0.72)`);
    gr.addColorStop(0.45, `rgba(${rgb},0.18)`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
    s = c;
    SPRITES.set(id, s);
  }
  return s;
}

export type ThemedMapCanvasProps = {
  motif: Exclude<MotifKey, 'starAtlas'>;
  data: CosmosData;
  level: CosmosLevel;
  onLevel: (lv: CosmosLevel) => void;
  labels: boolean;
  spin: boolean;
  glow: boolean;
  backgroundUrl?: string;
  selected: string | null;
  onSelect: (relative: string | null) => void;
  onActivate: (node: CosmosNode) => void;
  onHover: (node: CosmosNode | null, point: { x: number; y: number } | null) => void;
  resetSignal: number;
};

type View = { yaw: number; tilt: number; zoom: number; zt: number; vy: number; vt: number; drift: number };
type Iso = {
  t0: number; lv: CosmosLevel;
  from: Record<string, number>; to: Record<string, number>;
  fromR: Record<string, number>; toR: Record<string, number>;
  cur: Record<string, number>; curR: Record<string, number>;
};

function mulberry32(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function ThemedMapCanvas(props: ThemedMapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const apiRef = useRef<{ reset: () => void; setLevel: (lv: CosmosLevel) => void } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    const renderer: FlatRenderer = propsRef.current.motif === 'tide' ? tideRenderer : orangeRenderer;
    const theme = MAP_THEMES[propsRef.current.motif];
    const keys = Object.keys(SHELL_V) as CosmosLayer[];
    const rnd = mulberry32(20261231);

    // 固定种子的柔光斑，避免每帧抖动
    const motes = Array.from({ length: 48 }, () => ({
      u: (rnd() - 0.5) * 2.6, v: (rnd() - 0.5) * 2.6,
      s: 1 + rnd() * 2.2, a: 0.06 + rnd() * 0.14, ph: rnd() * TAU,
    }));

    let w = 900, h = 600, dpr = 1, cx = 450, cy = 300;
    let T = 0, last = performance.now(), raf = 0;
    let unit = Math.min(w, h) * BASE_UNIT[propsRef.current.level];
    const view: View = { yaw: 0.3, tilt: 0, zoom: 1, zt: 1, vy: 0, vt: 0, drift: 0.02 };
    const iso: Iso = {
      t0: -1, lv: propsRef.current.level,
      from: {}, to: {}, fromR: {}, toR: {}, cur: {}, curR: {},
    };
    for (const k of keys) { iso.cur[k] = 1; iso.curR[k] = 1; iso.from[k] = 1; iso.to[k] = 1; iso.fromR[k] = 1; iso.toR[k] = 1; }
    let hover: CosmosNode | null = null;
    let dragging = false, moved = false, lastX = 0, lastY = 0, downX = 0, downY = 0, downTime = 0;
    let bgImage: HTMLImageElement | null = null;
    let bgUrl = '';

    const baseUnit = () => Math.min(w, h) * BASE_UNIT[propsRef.current.level];
    const shown = (key: CosmosLayer) => iso.cur[key] > 0.01;
    const emph = (key: CosmosLayer) => iso.cur[key];
    const curR = (key: CosmosLayer) => theme.radius[key] * (iso.curR[key] ?? 1);

    function startIso(lv: CosmosLevel) {
      const was = iso.lv, now = lv;
      iso.lv = lv;
      for (const k of keys) {
        const target = now === 0 || LAYER_OF[k] === now ? 1 : 0;
        iso.from[k] = iso.cur[k];
        iso.fromR[k] = iso.curR[k];
        iso.to[k] = target;
        if (target > 0.5) {
          if (iso.from[k] < 0.5) iso.fromR[k] = DEPTH_OF[k] < 3 - was ? 0.55 : 2;
          iso.toR[k] = 1;
        } else if (iso.from[k] > 0.5) {
          iso.toR[k] = 3 - now < 3 - was ? 2 : 0.55;
        } else iso.toR[k] = iso.fromR[k];
      }
      iso.t0 = T;
    }
    function stepIso() {
      if (iso.t0 < 0) return;
      const p = clamp((T - iso.t0) / 0.95, 0, 1), e = smooth(p);
      for (const k of keys) {
        iso.cur[k] = iso.from[k] + (iso.to[k] - iso.from[k]) * e;
        iso.curR[k] = iso.fromR[k] + (iso.toR[k] - iso.fromR[k]) * e;
      }
      if (p >= 1) iso.t0 = -1;
    }
    function resize() {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(320, rect.width || 900);
      h = Math.max(240, rect.height || 600);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      cx = w * 0.5;
      cy = h * 0.51;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    function place(ux: number, uy: number, uz: number, r: number, layer: CosmosLayer): FlatPoint {
      const sc = iso.curR[layer] ?? 1;
      const spin = propsRef.current.spin ? T * SHELL_V[layer] : 0;
      const a = view.yaw + spin;
      const ca = Math.cos(a), sa = Math.sin(a);
      const x = ux * ca - uz * sa;
      const z = ux * sa + uz * ca;
      const squash = 1 - 0.16 * Math.abs(view.tilt);
      const px = x * r * sc * unit;
      const py = (z * squash + uy * 0.22) * r * sc * unit;
      const k = 1 + uy * r * sc * 0.04;
      return { x: cx + px, y: cy + py, depth: uy, k };
    }
    function projectNodes(data: CosmosData) {
      for (const n of data.nodes) {
        const p = place(n.ux, n.uy, n.uz, n.r, n.layer);
        n.sx = p.x; n.sy = p.y; n.z = p.depth; n.k = p.k; n.ready = true;
        n.flash = Math.max(0, n.flash - 0.025);
      }
    }
    function drawUserBackground() {
      if (!bgImage || !bgImage.complete || !bgImage.naturalWidth) return;
      const scale = Math.max(w / bgImage.naturalWidth, h / bgImage.naturalHeight);
      const dw = bgImage.naturalWidth * scale, dh = bgImage.naturalHeight * scale;
      ctx.globalAlpha = 0.62;
      ctx.drawImage(bgImage, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.globalAlpha = 1;
      const veil = ctx.createLinearGradient(0, 0, 0, h);
      veil.addColorStop(0, propsRef.current.motif === 'tide' ? 'rgba(230,248,246,0.42)' : 'rgba(255,244,226,0.42)');
      veil.addColorStop(1, propsRef.current.motif === 'tide' ? 'rgba(200,235,232,0.5)' : 'rgba(250,220,180,0.5)');
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, w, h);
    }
    function drawGlow(c: FlatContext) {
      if (!c.glow) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rr = unit * 1.1;
      ctx.globalAlpha = propsRef.current.motif === 'tide' ? 0.07 : 0.1;
      ctx.drawImage(sprite(propsRef.current.motif === 'tide' ? '#7fd6cf' : '#ffb85c'), cx - rr, cy - rr, rr * 2, rr * 2);
      ctx.restore();
      ctx.save();
      for (const m of motes) {
        const x = cx + (m.u + Math.sin(T * 0.2 + m.ph) * 0.03) * unit;
        const y = cy + (m.v + Math.cos(T * 0.18 + m.ph) * 0.03) * unit;
        ctx.globalAlpha = m.a * (0.6 + 0.4 * Math.sin(T * 0.9 + m.ph));
        ctx.fillStyle = propsRef.current.motif === 'tide' ? '#0d7d7a' : '#df6a16';
        ctx.beginPath(); ctx.arc(x, y, m.s, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    function frame(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now; T += dt;
      const p = propsRef.current;
      view.yaw += view.vy * dt;
      view.tilt = clamp(view.tilt + view.vt * dt, -1, 1);
      if (!dragging) {
        view.vy *= 0.94;
        view.vt *= 0.94;
        if (p.spin) view.yaw += view.drift * dt;
      }
      view.zoom += (view.zt - view.zoom) * Math.min(1, dt * 5.2);
      unit = baseUnit() * view.zoom;
      stepIso();
      if (p.backgroundUrl !== bgUrl) {
        bgUrl = p.backgroundUrl;
        bgImage = null;
        if (bgUrl) {
          const img = new Image();
          img.onload = () => { bgImage = img; };
          img.src = bgUrl;
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawUserBackground();
      const c: FlatContext = {
        ctx, w, h, cx, cy, unit, T, level: p.level, glow: p.glow,
        data: p.data, theme, hover, selected: p.selected,
        shown, emph, curR, place, sprite, rgb: hexRgb,
      };
      renderer.drawBackdrop(c);
      renderer.drawScenery(c);
      projectNodes(p.data);
      renderer.drawLinks(c);
      for (const n of p.data.nodes) {
        if (!shown(n.layer)) continue;
        const em = emph(n.layer);
        renderer.drawNode(c, n, em, n.id === p.selected, hover === n);
      }
      renderer.drawCore(c);
      if (p.labels) renderer.drawLabels(c);
      drawGlow(c);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    const hit = (x: number, y: number): CosmosNode | null => {
      const level = propsRef.current.level;
      let best: CosmosNode | null = null, score = 14;
      for (const n of propsRef.current.data.nodes) {
        if (!shown(n.layer) || !n.ready) continue;
        if (level !== 0 && LAYER_OF[n.layer] !== level) continue;
        const d = Math.hypot(n.sx - x, n.sy - y);
        if (d < score) { score = d; best = n; }
      }
      return best;
    };
    const local = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    function onDown(e: PointerEvent) {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      const p = local(e);
      dragging = true; moved = false; lastX = p.x; lastY = p.y;
      downX = p.x; downY = p.y; downTime = performance.now();
      view.vy = view.vt = 0;
    }
    function onMove(e: PointerEvent) {
      const p = local(e);
      if (dragging) {
        const dx = p.x - lastX, dy = p.y - lastY;
        if (Math.hypot(p.x - downX, p.y - downY) > 4) moved = true;
        view.yaw += dx * 0.006;
        view.tilt = clamp(view.tilt + dy * 0.003, -1, 1);
        view.vy = dx * 0.16;
        view.vt = dy * 0.08;
        lastX = p.x; lastY = p.y;
        if (hover) { hover = null; propsRef.current.onHover(null, null); }
        return;
      }
      const n = hit(p.x, p.y);
      if (n !== hover) {
        hover = n;
        propsRef.current.onHover(n, n ? { x: e.clientX, y: e.clientY } : null);
      } else if (n) propsRef.current.onHover(n, { x: e.clientX, y: e.clientY });
    }
    function onUp(e: PointerEvent) {
      if (!dragging) return;
      dragging = false;
      const quick = performance.now() - downTime < 350 && !moved;
      if (quick) {
        const p = local(e);
        const n = hit(p.x, p.y);
        propsRef.current.onSelect(n ? n.row.relative : null);
        if (n) {
          n.flash = 1;
          for (const L of propsRef.current.data.links) if (L.a === n || L.b === n) L.flash = 0.8;
        }
      }
    }
    function onDblClick(e: MouseEvent) {
      const r = canvas.getBoundingClientRect();
      const n = hit(e.clientX - r.left, e.clientY - r.top);
      if (n) propsRef.current.onActivate(n);
      else apiRef.current?.reset();
    }
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY / 520);
      view.zt = clamp(view.zt * factor, 0.75, 3.8);
      const lv = propsRef.current.level;
      if (view.zt > 1.55 && lv < 3) propsRef.current.onLevel((lv + 1) as CosmosLevel);
      else if (view.zt < 0.92 && lv > 0) propsRef.current.onLevel((lv - 1) as CosmosLevel);
    }
    function onLeave() { hover = null; propsRef.current.onHover(null, null); }
    apiRef.current = {
      reset: () => { view.yaw = 0.3; view.tilt = 0; view.zt = 1; view.vy = view.vt = 0; },
      setLevel: (lv) => startIso(lv),
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('dblclick', onDblClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('dblclick', onDblClick);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  useEffect(() => { apiRef.current?.setLevel(props.level); }, [props.level]);
  useEffect(() => { if (props.resetSignal) apiRef.current?.reset(); }, [props.resetSignal]);

  return <canvas ref={canvasRef} className="fm-cosmos-stage" aria-label={MAP_THEMES[props.motif].title} role="img" />;
}
