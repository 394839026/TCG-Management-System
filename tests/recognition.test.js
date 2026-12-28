const test = require('node:test');
const assert = require('node:assert/strict');
const {
  featureSimilarity,
  phashSimilarity,
  histSimilarity,
  extractFeatures,
  extractMultiWindowFeatures,
  bestWindowSimilarity
} = require('../utils/imageFeatures');
const {
  matchByText,
  detectGameHint,
  normalizeCardImage,
  detectCardGrid,
  identifyBatch,
  isConfidentImageMatch,
  classifyFastImageMatch
} = require('../services/cardRecognition');
const { canUseInventoryRecognition } = require('../utils/recognitionAccess');

test('卡图 URL 规范化：Ⓢ/ⓢ 转为小写 s', () => {
  assert.equal(normalizeCardImage('https://x/bp04-ldⓈ01.png'), 'https://x/bp04-lds01.png');
  assert.equal(normalizeCardImage('https://x/aⓢb.png'), 'https://x/asb.png');
  assert.equal(normalizeCardImage(''), '');
});

test('pHash 相似度：相同哈希为 1，全反为 0', () => {
  const a = new Array(64).fill(0);
  assert.equal(phashSimilarity(a, [...a]), 1);
  assert.equal(phashSimilarity(a, new Array(64).fill(1)), 0);
});

test('直方图余弦相似度：相同为 1，正交为 0', () => {
  const a = [1, 0, 0];
  assert.ok(Math.abs(histSimilarity(a, [1, 0, 0]) - 1) < 1e-9);
  assert.ok(Math.abs(histSimilarity(a, [0, 1, 0])) < 1e-9);
});

test('featureSimilarity：相同特征为 1', () => {
  const feat = { phash: new Array(64).fill(0).map((_, i) => i % 2), hist: new Array(512).fill(0).map((_, i) => (i % 7) / 7) };
  assert.ok(Math.abs(featureSimilarity(feat, feat) - 1) < 1e-9);
});

test('featureSimilarity：pHash 落在噪声区时直方图权重被压低（不会被同色系拉近）', () => {
  const a = { phash: new Array(64).fill(0).map((_, i) => i % 2), hist: new Array(512).fill(0).map((_, i) => (i % 7) / 7) };
  // 结构不同（约一半哈希位翻转）但颜色直方图完全一致 → 模拟翻拍图被同色系卡误命中
  const b = { phash: a.phash.map((v) => (v + 1) % 2), hist: [...a.hist] };
  const score = featureSimilarity(a, b);
  // 直方图即使满分，也不能把结构完全不同的两张卡拉高：应接近 phash 本身（0 附近）
  assert.ok(score < 0.1, `噪声区同色系误命中分数应被压低，实际 ${score}`);
});

test('featureSimilarity：pHash 高时直方图仍作为辅助区分', () => {
  const a = { phash: new Array(64).fill(0).map((_, i) => i % 2), hist: new Array(512).fill(0).map((_, i) => (i % 7) / 7) };
  // 结构几乎相同（1 位翻转），直方图一致 → 高权重直方图应保留高相似度
  const b = { phash: [...a.phash], hist: [...a.hist] };
  b.phash[0] = (b.phash[0] + 1) % 2;
  const score = featureSimilarity(a, b);
  assert.ok(score > 0.9, `清晰图高 pHash 应保持高相似度，实际 ${score}`);
});

test('matchByText：卡名精确/包含匹配，OCR 空格噪声可命中', () => {
  const catalog = [
    { itemNo: 'OGN-001/298', itemName: '灼焰飞龙', setName: '' },
    { itemNo: 'OGN-002/298', itemName: '嚼火者手雷', setName: '' },
    { itemNo: 'CP01-LD01', itemName: '亚瑟', setName: '' }
  ];
  const exact = matchByText('灼焰飞龙', catalog, 5);
  assert.ok(exact.length > 0);
  assert.equal(exact[0].item.itemName, '灼焰飞龙');
  assert.equal(exact[0].score, 1);

  // OCR 常见：卡名带空格、夹杂噪声
  const noisy = matchByText('随 从 嚼 火 者 手雷 当你弃置', catalog, 5);
  assert.ok(noisy.some((r) => r.item.itemName === '嚼火者手雷'));

  // 卡号命中
  const byNo = matchByText('编号 OGN-002/298 印刷', catalog, 5);
  assert.ok(byNo.some((r) => r.item.itemName === '嚼火者手雷'));
});

test('matchByText：空文本返回空数组', () => {
  assert.deepEqual(matchByText('   ', [{ itemNo: 'A', itemName: '甲' }], 5), []);
});

test('以图搜卡/拍照入库：默认仅管理员可用', () => {
  const previous = process.env.RECOGNITION_ADMIN_ONLY;
  delete process.env.RECOGNITION_ADMIN_ONLY;
  try {
    assert.equal(canUseInventoryRecognition('user'), false);
    assert.equal(canUseInventoryRecognition(undefined), false);
    assert.equal(canUseInventoryRecognition('admin'), true);
    assert.equal(canUseInventoryRecognition('superadmin'), true);
  } finally {
    if (previous === undefined) delete process.env.RECOGNITION_ADMIN_ONLY;
    else process.env.RECOGNITION_ADMIN_ONLY = previous;
  }
});

