const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function getLocalDateStr(date = new Date()) {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function getLocalMonthStr(date = new Date()) {
  return getLocalDateStr(date).slice(0, 7)
}

export function shiftIsoDate(dateStr, deltaDays) {
  if (!dateStr) return ''
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return ''
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return dt.toISOString().slice(0, 10)
}

export function getMondayOfWeek(dateStr) {
  if (!dateStr) return ''
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return ''
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay()
  const diffToMon = day === 0 ? -6 : 1 - day
  dt.setUTCDate(dt.getUTCDate() + diffToMon)
  return dt.toISOString().slice(0, 10)
}

export function getMonthDateBounds(monthStr) {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return null
  const [y, m] = monthStr.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  return {
    startDate: `${monthStr}-01`,
    endDate: `${monthStr}-${String(lastDay).padStart(2, '0')}`,
  }
}

export function formatDateLabel(dateStr) {
  if (!dateStr) return { formatted: '', dayName: '' }
  const dt = new Date(String(dateStr).slice(0, 10) + 'T00:00:00Z')
  if (Number.isNaN(dt.getTime())) return { formatted: dateStr, dayName: '' }

  const dayName = DAY_NAMES[dt.getUTCDay()]
  const dayNum = String(dt.getUTCDate()).padStart(2, '0')
  const monthName = MONTH_NAMES[dt.getUTCMonth()]
  const yearNum = dt.getUTCFullYear()

  return {
    formatted: `${dayNum} ${monthName} ${yearNum}`,
    dayName,
  }
}

/**
 * Pick the active academic year matching today's local date, falling back
 * to the most recent year whose start_date <= todayStr, or years[0].
 */
export function pickActiveAcademicYear(years = [], todayStr = getLocalDateStr()) {
  if (!Array.isArray(years) || years.length === 0) return null

  const active = years.find((y) => {
    const start = y.start_date ? String(y.start_date).slice(0, 10) : ''
    const end = y.end_date ? String(y.end_date).slice(0, 10) : ''
    return start && end && start <= todayStr && end >= todayStr
  })
  if (active) return active

  const started = years
    .filter((y) => y.start_date && String(y.start_date).slice(0, 10) <= todayStr)
    .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)))
  if (started.length > 0) return started[0]

  return years[0]
}

export const DEFAULT_DUTY_SETTINGS = {
  devotion: { startTime: '07:30', endTime: '08:00', reminderMins: 60 },
  greeter: { startTime: '07:30', endTime: '08:00', reminderMins: 30 },
  break: { startTime: '09:45', endTime: '10:15', reminderMins: 15 },
  lunch: { startTime: '12:30', endTime: '13:00', reminderMins: 15 },
}

export const DUTY_SLOTS = [
  { field: 'devotion_leader_user_id', group: 'devotion', label: 'Devotion Leader', shortLabel: 'Devotion' },
  { field: 'greeter_1st_floor_user_id', group: 'greeter', label: 'Greeter 1st Floor', shortLabel: '1st Floor' },
  { field: 'greeter_2nd_floor_user_id', group: 'greeter', label: 'Greeter 2nd Floor', shortLabel: '2nd Floor' },
  { field: 'break_canteen_user_id', group: 'break', label: 'Break Canteen', shortLabel: 'Canteen' },
  { field: 'break_pe_field_user_id', group: 'break', label: 'Break PE Field', shortLabel: 'PE Field' },
  { field: 'break_2nd_floor_user_id', group: 'break', label: 'Break 2nd Floor', shortLabel: '2nd Floor' },
  { field: 'break_3rd_floor_user_id', group: 'break', label: 'Break 3rd Floor', shortLabel: '3rd Floor' },
  { field: 'lunch_canteen_user_id', group: 'lunch', label: 'Lunch Canteen', shortLabel: 'Canteen' },
  { field: 'lunch_pe_field_user_id', group: 'lunch', label: 'Lunch PE Field', shortLabel: 'PE Field' },
  { field: 'lunch_2nd_floor_user_id', group: 'lunch', label: 'Lunch 2nd Floor', shortLabel: '2nd Floor' },
  { field: 'lunch_3rd_floor_user_id', group: 'lunch', label: 'Lunch 3rd Floor', shortLabel: '3rd Floor' },
]

