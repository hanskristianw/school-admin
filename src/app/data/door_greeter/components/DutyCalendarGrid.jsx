'use client'

import { useMemo } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faBan,
  faExclamationTriangle,
  faPlus,
  faPrayingHands,
  faCalendarXmark,
} from '@fortawesome/free-solid-svg-icons'
import {
  DUTY_SLOTS,
  DEFAULT_DUTY_SETTINGS,
  buildMonthWorkweekGrid,
  countSectionFilled,
  detectRowConflicts,
  formatDateLabel,
  getLocalDateStr,
} from '../lib/dutyHelpers'

const WEEKDAY_HEADERS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

function matchRowWithQuery(dateStr, row, holiday, allUserById, query) {
  const q = query.trim().toLowerCase()
  if (!q) return { active: false, matches: true, matchedLabels: [] }

  const { formatted, dayName } = formatDateLabel(dateStr)
  const matchedLabels = []

  if (holiday?.label && holiday.label.toLowerCase().includes(q)) {
    matchedLabels.push('Holiday')
  }
  if (
    formatted.toLowerCase().includes(q) ||
    dayName.toLowerCase().includes(q) ||
    dateStr.includes(q)
  ) {
    matchedLabels.push('Date')
  }

  if (row) {
    if (String(row.teacher_to_be_prayed || '').toLowerCase().includes(q)) {
      matchedLabels.push('Teacher Prayer')
    }
    if (String(row.student_to_be_prayed || '').toLowerCase().includes(q)) {
      matchedLabels.push('Student Prayer')
    }
    DUTY_SLOTS.forEach((slot) => {
      const uid = row[slot.field]
      if (!uid) return
      const name = allUserById.get(Number(uid))?.cleanName || ''
      if (name.toLowerCase().includes(q)) {
        matchedLabels.push(slot.label)
      }
    })
  }

  return {
    active: true,
    matches: matchedLabels.length > 0,
    matchedLabels,
  }
}

function getSlotChipStyle(count, total, theme) {
  if (count >= total) {
    return { background: theme.greenBg, color: theme.greenText }
  }
  if (count > 0) {
    return { background: theme.yellowBg, color: theme.yellowText }
  }
  return { background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }
}

/**
 * Monthly Mon–Fri clickable calendar grid replacing the 16-column table.
 */
