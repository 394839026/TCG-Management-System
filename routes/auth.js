const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { protect, authorize, canAccessStarOrbit } = require('../middleware/auth');
const { filterSensitiveFields, USER_PROFILE_ALLOWED, USER_SETTINGS_ALLOWED } = require('../utils/security');
const { rateLimit } = require('../middleware/concurrencyControl');
const { broadcast } = require('../utils/eventBus');
const { parsePagination } = require('../utils/pagination');
const { executeTransaction } = require('../middleware/concurrencyControl');
const InviteCode = require('../models/InviteCode');
const Backpack = require('../models/Backpack');
const { normalizeInviteCode } = require('../utils/inviteCode');
const { cleanupAvatarFile } = require('../utils/avatar');
const { sanitizeOfficialAccounts, MAX_OFFICIAL_ACCOUNTS } = require('../utils/officialAccounts');
const { msUntilBeijingMidnight } = require('../utils/beijingDay');

const INVITE_ERRORS = new Set([
  '请输入邀请码', '邀请码无效', '邀请码无效或已被使用',
  '邀请码已被使用', '邀请码已过期', '邀请码已撤销'
]);

// 认证接口限流：按 IP + 账号，防止暴力破解/批量撞库
const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: '登录/注册请求过于频繁，请稍后再试',
  keyGenerator: (req) => `${req.ip}:${req.body?.username || req.body?.email || ''}`
});

// IP 维度总闸：authLimiter 的 key 含请求体里的账号，攻击者轮换邮箱/用户名即可绕过。
// 这里追加一个只看 IP 的限流，账号维度仍由 authLimiter 负责，双层同时生效。
const authIpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: '请求过于频繁，请稍后再试',
  keyGenerator: (req) => req.ip
});

// 生成JWT令牌（携带 tokenVersion，改密后旧令牌立即失效）
const generateToken = (user) => {
  return jwt.sign({ id: user._id, tokenVersion: user.tokenVersion || 0 }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d'
  });
};

// 发送通知
const sendNotification = async (recipient, type, title, content, data = {}) => {
  try {
    await Notification.create({
      recipient,
      type,
      title,
      content,
      data,
    });
  } catch (error) {
    console.error('发送通知错误:', error);
  }
};

