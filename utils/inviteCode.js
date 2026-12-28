const crypto = require('crypto');

// 去掉易混淆的 0/O/1/I，32 个字符刚好整除 256，取模无偏
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 生成邀请码：INV-XXXX-XXXX-XXXX */
function generateInviteCode() {
  const bytes = crypto.randomBytes(12);
  let body = '';
  for (let i = 0; i < 12; i++) {
    body += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `INV-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

/** 统一用户输入格式：转大写、去除分隔符，并还原为标准 INV-XXXX-XXXX-XXXX 形式 */
function normalizeInviteCode(input) {
  if (typeof input !== 'string') return '';
  const cleaned = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^INV[A-HJ-NP-Z2-9]{12}$/.test(cleaned)) {
    return `INV-${cleaned.slice(3, 7)}-${cleaned.slice(7, 11)}-${cleaned.slice(11, 15)}`;
  }
  return cleaned;
}

module.exports = { generateInviteCode, normalizeInviteCode };
