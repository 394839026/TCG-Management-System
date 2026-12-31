import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  Boxes,
  CalendarRange,
  Clock3,
  Compass,
  FolderKanban,
  Gamepad2,
  Handshake,
  Layers,
  MapPin,
  Mic2,
  NotebookPen,
  Orbit,
  Sparkles,
  Store,
  Swords,
  Tent,
  Timer,
  Trophy,
  Users,
} from 'lucide-react'
import { ACCOUNT_CENTER_PATH, useUnifiedEntry, WORKSPACE_PATH } from '@/lib/unifiedEntry'

const COMPANY_NAME = '星沉'
const PRODUCT_NAME = '星轨 · Starlane'

const CAPABILITIES = [
  { icon: Layers, label: '电子卡册与库存' },
  { icon: Store, label: '店铺货架与订购' },
  { icon: Users, label: '战队与好友社交' },
  { icon: Boxes, label: '预定接龙与待领取' },
  { icon: Trophy, label: '赛事清单与激励发放' },
  { icon: Swords, label: '对战工具与卡图识别' },
]

const STARATLAS_CAPABILITIES = [
  { icon: Timer, label: '专注计时与屏幕时间' },
  { icon: FolderKanban, label: '项目阶段与交付' },
  { icon: CalendarRange, label: '任务与甘特时间轴' },
  { icon: NotebookPen, label: '笔记与复盘周报' },
  { icon: Orbit, label: '星穹文件地图' },
  { icon: Users, label: '团队协作与共享' },
]

const BUSINESS_MODULES = [
  {
    icon: Layers,
    title: '集换式卡牌',
    en: 'TRADING CARD GAMES',
    description: '围绕集换式卡牌开展 IP 运营、赛事组织、卡店合作与玩家社区建设，旗下拥有「沉星之间」「橙逯卡牌」两家线下牌店，并以「星轨 · Starlane」提供数字化支撑。',
    tags: ['卡牌运营', '赛事体系', '沉星之间', '橙逯卡牌', '星轨平台'],
    accent: 'cyan',
  },
  {
    icon: Handshake,
    title: '合作游戏项目',
    en: 'CO-DEVELOPMENT & PUBLISHING',
    description: '与 IP 方及发行伙伴开展联合立项、版本共研与运营协同，推动合作游戏项目落地与长线运营。',
    tags: ['联合立项', '资源协同', '版本共研'],
    accent: 'sky',
  },
  {
    icon: Gamepad2,
    title: '独立游戏',
    en: 'INDIE GAME STUDIO',
    description: '自研与孵化原创独立游戏作品，覆盖玩法原型、美术制作、测试调优到发行上线的完整链路。',
    tags: ['原创自研', '项目孵化', '发行测试'],
    accent: 'purple',
  },
  {
    icon: Mic2,
    title: '虚拟主播',
    en: 'VIRTUAL TALENT & CONTENT',
    description: '围绕虚拟形象开展角色企划、直播内容运营与跨界联动，构建可持续的虚拟内容生态。',
    tags: ['形象企划', '内容运营', '跨界联动'],
    accent: 'fuchsia',
  },
  {
    icon: FolderKanban,
    title: '项目管理',
    en: 'PROJECT OPERATIONS',
    description: '面向多业务线并行的立项排期、进度跟踪、资源协调与交付管理，以「星图 · StarAtlas」承载专注计时、阶段与交付、任务甘特、复盘笔记、星穹文件地图及团队共享工作区，保障各项目高效推进。',
    tags: ['立项排期', '进度跟踪', '交付管理', '星图 · StarAtlas', '星穹文件地图', '团队协作'],
    accent: 'emerald',
  },
  {
    icon: Tent,
    title: '展会合作',
    en: 'EXHIBITION & EVENT PARTNERSHIPS',
    description: '面向漫展、卡牌展与电玩展等线下展会，提供展位合作、赛事承办、品牌联动与现场体验组织，联动旗下线下牌店与「星轨 · Starlane」打通线上线下玩家触达。',
    tags: ['展位合作', '赛事承办', '品牌联动', '现场体验'],
    accent: 'rose',
  },
] as const

