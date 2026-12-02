/**
 * 分页参数解析：防止负数/非数字导致 Mongoose skip 为负而抛 500
 * 返回 { page, limit, skip }，均为安全正整数
 */
function parsePagination(query = {}, defaultLimit = 20, maxLimit = 100) {
  const rawPage = parseInt(query.page, 10);
  const rawLimit = parseInt(query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(rawLimit, maxLimit)
    : defaultLimit;
  return { page, limit, skip: (page - 1) * limit };
}

module.exports = { parsePagination };
