'use client'

import { useEffect, useState } from 'react'
import { useTheme } from '@/lib/theme'

/**
 * Reusable Minimalist-UI horizontal progress bar loader with accurate milestone tracking
 * and gentle trickle between network stages.
 */
export default function ProgressLoader({
  progress = 0,
  label = 'Loading...',
  title = '',
  fullScreen = true,
  trickleCap = 94,
}) {
  const { theme } = useTheme()
  const clampedTarget = Math.max(0, Math.min(100, Number(progress) || 0))
  const [displayProgress, setDisplayProgress] = useState(clampedTarget)

  useEffect(() => {
    setDisplayProgress((prev) => (clampedTarget >= 100 ? 100 : Math.max(prev, clampedTarget)))
  }, [clampedTarget])

  useEffect(() => {
    if (clampedTarget >= 100) return
    const timer = setInterval(() => {
      setDisplayProgress((prev) => {
        const ceiling = Math.min(trickleCap, clampedTarget + 18)
        if (prev >= ceiling) return prev
        const step = Math.max(0.6, (ceiling - prev) * 0.14)
        return Math.min(ceiling, prev + step)
      })
    }, 180)
    return () => clearInterval(timer)
  }, [clampedTarget, trickleCap])

  const roundedPct = Math.round(displayProgress)

  return (
    <div
      className={fullScreen ? 'min-h-screen flex items-center justify-center' : 'w-full py-12 flex items-center justify-center'}
      style={{ background: fullScreen ? theme.pageBg : 'transparent' }}
      role="status"
      aria-live="polite"
      aria-valuenow={roundedPct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="w-full max-w-xs px-6">
        {title && (
          <p className="text-xs font-semibold mb-2 text-center" style={{ color: theme.textPrimary }}>
            {title}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 mb-2">
          <span className="text-xs truncate" style={{ color: theme.textSecondary }}>
            {label}
          </span>
          <span
            className="text-xs font-mono font-semibold tabular-nums shrink-0"
            style={{ color: theme.textPrimary }}
          >
            {roundedPct}%
          </span>
        </div>

        <div
          className="h-1.5 w-full rounded-full overflow-hidden"
          style={{ background: theme.border }}
        >
          <div
            className="h-full rounded-full"
            style={{
              width: `${roundedPct}%`,
              background: theme.textPrimary,
              transition: 'width 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
        </div>
      </div>
    </div>
  )
}
