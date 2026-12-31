import { keyOf, kindOf, pathAt, type Kind, type Root, type Row } from '../model';

export type CosmosLayer = 'inner' | 'middle' | 'tools' | 'outer' | 'field';
export type CosmosLevel = 0 | 1 | 2 | 3;

export const LAYER_COLOR: Record<CosmosLayer, string> = {
  inner: '#ffb85c',
  middle: '#7fdcff',
  tools: '#ffa24d',
  outer: '#b9a2ff',
  field: '#8fb4ff',
};
export const LAYER_RGB: Record<CosmosLayer, string> = {
  inner: '255,184,92',
  middle: '127,220,255',
  tools: '255,162,77',
  outer: '185,162,255',
  field: '143,180,255',
};
export const LAYER_INFO: { key: CosmosLayer; level: CosmosLevel; title: string; desc: string }[] = [
  { key: 'inner', level: 3, title: '内核 · 目录骨架', desc: '顶层目录与核心归档，决定星图的主干结构' },
  { key: 'middle', level: 2, title: '中层 · 项目资料', desc: '已关联项目的文档、表格与演示，随目录展开' },
  { key: 'tools', level: 2, title: '中层 · 工具卫星带', desc: '有项目关联或内容变动的条目，沿倾斜轨道环绕' },
  { key: 'outer', level: 1, title: '外环 · 档案文件', desc: '其余散落的文件与子目录，按类型着色' },
  { key: 'field', level: 0, title: '星野 · 散落条目', desc: '球壳之外的远景条目，仅在全景中显示' },
];
export const LEVELS: { key: CosmosLevel; name: string; radius: number; fill: number }[] = [
  { key: 0, name: '全景', radius: 1.0, fill: 0.72 },
  { key: 1, name: '外环', radius: 1.0, fill: 0.92 },
  { key: 2, name: '中层', radius: 0.74, fill: 0.95 },
  { key: 3, name: '内核', radius: 0.46, fill: 0.96 },
];
export const LAYER_OF: Record<CosmosLayer, CosmosLevel> = {
  inner: 3, middle: 2, tools: 2, outer: 1, field: 0,
};
export const DEPTH_OF: Record<CosmosLayer, number> = {
  inner: 0, middle: 1, tools: 1, outer: 2, field: 3,
};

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
export type CosmosData = { nodes: CosmosNode[]; links: CosmosLink[]; stats: CosmosStats; coreName: string; corePath: string };

const TAU = Math.PI * 2;
const KIND_COLOR: Record<Kind, string> = {
  folder: '#ffb85c',
  document: '#7fdcff',
  sheet: '#8ff0d8',
  slide: '#ffd17a',
  image: '#b9a2ff',
  video: '#ff92c2',
  other: '#8fb4ff',
  all: '#cfe6ff',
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

function fibonacciPoint(i: number, count: number, rand: () => number, jitter: number): [number, number, number] {
  const y = 1 - (i / Math.max(1, count - 1)) * 2;
  const radius = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = Math.PI * (3 - Math.sqrt(5)) * i;
  const u = Math.cos(theta) * radius + (rand() - 0.5) * jitter;
  const v = y + (rand() - 0.5) * jitter;
  const w = Math.sin(theta) * radius + (rand() - 0.5) * jitter;
  const len = Math.hypot(u, v, w) || 1;
  return [u / len, v / len, w / len];
}

// 星野：三条旋臂上的螺旋盘分布，避免污染球壳球面坐标
function fieldDiskPoint(i: number, rand: () => number): { ux: number; uy: number; uz: number; r: number } {
  const arm = i % 3;
  const t = (i + 1) / 120;
  const angle = arm * (TAU / 3) + t * 4.6 + (rand() - 0.5) * 0.5;
  const r = 1.24 + t * 2.0 + (rand() - 0.5) * 0.22;
  return { ux: Math.cos(angle), uy: (rand() - 0.5) * 0.32, uz: Math.sin(angle), r };
}

const CAP: Record<CosmosLayer, number> = { inner: 64, middle: 130, tools: 36, outer: 180, field: 520 };

export function buildCosmos(rows: Row[], root: Root): CosmosData {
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

  // 球壳容量有限时，最外层的条目散落到星野而不是直接丢弃
  const buckets: Record<CosmosLayer, typeof todos> = { inner: [], middle: [], tools: [], outer: [], field: [] };
  for (const item of todos) {
    if (buckets[item.layer].length >= CAP[item.layer]) buckets.field.push({ ...item, layer: 'field' });
    else buckets[item.layer].push(item);
  }
  // 外环中挑出约五分之一散落到星野，让全景呈现三层之外的远景星尘
  const scatter = buckets.outer.filter((_, i) => i % 5 === 2);
  if (scatter.length && buckets.field.length + scatter.length <= CAP.field) {
    buckets.outer = buckets.outer.filter((_, i) => i % 5 !== 2);
    for (const item of scatter) buckets.field.push({ ...item, layer: 'field' });
  }
  // 星野本身也有上限，超出部分只计入隐藏统计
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

  // 内核：顶层目录与核心文件，金色暖光
  buckets.inner.forEach((item, i) => {
    const u = fibonacciPoint(i, buckets.inner.length, rand, 0.34);
    make(item, u, 0.46, item.row.folder ? 0.026 : 0.02, item.row.folder ? '#ffb85c' : '#ffcf8c');
  });
  // 中层：项目资料与常用文件，文档青 / 表格绿 / 图片紫
  buckets.middle.forEach((item, i) => {
    const u = fibonacciPoint(i, buckets.middle.length, rand, 0.44);
    make(item, u, 0.74, 0.02 + rand() * 0.012, KIND_COLOR[item.kind]);
  });
  // 工具卫星带：沿中层倾斜轨道分布，标记关联与变动
  buckets.tools.forEach((item, i) => {
    const a = (i / Math.max(1, buckets.tools.length)) * TAU;
    make(item, [Math.cos(a), 0, Math.sin(a)], 0.8, 0.026, item.changed ? '#ff8f5a' : '#ffa24d', i);
  });
  // 外环：其余档案文件，紫色星尘
  buckets.outer.forEach((item, i) => {
    const u = fibonacciPoint(i, buckets.outer.length, rand, 0.52);
    make(item, u, 1.0, 0.016 + rand() * 0.01, KIND_COLOR[item.kind]);
  });
  // 星野：螺旋盘散落，接入同层近邻与跨层回链
  buckets.field.forEach((item, i) => {
    const p = fieldDiskPoint(i, rand);
    make(item, [p.ux, p.uy, p.uz], p.r, 0.018 + rand() * 0.012, KIND_COLOR[item.kind]);
  });

  const links: CosmosLink[] = [];
  const link = (a: CosmosNode, b: CosmosNode, kind: CosmosLink['kind']) => {
    if (a === b) return;
    links.push({ a, b, kind, flash: 0 });
  };
  // 父子文件树连线：让目录骨架在星图里依然可追踪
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
    nodes, links, stats,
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
