import type { MotifKey, SoundMode } from './types';

/**
 * 主题语汇。功能性标签保持一眼能懂（数字就在旁边），只在动词、引导语与反馈里体现主题气质。
 */
export interface MotifCopy {
  key: MotifKey;
  name: string;
  english: string;
  /** 设置页主题卡说明 */
  subtitle: string;
  /** 首页意境态的一句引导 */
  kicker: string;
  /** 首页三项摘要的标签 */
  statHours: string;
  statStreak: string;
  /** 状态栏「完成 x/y」里的动词 */
  statusVerb: string;
  /** 复盘页「今日完成」 */
  progressVerb: string;
  /** 今日小结卡标题 */
  artifactTitle: string;
  /** 全屏专注层标签 */
  chamberKicker: string;
  /** 完成任务时的主题化反馈 */
  completeToast: string;
  /** 意境态 → 推进态按钮 */
  expandLabel: string;
  /** 推进态 → 意境态按钮 */
  calmLabel: string;
  /** 该主题推荐的专注音景 */
  defaultSound: Exclude<SoundMode, 'off'>;
  /** 推荐外观：星轨深色优先 */
  preferredAppearance: 'light' | 'dark';
  /** 托盘菜单 */
  tray: { show: string; hyperfocus: string; review: string; quit: string; tooltip: string };
  /** 导出小结卡底部签名 */
  exportFooter: string;
  exportTagline: string;
}

export const MOTIFS: Record<MotifKey, MotifCopy> = {
  starAtlas: {
    key: 'starAtlas',
    name: '沉星',
    english: 'StarAtlas',
    subtitle: '夜空靛 · 卫星即项目 · 等宽刻度',
    kicker: 'CALIBRATE · 回到当前相位',
    statHours: '今日航程',
    statStreak: '连续周天',
    statusVerb: '入轨',
    progressVerb: '今日入轨',
    artifactTitle: '今日航迹',
    chamberKicker: 'ON ORBIT',
    completeToast: '卫星点亮，已入轨',
    expandLabel: '推进视图',
    calmLabel: '沉星',
    defaultSound: 'deep',
    preferredAppearance: 'dark',
    tray: {
      show: '打开星图工作台',
      hyperfocus: '进入轨道专注',
      review: '查看今日航迹',
      quit: '退出星图',
      tooltip: '星图 · StarAtlas',
    },
    exportFooter: 'STARATLAS · LOCAL BUILD',
    exportTagline: '每一个项目都是一颗卫星，稳定的投入让它保持在轨。',
  },
  tide: {
    key: 'tide',
    name: '潮汐',
    english: 'Tide',
    subtitle: '海玻璃青 · 呼吸水波 · 圆体',
    kicker: '让注意力随潮水回流',
    statHours: '今日水位',
    statStreak: '连续潮汐',
    statusVerb: '回流',
    progressVerb: '今日回流',
    artifactTitle: '今日潮汐记录',
    chamberKicker: '潮 水 正 在 上 涨',
    completeToast: '一圈涟漪，今日水位上涨',
    expandLabel: '推进视图',
    calmLabel: '回到水面',
    defaultSound: 'rain',
    preferredAppearance: 'light',
    tray: {
      show: '打开潮汐工作台',
      hyperfocus: '潜入专注',
      review: '查看今日潮汐记录',
      quit: '退出潮汐',
      tooltip: '潮汐 · Tide',
    },
    exportFooter: 'TIDE · 本地生成',
    exportTagline: '专注像潮水，一次次回流，水位就慢慢涨上来。',
  },
  orange: {
    key: 'orange',
    name: '橙子',
    english: 'Orange',
    subtitle: '奶油暖橙 · 果瓣切片 · 轻快微弹',
    kicker: '剥开今天，先做最甜的一件事',
    statHours: '今日橙时',
    statStreak: '连续日晒',
    statusVerb: '收果',
    progressVerb: '今日收果',
    artifactTitle: '今日果篮',
    chamberKicker: '果 香 正 在 升 起',
    completeToast: '一瓣入篮，今天更甜一点',
    expandLabel: '推进视图',
    calmLabel: '回到橙子',
    defaultSound: 'piano',
    preferredAppearance: 'light',
    tray: {
      show: '打开橙子工作台',
      hyperfocus: '剥开专注',
      review: '查看今日果篮',
      quit: '退出橙子',
      tooltip: '橙子 · Orange',
    },
    exportFooter: 'ORANGE · 本地生成',
    exportTagline: '把大目标剥成一瓣一瓣，专注就变得多汁而具体。',
  },
};

export const MOTIF_LIST: MotifCopy[] = [MOTIFS.starAtlas, MOTIFS.tide, MOTIFS.orange];

/** 小结卡标题：「今日航迹」换成「当日 / 本周 / 本月航迹」，潮汐同理 */
export const layerTitle = (m: MotifCopy, when: '今日' | '当日' | '本周' | '本月') => m.artifactTitle.replace(/^今日/, when);
