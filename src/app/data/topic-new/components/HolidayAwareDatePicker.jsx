'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCalendar,
  faChevronLeft,
  faChevronRight,
  faTimes,
} from '@fortawesome/free-solid-svg-icons'

const WEEKDAY_HEADERS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

function parseIsoLocal(iso) {
  if (!iso || typeof iso !== 'string') return null
  const parts = iso.slice(0, 10).split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null
  return new Date(parts[0], parts[1] - 1, parts[2])
}

function formatIsoLocal(dt) {
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function formatDDMMYYYY(iso) {
  if (!iso || typeof iso !== 'string') return ''
  const parts = iso.slice(0, 10).split('-')
  if (parts.length !== 3) return iso
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

function getMonthGridDays(year, monthIndex) {
  const firstOfMonth = new Date(year, monthIndex, 1)
  const jsDay = firstOfMonth.getDay() // 0=Sun..6=Sat
  const offsetToMon = jsDay === 0 ? 6 : jsDay - 1
  const gridStart = new Date(year, monthIndex, 1 - offsetToMon)
  const lastOfMonth = new Date(year, monthIndex + 1, 0)
  const totalDays = offsetToMon + lastOfMonth.getDate()
  const cellCount = totalDays > 35 ? 42 : 35

  const cells = []
  for (let i = 0; i < cellCount; i++) {
    const dt = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i)
    cells.push({
      dateObj: dt,
      dateIso: formatIsoLocal(dt),
      dayNum: dt.getDate(),
      inMonth: dt.getMonth() === monthIndex,
    })
  }
  return cells
}

/**
 * Custom lightweight calendar popover that visually colors school holidays (red, non-clickable
 * with tooltip) and scheduled teaching dates (emerald indicator dot).
 */
export default function HolidayAwareDatePicker({
  value = '',
  onChange,
  holidayMap = null,
  scheduledDateSet = null,
  hasWarning = false,
  theme = {},
  isDark = false,
  placeholder = 'Select date',
}) {
  const [open, setOpen] = useState(false)
  const [hoveredHoliday, setHoveredHoliday] = useState(null)
  const containerRef = useRef(null)

  const todayIso = useMemo(() => formatIsoLocal(new Date()), [])

  const [viewMonth, setViewMonth] = useState(() => {
    const init = parseIsoLocal(value) || new Date()
    return { year: init.getFullYear(), monthIndex: init.getMonth() }
  })

  // Sync viewed month when value or open changes
  useEffect(() => {
    if (!open) return
    const target = parseIsoLocal(value) || new Date()
    setViewMonth({ year: target.getFullYear(), monthIndex: target.getMonth() })
    setHoveredHoliday(null)
  }, [open, value])

  // Close on click outside or Escape key
  useEffect(() => {
    if (!open) return
    const handleMouseDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const monthTitle = useMemo(() => {
    const dt = new Date(viewMonth.year, viewMonth.monthIndex, 1)
    return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  }, [viewMonth])

  const gridCells = useMemo(
    () => getMonthGridDays(viewMonth.year, viewMonth.monthIndex),
    [viewMonth]
  )

  const goPrevMonth = () => {
    setViewMonth(prev => {
      if (prev.monthIndex === 0) return { year: prev.year - 1, monthIndex: 11 }
      return { year: prev.year, monthIndex: prev.monthIndex - 1 }
    })
  }

  const goNextMonth = () => {
    setViewMonth(prev => {
      if (prev.monthIndex === 11) return { year: prev.year + 1, monthIndex: 0 }
      return { year: prev.year, monthIndex: prev.monthIndex + 1 }
    })
  }

  const goToday = () => {
    const now = new Date()
    setViewMonth({ year: now.getFullYear(), monthIndex: now.getMonth() })
  }

  const isSelectedHoliday = Boolean(value && holidayMap?.has(value))
  const displayValue = value ? formatDDMMYYYY(value) : ''

  return (
    <div ref={containerRef} className="relative w-full sm:w-auto">
      {/* Trigger Container (sibling buttons, never nested) */}
      <div
        className="inline-flex items-center w-full sm:w-auto rounded-md border overflow-hidden transition-colors"
        style={{
          borderColor: hasWarning || isSelectedHoliday ? '#E06C75' : theme.border,
          background: theme.inputBg || theme.subtleBg,
        }}
      >
        <button
          type="button"
          onClick={() => setOpen(prev => !prev)}
          className="flex-1 sm:flex-none flex items-center gap-2 px-2.5 py-2 sm:py-1 text-xs cursor-pointer text-left min-w-[140px]"
          style={{ color: displayValue ? theme.textPrimary : theme.textSecondary }}
        >
          <FontAwesomeIcon
            icon={faCalendar}
            className="text-[11px] shrink-0"
            style={{ color: hasWarning || isSelectedHoliday ? '#DC2626' : theme.textSecondary }}
          />
          <span className={displayValue ? 'font-medium tabular-nums' : 'opacity-70'}>
            {displayValue || placeholder}
          </span>
        </button>

        {value && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onChange?.('')
            }}
            title="Clear date"
            aria-label="Clear date"
            className="px-2 py-2 sm:py-1 text-[10px] hover:text-red-500 transition-colors cursor-pointer shrink-0 border-l"
            style={{ borderColor: theme.border, color: theme.textSecondary }}
          >
            <FontAwesomeIcon icon={faTimes} />
          </button>
        )}
      </div>

      {/* Calendar Popover */}
      {open && (
        <div
          className="absolute right-0 mt-1.5 z-50 w-[280px] max-w-[calc(100vw-2rem)] rounded-xl border shadow-xl p-3 select-none"
          style={{
            background: theme.cardBg || (isDark ? '#18181B' : '#FFFFFF'),
            borderColor: theme.border || (isDark ? '#2E2E33' : '#E2E2E6'),
          }}
        >
          {/* Month Navigation */}
          <div className="flex items-center justify-between gap-1 mb-2.5">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label="Previous month"
              className="w-7 h-7 rounded-md border flex items-center justify-center cursor-pointer transition-colors"
              style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={faChevronLeft} className="text-[10px]" />
            </button>

            <span className="text-xs font-bold tracking-tight" style={{ color: theme.textPrimary }}>
              {monthTitle}
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={goToday}
                className="px-2 h-7 rounded-md border text-[10px] font-semibold cursor-pointer transition-colors"
                style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
              >
                Today
              </button>
              <button
                type="button"
                onClick={goNextMonth}
                aria-label="Next month"
                className="w-7 h-7 rounded-md border flex items-center justify-center cursor-pointer transition-colors"
                style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
              >
                <FontAwesomeIcon icon={faChevronRight} className="text-[10px]" />
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 mb-1">
            {WEEKDAY_HEADERS.map(day => (
              <div
                key={day}
                className="text-center text-[10px] font-semibold uppercase py-1"
                style={{ color: theme.textSecondary }}
              >
                {day}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          <div className="grid grid-cols-7 gap-1">
            {gridCells.map(cell => {
              const holidayName = holidayMap?.get(cell.dateIso) || null
              const isHoliday = Boolean(holidayName)
              const isSelected = Boolean(value && cell.dateIso === value)
              const isScheduled = Boolean(scheduledDateSet?.has(cell.dateIso) && !isHoliday)
              const isToday = cell.dateIso === todayIso

              let cellBg = 'transparent'
              let cellColor = cell.inMonth ? theme.textPrimary : theme.textSecondary
              let cellBorder = isToday ? `1px solid ${theme.border}` : '1px solid transparent'

              if (isHoliday) {
                cellBg = isDark ? 'rgba(239, 68, 68, 0.22)' : '#FEE2E2'
                cellColor = isDark ? '#FCA5A5' : '#B91C1C'
                cellBorder = isSelected
                  ? `1.5px solid ${isDark ? '#F87171' : '#DC2626'}`
                  : `1px solid ${isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA'}`
              } else if (isSelected) {
                cellBg = theme.textPrimary
                cellColor = theme.cardBg
                cellBorder = `1px solid ${theme.textPrimary}`
              }

              return (
                <button
                  key={cell.dateIso}
                  type="button"
                  disabled={isHoliday}
                  onClick={() => {
                    if (isHoliday) return
                    onChange?.(cell.dateIso)
                    setOpen(false)
                  }}
                  onMouseEnter={() => {
                    if (isHoliday) setHoveredHoliday({ dateIso: cell.dateIso, label: holidayName })
                    else if (hoveredHoliday) setHoveredHoliday(null)
                  }}
                  onFocus={() => {
                    if (isHoliday) setHoveredHoliday({ dateIso: cell.dateIso, label: holidayName })
                  }}
                  title={isHoliday ? `Holiday: ${holidayName}` : isScheduled ? 'Scheduled class day' : undefined}
                  className={`relative h-8 rounded-md text-[11px] flex flex-col items-center justify-center transition-all ${
                    isHoliday
                      ? 'cursor-not-allowed opacity-90'
                      : 'cursor-pointer hover:opacity-85'
                  } ${!cell.inMonth && !isHoliday && !isSelected ? 'opacity-40' : ''}`}
                  style={{
                    background: cellBg,
                    color: cellColor,
                    border: cellBorder,
                    fontWeight: isSelected || isScheduled || isHoliday ? '700' : '500',
                  }}
                >
                  <span className="leading-none">{cell.dayNum}</span>
                  {isScheduled && (
                    <span
                      className="w-1 h-1 rounded-full mt-0.5"
                      style={{ backgroundColor: isSelected ? '#4ADE80' : '#22C55E' }}
                    />
                  )}
                </button>
              )
            })}
          </div>

          {/* Footer: Hover Holiday Tooltip or Legend */}
          <div
            className="mt-2.5 pt-2 border-t text-[10px] min-h-[22px] flex items-center justify-between gap-2"
            style={{ borderColor: theme.border, color: theme.textSecondary }}
          >
            {hoveredHoliday ? (
              <span className="font-semibold text-red-600 dark:text-red-400 truncate">
                🚫 {formatDDMMYYYY(hoveredHoliday.dateIso)}: {hoveredHoliday.label}
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                  <span>Class day</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="w-2.5 h-2.5 rounded-sm border"
                    style={{
                      background: isDark ? 'rgba(239, 68, 68, 0.22)' : '#FEE2E2',
                      borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA',
                    }}
                  />
                  <span>Holiday (locked)</span>
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
