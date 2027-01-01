// 每日签到重置时刻（北京时间 0:00:00）的前端计算与倒计时工具
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

/** 北京时间日历日键 YYYY-MM-DD */
export function beijingDayKey(now = new Date()): string {
  const shifted = new Date(now.getTime() + BEIJING_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

/** 下一个北京时间 0:00:00 的时间戳（毫秒） */
export function nextBeijingMidnight(now = new Date()): number {
  const shifted = new Date(now.getTime() + BEIJING_OFFSET_MS);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) - BEIJING_OFFSET_MS;
}

/** 签到重置时间戳：优先使用服务端下发的时刻，避免客户端时钟偏差 */
export function checkInResetTime(resetAt?: string | null): number {
  if (resetAt) {
    const parsed = new Date(resetAt).getTime();
    if (!Number.isNaN(parsed)) return parsed;
  }
  return nextBeijingMidnight();
}

/** 将剩余毫秒格式化为 HH:MM:SS */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
}
