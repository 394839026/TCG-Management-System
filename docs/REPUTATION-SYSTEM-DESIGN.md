# 信誉评价系统技术方案

> 目标：在"现金与物流由玩家线下完成、平台不碰钱货"的前提下，用信誉机制解决线下交易的最大风险——"付了钱不寄卡 / 寄了卡不付钱"。
> 定位：平台是**信用账本**，不是担保方。本方案不引入任何资金流，只记录成交事实、评价与信用。
> 配套：本报告基于 `docs/ECONOMY-EVE-COMPARISON.md` 的三条硬约束（无现实货币、卡牌是实体、钱货在线下）设计。

---

## 一、现状侦察结论（基于源码）

| 事实 | 代码证据 | 对方案的影响 |
|---|---|---|
| 挂单只有 `seller`，**无 buyer 字段** | `models/TradeListing.js` | 无法知道买家是谁，评价无对象。必须新增字段记录买家 |
| `respond` 只把状态改为 `pending` 并通知卖家 | `routes/trade.js:714` | 交易到此中断，**没有任何端点标记 `completed`** |
| 状态枚举 `active/pending/completed/cancelled`，`completed` 从未被写入 | `models/TradeListing.js` | 需要新增"确认成交"端点来写入 `completed` |
| 通知机制成熟，`Notification` 模型 + 各路由 helper | `models/Notification.js`、`routes/order.js:18` | 直接复用，加两个 type 即可 |
| 公开资料端点 `/api/auth/users/:userId/profile` 已存在 | `routes/auth.js:285` | 信誉字段在此端点返回即可，前端无需新端点 |
| 无评价/信誉/仲裁相关模型 | 全局检索确认 | 需新建 `Review` 模型 |
| 前端挂单展示 `MarketplacePage.tsx`，卖家名在卡片/列表 | 前面已改造加卡图 | 卖家名旁展示信誉星级 |

---

## 二、核心设计原则

1. **平台不碰钱货**：不冻结、不托管、不放款。只记录"双方确认已成交"这一事实。
2. **成交是评价的前提**：只有状态为 `completed` 的交易，双方才能互评。
3. **一方确认即可成交**：线下交易无法客观验证，任一方点"确认成交"即标记完成（存在误点风险，用"评价期"和申诉缓解）。
4. **评价不可篡改**：提交后不可改、不可删；管理员只能隐藏（留痕），不能抹除。
5. **信誉是参考不是裁决**：展示给玩家辅助决策，平台不承担交易担保责任。

---

## 三、数据模型设计

### 3.1 修改 `TradeListing`（加 3 个字段）

```js
// models/TradeListing.js 追加
buyer: {
  type: mongoose.Schema.Types.ObjectId,
  ref: 'User',
  default: null
},
// 谁确认的成交（seller 或 buyer）
confirmedBy: {
  type: mongoose.Schema.Types.ObjectId,
  ref: 'User',
  default: null
},
completedAt: {
  type: Date,
  default: null
}
```

> `respond` 时不写 `buyer`（可能多人响应，只是意向）；只有"确认成交"时才锁定 buyer。

### 3.2 新建 `models/Review.js`

```js
const reviewSchema = new mongoose.Schema({
  listing: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TradeListing',
    required: true,
    index: true
  },
  // 评价者
  from: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // 被评价者
  to: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // 评价方向：买家给卖家 / 卖家给买家（决定用哪套维度）
  role: {
    type: String,
    enum: ['buyer_to_seller', 'seller_to_buyer'],
    required: true
  },
  // 综合星级 1-5
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5
  },
  // 分项（从交易维度，可选填）
  aspects: {
    descriptionMatch: { type: Number, min: 1, max: 5 },  // 描述相符
    shippingSpeed:    { type: Number, min: 1, max: 5 },  // 发货速度
    communication:    { type: Number, min: 1, max: 5 },  // 沟通态度
    paymentPromptness:{ type: Number, min: 1, max: 5 }   // 付款爽快
  },
  comment: {
    type: String,
    trim: true,
    maxlength: 500,
    default: ''
  },
  // 管理员隐藏（留痕，不删除）
  hidden: {
    type: Boolean,
    default: false
  },
  hiddenReason: {
    type: String,
    default: ''
  }
}, { timestamps: true });

// 关键：一个用户对一个挂单只能评价一次
reviewSchema.index({ listing: 1, from: 1 }, { unique: true });
reviewSchema.index({ to: 1, createdAt: -1 });
```

