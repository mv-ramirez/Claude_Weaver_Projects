import clsx from 'clsx'
import { CheckCircle, AlertTriangle, XCircle, Info, X, ArrowRight } from 'lucide-react'

type AlertVariant = 'success' | 'warning' | 'error' | 'info'
interface AlertProps {
  variant: AlertVariant
  title?: string
  message: string
  onDismiss?: () => void
  onClick?: () => void
  clickLabel?: string
}

const config: Record<AlertVariant, { bg: string; border: string; hoverBg: string; text: string; iconColor: string; Icon: React.ElementType }> = {
  success: { bg: 'bg-ui-success-bg', border: 'border-emerald-500/20', hoverBg: 'hover:bg-emerald-500/15', text: 'text-emerald-600',  iconColor: 'text-emerald-500', Icon: CheckCircle },
  warning: { bg: 'bg-ui-warning-bg', border: 'border-amber-500/20',   hoverBg: 'hover:bg-amber-500/15',   text: 'text-amber-600',    iconColor: 'text-amber-500',   Icon: AlertTriangle },
  error:   { bg: 'bg-ui-error-bg',   border: 'border-ui-error/20',    hoverBg: 'hover:bg-red-500/15',     text: 'text-ui-error',     iconColor: 'text-ui-error',    Icon: XCircle },
  info:    { bg: 'bg-ui-info-bg',    border: 'border-ui-info/20',     hoverBg: 'hover:bg-blue-500/15',    text: 'text-ui-info',      iconColor: 'text-ui-info',     Icon: Info },
}

export function Alert({ variant, title, message, onDismiss, onClick, clickLabel = 'View' }: AlertProps) {
  const { bg, border, hoverBg, text, iconColor, Icon } = config[variant]
  return (
    <div
      className={clsx(
        'flex gap-3 p-4 rounded-xl border text-sm transition-colors',
        bg, border, text,
        onClick && [hoverBg, 'cursor-pointer'],
      )}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      <Icon className={clsx('w-5 h-5 flex-shrink-0 mt-0.5', iconColor)} />
      <div className="flex-1 min-w-0">
        {title && <p className="font-semibold mb-0.5">{title}</p>}
        <p className="opacity-90 leading-relaxed">{message}</p>
      </div>
      {onClick && (
        <span className="flex-shrink-0 flex items-center gap-1 text-xs font-medium opacity-60 group-hover:opacity-100 self-center whitespace-nowrap">
          {clickLabel} <ArrowRight className="w-3 h-3" />
        </span>
      )}
      {onDismiss && (
        <button
          onClick={e => { e.stopPropagation(); onDismiss() }}
          className="flex-shrink-0 opacity-50 hover:opacity-100 transition-opacity self-center"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  )
}
