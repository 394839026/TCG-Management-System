// 北京时间（Asia/Shanghai，UTC+8）日历日工具：每日签到与每日经验统一在北京时间 0:00:00 重置，
// 不依赖运行环境的系统时区，并兼容历史 toDateString() 格式（如 "Sat Jan 02 2027"）。
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

function beijingParts(date = new Date()) {
  const shifted = new Date(date.getTime() + BEIJING_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/** 北京时间日历日键，格式 YYYY-MM-DD */
function beijingDayKey(date = new Date()) {
  const { year, month, day } = beijingParts(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** 将历史 toDateString() 或 YYYY-MM-DD 统一归一化为北京时间日历日键 */
function normalizeDayKey(value) {
  if (!value) return '';
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 北京时间当日 00:00:00 对应的 Date 对象（用于每日周期起点） */
function beijingDayStart(date = new Date()) {
  const { year, month, day } = beijingParts(date);
  return new Date(Date.UTC(year, month - 1, day) - BEIJING_OFFSET_MS);
}

/** 距下一个北京时间 0:00:00 的毫秒数 */
function msUntilBeijingMidnight(date = new Date()) {
  const { year, month, day } = beijingParts(date);
  const nextMidnight = Date.UTC(year, month - 1, day + 1) - BEIJING_OFFSET_MS;
  return Math.max(0, nextMidnight - date.getTime());
}

module.exports = {
  beijingDayKey,
  normalizeDayKey,
  beijingDayStart,
  msUntilBeijingMidnight,
};
