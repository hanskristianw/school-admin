'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/utils'
import { useTheme } from '@/lib/theme'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faTrophy, faMedal, faAward, faUsers, faChartLine, faBook, faLock
} from '@fortawesome/free-solid-svg-icons'

function chunkArray(arr, size = 150) {
  const chunks = []
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size))
  return chunks
}

/**
 * Returns true if the student has a resign_date on or before the given academic year's end_date.
 * Students who resigned during/before an academic year are excluded from that year (and later years),
 * while remaining visible in earlier completed academic years prior to their resignation.
 */
function isResignedInOrBeforeYear(user, yearObj) {
  if (!user?.resign_date) return false
  const resignStr = String(user.resign_date).slice(0, 10)
  const yearEnd = yearObj?.end_date ? String(yearObj.end_date).slice(0, 10) : null
  if (!yearEnd) return true
  return resignStr <= yearEnd
}

/**
 * Computes per-criterion A/B/C/D MYP achievement levels using rounded averages
 * across all assessments in the semester, matching the official MYP report card PDF.
 */
function calcCriteriaLevels(gradeRows) {
  const pick = (arr) => arr.filter(v => v !== null && v !== undefined)
  const avgRound = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null)
  return {
    A: avgRound(pick(gradeRows.map(g => g.criterion_a_grade))),
    B: avgRound(pick(gradeRows.map(g => g.criterion_b_grade))),
    C: avgRound(pick(gradeRows.map(g => g.criterion_c_grade))),
    D: avgRound(pick(gradeRows.map(g => g.criterion_d_grade)))
  }
}

/**
 * Converts per-criterion rounded averages into an IB MYP final grade (1-7)
 * using subject custom boundaries or scaled standard MYP boundaries.
 */
function calcIBScore(gradeRows, customBounds) {
  const cr = calcCriteriaLevels(gradeRows)
  const vals = [cr.A, cr.B, cr.C, cr.D].filter(v => v !== null)
  if (!vals.length) return null
  const total = vals.reduce((a, b) => a + b, 0)
  const scale = vals.length / 4
  const b = (customBounds && customBounds.length === 6)
    ? customBounds
    : [5, 9, 14, 18, 23, 27].map(v => Math.round(v * scale))
  if (total <= b[0]) return 1
  if (total <= b[1]) return 2
  if (total <= b[2]) return 3
  if (total <= b[3]) return 4
  if (total <= b[4]) return 5
  if (total <= b[5]) return 6
  return 7
}

/**
 * Aggregates student-level criterion averages per subject for Tab 03 benchmarks.
 */
function aggregateSubjectCriteria(printableDks, gradeRows, assDkMap) {
  const dkSubjMap = new Map(printableDks.map(dk => [dk.detail_kelas_id, dk.subject]))
  const bySubjStu = new Map()

  for (const g of gradeRows) {
    const dkId = assDkMap[g.assessment_id]
    const subj = dkSubjMap.get(dkId)
    if (!subj) continue
    const sid = subj.subject_id
    const stuKey = `${g.detail_siswa_id}_${dkId}`
    if (!bySubjStu.has(sid)) bySubjStu.set(sid, new Map())
    const stuMap = bySubjStu.get(sid)
    if (!stuMap.has(stuKey)) stuMap.set(stuKey, [])
    stuMap.get(stuKey).push(g)
  }

  const out = {}
  const mean = (arr) => (arr.length ? +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2) : null)

  for (const dk of printableDks) {
    const sid = dk.subject.subject_id
    if (out[sid]) continue
    const stuMap = bySubjStu.get(sid) || new Map()
    const mA = [], mB = [], mC = [], mD = []
    for (const rows of stuMap.values()) {
      const cr = calcCriteriaLevels(rows)
      if (cr.A !== null) mA.push(cr.A)
      if (cr.B !== null) mB.push(cr.B)
      if (cr.C !== null) mC.push(cr.C)
      if (cr.D !== null) mD.push(cr.D)
    }
    out[sid] = {
      name: dk.subject.subject_name,
      avgA: mean(mA),
      avgB: mean(mB),
      avgC: mean(mC),
      avgD: mean(mD),
      hasA: mA.length > 0,
      hasB: mB.length > 0,
      hasC: mC.length > 0,
      hasD: mD.length > 0
    }
  }
  return out
}

/**
 * Fetches all assessment rows (regular semester + annual semester 0 for Community Project)
 * and all corresponding assessment_grades rows using chunked pagination.
 */
async function fetchPrintableAssessmentsAndGrades(printableDks, semNum) {
  const regularDkIds = printableDks.filter(dk => !dk.subject?.is_community_project).map(dk => dk.detail_kelas_id)
  const cpDkSet = new Set(printableDks.filter(dk => dk.subject?.is_community_project).map(dk => dk.detail_kelas_id))
  const allDkIds = printableDks.map(dk => dk.detail_kelas_id)
  if (!allDkIds.length) return { assDkMap: {}, gradeRows: [] }

  const semestersToFetch = cpDkSet.size > 0 ? [semNum, 0] : [semNum]
  let assRows = []
  for (const dkChunk of chunkArray(allDkIds, 150)) {
    const chunkAss = await fetchAllRows((from, to) =>
      supabase
        .from('assessment')
        .select('assessment_id, assessment_detail_kelas_id, assessment_semester')
        .in('assessment_detail_kelas_id', dkChunk)
        .in('assessment_status', [0, 1, 3])
        .in('assessment_semester', semestersToFetch)
        .order('assessment_id', { ascending: true })
        .range(from, to)
    )
    assRows = assRows.concat(chunkAss)
  }

  const regularSet = new Set(regularDkIds)
  const validAssessments = assRows.filter(a => {
    const isCp = cpDkSet.has(a.assessment_detail_kelas_id)
    if (isCp) return Number(a.assessment_semester) === 0
    return regularSet.has(a.assessment_detail_kelas_id) && Number(a.assessment_semester) === semNum
  })

  const assIds = validAssessments.map(a => a.assessment_id)
  const assDkMap = Object.fromEntries(validAssessments.map(a => [a.assessment_id, a.assessment_detail_kelas_id]))
  if (!assIds.length) return { assDkMap, gradeRows: [] }

  let gradeRows = []
  for (const idChunk of chunkArray(assIds, 150)) {
    const rows = await fetchAllRows((from, to) =>
      supabase
        .from('assessment_grades')
        .select('grade_id, assessment_id, detail_siswa_id, criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade')
        .in('assessment_id', idChunk)
        .order('grade_id', { ascending: true })
        .range(from, to)
    )
    gradeRows = gradeRows.concat(rows)
  }

  return { assDkMap, gradeRows }
}

