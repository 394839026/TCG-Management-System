import { LAYER_OF, type CosmosData, type CosmosLayer, type CosmosLevel, type CosmosNode } from './cosmosModel';
import type { MapTheme } from '../mapThemes';

export type FlatPoint = { x: number; y: number; depth: number; k: number };

export type FlatContext = {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  cx: number;
  cy: number;
  /** 半径 1 对应的屏幕像素 */
  unit: number;
  T: number;
  level: CosmosLevel;
  glow: boolean;
  data: CosmosData;
  theme: MapTheme;
  hover: CosmosNode | null;
  selected: string | null;
  shown: (key: CosmosLayer) => boolean;
  emph: (key: CosmosLayer) => number;
  curR: (key: CosmosLayer) => number;
  /** 把单位方向向量按当前视角旋转、缩放并投影到屏幕 */
  place: (ux: number, uy: number, uz: number, r: number, layer: CosmosLayer) => FlatPoint;
  sprite: (hex: string, hot?: boolean) => HTMLCanvasElement;
  rgb: (hex: string) => string;
};

export interface FlatRenderer {
  /** 画布底色与氛围粒子（在用户自定义背景图之后绘制） */
  drawBackdrop(c: FlatContext): void;
  /** 潮位线 / 果瓣 / 洋流等环境装饰 */
  drawScenery(c: FlatContext): void;
  /** 连线风格 */
  drawLinks(c: FlatContext): void;
  /** 单个节点 */
  drawNode(c: FlatContext, n: CosmosNode, em: number, isSel: boolean, isHover: boolean): void;
  /** 标签绘制 */
  drawLabels(c: FlatContext): void;
  /** 中心主视觉 */
  drawCore(c: FlatContext): void;
}

const LABEL_PRIORITY: CosmosLayer[] = ['inner', 'tools', 'middle', 'outer', 'field'];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** 扁平地图的标签避让：按层级与选中态优先，重叠的标签自动让位，避免全景糊成一团 */
export function drawFlatLabels(c: FlatContext, color: string, gap = 1.55) {
  const { ctx, level, data, shown, emph, selected, hover } = c;
  ctx.save();
  ctx.font = '11px "Inter","PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  const priority = (n: CosmosNode) => (n.id === selected || hover === n ? -1 : LABEL_PRIORITY.indexOf(n.layer));
  const nodes = [...data.nodes].sort((a, b) => priority(a) - priority(b));
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  for (const n of nodes) {
    if (!shown(n.layer) || (level !== 0 && LAYER_OF[n.layer] !== level)) continue;
    const em = emph(n.layer);
    if (em < 0.55) continue;
    const name = n.row.name.length > 16 ? n.row.name.slice(0, 15) + '…' : n.row.name;
    const w = ctx.measureText(name).width + 6;
    const y = n.sy - n.size * c.unit * n.k * gap - 5;
    const box = { x: n.sx - w / 2, y: y - 11, w, h: 14 };
    if (placed.some(b => !(box.x + box.w < b.x || box.x > b.x + b.w || box.y + box.h < b.y || box.y > b.y + b.h))) continue;
    placed.push(box);
    ctx.globalAlpha = clamp(em * 0.9, 0, 1);
    ctx.fillStyle = color;
    ctx.fillText(name, n.sx, y);
  }
  ctx.restore();
}
