import { supabase } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/utils'

/**
 * Exact 4 PYP report attendance categories matching the PYP report card & preview.
 * Status values intentionally reuse `kelas_attendance.status` constraint values.
 */
export const PYP_ATTENDANCE_STATUS_OPTIONS = [
  {
    value: 'hadir',
    label: 'Present',
    code: 'P',
    lightBg: '#DCFCE7',
    lightText: '#15803D',
    lightBorder: '#86EFAC',
    darkBg: 'rgba(34, 197, 94, 0.18)',
    darkText: '#4ADE80',
    darkBorder: '#22C55E'
  },
  {
    value: 'tidak_hadir',
    label: 'Absent',
    code: 'A',
    lightBg: '#FEE2E2',
    lightText: '#DC2626',
    lightBorder: '#FCA5A5',
    darkBg: 'rgba(239, 68, 68, 0.15)',
    darkText: '#F87171',
    darkBorder: 'rgba(248, 113, 113, 0.4)'
  },
  {
    value: 'terlambat',
    label: 'Late',
    code: 'L',
    lightBg: '#FEF3C7',
    lightText: '#CA8A04',
    lightBorder: '#FDE047',
    darkBg: 'rgba(234, 179, 8, 0.15)',
    darkText: '#FACC15',
    darkBorder: 'rgba(250, 204, 21, 0.4)'
  },
  {
    value: 'ijin',
    label: 'Excused',
    code: 'E',
    lightBg: '#E0E7FF',
    lightText: '#4F46E5',
    lightBorder: '#A5B4FC',
    darkBg: 'rgba(99, 102, 241, 0.18)',
    darkText: '#818CF8',
    darkBorder: 'rgba(129, 140, 248, 0.4)'
  }
]

/**
 * Resolve Semester 1 (Jul-Dec) or Semester 2 (Jan-Jun) calendar bounds from an academic year label (e.g. "2026/2027").
 */
export function getPypSemesterDateRange(yearName, semester) {
  const match = String(yearName || '').match(/(\d{4})/)
  if (!match) return null
  const startYear = parseInt(match[1], 10)
  const sem = Number(semester)
  if (!Number.isFinite(startYear)) return null

  if (sem === 1) {
    return { startDate: `${startYear}-07-01`, endDate: `${startYear}-12-31` }
  }
  if (sem === 2) {
    return { startDate: `${startYear + 1}-01-01`, endDate: `${startYear + 1}-06-30` }
  }
  return null
}

/**
 * Automatic PYP report attendance sync takes effect starting in Academic Year 2026/2027 Semester 2.
 * 2026/2027 Semester 1 and earlier academic years remain strictly manual in `mentor_comment`.
 */
export function isPypAutoAttendanceEnabled(yearName, semester) {
  const match = String(yearName || '').match(/(\d{4})/)
  if (!match) return false
  const startYear = parseInt(match[1], 10)
  const sem = Number(semester)
  if (!Number.isFinite(startYear) || !Number.isFinite(sem)) return false
  return startYear > 2026 || (startYear === 2026 && sem >= 2)
}

/**
 * Aggregate raw `kelas_attendance` rows into the 4 PYP report attendance counters.
 * Confirmed PYP rules:
 * - `hadir` -> Present
 * - `terlambat` -> both Late and Present
 * - `ijin` -> Excused only (NOT counted as Present)
 * - `tidak_hadir` -> Absent
 * - Dates strictly after `resignDate` are excluded.
 */
export function computePypAttendanceCountsFromRows(rows, resignDate = null) {
  const counts = { absent: 0, present: 0, late: 0, excused: 0, totalRows: 0 }
  if (!Array.isArray(rows) || rows.length === 0) return counts

  const resignBoundary = resignDate ? String(resignDate).slice(0, 10) : null

  for (const r of rows) {
    if (!r) continue
    if (resignBoundary && r.tanggal && String(r.tanggal).slice(0, 10) > resignBoundary) {
      continue
    }
    counts.totalRows++
    switch (r.status) {
      case 'hadir':
        counts.present++
        break
      case 'terlambat':
        counts.late++
        counts.present++
        break
      case 'ijin':
        counts.excused++
        break
      case 'tidak_hadir':
        counts.absent++
        break
      // Defensive handling if a non-PYP status ever appears in legacy data
      case 'sakit':
        counts.excused++
        break
      case 'pulang_cepat':
        counts.present++
        break
      default:
        break
    }
  }

  return counts
}

/**
 * Fetch and compute PYP semester attendance totals keyed by student `user_id`.
 * Uses chunked `fetchAllRows` pagination so classes exceeding 1,000 rows are never truncated.
 */
export async function fetchPypSemesterAttendanceByUserId({
  kelasId,
  yearName,
  semester,
  students = null
}) {
  const byUserId = new Map()
  if (!kelasId || !isPypAutoAttendanceEnabled(yearName, semester)) {
    return { enabled: false, byUserId }
  }

  const range = getPypSemesterDateRange(yearName, semester)
  if (!range) {
    return { enabled: false, byUserId }
  }

  const cid = Number(kelasId)
  const attRows = await fetchAllRows((from, to) =>
    supabase
      .from('kelas_attendance')
      .select('id, detail_siswa_id, tanggal, status')
      .eq('kelas_id', cid)
      .gte('tanggal', range.startDate)
      .lte('tanggal', range.endDate)
      .order('id', { ascending: true })
      .range(from, to)
  )

  if (!attRows || attRows.length === 0) {
    return { enabled: true, byUserId }
  }

  // Build detail_siswa_id -> { user_id, resign_date } lookup
  const detailMap = new Map()
  if (Array.isArray(students) && students.length > 0 && students.every(s => s.detail_siswa_id && s.user_id)) {
    for (const s of students) {
      detailMap.set(Number(s.detail_siswa_id), {
        user_id: Number(s.user_id),
        resign_date: s.resign_date || null
      })
    }
  } else {
    const dsRows = await fetchAllRows((from, to) =>
      supabase
        .from('detail_siswa')
        .select('detail_siswa_id, detail_siswa_user_id')
        .eq('detail_siswa_kelas_id', cid)
        .order('detail_siswa_id', { ascending: true })
        .range(from, to)
    )
    const uids = [...new Set((dsRows || []).map(d => d.detail_siswa_user_id).filter(Boolean))]
    const resignByUser = new Map()
    if (uids.length > 0) {
      const { data: uRows } = await supabase
        .from('users')
        .select('user_id, resign_date')
        .in('user_id', uids)
      for (const u of (uRows || [])) {
        resignByUser.set(Number(u.user_id), u.resign_date || null)
      }
    }
    for (const d of (dsRows || [])) {
      if (!d.detail_siswa_user_id) continue
      const uid = Number(d.detail_siswa_user_id)
      detailMap.set(Number(d.detail_siswa_id), {
        user_id: uid,
        resign_date: resignByUser.get(uid) || null
      })
    }
  }

  // Group attendance rows by user_id
  const rowsByUser = new Map()
  for (const row of attRows) {
    const meta = detailMap.get(Number(row.detail_siswa_id))
    if (!meta) continue
    if (!rowsByUser.has(meta.user_id)) {
      rowsByUser.set(meta.user_id, { rows: [], resignDate: meta.resign_date })
    }
    rowsByUser.get(meta.user_id).rows.push(row)
  }

  for (const [uid, entry] of rowsByUser.entries()) {
    byUserId.set(uid, computePypAttendanceCountsFromRows(entry.rows, entry.resignDate))
  }

  return { enabled: true, byUserId }
}
