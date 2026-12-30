const test = require('node:test');
const assert = require('node:assert/strict');
const Tournament = require('../models/Tournament');
const TournamentRegistration = require('../models/TournamentRegistration');
const TournamentReward = require('../models/TournamentReward');
const Notification = require('../models/Notification');
const User = require('../models/User');

const uid = '507f1f77bcf86cd799439011';
const tid = '507f1f77bcf86cd799439012';

test('赛事模型：名称必填，状态限 active/closed', () => {
  assert.ok(new Tournament({}).validateSync().errors.title);
  const t = new Tournament({ title: '冬季杯', game: '影之诗', status: 'active' });
  assert.equal(t.validateSync(), undefined);
  assert.ok(new Tournament({ title: 'x', status: 'bad' }).validateSync().errors.status);
});

test('赛事激励记录：批次幂等键唯一，数值非负', () => {
  const r = new TournamentReward({
    tournament: tid,
    user: uid,
    batchId: 'batch-1',
    dedupeKey: 'batch-1:' + uid,
    tierLabel: '冠军',
    rank: 1,
    points: 200,
    coins: 20,
    exp: 50,
    otherReward: '限定卡包 ×2',
  });
  assert.equal(r.validateSync(), undefined);
  const idx = TournamentReward.schema.indexes().find(([key]) => key.dedupeKey === 1);
  assert.ok(idx && idx[1].unique === true);

  const bad = new TournamentReward({
    tournament: tid, user: uid, batchId: 'b', dedupeKey: 'b:' + uid, points: -1,
  });
  assert.ok(bad.validateSync().errors.points);
});

test('赛事报名条件字段与报名唯一索引', () => {
  const t = new Tournament({ title: '赛事', capacity: 10, minLevel: 3, registrationDeadline: new Date('2026-12-30T00:00:00Z') });
  assert.equal(t.validateSync(), undefined);
  assert.ok(new Tournament({ title: 'x', capacity: -1 }).validateSync().errors.capacity);
  assert.ok(new Tournament({ title: 'x', minLevel: 0 }).validateSync().errors.minLevel);

  const reg = new TournamentRegistration({ tournament: tid, user: uid, status: 'active' });
  assert.equal(reg.validateSync(), undefined);
  const idx = TournamentRegistration.schema.indexes().find(([key]) => key.tournament === 1 && key.user === 1);
  assert.ok(idx && idx[1].unique === true);
});

test('通知类型包含 tournament_reward，用户含赛事激励已读时间', () => {
  const n = new Notification({
    recipient: uid,
    type: 'tournament_reward',
    title: '赛事激励已发放',
    content: '积分 +100',
  });
  assert.equal(n.validateSync(), undefined);
  assert.ok(User.schema.path('lastTournamentRewardViewAt'));
});

test('用户支持官方小程序 / APP 账号绑定（选填、长度限制）', () => {
  assert.ok(User.schema.path('officialId'));
  assert.ok(User.schema.path('officialNickname'));
  const u = new User({
    username: 'official_bind_user', email: 'official_bind@tcg.dev', password: 'Password123',
    officialId: 'OF-12345', officialNickname: '沉星玩家',
  });
  assert.equal(u.validateSync(), undefined);
  assert.equal(u.officialId, 'OF-12345');
  assert.equal(u.officialNickname, '沉星玩家');
  assert.ok(new User({
    username: 'official_bind_bad', email: 'official_bind_bad@tcg.dev', password: 'Password123',
    officialId: 'x'.repeat(65),
  }).validateSync().errors.officialId);
  assert.ok(new User({
    username: 'official_bind_bad2', email: 'official_bind_bad2@tcg.dev', password: 'Password123',
    officialNickname: 'x'.repeat(41),
  }).validateSync().errors.officialNickname);
});

test('用户支持按游戏 IP 绑定多组官方账号', () => {
  const official = require('../utils/officialAccounts');
  assert.ok(User.schema.path('officialAccounts'));
  const u = new User({
    username: 'official_multi_user', email: 'official_multi@tcg.dev', password: 'Password123',
    officialAccounts: [
      { game: '影之诗', officialId: 'SV-001', officialNickname: '沉星SV' },
      { game: '宝可梦', officialId: 'PK-002', officialNickname: '沉星PK' },
    ],
  });
  assert.equal(u.validateSync(), undefined);
  assert.equal(u.officialAccounts.length, 2);
  assert.equal(official.pickOfficialAccount(u, '影之诗').officialId, 'SV-001');
  assert.equal(official.pickOfficialAccount(u, '宝可梦').officialNickname, '沉星PK');
  // 多组绑定且赛事项目未命中时，不随意猜测
  assert.equal(official.pickOfficialAccount(u, '数码宝贝'), null);
  const decorated = official.decorateOfficialUser(u, '宝可梦');
  assert.equal(decorated.officialId, 'PK-002');
  assert.equal(decorated.officialNickname, '沉星PK');
  assert.equal(decorated.officialAccounts.length, 2);
  // 兼容旧单组字段
  const legacy = { officialId: 'OLD-1', officialNickname: '旧玩家' };
  assert.equal(official.pickOfficialAccount(legacy, '影之诗').officialId, 'OLD-1');
  assert.equal(official.decorateOfficialUser(legacy, '影之诗').officialNickname, '旧玩家');
});

