import { Button } from '@/components/ui/button'
import { ALL_SHOP_WEEKDAYS, formatShopSchedule, SHOP_WEEKDAYS, type ShopWeekday } from '@/lib/shopHours'

interface WeekdaySelectorProps {
  /** 已选营业日（monday..sunday） */
  value: string[]
  onChange: (workdays: string[]) => void
}

/** 店铺营业日 / 休息日多选控件；输出始终按周一→周日排序 */
export function WeekdaySelector({ value, onChange }: WeekdaySelectorProps) {
  const selected = ALL_SHOP_WEEKDAYS.filter(day => value.includes(day))
  const schedule = formatShopSchedule(selected)

  const toggle = (key: ShopWeekday) => {
    const next = selected.includes(key)
      ? selected.filter(day => day !== key)
      : ALL_SHOP_WEEKDAYS.filter(day => selected.includes(day) || day === key)
    onChange(next)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {SHOP_WEEKDAYS.map(({ key, label }) => {
          const active = selected.includes(key)
          return (
            <Button
              key={key}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => toggle(key)}
              className={active ? 'border-primary bg-primary/10 text-primary' : 'text-muted-foreground'}
            >
              {label}
            </Button>
          )
        })}
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange([...ALL_SHOP_WEEKDAYS])}>
          全周营业
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {schedule ? `营业日：${schedule}` : '未设置营业日（不显示星期规则）'}
      </p>
    </div>
  )
}
