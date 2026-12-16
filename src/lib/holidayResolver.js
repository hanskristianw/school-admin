import { fetchAllRows } from './utils.js'

export const MYP_ACADEMIC_ROLE_IDS = [1, 2, 5, 6, 7]
export const PYP_ACADEMIC_ROLE_IDS = [15, 23, 24]
export const SCHOOL_WIDE_ACADEMIC_ROLE_IDS = [4, 16]
export const OPERATIONAL_OFFICE_ROLE_IDS = [8, 9, 10, 11, 12, 18, 19, 20]
export const ALL_ACADEMIC_ROLE_IDS = [
  ...MYP_ACADEMIC_ROLE_IDS,
  ...PYP_ACADEMIC_ROLE_IDS,
  ...SCHOOL_WIDE_ACADEMIC_ROLE_IDS,
]

const MYP_SET = new Set(MYP_ACADEMIC_ROLE_IDS)
const PYP_SET = new Set(PYP_ACADEMIC_ROLE_IDS)
const ACADEMIC_SET = new Set(ALL_ACADEMIC_ROLE_IDS)

/**
 * Determine whether a holiday for the given role_id should affect students by default.
 * Global (null/undefined) and teaching/academic leadership roles default to true;
 * non-teaching operational staff roles default to false unless manually overridden.
 */
export function isDefaultStudentAffectingRole(roleId) {
  if (roleId === null || roleId === undefined || roleId === '') return true
  return ACADEMIC_SET.has(Number(roleId))
}

/**
 * Return the unit scope ('all' | 'myp' | 'pyp') implied by a staff role_id.
 */
export function getHolidayUnitScope(roleId) {
  if (roleId === null || roleId === undefined || roleId === '') return 'all'
  const num = Number(roleId)
  if (MYP_SET.has(num)) return 'myp'
  if (PYP_SET.has(num)) return 'pyp'
  return 'all'
}

/**
 * Resolve whether a school_holidays row affects students, supporting both the
 * explicit `affects_students` column and graceful fallback when not yet migrated.
 */
export function holidayRowAffectsStudents(row) {
  if (!row) return false
  if (typeof row.affects_students === 'boolean') return row.affects_students
  return isDefaultStudentAffectingRole(row.role_id)
}

function parseIsoLocal(iso) {
  if (!iso || typeof iso !== 'string') return null
  const parts = iso.slice(0, 10).split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null
  return new Date(parts[0], parts[1] - 1, parts[2])
}