### 3.3 修改 `User`（冗余信誉分，避免每次聚合）

```js
// models/User.js 追加
reputation: {
  score: { type: Number, default: 0 },      // 加权总分（内部计算用）
  average: { type: Number, default: 0 },    // 平均星级 0-5，展示用
  count: { type: Number, default: 0 },      // 收到的评价数
  dealCount: { type: Number, default: 0 },  // 完成的交易数
  positiveRate: { type: Number, default: 0 }// 好评率%（rating>=4 占比）
}
```

> 采用"评价时增量更新"而非"查询时实时聚合"：写评价时同步更新 User.reputation，读取展示是 O(1)。代价是需要在写评价处保证原子性（见 5.3）。

---

## 四、API 设计

全部挂在现有 `/api/trade` 路由下（`routes/trade.js`），加入 `server.js:138` 已注册的路由组，无需新增挂载。

| 方法 | 路径 | 说明 | 权限 |
|---|---|---|---|
| `POST` | `/listings/:id/confirm-deal` | **新增**：确认成交。buyer 或 seller 调用，写入 buyer、状态 `completed`、confirmedBy、completedAt | 登录 |
| `POST` | `/listings/:id/reviews` | **新增**：提交评价。校验 completed + 双方身份 + 未评过 | 登录 |
| `GET` | `/reviews/user/:userId` | **新增**：某用户收到的公开评价列表（隐藏的不返回），分页 | 登录 |
| `GET` | `/reviews/me/pending` | **新增**：我待评价的成交列表（completed 且我没评过） | 登录 |
| `PUT` | `/admin/reviews/:id/hide` | **新增**：管理员隐藏/恢复差评（留痕） | 管理员 |
| `GET` | `/auth/users/:userId/profile` | **修改**：返回体加 `reputation` 字段 | 登录 |

### 4.1 确认成交 `POST /listings/:id/confirm-deal`

```js
router.post('/listings/:id/confirm-deal', protect, async (req, res) => {
  const listing = await TradeListing.findById(req.params.id);
  if (!listing) return res.status(404).json({ message: '挂单不存在' });

  const uid = req.user._id.toString();
  const isSeller = listing.seller.toString() === uid;
  const isBuyer = listing.buyer && listing.buyer.toString() === uid;

  // 首次确认：响应者锁定为 buyer；第二次确认：另一方确认
  if (listing.status === 'pending') {
    if (isSeller) {
      // 卖家确认：需已有人响应（buyer 已在 respond 时记录，见 4.2 调整）
      if (!listing.buyer) return res.status(400).json({ message: '尚无买家响应' });
    } else if (req.body.asBuyer && !listing.buyer) {
      listing.buyer = req.user._id;  // 买家主动认领
    } else {
      return res.status(400).json({ message: '无权确认此成交' });
    }
    listing.confirmedBy = req.user._id;
    listing.status = 'completed';
    listing.completedAt = new Date();
    await listing.save();

    // 通知双方进入评价期
    await sendNotification(listing.seller, 'trade', '交易已完成，可评价',
      `「${listing.items?.[0]?.itemName || '卡牌'}」已确认成交，请为对方评价。`);
    if (listing.buyer && listing.buyer.toString() !== listing.seller.toString()) {
      await sendNotification(listing.buyer, 'trade', '交易已完成，可评价', ...);
    }
    return res.json({ success: true, data: listing });
  }
  return res.status(400).json({ message: '该交易未处于待成交状态' });
});
```