// @route   POST /api/auth/register
// @desc    用户注册
// @access  Public
router.post('/register', authIpLimiter, authLimiter, [
  body('username')
    .trim()
    .isLength({ min: 3, max: 20 })
    .withMessage('用户名长度必须在3-20个字符之间'),
  body('email')
    .isEmail()
    .withMessage('请输入有效的邮箱地址'),
  body('password')
    .isLength({ min: 6 })
    .withMessage('密码长度至少为6个字符'),
  body('inviteCode')
    .optional({ values: 'falsy' })
    .trim()
], async (req, res) => {
  try {
    // 验证输入
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    }

    const { username, email, password } = req.body;
    // 官网注册无需邀请码；填写了才核销并直接解锁星轨
    const inviteCode = req.body.inviteCode ? normalizeInviteCode(req.body.inviteCode) : '';

    // 检查用户是否已存在（先于核销邀请码，避免重复注册白白消耗码）
    let user = await User.findOne({ $or: [{ email }, { username }] });
    if (user) {
      return res.status(400).json({
        message: user.email === email ? '该邮箱已被注册' : '该用户名已被使用'
      });
    }

    // 原子核销邀请码并创建用户，防止并发下同一邀请码被重复使用
    const now = new Date();
    user = await executeTransaction(async (session) => {
      if (!inviteCode) {
        const [created] = await User.create([{ username, email, password }], { session });
        return created;
      }

      const existing = await InviteCode.findOne({ code: inviteCode }).session(session);
      if (!existing) throw new Error('邀请码无效');
      if (existing.status === 'used') throw new Error('邀请码已被使用');
      if (existing.status === 'revoked') throw new Error('邀请码已撤销');
      if (existing.status === 'expired' || (existing.expiresAt && existing.expiresAt <= now)) {
        if (existing.status === 'unused') {
          await InviteCode.updateOne({ _id: existing._id, status: 'unused' }, { $set: { status: 'expired' } }, { session });
        }
        throw new Error('邀请码已过期');
      }

      const claimed = await InviteCode.findOneAndUpdate(
        { code: inviteCode, status: 'unused', $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
        { $set: { status: 'used', usedAt: now } },
        { new: true, session }
      );
      if (!claimed) throw new Error('邀请码无效或已被使用');

      let created;
      try {
        [created] = await User.create([{
          username,
          email,
          password,
          inviteCode,
          invitedBy: claimed.createdBy
        }], { session });
      } catch (err) {
        // 无事务模式下回滚邀请码占用
        await InviteCode.updateOne(
          { _id: claimed._id },
          { $set: { status: 'unused', usedAt: null, usedBy: null } },
          { session }
        );
        throw err;
      }

      await InviteCode.updateOne({ _id: claimed._id }, { $set: { usedBy: created._id } }, { session });
      if (claimed.backpackItem) {
        await Backpack.updateOne(
          { _id: claimed.backpackItem },
          { $set: { status: 'used', usedAt: now } },
          { session }
        );
      }
      return created;
    });

    // 发送欢迎通知
    await sendNotification(
      user._id,
      'welcome',
      '🎉 欢迎加入！',
      `亲爱的 ${user.username}，欢迎来到星轨 · Starlane！开始探索你的卡牌收藏之旅吧！`,
      { username: user.username }
    );

    // 返回用户信息和token
    res.status(201).json({
      success: true,
      data: {
        _id: user._id,
        uid: user.uid,
        username: user.username,
        email: user.email,
        role: user.role,
        level: user.level,
        exp: user.exp,
        points: user.points,
        coins: user.coins,
        inviteCode: user.inviteCode || '',
        starOrbitAccess: canAccessStarOrbit(user),
        token: generateToken(user)
      }
    });
  } catch (error) {
    if (INVITE_ERRORS.has(error.message)) {
      return res.status(400).json({ message: error.message });
    }
    if (error.code === 11000) {
      return res.status(400).json({ message: '该邮箱或用户名已被注册' });
    }
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/auth/invite-code/check
// @desc    校验邀请码是否可用（不消耗）
// @access  Public
router.get('/invite-code/check',
  rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: '邀请码校验过于频繁，请稍后再试',
    keyGenerator: (req) => req.ip
  }),
  async (req, res) => {
    try {
      const code = normalizeInviteCode(req.query.code);
      if (!code) {
        return res.json({ success: true, valid: false, message: '请输入邀请码' });
      }
      const invite = await InviteCode.findOne({ code }).lean();
      if (!invite) return res.json({ success: true, valid: false, message: '邀请码无效' });
      if (invite.status === 'used') return res.json({ success: true, valid: false, message: '邀请码已被使用' });
      if (invite.status === 'revoked') return res.json({ success: true, valid: false, message: '邀请码已撤销' });
      if (invite.status === 'expired' || (invite.expiresAt && invite.expiresAt <= new Date())) {
        return res.json({ success: true, valid: false, message: '邀请码已过期' });
      }
      return res.json({ success: true, valid: true, message: '邀请码有效' });
    } catch (error) {
      console.error(error);
      res.status(500).json({ success: false, valid: false, message: '服务器错误' });
    }
  }
);

// 邀请码激活限流：按 IP + 用户，防止暴力枚举邀请码
const activateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: '邀请码提交过于频繁，请稍后再试',
  keyGenerator: (req) => `${req.ip}:${req.user?._id || ''}`
});

