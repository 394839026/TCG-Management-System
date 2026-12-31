import { useEffect, useRef } from 'react';
import {
  DEPTH_OF, LAYER_OF, LAYER_RGB, LEVELS,
  type CosmosData, type CosmosLevel, type CosmosNode,
} from './cosmosModel';

const TAU = Math.PI * 2;
const CAM = 4.4;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (t: number) => t * t * (3 - 2 * t);

type ShellSpec = { key: keyof CosmosData['stats']; r: number; spin: number; tilt: number; v: number; rgb: string };
const SHELLS: Record<'inner' | 'middle' | 'outer' | 'tools' | 'field', ShellSpec> = {
  inner: { key: 'inner', r: 0.46, spin: 0, tilt: 0.42, v: 0.08, rgb: LAYER_RGB.inner },
  middle: { key: 'middle', r: 0.74, spin: 1.3, tilt: -0.24, v: -0.045, rgb: LAYER_RGB.middle },
  outer: { key: 'outer', r: 1.0, spin: 2.1, tilt: 0.14, v: 0.022, rgb: LAYER_RGB.outer },
  tools: { key: 'tools', r: 0.8, spin: 0.4, tilt: -0.5, v: 0.06, rgb: LAYER_RGB.tools },
  field: { key: 'field', r: 1.0, spin: 0, tilt: 0.26, v: 0.025, rgb: LAYER_RGB.field },
};

type View = { yaw: number; pitch: number; zoom: number; zt: number; vy: number; vp: number; drift: number };
type Iso = {
  t0: number; lv: CosmosLevel;
  from: Record<string, number>; to: Record<string, number>;
  fromR: Record<string, number>; toR: Record<string, number>;
  cur: Record<string, number>; curR: Record<string, number>;
};

function hexRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}
function mulberry32(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeSprite(hex: string, hot = false) {
  const size = 128, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rgb = hexRgb(hex);
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, hot ? 'rgba(255,255,255,1)' : `rgba(${rgb},1)`);
  gr.addColorStop(0.14, `rgba(${rgb},0.85)`);
  gr.addColorStop(0.38, `rgba(${rgb},0.26)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return c;
}

const SPRITES = new Map<string, HTMLCanvasElement>();
function sprite(hex: string, hot = false) {
  const id = hex + (hot ? ':hot' : '');
  let s = SPRITES.get(id);
  if (!s) { s = makeSprite(hex, hot); SPRITES.set(id, s); }
  return s;
}

export type CosmosCanvasProps = {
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

export function CosmosCanvas(props: CosmosCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const apiRef = useRef<{ reset: () => void; setLevel: (lv: CosmosLevel) => void } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    const rnd = mulberry32(20261231);
    const keys = Object.keys(SHELLS);

    // 背景星场与星云斑（固定种子，避免每帧抖动）
    const stars = Array.from({ length: 260 }, () => ({
      x: rnd(), y: rnd(), s: 0.4 + rnd() * 1.5, a: 0.12 + rnd() * 0.55, tw: rnd() * 2, ph: rnd() * TAU,
    }));
    const nebula = Array.from({ length: 16 }, () => ({
      x: rnd(), y: rnd(), r: 0.16 + rnd() * 0.28, a: 0.025 + rnd() * 0.05,
      c: ['143,180,255', '185,162,255', '127,220,255', '255,184,92'][(rnd() * 4) | 0],
    }));
    const dust = Array.from({ length: 210 }, () => {
      const y = 1 - rnd() * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), a = rnd() * TAU;
      return { ux: Math.cos(a) * r, uy: y, uz: Math.sin(a) * r, s: 0.7 + rnd() * 2, a: 0.14 + rnd() * 0.35, tw: rnd() * 2, ph: rnd() * TAU, c: rnd() < 0.35 };
    });
    const arms = Array.from({ length: 320 }, (_, i) => {
      const arm = i % 3, t = (i + 0.5) / 320;
      const a = arm * (TAU / 3) + t * 7.4 + (rnd() - 0.5) * 0.45;
      const r = 0.35 + t * 2.5;
      return { ux: Math.cos(a), uy: (rnd() - 0.5) * 0.18, uz: Math.sin(a), r, s: 0.7 + rnd() * 1.8, a: 0.08 + rnd() * 0.24, ph: rnd() * TAU };
    });

    let w = 900, h = 600, dpr = 1, cx = 450, cy = 300, fov = 560;
    let T = 0, last = performance.now(), raf = 0;
    const view: View = { yaw: 0.6, pitch: 0.28, zoom: 1, zt: 1, vy: 0, vp: 0, drift: 0.035 };
    const iso: Iso = {
      t0: -1, lv: propsRef.current.level,
      from: {}, to: {}, fromR: {}, toR: {}, cur: {}, curR: {},
    };
    for (const k of keys) { iso.cur[k] = 1; iso.curR[k] = 1; iso.from[k] = 1; iso.to[k] = 1; iso.fromR[k] = 1; iso.toR[k] = 1; }
    let hover: CosmosNode | null = null;
    let dragging = false, moved = false, lastX = 0, lastY = 0, downX = 0, downY = 0, downTime = 0;
    let bgImage: HTMLImageElement | null = null;
    let bgUrl = '';

    const baseFov = () => Math.min(w, h) * 1.34;
    const silR = (r: number) => {
      const rr = Math.min(r, CAM - 0.6);
      return rr * fov / Math.sqrt(CAM * CAM - rr * rr);
    };
    const ratioAt = (r: number, zoom: number) => silR(r * zoom) / (baseFov() / Math.sqrt(CAM * CAM - 1) * 0.72);
    const zoomForLevel = (lv: CosmosLevel) => {
      const L = LEVELS[lv];
      return clamp(L.fill / ratioAt(L.radius, 1), 1, 3.6);
    };
    const proj = (x: number, y: number, z: number) => {
      const k = fov / (CAM - z);
      return { x: cx + x * k, y: cy + y * k, z, k };
    };
    const rot = (ux: number, uy: number, uz: number, shell: ShellSpec) => {
      const spin = propsRef.current.spin ? T * shell.v : 0;
      const a = view.yaw + shell.spin + spin;
      const ca = Math.cos(a), sa = Math.sin(a);
      let x = ux * ca - uz * sa, y = uy, z = ux * sa + uz * ca;
      const b = view.pitch + shell.tilt;
      const cb = Math.cos(b), sb = Math.sin(b);
      const y2 = y * cb - z * sb, z2 = y * sb + z * cb;
      return { x, y: y2, z: z2 };
    };
    const shown = (key: string) => iso.cur[key] > 0.01;
    const emph = (key: string) => iso.cur[key];
    const curR = (key: string) => SHELLS[key as keyof typeof SHELLS].r * (iso.curR[key] ?? 1);

    function startIso(lv: CosmosLevel) {
      const was = LEVELS[iso.lv].key, now = lv;
      iso.lv = lv;
      for (const k of keys) {
        const target = now === 0 || LAYER_OF[k as keyof typeof LAYER_OF] === now ? 1 : 0;
        iso.from[k] = iso.cur[k];
        iso.fromR[k] = iso.curR[k];
        iso.to[k] = target;
        if (target > 0.5) {
          if (iso.from[k] < 0.5) iso.fromR[k] = DEPTH_OF[k as keyof typeof DEPTH_OF] < 3 - was ? 0.55 : 2;
          iso.toR[k] = 1;
        } else if (iso.from[k] > 0.5) {
          iso.toR[k] = 3 - now < 3 - was ? 2 : 0.55;
        } else iso.toR[k] = iso.fromR[k];
      }
      iso.t0 = T;
      view.zt = zoomForLevel(lv);
    }
    function stepIso() {
      if (iso.t0 < 0) return;
      const p = clamp((T - iso.t0) / 1.0, 0, 1), e = smooth(p);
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
      fov = baseFov() * view.zoom;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    view.zt = zoomForLevel(propsRef.current.level);

    function drawBackground() {
      const g = ctx.createRadialGradient(cx, cy * 0.9, 0, cx, cy, Math.max(w, h) * 0.78);
      g.addColorStop(0, '#160d33');
      g.addColorStop(0.42, '#0c0824');
      g.addColorStop(1, '#05040f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      if (bgImage && bgImage.complete && bgImage.naturalWidth) {
        const scale = Math.max(w / bgImage.naturalWidth, h / bgImage.naturalHeight);
        const dw = bgImage.naturalWidth * scale, dh = bgImage.naturalHeight * scale;
        ctx.globalAlpha = 0.72;
        ctx.drawImage(bgImage, (w - dw) / 2, (h - dh) / 2, dw, dh);
        ctx.globalAlpha = 1;
        const veil = ctx.createLinearGradient(0, 0, 0, h);
        veil.addColorStop(0, 'rgba(9,7,30,0.42)');
        veil.addColorStop(0.5, 'rgba(9,7,30,0.18)');
        veil.addColorStop(1, 'rgba(9,7,30,0.46)');
        ctx.fillStyle = veil;
        ctx.fillRect(0, 0, w, h);
      }
      for (const n of nebula) {
        const gr = ctx.createRadialGradient(n.x * w, n.y * h, 0, n.x * w, n.y * h, n.r * Math.max(w, h));
        gr.addColorStop(0, `rgba(${n.c},${n.a})`);
        gr.addColorStop(1, `rgba(${n.c},0)`);
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, w, h);
      }
      for (const s of stars) {
        ctx.globalAlpha = clamp(s.a * (0.65 + 0.35 * Math.sin(T * s.tw + s.ph)), 0, 1);
        ctx.fillStyle = '#d8e6ff';
        ctx.beginPath(); ctx.arc(s.x * w, s.y * h, s.s, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    function drawArms() {
      ctx.globalCompositeOperation = 'lighter';
      const s = SHELLS.field;
      for (const p of arms) {
        const r = rot(p.ux, p.uy, p.uz, s);
        const pr = proj(r.x * p.r, r.y * p.r, r.z * p.r);
        ctx.globalAlpha = p.a * (0.6 + 0.4 * Math.sin(T * 0.6 + p.ph));
        const sz = p.s * 3.2;
        ctx.drawImage(sprite('#8fb4ff', false), pr.x - sz, pr.y - sz, sz * 2, sz * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    function drawRing(s: ShellSpec, r: number, alpha: number, segments = 128) {
      const pts: { x: number; y: number; z: number }[] = [];
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * TAU;
        const v = rot(Math.cos(a), 0, Math.sin(a), s);
        pts.push(proj(v.x * r, v.y * r, v.z * r));
      }
      ctx.strokeStyle = `rgba(${s.rgb},${alpha})`;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i <= segments; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      return pts;
    }
    function drawShells() {
      // 外环：淡紫圈 + 两极稀赤道密的星尘
      const outer = SHELLS.outer;
      if (shown('outer')) {
        const em = emph('outer'), r = curR('outer');
        drawRing(outer, r, 0.16 * em);
        ctx.globalCompositeOperation = 'lighter';
        for (const d of dust) {
          const v = rot(d.ux, d.uy, d.uz, outer);
          const p = proj(v.x * r, v.y * r, v.z * r);
          ctx.globalAlpha = clamp(d.a * (0.55 + 0.45 * Math.sin(T * d.tw + d.ph)) * em * (p.z > 0 ? 1 : 0.4), 0, 1);
          const sz = d.s * 2.4;
          ctx.drawImage(sprite(d.c ? '#b9a2ff' : '#ffffff'), p.x - sz, p.y - sz, sz * 2, sz * 2);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      // 中层：经纬网格线 + 青色边缘
      const mid = SHELLS.middle;
      if (shown('middle')) {
        const em = emph('middle'), r = curR('middle');
        drawRing(mid, r, 0.18 * em);
        ctx.strokeStyle = `rgba(${mid.rgb},${0.09 * em})`;
        ctx.lineWidth = 0.8;
        for (let lat = -60; lat <= 60; lat += 20) {
          const la = lat * Math.PI / 180, cl = Math.cos(la), sl = Math.sin(la);
          ctx.beginPath();
          for (let i = 0; i <= 64; i++) {
            const a = (i / 64) * TAU;
            const v = rot(cl * Math.cos(a), sl, cl * Math.sin(a), mid);
            const p = proj(v.x * r, v.y * r, v.z * r);
            i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
          }
          ctx.stroke();
        }
        for (let lon = 0; lon < 180; lon += 30) {
          const a = lon * Math.PI / 180;
          ctx.beginPath();
          for (let i = 0; i <= 48; i++) {
            const la = -Math.PI / 2 + (i / 48) * Math.PI;
            const v = rot(Math.cos(la) * Math.cos(a), Math.sin(la), Math.cos(la) * Math.sin(a), mid);
            const p = proj(v.x * r, v.y * r, v.z * r);
            i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
          }
          ctx.stroke();
        }
      }
      // 工具卫星带：倾斜轨道 + 三段流光
      const tools = SHELLS.tools;
      if (shown('tools')) {
        const em = emph('tools'), r = curR('tools');
        const pts = drawRing(tools, r, 0.14 * em, 160);
        ctx.strokeStyle = `rgba(${tools.rgb},${0.36 * em})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (pts[i].z > 0 && pts[i + 1]?.z > 0) { ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[i + 1].x, pts[i + 1].y); }
        }
        ctx.stroke();
        for (let k = 0; k < 3; k++) {
          const start = Math.floor((((T * 0.05 + k * TAU / 3) / TAU % 1) + 1) % 1 * (pts.length - 1));
          ctx.beginPath();
          for (let j = 0; j < 22; j++) {
            const a = pts[(start + j) % (pts.length - 1)], b = pts[(start + j + 1) % (pts.length - 1)];
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          }
          ctx.globalAlpha = 0.45 * em; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.globalAlpha = 0.08 * em; ctx.lineWidth = 7; ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
      // 内核：玻璃球壳 + 金色双轨道（对应截图的中心金环）
      const inner = SHELLS.inner;
      if (shown('inner')) {
        const em = emph('inner'), r = curR('inner'), Rr = silR(r);
        const g = ctx.createRadialGradient(cx, cy, Rr * 0.2, cx, cy, Rr);
        g.addColorStop(0, `rgba(${inner.rgb},0.012)`);
        g.addColorStop(0.72, `rgba(${inner.rgb},${0.055 * em})`);
        g.addColorStop(0.94, `rgba(${inner.rgb},${0.24 * em})`);
        g.addColorStop(1, `rgba(${inner.rgb},${0.62 * em})`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cx, cy, Rr, 0, TAU); ctx.fill();
        drawRing(inner, r, 0.62 * em);
        drawRing(inner, r * 1.03, 0.22 * em);
      }
    }
    function projectNodes(data: CosmosData) {
      for (const n of data.nodes) {
        const shell = SHELLS[n.layer];
        let sc = iso.curR[n.layer] ?? 1;
        if (n.r * sc > CAM - 0.8) sc = (CAM - 0.8) / n.r;
        const v = rot(n.ux, n.uy, n.uz, shell);
        const p = proj(v.x * n.r * sc, v.y * n.r * sc, v.z * n.r * sc);
        n.sx = p.x; n.sy = p.y; n.z = p.z; n.k = p.k; n.ready = true;
        n.flash = Math.max(0, n.flash - 0.025);
      }
    }
    function drawLinks(data: CosmosData) {
      const level = propsRef.current.level;
      ctx.lineWidth = 1;
      for (const L of data.links) {
        const { a, b } = L;
        if (!shown(a.layer) || !shown(b.layer)) continue;
        if (level !== 0 && !(LAYER_OF[a.layer] === level && LAYER_OF[b.layer] === level)) continue;
        const em = Math.min(emph(a.layer), emph(b.layer));
        const depth = clamp((a.z + b.z) / (2 * Math.max(a.r, b.r)) * 0.5 + 0.5, 0, 1);
        let alpha = (L.kind === 'tree' ? 0.22 : L.kind === 'cross' ? 0.08 : 0.11) * (0.3 + 0.7 * depth) * em + L.flash * 0.6;
        if (hover === a || hover === b) alpha += 0.35;
        if (alpha < 0.012) continue;
        const active = hover === a || hover === b || (a.id === propsRef.current.selected || b.id === propsRef.current.selected);
        ctx.strokeStyle = active ? `rgba(${LAYER_RGB[a.layer]},${clamp(alpha, 0, 0.95)})` : `rgba(170,205,255,${clamp(alpha, 0, 0.85)})`;
        ctx.lineWidth = active ? 1.5 : 0.9;
        const mx = (a.sx + b.sx) / 2, my = (a.sy + b.sy) / 2;
        // 曲线轻微外拱，避免直线穿过核心
        const ax = cx + (a.sx - cx) * 1.03, ay = cy + (a.sy - cy) * 1.03;
        const bx = cx + (b.sx - cx) * 1.03, by = cy + (b.sy - cy) * 1.03;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx * 1.02, my * 1.02, bx, by); ctx.stroke();
        L.flash = Math.max(0, L.flash - 0.02);
      }
      ctx.lineWidth = 1;
    }
    function drawNodes(data: CosmosData) {
      const level = propsRef.current.level;
      ctx.globalCompositeOperation = 'lighter';
      for (const n of data.nodes) {
        if (!shown(n.layer)) continue;
        const em = emph(n.layer);
        const isSel = n.id === propsRef.current.selected, isHover = hover === n;
        const depth = clamp(n.z / n.r * 0.5 + 0.5, 0, 1);
        const boost = n.flash + (isSel ? 0.6 : 0) + (isHover ? 0.5 : 0);
        const Rr = n.size * n.k;
        const s = sprite(n.color);
        ctx.globalAlpha = clamp((0.16 + boost * 0.28) * em, 0, 1);
        ctx.drawImage(s, n.sx - Rr * 3.2, n.sy - Rr * 3.2, Rr * 6.4, Rr * 6.4);
        ctx.globalAlpha = clamp((0.42 + 0.55 * depth + boost * 0.5) * em, 0, 1);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(n.sx, n.sy, 1 + 0.8 * depth + (isSel ? 1.2 : 0), 0, TAU); ctx.fill();
        if (isSel || isHover) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = clamp(0.9 * em, 0, 1);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(n.sx, n.sy, 8 + (isSel ? 2 : 0), 0, TAU); ctx.stroke();
          ctx.globalCompositeOperation = 'lighter';
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (propsRef.current.labels) {
        ctx.font = '11px "Inter","PingFang SC","Microsoft YaHei",sans-serif';
        ctx.textAlign = 'center';
        for (const n of data.nodes) {
          if (!shown(n.layer) || (level !== 0 && LAYER_OF[n.layer] !== level)) continue;
          const em = emph(n.layer);
          if (em < 0.55) continue;
          ctx.globalAlpha = clamp(em * 0.85, 0, 1);
          ctx.fillStyle = '#e8e0ff';
          const name = n.row.name.length > 16 ? n.row.name.slice(0, 15) + '…' : n.row.name;
          ctx.fillText(name, n.sx, n.sy - 12);
        }
        ctx.globalAlpha = 1;
      }
    }
    function drawCore() {
      const em = emph('inner');
      if (em < 0.01) return;
      const breathe = 1 + 0.05 * Math.sin(T * 2.1);
      const Rb = silR(0.07 * breathe);
      ctx.globalCompositeOperation = 'lighter';
      let aura = Rb * 6;
      ctx.globalAlpha = clamp(0.32 * em, 0, 1);
      ctx.drawImage(sprite('#6fc8ff'), cx - aura, cy - aura, aura * 2, aura * 2);
      aura = Rb * 3;
      ctx.globalAlpha = clamp(0.55 * em, 0, 1);
      ctx.drawImage(sprite('#cfe6ff', true), cx - aura, cy - aura, aura * 2, aura * 2);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Rb * 2.0);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.42, 'rgba(232,244,255,0.96)');
      g.addColorStop(0.72, 'rgba(160,214,255,0.5)');
      g.addColorStop(1, 'rgba(110,180,255,0)');
      ctx.globalAlpha = clamp(em, 0, 1);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, Rb * 2.0, 0, TAU); ctx.fill();
      // 金色核心轨道：截图中最醒目的双环
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `rgba(255,208,126,${0.72 * em})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(cx, cy, Rb * 4.2, Rb * 1.55, -0.22, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(255,232,180,${0.42 * em})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(cx, cy, Rb * 3.4, Rb * 3.4, 0, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    function frame(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now; T += dt;
      const p = propsRef.current;
      view.yaw += view.vy * dt;
      view.pitch = clamp(view.pitch + view.vp * dt, -1.25, 1.25);
      if (!dragging) {
        view.vy *= 0.94;
        view.vp *= 0.94;
        if (p.spin) view.yaw += view.drift * dt;
      }
      view.zoom += (view.zt - view.zoom) * Math.min(1, dt * 5.2);
      fov = baseFov() * view.zoom;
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
      drawBackground();
      drawArms();
      drawShells();
      projectNodes(p.data);
      drawLinks(p.data);
      drawNodes(p.data);
      drawCore();
      // 柔光：叠回一层低透明度的发光贴图即可，避免全屏模糊带来的性能开销
      if (p.glow) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.08;
        ctx.drawImage(sprite('#8fb4ff'), cx - silR(1.05), cy - silR(1.05), silR(1.05) * 2, silR(1.05) * 2);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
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
      view.vy = view.vp = 0;
    }
    function onMove(e: PointerEvent) {
      const p = local(e);
      if (dragging) {
        const dx = p.x - lastX, dy = p.y - lastY;
        if (Math.hypot(p.x - downX, p.y - downY) > 4) moved = true;
        view.yaw += dx * 0.006;
        view.pitch = clamp(view.pitch + dy * 0.006, -1.25, 1.25);
        view.vy = dx * 0.16;
        view.vp = dy * 0.12;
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
      // 缩放跨过阈值时自动逐层递进
      const lv = propsRef.current.level;
      if (view.zt > 1.55 && lv < 3) propsRef.current.onLevel((lv + 1) as CosmosLevel);
      else if (view.zt < 0.92 && lv > 0) propsRef.current.onLevel((lv - 1) as CosmosLevel);
    }
    function onLeave() { hover = null; propsRef.current.onHover(null, null); }
    apiRef.current = {
      reset: () => { view.yaw = 0.6; view.pitch = 0.28; view.zt = zoomForLevel(propsRef.current.level); view.vy = view.vp = 0; },
      setLevel: (lv: CosmosLevel) => startIso(lv),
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

  // 层级变化驱动隔离动画
  useEffect(() => { apiRef.current?.setLevel(props.level); }, [props.level]);
  useEffect(() => { if (props.resetSignal) apiRef.current?.reset(); }, [props.resetSignal]);

  return <canvas ref={canvasRef} className="fm-cosmos-stage" aria-label="文件星图" role="img" />;
}
