/**
 * 店铺营业日的统一格式化工具。
 * 数据沿用 Shop.businessHours.workdays（monday..sunday 数组），
 * 休息日由该数组的补集推导，不新增数据库字段。
 */

export const SHOP_WEEKDAYS = [
  { key: 'monday', label: '周一' },
  { key: 'tuesday', label: '周二' },
  { key: 'wednesday', label: '周三' },
  { key: 'thursday', label: '周四' },
  { key: 'friday', label: '周五' },
  { key: 'saturday', label: '周六' },
  { key: 'sunday', label: '周日' },
] as const

export type ShopWeekday = (typeof SHOP_WEEKDAYS)[number]['key']

export const ALL_SHOP_WEEKDAYS: ShopWeekday[] = SHOP_WEEKDAYS.map(day => day.key)

/** 按周一→周日顺序去重并压缩连续区间：周一至周五、周日 */
function compressWeekdayLabels(keys: string[]): string {
  const indices = Array.from(
    new Set(keys.map(key => SHOP_WEEKDAYS.findIndex(day => day.key === key)))
  )
    .filter(index => index >= 0)
    .sort((a, b) => a - b)

  if (!indices.length) return ''

  const parts: string[] = []
  let start = indices[0]
  let prev = indices[0]

  for (let i = 1; i <= indices.length; i++) {
    const current = i < indices.length ? indices[i] : -99
    if (current !== prev + 1) {
      if (prev - start >= 2) {
        parts.push(`${SHOP_WEEKDAYS[start].label}至${SHOP_WEEKDAYS[prev].label}`)
      } else {
        for (let j = start; j <= prev; j++) parts.push(SHOP_WEEKDAYS[j].label)
      }
      start = current
    }
    prev = current
  }

  return parts.join('、')
}

/** 营业日文案；未设置时返回空字符串（兼容旧数据，不臆测营业日） */
export function formatShopWorkdays(workdays?: string[] | null): string {
  if (!workdays?.length) return ''
  return compressWeekdayLabels(workdays)
}

/** 休息日文案，如「周二休息」「周二至周三休息」；全周营业或未设置时返回空 */
export function formatShopRestDays(workdays?: string[] | null): string {
  if (!workdays?.length) return ''
  const rest = ALL_SHOP_WEEKDAYS.filter(day => !workdays.includes(day))
  if (!rest.length) return ''
  return `${compressWeekdayLabels(rest)}休息`
}

/** 营业日 + 休息日合并展示，如「周一至周六 · 周日休息」 */
export function formatShopSchedule(workdays?: string[] | null): string {
  const work = formatShopWorkdays(workdays)
  if (!work) return ''
  const rest = formatShopRestDays(workdays)
  return rest ? `${work} · ${rest}` : work
}
