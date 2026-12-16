'use client'

import { useState, useEffect, useMemo } from 'react'
import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChevronLeft,
  faChevronRight,
  faChevronDown,
  faExclamationTriangle,
  faCalendarXmark,
  faTrash,
  faSave,
  faRotate,
  faClock,
} from '@fortawesome/free-solid-svg-icons'
import StaffPickerCell from './StaffPickerCell'
import {
  DUTY_USER_FIELDS,
  DEFAULT_DUTY_SETTINGS,
  formatDateLabel,
  formatTimeRangeShort,
  detectRowConflicts,
  countSectionFilled,
} from '../lib/dutyHelpers'

function buildEmptyForm(existingRow) {
  const obj = {
    teacher_to_be_prayed: existingRow?.teacher_to_be_prayed || '',
    student_to_be_prayed: existingRow?.student_to_be_prayed || '',
  }
  DUTY_USER_FIELDS.forEach((f) => {
    obj[f] = existingRow?.[f] ? Number(existingRow[f]) : null
  })
  return obj
}

/**
 * Click-to-edit modal for a single calendar date with Devotion always expanded
 * and collapsible sections for Morning Door Greeter, Break Duty, and Lunch Duty.
 */
export default function DutyDayModal({
  isOpen,
  onClose,
  dateStr,
  existingRow = null,
  holiday = null,
  unit = null,
  year = null,
  staffOptions = [],
  allUserById = new Map(),
  resolvedSettings = DEFAULT_DUTY_SETTINGS,
  onSave,
  onDelete,
  onNavigateDate,
  prevDateStr = null,
  nextDateStr = null,
  saving = false,
  deleting = false,
  theme,
  isDark,
}) {
  const [form, setForm] = useState(() => buildEmptyForm(existingRow))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [openSections, setOpenSections] = useState({
    greeter: true,
    break: true,
    lunch: true,
  })

  useEffect(() => {
    if (!isOpen) return
    setForm(buildEmptyForm(existingRow))
    setConfirmDelete(false)

    const counts = countSectionFilled(existingRow)
    const isMyp = Boolean(unit?.is_myp)
    setOpenSections({
      greeter: isMyp || counts.greeter > 0,
      break: isMyp || counts.breakDuty > 0,
      lunch: isMyp || counts.lunch > 0,
    })
  }, [isOpen, dateStr, existingRow, unit?.is_myp])

  const isHolidayLocked = Boolean(holiday)
  const { formatted, dayName } = formatDateLabel(dateStr)

  const conflictInfo = useMemo(
    () => detectRowConflicts(form, resolvedSettings),
    [form, resolvedSettings]
  )

  const formCounts = useMemo(() => countSectionFilled(form), [form])

  const toggleSection = (key) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const updateField = (field, val) => {
    setForm((prev) => ({
      ...prev,
      [field]: val === '' ? null : val,
    }))
  }

  const devotionTime = formatTimeRangeShort(resolvedSettings?.devotion?.startTime, resolvedSettings?.devotion?.endTime)
  const greeterTime = formatTimeRangeShort(resolvedSettings?.greeter?.startTime, resolvedSettings?.greeter?.endTime)
  const breakTime = formatTimeRangeShort(resolvedSettings?.break?.startTime, resolvedSettings?.break?.endTime)
  const lunchTime = formatTimeRangeShort(resolvedSettings?.lunch?.startTime, resolvedSettings?.lunch?.endTime)

  const conflictGroupsMap = useMemo(() => {
    const groups = new Set(conflictInfo.conflicts.map((c) => c.group))
    return {
      greeter: groups.has('Morning Greeter'),
      break: groups.has('Break Duty'),
      lunch: groups.has('Lunch Duty'),
    }
  }, [conflictInfo.conflicts])

  const conflictDesc = conflictInfo.conflicts.map((c) => `Double-booked in ${c.group}`).join('; ')

  const inputStyle = {
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
  }
  const btnPrimaryStyle = {
    background: theme.textPrimary,
    color: isDark ? '#18171A' : '#FFFFFF',
    border: 'none',
  }
  const btnSecondaryStyle = {
    background: theme.cardBg,
    color: theme.textPrimary,
    border: `1px solid ${theme.border}`,
  }

  const renderPicker = (field, label) => {
    const hasConflict = conflictInfo.conflictFields.has(field)
    return (
      <div>
        <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
          {label}
        </label>
        <StaffPickerCell
          value={form[field]}
          onChange={(val) => updateField(field, val)}
          staffOptions={staffOptions}
          fallbackUserMap={allUserById}
          hasConflict={hasConflict}
          conflictTitle={hasConflict ? conflictDesc : ''}
          placeholder="— Select staff —"
          disabled={isHolidayLocked}
          theme={theme}
          isDark={isDark}
        />
      </div>
    )
  }

  const modalTitle = dateStr ? `${dayName}, ${formatted}` : 'Schedule Assignment'

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={modalTitle} size="lg">
      <div className="space-y-4 text-xs">
        {/* Top Context & Prev/Next Day Navigation */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b"
          style={{ borderColor: theme.border }}
        >
          <div className="flex items-center gap-2 flex-wrap">
            {unit?.unit_name && (
              <span
                className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                style={{ background: theme.subtleBg, color: theme.textPrimary, border: `1px solid ${theme.border}` }}
              >
                Unit {unit.unit_name}
              </span>
            )}
            {year?.year_name && (
              <span className="text-[11px] font-mono" style={{ color: theme.textSecondary }}>
                {year.year_name}
              </span>
            )}
            <span
              className="px-2 py-0.5 rounded text-[10px] font-medium"
              style={{
                background: existingRow?.id ? theme.greenBg : theme.subtleBg,
                color: existingRow?.id ? theme.greenText : theme.textSecondary,
              }}
            >
              {existingRow?.id ? 'Saved Record' : 'New Entry'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!prevDateStr || saving || deleting}
              onClick={() => prevDateStr && onNavigateDate?.(prevDateStr)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={btnSecondaryStyle}
            >
              <FontAwesomeIcon icon={faChevronLeft} className="text-[10px]" />
              <span>Prev Day</span>
            </button>
            <button
              type="button"
              disabled={!nextDateStr || saving || deleting}
              onClick={() => nextDateStr && onNavigateDate?.(nextDateStr)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              style={btnSecondaryStyle}
            >
              <span>Next Day</span>
              <FontAwesomeIcon icon={faChevronRight} className="text-[10px]" />
            </button>
          </div>
        </div>

        {/* Holiday Lock Banner */}
        {isHolidayLocked && (
          <div
            className="p-3 rounded-lg border flex items-start gap-2.5"
            style={{ background: theme.redBg, borderColor: theme.redText, color: theme.redText }}
          >
            <FontAwesomeIcon icon={faCalendarXmark} className="text-sm mt-0.5 shrink-0" />
            <div>
              <div className="font-semibold">
                Holiday: {holiday.label}
              </div>
              <div className="text-[11px] opacity-90 mt-0.5">
                Duty scheduling is locked on this date for Unit {unit?.unit_name || ''}.
                {existingRow?.id ? ' You can delete the existing legacy entry below.' : ''}
              </div>
            </div>
          </div>
        )}

        {/* Double-booking Conflict Banner */}
        {!isHolidayLocked && conflictInfo.conflicts.length > 0 && (
          <div
            className="p-3 rounded-lg border flex items-start gap-2.5"
            style={{ background: theme.redBg, borderColor: theme.redText, color: theme.redText }}
          >
            <FontAwesomeIcon icon={faExclamationTriangle} className="text-sm mt-0.5 shrink-0" />
            <div>
              <div className="font-semibold">Same-Time Slot Conflict Detected</div>
              <div className="text-[11px] opacity-90 mt-0.5">
                {conflictDesc}. Avoid assigning the same staff member to multiple overlapping locations.
              </div>
            </div>
          </div>
        )}

        {/* Section 1: Morning Devotion & Prayer (Always Expanded) */}
        <div
          className="rounded-lg border p-4 space-y-3"
          style={{ background: theme.subtleBg, borderColor: theme.border }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-xs" style={{ color: theme.textPrimary }}>
                Morning Devotion &amp; Prayer
              </span>
              {devotionTime && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded" style={{ background: theme.cardBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}>
                  <FontAwesomeIcon icon={faClock} className="text-[9px]" />
                  <span>{devotionTime}</span>
                </span>
              )}
            </div>
            <span
              className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
              style={{
                background: formCounts.devotion > 0 ? theme.greenBg : theme.cardBg,
                color: formCounts.devotion > 0 ? theme.greenText : theme.textSecondary,
                border: `1px solid ${theme.border}`,
              }}
            >
              {formCounts.devotion}/1
            </span>
          </div>

          {renderPicker('devotion_leader_user_id', 'Devotion Leader')}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
                Teacher to Be Prayed For
              </label>
              <input
                type="text"
                disabled={isHolidayLocked}
                value={form.teacher_to_be_prayed || ''}
                onChange={(e) => updateField('teacher_to_be_prayed', e.target.value)}
                placeholder="Teacher name..."
                className="w-full text-xs py-1.5 px-2.5 rounded-md disabled:opacity-50"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
                Student to Be Prayed For
              </label>
              <input
                type="text"
                disabled={isHolidayLocked}
                value={form.student_to_be_prayed || ''}
                onChange={(e) => updateField('student_to_be_prayed', e.target.value)}
                placeholder="Student name..."
                className="w-full text-xs py-1.5 px-2.5 rounded-md disabled:opacity-50"
                style={inputStyle}
              />
            </div>
          </div>
        </div>

        {/* Collapsible Section 2: Morning Door Greeter */}
        <div className="rounded-lg border overflow-hidden" style={{ borderColor: theme.border, background: theme.cardBg }}>
          <button
            type="button"
            onClick={() => toggleSection('greeter')}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
            style={{ background: theme.subtleBg }}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-xs" style={{ color: theme.textPrimary }}>
                Morning Door Greeter
              </span>
              {greeterTime && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded" style={{ background: theme.cardBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}>
                  <FontAwesomeIcon icon={faClock} className="text-[9px]" />
                  <span>{greeterTime}</span>
                </span>
              )}
              {conflictGroupsMap.greeter && (
                <FontAwesomeIcon icon={faExclamationTriangle} className="text-[11px]" style={{ color: theme.redText }} />
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                style={{
                  background: formCounts.greeter > 0 ? theme.greenBg : theme.cardBg,
                  color: formCounts.greeter > 0 ? theme.greenText : theme.textSecondary,
                  border: `1px solid ${theme.border}`,
                }}
              >
                {formCounts.greeter}/2
              </span>
              <FontAwesomeIcon
                icon={faChevronDown}
                className="text-[11px]"
                style={{
                  color: theme.textSecondary,
                  transform: openSections.greeter ? 'rotate(180deg)' : 'none',
                  transition: 'transform 140ms ease',
                }}
              />
            </div>
          </button>

          {openSections.greeter && (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t" style={{ borderColor: theme.border }}>
              {renderPicker('greeter_1st_floor_user_id', '1st Floor')}
              {renderPicker('greeter_2nd_floor_user_id', '2nd Floor')}
            </div>
          )}
        </div>

        {/* Collapsible Section 3: Break Duty */}
        <div className="rounded-lg border overflow-hidden" style={{ borderColor: theme.border, background: theme.cardBg }}>
          <button
            type="button"
            onClick={() => toggleSection('break')}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
            style={{ background: theme.subtleBg }}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-xs" style={{ color: theme.textPrimary }}>
                Break Duty
              </span>
              {breakTime && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded" style={{ background: theme.cardBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}>
                  <FontAwesomeIcon icon={faClock} className="text-[9px]" />
                  <span>{breakTime}</span>
                </span>
              )}
              {conflictGroupsMap.break && (
                <FontAwesomeIcon icon={faExclamationTriangle} className="text-[11px]" style={{ color: theme.redText }} />
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                style={{
                  background: formCounts.breakDuty > 0 ? theme.greenBg : theme.cardBg,
                  color: formCounts.breakDuty > 0 ? theme.greenText : theme.textSecondary,
                  border: `1px solid ${theme.border}`,
                }}
              >
                {formCounts.breakDuty}/4
              </span>
              <FontAwesomeIcon
                icon={faChevronDown}
                className="text-[11px]"
                style={{
                  color: theme.textSecondary,
                  transform: openSections.break ? 'rotate(180deg)' : 'none',
                  transition: 'transform 140ms ease',
                }}
              />
            </div>
          </button>

          {openSections.break && (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t" style={{ borderColor: theme.border }}>
              {renderPicker('break_canteen_user_id', 'Canteen')}
              {renderPicker('break_pe_field_user_id', 'PE Field')}
              {renderPicker('break_2nd_floor_user_id', '2nd Floor')}
              {renderPicker('break_3rd_floor_user_id', '3rd Floor')}
            </div>
          )}
        </div>

        {/* Collapsible Section 4: Lunch Duty */}
        <div className="rounded-lg border overflow-hidden" style={{ borderColor: theme.border, background: theme.cardBg }}>
          <button
            type="button"
            onClick={() => toggleSection('lunch')}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
            style={{ background: theme.subtleBg }}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-xs" style={{ color: theme.textPrimary }}>
                Lunch Duty
              </span>
              {lunchTime && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded" style={{ background: theme.cardBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}>
                  <FontAwesomeIcon icon={faClock} className="text-[9px]" />
                  <span>{lunchTime}</span>
                </span>
              )}
              {conflictGroupsMap.lunch && (
                <FontAwesomeIcon icon={faExclamationTriangle} className="text-[11px]" style={{ color: theme.redText }} />
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                style={{
                  background: formCounts.lunch > 0 ? theme.greenBg : theme.cardBg,
                  color: formCounts.lunch > 0 ? theme.greenText : theme.textSecondary,
                  border: `1px solid ${theme.border}`,
                }}
              >
                {formCounts.lunch}/4
              </span>
              <FontAwesomeIcon
                icon={faChevronDown}
                className="text-[11px]"
                style={{
                  color: theme.textSecondary,
                  transform: openSections.lunch ? 'rotate(180deg)' : 'none',
                  transition: 'transform 140ms ease',
                }}
              />
            </div>
          </button>

          {openSections.lunch && (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t" style={{ borderColor: theme.border }}>
              {renderPicker('lunch_canteen_user_id', 'Canteen')}
              {renderPicker('lunch_pe_field_user_id', 'PE Field')}
              {renderPicker('lunch_2nd_floor_user_id', '2nd Floor')}
              {renderPicker('lunch_3rd_floor_user_id', '3rd Floor')}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t" style={{ borderColor: theme.border }}>
          <div>
            {existingRow?.id && (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium" style={{ color: theme.redText }}>
                    Delete this schedule?
                  </span>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => onDelete?.(existingRow.id)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50"
                    style={{ background: theme.redBg, color: theme.redText, border: `1px solid ${theme.redText}` }}
                  >
                    {deleting ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1.5 text-xs rounded-md cursor-pointer"
                    style={btnSecondaryStyle}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md cursor-pointer"
                  style={{ color: theme.redText, border: `1px solid ${theme.border}`, background: theme.cardBg }}
                >
                  <FontAwesomeIcon icon={faTrash} className="text-[11px]" />
                  <span>Delete</span>
                </button>
              )
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer"
              style={btnSecondaryStyle}
            >
              Close
            </button>
            {!isHolidayLocked && (
              <button
                type="button"
                disabled={saving || deleting}
                onClick={() =>
                  onSave?.({
                    dateStr,
                    existingId: existingRow?.id ?? null,
                    fields: {
                      ...form,
                      teacher_to_be_prayed: form.teacher_to_be_prayed || '',
                      student_to_be_prayed: form.student_to_be_prayed || '',
                    },
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50"
                style={btnPrimaryStyle}
              >
                <FontAwesomeIcon icon={saving ? faRotate : faSave} spin={saving} />
                <span>{saving ? 'Saving...' : 'Save Schedule'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
