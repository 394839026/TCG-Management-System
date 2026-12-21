/**
 * 卡牌搜索字段映射
 * - 普通搜索：一次匹配卡名、编号、描述、关键词、标签、职业等字段
 * - 定向搜索：支持「描述:疾驰」「关键词:强攻」「费用>=3」等写法
 * - 所有正则输入均转义，避免 ReDoS / 正则注入
 */
const { escapeRegex } = require('./regex');

// 描述内的常见字段统一映射到模型字段；别名不区分大小写与中英文冒号
const FIELD_ALIASES = {
  description: ['描述', '效果', '文本', '卡面', 'desc', 'description'],
  keywords: ['关键词', '关键字', '能力', '异能', 'keyword', 'keywords'],
  itemName: ['名称', '卡名', 'name', 'itemname'],
  code: ['编号', '卡号', 'code', 'itemcode', 'itemno', 'cardnumber'],
  tags: ['标签', 'tag', 'tags'],
  profession: ['职业', 'profession'],
  cardProperty: ['类型', '属性', 'cardproperty'],
  setName: ['系列', '卡盒', 'set', 'setname']
};

// 普通搜索覆盖的字段（含卡牌描述与描述里抽取出的关键词）
const DEFAULT_SEARCH_FIELDS = [
  'itemName',
  'itemCode',
  'itemNo',
  'description',
  'keywords',
  'tags',
  'profession',
  'cardProperty',
  'setName',
  'runeCardInfo.cardNumber',
  'runeCardInfo.version'
];

const NUMERIC_ALIASES = ['费用', '消耗', 'mana', 'cost', 'manacost'];
const NUMERIC_OPS = {
  '>=': '$gte', '<=': '$lte', '>': '$gt', '<': '$lt', '=': '$eq', ':': '$eq'
};

function resolveFields(alias) {
  const key = String(alias || '').trim().toLowerCase();
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    if (aliases.some(a => a.toLowerCase() === key)) {
      return field === 'code'
        ? ['itemCode', 'itemNo', 'runeCardInfo.cardNumber']
        : [field];
    }
  }
  return [];
}

function parseCardSearch(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return { kind: 'empty', value: '' };

  // 费用类数值比较，如：费用>=3 / 消耗:2 / cost<=5
  const numeric = text.match(/^(费用|消耗|mana|cost|manaCost)\s*(>=|<=|>|<|=|:)\s*(-?\d+(?:\.\d+)?)$/i);
  if (numeric && NUMERIC_ALIASES.some(a => a.toLowerCase() === numeric[1].toLowerCase())) {
    return { kind: 'numeric', op: NUMERIC_OPS[numeric[2]], value: Number(numeric[3]) };
  }

  // 字段定向检索，如：描述:疾驰 / 关键词:强攻 / 卡名:艾琳
  const fieldMatch = text.match(/^([^:：]+)[:：]\s*(.+)$/);
  if (fieldMatch) {
    const fields = resolveFields(fieldMatch[1]);
    const value = fieldMatch[2].trim();
    if (fields.length && value) return { kind: 'field', fields, value };
  }

  return { kind: 'free', value: text };
}

function regexValue(value) {
  return { $regex: escapeRegex(value), $options: 'i' };
}

/** 生成可合并进 mongoose query 的搜索片段（只含 $or 或 $and） */
function buildSearchFragment(raw) {
  const parsed = parseCardSearch(raw);
  if (parsed.kind === 'empty') return {};

  if (parsed.kind === 'numeric') {
    return { $and: [{ manaCost: { [parsed.op]: parsed.value } }] };
  }

  const fields = parsed.kind === 'field' ? parsed.fields : DEFAULT_SEARCH_FIELDS;
  const regex = regexValue(parsed.value);
  return { $or: fields.map(field => ({ [field]: regex })) };
}

/**
 * 把搜索条件安全合并到已有 query：
 * - 没有逻辑操作符时直接挂 $or / $and（与其它普通字段天然 AND）
 * - 已有 $or/$and 时收进 $and，避免覆盖游戏类型、库存过滤等条件
 */
function applyCardSearch(query, raw) {
  const fragment = buildSearchFragment(raw);
  if (!fragment.$or && !fragment.$and) return query;

  if (query.$or || query.$and) {
    const parts = [];
    if (query.$or) { parts.push({ $or: query.$or }); delete query.$or; }
    if (query.$and) { parts.push(...query.$and); delete query.$and; }
    if (fragment.$or) parts.push({ $or: fragment.$or });
    else parts.push(...fragment.$and);
    query.$and = parts;
  } else if (fragment.$or) {
    query.$or = fragment.$or;
  } else {
    query.$and = fragment.$and;
  }
  return query;
}

function getFieldValue(obj, path) {
  return String(path).split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

/** 供卡池等内存过滤场景使用，与数据库查询保持同一套字段映射 */
function matchesCardSearch(card, raw) {
  const parsed = parseCardSearch(raw);
  if (parsed.kind === 'empty') return true;

  if (parsed.kind === 'numeric') {
    const cost = Number(getFieldValue(card, 'manaCost') || 0);
    const target = parsed.value;
    switch (parsed.op) {
      case '$gte': return cost >= target;
      case '$lte': return cost <= target;
      case '$gt': return cost > target;
      case '$lt': return cost < target;
      default: return cost === target;
    }
  }

  const fields = parsed.kind === 'field' ? parsed.fields : DEFAULT_SEARCH_FIELDS;
  const needle = parsed.value.toLowerCase();
  return fields.some(field => {
    const value = getFieldValue(card, field);
    if (value == null) return false;
    if (Array.isArray(value)) return value.some(v => String(v).toLowerCase().includes(needle));
    return String(value).toLowerCase().includes(needle);
  });
}

/**
 * 费用档位筛选片段：0-6 / 7+ / 未标注，多选取并集。
 * 返回 null 表示无有效档位调用方应忽略该筛选。
 */
function buildManaCostBucketQuery(raw) {
  if (!raw || raw === 'all') return null;
  const buckets = [];
  String(raw).split(',').filter(Boolean).forEach((value) => {
    if (value === 'unspecified') {
      buckets.push({ $or: [{ manaCost: { $exists: false } }, { manaCost: null }] });
      return;
    }
    if (value === '7+') {
      buckets.push({ manaCost: { $gte: 7 } });
      return;
    }
    const cost = Number(value);
    if (Number.isFinite(cost) && cost >= 0 && cost < 7) {
      buckets.push({ manaCost: { $gte: cost, $lt: cost + 1 } });
    }
  });
  return buckets.length ? { $or: buckets } : null;
}

module.exports = {
  FIELD_ALIASES,
  DEFAULT_SEARCH_FIELDS,
  parseCardSearch,
  buildSearchFragment,
  applyCardSearch,
  matchesCardSearch,
  buildManaCostBucketQuery
};
