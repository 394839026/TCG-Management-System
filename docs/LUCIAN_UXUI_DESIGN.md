# Lucian UX/UI 全站改造设计

## 1. 需求确认

- **范围**：全站 44 个页面 + 57 个组件，按 lucian-uxui 元素逐页替换/重做。
- **配色**：切换为 Lucian UX/UI 官方默认风格（浅色 `#F4F2EE / #FFFFFF / #6A57F2`，深色 `#07080D / #13141C / #B7A4FF`），不再沿用现有紫金主题。
- **约束**：保留全部业务逻辑、API 契约、SSE 实时同步、邀请码闭环、移动端 320/360/390px 零溢出与低带宽图片策略（三档 WebP + 按需加载）。

## 2. 技术选型与取舍

| 方案 | 做法 | 取舍 |
|---|---|---|
| A. 逐页复制 480 个元素的原生 HTML/CSS/JS | 每页直接粘 `.uNNN` 片段 | 最贴近元素库，但 44 页 × 多元素会产生大量重复 CSS、破坏 React 单向数据流、包体膨胀，违反低带宽约束 |
| **B. 令牌桥接 + 公共 Lucian 组件层 + 逐页替换（采用）** | 全局接入 `--ux-*` 令牌与 `.ux` 基础规则；把高频元素按 `porting.md` 移植为可复用 React 组件（`src/components/lucian/`）；逐页以这些组件 + 选定元素替换现有 UI | 保持元素原始 CSS、形状与动效参数，按元素 ID 可追溯；复用降低包体与回归面；可分批验证与回滚 |
| C. 仅换 CSS 变量 | 只改颜色 | 改动最小，但拿不到 Lucian 的交互元素与动效，不满足需求 |

## 3. 数据模型与样式架构

无后端/数据库变更。前端样式分三层：

1. **令牌层**（`frontend/src/index.css`）
   - 注入 Lucian `--ux-*` 明/暗令牌与 `.ux` 基础规则（box-sizing、字体栈、focus ring、reduced-motion clamp）。
   - 将现有 shadcn/Tailwind HSL 变量（`--background`、`--card`、`--primary`、`--muted` 等）按精确 HSL 换算映射到 Lucian 色值，使所有现有 Tailwind 类自动切到 Lucian 配色。
   - `.dark` class 与 `[data-theme="dark"]` 同步；战队/店铺子主题映射到 `--ux-accent-2` / `--ux-warn` 体系。
2. **公共组件层**（`frontend/src/components/lucian/`）
   - 按 `references/porting.md` 移植元素：保留首行 MIT 注释、保留 `.uNNN` 作用域 CSS 原样、不动尺寸/圆角/阴影/时长/缓动曲线；`useEffect` 中执行脚本体并在卸载时清理 window/document 监听器、定时器、rAF、Observer、matchMedia。
   - 令牌映射：`.ux` 规则保留，颜色统一读 `--ux-*`，不写死主题色。
3. **页面层**（`frontend/src/pages/*.tsx`）
   - 逐页用 Lucian 组件与选定元素替换现有布局/交互块，业务事件与数据绑定保持原样。

## 4. 元素使用策略

- 每个页面先拆 UI 部件，再运行 `node .agents/skills/lucian-uxui/scripts/lucian-uxui.mjs search <关键词>` 选取最匹配元素，只 `get` 选中的 ID（每次 ≤ 8 个）。
- 严禁凭记忆编造元素 ID 或凭摘要重建元素；每个移植组件头部保留 `<!-- Lucian UX/UI Prompt #ID · MIT License ... -->` 注释。
- 语言按站点文案使用 `--lang en`（中文站点文案替换示例文本）。

## 5. 分批实施与验收标准

每批均执行：`tsc --noEmit` → `vite build` → `npm test`（82/82）→ 320/360/390px 视口零横向溢出 → 深浅色切换 → 核心链路（登录、兑换中心、邀请码、SSE 同步）→ 部署生产并验收。

- **批次 0 · 基础令牌层**：`index.css` 令牌映射 + `.ux` 基础规则 + 主题同步。
- **批次 1 · 公共组件层**：按钮、开关、输入/搜索、菜单/页签、卡片、提示/Toast、空状态、进度等高频元素移植为 React 组件。
- **批次 2 · 核心用户页（约 10 页）**：登录、仪表盘、兑换中心、背包、好友、消息、卡组、卡册、抽卡、设置。
- **批次 3 · 业务与社区页（约 17 页）**：战队、店铺、交易、悬赏、订单、寄存、任务、公告、发售日历、数据分析等。
- **批次 4 · 管理后台页（约 17 页）**：各 ManagementPage 与系统管理页。

统一验收：前端 TS 0 错误、构建成功、后端测试全通过、320/360/390px 零溢出、深浅色与主题切换正常、无 React StrictMode 双触发、首屏 gzip 体积增幅 < 5%。

## 6. 风险预演与回退

| 风险 | 缓解 |
|---|---|
| 固定尺寸元素在 320/360px 溢出 | 根容器 `max-width:100%` + 每批视口实测 |
| 样式作用域冲突（Tailwind preflight vs `.uNNN`） | 元素 CSS 保持 `.uNNN` 作用域，不改全局选择器 |
| `.dark` 与 Lucian `prefers-color-scheme` 不一致 | `<html>` 同步 `data-theme`，令牌层统一由 `.dark` 驱动 |
| 内联脚本在 React StrictMode 双触发 | 每个组件 `useEffect` 返回完整 cleanup |
| 低带宽包体膨胀 | 只 `get` 所选元素、按批按需引入、CSS 不整库打包 |
| 全站改造中途影响生产 | 每批独立提交并部署，任一批异常可回退到上一提交 |
