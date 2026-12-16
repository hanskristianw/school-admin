'use client'

import { formatDateLabel, formatTimeRangeShort, DEFAULT_DUTY_SETTINGS } from '../lib/dutyHelpers'

/**
 * Clean A4-landscape print-only sheet rendered alongside the screen view
 * so window.print() outputs crisp plain-text assignments without buttons or <select> boxes.
 */
export default function DutyPrintSheet({
  rows = [],
  staffById = new Map(),
  holidayMap = new Map(),
  resolvedSettings = DEFAULT_DUTY_SETTINGS,
  unitName = '',
  yearName = '',
  monthLabel = '',
}) {
  const getStaffName = (id) => {
    if (!id) return '—'
    return staffById.get(Number(id))?.cleanName || `User #${id}`
  }

  const devotionTime = formatTimeRangeShort(resolvedSettings?.devotion?.startTime, resolvedSettings?.devotion?.endTime)
  const greeterTime = formatTimeRangeShort(resolvedSettings?.greeter?.startTime, resolvedSettings?.greeter?.endTime)
  const breakTime = formatTimeRangeShort(resolvedSettings?.break?.startTime, resolvedSettings?.break?.endTime)
  const lunchTime = formatTimeRangeShort(resolvedSettings?.lunch?.startTime, resolvedSettings?.lunch?.endTime)

  return (
    <div className="hidden print:block text-black bg-white p-0">
      <style jsx global>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 8mm;
          }
          body {
            background: #ffffff !important;
            color: #111827 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `}</style>

      <div className="flex items-baseline justify-between border-b border-gray-800 pb-2 mb-3">
        <div>
          <h1 className="text-base font-bold tracking-tight">
            Duty &amp; Devotion Schedule{unitName ? ` — Unit ${unitName}` : ''}
          </h1>
          <p className="text-[11px] text-gray-600">
            Academic Year {yearName || '—'} · Period: {monthLabel || 'All Dates'}
          </p>
        </div>
        <div className="text-[10px] text-gray-500 font-mono">
          {rows.length} row(s)
        </div>
      </div>

      <table className="w-full border-collapse text-[9px] leading-tight">
        <thead>
          <tr className="bg-gray-100 text-center font-bold uppercase">
            <th colSpan={2} className="border border-gray-400 py-1 px-1.5">Date &amp; Day</th>
            <th colSpan={3} className="border border-gray-400 py-1 px-1.5">
              Devotion &amp; Prayer {devotionTime ? `(${devotionTime})` : ''}
            </th>
            <th colSpan={2} className="border border-gray-400 py-1 px-1.5">
              Door Greeter {greeterTime ? `(${greeterTime})` : ''}
            </th>
            <th colSpan={4} className="border border-gray-400 py-1 px-1.5">
              Break Duty {breakTime ? `(${breakTime})` : ''}
            </th>
            <th colSpan={4} className="border border-gray-400 py-1 px-1.5">
              Lunch Duty {lunchTime ? `(${lunchTime})` : ''}
            </th>
          </tr>
          <tr className="bg-gray-50 text-left font-semibold">
            <th className="border border-gray-400 py-1 px-1.5">Date</th>
            <th className="border border-gray-400 py-1 px-1.5">Day</th>
            <th className="border border-gray-400 py-1 px-1.5">Leader</th>
            <th className="border border-gray-400 py-1 px-1.5">Teacher Prayed</th>
            <th className="border border-gray-400 py-1 px-1.5">Student Prayed</th>
            <th className="border border-gray-400 py-1 px-1.5">1st Fl</th>
            <th className="border border-gray-400 py-1 px-1.5">2nd Fl</th>
            <th className="border border-gray-400 py-1 px-1.5">Canteen</th>
            <th className="border border-gray-400 py-1 px-1.5">PE Field</th>
            <th className="border border-gray-400 py-1 px-1.5">2nd Fl</th>
            <th className="border border-gray-400 py-1 px-1.5">3rd Fl</th>
            <th className="border border-gray-400 py-1 px-1.5">Canteen</th>
            <th className="border border-gray-400 py-1 px-1.5">PE Field</th>
            <th className="border border-gray-400 py-1 px-1.5">2nd Fl</th>
            <th className="border border-gray-400 py-1 px-1.5">3rd Fl</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const { formatted, dayName } = formatDateLabel(r.duty_date)
            const holiday = holidayMap.get(String(r.duty_date).slice(0, 10))
            return (
              <tr key={r.id} className={holiday ? 'bg-red-50' : ''}>
                <td className="border border-gray-300 py-1 px-1.5 font-mono whitespace-nowrap">
                  <div>{formatted}</div>
                  {holiday && (
                    <div className="text-[8px] font-sans text-red-700 font-semibold">
                      Holiday: {holiday.label}
                    </div>
                  )}
                </td>
                <td className="border border-gray-300 py-1 px-1.5 whitespace-nowrap">{dayName}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.devotion_leader_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{r.teacher_to_be_prayed || '—'}</td>
                <td className="border border-gray-300 py-1 px-1.5">{r.student_to_be_prayed || '—'}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.greeter_1st_floor_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.greeter_2nd_floor_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.break_canteen_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.break_pe_field_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.break_2nd_floor_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.break_3rd_floor_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.lunch_canteen_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.lunch_pe_field_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.lunch_2nd_floor_user_id)}</td>
                <td className="border border-gray-300 py-1 px-1.5">{getStaffName(r.lunch_3rd_floor_user_id)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
