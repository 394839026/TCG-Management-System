const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { Conversation } = require('../models/Conversation');
const Message = require('../models/Message');
const ConversationState = require('../models/ConversationState');
const chatService = require('../services/chatService');

const oid = () => new mongoose.Types.ObjectId();
let connected = false;

before(async () => {
  if (!process.env.MONGODB_URI) return;
  await mongoose.connect(process.env.MONGODB_URI);
  connected = true;
});

after(async () => {
  if (connected) await mongoose.disconnect();
});

test('Conversation 群聊字段与业务判断完整', () => {
  const owner = oid();
  const conv = new Conversation({
    type: 'group', name: 'ORD-test', groupType: 'team', level: 3,
    creator: owner, team: oid(), expiresAt: new Date(Date.now() + 1000),
    participants: [
      { user: owner, role: 'owner' },
      { user: oid(), role: 'member', muted: true }
    ]
  });
  assert.equal(Conversation.isAdmin(conv, owner), true);
  assert.equal(Conversation.isMember(conv, owner), true);
  assert.equal(Conversation.isMuted(conv, conv.participants[1].user), true);
  assert.equal(conv.level, 3);
  assert.ok(conv.expiresAt);
});

test('模型唯一索引定义正确', () => {
  const msgIdx = Message.schema.indexes().find(i => i[0].conversation === 1 && i[0].seq === -1);
  assert.ok(msgIdx && msgIdx[1].unique === true);
  const stateIdx = ConversationState.schema.indexes().find(i => i[0].conversation === 1 && i[0].user === 1);
  assert.ok(stateIdx && stateIdx[1].unique === true);
});

test('sendMessage 并发安全：seq 不重复且连续', async () => {
  if (!connected) return;
  const me = oid(), other = oid();
  const conv = await Conversation.create({
    type: 'private', participants: [{ user: me }, { user: other }]
  });
  try {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => chatService.sendMessage(conv._id, me, `msg-${i}`))
    );
    const seqs = results.map(r => r.seq).sort((a, b) => a - b);
    assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7, 8]);
    const cnt = await Message.countDocuments({ conversation: conv._id });
    assert.equal(cnt, 8);
  } finally {
    await chatService.deleteConversation(conv._id);
  }
});

test('已读位点：markRead 后未读清零，位点推进', async () => {
  if (!connected) return;
  const me = oid(), other = oid();
  const conv = await Conversation.create({
    type: 'private', participants: [{ user: me }, { user: other }]
  });
  try {
    await chatService.sendMessage(conv._id, other, 'hello');
    await chatService.sendMessage(conv._id, other, 'world');
    const before = await chatService.getUnreadCount(conv._id, me);
    assert.equal(before, 2);
    const r = await chatService.markRead(conv._id, me);
    assert.equal(r.unreadCount, 0);
    assert.equal(r.lastReadSeq, 2);
    const after = await chatService.getUnreadCount(conv._id, me);
    assert.equal(after, 0);
  } finally {
    await chatService.deleteConversation(conv._id);
  }
});

test('游标分页：beforeSeq 正确切分，不依赖 skip', async () => {
  if (!connected) return;
  const me = oid(), other = oid();
  const conv = await Conversation.create({
    type: 'private', participants: [{ user: me }, { user: other }]
  });
  try {
    for (let i = 1; i <= 6; i++) await chatService.sendMessage(conv._id, me, `m${i}`);
    const page2 = await chatService.getMessages(conv._id, { beforeSeq: 5, limit: 3 });
    assert.deepEqual(page2.map(m => m.seq), [2, 3, 4]);
    const since = await chatService.getMessagesSince(conv._id, 4);
    assert.deepEqual(since.map(m => m.seq), [5, 6]);
  } finally {
    await chatService.deleteConversation(conv._id);
  }
});