test('官方账号清洗：限制数组长度、过滤额外字段并去重游戏 IP', () => {
  const { sanitizeOfficialAccounts } = require('../utils/officialAccounts');
  const cleaned = sanitizeOfficialAccounts([
    { game: '影之诗', officialId: ' SV-1 ', officialNickname: 'A', role: 'superadmin' },
    { game: '影之诗 ', officialId: 'SV-2', officialNickname: 'B' },
    { game: '宝可梦', officialId: 'PK-1', officialNickname: 'C' },
    { game: '', officialId: '', officialNickname: '' },
    null,
  ]);
  assert.equal(cleaned.length, 2);
  assert.deepEqual(cleaned[0], { game: '影之诗', officialId: 'SV-1', officialNickname: 'A' });
  assert.equal(cleaned[0].role, undefined);
  assert.deepEqual(cleaned[1], { game: '宝可梦', officialId: 'PK-1', officialNickname: 'C' });
  assert.equal(sanitizeOfficialAccounts(Array.from({ length: 30 }, (_, i) => ({ game: `G${i}`, officialId: `${i}` }))).length, 20);
});

test('官方账号仅允许四个游戏 IP 且兼容「影之诗」简称', () => {
  const official = require('../utils/officialAccounts');
  assert.deepEqual(official.OFFICIAL_GAME_OPTIONS, ['影之诗进化对决', '宝可梦', '符文战场', '数码宝贝']);
  const valid = official.sanitizeOfficialAccounts([
    { game: '影之诗进化对决', officialId: 'SV-1' },
    { game: '宝可梦', officialId: 'PK-1' },
    { game: '符文战场', officialId: 'RW-1' },
    { game: '数码宝贝', officialId: 'DG-1' },
  ], { strict: true });
  assert.equal(valid.length, 4);
  assert.throws(() => official.sanitizeOfficialAccounts([{ game: '游戏王', officialId: 'YG-1' }], { strict: true }), /仅支持绑定以下游戏 IP/);
  const legacy = { officialAccounts: [{ game: '影之诗', officialId: 'SV-OLD', officialNickname: '旧玩家' }] };
  assert.equal(official.pickOfficialAccount(legacy, '影之诗进化对决').officialId, 'SV-OLD');
  assert.equal(official.decorateOfficialUser(legacy, '影之诗进化对决').officialNickname, '旧玩家');
});

test('名单精确解析不得按游戏 IP 误匹配用户', () => {
  const official = require('../utils/officialAccounts');
  const exactRes = [/^宝可梦$/i];
  const clauses = official.officialExactClauses(exactRes);
  assert.equal(clauses.length, 2);
  assert.ok(clauses.every(c => Object.keys(c)[0].startsWith('officialAccounts.official')));
  assert.equal(clauses.some(c => 'officialAccounts.game' in c), false);
  const user = { officialAccounts: [{ game: '宝可梦', officialId: 'PK-1', officialNickname: '小火龙' }] };
  assert.equal(official.matchesOfficialExact(user, '宝可梦'), false);
  assert.equal(official.matchesOfficialExact(user, 'pk-1'), true);
});

test('手动导入参赛名单：输入归一化去重、去空白并限制单次上限', () => {
  const { normalizeImportQueries } = require('../routes/tournaments');
  assert.deepEqual(normalizeImportQueries(['  alice ', 'alice', 'bob', '', null, '   ']), ['alice', 'bob']);
  assert.deepEqual(normalizeImportQueries(undefined), []);
  const many = Array.from({ length: 260 }, (_, i) => `user${i}`);
  assert.equal(normalizeImportQueries(many).length, 200);
});

