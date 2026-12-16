# 影之诗新增稀有度 GBF — 任务清单

依赖：DESIGN.md（sve-rarity-gbf.md）已获用户确认。

- [x] 1. 抽卡引擎注册 GBF：`services/sveGachaEngine.js` 的 `RARITY_ORDER` 与 `RARITY` 加 GBF（label 联动 GBF / rank 6 / dust 1000 / factor 0.05，与 LG 同档）
- [x] 2. 前端抽卡注册 GBF：`frontend/public/sve-gacha/app.js` 的 `RARITY_ORDER` 与 `RARITY` 加 GBF（含 color `#1E9BD7`）
- [x] 3. 迁移脚本 `scripts/migrate-sve-gbf-rarity.js`：按 `/^CP05-GBF/` 前缀把 data.js、`SveGachaCard`、`InventoryItem` 的 rarity 分别改为 GBF；`originalRarity` 保持；可重复执行、可反向
- [x] 4. 导入脚本同步：`scripts/import-sve-csv.js` 的 `RARITY_MAP.GBF='GBF'`；`merge-sve-gacha-data.js` 去掉 GBF→LG 降级、`VALID_RARITIES` 加 GBF
- [x] 5. 卡册筛选：`frontend/src/components/inventory/InventoryFilterDialog.tsx` 的 `sveRarityOptions` 加 GBF
- [x] 6. 通用枚举：`utils/constants.js` 的 `RARITIES` 加 GBF（保持向后兼容，只增不删）
- [x] 7. 执行迁移脚本，核对 data.js 与 MongoDB 中 78 张卡 rarity（三处均 78 张，无残留）
- [x] 8. 验证：`tsc --noEmit` / `vite build` / `npm test`（47/47）/ 抽卡模拟（2000 抽命中 695 次）/ 卡册筛选数据层实测 / 脚本语法检查 全绿
