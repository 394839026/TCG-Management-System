# 卡组截图识别修复 · 任务拆解

依赖设计稿：`deck-screenshot-ocr-design.md`
状态：✅ 全部完成（2026-12-20）。方案：网格切片 + 图像特征匹配，导入前可编辑校对。

## T1 后端：网格切片 + 特征匹配 ✅

- [x] `detectCardGrid(buffer)`：投影法检测列边界与行边界，双段（基础/进化）分区，行高按卡图宽高比推断，锚点评分选起点。
- [x] `identifyDeckGrid(buffer, opts)`：逐格 `extractFeatures` + `CardFeature` 全库匹配（pHash 0.9 / 直方图 0.1），取 Top1，按卡名聚合计数（同名多版本合并）。
- [x] 低置信度阈值 0.72 标记 `lowConfidence`，<0.66 的格丢弃；网格检测失败/匹配<5 时回退 OCR。
- [x] `identifyBatch` 改为网格优先、OCR 兜底；`cards` 扩展 `confidence/lowConfidence/count`，`meta.mode/grid` 增检测信息。
- [x] 验收：真实截图 50/50 张识别，41 种卡，4 张低分；`npm test` 79/79 全绿。

## T2 前端：导入弹窗可编辑校对 ✅

- [x] `DeckScreenshotImportDialog.tsx`：展示缩略图/名称/数量/匹配度，低分标红边框+警告图标。
- [x] 识别模式提示（卡图网格/文字清单 + 检测行列格数 + 需核对数量）。
- [x] 勾选/改数量/删除误识别项已有能力保留；确认后导入卡组；识别服务类型扩展兼容。

## T3 端到端验证与回归 ✅

- [x] 真实截图经 HTTP multipart 上传验证：200，grid 模式，5×11 网格，50 张，1.9 秒。
- [x] 后端测试 79/79；前端 `tsc --noEmit` 0 错误；`vite build` 成功；服务重启后 8000/3001 均 200。
- [x] 临时实验脚本与裁切图片已清理。