// @route   POST /api/auth/activate
// @desc    已登录用户填写邀请码解锁星轨访问（原子核销，一次性）
// @access  Private
router.post('/activate', protect, activateLimiter, [
  body('inviteCode')
    .trim()
    .notEmpty()
    .withMessage('请输入邀请码')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    }

    const current = await User.findById(req.user._id).select('inviteCode createdAt role');
    if (!current) return res.status(401).json({ message: '未授权，用户不存在' });
    if (canAccessStarOrbit(current)) {
      return res.status(400).json({ message: '当前账号已具备星轨访问权限，无需重复激活' });
    }

    const code = normalizeInviteCode(req.body.inviteCode);
    const now = new Date();
    const user = await executeTransaction(async (session) => {
      const existing = await InviteCode.findOne({ code }).session(session);
      if (!existing) throw new Error('邀请码无效');
      if (existing.status === 'used') throw new Error('邀请码已被使用');
      if (existing.status === 'revoked') throw new Error('邀请码已撤销');
      if (existing.status === 'expired' || (existing.expiresAt && existing.expiresAt <= now)) {
        if (existing.status === 'unused') {
          await InviteCode.updateOne({ _id: existing._id, status: 'unused' }, { $set: { status: 'expired' } }, { session });
        }
        throw new Error('邀请码已过期');
      }

      const claimed = await InviteCode.findOneAndUpdate(
        { code, status: 'unused', $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
        { $set: { status: 'used', usedAt: now, usedBy: req.user._id } },
        { new: true, session }
      );
      if (!claimed) throw new Error('邀请码无效或已被使用');

      let updated;
      try {
        updated = await User.findByIdAndUpdate(
          req.user._id,
          { $set: { inviteCode: code, invitedBy: claimed.createdBy } },
          { new: true, session }
        ).select('-password -loginHistory');
      } catch (err) {
        // 无事务模式下回滚邀请码占用
        await InviteCode.updateOne(
          { _id: claimed._id },
          { $set: { status: 'unused', usedAt: null, usedBy: null } },
          { session }
        );
        throw err;
      }
      if (!updated) throw new Error('用户不存在');

      if (claimed.backpackItem) {
        await Backpack.updateOne(
          { _id: claimed.backpackItem },
          { $set: { status: 'used', usedAt: now } },
          { session }
        );
      }
      return updated;
    });

    await sendNotification(
      user._id,
      'welcome',
      '🎉 星轨已解锁',
      `亲爱的 ${user.username}，邀请码激活成功，现在可以进入星轨 · Starlane了！`,
      { username: user.username }
    );

    res.json({
      success: true,
      message: '邀请码激活成功，已解锁星轨',
      data: { inviteCode: user.inviteCode, starOrbitAccess: true }
    });
  } catch (error) {
    if (INVITE_ERRORS.has(error.message)) {
      return res.status(400).json({ message: error.message });
    }
    if (error.code === 11000) {
      return res.status(400).json({ message: '邀请码核销冲突，请重试' });
    }
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/auth/login
// @desc    用户登录
// @access  Public
router.post('/login', authIpLimiter, authLimiter, [
  body('email').isEmail().withMessage('请输入有效的邮箱地址'),
  body('password').notEmpty().withMessage('请输入密码')
], async (req, res) => {
  try {
    // 验证输入
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    // 查找用户
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ message: '邮箱或密码错误' });
    }

    // 验证密码
    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: '邮箱或密码错误' });
    }

    // 返回用户信息和token
    res.json({
      success: true,
      data: {
        _id: user._id,
        uid: user.uid,
        username: user.username,
        email: user.email,
        role: user.role,
        level: user.level,
        exp: user.exp,
        points: user.points,
        coins: user.coins,
        inviteCode: user.inviteCode || '',
        starOrbitAccess: canAccessStarOrbit(user),
        token: generateToken(user)
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/auth/logout
// @desc    登出上报：供后端操作日志留痕，前端本地凭据由 authService.logout 同步清除
router.post('/logout', protect, (req, res) => {
  res.json({ success: true, message: '已退出登录' });
});

// @route   GET /api/auth/me
// @desc    获取当前用户信息
// @access  Private
router.get('/me', protect, async (req, res) => {
  try {
    // 不回传密码哈希与登录历史，避免敏感信息泄露
    const user = await User.findById(req.user._id).select('-password -loginHistory');
    const expNeeded = user.getExpForNextLevel();
    const expProgress = user.getExpProgress();
    const canCheckIn = user.canCheckIn();
    
    res.json({
      success: true,
      data: {
        ...user.toObject(),
        level: user.level,
        exp: user.exp,
        points: user.points,
        expNeeded: expNeeded,
        expProgress: expProgress,
        canCheckIn: canCheckIn,
        totalCheckIns: user.totalCheckIns || 0,
        lastCheckInDate: user.lastCheckInDate,
        checkInResetAt: new Date(Date.now() + msUntilBeijingMidnight()).toISOString(),
        starOrbitAccess: canAccessStarOrbit(user)
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/auth/profile
// @desc    更新用户个人资料
// @access  Private
router.put('/profile',
  protect,
  [
    body('username')
      .optional()
      .trim()
      .isLength({ min: 3, max: 20 })
      .withMessage('用户名长度必须在3-20个字符之间'),
    body('bio')
      .optional()
      .isLength({ max: 500 })
      .withMessage('个人简介不能超过500个字符'),
    body('officialId')
      .optional()
      .isString()
      .trim()
      .isLength({ max: 64 })
      .withMessage('官方 ID 不能超过64个字符'),
    body('officialNickname')
      .optional()
      .isString()
      .trim()
      .isLength({ max: 40 })
      .withMessage('官方昵称不能超过40个字符'),
    body('officialAccounts')
      .optional()
      .isArray({ max: 20 })
      .withMessage('官方账号列表最多支持20个游戏 IP')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const user = await User.findById(req.user._id);
      
      // 只允许更新白名单中的字段
      const allowedData = filterSensitiveFields(req.body, USER_PROFILE_ALLOWED);
      if (typeof allowedData.officialId === 'string') allowedData.officialId = allowedData.officialId.trim();
      if (typeof allowedData.officialNickname === 'string') allowedData.officialNickname = allowedData.officialNickname.trim();
      if (req.body.officialAccounts !== undefined) {
        let cleaned;
        try {
          cleaned = sanitizeOfficialAccounts(req.body.officialAccounts, { strict: true });
        } catch (e) {
          return res.status(400).json({ message: e.message });
        }
        allowedData.officialAccounts = cleaned;
        // 同步旧单组字段，保持旧调用方与历史数据可见
        const primary = cleaned.find(a => a.officialId || a.officialNickname) || cleaned[0];
        allowedData.officialId = primary?.officialId || '';
        allowedData.officialNickname = primary?.officialNickname || '';
      } else if (allowedData.officialId !== undefined || allowedData.officialNickname !== undefined) {
        // 兼容旧版仅提交 officialId / officialNickname 的调用：
        // 仅写入通用组；若已有绑定都是具体游戏 IP，则追加通用组，避免覆盖既有 IP 的官方账号。
        const nextAccounts = Array.isArray(user.officialAccounts)
          ? user.officialAccounts.map(a => ({ game: a.game || '', officialId: a.officialId || '', officialNickname: a.officialNickname || '' }))
          : [];
        let genericIdx = nextAccounts.findIndex(a => !String(a.game || '').trim());
        if (genericIdx < 0 && nextAccounts.length < MAX_OFFICIAL_ACCOUNTS) {
          nextAccounts.push({ game: '', officialId: '', officialNickname: '' });
          genericIdx = nextAccounts.length - 1;
        }
        if (genericIdx >= 0) {
          const base = nextAccounts[genericIdx];
          nextAccounts[genericIdx] = {
            ...base,
            officialId: allowedData.officialId !== undefined ? allowedData.officialId : (base.officialId || ''),
            officialNickname: allowedData.officialNickname !== undefined ? allowedData.officialNickname : (base.officialNickname || ''),
          };
          allowedData.officialAccounts = nextAccounts;
        }
      }
      const oldAvatar = user.avatar;
      
      Object.assign(user, allowedData);
      await user.save();
      if (user.avatar !== oldAvatar) cleanupAvatarFile(oldAvatar);

      res.json({
        success: true,
        message: '个人资料更新成功',
        data: {
          _id: user._id,
          uid: user.uid,
          username: user.username,
          email: user.email,
          role: user.role,
          avatar: user.avatar,
          bio: user.bio,
          officialId: user.officialId,
          officialNickname: user.officialNickname,
          officialAccounts: user.officialAccounts,
          settings: user.settings
        }
      });
    } catch (error) {
      console.error(error);
      if (error.code === 11000) {
        return res.status(400).json({ message: '该邮箱已被使用' });
      }
      res.status(500).json({ message: '服务器错误' });
    }
  }
);

// @route   PUT /api/auth/settings
// @desc    更新用户设置
// @access  Private
router.put('/settings', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    // 只允许更新白名单中的设置字段
    const allowedSettings = filterSensitiveFields(req.body, USER_SETTINGS_ALLOWED);
    
    Object.assign(user.settings, allowedSettings);
    await user.save();

    res.json({
      success: true,
      message: '设置更新成功',
      data: user.settings
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/auth/users/:userId/profile
// @desc    获取用户公开资料
// @access  Private
router.get('/users/:userId/profile', protect, async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('-password');
    
    if (!user) {
      return res.status(404).json({ message: '用户不存在' });
    }

    res.json({
      success: true,
      data: {
        _id: user._id,
        uid: user.uid,
        username: user.username,
        email: user.email,
        role: user.role,
        avatar: user.avatar,
        bio: user.bio,
        level: user.level,
        points: user.points,
        reputation: user.reputation || { average: 0, count: 0, dealCount: 0, positiveRate: 0 },
        createdAt: user.createdAt
      }
    });
  } catch (error) {
    console.error(error);
    if (error.kind === 'ObjectId') {
      return res.status(404).json({ message: '用户不存在' });
    }
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/auth/admin/register
// @desc    管理员注册用户
// @access  Private (Admin only)
router.post('/admin/register',
  protect,
  authorize('admin', 'superadmin'),
  [
    body('username')
      .trim()
      .isLength({ min: 3, max: 20 })
      .withMessage('用户名长度必须在3-20个字符之间'),
    body('email')
      .isEmail()
      .withMessage('请输入有效的邮箱地址'),
    body('password')
      .isLength({ min: 6 })
      .withMessage('密码长度至少为6个字符'),
    body('role')
      .optional()
      .isIn(['user', 'admin'])
      .withMessage('无效的角色')
  ],
  async (req, res) => {
    try {
      // 验证输入
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { username, email, password, role } = req.body;

      // 检查用户是否已存在
      let user = await User.findOne({ $or: [{ email }, { username }] });
      if (user) {
        return res.status(400).json({
          message: user.email === email ? '该邮箱已被注册' : '该用户名已被使用'
        });
      }

      // 创建新用户（普通管理员只能创建user角色）
      const newRole = req.user.role === 'superadmin' ? (role || 'user') : 'user';

      user = await User.create({
        username,
        email,
        password,
        role: newRole
      });

      // 返回用户信息（不包含token，由管理员决定后续操作）
      res.status(201).json({
        success: true,
        message: '用户创建成功',
        data: {
          _id: user._id,
          uid: user.uid,
          username: user.username,
          email: user.email,
          role: user.role
        }
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '服务器错误' });
    }
  }
);

// @route   PUT /api/auth/users/:id/role
// @desc    修改用户角色（管理员和超级管理员）
// @access  Private (Admin & Superadmin)
router.put('/users/:id/role',
  protect,
  authorize('admin', 'superadmin'),
  [
    body('role')
      .isIn(['user', 'admin', 'superadmin'])
      .withMessage('无效的角色')
  ],
  async (req, res) => {
    try {
      // 验证输入
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { role } = req.body;
      const userId = req.params.id;

      // 查找用户
      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ message: '用户不存在' });
      }

      // 防止修改自己的角色（避免把自己降级）
      if (user._id.toString() === req.user._id.toString()) {
        return res.status(400).json({ message: '不能修改自己的角色' });
      }

      // 只有超级管理员可以创建/修改为超级管理员
      if (role === 'superadmin' && req.user.role !== 'superadmin') {
        return res.status(403).json({ message: '只有超级管理员可以设置超级管理员角色' });
      }

      // 只有超级管理员可以修改超级管理员的角色
      if (user.role === 'superadmin' && req.user.role !== 'superadmin') {
        return res.status(403).json({ message: '只有超级管理员可以修改超级管理员的角色' });
      }

      // 更新角色
      user.role = role;
      await user.save();

      res.json({
        success: true,
        message: '用户角色更新成功',
        data: {
          _id: user._id,
          username: user.username,
          email: user.email,
          role: user.role
        }
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '服务器错误' });
    }
  }
);

// @route   GET /api/auth/users
// @desc    获取所有用户列表（仅管理员和超级管理员）
// @access  Private (Admin & Superadmin)
router.get('/users',
  protect,
  authorize('admin', 'superadmin'),
  async (req, res) => {
    try {
      // 管理端用户列表：默认一页取回全部（上限 1000），避免无上限 find 拖垮数据库。
      const { page, limit, skip } = parsePagination(req.query, 1000, 1000);
      const [users, total] = await Promise.all([
        User.find().select('-password').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        User.countDocuments()
      ]);

      res.json({
        success: true,
        count: total,
        currentPage: page,
        limit,
        pages: Math.ceil(total / limit),
        data: users
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '服务器错误' });
    }
  }
);

// @route   PUT /api/auth/users/:id/username
// @desc    修改用户用户名（仅超级管理员）
// @access  Private (Superadmin only)
router.put('/users/:id/username',
  protect,
  authorize('superadmin'),
  [
    body('username')
      .trim()
      .isLength({ min: 3, max: 20 })
      .withMessage('用户名长度必须在3-20个字符之间')
  ],
  async (req, res) => {
    try {
      // 验证输入
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { username } = req.body;
      const userId = req.params.id;

      // 查找用户
      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ message: '用户不存在' });
      }

      // 检查用户名是否已被其他用户使用
      const existingUser = await User.findOne({ 
        username, 
        _id: { $ne: userId } 
      });
      
      if (existingUser) {
        return res.status(400).json({ message: '该用户名已被使用' });
      }

      // 更新用户名
      const oldUsername = user.username;
      user.username = username;
      await user.save();

      res.json({
        success: true,
        message: '用户名更新成功',
        data: {
          _id: user._id,
          username: user.username,
          oldUsername: oldUsername
        }
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '服务器错误' });
    }
  }
);

// @route   PUT /api/auth/users/:id/permissions
// @desc    修改用户页面权限（仅超级管理员）
// @access  Private (Superadmin only)
router.put('/users/:id/permissions',
  protect,
  authorize('superadmin'),
  async (req, res) => {
    try {
      const userId = req.params.id;
      const permissions = req.body;

      // 查找用户
      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ message: '用户不存在' });
      }

      // 防止修改自己的权限（避免把自己锁在外面）
      if (user._id.toString() === req.user._id.toString()) {
        return res.status(400).json({ message: '不能修改自己的权限' });
      }

      // 验证权限数据结构
      const validPermissions = ['teams', 'shops', 'decks', 'inventory', 'marketplace', 'analytics', 'messages', 'friends', 'favorites'];
      const invalidKeys = Object.keys(permissions).filter(key => !validPermissions.includes(key));
      
      if (invalidKeys.length > 0) {
        return res.status(400).json({ 
          message: `无效的权限字段: ${invalidKeys.join(', ')}`,
          validPermissions: validPermissions
        });
      }

      // 更新权限
      Object.assign(user.permissions, permissions);
      await user.save();

      res.json({
        success: true,
        message: '用户权限更新成功',
        data: {
          _id: user._id,
          username: user.username,
          permissions: user.permissions
        }
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '服务器错误' });
    }
  }
);

// @route   DELETE /api/auth/users/:id
// @desc    删除用户（仅超级管理员）
// @access  Private (Superadmin only)
router.delete('/users/:id',
  protect,
  authorize('superadmin'),
  async (req, res) => {
    try {
      const userId = req.params.id;

      // 防止删除自己
      if (userId === req.user._id.toString()) {
        return res.status(400).json({ message: '不能删除自己的账户' });
      }

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ message: '用户不存在' });
      }

      await User.findByIdAndDelete(userId);

      broadcast({ type: 'delete', resource: 'user', id: userId });
      res.json({
        success: true,
        message: '用户已删除'
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '服务器错误' });
    }
  }
);

// @route   PUT /api/auth/change-password
// @desc    修改密码
// @access  Private
router.put('/change-password',
  protect,
  [
    body('currentPassword')
      .notEmpty()
      .withMessage('请输入当前密码'),
    body('newPassword')
      .isLength({ min: 6 })
      .withMessage('新密码长度至少为6个字符')
  ],
  async (req, res) => {
    try {
      // 验证输入
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { currentPassword, newPassword } = req.body;

      // 查找用户
      const user = await User.findById(req.user._id);
      if (!user) {
        return res.status(404).json({ message: '用户不存在' });
      }

      // 验证当前密码
      const isMatch = await user.matchPassword(currentPassword);
      if (!isMatch) {
        return res.status(401).json({ message: '当前密码错误' });
      }

      // 更新密码并递增令牌版本，使此前签发的所有 JWT 立即失效
      user.password = newPassword;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();

      // 发送通知
      await sendNotification(
        user._id,
        'system',
        '🔐 密码已修改',
        '您的账户密码已成功修改。如非本人操作，请立即联系管理员。'
      );

      res.json({
        success: true,
        message: '密码修改成功'
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '服务器错误' });
    }
  }
);

module.exports = router;
