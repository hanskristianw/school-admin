'use client'

import { useState, useMemo } from 'react'
import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faSearch, faCalendarCheck, faUsers, faExclamationTriangle, faCalendarXmark } from '@fortawesome/free-solid-svg-icons'
import { computeWorkloadStats } from '../lib/dutyHelpers'

/**
 * Workload & fairness summary modal for the currently filtered duty schedule view.
 */
export default function DutySummaryModal({
  isOpen,
  onClose,
  rows = [],
  staffById = new Map(),
  holidayMap = new Map(),
  resolvedSettings,
  unitName = '',
  monthLabel = '',
  theme,
  isDark,
}) {
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState('total')

  const summary = useMemo(
    () => computeWorkloadStats(rows, staffById, resolvedSettings),
    [rows, staffById, resolvedSettings]
  )

  const holidayCountInRows = useMemo(
    () => rows.filter((r) => holidayMap.has(String(r.duty_date).slice(0, 10))).length,
    [rows, holidayMap]
  )

  const maxTotal = useMemo(
    () => summary.staffStats.reduce((max, s) => Math.max(max, s.total), 1),
    [summary.staffStats]
  )

  const visibleStats = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = q
      ? summary.staffStats.filter((s) =>
          `${s.name} ${s.unitName} ${s.roleName}`.toLowerCase().includes(q)
        )
      : [...summary.staffStats]

    return list.sort((a, b) => {
      if (sortKey === 'name') return a.name.localeCompare(b.name)
      const diff = (b[sortKey] || 0) - (a[sortKey] || 0)
      return diff !== 0 ? diff : a.name.localeCompare(b.name)
    })
  }, [summary.staffStats, search, sortKey])

  const title = `Duty Workload Summary${unitName ? ` — Unit ${unitName}` : ''}${monthLabel ? ` (${monthLabel})` : ''}`

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} size="lg">
      <div className="space-y-4 text-xs">
        {/* Top KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-lg border" style={{ background: theme.subtleBg, borderColor: theme.border }}>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: theme.textSecondary }}>
              <FontAwesomeIcon icon={faCalendarCheck} />
              <span>Scheduled Days</span>
            </div>
            <div className="text-xl font-bold mt-1 font-mono" style={{ color: theme.textPrimary }}>
              {summary.totalDays}
            </div>
          </div>

          <div className="p-3 rounded-lg border" style={{ background: theme.subtleBg, borderColor: theme.border }}>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: theme.textSecondary }}>
              <FontAwesomeIcon icon={faCalendarXmark} />
              <span>Holiday Rows</span>
            </div>
            <div className="text-xl font-bold mt-1 font-mono" style={{ color: holidayCountInRows > 0 ? theme.redText : theme.textPrimary }}>
              {holidayCountInRows}
            </div>
          </div>

          <div className="p-3 rounded-lg border" style={{ background: theme.subtleBg, borderColor: theme.border }}>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: theme.textSecondary }}>
              <FontAwesomeIcon icon={faUsers} />
              <span>Slots Filled</span>
            </div>
            <div className="text-xl font-bold mt-1 font-mono" style={{ color: theme.textPrimary }}>
              {summary.fillRate}%
              <span className="text-[11px] font-normal ml-1.5" style={{ color: theme.textSecondary }}>
                ({summary.filledSlots}/{summary.totalSlots})
              </span>
            </div>
          </div>

          <div className="p-3 rounded-lg border" style={{ background: summary.conflictCount > 0 ? theme.redBg : theme.subtleBg, borderColor: summary.conflictCount > 0 ? theme.redText : theme.border }}>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: summary.conflictCount > 0 ? theme.redText : theme.textSecondary }}>
              <FontAwesomeIcon icon={faExclamationTriangle} />
              <span>Conflicts</span>
            </div>
            <div className="text-xl font-bold mt-1 font-mono" style={{ color: summary.conflictCount > 0 ? theme.redText : theme.greenText }}>
              {summary.conflictCount}
            </div>
          </div>
        </div>

        {/* Search & Sort Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="relative flex-1 max-w-xs">
            <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: theme.textSecondary }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter staff name..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md"
              style={{ background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
            />
          </div>

          <div className="flex items-center gap-2 text-[11px]" style={{ color: theme.textSecondary }}>
            <span>Sort by:</span>
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value)}
              className="px-2.5 py-1.5 rounded-md text-xs"
              style={{ background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
            >
              <option value="total">Total Duties</option>
              <option value="devotion">Devotion</option>
              <option value="greeter">Greeter</option>
              <option value="breakDuty">Break Duty</option>
              <option value="lunch">Lunch Duty</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </div>
        </div>

        {/* Staff Workload Table */}
        <div className="rounded-lg border overflow-hidden" style={{ borderColor: theme.border }}>
          <div className="max-h-[45vh] overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 z-10 text-[10px] font-semibold uppercase tracking-wider border-b" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
                <tr>
                  <th className="py-2 px-3 text-left">Staff Member</th>
                  <th className="py-2 px-2 text-center">Devotion</th>
                  <th className="py-2 px-2 text-center">Greeter</th>
                  <th className="py-2 px-2 text-center">Break</th>
                  <th className="py-2 px-2 text-center">Lunch</th>
                  <th className="py-2 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {visibleStats.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center" style={{ color: theme.textSecondary }}>
                      No staff duty assignments found for this filter.
                    </td>
                  </tr>
                ) : (
                  visibleStats.map((s) => {
                    const barPct = Math.round((s.total / maxTotal) * 100)
                    return (
                      <tr key={s.id} className="border-b last:border-b-0" style={{ borderColor: theme.border }}>
                        <td className="py-2 px-3">
                          <div className="font-medium" style={{ color: theme.textPrimary }}>{s.name}</div>
                          {(s.unitName || s.roleName) && (
                            <div className="text-[10px]" style={{ color: theme.textSecondary }}>
                              {[s.unitName, s.roleName].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-center font-mono">{s.devotion || '—'}</td>
                        <td className="py-2 px-2 text-center font-mono">{s.greeter || '—'}</td>
                        <td className="py-2 px-2 text-center font-mono">{s.breakDuty || '—'}</td>
                        <td className="py-2 px-2 text-center font-mono">{s.lunch || '—'}</td>
                        <td className="py-2 px-3 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <div className="w-16 h-1.5 rounded-full overflow-hidden hidden sm:block" style={{ background: theme.subtleBg }}>
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${barPct}%`,
                                  background: isDark ? '#E5E7EB' : '#18171A',
                                }}
                              />
                            </div>
                            <span className="font-mono font-bold w-6 text-right">{s.total}</span>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  )
}
