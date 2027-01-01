import { LAYER_OF, type CosmosLayer, type CosmosLink, type CosmosNode } from '../cosmosModel';
import { drawFlatLabels, type FlatContext, type FlatRenderer } from '../flatTypes';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const BUBBLES = Array.from({ length: 72 }, (_, i) => {
  const a = i * 2.399963;
  return {
    u: Math.cos(a) * (0.12 + ((i * 0.618) % 1) * 0.95),
    v: Math.sin(a) * (0.12 + ((i * 0.618) % 1) * 0.95),
    r: 0.5 + (i % 5) * 0.32,
    sp: 0.015 + (i % 7) * 0.004,
    ph: i * 1.17,
  };
});
const CAUSTICS = Array.from({ length: 14 }, (_, i) => ({
  u: Math.cos(i * 2.399963) * (0.2 + ((i * 0.754) % 1) * 0.9),
  v: Math.sin(i * 2.399963) * (0.2 + ((i * 0.754) % 1) * 0.9),
  r: 0.16 + (i % 4) * 0.09,
  ph: i * 0.83,
}));

function waveRing(c: FlatContext, r: number, alpha: number, amp: number, lobes = 6, dash?: number[]) {
  const { ctx, cx, cy, unit, T } = c;
  ctx.save();
  ctx.strokeStyle = `rgba(19,128,125,${alpha})`;
  ctx.lineWidth = 1.1;
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  for (let i = 0; i <= 160; i++) {
    const a = (i / 160) * TAU;
    const rr = r * (1 + amp * Math.sin(a * lobes + T * 0.65) + amp * 0.4 * Math.sin(a * (lobes + 5) - T * 0.9));
    const x = cx + Math.cos(a) * rr * unit;
    const y = cy + Math.sin(a) * rr * unit;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawLink(c: FlatContext, L: CosmosLink, alpha: number, active: boolean) {
  const { a, b } = L;
  const { ctx, cx, cy } = c;
  const ax = cx + (a.sx - cx) * 1.01;
  const ay = cy + (a.sy - cy) * 1.01;
  const bx = cx + (b.sx - cx) * 1.01;
  const by = cy + (b.sy - cy) * 1.01;
  const mx = (ax + bx) / 2 + (ay - by) * 0.08;
  const my = (ay + by) / 2 + (bx - ax) * 0.08;
  ctx.strokeStyle = active ? `rgba(13,125,122,${clamp(alpha, 0, 0.95)})` : `rgba(63,169,162,${clamp(alpha, 0, 0.7)})`;
  ctx.lineWidth = active ? 1.6 : 0.9;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo(mx, my, bx, by);
  ctx.stroke();
  L.flash = Math.max(0, L.flash - 0.02);
}

export const tideRenderer: FlatRenderer = {
  drawBackdrop(c) {
    const { ctx, w, h, cx, cy, T, unit } = c;
    const g = ctx.createRadialGradient(cx, cy * 0.92, 0, cx, cy, Math.max(w, h) * 0.85);
    g.addColorStop(0, '#f4fcfb');
    g.addColorStop(0.45, '#dff4f1');
    g.addColorStop(0.8, '#c2e7e3');
    g.addColorStop(1, '#a9d9d6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 海面折射光斑
    for (const ca of CAUSTICS) {
      const x = cx + (ca.u + Math.sin(T * 0.25 + ca.ph) * 0.06) * unit;
      const y = cy + (ca.v + Math.cos(T * 0.2 + ca.ph) * 0.06) * unit;
      const rr = ca.r * unit;
      const gr = ctx.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, 'rgba(255,255,255,0.34)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    // 缓缓上升的气泡
    for (const b of BUBBLES) {
      const drift = ((b.v - T * b.sp + 1.5) % 1.9) - 0.95;
      const x = cx + (b.u + Math.sin(T * 0.8 + b.ph) * 0.02) * unit;
      const y = cy + drift * unit;
      ctx.globalAlpha = 0.18 + 0.14 * Math.sin(T * 1.4 + b.ph);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(x, y, b.r, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  },

  drawScenery(c) {
    const { ctx, cx, cy, unit, T, shown, emph, curR, level, data } = c;
    // 远潮：三条洋流弧臂
    if (shown('field')) {
      const em = emph('field');
      ctx.save();
      for (let arm = 0; arm < 3; arm++) {
        ctx.beginPath();
        for (let i = 0; i <= 64; i++) {
          const t = i / 64;
          const a = arm * (TAU / 3) + t * 2.4 + T * 0.025;
          const r = 1.22 + t * 1.8;
          const x = cx + Math.cos(a) * r * unit;
          const y = cy + Math.sin(a) * r * unit;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.strokeStyle = `rgba(47,166,160,${0.1 * em})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();
    }
    // 外海潮带
    if (shown('outer')) {
      const em = emph('outer'), r = curR('outer');
      waveRing(c, r, 0.24 * em, 0.012, 7);
      waveRing(c, r * 0.91, 0.1 * em, 0.01, 9);
    }
    // 浅滩等深线
    if (shown('middle')) {
      const em = emph('middle'), r = curR('middle');
      waveRing(c, r, 0.3 * em, 0.014, 5);
      waveRing(c, r * 0.86, 0.12 * em, 0.01, 6);
      // 等深刻度短线
      ctx.save();
      ctx.strokeStyle = `rgba(19,128,125,${0.16 * em})`;
      ctx.lineWidth = 0.9;
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * TAU + T * 0.012;
        const x1 = cx + Math.cos(a) * (r - 0.02) * unit;
        const y1 = cy + Math.sin(a) * (r - 0.02) * unit;
        const x2 = cx + Math.cos(a) * (r + (i % 3 === 0 ? 0.045 : 0.022)) * unit;
        const y2 = cy + Math.sin(a) * (r + (i % 3 === 0 ? 0.045 : 0.022)) * unit;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      ctx.restore();
    }
    // 回流带：三段泡沫流光
    if (shown('tools')) {
      const em = emph('tools'), r = curR('tools');
      waveRing(c, r, 0.16 * em, 0.008, 4, [5, 7]);
      ctx.save();
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const a0 = (T * 0.14 + k * TAU / 3) % TAU;
        ctx.beginPath();
        for (let i = 0; i <= 22; i++) {
          const a = a0 + (i / 22) * 0.65;
          const x = cx + Math.cos(a) * r * unit;
          const y = cy + Math.sin(a) * r * unit;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.strokeStyle = `rgba(244,255,253,${0.78 * em})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.strokeStyle = `rgba(20,184,166,${0.32 * em})`;
        ctx.lineWidth = 6;
        ctx.stroke();
      }
      ctx.restore();
    }
    // 潮源双环
    if (shown('inner')) {
      const em = emph('inner'), r = curR('inner');
      waveRing(c, r, 0.42 * em, 0.01, 6);
      waveRing(c, r * 0.72, 0.2 * em, 0.008, 4);
    }
    void level; void data;
  },

  drawLinks(c) {
    const { ctx, level, data, hover, selected, shown, emph } = c;
    ctx.save();
    for (const L of data.links) {
      const { a, b } = L;
      if (!shown(a.layer) || !shown(b.layer)) continue;
      if (level !== 0 && !(LAYER_OF[a.layer] === level && LAYER_OF[b.layer] === level)) continue;
      const em = Math.min(emph(a.layer), emph(b.layer));
      const depth = clamp((a.z + b.z) * 0.5 + 0.5, 0, 1);
      let alpha = (L.kind === 'tree' ? 0.28 : L.kind === 'cross' ? 0.09 : 0.14) * (0.35 + 0.65 * depth) * em + L.flash * 0.55;
      if (hover === a || hover === b) alpha += 0.38;
      if (alpha < 0.012) continue;
      const active = hover === a || hover === b || a.id === selected || b.id === selected;
      drawLink(c, L, alpha, active);
    }
    ctx.restore();
  },

  drawNode(c, n, em, isSel, isHover) {
    const { ctx, T, hover } = c;
    const boost = n.flash + (isSel ? 0.55 : 0) + (isHover ? 0.45 : 0);
    const R = n.size * c.unit * n.k * (1 + 0.04 * Math.sin(T * 1.6 + n.ux * 12));
    const depth = clamp(n.z * 0.5 + 0.5, 0, 1);
    const alpha = clamp((0.62 + 0.32 * depth + boost * 0.3) * em, 0, 1);

    ctx.save();
    ctx.globalAlpha = alpha;
    // 水滴：尖顶圆底，轻轻浮沉
    const tipY = n.sy - R * 1.45;
    const botY = n.sy + R * 1.15;
    ctx.beginPath();
    ctx.moveTo(n.sx, tipY);
    ctx.bezierCurveTo(n.sx + R * 1.05, n.sy - R * 0.25, n.sx + R, botY, n.sx, botY);
    ctx.bezierCurveTo(n.sx - R, botY, n.sx - R * 1.05, n.sy - R * 0.25, n.sx, tipY);
    ctx.closePath();
    ctx.fillStyle = n.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // 泡面高光
    ctx.globalAlpha = alpha * 0.7;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(n.sx - R * 0.28, n.sy - R * 0.1, R * 0.22, R * 0.34, -0.4, 0, TAU);
    ctx.fill();
    if (isSel || isHover || hover === n) {
      ctx.globalAlpha = clamp(0.85 * em, 0, 1);
      ctx.strokeStyle = '#0d7d7a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, R * 1.9 + 3, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  },

  drawLabels(c) {
    drawFlatLabels(c, '#0e3e42', 1.65);
  },

  drawCore(c) {
    const { ctx, cx, cy, unit, T, shown, emph, curR } = c;
    if (!shown('inner')) return;
    const em = emph('inner');
    const R = curR('inner') * unit;
    // 中心灯塔：呼吸涟漪
    ctx.save();
    for (let k = 0; k < 3; k++) {
      const p = ((T * 0.28 + k / 3) % 1);
      const rr = R * (0.12 + p * 0.78);
      ctx.globalAlpha = (1 - p) * 0.45 * em;
      ctx.strokeStyle = '#0d7d7a';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.stroke();
    }
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.4);
    g.addColorStop(0, 'rgba(255,255,255,0.98)');
    g.addColorStop(0.35, 'rgba(180,244,238,0.92)');
    g.addColorStop(0.75, 'rgba(47,166,160,0.42)');
    g.addColorStop(1, 'rgba(47,166,160,0)');
    ctx.globalAlpha = em;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.4, 0, TAU); ctx.fill();
    // 灯塔细芒
    ctx.globalAlpha = 0.4 * em;
    ctx.strokeStyle = '#0d7d7a';
    ctx.lineWidth = 1;
    const ray = R * (0.42 + 0.04 * Math.sin(T * 2));
    ctx.beginPath();
    ctx.moveTo(cx - ray, cy); ctx.lineTo(cx + ray, cy);
    ctx.moveTo(cx, cy - ray); ctx.lineTo(cx, cy + ray);
    ctx.stroke();
    ctx.restore();
  },
};

export type { CosmosLayer, CosmosNode };
