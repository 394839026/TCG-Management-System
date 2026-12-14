/**
 * 存量群聊迁移：旧 GroupChat（内嵌 messages）→ 新 Conversation + Message + ConversationState
 *
 * 设计要点：
 *  - 复用原 GroupChat 的 _id 作为 Conversation._id，Order.groupChat / Team.groupChat 引用不变，前端零改动
 *  - 幂等：用 groupchat_migrations 集合记录已迁移 ID，重复运行只处理新增数据
 *  - 默认 dry-run（只统计），加 --run 才真正写入；加 --cleanup 才删除旧 GroupChat 文档
 *  - 完整保留 creator / participants / groupType / level / settings / team / expiresAt / 时间戳
 *
 * 用法：
 *   node scripts/migrate-groupchats.js            # 预览
 *   node scripts/migrate-groupchats.js --run       # 执行迁移（保留旧数据）
 *   node scripts/migrate-groupchats.js --run --cleanup  # 执行并删除已迁移的旧文档
 */
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { GroupChat } = require('../models/GroupChat');
const { Conversation } = require('../models/Conversation');
const Message = require('../models/Message');
const ConversationState = require('../models/ConversationState');

const RUN = process.argv.includes('--run');
const CLEANUP = process.argv.includes('--cleanup');

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('缺少 MONGODB_URI');
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`模式: ${RUN ? '执行' : '预览(dry-run)'}${CLEANUP ? ' + 清理旧数据' : ''}`);

  const migratedCol = mongoose.connection.db.collection('groupchat_migrations');
  const migratedIds = new Set((await migratedCol.find({}).toArray()).map(d => d._id.toString()));

  const oldGroups = await GroupChat.find({}).lean();
  console.log(`旧 GroupChat 文档: ${oldGroups.length}，已迁移: ${migratedIds.size}`);

  let newCount = 0, skipCount = 0, msgCount = 0, errCount = 0;

  for (const g of oldGroups) {
    const gid = g._id.toString();
    if (migratedIds.has(gid) || await Conversation.exists({ _id: g._id })) {
      skipCount++;
      continue;
    }
    try {
      // 1) 会话本体（复用 _id）；字段与 groupChats.js 的 serializeGroupChat 契约一致
      const participants = (g.members || []).map(m => ({
        user: m.user,
        role: m.role || 'member',
        joinedAt: m.joinedAt || g.createdAt || new Date(),
        muted: !!m.muted
      }));
      // 若成员为空，至少保留创建者，避免出现无人可见的孤儿会话
      if (!participants.length && g.creator) {
        participants.push({ user: g.creator, role: 'owner', joinedAt: g.createdAt || new Date() });
      }

      const messages = [...(g.messages || [])].sort(
        (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
      );
      const lastSeq = messages.length;
      const lastRaw = messages[messages.length - 1];
      const lastMessage = lastRaw ? {
        seq: lastSeq,
        sender: lastRaw.sender,
        content: lastRaw.content,
        type: 'text',
        createdAt: lastRaw.createdAt || g.updatedAt || new Date()
      } : null;

      if (RUN) {
        await Conversation.create({
          _id: g._id,
          type: 'group',
          groupType: g.type || 'custom',
          name: g.name,
          description: g.description || '',
          icon: g.icon || '',
          creator: g.creator,
          participants,
          level: g.level || 1,
          settings: g.settings || {},
          isPublic: !!g.isPublic,
          maxMembers: g.maxMembers || 100,
          expiresAt: g.expiresAt || undefined,
          team: g.team || undefined,
          lastSeq,
          lastMessage,
          createdAt: g.createdAt || new Date(),
          updatedAt: g.updatedAt || new Date()
        });

        // 2) 消息：内嵌数组 → 独立文档，seq 从 1 递增
        if (messages.length) {
          await Message.insertMany(messages.map((m, i) => ({
            conversation: g._id,
            seq: i + 1,
            sender: m.sender,
            content: m.content,
            type: 'text',
            createdAt: m.createdAt || new Date()
          })), { ordered: true });
          msgCount += messages.length;
        }

        // 3) 已读位点：每个用户在 readBy 里出现的最大 seq
        const readMax = new Map();
        messages.forEach((m, i) => {
          const seq = i + 1;
          for (const uid of (m.readBy || [])) {
            const k = uid.toString();
            if (!readMax.has(k) || readMax.get(k) < seq) readMax.set(k, seq);
          }
        });
        const states = participants.map(p => {
          const k = p.user.toString();
          const lastReadSeq = readMax.get(k) || 0;
          return {
            updateOne: {
              filter: { conversation: g._id, user: p.user },
              update: { $set: { lastReadSeq, unreadCount: lastSeq - lastReadSeq, joinedAt: p.joinedAt || new Date() } },
              upsert: true
            }
          };
        });
        if (states.length) await ConversationState.bulkWrite(states);

        // 4) 记录迁移完成（幂等标记）
        await migratedCol.updateOne({ _id: g._id }, { $set: { migratedAt: new Date(), messageCount: lastSeq } }, { upsert: true });
      }
      newCount++;
      console.log(`  ${RUN ? '已迁移' : '待迁移'}: ${g.name || gid} (${gid}), 消息 ${lastSeq} 条`);
    } catch (err) {
      errCount++;
      console.error(`  迁移失败 ${gid}:`, err.message);
    }
  }

  // 5) 可选清理：仅删除已成功迁移且已记录的旧文档
  let cleaned = 0;
  if (RUN && CLEANUP) {
    for (const gid of migratedIds) {
      await GroupChat.findByIdAndDelete(gid);
      cleaned++;
    }
    console.log(`已删除 ${cleaned} 个旧 GroupChat 文档`);
  }

  console.log(`\n汇总: 新迁移 ${newCount}, 跳过 ${skipCount}, 迁移消息 ${msgCount}, 失败 ${errCount}`);
  if (!RUN) console.log('这是预览。确认无误后加 --run 执行。');
  await mongoose.disconnect();
  if (errCount) process.exitCode = 1;
}

main().catch(error => {
  console.error('迁移失败:', error);
  process.exit(1);
});
