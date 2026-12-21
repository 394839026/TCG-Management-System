import { AlertTriangle, CheckCircle2, HelpCircle, Info } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

export type ConfirmVariant = 'default' | 'danger' | 'success' | 'warning'

export interface ConfirmConfig {
  title: string
  description?: string
  confirmText?: string
  cancelText?: string
  variant?: ConfirmVariant
}

interface ConfirmDialogProps extends ConfirmConfig {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  loading?: boolean
}

const VARIANT_STYLE: Record<ConfirmVariant, {
  icon: typeof Info
  iconClass: string
  iconWrap: string
  confirmClass: string
}> = {
  default: {
    icon: HelpCircle,
    iconClass: 'text-primary',
    iconWrap: 'bg-primary/10',
    confirmClass: '',
  },
  danger: {
    icon: AlertTriangle,
    iconClass: 'text-red-600',
    iconWrap: 'bg-red-500/10',
    confirmClass: 'bg-red-600 hover:bg-red-700 text-white',
  },
  success: {
    icon: CheckCircle2,
    iconClass: 'text-green-600',
    iconWrap: 'bg-green-500/10',
    confirmClass: 'bg-green-600 hover:bg-green-700 text-white',
  },
  warning: {
    icon: Info,
    iconClass: 'text-amber-600',
    iconWrap: 'bg-amber-500/10',
    confirmClass: 'bg-amber-600 hover:bg-amber-700 text-white',
  },
}

export function ConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmText = '确认',
  cancelText = '取消',
  variant = 'default',
  loading = false,
}: ConfirmDialogProps) {
  const style = VARIANT_STYLE[variant]
  const Icon = style.icon

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!loading) onOpenChange(next) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-start gap-3">
            <div className={`flex-shrink-0 w-11 h-11 rounded-full flex items-center justify-center ${style.iconWrap}`}>
              <Icon className={`w-6 h-6 ${style.iconClass}`} />
            </div>
            <div className="space-y-1.5 pt-0.5">
              <DialogTitle>{title}</DialogTitle>
              {description && <DialogDescription className="leading-relaxed">{description}</DialogDescription>}
            </div>
          </div>
        </DialogHeader>
        <DialogFooter className="pt-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            {cancelText}
          </Button>
          <Button
            className={style.confirmClass}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? '处理中...' : confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
