/**
 * 高分辨率细点阵主视觉引擎（星图 / 潮汐 / 橙子）。
 *
 * 一切都在一张方形点阵上采样绘制：每个格子要么空，要么画一个小方点（保留像素基因）。
 * 引擎状态（气泡、卫星相位）只存在引擎实例里，与画布尺寸无关（坐标均为 [-1, 1] 归一化），
 * 因此同一个实例可以在首页意境态的大画布与推进态的小画布之间无缝延续。
 */
import type { MotifKey } from '../../domain/types';

export interface TidePalette {
  water: [string, string, string, string, string];
  foam: string;
  rim: string;
  mist: string;
}
export interface MeridianPalette {
  planet: [string, string, string, string, string];
  orbit: string;
  star: string;
  trail: string;
}
export interface OrangePalette {
  rind: [string, string, string, string, string];
  pulp: [string, string, string, string, string];
  pith: string;
  leaf: string;
  spark: string;
}
export type HeroPalette = TidePalette | MeridianPalette | OrangePalette;

export interface Satellite {
  color: string;
  /** 0..1+，今日投入权重（决定亮度 / 尺寸） */
  weight: number;
  /** 0..1，近期活跃度（决定转速） */
  activity: number;
}

export interface HeroInput {
  running: boolean;
  paused?: boolean;
  reducedMotion?: boolean;
  /** 0..1，今日累计或当前专注轮次 */
  progress: number;
  palette: HeroPalette;
  satellites: Satellite[];
}

