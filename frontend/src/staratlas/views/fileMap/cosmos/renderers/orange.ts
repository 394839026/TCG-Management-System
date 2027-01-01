import { LAYER_OF, type CosmosLink } from '../cosmosModel';
import { drawFlatLabels, type FlatContext, type FlatRenderer } from '../flatTypes';

const TAU = Math.PI * 2;
const SECTOR = TAU / 8;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

const MOTES = Array.from({ length: 84 }, (_, i) => {
  const a = i * 2.399963;
  const spread = 1.05 + ((i * 0.618) % 1) * 2.0;
  return {
    u: Math.cos(a) * spread,
    v: Math.sin(a) * spread,
    r: 0.7 + (i % 4) * 0.45,
    ph: i * 1.37,
    leaf: i % 9 === 0,
  };
});
const OIL_CELLS = Array.from({ length: 96 }, (_, i) => ({
  a: (i / 96) * TAU,
  r: 0.93 + (i % 3) * 0.026,
  s: 0.7 + (i % 3) * 0.35,
}));

function pulpSector(c: FlatContext, seg: number, rIn: number, rOut: number, alpha: number) {
  const { ctx, cx, cy, unit, T } = c;
  const a0 = seg * SECTOR + 0.035;
  const a1 = (seg + 1) * SECTOR - 0.035;
  const breathe = 1 + 0.012 * Math.sin(T * 0.9 + seg * 0.8);
  const R = rOut * unit * breathe;
  const g = ctx.createRadialGradient(cx, cy, rIn * unit, cx, cy, R);
  g.addColorStop(0, `rgba(255,222,164,${alpha * 0.72})`);
  g.addColorStop(0.62, `rgba(255,178,84,${alpha})`);
  g.addColorStop(1, `rgba(245,139,46,${alpha * 0.92})`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, R, a0, a1);
  ctx.arc(cx, cy, rIn * unit, a1, a0, true);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = `rgba(255,246,230,${clamp(alpha * 1.3, 0, 0.85)})`;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 果肉纤维脉络
  ctx.strokeStyle = `rgba(255,240,212,${alpha * 0.45})`;
  ctx.lineWidth = 0.7;
  for (let k = 1; k <= 3; k++) {
    const a = a0 + (a1 - a0) * (k / 4);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * rIn * unit, cy + Math.sin(a) * rIn * unit);
    ctx.quadraticCurveTo(
      cx + Math.cos(a + 0.02) * (rIn + rOut) * 0.5 * unit,
      cy + Math.sin(a + 0.02) * (rIn + rOut) * 0.5 * unit,
      cx + Math.cos(a) * R, cy + Math.sin(a) * R,
    );
    ctx.stroke();
  }
}

function drawLink(c: FlatContext, L: CosmosLink, alpha: number, active: boolean) {
  const { a, b } = L;
  const { ctx, cx, cy } = c;
  const ax = cx + (a.sx - cx) * 1.01, ay = cy + (a.sy - cy) * 1.01;
  const bx = cx + (b.sx - cx) * 1.01, by = cy + (b.sy - cy) * 1.01;
  const mx = (ax + bx) / 2 + (ay - by) * 0.06;
  const my = (ay + by) / 2 + (bx - ax) * 0.06;
  ctx.strokeStyle = active ? `rgba(200,92,16,${clamp(alpha, 0, 0.95)})` : `rgba(228,118,29,${clamp(alpha, 0, 0.65)})`;
  ctx.lineWidth = active ? 1.5 : 0.9;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo(mx, my, bx, by);
  ctx.stroke();
  L.flash = Math.max(0, L.flash - 0.02);
}