export default function DutyCalendarGrid({
  monthStr,
  unit = null,
  rowByDate = new Map(),
  holidayMap = new Map(),
  allUserById = new Map(),
  resolvedSettings = DEFAULT_DUTY_SETTINGS,
  searchQuery = '',
  onSelectDate,
  theme,
  isDark,
}) {
  const todayStr = getLocalDateStr()
  const weeks = useMemo(() => buildMonthWorkweekGrid(monthStr), [monthStr])
  const showAllCounters = Boolean(unit?.is_myp)

  return (
    <div className="rounded-lg border overflow-hidden" style={{ background: theme.cardBg, borderColor: theme.border }}>
      {/* Desktop 5-Column Workweek Calendar */}
      <div className="hidden md:block">
        <div
          className="grid grid-cols-5 border-b text-[11px] font-semibold uppercase tracking-wider"
          style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
        >
          {WEEKDAY_HEADERS.map((day, idx) => (
            <div
              key={day}
              className={`py-2.5 px-3 text-center ${idx < 4 ? 'border-r' : ''}`}
              style={{ borderColor: theme.border }}
            >
              {day}
            </div>
          ))}
        </div>

        <div className="divide-y" style={{ borderColor: theme.border }}>
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="grid grid-cols-5 divide-x" style={{ borderColor: theme.border }}>
              {week.map((cell) => {
                if (!cell.inCurrentMonth) {
                  return (
                    <div
                      key={cell.dateStr}
                      className="min-h-[120px] p-2.5 select-none opacity-35"
                      style={{ background: theme.subtleBg, borderColor: theme.border }}
                    >
                      <span className="font-mono text-xs font-medium" style={{ color: theme.textSecondary }}>
                        {cell.dayNum}
                      </span>
                    </div>
                  )
                }

                const row = rowByDate.get(cell.dateStr) || null
                const holiday = holidayMap.get(cell.dateStr) || null
                const isToday = cell.dateStr === todayStr
                const counts = countSectionFilled(row)
                const conflicts = row ? detectRowConflicts(row, resolvedSettings).conflicts : []
                const searchState = matchRowWithQuery(cell.dateStr, row, holiday, allUserById, searchQuery)
                const devotionUser = row?.devotion_leader_user_id
                  ? allUserById.get(Number(row.devotion_leader_user_id))
                  : null
                const isLockedHoliday = Boolean(holiday && !row)
                const hasLegacyHolidayRow = Boolean(holiday && row)
                const hasPrayerSubjects = Boolean(row?.teacher_to_be_prayed || row?.student_to_be_prayed)
                const hasAnyContent = counts.total > 0 || hasPrayerSubjects

                const cardBg = holiday
                  ? theme.redBg
                  : isToday
                    ? (isDark ? 'rgba(255,255,255,0.03)' : '#FCFBF7')
                    : theme.cardBg

                const ringStyle = searchState.active && searchState.matches
                  ? `inset 0 0 0 2px ${theme.textPrimary}`
                  : isToday && !holiday
                    ? `inset 0 0 0 1.5px ${theme.textPrimary}`
                    : undefined

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    disabled={isLockedHoliday}
                    onClick={() => {
                      if (!isLockedHoliday) onSelectDate?.(cell.dateStr)
                    }}
                    title={
                      isLockedHoliday
                        ? `Holiday: ${holiday.label}`
                        : hasLegacyHolidayRow
                          ? `Holiday (${holiday.label}) — click to remove legacy entry`
                          : 'Click to edit duty schedule'
                    }
                    className={`group min-h-[120px] p-2.5 flex flex-col justify-between text-left transition-all ${
                      isLockedHoliday
                        ? 'cursor-not-allowed'
                        : 'cursor-pointer hover:brightness-[0.98]'
                    } ${searchState.active && !searchState.matches ? 'opacity-40' : ''}`}
                    style={{
                      background: cardBg,
                      borderColor: theme.border,
                      boxShadow: ringStyle,
                    }}
                  >
                    {/* Top Row: Day Number + Today / Status Icon */}
                    <div className="flex items-center justify-between gap-1.5 w-full">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="font-mono text-xs font-bold"
                          style={{ color: holiday ? theme.redText : theme.textPrimary }}
                        >
                          {cell.dayNum}
                        </span>
                        {isToday && (
                          <span
                            className="px-1.5 py-0.5 text-[9px] font-sans font-bold uppercase rounded"
                            style={{ background: theme.todayBg, color: theme.todayText }}
                          >
                            Today
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {conflicts.length > 0 && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[10px] font-semibold"
                            style={{ color: theme.redText }}
                            title={`${conflicts.length} conflict(s)`}
                          >
                            <FontAwesomeIcon icon={faExclamationTriangle} />
                          </span>
                        )}
                        {holiday ? (
                          <FontAwesomeIcon
                            icon={isLockedHoliday ? faBan : faCalendarXmark}
                            className="text-[11px]"
                            style={{ color: theme.redText }}
                          />
                        ) : (
                          !hasAnyContent && (
                            <span
                              className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded"
                              style={{ background: theme.subtleBg, color: theme.textSecondary }}
                            >
                              <FontAwesomeIcon icon={faPlus} className="text-[9px]" />
                              <span>Assign</span>
                            </span>
                          )
                        )}
                      </div>
                    </div>

                    {/* Center Content: Holiday Label OR Devotion + Slot Progress */}
                    <div className="w-full space-y-1.5 mt-2">
                      {holiday ? (
                        <div className="space-y-1">
                          <div
                            className="text-[11px] font-semibold leading-snug line-clamp-2"
                            style={{ color: theme.redText }}
                          >
                            {holiday.label}
                          </div>
                          <div className="text-[10px] opacity-80" style={{ color: theme.redText }}>
                            {hasLegacyHolidayRow ? 'Legacy entry · click to remove' : 'Holiday — Locked'}
                          </div>
                        </div>
                      ) : hasAnyContent ? (
                        <>
                          {devotionUser ? (
                            <div className="space-y-0.5">
                              <div className="text-[9px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: theme.textSecondary }}>
                                <FontAwesomeIcon icon={faPrayingHands} className="text-[8px]" />
                                <span>Devotion</span>
                              </div>
                              <div className="text-xs font-semibold truncate" style={{ color: theme.textPrimary }}>
                                {devotionUser.cleanName}
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] italic" style={{ color: theme.textSecondary }}>
                              No devotion leader
                            </div>
                          )}

                          {(showAllCounters || counts.hasNonDevotion) && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold"
                                style={getSlotChipStyle(counts.greeter, 2, theme)}
                              >
                                G {counts.greeter}/2
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold"
                                style={getSlotChipStyle(counts.breakDuty, 4, theme)}
                              >
                                B {counts.breakDuty}/4
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold"
                                style={getSlotChipStyle(counts.lunch, 4, theme)}
                              >
                                L {counts.lunch}/4
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="text-[11px]" style={{ color: theme.textSecondary }}>
                          No assignments
                        </div>
                      )}

                      {searchState.active && searchState.matches && (
                        <div
                          className="text-[10px] font-medium px-1.5 py-0.5 rounded truncate"
                          style={{ background: theme.blueBg, color: theme.blueText }}
                          title={searchState.matchedLabels.join(', ')}
                        >
                          Match: {searchState.matchedLabels.slice(0, 2).join(', ')}
                        </div>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Mobile Week-Grouped Tappable Cards (<768px) */}
      <div className="md:hidden divide-y" style={{ borderColor: theme.border }}>
        {weeks.map((week, wIdx) => {
          const inMonthCells = week.filter((c) => c.inCurrentMonth)
          if (inMonthCells.length === 0) return null
          const rangeStart = formatDateLabel(inMonthCells[0].dateStr).formatted
          const rangeEnd = formatDateLabel(inMonthCells[inMonthCells.length - 1].dateStr).formatted

          return (
            <div key={wIdx} className="p-3 space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider px-1" style={{ color: theme.textSecondary }}>
                {rangeStart} — {rangeEnd}
              </div>

              <div className="space-y-2">
                {inMonthCells.map((cell) => {
                  const row = rowByDate.get(cell.dateStr) || null
                  const holiday = holidayMap.get(cell.dateStr) || null
                  const { formatted, dayName } = formatDateLabel(cell.dateStr)
                  const isToday = cell.dateStr === todayStr
                  const counts = countSectionFilled(row)
                  const conflicts = row ? detectRowConflicts(row, resolvedSettings).conflicts : []
                  const searchState = matchRowWithQuery(cell.dateStr, row, holiday, allUserById, searchQuery)
                  const devotionUser = row?.devotion_leader_user_id
                    ? allUserById.get(Number(row.devotion_leader_user_id))
                    : null
                  const isLockedHoliday = Boolean(holiday && !row)
                  const hasLegacyHolidayRow = Boolean(holiday && row)

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      disabled={isLockedHoliday}
                      onClick={() => {
                        if (!isLockedHoliday) onSelectDate?.(cell.dateStr)
                      }}
                      className={`w-full p-3 rounded-lg border text-left space-y-1.5 transition-all ${
                        isLockedHoliday ? 'cursor-not-allowed' : 'cursor-pointer'
                      } ${searchState.active && !searchState.matches ? 'opacity-40' : ''}`}
                      style={{
                        background: holiday ? theme.redBg : theme.subtleBg,
                        borderColor: searchState.active && searchState.matches ? theme.textPrimary : theme.border,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs" style={{ color: holiday ? theme.redText : theme.textPrimary }}>
                            {formatted}
                          </span>
                          <span className="text-xs font-medium" style={{ color: holiday ? theme.redText : theme.textSecondary }}>
                            {dayName}
                          </span>
                          {isToday && (
                            <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded" style={{ background: theme.todayBg, color: theme.todayText }}>
                              Today
                            </span>
                          )}
                        </div>
                        {conflicts.length > 0 && (
                          <FontAwesomeIcon icon={faExclamationTriangle} className="text-xs" style={{ color: theme.redText }} />
                        )}
                      </div>

                      {holiday ? (
                        <div className="text-xs font-medium" style={{ color: theme.redText }}>
                          {holiday.label} {hasLegacyHolidayRow ? '· Legacy entry (tap to remove)' : '· Locked'}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-medium truncate" style={{ color: devotionUser ? theme.textPrimary : theme.textSecondary }}>
                            {devotionUser ? `Devotion: ${devotionUser.cleanName}` : 'Tap to assign duties'}
                          </span>
                          {(showAllCounters || counts.hasNonDevotion) && (
                            <div className="flex items-center gap-1">
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold" style={getSlotChipStyle(counts.greeter, 2, theme)}>
                                G {counts.greeter}/2
                              </span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold" style={getSlotChipStyle(counts.breakDuty, 4, theme)}>
                                B {counts.breakDuty}/4
                              </span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold" style={getSlotChipStyle(counts.lunch, 4, theme)}>
                                L {counts.lunch}/4
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