### 4.2 对 `respond` 的小调整

`respond` 时把第一个响应者记录为候选 buyer（存 `buyer` 字段），后续 `confirm-deal` 可直接确认。若多人响应，以卖家最终确认为准——因此 `confirm-deal` 应允许卖家传入 `buyerId` 指定成交对象：

```js
// respond 中不立即锁定 buyer，改为存候选列表 interestedUsers（已存在）
// confirm-deal 时：卖家传 buyerId 指定；买家传 asBuyer 自认领
```

> **决策点**：是"先响应先得"还是"卖家指定"。建议卖家指定（`confirm-deal` 带 `buyerId`），因为响应只是意向，卖家要能选择交易对象。这更贴合实际——多人问货，卖家选一个成交。

### 4.3 提交评价 `POST /listings/:id/reviews`

```js
router.post('/listings/:id/reviews', protect, async (req, res) => {
  const { rating, aspects, comment } = req.body;
  if (!rating || rating < 1 || rating > 5) {
    return res.status(400).json({ message: '评分必须为 1-5' });
  }
  const listing = await TradeListing.findById(req.params.id);
  if (!listing || listing.status !== 'completed') {
    return res.status(400).json({ message: '仅已完成的交易可评价' });
  }
  const uid = req.user._id.toString();
  const isSeller = listing.seller.toString() === uid;
  const isBuyer = listing.buyer && listing.buyer.toString() === uid;
  if (!isSeller && !isBuyer) return res.status(403).json({ message: '非交易参与方不可评价' });

  const role = isBuyer ? 'buyer_to_seller' : 'seller_to_buyer';
  const to = isBuyer ? listing.seller : listing.buyer;

  // 唯一索引 + 显式校验双保险
  const existed = await Review.findOne({ listing: listing._id, from: req.user._id });
  if (existed) return res.status(400).json({ message: '你已评价过此交易' });

  await Review.create({ listing: listing._id, from: req.user._id, to, role, rating, aspects, comment });

  // 更新被评价者信誉（见 5.2 算法）
  await recalcReputation(to);

  res.json({ success: true, message: '评价成功' });
});
```

---

## 五、评分算法与防刷

### 5.1 信誉展示规则

- **平均星级** `average`：所有收到评价的 `rating` 算术平均，保留 1 位小数。
- **好评率** `positiveRate`：`rating >= 4` 的评价数 / 总评价数 × 100，取整。
- **成交数** `dealCount`：完成的交易数。
- 展示格式示例：`★ 4.8 · 96% 好评 · 23 笔成交`。
- 新用户（无评价）：显示"暂无信誉记录"，而非 0 分（避免误导）。

### 5.2 `recalcReputation(userId)` 实现

```js
async function recalcReputation(userId) {
  const reviews = await Review.find({ to: userId, hidden: false }).select('rating');
  const count = reviews.length;
  const sum = reviews.reduce((s, r) => s + r.rating, 0);
  const positive = reviews.filter(r => r.rating >= 4).length;
  const dealCount = await TradeListing.countDocuments({
    $or: [{ seller: userId }, { buyer: userId }],
    status: 'completed'
  });
  await User.findByIdAndUpdate(userId, {
    'reputation.average': count ? Math.round(sum / count * 10) / 10 : 0,
    'reputation.count': count,
    'reputation.positiveRate': count ? Math.round(positive / count * 100) : 0,
    'reputation.dealCount': dealCount
  });
}
```

> 采用**重算**而非增量：虽然每次写评价多查一次，但逻辑简单、不会因隐藏/恢复差评导致数据漂移。评价写入频率低，性能完全够。

### 5.3 防刷规则