export const DUTY_USER_FIELDS = DUTY_SLOTS.map((s) => s.field)

export function resolveUnitSlotTimes(allDbDutySettings = [], targetUnitId = 'global') {
  const result = {
    devotion: { ...DEFAULT_DUTY_SETTINGS.devotion },
    greeter: { ...DEFAULT_DUTY_SETTINGS.greeter },
    break: { ...DEFAULT_DUTY_SETTINGS.break },
    lunch: { ...DEFAULT_DUTY_SETTINGS.lunch },
  }

  const applyRow = (baseKey, item) => {
    if (!result[baseKey] || !item) return
    result[baseKey] = {
      startTime: item.start_time ? String(item.start_time).slice(0, 5) : result[baseKey].startTime,
      endTime: item.end_time ? String(item.end_time).slice(0, 5) : result[baseKey].endTime,
      reminderMins: item.reminder_minutes_before ?? result[baseKey].reminderMins,
    }
  }

  ;(allDbDutySettings || []).forEach((item) => {
    if (['devotion', 'greeter', 'break', 'lunch'].includes(item.slot_key)) {
      applyRow(item.slot_key, item)
    }
  })

  if (targetUnitId && targetUnitId !== 'global') {
    const suffix = `_unit_${targetUnitId}`
    ;(allDbDutySettings || []).forEach((item) => {
      if (item.slot_key && item.slot_key.endsWith(suffix)) {
        const baseKey = item.slot_key.replace(suffix, '')
        applyRow(baseKey, item)
      }
    })
  }

  return result
}

export function formatTimeRangeShort(startTime, endTime) {
  const fmt = (t) => (t ? String(t).slice(0, 5).replace(':', '.') : '')
  const s = fmt(startTime)
  const e = fmt(endTime)
  if (!s && !e) return ''
  if (s && e) return `${s}–${e}`
  return s || e
}

function toMins(timeStr) {
  if (!timeStr) return null
  const [h, m] = String(timeStr).split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return h * 60 + m
}

function timesOverlap(slotA, slotB) {
  if (!slotA || !slotB) return true
  const sA = toMins(slotA.startTime)
  const eA = toMins(slotA.endTime) ?? (sA !== null ? sA + 30 : null)
  const sB = toMins(slotB.startTime)
  const eB = toMins(slotB.endTime) ?? (sB !== null ? sB + 30 : null)
  if (sA === null || sB === null) return true
  return sA < eB && sB < eA
}

/**
 * Detect same-day overlapping double-bookings in Greeter, Break, Lunch,
 * and cross Devotion/Greeter when their configured time windows overlap.
 */
export function detectRowConflicts(row, resolvedSettings = DEFAULT_DUTY_SETTINGS) {
  const conflictFields = new Set()
  const conflicts = []
  if (!row) return { conflictFields, conflicts }

  const groups = [
    {
      name: 'Morning Greeter',
      fields: timesOverlap(resolvedSettings.devotion, resolvedSettings.greeter)
        ? ['devotion_leader_user_id', 'greeter_1st_floor_user_id', 'greeter_2nd_floor_user_id']
        : ['greeter_1st_floor_user_id', 'greeter_2nd_floor_user_id'],
    },
    {
      name: 'Break Duty',
      fields: [
        'break_canteen_user_id',
        'break_pe_field_user_id',
        'break_2nd_floor_user_id',
        'break_3rd_floor_user_id',
      ],
    },
    {
      name: 'Lunch Duty',
      fields: [
        'lunch_canteen_user_id',
        'lunch_pe_field_user_id',
        'lunch_2nd_floor_user_id',
        'lunch_3rd_floor_user_id',
      ],
    },
  ]

  groups.forEach((grp) => {
    const byUser = new Map()
    grp.fields.forEach((f) => {
      const val = row[f]
      if (!val) return
      const uid = Number(val)
      if (!byUser.has(uid)) byUser.set(uid, [])
      byUser.get(uid).push(f)
    })

    byUser.forEach((fields, userId) => {
      if (fields.length > 1) {
        fields.forEach((f) => conflictFields.add(f))
        conflicts.push({ userId, group: grp.name, fields })
      }
    })
  })

  return { conflictFields, conflicts }
}

