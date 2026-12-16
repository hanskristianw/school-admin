import { fetchAllRows } from './utils.js'

/**
 * Pick the academic year ID covering `refDateIso` (YYYY-MM-DD), falling back
 * to the latest year whose start_date <= refDateIso, or years[0].
 */
export function pickAcademicYearIdForDate(years = [], refDateIso) {
  if (!Array.isArray(years) || years.length === 0) return null
  const ref = refDateIso ? String(refDateIso).slice(0, 10) : ''

  if (ref) {
    const exact = years.find((y) => {
      const start = y.start_date ? String(y.start_date).slice(0, 10) : ''
      const end = y.end_date ? String(y.end_date).slice(0, 10) : ''
      return start && end && start <= ref && end >= ref
    })
    if (exact) return exact.year_id

    const started = years
      .filter((y) => y.start_date && String(y.start_date).slice(0, 10) <= ref)
      .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)))
    if (started.length > 0) return started[0].year_id
  }

  return years[0]?.year_id ?? null
}

/**
 * Resolve active Homeroom Teachers (Wali Kelas 1 & Wali Kelas 2 / Co-Teacher)
 * for all involved students, scoped to the academic year matching `incidentDate`.
 */
export async function resolveHomeroomRecipientsForStudents(
  supabase,
  { studentUserIds = [], incidentDate = null } = {}
) {
  const uniqueStudentIds = Array.from(
    new Set(
      (studentUserIds || [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  )

  if (!supabase || uniqueStudentIds.length === 0) {
    return { homeroomUsers: [], emails: [], matchedClasses: [], targetYearId: null }
  }

  const refDate = incidentDate
    ? String(incidentDate).slice(0, 10)
    : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })

  const [yearRows, enrollmentRows] = await Promise.all([
    fetchAllRows((from, to) =>
      supabase
        .from('year')
        .select('year_id, year_name, start_date, end_date')
        .order('start_date', { ascending: false })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from('detail_siswa')
        .select('detail_siswa_user_id, detail_siswa_kelas_id')
        .in('detail_siswa_user_id', uniqueStudentIds)
        .range(from, to)
    ),
  ])

  const targetYearId = pickAcademicYearIdForDate(yearRows || [], refDate)
  const yearStartById = new Map(
    (yearRows || []).map((y) => [Number(y.year_id), y.start_date ? String(y.start_date).slice(0, 10) : ''])
  )

  const uniqueKelasIds = Array.from(
    new Set(
      (enrollmentRows || [])
        .map((e) => Number(e.detail_siswa_kelas_id))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  )

  if (uniqueKelasIds.length === 0) {
    return { homeroomUsers: [], emails: [], matchedClasses: [], targetYearId }
  }

  const kelasRows = await fetchAllRows((from, to) =>
    supabase
      .from('kelas')
      .select('kelas_id, kelas_nama, kelas_year_id, kelas_unit_id, kelas_user_id, kelas_user_id_2')
      .in('kelas_id', uniqueKelasIds)
      .range(from, to)
  )

  const kelasById = new Map((kelasRows || []).map((k) => [Number(k.kelas_id), k]))
  const enrollmentsByStudent = new Map()
  ;(enrollmentRows || []).forEach((e) => {
    const sid = Number(e.detail_siswa_user_id)
    const kid = Number(e.detail_siswa_kelas_id)
    const kelasObj = kelasById.get(kid)
    if (!kelasObj) return
    if (!enrollmentsByStudent.has(sid)) enrollmentsByStudent.set(sid, [])
    enrollmentsByStudent.get(sid).push(kelasObj)
  })

  const matchedClassesMap = new Map()
  const teacherIds = new Set()

  uniqueStudentIds.forEach((sid) => {
    const studentClasses = enrollmentsByStudent.get(sid) || []
    if (studentClasses.length === 0) return

    let selected = targetYearId !== null
      ? studentClasses.filter((k) => Number(k.kelas_year_id) === Number(targetYearId))
      : []

    if (selected.length === 0) {
      const sorted = [...studentClasses].sort((a, b) => {
        const sA = yearStartById.get(Number(a.kelas_year_id)) || ''
        const sB = yearStartById.get(Number(b.kelas_year_id)) || ''
        return sB.localeCompare(sA)
      })
      const latestYearId = sorted[0]?.kelas_year_id
      selected = sorted.filter((k) => Number(k.kelas_year_id) === Number(latestYearId))
    }

    selected.forEach((k) => {
      matchedClassesMap.set(Number(k.kelas_id), k)
      if (k.kelas_user_id) teacherIds.add(Number(k.kelas_user_id))
      if (k.kelas_user_id_2) teacherIds.add(Number(k.kelas_user_id_2))
    })
  })

  const uniqueTeacherIds = Array.from(teacherIds).filter((id) => Number.isFinite(id) && id > 0)
  const matchedClasses = Array.from(matchedClassesMap.values())

  if (uniqueTeacherIds.length === 0) {
    return { homeroomUsers: [], emails: [], matchedClasses, targetYearId }
  }

  const teacherUsers = await fetchAllRows((from, to) =>
    supabase
      .from('users')
      .select('user_id, user_email, user_nama_depan, user_nama_belakang, is_active, resign_date')
      .in('user_id', uniqueTeacherIds)
      .range(from, to)
  )

  const emailSet = new Set()
  const homeroomUsers = []

  ;(teacherUsers || []).forEach((u) => {
    if (!u || u.is_active === false) return
    if (u.resign_date && String(u.resign_date).slice(0, 10) <= refDate) return
    const cleanEmail = String(u.user_email || '').trim().toLowerCase()
    if (!cleanEmail || !cleanEmail.includes('@')) return

    if (!emailSet.has(cleanEmail)) {
      emailSet.add(cleanEmail)
      homeroomUsers.push({
        user_id: Number(u.user_id),
        user_email: cleanEmail,
        name: `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim() || cleanEmail,
      })
    }
  })

  return {
    homeroomUsers,
    emails: Array.from(emailSet),
    matchedClasses,
    targetYearId,
  }
}