// ── Minimalist Sub-components ────────────────────────────────────────────────
function RankBadge({ rank, isDark, theme }) {
  if (rank === null || rank === undefined) {
    return (
      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded border"
        style={{ borderColor: theme.border, color: theme.textSecondary }}>
        —
      </span>
    )
  }
  if (rank === 1) {
    return (
      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded border inline-flex items-center gap-1"
        style={{ background: isDark ? '#2A2618' : '#FBF3DB', color: isDark ? '#C4A24A' : '#956400', borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#EAEAEA' }}>
        <FontAwesomeIcon icon={faTrophy} className="text-[10px]" />
        <span>1ST</span>
      </span>
    )
  }
  if (rank === 2) {
    return (
      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded border inline-flex items-center gap-1"
        style={{ background: isDark ? '#1D1C21' : '#F7F6F3', color: isDark ? '#F0EFE9' : '#2F3437', borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#EAEAEA' }}>
        <FontAwesomeIcon icon={faMedal} className="text-[10px]" />
        <span>2ND</span>
      </span>
    )
  }
  if (rank === 3) {
    return (
      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded border inline-flex items-center gap-1"
        style={{ background: isDark ? '#3A281E' : '#FDF2E9', color: isDark ? '#E59866' : '#B9770E', borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#EAEAEA' }}>
        <FontAwesomeIcon icon={faAward} className="text-[10px]" />
        <span>3RD</span>
      </span>
    )
  }
  return (
    <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded border"
      style={{ borderColor: isDark ? 'rgba(255,255,255,0.06)' : '#EAEAEA', background: isDark ? 'transparent' : '#FAFAFA', color: theme.textSecondary }}>
      #{rank}
    </span>
  )
}

function ScorePill({ score, theme, isDark }) {
  if (score === null || score === undefined) return <span className="font-mono text-xs" style={{ color: theme.textSecondary }}>—</span>

  const getStyle = (s) => {
    if (s >= 6) return { bg: isDark ? '#1E2E1E' : '#EDF3EC', text: isDark ? '#7BAF7B' : '#346538' }
    if (s >= 4) return { bg: isDark ? '#1A2F3D' : '#E1F3FE', text: isDark ? '#7CB8DC' : '#1F6C9F' }
    if (s === 3) return { bg: isDark ? '#2A2618' : '#FBF3DB', text: isDark ? '#C4A24A' : '#956400' }
    return { bg: isDark ? '#3A1E1E' : '#FDEBEC', text: isDark ? '#DC8585' : '#9F2F2D' }
  }

  const c = getStyle(score)
  return (
    <span
      className="font-mono text-xs font-bold px-2 py-0.5 rounded border"
      style={{ background: c.bg, color: c.text, borderColor: theme.border }}
    >
      {score}
    </span>
  )
}

function Avatar({ name, photo, size = 32, theme }) {
  const [imgError, setImgError] = useState(false)
  useEffect(() => { setImgError(false) }, [photo])

  const initials = name ? name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() : '?'

  if (photo && !imgError) {
    return (
      <img
        src={photo}
        alt={name || ''}
        onError={() => setImgError(true)}
        style={{ width: size, height: size, borderRadius: '4px', objectFit: 'cover', flexShrink: 0, border: `1px solid ${theme.border}` }}
      />
    )
  }
  return (
    <span
      className="font-mono font-bold flex items-center justify-center rounded border flex-shrink-0"
      style={{
        width: size,
        height: size,
        borderRadius: '4px',
        background: theme.subtleBg,
        color: theme.textPrimary,
        borderColor: theme.border,
        fontSize: size * 0.38
      }}
    >
      {initials}
    </span>
  )
}

function StatCard({ label, value, icon, theme }) {
  return (
    <div
      className="p-4 rounded border flex-1 min-w-[150px] transition-all"
      style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '6px' }}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="font-mono text-[10px] uppercase tracking-wider font-semibold" style={{ color: theme.textSecondary }}>
          {label}
        </span>
        <span className="text-xs" style={{ color: theme.textSecondary }}>
          <FontAwesomeIcon icon={icon} />
        </span>
      </div>
      <p className="font-mono text-2xl font-bold tracking-tight" style={{ color: theme.textPrimary }}>
        {value}
      </p>
    </div>
  )
}

function FilterSelect({ label, value, onChange, disabled, children, theme }) {
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <label className="text-xs font-medium" style={{ color: theme.textSecondary }}>
        {label}
      </label>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        className="w-full rounded-md border outline-none transition-colors"
        style={{
          background: theme.inputBg,
          borderColor: theme.border,
          color: value ? theme.textPrimary : theme.textSecondary,
          borderRadius: '6px',
          fontSize: '13px',
          padding: '8px 12px',
          height: '38px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.5 : 1
        }}
      >
        {children}
      </select>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════════════════
export default function RankPage() {
  const { theme, isDark } = useTheme()
  const router = useRouter()

  const [authState, setAuthState] = useState('checking') // 'checking' | 'allowed' | 'denied'
  const [mypUnitIds, setMypUnitIds] = useState([])
  const [mypClassesAll, setMypClassesAll] = useState([])
  const [years, setYears] = useState([])
  const [kelasOptions, setKelasOptions] = useState([])
  const [selYear, setSelYear] = useState('')
  const [selSem, setSelSem] = useState('')
  const [selKelas, setSelKelas] = useState('')

  const [rankData, setRankData] = useState([])
  const [subjects, setSubjects] = useState([])
  const [gradedSubjectsCount, setGradedSubjectsCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [criteriaData, setCriteriaData] = useState({})
  const [schoolCriteria, setSchoolCriteria] = useState({})
  const [schoolLoading, setSchoolLoading] = useState(false)
  const [schoolLoaded, setSchoolLoaded] = useState(false)
  const [viewMode, setViewMode] = useState('overall') // 'overall' | 'subject' | 'stats'

  const genReqIdRef = useRef(0)
  const schoolReqIdRef = useRef(0)

  // Auth & initial MYP metadata bootstrap
  useEffect(() => {
    let active = true
    const init = async () => {
      try {
        const rawId = localStorage.getItem('kr_id')
        const uid = rawId ? parseInt(rawId, 10) : NaN
        if (!rawId || Number.isNaN(uid)) {
          router.replace('/login')
          return
        }

        const { data: userData } = await supabase
          .from('users')
          .select('user_id, role:user_role_id(is_admin, is_teacher, is_principal, is_counselor, is_curriculum, is_student)')
          .eq('user_id', uid)
          .maybeSingle()
        if (!active) return

        const role = userData?.role
        const allowed = Boolean(role && !role.is_student && (role.is_admin || role.is_teacher || role.is_principal || role.is_counselor || role.is_curriculum))
        if (!allowed) {
          setAuthState('denied')
          return
        }
        setAuthState('allowed')

        const [{ data: mypUnits }, allYears, allClasses] = await Promise.all([
          supabase.from('unit').select('unit_id').eq('is_myp', true),
          fetchAllRows((from, to) =>
            supabase.from('year').select('year_id, year_name, start_date, end_date').order('year_name', { ascending: false }).range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase.from('kelas').select('kelas_id, kelas_nama, kelas_year_id, kelas_unit_id').order('kelas_nama').range(from, to)
          )
        ])
        if (!active) return

        const unitIds = (mypUnits || []).map(u => u.unit_id)
        const unitIdSet = new Set(unitIds)
        const mypClasses = allClasses.filter(k => unitIdSet.has(k.kelas_unit_id))
        const mypYearIdSet = new Set(mypClasses.map(k => k.kelas_year_id))
        const mypYears = allYears.filter(y => mypYearIdSet.has(y.year_id))

        setMypUnitIds(unitIds)
        setMypClassesAll(mypClasses)
        setYears(mypYears)
        if (mypYears.length > 0) {
          setSelYear(prev => prev || String(mypYears[0].year_id))
          setSelSem(prev => prev || '1')
        }
      } catch (e) {
        console.error('[Rank] Init error:', e)
        if (active) setErrorMsg(e.message || 'Failed to initialize page.')
      }
    }
    init()
    return () => { active = false }
  }, [router])

  // Populate Target Class strictly from MYP classes for the selected year
  useEffect(() => {
    if (!selYear) {
      setKelasOptions([])
      setSelKelas('')
      return
    }
    const filtered = mypClassesAll.filter(k => String(k.kelas_year_id) === String(selYear))
    setKelasOptions(filtered)
    setSelKelas('')
  }, [selYear, mypClassesAll])

  // Reset computed state when filters change
  useEffect(() => {
    setRankData([])
    setSubjects([])
    setGradedSubjectsCount(0)
    setErrorMsg('')
    setCriteriaData({})
    setSchoolCriteria({})
    setSchoolLoaded(false)
  }, [selYear, selSem, selKelas])

  const canGenerate = Boolean(selYear && selSem && selKelas)
  const yearName = years.find(y => String(y.year_id) === String(selYear))?.year_name || ''
  const kelasName = kelasOptions.find(k => String(k.kelas_id) === String(selKelas))?.kelas_nama || ''

  const handleGenerate = async () => {
    if (!canGenerate) return
    const reqId = ++genReqIdRef.current
    setLoading(true)
    setRankData([])
    setSubjects([])
    setGradedSubjectsCount(0)
    setErrorMsg('')
    setCriteriaData({})
    setSchoolCriteria({})
    setSchoolLoaded(false)

    try {
      // 1. Registered students in class (chunked)
      const siswaData = await fetchAllRows((from, to) =>
        supabase
          .from('detail_siswa')
          .select('detail_siswa_id, detail_siswa_user_id')
          .eq('detail_siswa_kelas_id', selKelas)
          .order('detail_siswa_id', { ascending: true })
          .range(from, to)
      )
      if (reqId !== genReqIdRef.current) return
      if (!siswaData.length) {
        setErrorMsg('No students registered in this class cohort.')
        return
      }

      const userIds = siswaData.map(d => d.detail_siswa_user_id).filter(Boolean)

      // 2. User profiles (include is_active & resign_date to filter non-graded resigned students)
      let usersData = []
      for (const uChunk of chunkArray(userIds, 150)) {
        const { data, error: uErr } = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, user_profile_picture, user_manual_picture, is_active, resign_date')
          .in('user_id', uChunk)
        if (uErr) throw uErr
        usersData = usersData.concat(data || [])
      }
      if (reqId !== genReqIdRef.current) return

      const userMap = new Map(usersData.map(u => [u.user_id, u]))

      // 3. Printable MYP subjects assigned to this class
      const dkData = await fetchAllRows((from, to) =>
        supabase
          .from('detail_kelas')
          .select(`
            detail_kelas_id,
            detail_kelas_subject_id,
            subject:detail_kelas_subject_id (
              subject_id, subject_name, include_in_print, print_order, core_subject, custom_grade_boundaries, is_community_project
            )
          `)
          .eq('detail_kelas_kelas_id', selKelas)
          .order('detail_kelas_id', { ascending: true })
          .range(from, to)
      )
      if (reqId !== genReqIdRef.current) return

      const printable = dkData
        .filter(dk => dk.subject && dk.subject.include_in_print !== false)
        .sort((a, b) => {
          if (a.subject.core_subject !== b.subject.core_subject) return a.subject.core_subject ? -1 : 1
          return (a.subject.print_order ?? 0) - (b.subject.print_order ?? 0)
        })
      if (!printable.length) {
        setErrorMsg('No active printable subjects configured.')
        return
      }

      // 4 & 5. Fetch assessments (including sem=0 for Community Project) and paginated grades
      const semNum = parseInt(selSem, 10)
      const { assDkMap, gradeRows } = await fetchPrintableAssessmentsAndGrades(printable, semNum)
      if (reqId !== genReqIdRef.current) return

      // Track which students actually have at least 1 recorded criterion grade this semester
      const gradedSiswaIds = new Set()
      const studentGrades = {}
      for (const g of gradeRows) {
        const dkId = assDkMap[g.assessment_id]
        if (!dkId) continue
        if (!studentGrades[g.detail_siswa_id]) studentGrades[g.detail_siswa_id] = {}
        if (!studentGrades[g.detail_siswa_id][dkId]) studentGrades[g.detail_siswa_id][dkId] = []
        studentGrades[g.detail_siswa_id][dkId].push(g)
        if ([g.criterion_a_grade, g.criterion_b_grade, g.criterion_c_grade, g.criterion_d_grade].some(v => v !== null && v !== undefined)) {
          gradedSiswaIds.add(g.detail_siswa_id)
        }
      }

      // Filter by resignation date vs selected academic year:
      // - Resigned in or before selected academic year -> strictly exclude (even if partial grades exist)
      // - Active OR resigned only in a later academic year -> include
      // - Deactivated without resign_date (e.g. graduated cohorts) -> include if graded in this semester
      const selectedYearObj = years.find(y => String(y.year_id) === String(selYear)) || null
      const activeOrGradedSiswa = siswaData.filter(d => {
        const u = userMap.get(d.detail_siswa_user_id)
        if (!u) return false
        if (isResignedInOrBeforeYear(u, selectedYearObj)) return false
        if (u.is_active !== false || u.resign_date) return true
        return gradedSiswaIds.has(d.detail_siswa_id)
      })
      if (!activeOrGradedSiswa.length) {
        setErrorMsg('No active or graded students found in this class cohort.')
        return
      }

      const validSiswaIdSet = new Set(activeOrGradedSiswa.map(d => d.detail_siswa_id))
      const filteredGradeRows = gradeRows.filter(g => validSiswaIdSet.has(g.detail_siswa_id))

      // 6. Class criteria averages per subject (matching PDF rounded-avg methodology)
      const critMap = aggregateSubjectCriteria(printable, filteredGradeRows, assDkMap)

      // 7. Calculate IB final grades & average per student
      const subjectHasGrade = new Set()
      const ranked = activeOrGradedSiswa.map(d => {
        const u = userMap.get(d.detail_siswa_user_id)
        const nama = u ? `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim() : '?'
        const photo = u ? (u.user_manual_picture || u.user_profile_picture || null) : null
        const scores = {}
        let total = 0
        let count = 0
        for (const dk of printable) {
          const rows = studentGrades[d.detail_siswa_id]?.[dk.detail_kelas_id] || []
          const ib = rows.length ? calcIBScore(rows, dk.subject.custom_grade_boundaries) : null
          scores[dk.subject.subject_id] = ib
          if (ib !== null) {
            total += ib
            count++
            subjectHasGrade.add(dk.subject.subject_id)
          }
        }
        return {
          user_id: d.detail_siswa_user_id,
          detail_siswa_id: d.detail_siswa_id,
          nama,
          photo,
          scores,
          avg: count > 0 ? +(total / count).toFixed(4) : null
        }
      })

      // 8. Sort DESC with alphabetical tie-breaker, assign competition ranks using 2-decimal precision
      ranked.sort((a, b) => {
        if (a.avg === null && b.avg === null) return a.nama.localeCompare(b.nama)
        if (a.avg === null) return 1
        if (b.avg === null) return -1
        const diff = b.avg - a.avg
        if (Math.abs(diff) > 1e-6) return diff
        return a.nama.localeCompare(b.nama)
      })

      let currentRank = 1
      let prevKey = null
      for (let i = 0; i < ranked.length; i++) {
        if (ranked[i].avg === null) {
          ranked[i].rank = null
          continue
        }
        const key = ranked[i].avg.toFixed(2)
        if (prevKey !== null && key !== prevKey) currentRank = i + 1
        ranked[i].rank = currentRank
        prevKey = key
      }

      const subjectList = printable.map(dk => ({ id: dk.subject.subject_id, name: dk.subject.subject_name }))
      setSubjects(subjectList)
      setGradedSubjectsCount(subjectHasGrade.size)
      setRankData(ranked)
      setCriteriaData(critMap)
    } catch (e) {
      if (reqId === genReqIdRef.current) {
        console.error(e)
        setErrorMsg('Computation error: ' + (e.message || e))
      }
    } finally {
      if (reqId === genReqIdRef.current) setLoading(false)
    }
  }

  const loadSchoolStats = useCallback(async () => {
    if (!selYear || !selSem || !mypUnitIds.length) return
    const reqId = ++schoolReqIdRef.current
    setSchoolLoading(true)
    try {
      const allKelas = await fetchAllRows((from, to) =>
        supabase
          .from('kelas')
          .select('kelas_id')
          .eq('kelas_year_id', selYear)
          .in('kelas_unit_id', mypUnitIds)
          .order('kelas_id', { ascending: true })
          .range(from, to)
      )
      if (reqId !== schoolReqIdRef.current) return
      const allKelasIds = allKelas.map(k => k.kelas_id)
      if (!allKelasIds.length) {
        setSchoolCriteria({})
        setSchoolLoaded(true)
        return
      }

      let allDk = []
      for (const kChunk of chunkArray(allKelasIds, 150)) {
        const rows = await fetchAllRows((from, to) =>
          supabase
            .from('detail_kelas')
            .select('detail_kelas_id, subject:detail_kelas_subject_id(subject_id, subject_name, include_in_print, is_community_project)')
            .in('detail_kelas_kelas_id', kChunk)
            .order('detail_kelas_id', { ascending: true })
            .range(from, to)
        )
        allDk = allDk.concat(rows)
      }
      if (reqId !== schoolReqIdRef.current) return

      const pDk = allDk.filter(dk => dk.subject && dk.subject.include_in_print !== false)
      const selectedYearObj = years.find(y => String(y.year_id) === String(selYear)) || null

      let schoolSiswa = []
      for (const kChunk of chunkArray(allKelasIds, 150)) {
        const rows = await fetchAllRows((from, to) =>
          supabase
            .from('detail_siswa')
            .select('detail_siswa_id, detail_siswa_user_id')
            .in('detail_siswa_kelas_id', kChunk)
            .order('detail_siswa_id', { ascending: true })
            .range(from, to)
        )
        schoolSiswa = schoolSiswa.concat(rows)
      }
      if (reqId !== schoolReqIdRef.current) return

      const schoolUserIds = [...new Set(schoolSiswa.map(s => s.detail_siswa_user_id).filter(Boolean))]
      let schoolUsers = []
      for (const uChunk of chunkArray(schoolUserIds, 150)) {
        const { data: uRows } = await supabase
          .from('users')
          .select('user_id, resign_date')
          .in('user_id', uChunk)
        schoolUsers = schoolUsers.concat(uRows || [])
      }
      if (reqId !== schoolReqIdRef.current) return

      const schoolUserMap = new Map(schoolUsers.map(u => [u.user_id, u]))
      const resignedSiswaIds = new Set(
        schoolSiswa
          .filter(d => isResignedInOrBeforeYear(schoolUserMap.get(d.detail_siswa_user_id), selectedYearObj))
          .map(d => d.detail_siswa_id)
      )

      const { assDkMap, gradeRows } = await fetchPrintableAssessmentsAndGrades(pDk, parseInt(selSem, 10))
      if (reqId !== schoolReqIdRef.current) return

      const filteredSchoolGrades = gradeRows.filter(g => !resignedSiswaIds.has(g.detail_siswa_id))
      const res = aggregateSubjectCriteria(pDk, filteredSchoolGrades, assDkMap)
      setSchoolCriteria(res)
      setSchoolLoaded(true)
    } catch (e) {
      if (reqId === schoolReqIdRef.current) console.error(e)
    } finally {
      if (reqId === schoolReqIdRef.current) setSchoolLoading(false)
    }
  }, [selYear, selSem, mypUnitIds, years])

  // Auto-load school benchmarks whenever Tab 03 is visible and class data is present
  useEffect(() => {
    if (viewMode === 'stats' && rankData.length > 0 && !schoolLoaded && !schoolLoading) {
      loadSchoolStats()
    }
  }, [viewMode, rankData, schoolLoaded, schoolLoading, loadSchoolStats])

  // Derived metrics (averaging only graded students)
  const gradedStudents = rankData.filter(r => r.avg !== null)
  const hasData = rankData.length > 0
  const topAvg = gradedStudents.length > 0 ? gradedStudents[0].avg.toFixed(2) : '—'
  const avgAll = gradedStudents.length > 0
    ? (gradedStudents.reduce((s, r) => s + r.avg, 0) / gradedStudents.length).toFixed(2)
    : '—'

  const podiumStudents = gradedStudents.slice(0, 3)

  // Per-subject rankings
  const subjectRankings = subjects.map(s => {
    const rows = rankData
      .map(r => ({ user_id: r.user_id, nama: r.nama, photo: r.photo, score: r.scores?.[s.id] ?? null }))
      .filter(r => r.score !== null)
      .sort((a, b) => (b.score - a.score) || a.nama.localeCompare(b.nama))
    let rank = 1
    for (let i = 0; i < rows.length; i++) {
      if (i > 0 && rows[i].score !== rows[i - 1].score) rank = i + 1
      rows[i].rank = rank
    }
    const topScore = rows[0]?.score ?? null
    const avg = rows.length ? (rows.reduce((sum, r) => sum + r.score, 0) / rows.length).toFixed(2) : '—'
    return { subject: s, rows, topScore, avg }
  })

  if (authState === 'checking') {
    return (
      <div className="min-h-full py-16 px-4 text-center font-mono text-xs" style={{ color: theme.textSecondary }}>
        Verifying access...
      </div>
    )
  }

  if (authState === 'denied') {
    return (
      <div className="min-h-full py-16 px-4 max-w-md mx-auto text-center">
        <div className="p-8 rounded-lg border space-y-3" style={{ background: theme.cardBg, borderColor: theme.border }}>
          <div className="w-10 h-10 mx-auto rounded border flex items-center justify-center" style={{ borderColor: theme.border, background: theme.subtleBg, color: theme.textSecondary }}>
            <FontAwesomeIcon icon={faLock} />
          </div>
          <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>Restricted Access</h2>
          <p className="font-mono text-xs" style={{ color: theme.textSecondary }}>
            Cohort rankings and IB score analytics are only accessible to staff and teachers.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div
      className="px-4 py-5 md:px-8 md:py-6 space-y-6"
      style={{
        fontFamily: "'Geist Sans', 'SF Pro Display', system-ui, -apple-system, sans-serif",
        color: theme.textBody
      }}
    >
      {/* Header (Minimalist-UI Workspace Pattern) */}
      <div className="pb-5 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-4" style={{ borderColor: theme.border }}>
        <div>
          <p className="text-[11px] font-medium mb-1.5" style={{ color: theme.textSecondary }}>
            Academics · MYP Cohort Rankings
          </p>
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-md flex items-center justify-center border flex-shrink-0"
              style={{
                background: theme.subtleBg,
                borderColor: theme.border,
                color: theme.textPrimary
              }}
            >
              <FontAwesomeIcon icon={faTrophy} className="text-sm" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.02em', margin: 0 }}>
                MYP Cohort Rankings &amp; IB Performance
              </h1>
              <p className="text-xs mt-0.5" style={{ color: theme.textSecondary, margin: '2px 0 0 0' }}>
                Official MYP rounded-average criterion synthesis, cohort grade standings, and school-wide benchmarks.
              </p>
            </div>
          </div>
        </div>

        {hasData && (
          <div
            className="px-3 py-1.5 rounded-md border text-xs flex items-center gap-2 self-start sm:self-auto"
            style={{ borderColor: theme.border, background: theme.cardBg, borderRadius: '6px' }}
          >
            <span className="w-2 h-2 rounded-full" style={{ background: isDark ? '#34D399' : '#16A34A' }} />
            <span className="font-semibold" style={{ color: theme.textPrimary }}>{kelasName}</span>
            <span style={{ color: theme.textSecondary }}>· {yearName} Sem {selSem}</span>
          </div>
        )}
      </div>

      {/* Flat 4-Column Filter Card */}
      <div
        className="border space-y-4"
        style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px', padding: '16px 20px' }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <FilterSelect label="Academic Year (MYP)" value={selYear} onChange={setSelYear} theme={theme}>
            <option value="">Select Year...</option>
            {years.map(y => <option key={y.year_id} value={y.year_id}>{y.year_name}</option>)}
          </FilterSelect>

          <FilterSelect label="Semester" value={selSem} onChange={setSelSem} theme={theme}>
            <option value="">Select Semester...</option>
            <option value="1">Semester 1</option>
            <option value="2">Semester 2</option>
          </FilterSelect>

          <FilterSelect label="Target Class (MYP)" value={selKelas} onChange={setSelKelas} disabled={!selYear} theme={theme}>
            <option value="">Select Class...</option>
            {kelasOptions.map(k => <option key={k.kelas_id} value={k.kelas_id}>{k.kelas_nama}</option>)}
          </FilterSelect>

          <button
            onClick={handleGenerate}
            disabled={!canGenerate || loading}
            className="w-full px-4 text-xs font-semibold border transition-all active:scale-[0.98]"
            style={{
              background: canGenerate && !loading ? (isDark ? '#F4F4F5' : '#111111') : theme.subtleBg,
              color: canGenerate && !loading ? (isDark ? '#111111' : '#FFFFFF') : theme.textSecondary,
              borderColor: canGenerate && !loading ? (isDark ? '#F4F4F5' : '#111111') : theme.border,
              borderRadius: '6px',
              height: '38px',
              cursor: canGenerate && !loading ? 'pointer' : 'not-allowed'
            }}
          >
            {loading ? 'Synthesizing...' : 'Generate Analysis'}
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-md border text-xs" style={{ background: theme.redBg, color: theme.redText, borderColor: theme.border }}>
            {errorMsg}
          </div>
        )}
      </div>

      {/* Loading Skeletons */}
      {loading && (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-12 rounded-lg border" style={{ background: theme.subtleBg, borderColor: theme.border }} />
          ))}
        </div>
      )}

      {/* Key Metric Bento Cards */}
      {hasData && !loading && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <StatCard label="Cohort Size" value={rankData.length} icon={faUsers} theme={theme} />
          <StatCard label="Top IB Average" value={topAvg} icon={faTrophy} theme={theme} />
          <StatCard label="Class Mean Average" value={avgAll} icon={faChartLine} theme={theme} />
          <StatCard label="Graded Subjects" value={`${gradedSubjectsCount} / ${subjects.length}`} icon={faBook} theme={theme} />
        </div>
      )}

      {/* Underline Tabs Navigation (matching /data/pyp & /data/attendance-check) */}
      {hasData && !loading && (
        <div className="flex items-center border-b gap-6 flex-wrap" style={{ borderColor: theme.border }}>
          {[
            { key: 'overall', label: 'Overall Cohort', icon: faUsers, count: rankData.length },
            { key: 'subject', label: 'Per-Subject Rankings', icon: faBook, count: subjects.length },
            { key: 'stats', label: 'IB & Criteria Metrics', icon: faChartLine }
          ].map(tab => {
            const isActive = viewMode === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setViewMode(tab.key)}
                className="inline-flex items-center gap-2 transition-colors cursor-pointer"
                style={{
                  padding: '10px 2px',
                  fontSize: '13px',
                  fontWeight: isActive ? 600 : 400,
                  background: 'none',
                  border: 'none',
                  borderBottom: isActive ? `2px solid ${theme.textPrimary}` : '2px solid transparent',
                  color: isActive ? theme.textPrimary : theme.textSecondary,
                  marginBottom: '-1px'
                }}
              >
                <FontAwesomeIcon icon={tab.icon} className="text-xs" />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className="text-[11px] font-mono px-1.5 py-0.5 rounded"
                    style={{ background: theme.subtleBg, color: theme.textSecondary }}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* ── 01. OVERALL VIEW ── */}
      {hasData && !loading && viewMode === 'overall' && (
        <div className="space-y-6">
          {/* Minimalist Top 3 Achievers (ordered 1st -> 2nd -> 3rd) */}
          {podiumStudents.length >= 1 && (
            <div
              className="rounded-lg border"
              style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px', padding: '16px 20px' }}
            >
              <div className="flex items-center justify-between border-b pb-3 mb-4" style={{ borderColor: theme.border }}>
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: theme.textSecondary }}>
                  Top Academic Achievers
                </span>
                <span className="font-mono text-[11px]" style={{ color: theme.textSecondary }}>IB Score Average</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {podiumStudents.map((entry) => {
                  const isFirst = entry.rank === 1
                  return (
                    <div
                      key={entry.user_id}
                      className="p-4 rounded-md border flex items-center justify-between transition-all"
                      style={{
                        background: isFirst ? theme.subtleBg : 'transparent',
                        borderColor: isFirst ? (isDark ? '#52525B' : '#D4D4D8') : theme.border,
                        borderRadius: '6px'
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={entry.nama} photo={entry.photo} size={36} theme={theme} />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate mb-1" style={{ color: theme.textPrimary }}>
                            {entry.nama}
                          </p>
                          <RankBadge rank={entry.rank} isDark={isDark} theme={theme} />
                        </div>
                      </div>

                      <div className="text-right pl-2 shrink-0">
                        <span className="font-mono tabular-nums text-base font-bold" style={{ color: theme.textPrimary }}>
                          {entry.avg.toFixed(2)}
                        </span>
                        <span className="block font-mono text-[10px] uppercase" style={{ color: theme.textSecondary }}>AVG</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Full Cohort Matrix Table */}
          <div
            className="rounded-lg border overflow-hidden"
            style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}
          >
            <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: theme.border }}>
              <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: theme.textPrimary }}>
                Cohort Register Matrix · {kelasName}
              </span>
              <span className="font-mono text-[11px]" style={{ color: theme.textSecondary }}>
                {rankData.length} Students
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr style={{ background: theme.subtleBg, borderBottom: `1px solid ${theme.border}` }}>
                    <th className="py-3 px-3 text-center w-16 text-[11px] font-semibold uppercase" style={{ color: theme.textSecondary }}>Rank</th>
                    <th className="py-3 px-4 min-w-[200px] text-[11px] font-semibold uppercase" style={{ color: theme.textSecondary }}>Student Name</th>
                    {subjects.map(s => (
                      <th
                        key={s.id}
                        className="py-2.5 px-2.5 text-center text-[11px] font-semibold leading-tight min-w-[88px] max-w-[130px] whitespace-normal align-middle"
                        style={{ color: theme.textSecondary }}
                        title={s.name}
                      >
                        {s.name}
                      </th>
                    ))}
                    <th className="py-3 px-4 text-center text-[11px] font-bold uppercase whitespace-nowrap" style={{ color: theme.blueText, background: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(31,108,159,0.05)' }}>
                      Overall Avg
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rankData.map((row) => (
                    <tr
                      key={row.user_id}
                      className="border-b transition-colors"
                      style={{
                        borderColor: theme.border,
                        background: row.rank !== null && row.rank <= 3 ? (isDark ? 'rgba(255,255,255,0.02)' : '#FAFAFA') : 'transparent'
                      }}
                    >
                      <td className="py-3 px-3 text-center">
                        <RankBadge rank={row.rank} isDark={isDark} theme={theme} />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={row.nama} photo={row.photo} size={26} theme={theme} />
                          <span className="font-medium text-xs" style={{ color: theme.textPrimary }}>
                            {row.nama}
                          </span>
                        </div>
                      </td>
                      {subjects.map(s => (
                        <td key={s.id} className="py-3 px-2.5 text-center">
                          <ScorePill score={row.scores?.[s.id] ?? null} theme={theme} isDark={isDark} />
                        </td>
                      ))}
                      <td className="py-3 px-4 text-center font-mono tabular-nums font-bold" style={{ background: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(31,108,159,0.04)' }}>
                        <span style={{ color: theme.textPrimary }}>
                          {row.avg !== null ? row.avg.toFixed(2) : '—'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── 02. PER SUBJECT BREAKDOWN ── */}
      {hasData && !loading && viewMode === 'subject' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {subjectRankings.map(({ subject, rows, topScore, avg }) => (
            <div
              key={subject.id}
              className="rounded-lg border overflow-hidden flex flex-col justify-between"
              style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}
            >
              <div className="px-4 py-3 border-b flex items-center justify-between gap-2" style={{ borderColor: theme.border }}>
                <span className="text-xs font-semibold truncate" style={{ color: theme.textPrimary }} title={subject.name}>
                  {subject.name}
                </span>
                <div className="flex items-center gap-1.5 font-mono text-[10px] shrink-0">
                  <span className="px-1.5 py-0.5 rounded border font-semibold" style={{ background: theme.yellowBg, color: theme.yellowText, borderColor: theme.border }}>
                    MAX {topScore ?? '—'}
                  </span>
                  <span className="px-1.5 py-0.5 rounded border" style={{ borderColor: theme.border, color: theme.textSecondary }}>
                    AVG {avg}
                  </span>
                </div>
              </div>

              <div className="p-0 max-h-[340px] overflow-y-auto custom-scrollbar">
                {rows.length === 0 ? (
                  <p className="p-4 text-xs text-center" style={{ color: theme.textSecondary }}>No grades logged.</p>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr style={{ background: theme.subtleBg, borderBottom: `1px solid ${theme.border}` }}>
                        <th className="py-2 px-3 text-center w-12 text-[10px] font-mono" style={{ color: theme.textSecondary }}>#</th>
                        <th className="py-2 px-3 text-[11px] font-semibold" style={{ color: theme.textSecondary }}>Student</th>
                        <th className="py-2 px-3 text-center w-16 text-[11px] font-semibold" style={{ color: theme.textSecondary }}>Grade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.user_id} className="border-b" style={{ borderColor: theme.border }}>
                          <td className="py-2 px-3 text-center">
                            <span className="font-mono text-[11px]" style={{ color: theme.textSecondary }}>#{row.rank}</span>
                          </td>
                          <td className="py-2 px-3 truncate">
                            <span className="font-medium text-xs" style={{ color: theme.textPrimary }}>
                              {row.nama}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-center">
                            <ScorePill score={row.score} theme={theme} isDark={isDark} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── 03. STATISTICS & CRITERIA METRICS ── */}
      {hasData && !loading && viewMode === 'stats' && (() => {
        const ibDist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 }
        let totalPairs = 0
        for (const row of rankData) {
          for (const s of subjects) {
            const sc = row.scores?.[s.id]
            if (sc !== null && sc !== undefined) { ibDist[sc] = (ibDist[sc] || 0) + 1; totalPairs++ }
          }
        }
        const belowAvg3 = rankData.filter(r => r.avg !== null && r.avg < 3)
        const schoolEntries = Object.entries(schoolCriteria)
        const maxIBCount = Math.max(...Object.values(ibDist), 1)

        const barColor = (v) => {
          if (v === null) return theme.border
          if (v < 3) return isDark ? '#DC8585' : '#9F2F2D'
          if (v < 5) return isDark ? '#C4A24A' : '#956400'
          return isDark ? '#7BAF7B' : '#346538'
        }

        const CritRow = ({ label, classVal, schoolVal, show }) => !show ? null : (
          <div className="flex items-center gap-2 mb-1.5 font-mono text-xs">
            <span className="w-4 font-bold text-[10px]" style={{ color: theme.textSecondary }}>{label}</span>
            <div className="flex-1 h-3 rounded overflow-hidden relative" style={{ background: theme.cardBg, border: `1px solid ${theme.border}` }}>
              <div
                className="h-full rounded transition-all duration-300"
                style={{
                  width: `${classVal === null ? 0 : Math.min(100, (classVal / 8) * 100)}%`,
                  background: barColor(classVal)
                }}
              />
            </div>
            <span className="w-20 font-bold text-[10px] text-right tabular-nums" style={{ color: theme.textPrimary }} title="Class avg / MYP school avg">
              {classVal ?? '—'}
              {schoolVal !== null && schoolVal !== undefined && (
                <span style={{ color: theme.textSecondary, fontWeight: 500 }}> / {schoolVal}</span>
              )}
            </span>
          </div>
        )

        const classSubjects = Object.entries(criteriaData)

        return (
          <div className="space-y-6">
            {/* IB Distribution Chart */}
            <div
              className="rounded-lg border"
              style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px', padding: '18px 22px' }}
            >
              <div className="flex items-center justify-between border-b pb-3 mb-4 gap-2 flex-wrap" style={{ borderColor: theme.border }}>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider block" style={{ color: theme.textPrimary }}>
                    IB Final Grade Frequency Distribution
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: theme.textSecondary }}>
                    Total sample size: {totalPairs} student-subject grades
                  </span>
                </div>
                {belowAvg3.length > 0 && (
                  <span className="font-mono text-[11px] px-2.5 py-0.5 rounded border" style={{ background: theme.redBg, color: theme.redText, borderColor: theme.border }}>
                    {belowAvg3.length} student(s) &lt; IB 3.0
                  </span>
                )}
              </div>

              <div className="flex items-end gap-3 h-32 pt-4">
                {[1, 2, 3, 4, 5, 6, 7].map(lv => {
                  const count = ibDist[lv] || 0
                  const heightPct = (count / maxIBCount) * 85
                  const sharePct = totalPairs > 0 ? Math.round((count / totalPairs) * 100) : 0
                  return (
                    <div key={lv} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="font-mono text-[10px] font-bold" style={{ color: theme.textSecondary }}>
                        {count} <span className="font-normal">({sharePct}%)</span>
                      </span>
                      <div className="w-full flex items-end justify-center h-20 rounded" style={{ background: theme.subtleBg }}>
                        <div
                          className="w-full rounded transition-all duration-300"
                          style={{
                            height: `${heightPct}%`,
                            background: lv >= 6 ? (isDark ? '#7BAF7B' : '#346538') : lv >= 4 ? (isDark ? '#7CB8DC' : '#1F6C9F') : (isDark ? '#DC8585' : '#9F2F2D')
                          }}
                        />
                      </div>
                      <span className="font-mono text-[10px] font-bold" style={{ color: theme.textPrimary }}>
                        IB {lv}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Class Subject Criteria Averages vs MYP Benchmark */}
            <div
              className="rounded-lg border"
              style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px', padding: '18px 22px' }}
            >
              <div className="flex items-center justify-between border-b pb-3 mb-4 gap-3 flex-wrap" style={{ borderColor: theme.border }}>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider block" style={{ color: theme.textPrimary }}>
                    Class Subject Criteria Profile · {kelasName}
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: theme.textSecondary }}>
                    Mean rounded criteria (0–8) · Format: Class Avg / MYP School Avg ({yearName} Sem {selSem})
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono flex-wrap" style={{ color: theme.textSecondary }}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: isDark ? '#DC8585' : '#9F2F2D' }} />
                    &lt; 3 Needs Support
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: isDark ? '#C4A24A' : '#956400' }} />
                    3–4.9 Developing
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: isDark ? '#7BAF7B' : '#346538' }} />
                    &ge; 5 Proficient
                  </span>
                  {schoolLoading && <span>· Loading benchmark...</span>}
                </div>
              </div>

              {classSubjects.length === 0 ? (
                <p className="text-xs p-4 text-center" style={{ color: theme.textSecondary }}>No subject criteria data available.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {classSubjects.map(([sid, c]) => {
                    const sch = schoolCriteria[sid]
                    const hasAny = c.hasA || c.hasB || c.hasC || c.hasD
                    return (
                      <div
                        key={sid}
                        className="p-3.5 rounded-md border"
                        style={{ borderColor: theme.border, background: theme.subtleBg, borderRadius: '6px' }}
                      >
                        <p className="font-semibold text-xs mb-2.5 truncate" style={{ color: theme.textPrimary }} title={c.name}>
                          {c.name}
                        </p>
                        {!hasAny ? (
                          <p className="text-[11px]" style={{ color: theme.textSecondary }}>No grades logged yet.</p>
                        ) : (
                          <>
                            <CritRow label="A" classVal={c.avgA} schoolVal={sch?.avgA} show={c.hasA} />
                            <CritRow label="B" classVal={c.avgB} schoolVal={sch?.avgB} show={c.hasB} />
                            <CritRow label="C" classVal={c.avgC} schoolVal={sch?.avgC} show={c.hasC} />
                            <CritRow label="D" classVal={c.avgD} schoolVal={sch?.avgD} show={c.hasD} />
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* All MYP Subjects School-Wide Summary */}
            {schoolLoaded && schoolEntries.length > classSubjects.length && (
              <div
                className="rounded-lg border"
                style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px', padding: '18px 22px' }}
              >
                <div className="border-b pb-3 mb-4" style={{ borderColor: theme.border }}>
                  <span className="text-xs font-semibold uppercase tracking-wider block" style={{ color: theme.textPrimary }}>
                    All MYP Subjects — School-Wide Averages ({yearName} Sem {selSem})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {schoolEntries.map(([sid, sch]) => (
                    <div
                      key={sid}
                      className="p-3.5 rounded-md border"
                      style={{ borderColor: theme.border, background: theme.subtleBg, borderRadius: '6px' }}
                    >
                      <p className="font-semibold text-xs mb-2.5 truncate" style={{ color: theme.textPrimary }} title={sch.name}>
                        {sch.name}
                      </p>
                      <CritRow label="A" classVal={sch.avgA} show={sch.hasA} />
                      <CritRow label="B" classVal={sch.avgB} show={sch.hasB} />
                      <CritRow label="C" classVal={sch.avgC} show={sch.hasC} />
                      <CritRow label="D" classVal={sch.avgD} show={sch.hasD} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })()}

      {/* Empty Placeholder */}
      {!loading && !hasData && (
        <div className="p-16 text-center border rounded-lg" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
          <div className="w-10 h-10 mx-auto mb-3 rounded border flex items-center justify-center font-mono" style={{ borderColor: theme.border, background: theme.subtleBg, color: theme.textSecondary }}>
            <FontAwesomeIcon icon={faTrophy} />
          </div>
          <h3 className="text-sm font-bold tracking-tight mb-1" style={{ color: theme.textPrimary }}>
            {canGenerate ? 'Cohort Parameters Configured' : 'Select Cohort Parameters'}
          </h3>
          <p className="font-mono text-xs max-w-sm mx-auto" style={{ color: theme.textSecondary }}>
            {canGenerate
              ? 'Click "Generate Analysis" above to calculate IB scores and cohort standings.'
              : 'Choose Academic Year, Semester, and Target Class to load the cohort matrix.'}
          </p>
        </div>
      )}
    </div>
  )
}
