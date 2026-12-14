import * as React from 'react'

interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number
}

const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ value = 0, className, ...props }, ref) => {
    const safeValue = Math.max(0, Math.min(100, value))
    
    return (
      <div
        ref={ref}
        className={`tcg-progress relative w-full overflow-hidden rounded-full ${className}`}
        style={{ height: '12px' }}
        {...props}
      >
        <div
          className="tcg-progress-fill h-full transition-all"
          style={{ width: `${safeValue}%` }}
        />
      </div>
    )
  }
)
Progress.displayName = 'Progress'

export { Progress }