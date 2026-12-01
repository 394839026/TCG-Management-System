// 前端功能开关：与后端 FEATURE_GACHA_ENABLED 配套使用
const isEnabled = (value?: string) =>
  !['false', '0', 'off', 'no'].includes(String(value ?? 'true').toLowerCase())

export const featureFlags = {
  gacha: isEnabled(import.meta.env.VITE_FEATURE_GACHA_ENABLED),
}
