const secureUtils = {
  filterSensitiveFields: (data, allowedFields) => {
    const filtered = {};
    for (const [key, value] of Object.entries(data)) {
      if (allowedFields.includes(key)) {
        filtered[key] = value;
      }
    }
    return filtered;
  },

  filterBlockedFields: (data, blockedFields) => {
    const filtered = {};
    for (const [key, value] of Object.entries(data)) {
      if (!blockedFields.includes(key)) {
        filtered[key] = value;
      }
    }
    return filtered;
  },

  // email 不在此白名单：改绑邮箱属于高敏感操作，须走单独的密码+验证码流程
  USER_PROFILE_ALLOWED: ['username', 'bio', 'avatar', 'officialId', 'officialNickname', 'officialAccounts'],
  USER_SETTINGS_ALLOWED: ['theme', 'primaryColor', 'cardView'],
  USER_INVENTORY_ALLOWED: ['quantity', 'value', 'isFavorite', 'notes', 'acquisitionSource', 'acquisitionPrice', 'acquisitionDate'],
  GROUP_CHAT_ALLOWED: ['name', 'description', 'icon', 'isPublic', 'maxMembers', 'settings'],

  SENSITIVE_USER_FIELDS: ['password', 'role', 'level', 'exp', 'points', 'totalCheckIns', 'lastCheckInDate', 'createdAt', 'updatedAt']
};

// SheetJS 0.18.x 存在原型污染公告，升级路径受限时在应用层拦截危险表头。
// 表头若为 __proto__/constructor/prototype，sheet_to_json 生成的键可能污染下游对象。
const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function hasPrototypePollutionKey(worksheet) {
  if (!worksheet || typeof worksheet !== 'object') return false;
  for (const [address, cell] of Object.entries(worksheet)) {
    if (address.startsWith('!') || !cell || typeof cell !== 'object') continue;
    const raw = cell.v !== undefined && cell.v !== null ? String(cell.v) : (cell.w || '');
    if (PROTOTYPE_POLLUTION_KEYS.has(raw.trim())) return true;
  }
  return false;
}

module.exports = Object.assign(secureUtils, { hasPrototypePollutionKey });