function formatIsoLocal(dateObj) {
  const yyyy = dateObj.getFullYear()
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0')
  const dd = String(dateObj.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/**
 * Expand [startIso, endIso] into sorted local `YYYY-MM-DD` strings, optionally clamped
 * to [clampStart, clampEnd] and capped at 400 days to prevent runaway loops.
 */
export function expandIsoDateRange(startIso, endIso, clampStart = null, clampEnd = null) {
  const rawStart = startIso ? String(startIso).slice(0, 10) : ''
  const rawEnd = endIso ? String(endIso).slice(0, 10) : rawStart
  if (!rawStart) return []

  const effectiveStart = clampStart && rawStart < clampStart ? clampStart : rawStart
  const effectiveEnd = clampEnd && rawEnd > clampEnd ? clampEnd : rawEnd
  if (effectiveEnd < effectiveStart) return []

  const cursor = parseIsoLocal(effectiveStart)
  const endDate = parseIsoLocal(effectiveEnd)
  if (!cursor || !endDate) return []

  const dates = []
  for (let i = 0; i < 400 && cursor <= endDate; i++) {
    dates.push(formatIsoLocal(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return dates
}

/**
 * Combine multiple unit scopes observed on the same date into a single effective scope.
 */
function combineScopes(scopesSet) {
  if (!scopesSet || scopesSet.size === 0 || scopesSet.has('all')) return 'all'
  if (scopesSet.has('myp') && scopesSet.has('pyp')) return 'all'
  if (scopesSet.has('myp')) return 'myp'
  if (scopesSet.has('pyp')) return 'pyp'
  return 'all'
}

function classIdsForScope(unitScope, kelasMetaList = []) {
  if (unitScope === 'all') return []
  return (kelasMetaList || [])
    .filter((k) => {
      if (unitScope === 'myp') return k.is_myp === true || Number(k.kelas_unit_id) === 2
      if (unitScope === 'pyp') return k.is_myp === false && Number(k.kelas_unit_id) === 1
      return false
    })
    .map((k) => Number(k.kelas_id))
    .filter((id) => !Number.isNaN(id))
}

/**
 * Determine whether a merged exception entry applies to a specific class.
 */
export function resolveHolidayAppliesToKelas(ex, { kelasId = null, kelasUnitId = null, isMyp = null } = {}) {
  if (!ex) return false
  if (ex.affects_all_kelas) return true

  if (kelasId !== null && kelasId !== undefined && Array.isArray(ex.affected_kelas_ids)) {
    if (ex.affected_kelas_ids.map(Number).includes(Number(kelasId))) {
      return true
    }
  }

  if (ex._unitScope === 'myp') {
    return isMyp === true || Number(kelasUnitId) === 2
  }
  if (ex._unitScope === 'pyp') {
    return (isMyp === false && Number(kelasUnitId) === 1) || (isMyp === null && Number(kelasUnitId) === 1)
  }

  return false
}

/**
 * Pure merge & deduplication of explicit `timetable_exception` rows with expanded
 * `school_holidays` (`affects_students`) and `special_day_rules` (`scope_type='all'`, `is_work_day=false`).
 */
export function expandAndMergeStudentExceptions({
  startDate,
  endDate,
  timetableExceptions = [],
  schoolHolidays = [],
  specialDayRules = [],
  kelasMetaList = [],
}) {
  const result = []
  const explicitGlobalHolidayDates = new Set()

  ;(timetableExceptions || []).forEach((ex) => {
    if (!ex || !ex.exception_date) return
    const dateIso = String(ex.exception_date).slice(0, 10)
    if (startDate && dateIso < startDate) return
    if (endDate && dateIso > endDate) return
    if (ex.exception_type === 'holiday' && ex.affects_all_kelas) {
      explicitGlobalHolidayDates.add(dateIso)
    }
    result.push({
      ...ex,
      exception_date: dateIso,
      source: 'timetable_exception',
      is_synced: false,
      _unitScope: ex.affects_all_kelas ? 'all' : null,
    })
  })

  // Aggregate school_holidays per date so multiple teaching-role rows merge cleanly into 1 entry
  const staffByDate = new Map()
  ;(schoolHolidays || []).forEach((h) => {
    if (!holidayRowAffectsStudents(h)) return
    const dates = expandIsoDateRange(h.date_start || h.date, h.date_end || h.date_start || h.date, startDate, endDate)
    const scope = getHolidayUnitScope(h.role_id)
    const label = String(h.name || '').trim() || 'School Holiday'

    dates.forEach((dateIso) => {
      if (explicitGlobalHolidayDates.has(dateIso)) return
      if (!staffByDate.has(dateIso)) {
        staffByDate.set(dateIso, {
          labels: new Set(),
          scopes: new Set(),
          firstId: h.id,
        })
      }
      const bucket = staffByDate.get(dateIso)
      bucket.labels.add(label)
      bucket.scopes.add(scope)
    })
  })

  // Merge special_day_rules where ALL staff are non-working (is_work_day === false)
  ;(specialDayRules || []).forEach((sr) => {
    if (!sr || sr.scope_type !== 'all' || sr.is_work_day !== false || !sr.tanggal) return
    const dateIso = String(sr.tanggal).slice(0, 10)
    if (startDate && dateIso < startDate) return
    if (endDate && dateIso > endDate) return
    if (explicitGlobalHolidayDates.has(dateIso)) return

    const label = String(sr.keterangan || '').trim() || 'School Holiday'
    if (!staffByDate.has(dateIso)) {
      staffByDate.set(dateIso, {
        labels: new Set([label]),
        scopes: new Set(['all']),
        firstId: `sr_${sr.id}`,
        source: 'special_day_rules',
      })
    } else {
      const bucket = staffByDate.get(dateIso)
      bucket.labels.add(label)
      bucket.scopes.add('all')
    }
  })

  staffByDate.forEach((bucket, dateIso) => {
    const unitScope = combineScopes(bucket.scopes)
    const affectsAll = unitScope === 'all'
    const affectedKelasIds = affectsAll ? null : classIdsForScope(unitScope, kelasMetaList)
    const mergedLabel = Array.from(bucket.labels).join(' / ')

    result.push({
      exception_id: `sync_${bucket.firstId}_${dateIso}`,
      exception_date: dateIso,
      exception_label: mergedLabel,
      exception_type: 'holiday',
      start_time: null,
      end_time: null,
      affects_all_kelas: affectsAll,
      affected_kelas_ids: affectedKelasIds,
      note: 'Synced from Staff Holidays',
      source: bucket.source || 'school_holidays',
      is_synced: true,
      _unitScope: unitScope,
    })
  })

  result.sort((a, b) => {
    if (a.exception_date !== b.exception_date) {
      return a.exception_date.localeCompare(b.exception_date)
    }
    if (a.exception_type !== b.exception_type) {
      return a.exception_type === 'holiday' ? -1 : 1
    }
    return String(a.exception_label || '').localeCompare(String(b.exception_label || ''))
  })

  return result
}

/**
 * Fetch and merge all effective exceptions/holidays in [startDate, endDate] across:
 * 1) `timetable_exception`
 * 2) `school_holidays` (where `affects_students` resolves to true)
 * 3) `special_day_rules` (where `scope_type = 'all'` AND `is_work_day = false`)
 */
export async function fetchEffectiveExceptionsForRange(
  supabase,
  {
    startDate,
    endDate,
    includeEvents = true,
    kelasId = null,
    kelasUnitId = null,
    isMyp = null,
    kelasMetaList = null,
  } = {}
) {
  if (!supabase || !startDate || !endDate) return []

  const [exRows, holidayRows, srRows, fetchedKelasList] = await Promise.all([
    fetchAllRows((from, to) => {
      let q = supabase
        .from('timetable_exception')
        .select('*')
        .gte('exception_date', startDate)
        .lte('exception_date', endDate)
        .order('exception_date', { ascending: true })
        .range(from, to)
      if (!includeEvents) {
        q = q.eq('exception_type', 'holiday')
      }
      return q
    }),
    fetchAllRows((from, to) =>
      supabase
        .from('school_holidays')
        .select('*')
        .lte('date_start', endDate)
        .gte('date_end', startDate)
        .order('date_start', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from('special_day_rules')
        .select('id, tanggal, scope_type, role_id, user_id, is_work_day, keterangan')
        .eq('scope_type', 'all')
        .eq('is_work_day', false)
        .gte('tanggal', startDate)
        .lte('tanggal', endDate)
        .order('tanggal', { ascending: true })
        .range(from, to)
    ),
    kelasMetaList
      ? Promise.resolve(kelasMetaList)
      : Promise.all([
          fetchAllRows((from, to) =>
            supabase
              .from('kelas')
              .select('kelas_id, kelas_unit_id')
              .range(from, to)
          ),
          supabase.from('unit').select('unit_id, is_myp'),
        ]).then(([kelasRows, unitRes]) => {
          const unitIsMyp = new Map((unitRes?.data || []).map((u) => [Number(u.unit_id), Boolean(u.is_myp)]))
          return (kelasRows || []).map((k) => ({
            kelas_id: k.kelas_id,
            kelas_unit_id: k.kelas_unit_id,
            is_myp: unitIsMyp.get(Number(k.kelas_unit_id)) ?? Number(k.kelas_unit_id) === 2,
          }))
        }),
  ])

  const normalizedKelasMeta = (fetchedKelasList || []).map((k) => ({
    kelas_id: k.kelas_id,
    kelas_unit_id: k.kelas_unit_id,
    is_myp: typeof k.is_myp === 'boolean' ? k.is_myp : Boolean(k.unit?.is_myp),
  }))

  let resolvedUnitId = kelasUnitId
  let resolvedIsMyp = isMyp
  if (kelasId !== null && kelasId !== undefined && (resolvedUnitId === null || resolvedIsMyp === null)) {
    const found = normalizedKelasMeta.find((k) => Number(k.kelas_id) === Number(kelasId))
    if (found) {
      if (resolvedUnitId === null || resolvedUnitId === undefined) resolvedUnitId = found.kelas_unit_id
      if (resolvedIsMyp === null || resolvedIsMyp === undefined) resolvedIsMyp = found.is_myp
    }
  }

  const merged = expandAndMergeStudentExceptions({
    startDate,
    endDate,
    timetableExceptions: exRows || [],
    schoolHolidays: holidayRows || [],
    specialDayRules: srRows || [],
    kelasMetaList: normalizedKelasMeta,
  })

  if (kelasId !== null && kelasId !== undefined) {
    return merged.filter((ex) =>
      resolveHolidayAppliesToKelas(ex, {
        kelasId,
        kelasUnitId: resolvedUnitId,
        isMyp: resolvedIsMyp,
      })
    )
  }

  return merged
}

/**
 * Build grouped read-only summaries of Staff Holidays & Special Day Rules that apply
 * to student timetables, for display inside `/data/timetable` (Exceptions tab).
 */
export async function fetchSyncedHolidayPeriodsForDisplay(supabase) {
  if (!supabase) return []

  const [holidayRows, srRows] = await Promise.all([
    fetchAllRows((from, to) =>
      supabase
        .from('school_holidays')
        .select('*')
        .order('date_start', { ascending: false })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from('special_day_rules')
        .select('id, tanggal, scope_type, is_work_day, keterangan')
        .eq('scope_type', 'all')
        .eq('is_work_day', false)
        .order('tanggal', { ascending: false })
        .range(from, to)
    ),
  ])

  const periodMap = new Map()
  ;(holidayRows || []).forEach((h) => {
    if (!holidayRowAffectsStudents(h)) return
    const start = String(h.date_start || h.date || '').slice(0, 10)
    const end = String(h.date_end || start).slice(0, 10)
    const name = String(h.name || '').trim() || 'School Holiday'
    if (!start) return

    const key = `${start}|${end}|${name}`
    if (!periodMap.has(key)) {
      periodMap.set(key, {
        id: `sh_${h.id}`,
        source: 'school_holidays',
        label: name,
        date_start: start,
        date_end: end,
        scopes: new Set(),
        roleCount: 0,
        isGlobal: false,
      })
    }
    const entry = periodMap.get(key)
    entry.scopes.add(getHolidayUnitScope(h.role_id))
    entry.roleCount += 1
    if (h.role_id === null || h.role_id === undefined) entry.isGlobal = true
  })

  const periods = Array.from(periodMap.values()).map((p) => ({
    id: p.id,
    source: p.source,
    label: p.label,
    date_start: p.date_start,
    date_end: p.date_end,
    unitScope: combineScopes(p.scopes),
    roleCount: p.roleCount,
    isGlobal: p.isGlobal,
  }))

  ;(srRows || []).forEach((sr) => {
    if (!sr.tanggal) return
    const dt = String(sr.tanggal).slice(0, 10)
    periods.push({
      id: `sr_${sr.id}`,
      source: 'special_day_rules',
      label: String(sr.keterangan || '').trim() || 'Staff Off-Day',
      date_start: dt,
      date_end: dt,
      unitScope: 'all',
      roleCount: 0,
      isGlobal: true,
    })
  })

  periods.sort((a, b) => {
    if (b.date_start !== a.date_start) return b.date_start.localeCompare(a.date_start)
    return a.label.localeCompare(b.label)
  })

  return periods
}

const OPERATIONAL_OFFICE_ROLE_SET = new Set(OPERATIONAL_OFFICE_ROLE_IDS)

/**
 * Determine whether a merged holiday/exception entry applies to a specific school unit.
 */
export function resolveHolidayAppliesToUnit(ex, { unitId, isMyp = false, unitKelasIds = null } = {}) {
  if (!ex) return false
  if (ex.affects_all_kelas) return true

  if (ex._unitScope === 'myp') {
    return isMyp === true || Number(unitId) === 2
  }
  if (ex._unitScope === 'pyp') {
    return Number(unitId) === 1 || (!isMyp && Number(unitId) === 1)
  }

  if (Array.isArray(ex.affected_kelas_ids) && unitKelasIds instanceof Set && unitKelasIds.size > 0) {
    return ex.affected_kelas_ids.some((id) => unitKelasIds.has(Number(id)))
  }

  return false
}

function addUnitHolidayEntry(holidayMap, dateIso, label, source) {
  const cleanLabel = String(label || '').trim() || 'Holiday'
  if (!holidayMap.has(dateIso)) {
    holidayMap.set(dateIso, {
      label: cleanLabel,
      source,
      type: 'holiday',
      _labels: new Set([cleanLabel]),
    })
  } else {
    const existing = holidayMap.get(dateIso)
    existing._labels.add(cleanLabel)
    existing.label = Array.from(existing._labels).join(' / ')
  }
}

/**
 * Build a Map<YYYY-MM-DD, { label, source, type: 'holiday' }> for a given unit over [startDate, endDate].
 * - School units (PYP/MYP/DP): merges student holidays from timetable_exception + school_holidays + all-staff special_day_rules.
 * - Non-school units (Operational): includes global holidays, all-staff special_day_rules, and dates where
 *   >= 3 distinct OPERATIONAL_OFFICE_ROLE_IDS roles have a school_holidays row.
 */
export function buildUnitHolidayMap({
  startDate,
  endDate,
  unitId,
  isSchool = true,
  isMyp = false,
  timetableExceptions = [],
  schoolHolidays = [],
  specialDayRules = [],
  kelasMetaList = [],
} = {}) {
  const holidayMap = new Map()
  if (!startDate || !endDate) return holidayMap

  if (isSchool) {
    const unitKelasIds = new Set(
      (kelasMetaList || [])
        .filter((k) => Number(k.kelas_unit_id) === Number(unitId))
        .map((k) => Number(k.kelas_id))
        .filter((id) => !Number.isNaN(id))
    )

    const merged = expandAndMergeStudentExceptions({
      startDate,
      endDate,
      timetableExceptions,
      schoolHolidays,
      specialDayRules,
      kelasMetaList,
    })

    merged.forEach((ex) => {
      if (ex.exception_type !== 'holiday') return
      if (!resolveHolidayAppliesToUnit(ex, { unitId, isMyp, unitKelasIds })) return
      addUnitHolidayEntry(holidayMap, ex.exception_date, ex.exception_label, ex.source || 'holiday')
    })
  } else {
    const opRolesByDate = new Map()

    ;(schoolHolidays || []).forEach((h) => {
      if (!h) return
      const dates = expandIsoDateRange(h.date_start || h.date, h.date_end || h.date_start || h.date, startDate, endDate)
      const label = String(h.name || '').trim() || 'Holiday'
      const isGlobal = h.role_id === null || h.role_id === undefined || h.role_id === ''
      const roleNum = isGlobal ? null : Number(h.role_id)

      dates.forEach((dateIso) => {
        if (isGlobal) {
          addUnitHolidayEntry(holidayMap, dateIso, label, 'school_holidays')
          return
        }
        if (OPERATIONAL_OFFICE_ROLE_SET.has(roleNum)) {
          if (!opRolesByDate.has(dateIso)) {
            opRolesByDate.set(dateIso, { roles: new Set(), labels: new Set() })
          }
          const bucket = opRolesByDate.get(dateIso)
          bucket.roles.add(roleNum)
          bucket.labels.add(label)
        }
      })
    })

    opRolesByDate.forEach((bucket, dateIso) => {
      if (bucket.roles.size >= 3) {
        addUnitHolidayEntry(holidayMap, dateIso, Array.from(bucket.labels).join(' / '), 'school_holidays')
      }
    })

    ;(specialDayRules || []).forEach((sr) => {
      if (!sr || sr.scope_type !== 'all' || sr.is_work_day !== false || !sr.tanggal) return
      const dateIso = String(sr.tanggal).slice(0, 10)
      if (dateIso < startDate || dateIso > endDate) return
      addUnitHolidayEntry(holidayMap, dateIso, sr.keterangan || 'Staff Off-Day', 'special_day_rules')
    })
  }

  // Strip internal _labels Set from returned entries
  holidayMap.forEach((entry, key) => {
    holidayMap.set(key, {
      label: entry.label,
      source: entry.source,
      type: entry.type,
    })
  })

  return holidayMap
}

/**
 * Fetch holidays and build a unit-aware Map<YYYY-MM-DD, { label, source, type: 'holiday' }> over [startDate, endDate].
 */
export async function fetchUnitHolidayMap(
  supabase,
  { startDate, endDate, unitId, isSchool = true, isMyp = false } = {}
) {
  if (!supabase || !startDate || !endDate) return new Map()

  const [exRows, holidayRows, srRows, kelasMetaList] = await Promise.all([
    isSchool
      ? fetchAllRows((from, to) =>
          supabase
            .from('timetable_exception')
            .select('*')
            .eq('exception_type', 'holiday')
            .gte('exception_date', startDate)
            .lte('exception_date', endDate)
            .order('exception_date', { ascending: true })
            .range(from, to)
        )
      : Promise.resolve([]),
    fetchAllRows((from, to) =>
      supabase
        .from('school_holidays')
        .select('*')
        .lte('date_start', endDate)
        .gte('date_end', startDate)
        .order('date_start', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from('special_day_rules')
        .select('id, tanggal, scope_type, role_id, user_id, is_work_day, keterangan')
        .eq('scope_type', 'all')
        .eq('is_work_day', false)
        .gte('tanggal', startDate)
        .lte('tanggal', endDate)
        .order('tanggal', { ascending: true })
        .range(from, to)
    ),
    isSchool
      ? Promise.all([
          fetchAllRows((from, to) =>
            supabase
              .from('kelas')
              .select('kelas_id, kelas_unit_id')
              .range(from, to)
          ),
          supabase.from('unit').select('unit_id, is_myp'),
        ]).then(([kelasRows, unitRes]) => {
          const unitIsMyp = new Map((unitRes?.data || []).map((u) => [Number(u.unit_id), Boolean(u.is_myp)]))
          return (kelasRows || []).map((k) => ({
            kelas_id: k.kelas_id,
            kelas_unit_id: k.kelas_unit_id,
            is_myp: unitIsMyp.get(Number(k.kelas_unit_id)) ?? Number(k.kelas_unit_id) === 2,
          }))
        })
      : Promise.resolve([]),
  ])

  return buildUnitHolidayMap({
    startDate,
    endDate,
    unitId,
    isSchool,
    isMyp,
    timetableExceptions: exRows || [],
    schoolHolidays: holidayRows || [],
    specialDayRules: srRows || [],
    kelasMetaList: kelasMetaList || [],
  })
}