| 风险 | 措施 |
|---|---|
| 自买自卖刷好评 | `respond` 禁止评价自己；`confirm-deal` 校验买卖不同人；同一对用户互评在信誉计算中权重递减（可选，见下） |
| 未交易就评价 | 唯一能写评价的入口校验 `status === completed` 且是参与方 |
| 重复评价 | `Review` 唯一索引 `{ listing, from }` + 显式校验 |
| 恶意差评 | 被评方可申诉 → 管理员隐藏（留痕不删除）；隐藏后重算信誉 |
| 评价敷衍/刷屏 | `comment` 限 500 字；星级必填；分项选填 |
| 一方不确认导致对方无法评价 | `confirm-deal` 任一方均可触发；若对方迟迟不确认，可找管理员手动置为 completed（后台留痕） |

**同一对用户权重递减（可选进阶）**：若 `from → to` 的评价在该用户历史中占比过高（如 >50%），其星级在平均计算中按 0.5 权重计。第一版可不做，观察数据后再定。

### 5.4 通知类型扩展

`models/Notification.js` 的 type enum 追加：`'trade_review_received'`。评价提交后通知被评价者。

---

## 六、前端改动

| 文件 | 改动 |
|---|---|
| `services/api.ts` | `TradeListing` 类型加 `buyer/confirmedBy/completedAt`；新增 `reputation` 类型；新增 4 个 service 方法 |
| `pages/MarketplacePage.tsx` | 卖家名旁展示信誉星级（复用现有 `ItemThumb` 改造区域）；已成交挂单显示"评价"按钮 |
| `pages/TradeHistoryPage.tsx` | pending 挂单显示"确认成交"按钮；completed 且未评显示"去评价" |
| `components/marketplace/` | 新建 `ReviewDialog.tsx`（星级 + 分项 + 留言） |
| `pages/SettingsPage.tsx` 或资料展示处 | 展示自己的信誉分与成交数（后端 profile 端点已可返回） |
| 用户公开资料 | 若无独立页，可在挂单卡片点击卖家名弹出简版资料卡（含信誉） |

> 评价弹窗交互：5 星点选 + 可选分项打分 + 留言框，提交后 toast 提示。参考现有 `TradeFormDialog` 的 Dialog 用法。

---

## 七、实施分期

| 期 | 内容 | 产出价值 | 依赖 |
|---|---|---|---|
| **一期（核心闭环）** | 数据模型（TradeListing 3 字段 + Review + User.reputation）+ confirm-deal + 提交评价 + 重算信誉 + profile 返回字段 | 交易能标记完成、双方能互评、信誉分可见——最小可信闭环 | 无 |
| **二期（前端展示）** | 挂单卡片星级、确认成交/评价按钮、评价弹窗、个人信誉展示 | 玩家真实可用 | 一期 |
| **三期（治理）** | 待评列表、评价列表查询、申诉 + 管理员隐藏差评、通知 | 运营与纠纷处理 | 一、二期 |
| **四期（进阶，可选）** | 同一对用户权重递减、信誉等级标签、黑名单 | 反刷与激励 | 观察数据后再定 |

---

## 八、风险与边界说明

1. **"一方确认即成交"可被滥用**：买家可先确认再拒付，卖家可先确认再不寄卡。这是"平台不碰钱货"的固有代价。缓解：评价期可申诉、信誉公开形成长期约束、纠纷公示。
2. **信誉不能完全防骗**：新号、小号、改头换面重来仍可能钻空子。信誉是**降低**风险，不是消除风险。
3. **不做资金/物流担保**：本方案严格遵守平台能力边界，任何涉及托管现金、物流跟踪的功能都不在范围内。
4. **误评处理**：评价不可删改，只能管理员隐藏。需在评价弹窗明确提示"提交后不可修改"。

---

## 九、验证清单（实施后）

- [ ] 确认成交后 `status=completed`、`buyer/confirmedBy/completedAt` 正确写入
- [ ] 非参与方无法评价、未成交无法评价、重复评价被拒
- [ ] 评价后 `User.reputation` 四项数值正确
- [ ] 隐藏差评后信誉分重算正确
- [ ] 挂单卡片、个人资料能看到信誉星级
- [ ] `tsc --noEmit`、`npm run build`、`npm test` 全通过