const hash = (i: number, j: number) => {
  const s = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

export class DotCanvas {
  private ctx: CanvasRenderingContext2D;
  private buckets = new Map<string, Path2D>();
  size = 0;
  N = 48;
  p = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** cssSize：CSS 像素边长；dpr：设备像素比 */
  resize(cssSize: number, dpr: number) {
    const device = Math.max(24, Math.round(cssSize * dpr));
    // 宽高都要比：画布默认是 300×150，若目标恰好 300 只比宽度会漏掉高度，下半截被裁掉
    if (this.canvas.width !== device || this.canvas.height !== device) {
      this.canvas.width = device;
      this.canvas.height = device;
    }
    this.size = device;
    // 约 3.4 CSS 像素一个点：大画布细腻，小画布仍可辨认
    this.N = Math.max(24, Math.min(96, Math.round(cssSize / 3.4)));
    this.p = device / this.N;
  }

  begin() {
    this.buckets.clear();
  }

  dot(i: number, j: number, color: string, scale = 0.64) {
    if (i < 0 || j < 0 || i >= this.N || j >= this.N) return;
    let path = this.buckets.get(color);
    if (!path) {
      path = new Path2D();
      this.buckets.set(color, path);
    }
    const s = this.p * Math.max(0.2, scale);
    const o = (this.p - s) / 2;
    path.rect(i * this.p + o, j * this.p + o, s, s);
  }

  end() {
    this.ctx.clearRect(0, 0, this.size, this.size);
    for (const [color, path] of this.buckets) {
      this.ctx.fillStyle = color;
      this.ctx.fill(path);
    }
  }

  u(i: number) {
    return ((i + 0.5) / this.N) * 2 - 1;
  }

  cell(u: number) {
    return Math.floor(((u + 1) / 2) * this.N);
  }
}

export interface HeroEngine {
  draw(d: DotCanvas, t: number, input: HeroInput): void;
  burst(): void;
  readonly bursting: boolean;
}

// ------------------------------------------------------------------ 潮汐
class TideEngine implements HeroEngine {
  private bubbles: Array<{ u: number; v: number; sp: number }> = [];
  private ripples: Array<{ r: number; life: number }> = [];
  get bursting() { return this.ripples.length > 0; }

  burst() {
    this.ripples.push({ r: 0.02, life: 1 }, { r: -0.12, life: 1.2 });
  }

  draw(d: DotCanvas, t: number, input: HeroInput) {
    const pal = input.palette as TidePalette;
    const N = d.N;
    const p = Math.max(0, Math.min(1, input.progress));
    const R = 0.88;
    const level = R - p * (2 * R);
    const amp = input.reducedMotion ? 0 : input.running ? 1.5 : 0.65;
    const surf = (u: number) =>
      level + amp * (0.032 * Math.sin(u * 5.2 + t * 1.25) + 0.018 * Math.sin(u * 11.5 - t * 2.05) + 0.008 * Math.sin(u * 23 + t * 3.3));
    const cellW = 2 / N;
    const surface = Array.from({ length: N }, (_, i) => surf(d.u(i)));
    if (!p || input.reducedMotion) {
      this.bubbles = [];
      this.ripples = [];
    }

    d.begin();
    for (let j = 0; j < N; j++) {
      const v = d.u(j);
      for (let i = 0; i < N; i++) {
        const u = d.u(i);
        const r = Math.hypot(u, v);
        if (Math.abs(r - R) < cellW * 0.6) {
          if ((i + j) % 2 === 0) d.dot(i, j, pal.rim, 0.55);
          continue;
        }
        if (r > R - cellW) continue;
        const sv = surface[i];
        if (p > 0 && (p === 1 || v >= sv)) {
          const depth = v - sv;
          if (depth < cellW * 1.2) {
            d.dot(i, j, pal.foam, 0.62);
            continue;
          }
          const caustic = Math.sin(u * 9 + t * 0.9) * Math.sin(v * 7.5 - t * 0.7 + u * 2);
          let idx = Math.min(4, Math.floor(depth * 3.2 + 0.6));
          idx = Math.max(0, Math.min(4, idx - (caustic > 0.55 ? 1 : 0)));
          let lit = false;
          for (const rp of this.ripples) {
            if (rp.r > 0 && Math.abs(Math.hypot(u, (v - level) * 1.8) - rp.r) < 0.035) lit = true;
          }
          d.dot(i, j, lit ? pal.foam : pal.water[idx], caustic > 0.55 ? 0.72 : 0.6);
        } else if (!input.reducedMotion && v > R - 0.18 && r >= R - cellW * 1.6) {
          // 水位很低时让波纹贴着底部流动，填充仍由基准水位决定。
          const intensity = (1 + Math.sin(u * 15 - t * 2.1)) / 2;
          d.dot(i, j, pal.water[2], 0.28 + 0.16 * intensity);
        } else {
          if (hash(i, Math.floor(j + t * 0.6)) < 0.06) d.dot(i, j, pal.mist, 0.42);
          for (const rp of this.ripples) {
            if (rp.r > 0 && Math.abs(v - sv) < 0.09 && Math.abs(Math.abs(u) - rp.r) < 0.03) d.dot(i, j, pal.foam, 0.6);
          }
        }
      }
    }
    if (p > 0 && input.running && !input.reducedMotion && Math.random() < 0.35) {
      this.bubbles.push({ u: (Math.random() - 0.5) * 1.3, v: 0.86, sp: 0.004 + Math.random() * 0.006 });
    }
    this.bubbles = this.bubbles.filter((b) => {
      b.v -= b.sp;
      b.u += Math.sin(t * 3 + b.v * 20) * 0.002;
      if (b.v < surf(b.u) + 0.03 || Math.hypot(b.u, b.v) > R - 0.05) return false;
      d.dot(d.cell(b.u), d.cell(b.v), pal.foam, 0.5);
      return true;
    });
    this.ripples = this.ripples.filter((rp) => {
      rp.r += 0.012;
      rp.life -= 0.011;
      return rp.life > 0 && rp.r < 1.1;
    });
    d.end();
  }
}

// ------------------------------------------------------------------ 星轨
interface Orbit {
  a: number;
  b: number;
  rot: number;
  phase: number;
}

class MeridianEngine implements HeroEngine {
  private stars = Array.from({ length: 70 }, () => ({
    u: Math.random() * 2 - 1,
    v: Math.random() * 2 - 1,
    ph: Math.random() * 6.28,
    sp: 0.6 + Math.random() * 1.6,
  }));
  private meteor: { u: number; v: number; life: number } | null = null;
  private flash = 0;
  get bursting() { return this.meteor !== null || this.flash > 0; }
  /** 每颗卫星累计相位：转速变化时不跳变 */
  private angles: number[] = [];
  private lastT = 0;

  burst() {
    this.meteor = { u: -1.05, v: -0.7, life: 1 };
    this.flash = 1;
  }

  private orbit(k: number): Orbit {
    return { a: 0.46 + k * 0.12, b: 0.15 + k * 0.042, rot: -0.42 + k * 0.17, phase: k * 1.7 };
  }

  private pos(o: Orbit, th: number) {
    const x = o.a * Math.cos(th);
    const y = o.b * Math.sin(th);
    return {
      u: x * Math.cos(o.rot) - y * Math.sin(o.rot),
      v: x * Math.sin(o.rot) + y * Math.cos(o.rot),
      front: Math.sin(th) > 0,
    };
  }

  draw(d: DotCanvas, t: number, input: HeroInput) {
    const pal = input.palette as MeridianPalette;
    const N = d.N;
    const PR = 0.3;
    const speedMul = input.running ? 1.7 : 1;
    const dt = this.lastT === 0 ? 0 : Math.min(0.2, t - this.lastT);
    this.lastT = t;
    const sats = input.satellites.slice(0, 5);
    const orbits = sats.map((_, k) => this.orbit(k));
    sats.forEach((s, k) => {
      if (this.angles[k] === undefined) this.angles[k] = orbits[k].phase;
      this.angles[k] += dt * (0.18 + s.activity * 0.5) * speedMul;
    });
    const occluded = (u: number, v: number) => Math.hypot(u, v) < PR;

    d.begin();
    for (const st of this.stars) {
      const b = 0.5 + 0.5 * Math.sin(t * st.sp + st.ph);
      if (b > 0.35 && Math.hypot(st.u, st.v) > PR + 0.05) d.dot(d.cell(st.u), d.cell(st.v), pal.star, 0.28 + b * 0.32);
    }
    const drawOrbit = (o: Orbit, front: boolean) => {
      const steps = Math.round(o.a * N * 2.4);
      for (let k = 0; k < steps; k += 2) {
        const q = this.pos(o, (k / steps) * Math.PI * 2);
        if (q.front !== front) continue;
        if (!front && occluded(q.u, q.v)) continue;
        d.dot(d.cell(q.u), d.cell(q.v), pal.orbit, 0.45);
      }
    };
    orbits.forEach((o) => drawOrbit(o, false));

    const L = [-0.55, -0.55, 0.63];
    for (let j = 0; j < N; j++) {
      const v = d.u(j);
      for (let i = 0; i < N; i++) {
        const u = d.u(i);
        const r2 = (u * u + v * v) / (PR * PR);
        if (r2 > 1) continue;
        const z = Math.sqrt(1 - r2);
        const nx = u / PR;
        const ny = v / PR;
        const shade = Math.max(0, nx * L[0] + ny * L[1] + z * L[2]);
        const lat = Math.asin(Math.max(-1, Math.min(1, ny)));
        const lon = Math.atan2(nx, z) + t * 0.22 * speedMul;
        const band = Math.sin(lat * 9 + 0.7 * Math.sin(lon * 2.3));
        const idx = Math.max(0, Math.min(4, Math.round(shade * 3.4 + band * 0.55 + this.flash * 1.2)));
        d.dot(i, j, pal.planet[idx], 0.66);
      }
    }
    orbits.forEach((o) => drawOrbit(o, true));

    sats.forEach((s, k) => {
      const o = orbits[k];
      const th = this.angles[k];
      for (let tr = 9; tr >= 0; tr--) {
        if (tr !== 0 && tr % 2) continue;
        const q = this.pos(o, th - tr * 0.05);
        if (!q.front && occluded(q.u, q.v)) continue;
        if (tr === 0) {
          const w = Math.min(1.4, s.weight);
          d.dot(d.cell(q.u), d.cell(q.v), s.color, 0.7 + Math.min(1, w) * 0.3);
          if (w > 0.6) {
            d.dot(d.cell(q.u) + 1, d.cell(q.v), s.color, 0.6);
            d.dot(d.cell(q.u), d.cell(q.v) + 1, s.color, 0.6);
          }
        } else {
          d.dot(d.cell(q.u), d.cell(q.v), pal.orbit, 0.5 - tr * 0.035);
        }
      }
    });
    if (this.meteor) {
      const m = this.meteor;
      m.u += 0.045;
      m.v += 0.022;
      m.life -= 0.02;
      for (let k = 0; k < 14; k++) d.dot(d.cell(m.u - k * 0.025), d.cell(m.v - k * 0.0125), k < 2 ? pal.trail : pal.star, 0.75 - k * 0.04);
      if (m.life <= 0 || m.u > 1.2) this.meteor = null;
    }
    this.flash = Math.max(0, this.flash - 0.03);
    d.end();
  }
}

// ------------------------------------------------------------------ 橙子
/** 横切橙子：八瓣果肉随专注进度变得饱满，顶部叶片轻摆，果香微粒缓缓升起 */
class OrangeEngine implements HeroEngine {
  private flash = 0;
  private ripple = -1;
  private lastT = 0;
  private motes = Array.from({ length: 8 }, (_, k) => ({
    side: k % 2 ? 1 : -1,
    v: -0.85 + (k / 8) * 1.7,
    sp: 0.045 + (k % 3) * 0.018,
    ph: k * 1.27,
  }));

  get bursting() {
    return this.flash > 0 || this.ripple > 0;
  }

  burst() {
    this.flash = 1;
    this.ripple = 0.8;
  }

  draw(d: DotCanvas, t: number, input: HeroInput) {
    const pal = input.palette as OrangePalette;
    const N = d.N;
    const cellW = 2 / N;
    const p = Math.max(0, Math.min(1, input.progress));
    const dt = this.lastT === 0 ? 0 : Math.min(0.2, t - this.lastT);
    this.lastT = t;
    const cx = 0;
    const cy = 0.06;
    const R = 0.77;
    const rindIn = R - 0.06;
    const pulpOut = R - 0.125;
    const sector = Math.PI / 4; // 八瓣
    const sway = input.reducedMotion ? 0 : (input.running ? Math.sin(t * 2.2) * 0.03 : Math.sin(t * 0.6) * 0.008);

    d.begin();

    for (let j = 0; j < N; j++) {
      const v = d.u(j);
      for (let i = 0; i < N; i++) {
        const u = d.u(i);
        const dx = u - cx;
        const dy = v - cy;
        const r = Math.hypot(dx, dy);
        if (r > R + cellW * 0.5) continue;

        // 完成时的橙色果香波纹
        if (this.ripple > 0 && Math.abs(r - this.ripple) < cellW * 0.9) {
          d.dot(i, j, pal.spark, 0.45);
          continue;
        }
        if (r > R) continue;

        // 外圈果皮：左上受光更亮
        if (r > rindIn) {
          const shade = Math.max(0, -dx * 0.5 - dy * 0.45 + 0.55) + this.flash * 0.3;
          const idx = Math.max(0, Math.min(4, Math.round(shade * 4)));
          d.dot(i, j, pal.rind[idx], 0.68);
          continue;
        }
        // 白瓤与中心蒂
        if (r > pulpOut || r < 0.075) {
          d.dot(i, j, pal.pith, 0.48);
          continue;
        }

        const a = Math.atan2(dy, dx);
        const seg = ((a % sector) + sector) % sector;
        const seam = Math.min(seg, sector - seg) * r;
        if (seam < cellW * 0.6) {
          d.dot(i, j, pal.pith, 0.44);
          continue;
        }

        const z = Math.sqrt(Math.max(0, 1 - (r / pulpOut) ** 2));
        const lit = Math.max(0, -dx * 0.45 - dy * 0.45 + z * 0.55);
        const juice = 0.25 + p * 0.55;
        const shimmer = Math.sin(r * 22 - t * 1.3 + a * 2) * 0.1;
        const idx = Math.max(0, Math.min(4, Math.round((lit * 1.45 + juice + shimmer + this.flash * 0.85) * 2.4)));
        d.dot(i, j, pal.pulp[idx], 0.64);
      }
    }

    // 顶部短茎与斜叶
    for (let j = 0; j < N; j++) {
      const v = d.u(j);
      for (let i = 0; i < N; i++) {
        const u = d.u(i);
        if (Math.abs(u) < cellW * 0.55 && v > -0.94 && v < -0.7) {
          d.dot(i, j, pal.leaf, 0.6);
          continue;
        }
        const lx = u - 0.15 - sway;
        const ly = v + 0.86 + sway * 0.4;
        const rx = lx * Math.cos(0.5) - ly * Math.sin(0.5);
        const ry = lx * Math.sin(0.5) + ly * Math.cos(0.5);
        if ((rx / 0.22) ** 2 + (ry / 0.085) ** 2 <= 1) d.dot(i, j, pal.leaf, 0.66);
      }
    }

    // 专注时果香微粒沿橙子两侧缓缓上升
    if (input.running && !input.reducedMotion) {
      for (const m of this.motes) {
        m.v += m.sp * dt;
        if (m.v > 1.0) m.v = -0.9;
        const u = m.side * (0.87 + Math.sin(t * 1.5 + m.ph) * 0.035);
        d.dot(d.cell(u), d.cell(m.v), pal.spark, 0.36 + 0.12 * Math.sin(t * 2 + m.ph));
      }
    }

    this.flash = Math.max(0, this.flash - 0.035);
    if (this.ripple > 0) {
      this.ripple += 0.022;
      if (this.ripple > 1.14) this.ripple = -1;
    }
    d.end();
  }
}

export function createEngine(motif: MotifKey): HeroEngine {
  if (motif === 'tide') return new TideEngine();
  if (motif === 'orange') return new OrangeEngine();
  return new MeridianEngine();
}

export const HERO_PALETTES: Record<MotifKey, Record<'light' | 'dark', HeroPalette>> = {
  starAtlas: {
    light: { planet: ['#c9cbe8', '#9aa0d6', '#6b71c0', '#3b3fb4', '#23266f'], orbit: 'rgba(30,34,90,0.30)', star: 'rgba(30,34,90,0.35)', trail: '#3b3fb4' },
    dark: { planet: ['#1d2148', '#33397a', '#5a62b8', '#8f99ee', '#d6dbff'], orbit: 'rgba(170,182,255,0.32)', star: 'rgba(231,233,246,0.9)', trail: '#e7e9f6' },
  },
  tide: {
    light: { water: ['#bfe6df', '#7fcdc3', '#3fa9a2', '#13807d', '#0d5d63'], foam: '#f4fffd', rim: 'rgba(14,60,66,0.22)', mist: 'rgba(14,90,96,0.10)' },
    dark: { water: ['#174a52', '#1f6b70', '#2b9893', '#45cbbf', '#9be9de'], foam: '#e2fffb', rim: 'rgba(150,220,215,0.25)', mist: 'rgba(150,220,215,0.09)' },
  },
  orange: {
    light: {
      rind: ['#f9c78a', '#f3a24b', '#e4761d', '#c85c10', '#9c3d0c'],
      pulp: ['#ffe8bd', '#ffd08a', '#ffb254', '#f58b2e', '#df6a16'],
      pith: '#fff6e6', leaf: '#5f9a44', spark: 'rgba(180, 85, 20, 0.45)',
    },
    dark: {
      rind: ['#5c3218', '#8c4a1c', '#c86a24', '#f59b45', '#ffd08a'],
      pulp: ['#4a2712', '#7e4018', '#b85c1d', '#ef973e', '#ffce7a'],
      pith: '#ffe3b8', leaf: '#9ad47a', spark: 'rgba(255, 198, 130, 0.55)',
    },
  },
};
