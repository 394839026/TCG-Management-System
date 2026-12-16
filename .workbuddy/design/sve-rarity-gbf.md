# 影之诗新增稀有度 GBF — 设计文档

## 0. 日期 / 状态
- 日期：2026-12-16
- 状态：待用户确认（阶段一设计完成）
- 需求来源：用户「新增一个稀有度GBF」

## 1. 需求确认
- **本质**：CP05「碧蓝幻想」联动盒有 78 张 GBF 专属稀有度卡，上一轮导入时因系统不认识 GBF，被临时降级成 LG（虹卡）/ ultra_rare。用户希望 GBF 成为**正式、独立的稀有度**。
- **已确认决策**（AskUserQuestion）：
  1. 生效范围：**抽卡工具 + 卡册都改**（全站一致）。
  2. 稀有度定位：**与虹卡 LG 同档**（抽取权重 factor、以太 dust、排序 rank 与 LG 相同），但保留独立的名称与颜色。
- **不在本次范围**：符文战场的抽卡概率配置页（`GachaProbabilityManager`，是另一套 N/U/R/AA 系统）；抽卡商店「随机虹卡」商品（仍只抽 LG）；抽卡成就（不新增 GBF 专属成就）。

## 2. 现状（2026-12-16 实测）
| 位置 | 字段 | 当前值 | 目标值 |
|---|---|---|---|
| `frontend/public/sve-gacha/data.js` | 78 张 CP05-GBF 卡 `rarity` | `LG` | `GBF` |
| `services/sveGachaEngine.js` | `RARITY_ORDER` / `RARITY` | 无 GBF | 注册 GBF |
| `frontend/public/sve-gacha/app.js` | `RARITY_ORDER` / `RARITY` | 无 GBF | 注册 GBF |
| MongoDB `svegachacards` | 78 张 `rarity` | `LG` | `GBF` |
| MongoDB `inventoryitems` | 78 张 `rarity` / `originalRarity` | `ultra_rare` / `GBF` | `GBF` / `GBF` |
| `utils/constants.js` | `RARITIES` 枚举 | 无 GBF | 加 GBF |
| `scripts/import-sve-csv.js` | `RARITY_MAP.GBF` | `ultra_rare` | `GBF` |
| `scripts/merge-sve-gacha-data.js` | GBF→LG 降级 + `VALID_RARITIES` | 降级 | 去掉降级，加 GBF |
| `InventoryFilterDialog.tsx` | `sveRarityOptions` | 无 GBF | 加 GBF 筛选 |

- 卡册展示已用 `originalRarity` 优先（`getRarityDisplayForItem`），改后仍显示 `GBF`，不变。
- 测试（`tests/models.test.js`）只用 `includes` 断言，加枚举值不影响。

## 3. 方案设计

### 3.1 稀有度定义（服务端权威 + 前端同步）
新增代号 `GBF`，与 `LG` 同档：
```
label: '联动 GBF'   rank: 6（同 LG）  dust: 1000（同 LG）  factor: 0.05（同 LG）
color: '#1E9BD7'（碧蓝主题，仅前端展示）
```
- `RARITY_ORDER` 中把 `GBF` 紧跟 `LG` 之后插入。
- `HIGH_RARITY_MIN = RARITY.SL.rank`（8）不变 → GBF 与 LG 一样不算「闪光高稀有」，抽卡动画表现一致。
- `factor` 是每张卡的权重；GBF 78 张、`LG` 改回后约 27 张，各自按卡数累加，符合「每张同档卡等概率」。

### 3.2 数据迁移（一次性脚本，可重复执行）
1. `data.js`：按 id 前缀 `/^CP05-GBF/` 把 `rarity: 'LG'` 改为 `'GBF'`。
2. MongoDB `SveGachaCard`：按 `cardId` 前缀改 `rarity: 'LG' → 'GBF'`。
3. MongoDB `InventoryItem`：按 `itemNo` 前缀改 `rarity: 'ultra_rare' → 'GBF'`，`originalRarity` 保持 `GBF`。
4. 迁移脚本留在 `scripts/migrate-sve-gbf-rarity.js`（纳入工程，便于追溯/重跑）。

### 3.3 导入脚本同步（防止重导回退）
- `import-sve-csv.js`：`RARITY_MAP.GBF` 改为 `'GBF'`。
- `merge-sve-gacha-data.js`：去掉 `GBF→LG` 降级；`VALID_RARITIES` 加 `GBF`。

### 3.4 卡册筛选
- `InventoryFilterDialog.tsx` 的 `sveRarityOptions` 增加 `{ value: 'GBF', label: 'GBF' }`。
- 后端 `routes/inventory.js` 按 `rarity` 字段查询，无需改动（rarity='GBF' 的数据迁移后已存在）。

## 4. 兼容与风险预演
- **抽卡存档**：`collection` 按 cardId 存取，不受 rarity 改动影响；`history` 中旧记录 rarity='LG'，因 LG 仍在 RARITY 表中会被保留（历史保持原样，可接受）。
- **前端崩溃风险**：`app.js` 展示用 `RARITY[card.rarity]`，若前端未注册 GBF 会因 `meta.color` 报错 → 服务端与前端**必须同时**改。
- **图鉴/成就**：`first_lg` 不含 GBF（保持现状）；不新增成就。
- **最可能出问题的点**：① 只改前端没改数据库 → 抽到 GBF 但库里仍是 LG，统计口径不一致；② 导入脚本没同步 → 下次重导又把 GBF 降级。本次两处一并处理。
- **回退**：迁移脚本按前缀精确匹配，改动可逆（可写反向参数），不触碰非 CP05-GBF 卡。

## 5. 验收标准（AC）
1. `data.js` 中 78 张 CP05-GBF 卡 `rarity='GBF'`，其余卡不变。
2. MongoDB `SveGachaCard`、`InventoryItem` 中 78 张对应记录 rarity 已更新，`originalRarity='GBF'` 保留。
3. 服务端 `sveGachaEngine.js` 与前端 `app.js` 均注册 GBF，rank/dust/factor 与 LG 一致，有独立 label/颜色。
4. 模拟抽卡在含 GBF 的卡池下能抽到 `rarity='GBF'` 且不报错；前端展示正确。
5. 卡册筛选出现「GBF」选项并能筛出 78 张卡。
6. `tsc --noEmit`、`vite build`、`npm test`（47/47）全绿。
