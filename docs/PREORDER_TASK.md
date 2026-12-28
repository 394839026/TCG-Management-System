# 新品预定 / 预约接龙 · 任务拆解

> 依赖：`docs/PREORDER_DESIGN.md` 经用户确认后开始开发
> 分支策略：迭代最小改动，仅新增/修改需求相关文件

## T1 后端模型与通知类型
- [ ] 新增 `models/PreorderCampaign.js`（活动 + tiers 子文档 + 索引 + 当前档位计算方法）
- [ ] 新增 `models/PreorderEntry.js`（预约/预定记录 + 奖励快照 + 唯一索引）
- [ ] `models/Notification.js` 枚举新增 `preorder_reward`
- 验收：模型可正常创建/查询，唯一索引生效

## T2 后端路由与业务逻辑
- [ ] 新增 `routes/preorders.js`：列表、详情、创建/编辑/删除（superadmin）、join、leave、entries、fulfill
- [ ] 档位命中、等级门槛、名额上限、状态校验、事务防超卖、CAS 防重复核销
- [ ] `server.js` 挂载 `/api/preorders`
- 验收：curl/脚本覆盖正常流程与 403/400/409 边界，名额不超卖、奖励不重复发放

## T3 前端 API 与路由接入
- [ ] `frontend/src/services/api.ts` 新增 `preorderService` 与类型定义
- [ ] `frontend/src/App.tsx` 新增 `/preorders` 懒加载路由
- [ ] `frontend/src/components/layout/Sidebar.tsx` 系统组新增「预定接龙」
- 验收：类型检查 0 错误，入口可访问

## T4 前端页面与超管操作
- [ ] 新增 `frontend/src/pages/PreordersPage.tsx`：列表、倒计时、档位阶梯、接龙名单、预约/预定/取消、超管发布/编辑弹窗（动态档位）、超管核销面板
- [ ] 沿用项目现有 UI 组件与 lucian-uxui 风格，适配桌面与移动端响应式
- 验收：交互完整，错误提示清晰，刷新后状态一致

## T5 回归验证与发布
- [ ] 后端测试全量回归 + 前端 `tsc -p tsconfig.app.json --noEmit`
- [ ] 从当前工作区执行 `npm run build`（safe-build.cjs 无感发布，保留移动端 50 chunk 与旧 chunk 24h）
- [ ] 校验入口 hash、`.release-baseline.json`、`tcg-release-guard --check`、首页与入口采样 200
- 验收：线上新功能可用，既有功能与发布防线无回归
