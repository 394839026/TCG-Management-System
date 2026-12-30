const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { serializeGroupChat } = require('../routes/groupChats');

test('serializeGroupChat 在 creator 被删除(populate 为 null)时提供兜底对象', () => {
  const conv = {
    _id: new mongoose.Types.ObjectId(),
    type: 'group',
    groupType: 'custom',
    creator: null,
    participants: [],
    lastMessage: null,
  };
  const result = serializeGroupChat(conv);
  assert.equal(result.creator.username, '未知用户');
  assert.equal(result.creator._id, null);
  assert.equal(result.type, 'custom');
});

test('serializeGroupChat 保留已 populate 的 creator 信息', () => {
  const creatorId = new mongoose.Types.ObjectId();
  const conv = {
    _id: new mongoose.Types.ObjectId(),
    creator: { _id: creatorId, username: 'alice', avatar: '' },
    participants: [{ user: { _id: creatorId, username: 'alice' }, role: 'admin' }],
    lastMessage: null,
  };
  const result = serializeGroupChat(conv);
  assert.equal(result.creator.username, 'alice');
  assert.equal(result.members.length, 1);
  assert.equal(result.members[0].user.username, 'alice');
});

test('serializeGroupChat 兼容未 populate 的 ObjectId creator', () => {
  const creatorId = new mongoose.Types.ObjectId();
  const conv = {
    _id: new mongoose.Types.ObjectId(),
    creator: creatorId,
    participants: [],
    lastMessage: null,
  };
  const result = serializeGroupChat(conv);
  assert.equal(String(result.creator), String(creatorId));
});
