/**
 * 分页参数解析：防止负数/非数字导致 Mongoose skip 为负而抛 500
 * 返回 { page, limit, skip }，均为安全正整数
 */
const ABSOLUTE_MAX_LIMIT = 1000;
const CURSOR_MAX_LIMIT = 200;

function toPositiveInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePagination(query = {}, defaultLimit = 20, maxLimit = 100) {
  const safeQuery = query || {};
  const safeMaxLimit = Math.min(
    ABSOLUTE_MAX_LIMIT,
    toPositiveInt(maxLimit, 100)
  );
  const safeDefaultLimit = Math.min(
    safeMaxLimit,
    toPositiveInt(defaultLimit, Math.min(20, safeMaxLimit))
  );
  const page = toPositiveInt(safeQuery.page, 1);
  const limit = Math.min(safeMaxLimit, toPositiveInt(safeQuery.limit, safeDefaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

/**
 * 游标分页参数：cursor 仅接受 24 位 ObjectId 或安全短字符串，limit 上限 200
 * 返回 { cursor, limit }；cursor 为 null 表示从头开始
 */
function parseCursor(query = {}, defaultLimit = 20) {
  const safeQuery = query || {};
  const limit = Math.min(
    CURSOR_MAX_LIMIT,
    toPositiveInt(safeQuery.limit, toPositiveInt(defaultLimit, 20))
  );
  const rawCursor = typeof safeQuery.cursor === 'string' ? safeQuery.cursor.trim() : '';
  const isValid = /^[a-f\d]{24}$/i.test(rawCursor) || /^[A-Za-z0-9_-]{1,128}$/.test(rawCursor);
  return { cursor: isValid ? rawCursor : null, limit };
}

module.exports = { parsePagination, parseCursor, ABSOLUTE_MAX_LIMIT, CURSOR_MAX_LIMIT };
