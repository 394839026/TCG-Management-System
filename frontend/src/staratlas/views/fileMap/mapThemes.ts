import type { MotifKey } from '../../domain/types';
import type { Kind } from './model';

export type MapLayerKey = 'inner' | 'middle' | 'tools' | 'outer' | 'field';
export type MapLevel = 0 | 1 | 2 | 3;

export interface MapLayerCopy {
  key: MapLayerKey;
  level: MapLevel;
  title: string;
  desc: string;
}

export interface MapTheme {
  key: MotifKey;
  /** 地图主标题 */
  title: string;
  /** 顶部排布切换项名称 */
  modeLabel: string;
  /** 副标题前缀，后接根目录名 */
  subtitle: string;
  /** 概览说明 */
  overview: string;
  /** 层级按钮（对应 0-3），radius/fill 供沉星星穹缩放使用 */
  levels: { key: MapLevel; name: string; radius: number; fill: number }[];
  /** 各层图例 */
  layerInfo: MapLayerCopy[];
  /** 层色（hex） */
  layerColor: Record<MapLayerKey, string>;
  /** 层色（rgb 三元组，用于 rgba） */
  layerRgb: Record<MapLayerKey, string>;
  /** 文件类型配色 */
  kindColor: Record<Kind, string>;
  /** 层半径分布 */
  radius: Record<MapLayerKey, number>;
  /** 悬停卡里的「条目」叫法 */
  unit: string;
  /** 悬停卡里的层级末位兜底 */
  fallbackLayer: string;
}

export const LAYER_OF: Record<MapLayerKey, MapLevel> = {
  inner: 3, middle: 2, tools: 2, outer: 1, field: 0,
};
export const DEPTH_OF: Record<MapLayerKey, number> = {
  inner: 0, middle: 1, tools: 1, outer: 2, field: 3,
};

const STAR_LAYER_RGB: Record<MapLayerKey, string> = {
  inner: '255,184,92',
  middle: '127,220,255',
  tools: '255,162,77',
  outer: '185,162,255',
  field: '143,180,255',
};
const STAR_LAYER_COLOR: Record<MapLayerKey, string> = {
  inner: '#ffb85c',
  middle: '#7fdcff',
  tools: '#ffa24d',
  outer: '#b9a2ff',
  field: '#8fb4ff',
};
const STAR_KIND_COLOR: Record<Kind, string> = {
  folder: '#ffb85c',
  document: '#7fdcff',
  sheet: '#8ff0d8',
  slide: '#ffd17a',
  image: '#b9a2ff',
  video: '#ff92c2',
  other: '#8fb4ff',
  all: '#cfe6ff',
};