export function computeWorkloadStats(rows = [], staffById = new Map(), resolvedSettings = DEFAULT_DUTY_SETTINGS) {
  const perUser = new Map()
  let filledSlots = 0
  let conflictCount = 0
  const totalSlots = (rows || []).length * DUTY_SLOTS.length

  ;(rows || []).forEach((row) => {
    const rowConflicts = detectRowConflicts(row, resolvedSettings)
    conflictCount += rowConflicts.conflicts.length

    DUTY_SLOTS.forEach((slot) => {
      const uid = row[slot.field]
      if (!uid) return
      filledSlots += 1
      const numId = Number(uid)
      if (!perUser.has(numId)) {
        const info = staffById.get(numId)
        perUser.set(numId, {
          id: numId,
          name: info?.cleanName || `User #${numId}`,
          unitName: info?.unitName || '',
          roleName: info?.roleName || '',
          devotion: 0,
          greeter: 0,
          breakDuty: 0,
          lunch: 0,
          total: 0,
        })
      }
      const stat = perUser.get(numId)
      if (slot.group === 'devotion') stat.devotion += 1
      else if (slot.group === 'greeter') stat.greeter += 1
      else if (slot.group === 'break') stat.breakDuty += 1
      else if (slot.group === 'lunch') stat.lunch += 1
      stat.total += 1
    })
  })

  const staffStats = Array.from(perUser.values()).sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total
    return a.name.localeCompare(b.name)
  })

  return {
    totalDays: (rows || []).length,
    filledSlots,
    totalSlots,
    fillRate: totalSlots > 0 ? Math.round((filledSlots / totalSlots) * 100) : 0,
    conflictCount,
    staffStats,
  }
}

export function escapeCsvCell(val) {
  const str = String(val ?? '')
  return `"${str.replace(/"/g, '""')}"`
}

export function buildDutyCsv(rows = [], staffById = new Map(), unitName = '') {
  const headers = [
    'Unit',
    'Date',
    'Day',
    'Devotion Leader',
    'Teacher to Be Prayed For',
    'Student to Be Prayed For',
    'Greeter 1st Floor',
    'Greeter 2nd Floor',
    'Break Canteen',
    'Break PE Field',
    'Break 2nd Floor',
    'Break 3rd Floor',
    'Lunch Canteen',
    'Lunch PE Field',
    'Lunch 2nd Floor',
    'Lunch 3rd Floor',
  ]

  const getCleanName = (id) => {
    if (!id) return ''
    return staffById.get(Number(id))?.cleanName || ''
  }

  const lines = [headers.map(escapeCsvCell).join(',')]
  ;(rows || []).forEach((r) => {
    const { formatted, dayName } = formatDateLabel(r.duty_date)
    const cells = [
      unitName || '',
      formatted,
      dayName,
      getCleanName(r.devotion_leader_user_id),
      r.teacher_to_be_prayed || '',
      r.student_to_be_prayed || '',
      getCleanName(r.greeter_1st_floor_user_id),
      getCleanName(r.greeter_2nd_floor_user_id),
      getCleanName(r.break_canteen_user_id),
      getCleanName(r.break_pe_field_user_id),
      getCleanName(r.break_2nd_floor_user_id),
      getCleanName(r.break_3rd_floor_user_id),
      getCleanName(r.lunch_canteen_user_id),
      getCleanName(r.lunch_pe_field_user_id),
      getCleanName(r.lunch_2nd_floor_user_id),
      getCleanName(r.lunch_3rd_floor_user_id),
    ]
    lines.push(cells.map(escapeCsvCell).join(','))
  })

  return '\uFEFF' + lines.join('\n')
}