const OFFLINE_STORES = [
  {
    name: '沉星之间',
    address: '福建省福州市仓山区三盛滨江国际2号楼1807',
    hours: '周一至周天 14:00–24:00',
    accent: 'cyan',
  },
  {
    name: '橙逯卡牌',
    address: '福建省福州市鼓楼区衣景华庭二期商场2楼',
    hours: '周一至周天 14:30–22:30（周二休息）',
    accent: 'amber',
  },
] as const

const ACCENT_STYLES = {
  cyan: {
    border: 'border-cyan-400/30 hover:border-cyan-300/60',
    iconBorder: 'border-cyan-400/30',
    iconBg: 'bg-cyan-500/15',
    iconText: 'text-cyan-300',
    line: 'via-cyan-400/60',
    hoverShadow: 'hover:shadow-cyan-500/10',
  },
  sky: {
    border: 'border-sky-400/25 hover:border-sky-300/50',
    iconBorder: 'border-sky-400/30',
    iconBg: 'bg-sky-500/15',
    iconText: 'text-sky-300',
    line: 'via-sky-400/50',
    hoverShadow: 'hover:shadow-sky-500/10',
  },
  purple: {
    border: 'border-purple-400/25 hover:border-purple-300/50',
    iconBorder: 'border-purple-400/30',
    iconBg: 'bg-purple-500/15',
    iconText: 'text-purple-300',
    line: 'via-purple-400/50',
    hoverShadow: 'hover:shadow-purple-500/10',
  },
  fuchsia: {
    border: 'border-fuchsia-400/25 hover:border-fuchsia-300/50',
    iconBorder: 'border-fuchsia-400/30',
    iconBg: 'bg-fuchsia-500/15',
    iconText: 'text-fuchsia-300',
    line: 'via-fuchsia-400/50',
    hoverShadow: 'hover:shadow-fuchsia-500/10',
  },
  emerald: {
    border: 'border-emerald-400/25 hover:border-emerald-300/50',
    iconBorder: 'border-emerald-400/30',
    iconBg: 'bg-emerald-500/15',
    iconText: 'text-emerald-300',
    line: 'via-emerald-400/50',
    hoverShadow: 'hover:shadow-emerald-500/10',
  },
  amber: {
    border: 'border-amber-400/25 hover:border-amber-300/50',
    iconBorder: 'border-amber-400/30',
    iconBg: 'bg-amber-500/15',
    iconText: 'text-amber-300',
    line: 'via-amber-400/50',
    hoverShadow: 'hover:shadow-amber-500/10',
  },
  rose: {
    border: 'border-rose-400/25 hover:border-rose-300/50',
    iconBorder: 'border-rose-400/30',
    iconBg: 'bg-rose-500/15',
    iconText: 'text-rose-300',
    line: 'via-rose-400/50',
    hoverShadow: 'hover:shadow-rose-500/10',
  },
} as const

/**
 * 公司官网首页：作为站点根路径 / 的公开门户，提供进入「星轨 · Starlane」的入口。
 * 公司名称集中在此常量，方便后续统一替换。
 */