export const MAP_THEMES: Record<MotifKey, MapTheme> = {
  starAtlas: {
    key: 'starAtlas',
    title: '文件星图',
    modeLabel: '星穹地图',
    subtitle: '三层星轨 · ',
    overview: '三层文件星轨：内核、中层、外环，星野收纳散落条目。展示当前目录的文件分布与项目关联。点击节点看详情，双击打开或预览；拖拽旋转，滚轮或 0-3 逐层递进。',
    levels: [
      { key: 0, name: '全景', radius: 1.0, fill: 0.72 },
      { key: 1, name: '外环', radius: 1.0, fill: 0.92 },
      { key: 2, name: '中层', radius: 0.74, fill: 0.95 },
      { key: 3, name: '内核', radius: 0.46, fill: 0.96 },
    ],
    layerInfo: [
      { key: 'inner', level: 3, title: '内核 · 目录骨架', desc: '顶层目录与核心归档，决定星图的主干结构' },
      { key: 'middle', level: 2, title: '中层 · 项目资料', desc: '已关联项目的文档、表格与演示，随目录展开' },
      { key: 'tools', level: 2, title: '中层 · 工具卫星带', desc: '有项目关联或内容变动的条目，沿倾斜轨道环绕' },
      { key: 'outer', level: 1, title: '外环 · 档案文件', desc: '其余散落的文件与子目录，按类型着色' },
      { key: 'field', level: 0, title: '星野 · 散落条目', desc: '球壳之外的远景条目，仅在全景中显示' },
    ],
    layerColor: STAR_LAYER_COLOR,
    layerRgb: STAR_LAYER_RGB,
    kindColor: STAR_KIND_COLOR,
    radius: { inner: 0.46, middle: 0.74, tools: 0.8, outer: 1.0, field: 1.0 },
    unit: '文件',
    fallbackLayer: '星野',
  },
  tide: {
    key: 'tide',
    title: '文件潮汐图',
    modeLabel: '潮汐海图',
    subtitle: '三层潮位 · ',
    overview: '三层潮位海图：潮源、浅滩、外海，远潮收纳散落条目。点击水滴看详情，双击打开或预览；拖拽转动海图，滚轮或 0-3 随潮位逐层回流。',
    levels: [
      { key: 0, name: '全景', radius: 1.0, fill: 0.72 },
      { key: 1, name: '外海', radius: 1.0, fill: 0.92 },
      { key: 2, name: '浅滩', radius: 0.72, fill: 0.95 },
      { key: 3, name: '潮源', radius: 0.44, fill: 0.96 },
    ],
    layerInfo: [
      { key: 'inner', level: 3, title: '潮源 · 目录骨架', desc: '中心灯塔与核心归档，决定潮水从哪里升起' },
      { key: 'middle', level: 2, title: '浅滩 · 项目资料', desc: '已关联项目的文档、表格与演示，随潮位浮现' },
      { key: 'tools', level: 2, title: '浅滩 · 回流带', desc: '有项目关联或内容变动的条目，沿洋流回流' },
      { key: 'outer', level: 1, title: '外海 · 档案文件', desc: '其余散落的文件与子目录，按类型着色' },
      { key: 'field', level: 0, title: '远潮 · 散落条目', desc: '潮带之外的远景条目，仅在全景中显示' },
    ],
    layerColor: {
      inner: '#0d7d7a',
      middle: '#2fa6a0',
      tools: '#14b8a6',
      outer: '#5dbdb8',
      field: '#8ed0cc',
    },
    layerRgb: {
      inner: '13,125,122',
      middle: '47,166,160',
      tools: '20,184,166',
      outer: '93,189,184',
      field: '142,208,204',
    },
    kindColor: {
      folder: '#0d7d7a',
      document: '#2b9ba6',
      sheet: '#3aae94',
      slide: '#d98b55',
      image: '#6f8fd0',
      video: '#d57a9d',
      other: '#6aa8b5',
      all: '#0e8f8b',
    },
    radius: { inner: 0.44, middle: 0.72, tools: 0.83, outer: 1.0, field: 1.0 },
    unit: '水滴',
    fallbackLayer: '远潮',
  },
  orange: {
    key: 'orange',
    title: '文件果园',
    modeLabel: '橙瓣果园',
    subtitle: '三层果瓣 · ',
    overview: '三层果瓣地图：果心、果肉、果皮，果园收纳散落条目。点击果肉粒看详情，双击打开或预览；拖拽转动果园，滚轮或 0-3 一瓣一瓣剥开。',
    levels: [
      { key: 0, name: '全景', radius: 1.0, fill: 0.72 },
      { key: 1, name: '果皮', radius: 1.0, fill: 0.92 },
      { key: 2, name: '果肉', radius: 0.72, fill: 0.95 },
      { key: 3, name: '果心', radius: 0.44, fill: 0.96 },
    ],
    layerInfo: [
      { key: 'inner', level: 3, title: '果心 · 目录骨架', desc: '顶层目录与核心归档，是整颗橙子的中心白髓' },
      { key: 'middle', level: 2, title: '果肉 · 项目资料', desc: '八瓣果肉里已关联项目的文档、表格与演示' },
      { key: 'tools', level: 2, title: '果肉 · 果籽带', desc: '有项目关联或内容变动的条目，沿果籽轨道轻弹' },
      { key: 'outer', level: 1, title: '果皮 · 档案文件', desc: '其余散落的文件与子目录，按类型着色' },
      { key: 'field', level: 0, title: '果园 · 散落条目', desc: '果香飘散的远景条目，仅在全景中显示' },
    ],
    layerColor: {
      inner: '#df6a16',
      middle: '#f58b2e',
      tools: '#c85c10',
      outer: '#e4761d',
      field: '#86c17a',
    },
    layerRgb: {
      inner: '223,106,22',
      middle: '245,139,46',
      tools: '200,92,16',
      outer: '228,118,29',
      field: '134,193,122',
    },
    kindColor: {
      folder: '#d96a16',
      document: '#f59b45',
      sheet: '#74ad62',
      slide: '#eab04b',
      image: '#e07d6b',
      video: '#d5719a',
      other: '#cf9455',
      all: '#df6a16',
    },
    radius: { inner: 0.44, middle: 0.72, tools: 0.83, outer: 1.0, field: 1.0 },
    unit: '果肉粒',
    fallbackLayer: '果园',
  },
};

export const mapModeLabel = (motif: MotifKey) => MAP_THEMES[motif].modeLabel;