export const orangeRenderer: FlatRenderer = {
  drawBackdrop(c) {
    const { ctx, w, h, cx, cy, unit, T } = c;
    const g = ctx.createRadialGradient(cx, cy * 0.9, 0, cx, cy, Math.max(w, h) * 0.86);
    g.addColorStop(0, '#fffaf1');
    g.addColorStop(0.42, '#fff0d8');
    g.addColorStop(0.78, '#fbe0b7');
    g.addColorStop(1, '#f4cc9a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 暖阳晕
    const sun = ctx.createRadialGradient(cx - unit * 0.55, cy - unit * 0.65, 0, cx - unit * 0.55, cy - unit * 0.65, unit * 1.6);
    sun.addColorStop(0, 'rgba(255,255,255,0.62)');
    sun.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);

    // 果香微粒与散落小叶
    for (const m of MOTES) {
      const x = cx + (m.u + Math.sin(T * 0.35 + m.ph) * 0.025) * unit;
      const y = cy + (m.v - ((T * 0.018 + m.ph * 0.01) % 0.3)) * unit;
      ctx.save();
      ctx.globalAlpha = 0.2 + 0.14 * Math.sin(T * 1.1 + m.ph);
      if (m.leaf) {
        ctx.translate(x, y);
        ctx.rotate(Math.sin(T * 0.6 + m.ph) * 0.4);
        ctx.fillStyle = '#74ad62';
        ctx.beginPath();
        ctx.ellipse(0, 0, m.r * 3.4, m.r * 1.5, -0.5, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = '#df6a16';
        ctx.beginPath();
        ctx.arc(x, y, m.r, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  },

  drawScenery(c) {
    const { ctx, cx, cy, unit, T, shown, emph, curR } = c;
    // 各层同步缩放，保证逐层递进动画里整颗橙子一起放大
    const scale = curR('outer');
    // 果园外圈：淡叶环
    if (shown('field')) {
      const em = emph('field');
      ctx.save();
      ctx.strokeStyle = `rgba(116,173,98,${0.16 * em})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 9]);
      ctx.beginPath();
      ctx.arc(cx, cy, 1.22 * scale * unit, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    // 果皮 + 油胞微粒
    if (shown('outer')) {
      const em = emph('outer'), r = curR('outer') * unit;
      const g = ctx.createRadialGradient(cx, cy, r * 0.82, cx, cy, r * 1.06);
      g.addColorStop(0, `rgba(255,246,230,${0.85 * em})`);
      g.addColorStop(0.28, `rgba(243,162,75,${0.62 * em})`);
      g.addColorStop(0.72, `rgba(228,118,29,${0.7 * em})`);
      g.addColorStop(1, `rgba(200,92,16,${0.12 * em})`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, r * 1.06, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(228,118,29,${0.48 * em})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(255,246,230,${0.55 * em})`;
      for (const o of OIL_CELLS) {
        ctx.beginPath();
        ctx.arc(cx + Math.cos(o.a) * o.r * unit, cy + Math.sin(o.a) * o.r * unit, o.s, 0, TAU);
        ctx.fill();
      }
    }
    // 八瓣果肉
    if (shown('middle')) {
      const em = emph('middle');
      for (let seg = 0; seg < 8; seg++) pulpSector(c, seg, 0.16 * scale, 0.82 * scale, 0.42 * em);
    }
    // 果籽带：圆润果籽沿轨道轻弹
    if (shown('tools')) {
      const em = emph('tools'), r = 0.83 * scale * unit;
      ctx.save();
      ctx.strokeStyle = `rgba(255,246,230,${0.6 * em})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(200,92,16,${0.22 * em})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU + T * 0.04 + Math.sin(T * 2 + k) * 0.015;
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a + Math.PI / 2);
        const hop = 1 + 0.12 * Math.sin(T * 2.4 + k * 1.3);
        ctx.fillStyle = `rgba(255,240,212,${0.9 * em})`;
        ctx.beginPath(); ctx.ellipse(0, 0, 3.4 * hop, 5.2 * hop, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = `rgba(200,92,16,${0.5 * em})`;
        ctx.beginPath(); ctx.ellipse(0, 0, 2.1 * hop, 3.5 * hop, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
    // 果心白髓
    if (shown('inner')) {
      const em = emph('inner'), r = 0.44 * scale * unit;
      ctx.save();
      ctx.strokeStyle = `rgba(255,246,230,${0.85 * em})`;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(223,106,22,${0.22 * em})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
      ctx.restore();
    }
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
      let alpha = (L.kind === 'tree' ? 0.26 : L.kind === 'cross' ? 0.08 : 0.12) * (0.35 + 0.65 * depth) * em + L.flash * 0.55;
      if (hover === a || hover === b) alpha += 0.36;
      if (alpha < 0.012) continue;
      const active = hover === a || hover === b || a.id === selected || b.id === selected;
      drawLink(c, L, alpha, active);
    }
    ctx.restore();
  },

  drawNode(c, n, em, isSel, isHover) {
    const { ctx, T, hover } = c;
    const boost = n.flash + (isSel ? 0.55 : 0) + (isHover ? 0.45 : 0);
    const bounce = 1 + 0.07 * Math.sin(T * 2.6 + n.ux * 10 + n.uz * 8);
    const R = n.size * c.unit * n.k * bounce;
    const depth = clamp(n.z * 0.5 + 0.5, 0, 1);
    const alpha = clamp((0.68 + 0.3 * depth + boost * 0.25) * em, 0, 1);

    ctx.save();
    ctx.globalAlpha = alpha;
    // 圆润果肉粒：白色果粒膜 + 橙色果浆
    ctx.fillStyle = '#fff6e6';
    ctx.beginPath(); ctx.arc(n.sx, n.sy, R * 1.24, 0, TAU); ctx.fill();
    const g = ctx.createRadialGradient(n.sx - R * 0.3, n.sy - R * 0.35, 0, n.sx, n.sy, R);
    g.addColorStop(0, '#ffe4b8');
    g.addColorStop(0.45, n.color);
    g.addColorStop(1, n.color);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(n.sx, n.sy, R, 0, TAU); ctx.fill();
    ctx.globalAlpha = alpha * 0.75;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(n.sx - R * 0.3, n.sy - R * 0.32, R * 0.24, R * 0.16, -0.5, 0, TAU); ctx.fill();
    if (isSel || isHover || hover === n) {
      ctx.globalAlpha = clamp(0.9 * em, 0, 1);
      ctx.strokeStyle = '#c85c10';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(n.sx, n.sy, R * 1.9 + 3, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  },

  drawLabels(c) {
    drawFlatLabels(c, '#5a2d0c', 1.5);
  },

  drawCore(c) {
    const { ctx, cx, cy, unit, T, shown, emph, curR } = c;
    if (!shown('inner')) return;
    const em = emph('inner');
    const r = Math.max(12, 0.44 * curR('outer') * unit * 0.16) * (1 + 0.04 * Math.sin(T * 1.8));
    ctx.save();
    ctx.globalAlpha = em;
    // 中心白髓与八瓣瓣膜交汇
    ctx.fillStyle = '#fff6e6';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(223,106,22,0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    for (let seg = 0; seg < 8; seg++) {
      const a = seg * SECTOR;
      ctx.strokeStyle = 'rgba(255,246,230,0.9)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8);
      ctx.lineTo(cx + Math.cos(a) * r * 2.3, cy + Math.sin(a) * r * 2.3);
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.6);
    g.addColorStop(0, '#f58b2e');
    g.addColorStop(1, '#df6a16');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.52, 0, TAU); ctx.fill();
    ctx.restore();
  },
};