const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export function shiftMonthStr(monthStr, deltaMonths) {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return getLocalMonthStr()
  const [y, m] = monthStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1))
  return dt.toISOString().slice(0, 7)
}

export function formatMonthHeading(monthStr) {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr || ''
  const [y, m] = monthStr.split('-').map(Number)
  const name = FULL_MONTH_NAMES[m - 1] || ''
  return `${name} ${y}`.trim()
}

export function findAcademicYearForMonth(years = [], monthStr) {
  if (!Array.isArray(years) || years.length === 0 || !monthStr) return null
  const bounds = getMonthDateBounds(monthStr)
  if (!bounds) return null

  const midDate = `${monthStr}-15`
  const byMid = years.find((y) => {
    const start = y.start_date ? String(y.start_date).slice(0, 10) : ''
    const end = y.end_date ? String(y.end_date).slice(0, 10) : ''
    return start && end && start <= midDate && end >= midDate
  })
  if (byMid) return byMid

  return (
    years.find((y) => {
      const start = y.start_date ? String(y.start_date).slice(0, 10) : ''
      const end = y.end_date ? String(y.end_date).slice(0, 10) : ''
      return start && end && start <= bounds.endDate && end >= bounds.startDate
    }) || null
  )
}

/**
 * Build a 5-column (Mon–Fri) monthly calendar matrix for `monthStr` (YYYY-MM).
 * Only includes workweeks containing at least one Mon–Fri date inside `monthStr`.
 */
export function buildMonthWorkweekGrid(monthStr) {
  const bounds = getMonthDateBounds(monthStr)
  if (!bounds) return []

  const firstMon = getMondayOfWeek(bounds.startDate)
  const lastMon = getMondayOfWeek(bounds.endDate)
  if (!firstMon || !lastMon) return []

  const weeks = []
  let cursorMon = firstMon
  for (let w = 0; w < 8 && cursorMon <= lastMon; w++) {
    const row = []
    let hasInMonthWeekday = false
    for (let d = 0; d < 5; d++) {
      const dateStr = shiftIsoDate(cursorMon, d)
      const inCurrentMonth = dateStr.slice(0, 7) === monthStr
      if (inCurrentMonth) hasInMonthWeekday = true
      row.push({
        dateStr,
        dayNum: parseInt(dateStr.slice(8, 10), 10),
        inCurrentMonth,
      })
    }
    if (hasInMonthWeekday) {
      weeks.push(row)
    }
    cursorMon = shiftIsoDate(cursorMon, 7)
  }

  return weeks
}

export function countSectionFilled(row) {
  if (!row) {
    return { devotion: 0, greeter: 0, breakDuty: 0, lunch: 0, total: 0, hasNonDevotion: false }
  }
  const devotion = row.devotion_leader_user_id ? 1 : 0
  const greeter =
    (row.greeter_1st_floor_user_id ? 1 : 0) +
    (row.greeter_2nd_floor_user_id ? 1 : 0)
  const breakDuty =
    (row.break_canteen_user_id ? 1 : 0) +
    (row.break_pe_field_user_id ? 1 : 0) +
    (row.break_2nd_floor_user_id ? 1 : 0) +
    (row.break_3rd_floor_user_id ? 1 : 0)
  const lunch =
    (row.lunch_canteen_user_id ? 1 : 0) +
    (row.lunch_pe_field_user_id ? 1 : 0) +
    (row.lunch_2nd_floor_user_id ? 1 : 0) +
    (row.lunch_3rd_floor_user_id ? 1 : 0)

  const total = devotion + greeter + breakDuty + lunch
  return {
    devotion,
    greeter,
    breakDuty,
    lunch,
    total,
    hasNonDevotion: greeter + breakDuty + lunch > 0,
  }
}

export function sortSchoolUnitsFirst(units = []) {
  return [...(units || [])].sort((a, b) => {
    const aSchool = Boolean(a.is_school)
    const bSchool = Boolean(b.is_school)
    if (aSchool !== bSchool) return aSchool ? -1 : 1
    return Number(a.unit_id) - Number(b.unit_id)
  })
}