export function CompanyHomePage() {
  const [searchParams] = useSearchParams()
  const { isAuthenticated, user, entryDestination, loginDestination } = useUnifiedEntry(searchParams.get('next'), '/')

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#050914] text-slate-100">
      {/* 深空星轨背景 */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_20%_10%,rgba(34,211,238,0.14),transparent_45%),radial-gradient(ellipse_at_85%_25%,rgba(168,85,247,0.14),transparent_45%),linear-gradient(180deg,#050914_0%,#070b18_60%,#040711_100%)]" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.35) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />
      <div className="pointer-events-none absolute -top-48 left-1/2 h-[36rem] w-[36rem] -translate-x-1/2 rounded-full border border-cyan-400/10" />
      <div className="pointer-events-none absolute -top-32 left-1/2 h-[28rem] w-[28rem] -translate-x-1/2 rounded-full border border-purple-400/10" />

      {/* 顶部导航 */}
      <header className="relative z-10 border-b border-white/10 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/" className="flex items-center gap-3 group">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/30 bg-gradient-to-br from-cyan-500/20 to-purple-500/20 shadow-lg shadow-cyan-500/10">
              <Orbit className="h-5 w-5 text-cyan-300 group-hover:rotate-12 transition-transform" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-semibold tracking-wide text-white sm:text-base">{COMPANY_NAME}</p>
              <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-cyan-400/70">XINGCHEN</p>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              to={WORKSPACE_PATH}
              className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/30 bg-purple-500/10 px-3 py-2 text-xs font-medium text-purple-200 transition hover:border-purple-300/60 hover:text-purple-100 sm:text-sm"
            >
              <Sparkles className="h-3.5 w-3.5" />
              星图工作台
            </Link>
            <Link
              to="/app-download"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-purple-400/40 hover:text-purple-200 sm:text-sm"
            >
              下载 APP
            </Link>
            <Link
              to={isAuthenticated ? ACCOUNT_CENTER_PATH : loginDestination}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-400/40 hover:text-cyan-200 sm:text-sm"
            >
              {isAuthenticated ? `已登录${user?.username ? `（${user.username}）` : ''}` : '登录'}
            </Link>
            <Link
              to={entryDestination}
              className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-200 transition hover:border-cyan-300 hover:bg-cyan-500/20 sm:px-4 sm:text-sm"
            >
              进入星轨
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-20 sm:px-8">
        {/* Hero */}
        <section className="pt-20 pb-16 text-center sm:pt-28 sm:pb-20">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-4 py-1.5 font-mono text-xs tracking-wider text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            官方门户 · 游戏研发与内容生态
          </div>
          <h1 className="mt-8 text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">
            <span className="bg-gradient-to-r from-cyan-300 via-sky-200 to-purple-300 bg-clip-text text-transparent">
              {COMPANY_NAME}
            </span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-slate-400 sm:text-lg">
            覆盖集换式卡牌、合作游戏、独立游戏、虚拟主播、项目管理与展会合作，并以「星轨 · Starlane」连接玩家、店家与赛事，构建游戏与内容一体化生态。
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              to={entryDestination}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-7 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 sm:w-auto"
            >
              进入 {PRODUCT_NAME}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to={isAuthenticated ? ACCOUNT_CENTER_PATH : loginDestination}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-7 py-3.5 text-sm font-medium text-slate-200 transition hover:border-cyan-400/40 hover:bg-white/10 sm:w-auto"
            >
              {isAuthenticated ? '账号中心' : '登录'}
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          {isAuthenticated && (
            <p className="mt-4 font-mono text-xs text-emerald-300/80">
              ● 已登录{user?.username ? `（${user.username}）` : ''}，
              {user?.starOrbitAccess === false
                ? '可直接进入官网用户中心，填写邀请码后再进入星轨'
                : '可直接进入星轨，无需二次登录'}
            </p>
          )}
        </section>

        {/* 产品与项目入口 */}
        <section id="projects" className="scroll-mt-24">
          <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-cyan-400/80">
                <Compass className="h-3.5 w-3.5" />
                Business &amp; Portals
              </div>
              <h2 className="mt-2 text-2xl font-bold text-white sm:text-3xl">业务布局与项目入口</h2>
            </div>
            <p className="text-sm text-slate-400">星轨与星图已上线运行，其他业务板块持续推进</p>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-purple-950/40 p-6 shadow-2xl shadow-cyan-950/30 backdrop-blur-xl sm:p-8">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent" />
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl space-y-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/15">
                    <Orbit className="h-6 w-6 text-cyan-300" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xl font-bold text-white sm:text-2xl">{PRODUCT_NAME}</h3>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        运行中
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-cyan-400/70">
                      STARLANE · TCG PLATFORM
                    </p>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
                  面向集换式卡牌玩家与店家的一体化管理平台：电子卡册与库存、店铺商品展示与订购、战队协作、预定接龙、赛事报名与激励发放，以及卡图识别与对战工具。
                </p>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {CAPABILITIES.map(({ icon: Icon, label }) => (
                    <div
                      key={label}
                      className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-slate-300"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-cyan-400/80" />
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-stretch gap-3 lg:items-end">
                <Link
                  to={entryDestination}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-7 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110"
                >
                  进入星轨
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>

          {/* 星图 · StarAtlas 工作台入口 */}
          <div className="relative mt-5 overflow-hidden rounded-2xl border border-purple-400/25 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-cyan-950/40 p-6 shadow-2xl shadow-purple-950/30 backdrop-blur-xl sm:p-8">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple-400/60 to-transparent" />
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl space-y-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-purple-400/30 bg-purple-500/15">
                    <Sparkles className="h-6 w-6 text-purple-300" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xl font-bold text-white sm:text-2xl">星图 · StarAtlas</h3>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        运行中
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-purple-400/70">
                      STARATLAS · PROJECT WORKSPACE
                    </p>
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
                  面向个人与团队的项目工作台：专注计时、阶段与交付、任务与甘特时间轴、复盘笔记、星穹文件地图，以及成员邀请与共享工作区协作。官网统一账号登录即可使用，配套原生桌面端支持离线运行与登录数据同步。
                </p>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {STARATLAS_CAPABILITIES.map(({ icon: Icon, label }) => (
                    <div
                      key={label}
                      className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-slate-300"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-purple-400/80" />
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-stretch gap-3 lg:items-end">
                <Link
                  to={WORKSPACE_PATH}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-purple-400/40 bg-purple-500/15 px-7 py-3.5 text-sm font-semibold text-purple-100 transition hover:border-purple-300 hover:bg-purple-500/25"
                >
                  进入星图
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>

          {/* 公司业务板块 */}
          <div className="mt-10">
            <div className="mb-5 flex items-center gap-2">
              <span className="h-px w-8 bg-cyan-400/40" />
              <h3 className="font-mono text-xs uppercase tracking-[0.2em] text-slate-400">
                Business Modules · 公司业务板块
              </h3>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {BUSINESS_MODULES.map(({ icon: Icon, title, en, description, tags, accent }) => {
                const style = ACCENT_STYLES[accent]
                return (
                  <div
                    key={title}
                    className={`relative overflow-hidden rounded-2xl border bg-slate-900/60 p-6 backdrop-blur-xl transition hover:shadow-2xl ${style.border} ${style.hoverShadow}`}
                  >
                    <div
                      className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent ${style.line} to-transparent`}
                    />
                    <div className="flex items-start justify-between gap-3">
                      <div
                        className={`flex h-11 w-11 items-center justify-center rounded-xl border ${style.iconBorder} ${style.iconBg}`}
                      >
                        <Icon className={`h-5 w-5 ${style.iconText}`} />
                      </div>
                      <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] tracking-wider text-slate-400">
                        业务板块
                      </span>
                    </div>
                    <h4 className="mt-5 text-lg font-bold text-white">{title}</h4>
                    <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">{en}</p>
                    <p className="mt-3 text-sm leading-relaxed text-slate-400">{description}</p>
                    <div className="mt-5 flex flex-wrap gap-2">
                      {tags.map(tag => (
                        <span
                          key={tag}
                          className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    {title === '项目管理' && (
                      <Link
                        to={WORKSPACE_PATH}
                        className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-purple-300 transition hover:text-purple-200"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        进入星图工作台
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* 旗下线下牌店 */}
          <div className="mt-10">
            <div className="mb-5 flex items-center gap-2">
              <span className="h-px w-8 bg-cyan-400/40" />
              <h3 className="font-mono text-xs uppercase tracking-[0.2em] text-slate-400">
                Offline Stores · 旗下线下牌店
              </h3>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {OFFLINE_STORES.map(({ name, address, hours, accent }) => {
                const style = ACCENT_STYLES[accent]
                return (
                  <div
                    key={name}
                    className={`relative overflow-hidden rounded-2xl border bg-slate-900/60 p-6 backdrop-blur-xl transition hover:shadow-2xl ${style.border} ${style.hoverShadow}`}
                  >
                    <div
                      className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent ${style.line} to-transparent`}
                    />
                    <div className="flex items-start justify-between gap-3">
                      <div
                        className={`flex h-11 w-11 items-center justify-center rounded-xl border ${style.iconBorder} ${style.iconBg}`}
                      >
                        <Store className={`h-5 w-5 ${style.iconText}`} />
                      </div>
                      <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] tracking-wider text-slate-400">
                        线下牌店
                      </span>
                    </div>
                    <h4 className="mt-5 text-lg font-bold text-white">{name}</h4>
                    <div className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-400">
                      <p className="flex items-start gap-2.5">
                        <MapPin className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconText}`} />
                        <span>{address}</span>
                      </p>
                      <p className="flex items-start gap-2.5">
                        <Clock3 className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconText}`} />
                        <span>{hours}</span>
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-slate-500 sm:flex-row sm:px-8">
          <p>© {new Date().getFullYear()} {COMPANY_NAME}</p>
          <Link to="/portal" className="transition hover:text-cyan-300">
            {PRODUCT_NAME} 统一登录入口
          </Link>
        </div>
      </footer>
    </div>
  )
}
