# 悬赏令求购配图任务清单

- [x] 1. 后端：Bounty 模型增加 `buyout.image`、`items[].image`、`consign.image`
- [x] 2. 后端：三个发布路由接收并校验图片地址，`buildShareStats()` 透传 image
- [x] 3. 前端：`CardMatch` 带出卡池图片，发布表单增加「参考图片地址」输入
- [x] 4. 前端：`Bounty` 类型补充 image；卡片、批量清单、代售区、我发布的列表展示缩略图与加载失败占位
- [x] 5. 验证：类型检查 / 构建 / 全量测试 / 发布与展示的端到端验证