test('人数达标分级激励：赛事与发放模型约束', () => {
  const t = new Tournament({
    title: '春季杯',
    milestoneTiers: [
      { minParticipants: 8, label: '人气达标', points: 10, coins: 1, exp: 2, otherReward: '限定贴纸' },
      { minParticipants: 16, label: '进阶人气', points: 20, coins: 2, exp: 5 },
    ],
  });
  assert.equal(t.validateSync(), undefined);
  assert.equal(t.milestoneTiers.length, 2);
  assert.equal(t.milestoneTiers[0].minParticipants, 8);
  assert.ok(new Tournament({ title: 'x', milestoneTiers: [{ minParticipants: 0, label: 'bad', points: 1 }] })
    .validateSync().errors['milestoneTiers.0.minParticipants']);
  assert.ok(new Tournament({ title: 'x', milestoneTiers: [{ minParticipants: 8, label: 'bad', points: -1 }] })
    .validateSync().errors['milestoneTiers.0.points']);

  const r = new TournamentReward({
    tournament: tid, user: uid, batchId: 'b2', dedupeKey: 'b2:' + uid,
    points: 230, coins: 23, exp: 55,
    milestoneLabels: ['人气达标', '进阶人气'],
    milestoneBonus: { points: 30, coins: 3, exp: 7, otherReward: '限定贴纸' },
  });
  assert.equal(r.validateSync(), undefined);
  assert.deepEqual(r.milestoneLabels, ['人气达标', '进阶人气']);
});

test('人数达标分级激励：门槛校验、升序排序与非法输入拒绝', () => {
  const { parseMilestoneTiers, MAX_TIERS } = require('../utils/tournamentMilestones');
  assert.deepEqual(parseMilestoneTiers(undefined), []);
  assert.deepEqual(parseMilestoneTiers([]), []);
  const tiers = parseMilestoneTiers([
    { minParticipants: 16, label: '进阶', points: 20 },
    { minParticipants: 8, label: '达标', points: 10, coins: 1, otherReward: '贴纸' },
  ]);
  assert.deepEqual(tiers.map(x => x.minParticipants), [8, 16]);
  assert.equal(tiers[0].otherReward, '贴纸');
  assert.throws(() => parseMilestoneTiers('bad'), /必须为数组/);
  assert.throws(() => parseMilestoneTiers([{ minParticipants: 0, label: 'x', points: 1 }]), /达标人数/);
  assert.throws(() => parseMilestoneTiers([{ minParticipants: 8, label: '', points: 1 }]), /名称必填/);
  assert.throws(() => parseMilestoneTiers([{ minParticipants: 8, label: 'x', points: 0, coins: 0, exp: 0 }]), /未填写任何解锁奖励/);
  assert.throws(() => parseMilestoneTiers([
    { minParticipants: 8, label: 'A', points: 1 },
    { minParticipants: 8, label: 'B', points: 2 },
  ]), /门槛不能重复/);
  assert.throws(() => parseMilestoneTiers(Array.from({ length: MAX_TIERS + 1 }, (_, i) => ({
    minParticipants: i + 1, label: `T${i}`, points: 1,
  }))), /最多 8 档/);
});

test('人数达标分级激励：按报名人数累进叠加解锁与下一档进度', () => {
  const { computeMilestoneUnlock, formatMilestoneBonusText } = require('../utils/tournamentMilestones');
  const tiers = [
    { minParticipants: 8, label: '一档', points: 10, coins: 1, exp: 2, otherReward: '贴纸' },
    { minParticipants: 16, label: '二档', points: 20, coins: 2, exp: 5, otherReward: '卡包' },
    { minParticipants: 32, label: '三档', points: 40, coins: 5, exp: 10 },
  ];
  const none = computeMilestoneUnlock(tiers, 5);
  assert.equal(none.unlockedCount, 0);
  assert.deepEqual(none.bonus, { points: 0, coins: 0, exp: 0, otherReward: '' });
  assert.equal(none.nextTier.minParticipants, 8);
  assert.equal(none.nextTier.remaining, 3);

  const one = computeMilestoneUnlock(tiers, 10);
  assert.deepEqual(one.unlockedLabels, ['一档']);
  assert.equal(one.bonus.points, 10);
  assert.equal(one.bonus.otherReward, '贴纸');
  assert.equal(one.nextTier.label, '二档');

  const two = computeMilestoneUnlock(tiers, 20);
  assert.deepEqual(two.unlockedLabels, ['一档', '二档']);
  assert.deepEqual(two.bonus, { points: 30, coins: 3, exp: 7, otherReward: '贴纸；卡包' });
  assert.equal(two.nextTier.remaining, 12);
  assert.equal(formatMilestoneBonusText(two.bonus), '积分 +30、星币 +3、经验 +7、贴纸；卡包');

  const all = computeMilestoneUnlock(tiers, 40);
  assert.equal(all.unlockedCount, 3);
  assert.equal(all.bonus.points, 70);
  assert.equal(all.bonus.exp, 17);
  assert.equal(all.nextTier, null);
  assert.equal(computeMilestoneUnlock([], 99).unlockedCount, 0);
});