test('以图搜卡/拍照入库：关闭开关后所有登录用户可用', () => {
  const previous = process.env.RECOGNITION_ADMIN_ONLY;
  process.env.RECOGNITION_ADMIN_ONLY = 'false';
  try {
    assert.equal(canUseInventoryRecognition('user'), true);
    assert.equal(canUseInventoryRecognition('admin'), true);
  } finally {
    if (previous === undefined) delete process.env.RECOGNITION_ADMIN_ONLY;
    else process.env.RECOGNITION_ADMIN_ONLY = previous;
  }
});

test('OCR 子串匹配：长卡名比短卡名更具体', () => {
  const catalog = [
    { itemNo: 'OGN-001/298', itemName: '灼焰飞龙', setName: '' },
    { itemNo: 'BP01-001', itemName: '玫瑰皇后', setName: '' },
    { itemNo: 'BP01-T01', itemName: '妖精', setName: '' }
  ];
  const results = matchByText('妖精 灼焰飞龙 玫瑰皇后 飞龙', catalog, 5);
  const short = results.find((r) => r.item.itemName === '妖精');
  assert.ok(results[0].score > short.score);
  assert.ok(results.find((r) => r.item.itemName === '灼焰飞龙'));
  assert.ok(results.find((r) => r.item.itemName === '玫瑰皇后'));
});

test('OCR 卡号：精确命中不应被相似卡号稀释', () => {
  const catalog = [
    { itemNo: 'BP01-001', itemName: '玫瑰皇后', setName: '' },
    { itemNo: 'BP11-001', itemName: '其他卡', setName: '' },
    { itemNo: 'BP21-001', itemName: '另一张卡', setName: '' }
  ];
  const results = matchByText('BP01-001 玫瑰皇后', catalog, 5);
  assert.equal(results[0].item.itemNo, 'BP01-001');
  assert.ok(results[0].score > results[1].score);
});

test('detectGameHint：按卡号识别 IP', () => {
  assert.equal(detectGameHint('BP01-001 玫瑰皇后'), 'shadowverse-evolve');
  assert.equal(detectGameHint('OGN-001/298 灼焰飞龙'), 'rune');
  assert.equal(detectGameHint('没有卡号'), null);
});

test('detectCardGrid：纯色图检测不到网格，返回 null（安全回退 OCR）', async () => {
  const sharp = require('sharp');
  const blank = await sharp({
    create: { width: 600, height: 1200, channels: 3, background: { r: 30, g: 40, b: 50 } }
  }).jpeg().toBuffer();
  const grid = await detectCardGrid(blank);
  assert.equal(grid, null);
});

test('detectCardGrid：过小的图返回 null', async () => {
  const sharp = require('sharp');
  const tiny = await sharp({ create: { width: 100, height: 100, channels: 3, background: '#fff' } }).png().toBuffer();
  assert.equal(await detectCardGrid(tiny), null);
});

test('批量识别入口导出为函数（网格优先、OCR 兜底）', () => {
  assert.equal(typeof identifyBatch, 'function');
});

test('fast 模式图像高置信判据：高分且拉开差距才允许跳过 OCR', () => {
  assert.equal(isConfidentImageMatch(1, 0.7), true);
  assert.equal(isConfidentImageMatch(0.92, 0.8), true);
  // 分数不够高：即使领先也继续走 OCR 兜底
  assert.equal(isConfidentImageMatch(0.85, 0.5), false);
  // 分差太小：多张相似卡无法确定，继续走 OCR
  assert.equal(isConfidentImageMatch(0.95, 0.93), false);
  assert.equal(isConfidentImageMatch(0, 0), false);
  // 同图多条目（几乎完全同图，如不同版本共用同一卡图）：图像已高度确定，直出候选免 OCR
  assert.equal(isConfidentImageMatch(1, 1), true);
  assert.equal(isConfidentImageMatch(0.99, 0.985), true);
  // 高分但第二名只是「相似」而非完全同图：仍保守走 OCR
  assert.equal(isConfidentImageMatch(0.99, 0.96), false);
});

test('fast 模式三级分流：确定直出 / 中等置信先返回待精修 / 低分走 OCR', () => {
  assert.equal(classifyFastImageMatch(0.95, 0.7), 'confident');
  assert.equal(classifyFastImageMatch(1, 1), 'confident');
  // 翻拍常见：0.85~0.9 或分差不足 → provisional，前端先展示候选，后台再 OCR 精修
  assert.equal(classifyFastImageMatch(0.87, 0.86), 'provisional');
  assert.equal(classifyFastImageMatch(0.92, 0.9), 'provisional');
  // 低于 0.85 必须走 OCR
  assert.equal(classifyFastImageMatch(0.84, 0.5), 'none');
  assert.equal(classifyFastImageMatch(0, 0), 'none');
});

test('特征内存缓存结构（Uint8Array/Float32Array）与普通数组比对结果一致', () => {
  const phash = new Array(64).fill(0).map((_, i) => i % 2);
  const hist = new Array(512).fill(0).map((_, i) => (i % 11) / 11);
  const windows = [{ phash, hist }];
  const plain = { phash, hist };
  const compact = { phash: Uint8Array.from(phash), hist: Float32Array.from(hist) };
  const a = bestWindowSimilarity(windows, plain);
  const b = bestWindowSimilarity(windows, compact);
  assert.ok(Math.abs(a - b) < 1e-6, `plain=${a} compact=${b}`);
  assert.ok(a > 0.99);
});
