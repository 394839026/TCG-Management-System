const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const InventoryItem = require('../models/Inventory');
const TradeListing = require('../models/TradeListing');
const User = require('../models/User');
const { Conversation: GroupChat } = require('../models/Conversation');
const Order = require('../models/Order');
const Deck = require('../models/Deck');
const Bounty = require('../models/Bounty');
const Team = require('../models/Team');
const Shop = require('../models/Shop');
const { escapeCsvCell } = require('../utils/csv');
const UserInventory = require('../models/UserInventory');
const TradeMessage = require('../models/TradeMessage');
const Friendship = require('../models/Friendship');
const FavoriteListing = require('../models/FavoriteListing');
const PlatformStoreRedemption = require('../models/PlatformStoreRedemption');
const queryCache = require('../services/queryCache');

// @route   GET /api/analytics/platform-overview
// @desc    平台全业务数据总览（群聊/订单/交易/悬赏/战队/店铺等）
// @access  Private (admin/superadmin)
router.get('/platform-overview', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const cacheKey = `analytics:platform-overview:${req.user.role || 'unknown'}`;
    const payload = await queryCache.getOrSet(cacheKey, 45000, async () => {
      const now = new Date();
      const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

      // 各集合互不依赖，并发执行聚合/计数
      const [
        [chatOverall], chatByLevel, chatRecent,
        [orderOverall], orderByStatus, orderRecent,
        [tradeOverall], tradeByType, tradeByStatus,
        [bountyOverall], bountyByType,
        [teamOverall], [shopOverall],
        [deckOverall], [inventoryOverall],
        tradeMessages, friendships, favorites, [redemptionOverall]
      ] = await Promise.all([
        // 新范式：群聊仅统计 type:'group'；成员数取 participants，消息数取冗余 lastSeq
        GroupChat.aggregate([
          { $match: { type: 'group' } },
          { $group: { _id: null, total: { $sum: 1 }, totalMembers: { $sum: { $size: '$participants' } }, totalMessages: { $sum: { $ifNull: ['$lastSeq', 0] } } } }
        ]),
        GroupChat.aggregate([
          { $match: { type: 'group' } },
          { $group: { _id: '$level', count: { $sum: 1 } } }, { $sort: { _id: 1 } }
        ]),
        GroupChat.countDocuments({ type: 'group', createdAt: { $gte: monthAgo } }),
        Order.aggregate([
          { $group: { _id: null, total: { $sum: 1 }, totalAmount: { $sum: '$totalAmount' } } }
        ]),
        Order.aggregate([
          { $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { count: -1 } }
        ]),
        Order.countDocuments({ createdAt: { $gte: monthAgo } }),
        TradeListing.aggregate([
          { $group: { _id: null, total: { $sum: 1 }, totalViews: { $sum: '$views' } } }
        ]),
        TradeListing.aggregate([
          { $group: { _id: '$type', count: { $sum: 1 } } }, { $sort: { count: -1 } }
        ]),
        TradeListing.aggregate([
          { $group: { _id: '$status', count: { $sum: 1 } } }
        ]),
        Bounty.aggregate([
          { $group: { _id: null, total: { $sum: 1 }, totalEscrow: { $sum: '$escrow.amount' } } }
        ]),
        Bounty.aggregate([
          { $group: { _id: '$type', count: { $sum: 1 } } }
        ]),
        Team.aggregate([
          { $group: { _id: null, total: { $sum: 1 }, totalMembers: { $sum: { $size: '$members' } }, totalPoints: { $sum: '$currentPoints' } } }
        ]),
        Shop.aggregate([
          { $group: { _id: null, total: { $sum: 1 }, totalEmployees: { $sum: { $size: '$employees' } } } }
        ]),
        Deck.aggregate([
          { $group: { _id: null, total: { $sum: 1 }, public: { $sum: { $cond: ['$isPublic', 1, 0] } } } }
        ]),
        UserInventory.aggregate([
          { $group: { _id: null, total: { $sum: 1 }, totalQuantity: { $sum: '$quantity' }, totalValue: { $sum: { $multiply: ['$quantity', '$value'] } } } }
        ]),
        TradeMessage.countDocuments({}),
        Friendship.countDocuments({}),
        FavoriteListing.countDocuments({}),
        PlatformStoreRedemption.aggregate([
          { $group: { _id: null, total: { $sum: 1 } } }
        ])
      ]);

      return {
        success: true,
        data: {
          chats: { overall: chatOverall || { total: 0, totalMembers: 0, totalMessages: 0 }, byLevel: chatByLevel, recent: chatRecent },
          orders: { overall: orderOverall || { total: 0, totalAmount: 0 }, byStatus: orderByStatus, recent: orderRecent },
          trades: { overall: tradeOverall || { total: 0, totalViews: 0 }, byType: tradeByType, byStatus: tradeByStatus },
          bounties: { overall: bountyOverall || { total: 0, totalEscrow: 0 }, byType: bountyByType },
          teams: teamOverall || { total: 0, totalMembers: 0, totalPoints: 0 },
          shops: shopOverall || { total: 0, totalEmployees: 0 },
          decks: deckOverall || { total: 0, public: 0 },
          inventory: inventoryOverall || { total: 0, totalQuantity: 0, totalValue: 0 },
          misc: { tradeMessages, friendships, favorites, redemptions: redemptionOverall?.total || 0 }
        }
      };
    });

    res.json(payload);
  } catch (error) {
    console.error('平台业务数据总览错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/analytics/platform-users
// @desc    平台用户数据分析（面向管理员，统计全平台用户而非个人卡牌）
// @access  Private (admin/superadmin)
router.get('/platform-users', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const cacheKey = `analytics:platform-users:${req.user.role || 'unknown'}`;
    const payload = await queryCache.getOrSet(cacheKey, 45000, async () => {
      const now = new Date();
      const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

      const [
        [overall], byRole, byUserType, byLevelRange, registrationTrend,
        activeDay, activeWeek, activeMonth
      ] = await Promise.all([
        User.aggregate([
          {
            $group: {
              _id: null,
              totalUsers: { $sum: 1 },
              totalPoints: { $sum: '$points' },
              totalCoins: { $sum: '$coins' },
              avgLevel: { $avg: '$level' },
              totalCheckIns: { $sum: '$totalCheckIns' }
            }
          }
        ]),
        User.aggregate([
          { $group: { _id: '$role', count: { $sum: 1 } } },
          { $sort: { count: -1 } }
        ]),
        User.aggregate([
          { $group: { _id: '$userType', count: { $sum: 1 } } },
          { $sort: { count: -1 } }
        ]),
        // 等级分段：1-10 / 11-30 / 31-60 / 61-100
        User.aggregate([
          {
            $project: {
              range: {
                $switch: {
                  branches: [
                    { case: { $lte: ['$level', 10] }, then: '1-10' },
                    { case: { $lte: ['$level', 30] }, then: '11-30' },
                    { case: { $lte: ['$level', 60] }, then: '31-60' }
                  ],
                  default: '61-100'
                }
              }
            }
          },
          { $group: { _id: '$range', count: { $sum: 1 } } },
          { $sort: { _id: 1 } }
        ]),
        // 近6个月注册趋势
        User.aggregate([
          { $match: { createdAt: { $gte: sixMonthsAgo } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
              count: { $sum: 1 }
            }
          },
          { $sort: { _id: 1 } }
        ]),
        User.countDocuments({ lastLogin: { $gte: dayAgo } }),
        User.countDocuments({ lastLogin: { $gte: weekAgo } }),
        User.countDocuments({ lastLogin: { $gte: monthAgo } })
      ]);

      return {
        success: true,
        data: {
          overall: overall || {
            totalUsers: 0, totalPoints: 0, totalCoins: 0, avgLevel: 0, totalCheckIns: 0
          },
          byRole,
          byUserType,
          byLevelRange,
          registrationTrend,
          activity: { day: activeDay, week: activeWeek, month: activeMonth }
        }
      };
    });

    res.json(payload);
  } catch (error) {
    console.error('平台用户分析错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/analytics/inventory
// @desc    库存分析报告
// @access  Private
router.get('/inventory', protect, async (req, res) => {
  try {
    const userId = req.user._id;

    const [rarityStats, typeStats, overallStats] = await Promise.all([
      // 按稀有度统计
      InventoryItem.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: '$rarity',
            count: { $sum: 1 },
            totalQuantity: { $sum: '$quantity' },
            totalValue: { $sum: { $multiply: ['$quantity', '$value'] } }
          }
        },
        { $sort: { totalValue: -1 } }
      ]),
      // 按类型统计
      InventoryItem.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: '$itemType',
            count: { $sum: 1 },
            totalQuantity: { $sum: '$quantity' },
            totalValue: { $sum: { $multiply: ['$quantity', '$value'] } }
          }
        },
        { $sort: { totalValue: -1 } }
      ]),
      // 总体统计
      InventoryItem.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: null,
            totalItems: { $sum: 1 },
            totalQuantity: { $sum: '$quantity' },
            totalValue: { $sum: { $multiply: ['$quantity', '$value'] } },
            avgValue: { $avg: '$value' }
          }
        }
      ])
    ]);

    res.json({
      success: true,
      data: {
        overall: overallStats[0] || { totalItems: 0, totalQuantity: 0, totalValue: 0, avgValue: 0 },
        byRarity: rarityStats,
        byType: typeStats
      }
    });
  } catch (error) {
    console.error('库存分析错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/analytics/value-trend
// @desc    价值趋势图表数据
// @access  Private
router.get('/value-trend', protect, async (req, res) => {
  try {
    const userId = req.user._id;
    const period = req.query.period || 'month'; // day, week, month, year

    let groupByFormat;
    switch (period) {
      case 'day':
        groupByFormat = '%Y-%m-%d';
        break;
      case 'week':
        groupByFormat = '%Y-W%V';
        break;
      case 'year':
        groupByFormat = '%Y-%m';
        break;
      default:
        groupByFormat = '%Y-%m-%d';
    }

    const trendData = await InventoryItem.aggregate([
      { $match: { userId } },
      {
        $group: {
          _id: {
            $dateToString: { format: groupByFormat, date: '$createdAt' }
          },
          totalValue: { $sum: { $multiply: ['$quantity', '$value'] } },
          itemCount: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.json({
      success: true,
      data: trendData
    });
  } catch (error) {
    console.error('价值趋势错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/analytics/spending
// @desc    支出统计
// @access  Private
router.get('/spending', protect, async (req, res) => {
  try {
    const userId = req.user._id;

    const [spendingStats, monthlySpending] = await Promise.all([
      InventoryItem.aggregate([
        { $match: { userId, acquisitionPrice: { $gt: 0 } } },
        {
          $group: {
            _id: null,
            totalSpent: { $sum: { $multiply: ['$quantity', '$acquisitionPrice'] } },
            avgPurchasePrice: { $avg: '$acquisitionPrice' },
            purchaseCount: { $sum: 1 }
          }
        }
      ]),
      // 按月份统计
      InventoryItem.aggregate([
        { $match: { userId, acquisitionPrice: { $gt: 0 } } },
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m', date: '$acquisitionDate' }
            },
            totalSpent: { $sum: { $multiply: ['$quantity', '$acquisitionPrice'] } },
            itemCount: { $sum: 1 }
          }
        },
        { $sort: { _id: -1 } }
      ])
    ]);

    res.json({
      success: true,
      data: {
        overall: spendingStats[0] || { totalSpent: 0, avgPurchasePrice: 0, purchaseCount: 0 },
        monthly: monthlySpending
      }
    });
  } catch (error) {
    console.error('支出统计错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/analytics/trades
// @desc    交易统计分析
// @access  Private
router.get('/trades', protect, async (req, res) => {
  try {
    const userId = req.user._id;

    // 我发布的交易
    const myListings = await TradeListing.find({ seller: userId }).lean();
    
    const tradeStats = {
      totalListings: myListings.length,
      activeListings: myListings.filter(l => l.status === 'active').length,
      completedListings: myListings.filter(l => l.status === 'completed').length,
      cancelledListings: myListings.filter(l => l.status === 'cancelled').length,
      totalViews: myListings.reduce((sum, l) => sum + l.views, 0),
      totalInterested: myListings.reduce((sum, l) => sum + l.interestedUsers.length, 0)
    };

    // 按类型统计
    const byType = {
      sell: myListings.filter(l => l.type === 'sell').length,
      buy: myListings.filter(l => l.type === 'buy').length,
      trade: myListings.filter(l => l.type === 'trade').length
    };

    res.json({
      success: true,
      data: {
        stats: tradeStats,
        byType
      }
    });
  } catch (error) {
    console.error('交易分析错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/analytics/export
// @desc    导出分析报告(CSV/JSON)
// @access  Private
router.post('/export', protect, async (req, res) => {
  try {
    const { type, format } = req.body; // type: inventory/spending/trades, format: csv/json

    let data;
    let filename;

    switch (type) {
      case 'inventory':
        data = await InventoryItem.find({ userId: req.user._id })
          .select('-__v');
        filename = 'inventory_report';
        break;
      case 'spending':
        data = await InventoryItem.find({ 
          userId: req.user._id,
          acquisitionPrice: { $gt: 0 }
        }).select('-__v');
        filename = 'spending_report';
        break;
      case 'trades':
        const TradeListing = require('../models/TradeListing');
        data = await TradeListing.find({ seller: req.user._id })
          .populate('items.item')
          .select('-__v');
        filename = 'trades_report';
        break;
      default:
        return res.status(400).json({ message: '无效的报表类型' });
    }

    if (format === 'csv') {
      // 简单的CSV转换
      if (data.length === 0) {
        return res.status(404).json({ message: '没有数据可导出' });
      }

      // 导出内容包含用户可控字段，统一做 CSV 转义与公式注入防护（= + - @ 前缀）。
      const headers = Object.keys(data[0].toObject()).map(escapeCsvCell).join(',');
      const rows = data.map(item =>
        Object.values(item.toObject()).map(escapeCsvCell).join(',')
      ).join('\n');

      const csv = `${headers}\n${rows}`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename=${filename}.csv`);
      res.send(csv);
    } else {
      // JSON格式
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename=${filename}.json`);
      res.json(data);
    }
  } catch (error) {
    console.error('导出报告错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
