import type { MotifKey } from '../../../domain/types';
import { keyOf, kindOf, pathAt, type Kind, type Root, type Row } from '../model';
import { DEPTH_OF, LAYER_OF, MAP_THEMES, type MapLayerKey, type MapLevel } from '../mapThemes';

export type CosmosLayer = MapLayerKey;
export type CosmosLevel = MapLevel;

/** 沉星（星穹地图）的兼容导出；各主题色板统一见 mapThemes.ts */
export const LAYER_COLOR = MAP_THEMES.starAtlas.layerColor;
export const LAYER_RGB = MAP_THEMES.starAtlas.layerRgb;
export const LAYER_INFO = MAP_THEMES.starAtlas.layerInfo;
export const LEVELS = MAP_THEMES.starAtlas.levels;
export { LAYER_OF, DEPTH_OF };

export type CosmosNode = {
  id: string;
  row: Row;
  layer: CosmosLayer;
  kind: Kind;
  ux: number; uy: number; uz: number;
  r: number;
  size: number;
  color: string;
  parent?: string;
  // 投影缓存，由渲染循环原地更新
  sx: number; sy: number; z: number; k: number; ready: boolean;
  flash: number;
  toolIndex: number;
};
export type CosmosLink = { a: CosmosNode; b: CosmosNode; kind: 'tree' | 'same' | 'cross'; flash: number };
export type CosmosStats = Record<CosmosLayer, number> & { total: number; hidden: number; folders: number; linked: number; changed: number };
export type CosmosData = { nodes: CosmosNode[]; links: CosmosLink[]; stats: CosmosStats; coreName: string; corePath: string; motif: MotifKey };

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function mulberry32(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fibonacciPoint(i: number, count: number, rand: () => number, jitter: number): [number, number, number] {
  const y = 1 - (i / Math.max(1, count - 1)) * 2;
  const radius = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = GOLDEN * i;
  const u = Math.cos(theta) * radius + (rand() - 0.5) * jitter;
  const v = y + (rand() - 0.5) * jitter;
  const w = Math.sin(theta) * radius + (rand() - 0.5) * jitter;
  const len = Math.hypot(u, v, w) || 1;
  return [u / len, v / len, w / len];
}

// 星野：三条旋臂上的螺旋盘分布，避免污染球壳球面坐标（沉星）
function starFieldDiskPoint(i: number, rand: () => number): { ux: number; uy: number; uz: number; r: number } {
  const arm = i % 3;
  const t = (i + 1) / 120;
  const angle = arm * (TAU / 3) + t * 4.6 + (rand() - 0.5) * 0.5;
  const r = 1.24 + t * 2.0 + (rand() - 0.5) * 0.22;
  return { ux: Math.cos(angle), uy: (rand() - 0.5) * 0.32, uz: Math.sin(angle), r };
}

// 潮汐：同心潮位带上的洋流旋涡（俯视平面，uy 仅作轻微浮沉）
function tideBandPoint(i: number, count: number, rand: () => number, band: number): [number, number, number] {
  const base = GOLDEN * i + band * 0.85;
  const swirl = (1 - band) * 0.55 + Math.sin(base * 2) * 0.05;
  const a = base + swirl + (rand() - 0.5) * 0.16;
  return [Math.cos(a), (rand() - 0.5) * 0.12, Math.sin(a)];
}
function tideFieldPoint(i: number, rand: () => number): { ux: number; uy: number; uz: number; r: number } {
  const arm = i % 3;
  const t = (i + 1) / 180;
  const a = arm * (TAU / 3) + t * 3.2 + (rand() - 0.5) * 0.45;
  const r = 1.2 + t * 0.7 + (rand() - 0.5) * 0.14;
  return { ux: Math.cos(a), uy: (rand() - 0.5) * 0.06, uz: Math.sin(a), r };
}

// 橙子：八瓣果肉扇区，节点避开瓣膜落在新月形果肉里
function orangeBandPoint(i: number, rand: () => number, band: number): [number, number, number] {
  const sector = TAU / 8;
  const seg = i % 8;
  const slice = Math.floor(i / 8);
  const frac = 0.15 + ((slice * 0.6180339887) % 1) * 0.7;
  const a = seg * sector + frac * sector + band * 0.06 + (rand() - 0.5) * 0.035;
  return [Math.cos(a), (rand() - 0.5) * 0.05, Math.sin(a)];
}
function orangeFieldPoint(i: number, rand: () => number): { ux: number; uy: number; uz: number; r: number } {
  const a = GOLDEN * i + (rand() - 0.5) * 0.28;
  const r = 1.2 + Math.sqrt((i + 1) / 160) * 0.7 + (rand() - 0.5) * 0.14;
  return { ux: Math.cos(a), uy: (rand() - 0.5) * 0.04, uz: Math.sin(a), r };
}

const STAR_CAP: Record<CosmosLayer, number> = { inner: 64, middle: 130, tools: 36, outer: 180, field: 520 };
const FLAT_CAP: Record<CosmosLayer, number> = { inner: 88, middle: 188, tools: 48, outer: 240, field: 560 };

export function buildCosmos(rows: Row[], root: Root, motif: MotifKey = 'starAtlas'): CosmosData {
  const theme = MAP_THEMES[motif];
  const flat = motif !== 'starAtlas';
  const CAP = flat ? FLAT_CAP : STAR_CAP;
  const rand = mulberry32(20261231);
  const todos: { row: Row; kind: Kind; uses: number; changed: boolean; layer: CosmosLayer }[] = rows
    .filter(r => !r.action && r.relative !== '')
    .map(row => {
      const kind = kindOf(row);
      const uses = row.uses?.length ?? 0;
      const changed = row.checks?.some(c => c.result.status !== 'ok') ?? false;
      let layer: CosmosLayer;
      if (row.depth <= 1) layer = 'inner';
      else if (uses > 0 || changed) layer = 'tools';
      else if (row.depth === 2) layer = 'middle';
      else layer = 'outer';
      return { row, kind, uses, changed, layer };
    });

  // 层容量有限时，最外层的条目散落到远景而不是直接丢弃
  const buckets: Record<CosmosLayer, typeof todos> = { inner: [], middle: [], tools: [], outer: [], field: [] };
  for (const item of todos) {
    if (buckets[item.layer].length >= CAP[item.layer]) buckets.field.push({ ...item, layer: 'field' });
    else buckets[item.layer].push(item);
  }
  // 外环中挑出约五分之一散落到远景，让全景呈现三层之外的远景条目
  const scatter = buckets.outer.filter((_, i) => i % 5 === 2);
  if (scatter.length && buckets.field.length + scatter.length <= CAP.field) {
    buckets.outer = buckets.outer.filter((_, i) => i % 5 !== 2);
    for (const item of scatter) buckets.field.push({ ...item, layer: 'field' });
  }
  // 远景本身也有上限，超出部分只计入隐藏统计
  const hidden = Math.max(0, buckets.field.length - CAP.field);
  buckets.field = buckets.field.slice(0, CAP.field);

  const nodes: CosmosNode[] = [];
  const byId = new Map<string, CosmosNode>();
  const make = (item: (typeof todos)[number], u: [number, number, number], r: number, size: number, color: string, toolIndex = -1) => {
    const node: CosmosNode = {
      id: item.row.key,
      row: item.row,
      layer: item.layer,
      kind: item.kind,
      ux: u[0], uy: u[1], uz: u[2],
      r, size, color,
      parent: item.row.relative.includes('/') ? item.row.relative.slice(0, item.row.relative.lastIndexOf('/')) : '',
      sx: 0, sy: 0, z: 0, k: 1, ready: false, flash: 0, toolIndex,
    };
    nodes.push(node);
    byId.set(node.id, node);
    return node;
  };

  const bandPoint = (layer: CosmosLayer, i: number, count: number): [number, number, number] => {
    if (motif === 'tide') return tideBandPoint(i, count, rand, DEPTH_OF[layer] / 3);
    if (motif === 'orange') return orangeBandPoint(i, rand, DEPTH_OF[layer] / 3);
    return fibonacciPoint(i, count, rand, layer === 'inner' ? 0.34 : layer === 'middle' ? 0.44 : 0.52);
  };
  const fieldPoint = (i: number) => {
    if (motif === 'tide') return tideFieldPoint(i, rand);
    if (motif === 'orange') return orangeFieldPoint(i, rand);
    return starFieldDiskPoint(i, rand);
  };
  const bandRadius = (layer: CosmosLayer) => theme.radius[layer] * (flat ? 0.86 + rand() * 0.26 : 1);
  const sizeOf = (layer: CosmosLayer, folder: boolean) => {
    if (layer === 'tools') return flat ? 0.028 : 0.026;
    if (layer === 'inner') return folder ? 0.026 : 0.02;
    if (layer === 'field') return 0.018 + rand() * 0.012;
    return flat ? 0.021 + rand() * 0.011 : 0.02 + rand() * 0.012;
  };
  const colorOf = (item: (typeof todos)[number], layer: CosmosLayer) => {
    if (layer === 'inner') return item.row.folder ? theme.layerColor.inner : theme.kindColor.slide;
    if (layer === 'tools') return item.changed ? theme.layerColor.tools : theme.kindColor.document;
    return theme.kindColor[item.kind];
  };

  buckets.inner.forEach((item, i) => make(item, bandPoint('inner', i, buckets.inner.length), bandRadius('inner'), sizeOf('inner', item.row.folder), colorOf(item, 'inner')));
  buckets.middle.forEach((item, i) => make(item, bandPoint('middle', i, buckets.middle.length), bandRadius('middle'), sizeOf('middle', item.row.folder), colorOf(item, 'middle')));
  buckets.tools.forEach((item, i) => {
    const a = (i / Math.max(1, buckets.tools.length)) * TAU;
    const u: [number, number, number] = flat ? [Math.cos(a), 0, Math.sin(a)] : [Math.cos(a), 0, Math.sin(a)];
    make(item, u, theme.radius.tools, sizeOf('tools', item.row.folder), colorOf(item, 'tools'), i);
  });
  buckets.outer.forEach((item, i) => make(item, bandPoint('outer', i, buckets.outer.length), bandRadius('outer'), sizeOf('outer', item.row.folder), colorOf(item, 'outer')));
  buckets.field.forEach((item, i) => {
    const p = fieldPoint(i);
    make(item, [p.ux, p.uy, p.uz], p.r, sizeOf('field', item.row.folder), colorOf(item, 'field'));
  });

  const links: CosmosLink[] = [];
  const link = (a: CosmosNode, b: CosmosNode, kind: CosmosLink['kind']) => {
    if (a === b) return;
    links.push({ a, b, kind, flash: 0 });
  };
  // 父子文件树连线：让目录骨架在地图里依然可追踪
  for (const node of nodes) {
    if (node.parent) {
      const parent = byId.get(node.parent);
      if (parent) link(parent, node, 'tree');
    }
  }
  const nearest = (from: CosmosNode, pool: CosmosNode[], k: number, kind: CosmosLink['kind']) => {
    if (!pool.length) return;
    const sample = pool.length <= k ? pool : Array.from({ length: k }, () => pool[(rand() * pool.length) | 0]);
    let best: CosmosNode | null = null;
    let score = -2;
    for (const cand of sample) {
      const dot = from.ux * cand.ux + from.uy * cand.uy + from.uz * cand.uz;
      if (dot > score) { score = dot; best = cand; }
    }
    if (best) link(from, best, kind);
  };
  const byLayer = (layer: CosmosLayer) => nodes.filter(n => n.layer === layer);
  const inner = byLayer('inner'), middle = byLayer('middle'), outer = byLayer('outer'), field = byLayer('field');
  inner.forEach(n => nearest(n, inner, 2, 'same'));
  middle.forEach(n => { nearest(n, middle, 2, 'same'); nearest(n, inner, 3, 'cross'); });
  outer.forEach(n => { nearest(n, outer, 2, 'same'); nearest(n, middle, 4, 'cross'); });
  field.forEach(n => { nearest(n, field, 1, 'same'); if (rand() < 0.3) nearest(n, middle, 3, 'cross'); });

  const stats: CosmosStats = {
    inner: buckets.inner.length,
    middle: buckets.middle.length,
    tools: buckets.tools.length,
    outer: buckets.outer.length,
    field: buckets.field.length,
    total: Math.min(todos.length, nodes.length),
    hidden,
    folders: todos.filter(t => t.row.folder).length,
    linked: todos.filter(t => t.uses > 0).length,
    changed: todos.filter(t => t.changed).length,
  };
  return {
    nodes, links, stats, motif,
    coreName: root.name,
    corePath: root.root,
  };
}

export function focusNodePath(root: Root, node: CosmosNode) {
  return pathAt(root.root, node.row.relative);
}

export function nodeKey(node: CosmosNode) {
  return keyOf(node.row.relative);
}
