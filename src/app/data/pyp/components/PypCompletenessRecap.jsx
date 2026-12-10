'use client'

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faSpinner,
  faRotateRight,
  faFileExcel,
  faSearch,
  faTimes,
  faChevronDown,
  faChevronRight,
  faCheckCircle,
  faExclamationTriangle,
  faBookOpen,
  faBrain,
  faHouseUser,
  faSeedling,
  faArrowRight,
  faListCheck
} from '@fortawesome/free-solid-svg-icons'
import { supabase } from '@/lib/supabase'
import { fetchAllRows, PYP_NOT_GRADED, isPypScoredRating } from '@/lib/utils'
import { canUserAccessPypSubjectInClass, isHomeroomOfClass } from '../lib/pypSubjectAccess'
import { exportPypCompletenessExcel } from '../lib/pypCompletenessExcelExporter'

function chunkArray(arr, size = 150) {
  const chunks = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

function classifyLevel(kelasName = '') {
  const n = String(kelasName || '').trim().toUpperCase()
  if (/^N[\s\-]?[12]/.test(n)) return { key: 'nursery', label: 'Nursery' }
  if (/^K[\s\-]?[12]/.test(n)) return { key: 'kindy', label: 'Kindy' }
  if (/^E[\s\-]?[1-5]/.test(n)) return { key: 'elementary', label: 'Elementary' }
  return { key: 'other', label: 'PYP' }
}

function naturalSortClasses(a, b) {
  const orderKey = (name) => {
    const s = String(name || '').toUpperCase().trim()
    const m = s.match(/^([NKE])[\s\-]?(\d+)/)
    if (!m) return `Z_${s}`
    const prefixWeight = m[1] === 'N' ? '1' : m[1] === 'K' ? '2' : '3'
    return `${prefixWeight}_${String(m[2]).padStart(2, '0')}_${s}`
  }
  return orderKey(a.kelas_nama).localeCompare(orderKey(b.kelas_nama), undefined, { numeric: true, sensitivity: 'base' })
}

export default function PypCompletenessRecap({
  isDark = false,
  colors = {},
  selectedYearId = '',
  selectedYearName = '',
  accessibleClasses = [],
  isAdminOrPrincipal = false,
  currentUid = null,
  masterPypSubjects = [],
  masterPypSubjectClasses = [],
  masterPypStrands = [],
  masterPypStrandClasses = [],
  allPypUnits = [],
  atlsList = [],
  atlPivots = [],
  initialSemester = '1',
  onJumpToSubject = () => {},
  onJumpToHomeroom = () => {}
}) {
  const {
    cardBg = isDark ? '#18181B' : '#FFFFFF',
    borderColor = isDark ? '#27272A' : '#EAEAEA',
    textPrimary = isDark ? '#F4F4F5' : '#111111',
    textSecondary = isDark ? '#A1A1AA' : '#787774'
  } = colors

  const subtleBg = isDark ? '#1F1F23' : '#F7F6F3'
  const badgePalette = useMemo(() => ({
    complete: isDark
      ? { bg: 'rgba(16, 185, 129, 0.14)', text: '#34D399', border: 'rgba(16, 185, 129, 0.28)' }
      : { bg: '#EDF3EC', text: '#275B2B', border: '#D5E6D3' },
    partial: isDark
      ? { bg: 'rgba(245, 158, 11, 0.14)', text: '#FBBF24', border: 'rgba(245, 158, 11, 0.28)' }
      : { bg: '#FBF3DB', text: '#956400', border: '#F5E6B3' },
    missing: isDark
      ? { bg: 'rgba(239, 68, 68, 0.14)', text: '#F87171', border: 'rgba(239, 68, 68, 0.28)' }
      : { bg: '#FCE8E6', text: '#991B1B', border: '#F8C9C4' },
    neutral: isDark
      ? { bg: 'rgba(255, 255, 255, 0.06)', text: '#A1A1AA', border: '#27272A' }
      : { bg: '#F4F4F5', text: '#6B7280', border: '#E4E4E7' }
  }), [isDark])

  // Filters
  const [semester, setSemester] = useState(String(initialSemester || '1'))
  const [lpTerm, setLpTerm] = useState(String(initialSemester) === '2' ? '3' : '1')
  const [levelFilter, setLevelFilter] = useState('all')
  const [classFilter, setClassFilter] = useState('all')
  const [onlyIncomplete, setOnlyIncomplete] = useState(true)
  const [includeInactive, setIncludeInactive] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [expandedKelasIds, setExpandedKelasIds] = useState(() => new Set())

  // Sync LP Term default when switching Semester
  const handleSemesterChange = (nextSem) => {
    setSemester(nextSem)
    if (nextSem === '1' && (lpTerm === '3' || lpTerm === '4')) setLpTerm('1')
    if (nextSem === '2' && (lpTerm === '1' || lpTerm === '2')) setLpTerm('3')
  }

  // Raw DB state
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [rawState, setRawState] = useState({
    detailSiswa: [],
    usersMap: new Map(),
    strandAssessments: [],
    atlAssessments: [],
    mentorComments: [],
    devAreas: [],
    devCriteria: [],
    nurseryProgress: [],
    nurserySuggestions: []
  })

  const sortedAccessibleClasses = useMemo(() => {
    return [...(accessibleClasses || [])].sort(naturalSortClasses)
  }, [accessibleClasses])

  // Reset classFilter if selected class is no longer in accessibleClasses or filtered level
  const levelFilteredClassOptions = useMemo(() => {
    if (levelFilter === 'all') return sortedAccessibleClasses
    return sortedAccessibleClasses.filter(c => classifyLevel(c.kelas_nama).key === levelFilter)
  }, [sortedAccessibleClasses, levelFilter])

  useEffect(() => {
    if (classFilter !== 'all' && !levelFilteredClassOptions.some(c => String(c.kelas_id) === String(classFilter))) {
      setClassFilter('all')
    }
  }, [levelFilteredClassOptions, classFilter])

  const loadData = useCallback(async () => {
    if (!selectedYearId || sortedAccessibleClasses.length === 0) {
      setRawState({
        detailSiswa: [],
        usersMap: new Map(),
        strandAssessments: [],
        atlAssessments: [],
        mentorComments: [],
        devAreas: [],
        devCriteria: [],
        nurseryProgress: [],
        nurserySuggestions: []
      })
      return
    }

    setLoading(true)
    setError('')
    try {
      const classIds = sortedAccessibleClasses.map(c => Number(c.kelas_id)).filter(Boolean)
      const semNum = Number(semester) || 1
      const yearNum = Number(selectedYearId)
      const semTerms = semNum === 1 ? [1, 2] : [3, 4]

      let detailSiswa = []
      let strandAssessments = []
      let atlAssessments = []
      let mentorComments = []
      let devAreas = []

      for (const cChunk of chunkArray(classIds, 150)) {
        const [dsRows, saRows, aaRows, mcRows, daRows] = await Promise.all([
          fetchAllRows((from, to) =>
            supabase
              .from('detail_siswa')
              .select('detail_siswa_id, detail_siswa_kelas_id, detail_siswa_user_id')
              .in('detail_siswa_kelas_id', cChunk)
              .order('detail_siswa_id', { ascending: true })
              .range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase
              .from('pyp_strand_assessment')
              .select('id, kelas_id, student_id, subject_id, strand_id, unit_id, unit_number, rating')
              .eq('year_id', yearNum)
              .eq('semester', semNum)
              .in('kelas_id', cChunk)
              .order('id', { ascending: true })
              .range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase
              .from('pyp_atl_assessment')
              .select('id, kelas_id, student_id, unit_id, atl_id, rating')
              .eq('year_id', yearNum)
              .eq('semester', semNum)
              .in('kelas_id', cChunk)
              .order('id', { ascending: true })
              .range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase
              .from('mentor_comment')
              .select('id, kelas_id, student_user_id, comment_text')
              .eq('semester', semNum)
              .in('kelas_id', cChunk)
              .order('id', { ascending: true })
              .range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase
              .from('class_development_areas')
              .select('area_id, kelas_id, area_name')
              .in('kelas_id', cChunk)
              .order('area_id', { ascending: true })
              .range(from, to)
          )
        ])

        detailSiswa = detailSiswa.concat(dsRows)
        strandAssessments = strandAssessments.concat(saRows)
        atlAssessments = atlAssessments.concat(aaRows)
        mentorComments = mentorComments.concat(mcRows)
        devAreas = devAreas.concat(daRows)
      }

      // Collect all needed user IDs (students + homeroom + subject teachers)
      const userIdSet = new Set()
      for (const ds of detailSiswa) {
        if (ds.detail_siswa_user_id) userIdSet.add(Number(ds.detail_siswa_user_id))
      }
      for (const cls of sortedAccessibleClasses) {
        if (cls.kelas_user_id) userIdSet.add(Number(cls.kelas_user_id))
        if (cls.kelas_user_id_2) userIdSet.add(Number(cls.kelas_user_id_2))
      }
      for (const sc of masterPypSubjectClasses) {
        if (classIds.includes(Number(sc.kelas_id))) {
          if (sc.teacher_user_id) userIdSet.add(Number(sc.teacher_user_id))
          if (sc.teacher_user_id_2) userIdSet.add(Number(sc.teacher_user_id_2))
        }
      }

      const allUserIds = Array.from(userIdSet)
      const areaIds = devAreas.map(a => Number(a.area_id)).filter(Boolean)
      const eyClassIds = Array.from(new Set(devAreas.map(a => Number(a.kelas_id)).filter(Boolean)))

      let usersRows = []
      let devCriteria = []
      let nurseryProgress = []
      let nurserySuggestions = []

      const secondaryPromises = []

      for (const uChunk of chunkArray(allUserIds, 150)) {
        secondaryPromises.push(
          supabase
            .from('users')
            .select('user_id, user_nama_depan, user_nama_belakang, is_active, resign_date')
            .in('user_id', uChunk)
            .then(({ data, error: uErr }) => {
              if (uErr) throw uErr
              usersRows = usersRows.concat(data || [])
            })
        )
      }

      for (const aChunk of chunkArray(areaIds, 150)) {
        secondaryPromises.push(
          fetchAllRows((from, to) =>
            supabase
              .from('class_development_criteria')
              .select('criteria_id, area_id')
              .in('area_id', aChunk)
              .order('criteria_id', { ascending: true })
              .range(from, to)
          ).then(rows => {
            devCriteria = devCriteria.concat(rows)
          })
        )
      }

      if (eyClassIds.length > 0) {
        for (const ekChunk of chunkArray(eyClassIds, 150)) {
          secondaryPromises.push(
            fetchAllRows((from, to) =>
              supabase
                .from('nursery_student_progress')
                .select('progress_id, kelas_id, student_user_id, criteria_id, term, score')
                .in('kelas_id', ekChunk)
                .in('term', semTerms)
                .gt('score', 0)
                .order('progress_id', { ascending: true })
                .range(from, to)
            ).then(rows => {
              nurseryProgress = nurseryProgress.concat(rows)
            })
          )
          secondaryPromises.push(
            fetchAllRows((from, to) =>
              supabase
                .from('nursery_student_suggestion')
                .select('suggestion_id, kelas_id, student_user_id, term, suggestion_text')
                .in('kelas_id', ekChunk)
                .in('term', semTerms)
                .order('suggestion_id', { ascending: true })
                .range(from, to)
            ).catch(async (err) => {
              if (err?.code === '42703' || err?.message?.includes('term')) {
                return fetchAllRows((from, to) =>
                  supabase
                    .from('nursery_student_suggestion')
                    .select('suggestion_id, kelas_id, student_user_id, suggestion_text')
                    .in('kelas_id', ekChunk)
                    .order('suggestion_id', { ascending: true })
                    .range(from, to)
                ).then(rows => rows.map(r => ({ ...r, term: 1 })))
              }
              throw err
            }).then(rows => {
              nurserySuggestions = nurserySuggestions.concat(rows || [])
            })
          )
        }
      }

      await Promise.all(secondaryPromises)

      const usersMap = new Map()
      for (const u of usersRows) {
        const fullName = `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim() || `User #${u.user_id}`
        usersMap.set(Number(u.user_id), {
          id: Number(u.user_id),
          name: fullName,
          isActive: u.is_active !== false,
          resignDate: u.resign_date || null
        })
      }

      setRawState({
        detailSiswa,
        usersMap,
        strandAssessments,
        atlAssessments,
        mentorComments,
        devAreas,
        devCriteria,
        nurseryProgress,
        nurserySuggestions
      })
    } catch (err) {
      console.error('Error loading PYP completeness data:', err)
      setError(err.message || 'Failed to load PYP completeness recap data.')
    } finally {
      setLoading(false)
    }
  }, [selectedYearId, semester, sortedAccessibleClasses, masterPypSubjectClasses])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Master Lookup Maps
  const atlNameMap = useMemo(() => {
    const map = new Map()
    for (const a of atlsList) map.set(Number(a.id), a.name)
    return map
  }, [atlsList])

  const strandMetaMap = useMemo(() => {
    const map = new Map()
    for (const s of masterPypStrands) map.set(Number(s.id), s)
    return map
  }, [masterPypStrands])

  // Compute completeness report per class
  const classReports = useMemo(() => {
    const semStr = String(semester)
    const semNum = Number(semester) || 1
    const targetTerm = Number(lpTerm) || 1

    const {
      detailSiswa,
      usersMap,
      strandAssessments,
      atlAssessments,
      mentorComments,
      devAreas,
      devCriteria,
      nurseryProgress,
      nurserySuggestions
    } = rawState

    // Index detail_siswa by kelas_id
    const studentsByKelas = new Map()
    for (const ds of detailSiswa) {
      const kid = Number(ds.detail_siswa_kelas_id)
      const uid = Number(ds.detail_siswa_user_id)
      const u = usersMap.get(uid)
      if (!u) continue
      if (!includeInactive && !u.isActive) continue
      if (!studentsByKelas.has(kid)) studentsByKelas.set(kid, [])
      studentsByKelas.get(kid).push(u)
    }
    for (const list of studentsByKelas.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name))
    }

    // Index pyp_subject_class by `${subject_id}_${kelas_id}` and by kelas_id
    const scByPair = new Map()
    const scByKelas = new Map()
    for (const sc of masterPypSubjectClasses) {
      const sid = Number(sc.subject_id)
      const kid = Number(sc.kelas_id)
      scByPair.set(`${sid}_${kid}`, sc)
      if (!scByKelas.has(kid)) scByKelas.set(kid, new Set())
      scByKelas.get(kid).add(sid)
    }

    // Index pyp_subject_strand_class by kelas_id
    const strandClassByKelas = new Map()
    for (const row of masterPypStrandClasses) {
      const kid = Number(row.kelas_id)
      if (!strandClassByKelas.has(kid)) strandClassByKelas.set(kid, [])
      strandClassByKelas.get(kid).push(row)
    }

    // Index strandAssessments: `${kelas_id}_${strand_id}` -> array of rows
    const saByKelasStrand = new Map()
    for (const sa of strandAssessments) {
      const rating = String(sa.rating || '').trim()
      if (!rating || rating === 'N/A') continue
      const key = `${Number(sa.kelas_id)}_${Number(sa.strand_id)}`
      if (!saByKelasStrand.has(key)) saByKelasStrand.set(key, [])
      saByKelasStrand.get(key).push(sa)
    }

    // Index atlAssessments: `${kelas_id}_${unit_id}_${atl_id}` -> Set of student_ids
    const atlFilledMap = new Map()
    for (const aa of atlAssessments) {
      const rating = String(aa.rating || '').trim()
      if (!rating || rating === 'N/A') continue
      const key = `${Number(aa.kelas_id)}_${Number(aa.unit_id)}_${Number(aa.atl_id)}`
      if (!atlFilledMap.has(key)) atlFilledMap.set(key, new Set())
      atlFilledMap.get(key).add(Number(aa.student_id))
    }

    // Index mentor_comment by `${kelas_id}_${student_user_id}`
    const commentFilledMap = new Map()
    for (const mc of mentorComments) {
      if ((mc.comment_text || '').trim().length > 0) {
        commentFilledMap.set(`${Number(mc.kelas_id)}_${Number(mc.student_user_id)}`, true)
      }
    }

    // Index criteria count per kelas
    const areaToKelas = new Map()
    for (const a of devAreas) areaToKelas.set(Number(a.area_id), Number(a.kelas_id))
    const criteriaCountByKelas = new Map()
    for (const cr of devCriteria) {
      const kid = areaToKelas.get(Number(cr.area_id))
      if (!kid) continue
      criteriaCountByKelas.set(kid, (criteriaCountByKelas.get(kid) || 0) + 1)
    }

    // Index nurseryProgress: `${kelas_id}_${student_user_id}_${term}` -> Set of criteria_id
    const lpMilestoneMap = new Map()
    for (const np of nurseryProgress) {
      const key = `${Number(np.kelas_id)}_${Number(np.student_user_id)}_${Number(np.term)}`
      if (!lpMilestoneMap.has(key)) lpMilestoneMap.set(key, new Set())
      lpMilestoneMap.get(key).add(Number(np.criteria_id))
    }

    // Index nurserySuggestions: `${kelas_id}_${student_user_id}_${term}` -> boolean
    const lpSuggestionMap = new Map()
    for (const ns of nurserySuggestions) {
      if ((ns.suggestion_text || '').trim().length > 0) {
        lpSuggestionMap.set(`${Number(ns.kelas_id)}_${Number(ns.student_user_id)}_${Number(ns.term || 1)}`, true)
      }
    }

    return sortedAccessibleClasses.map((cls) => {
      const cid = Number(cls.kelas_id)
      const level = classifyLevel(cls.kelas_nama)
      const students = studentsByKelas.get(cid) || []
      const studentIdSet = new Set(students.map(s => s.id))
      const showFullClass = isAdminOrPrincipal || isHomeroomOfClass(cls, currentUid)

      const homeroomList = [cls.kelas_user_id, cls.kelas_user_id_2]
        .filter(Boolean)
        .map(id => usersMap.get(Number(id))?.name)
        .filter(Boolean)
      const homeroomNames = homeroomList.join(', ') || '-'

      // Determine subjects for this class
      const subjectIdsForClass = scByKelas.get(cid) || new Set()
      let classSubjects = []
      const linked = masterPypSubjects.filter(s => subjectIdsForClass.has(Number(s.id)))
      if (linked.length > 0) {
        const yearMatched = selectedYearId
          ? linked.filter(s => String(s.year_id) === String(selectedYearId))
          : linked
        classSubjects = yearMatched.length > 0 ? yearMatched : linked
      } else if (subjectIdsForClass.size === 0) {
        classSubjects = selectedYearId
          ? masterPypSubjects.filter(s => !s.year_id || String(s.year_id) === String(selectedYearId))
          : masterPypSubjects
      }

      if (!showFullClass) {
        classSubjects = classSubjects.filter(subj =>
          canUserAccessPypSubjectInClass({
            userId: currentUid,
            isAdminOrPrincipal: false,
            subject: subj,
            subjectClassRow: scByPair.get(`${Number(subj.id)}_${cid}`) || null,
            cls
          })
        )
      }

      // Semester units for this class & selected academic year, sorted by id
      // Note: pypUnitsList from /data/pyp maps dedicated `pyp_unit` rows to camelCase (`kelasId`, `yearName`, `isDedicated: true`)
      // and appends legacy `topic` rows with `isDedicated: false`.
      const matchesClassYearUnit = (u) => {
        if (u.isDedicated === false) return false
        const uKelasId = Number(u.kelasId ?? u.kelas_id)
        if (uKelasId !== cid) return false
        const uYearName = u.yearName ?? u.year_name
        if (selectedYearName && uYearName && String(uYearName) !== String(selectedYearName)) return false
        return true
      }

      const sem1UnitCount = allPypUnits.filter(x => matchesClassYearUnit(x) && Number(x.semester || 1) === 1).length
      const semUnits = allPypUnits
        .filter(u => matchesClassYearUnit(u) && Number(u.semester || 1) === semNum)
        .sort((a, b) => Number(a.id) - Number(b.id))
        .map((u, idx) => ({
          id: Number(u.id),
          title: u.title || `Unit ${idx + 1}`,
          unitNumber: idx + 1 + (semNum === 2 ? sem1UnitCount : 0)
        }))

      // ── Pillar 1: Strands ──────────────────────────────────────────────────
      const classStrandRows = strandClassByKelas.get(cid) || []
      const strandItems = []
      for (const subj of classSubjects) {
        const sid = Number(subj.id)
        const scRow = scByPair.get(`${sid}_${cid}`) || null

        // Resolve teacher label for this subject in this class
        let teacherLabel = ''
        if (scRow) {
          const explicitNames = [scRow.teacher_user_id, scRow.teacher_user_id_2]
            .filter(Boolean)
            .map(id => usersMap.get(Number(id))?.name)
            .filter(Boolean)
          if (explicitNames.length > 0) {
            teacherLabel = scRow.include_homeroom && homeroomList.length > 0
              ? `${explicitNames.join(', ')} (+Homeroom)`
              : explicitNames.join(', ')
          }
        }
        if (!teacherLabel) {
          const mode = String(subj.teacher_mode || 'homeroom').toLowerCase()
          teacherLabel = mode === 'specific'
            ? 'Unassigned Subject Teacher'
            : (homeroomList.length > 0 ? `Homeroom (${homeroomNames})` : 'Homeroom Teacher')
        }

        // Assigned strands in this semester
        const assignedStrands = classStrandRows
          .filter(row => {
            const st = strandMetaMap.get(Number(row.strand_id))
            if (!st || Number(st.subject_id) !== sid) return false
            const rowSem = String(row.semester || '1')
            return rowSem === 'all' || rowSem === semStr
          })
          .map(row => ({
            ...strandMetaMap.get(Number(row.strand_id)),
            classOrderIndex: row.order_index ?? 0
          }))
          .sort((a, b) => (a.classOrderIndex ?? 0) - (b.classOrderIndex ?? 0) || String(a.name).localeCompare(String(b.name)))

        for (const st of assignedStrands) {
          const stId = Number(st.id)
          const rows = (saByKelasStrand.get(`${cid}_${stId}`) || []).filter(r => studentIdSet.has(Number(r.student_id)))
          const semFilledIds = new Set(rows.map(r => Number(r.student_id)))
          const semScoredIds = new Set(rows.filter(r => isPypScoredRating(String(r.rating || '').trim())).map(r => Number(r.student_id)))
          const missingSemStudents = students.filter(s => !semFilledIds.has(s.id))

          const unitSummaries = semUnits.map(u => {
            const uRows = rows.filter(r => Number(r.unit_id) === u.id)
            const uFilledIds = new Set(uRows.map(r => Number(r.student_id)))
            const uScoredIds = new Set(uRows.filter(r => isPypScoredRating(String(r.rating || '').trim())).map(r => Number(r.student_id)))
            const uMissing = students.filter(s => !uFilledIds.has(s.id))
            return {
              unitId: u.id,
              unitNumber: u.unitNumber,
              unitTitle: u.title,
              filledCount: uFilledIds.size,
              scoredCount: uScoredIds.size,
              missingStudents: uMissing
            }
          })

          // Only treat a unit as actively graded if at least one student has a scored rating (Beginning..Exceeding);
          // lone 'Not Graded' entries in an otherwise ungraded unit won't falsely flag the whole class as partial.
          const partialActiveUnits = unitSummaries.filter(u => u.scoredCount > 0 && u.filledCount < students.length)

          let status = 'complete'
          if (students.length === 0) {
            status = 'complete'
          } else if (semScoredIds.size === 0 && semFilledIds.size === 0) {
            status = 'missing'
          } else if (semScoredIds.size === 0 && semFilledIds.size < students.length) {
            status = 'missing'
          } else if (missingSemStudents.length > 0 || partialActiveUnits.length > 0) {
            status = 'partial'
          }

          // Human-readable missing students display
          let missingStudentsDisplay = []
          if (status === 'missing') {
            missingStudentsDisplay = students.map(s => ({ id: s.id, name: s.name, note: `Empty S${semStr}` }))
          } else if (status === 'partial') {
            if (missingSemStudents.length > 0 && partialActiveUnits.length === 0) {
              missingStudentsDisplay = missingSemStudents.map(s => ({ id: s.id, name: s.name, note: `Empty S${semStr}` }))
            } else {
              // Group per missing student across partial units (+ semester-missing)
              const stuMap = new Map()
              for (const u of partialActiveUnits) {
                for (const s of u.missingStudents) {
                  if (!stuMap.has(s.id)) stuMap.set(s.id, { id: s.id, name: s.name, tags: [] })
                  stuMap.get(s.id).tags.push(`U${u.unitNumber}`)
                }
              }
              for (const s of missingSemStudents) {
                if (!stuMap.has(s.id)) stuMap.set(s.id, { id: s.id, name: s.name, tags: [`S${semStr}`] })
              }
              missingStudentsDisplay = Array.from(stuMap.values()).map(x => ({
                id: x.id,
                name: x.name,
                note: x.tags.join(', ')
              }))
            }
          }

          const missingStudentsText = status === 'missing'
            ? 'All students in class'
            : missingStudentsDisplay.map(s => (s.note ? `${s.name} (${s.note})` : s.name)).join(', ')

          strandItems.push({
            subjectId: sid,
            subjectName: subj.name,
            strandId: stId,
            strandName: st.name,
            teacherLabel,
            status,
            semFilledCount: semFilledIds.size,
            unitSummaries,
            partialActiveUnits,
            missingStudentsDisplay,
            missingStudentsText
          })
        }
      }

      const incompleteStrands = strandItems.filter(i => i.status !== 'complete')
      const strandComplete = strandItems.filter(i => i.status === 'complete').length
      const strandTotal = strandItems.length
      const strandMissingCount = strandItems.filter(i => i.status === 'missing').length

      // ── Pillar 2: ATL ──────────────────────────────────────────────────────
      const atlItems = []
      if (showFullClass) {
        for (const u of semUnits) {
          const pivotsForUnit = atlPivots.filter(p => Number(p.unitId) === u.id && p.is_deleted !== 1)
          const seenAtlIds = new Set()
          for (const pv of pivotsForUnit) {
            const atlId = Number(pv.atlId || pv.atl_id || pv.atlsId)
            if (!atlId || seenAtlIds.has(atlId)) continue
            seenAtlIds.add(atlId)
            const filledSet = atlFilledMap.get(`${cid}_${u.id}_${atlId}`) || new Set()
            const validFilled = students.filter(s => filledSet.has(s.id))
            const missingStudents = students.filter(s => !filledSet.has(s.id))
            const status = students.length === 0
              ? 'complete'
              : validFilled.length === 0
                ? 'missing'
                : missingStudents.length > 0
                  ? 'partial'
                  : 'complete'
            atlItems.push({
              unitId: u.id,
              unitNumber: u.unitNumber,
              unitTitle: u.title,
              atlId,
              atlName: atlNameMap.get(atlId) || `ATL #${atlId}`,
              filledCount: validFilled.length,
              missingStudents,
              status
            })
          }
        }
      }
      const incompleteAtls = atlItems.filter(i => i.status !== 'complete')
      const atlComplete = atlItems.filter(i => i.status === 'complete').length
      const atlTotal = atlItems.length

      // ── Pillar 3: Homeroom Comments ────────────────────────────────────────
      const commentMissingStudents = showFullClass
        ? students.filter(s => !commentFilledMap.get(`${cid}_${s.id}`))
        : []
      const commentCompleteCount = showFullClass ? (students.length - commentMissingStudents.length) : 0
      const commentStatus = !showFullClass
        ? 'na'
        : students.length === 0 || commentMissingStudents.length === 0
          ? 'complete'
          : commentCompleteCount === 0
            ? 'missing'
            : 'partial'

      // ── Pillar 4: Nursery / Early Years Learning Progression ───────────────
      const criteriaCount = criteriaCountByKelas.get(cid) || 0
      const hasNurseryProgression = criteriaCount > 0
      const lpMilestoneMissingStudents = []
      const lpSuggestionMissingStudents = []
      let lpMilestoneCompleteCount = 0
      let lpSuggestionCompleteCount = 0

      if (showFullClass && hasNurseryProgression) {
        for (const s of students) {
          const filledCritSet = lpMilestoneMap.get(`${cid}_${s.id}_${targetTerm}`) || new Set()
          if (filledCritSet.size > 0) {
            lpMilestoneCompleteCount++
          } else {
            lpMilestoneMissingStudents.push({ id: s.id, name: s.name, filledCount: 0 })
          }

          if (lpSuggestionMap.get(`${cid}_${s.id}_${targetTerm}`)) {
            lpSuggestionCompleteCount++
          } else {
            lpSuggestionMissingStudents.push({ id: s.id, name: s.name })
          }
        }
      }

      const lpMilestoneStatus = (!showFullClass || !hasNurseryProgression)
        ? 'na'
        : students.length === 0 || lpMilestoneMissingStudents.length === 0
          ? 'complete'
          : lpMilestoneCompleteCount === 0
            ? 'missing'
            : 'partial'

      const lpSuggestionStatus = (!showFullClass || !hasNurseryProgression)
        ? 'na'
        : students.length === 0 || lpSuggestionMissingStudents.length === 0
          ? 'complete'
          : lpSuggestionCompleteCount === 0
            ? 'missing'
            : 'partial'

      const totalIssues =
        incompleteStrands.length +
        incompleteAtls.length +
        (commentMissingStudents.length > 0 ? 1 : 0) +
        (lpMilestoneMissingStudents.length > 0 ? 1 : 0) +
        (lpSuggestionMissingStudents.length > 0 ? 1 : 0)

      const hasMissingTotal =
        strandMissingCount > 0 ||
        incompleteAtls.some(a => a.status === 'missing') ||
        commentStatus === 'missing' ||
        lpMilestoneStatus === 'missing' ||
        lpSuggestionStatus === 'missing'

      return {
        kelasId: cid,
        kelasName: cls.kelas_nama,
        levelKey: level.key,
        levelLabel: level.label,
        homeroomNames,
        showFullClass,
        studentCount: students.length,
        strandItems,
        incompleteStrands,
        strandComplete,
        strandTotal,
        strandMissingCount,
        atlItems,
        incompleteAtls,
        atlComplete,
        atlTotal,
        commentCompleteCount,
        commentMissingStudents,
        commentStatus,
        criteriaCount,
        hasNurseryProgression,
        lpMilestoneCompleteCount,
        lpMilestoneMissingStudents,
        lpMilestoneStatus,
        lpSuggestionCompleteCount,
        lpSuggestionMissingStudents,
        lpSuggestionStatus,
        totalIssues,
        hasMissingTotal
      }
    })
  }, [
    semester,
    lpTerm,
    rawState,
    includeInactive,
    sortedAccessibleClasses,
    isAdminOrPrincipal,
    currentUid,
    masterPypSubjectClasses,
    masterPypStrandClasses,
    masterPypSubjects,
    selectedYearId,
    selectedYearName,
    allPypUnits,
    strandMetaMap,
    atlPivots,
    atlNameMap
  ])

  // Apply Level, Class, Search & OnlyIncomplete filters
  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return classReports.filter(r => {
      if (levelFilter !== 'all' && r.levelKey !== levelFilter) return false
      if (classFilter !== 'all' && String(r.kelasId) !== String(classFilter)) return false
      if (onlyIncomplete && r.totalIssues === 0) return false
      if (q) {
        const hitClass =
          r.kelasName.toLowerCase().includes(q) ||
          r.homeroomNames.toLowerCase().includes(q)
        const hitStrand = r.strandItems.some(s =>
          s.subjectName.toLowerCase().includes(q) ||
          s.strandName.toLowerCase().includes(q) ||
          s.teacherLabel.toLowerCase().includes(q) ||
          s.missingStudentsText.toLowerCase().includes(q)
        )
        const hitAtl = r.atlItems.some(a =>
          a.atlName.toLowerCase().includes(q) ||
          a.unitTitle.toLowerCase().includes(q) ||
          a.missingStudents.some(s => s.name.toLowerCase().includes(q))
        )
        const hitComment = r.commentMissingStudents.some(s => s.name.toLowerCase().includes(q))
        const hitLp =
          r.lpMilestoneMissingStudents.some(s => s.name.toLowerCase().includes(q)) ||
          r.lpSuggestionMissingStudents.some(s => s.name.toLowerCase().includes(q))
        if (!hitClass && !hitStrand && !hitAtl && !hitComment && !hitLp) return false
      }
      return true
    })
  }, [classReports, levelFilter, classFilter, onlyIncomplete, searchQuery])

  // Top KPI totals computed across level/class scope (regardless of onlyIncomplete toggle)
  const kpiStats = useMemo(() => {
    const scope = classReports.filter(r => {
      if (levelFilter !== 'all' && r.levelKey !== levelFilter) return false
      if (classFilter !== 'all' && String(r.kelasId) !== String(classFilter)) return false
      return true
    })
    let completeClasses = 0
    let strandMissingTotal = 0
    let strandPartialTotal = 0
    let atlIncompleteTotal = 0
    let commentIncompleteClasses = 0
    let lpIncompleteClasses = 0

    for (const r of scope) {
      if (r.totalIssues === 0) completeClasses++
      for (const s of r.incompleteStrands) {
        if (s.status === 'missing') strandMissingTotal++
        else strandPartialTotal++
      }
      atlIncompleteTotal += r.incompleteAtls.length
      if (r.showFullClass && r.commentMissingStudents.length > 0) commentIncompleteClasses++
      if (r.showFullClass && r.hasNurseryProgression && (r.lpMilestoneMissingStudents.length > 0 || r.lpSuggestionMissingStudents.length > 0)) {
        lpIncompleteClasses++
      }
    }

    return {
      totalClasses: scope.length,
      completeClasses,
      strandMissingTotal,
      strandPartialTotal,
      atlIncompleteTotal,
      commentIncompleteClasses,
      lpIncompleteClasses
    }
  }, [classReports, levelFilter, classFilter])

  const toggleExpandClass = (kelasId) => {
    setExpandedKelasIds(prev => {
      const next = new Set(prev)
      if (next.has(kelasId)) next.delete(kelasId)
      else next.add(kelasId)
      return next
    })
  }

  const allVisibleExpanded =
    filteredReports.length > 0 && filteredReports.every(r => expandedKelasIds.has(r.kelasId))

  const handleToggleExpandAll = () => {
    if (allVisibleExpanded) {
      setExpandedKelasIds(new Set())
    } else {
      setExpandedKelasIds(new Set(filteredReports.map(r => r.kelasId)))
    }
  }

  const handleExportExcel = async () => {
    if (filteredReports.length === 0) return
    setExporting(true)
    try {
      await exportPypCompletenessExcel({
        classReports: filteredReports,
        semester,
        lpTerm,
        yearName: selectedYearName
      })
    } catch (err) {
      console.error('Export Excel error:', err)
      setError(err.message || 'Failed to export Excel.')
    } finally {
      setExporting(false)
    }
  }

  const renderStatusPill = (label, statusKey) => {
    const pal = badgePalette[statusKey] || badgePalette.neutral
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          padding: '2px 8px',
          borderRadius: '4px',
          fontSize: '11px',
          fontWeight: 600,
          background: pal.bg,
          color: pal.text,
          border: `1px solid ${pal.border}`,
          whiteSpace: 'nowrap'
        }}
      >
        {label}
      </span>
    )
  }

  const statusRank = (s) => (s === 'missing' ? 0 : s === 'partial' ? 1 : 2)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* ── Header & Single-Action Toolbar ──────────────────────────────── */}
      <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '20px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px', marginBottom: '16px' }}>
          <div>
            <h3 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 4px 0', color: textPrimary, letterSpacing: '-0.01em', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FontAwesomeIcon icon={faListCheck} style={{ color: textSecondary, fontSize: '14px' }} />
              PYP Grade &amp; Report Completeness Recap
            </h3>
            <p style={{ fontSize: '13px', color: textSecondary, margin: 0 }}>
              Track missing subject strands, ATL assessments, Homeroom Comments, and Learning Progress per class (AY {selectedYearName || '-'}).
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              style={{
                background: subtleBg,
                color: textPrimary,
                border: `1px solid ${borderColor}`,
                borderRadius: '6px',
                padding: '7px 12px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <FontAwesomeIcon icon={loading ? faSpinner : faRotateRight} spin={loading} style={{ fontSize: '11px' }} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting || loading || filteredReports.length === 0}
              style={{
                background: isDark ? '#FFFFFF' : '#18181B',
                color: isDark ? '#09090B' : '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                padding: '7px 14px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: (exporting || loading || filteredReports.length === 0) ? 'not-allowed' : 'pointer',
                opacity: (exporting || loading || filteredReports.length === 0) ? 0.6 : 1,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <FontAwesomeIcon icon={exporting ? faSpinner : faFileExcel} spin={exporting} style={{ fontSize: '12px' }} />
              <span>{exporting ? 'Exporting...' : 'Export Excel'}</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px', paddingTop: '14px', borderTop: `1px solid ${borderColor}` }}>
          {/* 1. Semester */}
          <div>
            <label style={{ fontSize: '10px', fontWeight: 700, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: '5px' }}>
              1. Semester
            </label>
            <div style={{ display: 'flex', borderRadius: '6px', border: `1px solid ${borderColor}`, background: subtleBg, padding: '2px', gap: '2px' }}>
              {['1', '2'].map(semVal => (
                <button
                  key={semVal}
                  type="button"
                  onClick={() => handleSemesterChange(semVal)}
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    fontSize: '11px',
                    fontWeight: semester === semVal ? 700 : 500,
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    background: semester === semVal ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                    color: semester === semVal ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary
                  }}
                >
                  Sem {semVal}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Learning Progress Term */}
          <div>
            <label style={{ fontSize: '10px', fontWeight: 700, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: '5px' }}>
              2. Learning Progress Term
            </label>
            <select
              value={lpTerm}
              onChange={(e) => setLpTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px',
                fontSize: '12px',
                fontWeight: 600,
                borderRadius: '6px',
                border: `1px solid ${borderColor}`,
                background: isDark ? '#27272A' : '#FFFFFF',
                color: textPrimary,
                cursor: 'pointer'
              }}
            >
              {semester === '1' ? (
                <>
                  <option value="1">Term 1 (Sem 1)</option>
                  <option value="2">Term 2 (Sem 1)</option>
                </>
              ) : (
                <>
                  <option value="3">Term 3 (Sem 2)</option>
                  <option value="4">Term 4 (Sem 2)</option>
                </>
              )}
            </select>
          </div>

          {/* 3. Level */}
          <div>
            <label style={{ fontSize: '10px', fontWeight: 700, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: '5px' }}>
              3. Level
            </label>
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px',
                fontSize: '12px',
                fontWeight: 600,
                borderRadius: '6px',
                border: `1px solid ${borderColor}`,
                background: isDark ? '#27272A' : '#FFFFFF',
                color: textPrimary,
                cursor: 'pointer'
              }}
            >
              <option value="all">All Levels ({sortedAccessibleClasses.length})</option>
              <option value="nursery">Nursery (N1–N2)</option>
              <option value="kindy">Kindy (K1–K2)</option>
              <option value="elementary">Elementary (E1–E5)</option>
            </select>
          </div>

          {/* 4. Class */}
          <div>
            <label style={{ fontSize: '10px', fontWeight: 700, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: '5px' }}>
              4. Class ({levelFilteredClassOptions.length})
            </label>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px',
                fontSize: '12px',
                fontWeight: 600,
                borderRadius: '6px',
                border: `1px solid ${borderColor}`,
                background: isDark ? '#27272A' : '#FFFFFF',
                color: textPrimary,
                cursor: 'pointer'
              }}
            >
              <option value="all">All Classes</option>
              {levelFilteredClassOptions.map(c => (
                <option key={c.kelas_id} value={String(c.kelas_id)}>
                  {c.kelas_nama}
                </option>
              ))}
            </select>
          </div>

          {/* 5. Search */}
          <div>
            <label style={{ fontSize: '10px', fontWeight: 700, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: '5px' }}>
              5. Search Class / Subject / Student / Teacher
            </label>
            <div style={{ position: 'relative' }}>
              <FontAwesomeIcon
                icon={faSearch}
                style={{
                  position: 'absolute',
                  left: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: textSecondary,
                  fontSize: '11px',
                  pointerEvents: 'none'
                }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search..."
                style={{
                  width: '100%',
                  padding: '7px 26px 7px 28px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: `1px solid ${borderColor}`,
                  background: isDark ? '#27272A' : '#FFFFFF',
                  color: textPrimary,
                  outline: 'none'
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{
                    position: 'absolute',
                    right: '7px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'none',
                    cursor: 'pointer',
                    color: textSecondary,
                    padding: '2px'
                  }}
                >
                  <FontAwesomeIcon icon={faTimes} style={{ fontSize: '11px' }} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Toggle Row */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '14px', paddingTop: '12px', borderTop: `1px solid ${borderColor}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', color: textPrimary, cursor: 'pointer', fontWeight: 500 }}>
              <input
                type="checkbox"
                checked={onlyIncomplete}
                onChange={(e) => setOnlyIncomplete(e.target.checked)}
                style={{ cursor: 'pointer' }}
              />
              <span>Show incomplete items only</span>
            </label>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', color: textSecondary, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                style={{ cursor: 'pointer' }}
              />
              <span>Include inactive / resigned students</span>
            </label>
          </div>

          {filteredReports.length > 0 && (
            <button
              type="button"
              onClick={handleToggleExpandAll}
              style={{
                background: 'none',
                border: 'none',
                color: isDark ? '#60A5FA' : '#0284C7',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                padding: 0
              }}
            >
              {allVisibleExpanded ? 'Collapse All Details' : 'Expand All Details'}
            </button>
          )}
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div
          style={{
            background: badgePalette.missing.bg,
            border: `1px solid ${badgePalette.missing.border}`,
            color: badgePalette.missing.text,
            borderRadius: '8px',
            padding: '12px 16px',
            fontSize: '12px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <FontAwesomeIcon icon={faExclamationTriangle} />
          <span>{error}</span>
        </div>
      )}

      {/* ── Summary KPI Bento Row ─────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
        <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '14px 16px' }}>
          <div style={{ fontSize: '11px', color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
            100% Complete Classes
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: textPrimary }}>
            {kpiStats.completeClasses} <span style={{ fontSize: '13px', fontWeight: 500, color: textSecondary }}>/ {kpiStats.totalClasses} classes</span>
          </div>
        </div>

        <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '14px 16px' }}>
          <div style={{ fontSize: '11px', color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
            Missing / Partial Strands
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
            <span style={{ fontSize: '22px', fontWeight: 700, color: kpiStats.strandMissingTotal > 0 ? badgePalette.missing.text : textPrimary }}>
              {kpiStats.strandMissingTotal}
            </span>
            <span style={{ fontSize: '12px', color: textSecondary }}>
              all empty • <strong style={{ color: kpiStats.strandPartialTotal > 0 ? badgePalette.partial.text : textPrimary }}>{kpiStats.strandPartialTotal}</strong> partial
            </span>
          </div>
        </div>

        <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '14px 16px' }}>
          <div style={{ fontSize: '11px', color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
            Incomplete Unit ATL
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: kpiStats.atlIncompleteTotal > 0 ? badgePalette.partial.text : textPrimary }}>
            {kpiStats.atlIncompleteTotal} <span style={{ fontSize: '13px', fontWeight: 500, color: textSecondary }}>ATL item(s)</span>
          </div>
        </div>

        <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '14px 16px' }}>
          <div style={{ fontSize: '11px', color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
            Comment &amp; Learning Progress
          </div>
          <div style={{ fontSize: '13px', fontWeight: 600, color: textPrimary, marginTop: '4px', lineHeight: 1.5 }}>
            <span style={{ color: kpiStats.commentIncompleteClasses > 0 ? badgePalette.partial.text : badgePalette.complete.text }}>
              {kpiStats.commentIncompleteClasses} classes
            </span>{' '}
            comment •{' '}
            <span style={{ color: kpiStats.lpIncompleteClasses > 0 ? badgePalette.partial.text : badgePalette.complete.text }}>
              {kpiStats.lpIncompleteClasses} classes
            </span>{' '}
            LP T{lpTerm}
          </div>
        </div>
      </div>

      {/* ── Main Content: Loading / Empty / Class Accordion Table ─────────── */}
      {loading ? (
        <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '48px 20px', textAlign: 'center' }}>
          <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '22px', color: textSecondary, marginBottom: '10px' }} />
          <p style={{ margin: 0, fontSize: '13px', color: textSecondary }}>
            Checking Strands, ATL, Homeroom Comments, and Learning Progress completeness...
          </p>
        </div>
      ) : filteredReports.length === 0 ? (
        <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '48px 20px', textAlign: 'center' }}>
          <FontAwesomeIcon icon={faCheckCircle} style={{ fontSize: '24px', color: badgePalette.complete.text, marginBottom: '10px' }} />
          <p style={{ margin: '0 0 4px 0', fontSize: '14px', fontWeight: 600, color: textPrimary }}>
            {onlyIncomplete && classReports.length > 0
              ? 'All classes in this filter are 100% complete'
              : 'No classes match the current filter'}
          </p>
          <p style={{ margin: 0, fontSize: '12px', color: textSecondary }}>
            {onlyIncomplete && classReports.length > 0
              ? 'Uncheck "Show incomplete items only" to view all classes.'
              : 'Try changing the Semester, Level, or search query.'}
          </p>
        </div>
      ) : (
        <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr style={{ background: subtleBg, borderBottom: `1px solid ${borderColor}`, textAlign: 'left', fontSize: '11px', color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <th style={{ padding: '10px 14px', width: '32px' }}></th>
                  <th style={{ padding: '10px 12px' }}>Class &amp; Homeroom</th>
                  <th style={{ padding: '10px 12px', textAlign: 'center' }}>Students</th>
                  <th style={{ padding: '10px 12px' }}>Strands (Sem {semester})</th>
                  <th style={{ padding: '10px 12px' }}>ATL Units</th>
                  <th style={{ padding: '10px 12px' }}>Homeroom Comment</th>
                  <th style={{ padding: '10px 12px' }}>Learning Progress (T{lpTerm})</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredReports.map((r) => {
                  const isExpanded = expandedKelasIds.has(r.kelasId)
                  const strandKey = r.strandTotal === 0
                    ? 'neutral'
                    : r.strandComplete === r.strandTotal
                      ? 'complete'
                      : r.strandMissingCount > 0
                        ? 'missing'
                        : 'partial'
                  const atlKey = !r.showFullClass || r.atlTotal === 0
                    ? 'neutral'
                    : r.atlComplete === r.atlTotal
                      ? 'complete'
                      : r.incompleteAtls.some(a => a.status === 'missing')
                        ? 'missing'
                        : 'partial'
                  const lpCombinedKey = (!r.showFullClass || !r.hasNurseryProgression)
                    ? 'neutral'
                    : (r.lpMilestoneStatus === 'complete' && r.lpSuggestionStatus === 'complete')
                      ? 'complete'
                      : (r.lpMilestoneStatus === 'missing' || r.lpSuggestionStatus === 'missing')
                        ? 'missing'
                        : 'partial'

                  return (
                    <React.Fragment key={r.kelasId}>
                      <tr
                        onClick={() => toggleExpandClass(r.kelasId)}
                        style={{
                          borderBottom: `1px solid ${borderColor}`,
                          cursor: 'pointer',
                          background: isExpanded ? subtleBg : 'transparent'
                        }}
                      >
                        <td style={{ padding: '12px 14px', color: textSecondary }}>
                          <FontAwesomeIcon icon={isExpanded ? faChevronDown : faChevronRight} style={{ fontSize: '11px' }} />
                        </td>
                        <td style={{ padding: '12px 12px' }}>
                          <div style={{ fontWeight: 700, color: textPrimary, fontSize: '13px' }}>{r.kelasName}</div>
                          <div style={{ fontSize: '11px', color: textSecondary, marginTop: '2px' }}>{r.homeroomNames}</div>
                        </td>
                        <td style={{ padding: '12px 12px', textAlign: 'center', fontWeight: 600, color: textPrimary }}>
                          {r.studentCount}
                        </td>
                        <td style={{ padding: '12px 12px' }}>
                          {renderStatusPill(
                            r.strandTotal > 0 ? `${r.strandComplete}/${r.strandTotal} complete` : 'No strands',
                            strandKey
                          )}
                        </td>
                        <td style={{ padding: '12px 12px' }}>
                          {r.showFullClass
                            ? renderStatusPill(r.atlTotal > 0 ? `${r.atlComplete}/${r.atlTotal} complete` : 'No ATL', atlKey)
                            : renderStatusPill('Homeroom Only', 'neutral')}
                        </td>
                        <td style={{ padding: '12px 12px' }}>
                          {r.showFullClass
                            ? renderStatusPill(`${r.commentCompleteCount}/${r.studentCount} filled`, r.commentStatus)
                            : renderStatusPill('Homeroom Only', 'neutral')}
                        </td>
                        <td style={{ padding: '12px 12px' }}>
                          {r.showFullClass && r.hasNurseryProgression
                            ? renderStatusPill(
                                `M:${r.lpMilestoneCompleteCount}/${r.studentCount} • S:${r.lpSuggestionCompleteCount}/${r.studentCount}`,
                                lpCombinedKey
                              )
                            : renderStatusPill('-', 'neutral')}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                          {r.totalIssues === 0
                            ? renderStatusPill('Complete', 'complete')
                            : renderStatusPill(`${r.totalIssues} incomplete`, r.hasMissingTotal ? 'missing' : 'partial')}
                        </td>
                      </tr>

                      {/* Expanded Drill-Down Panel */}
                      {isExpanded && (
                        <tr style={{ borderBottom: `1px solid ${borderColor}`, background: isDark ? '#121215' : '#FAF9F7' }}>
                          <td colSpan={8} style={{ padding: '16px 24px 20px 44px' }}>
                            {r.totalIssues === 0 ? (
                              <div style={{ fontSize: '12px', color: badgePalette.complete.text, fontWeight: 600 }}>
                                All Strands, ATL, Homeroom Comments, and Learning Progress records in {r.kelasName} are complete.
                              </div>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                {/* 1. Incomplete Strands */}
                                {r.incompleteStrands.length > 0 && (
                                  <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '6px', padding: '14px 16px' }}>
                                    <div style={{ fontSize: '12px', fontWeight: 700, color: textPrimary, marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                      <FontAwesomeIcon icon={faBookOpen} style={{ color: textSecondary, fontSize: '12px' }} />
                                      <span>Incomplete Strands ({r.incompleteStrands.length})</span>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                      {[...r.incompleteStrands]
                                        .sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.subjectName.localeCompare(b.subjectName))
                                        .map(item => (
                                          <div
                                            key={`${item.subjectId}_${item.strandId}`}
                                            style={{
                                              padding: '10px 12px',
                                              borderRadius: '6px',
                                              border: `1px solid ${borderColor}`,
                                              background: subtleBg,
                                              display: 'flex',
                                              justifyContent: 'space-between',
                                              alignItems: 'flex-start',
                                              gap: '12px',
                                              flexWrap: 'wrap'
                                            }}
                                          >
                                            <div style={{ flex: '1 1 360px' }}>
                                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                                                <span style={{ fontWeight: 700, color: textPrimary, fontSize: '12px' }}>
                                                  {item.subjectName} — {item.strandName}
                                                </span>
                                                {renderStatusPill(item.status === 'missing' ? 'All Empty' : 'Partial', item.status)}
                                              </div>
                                              <div style={{ fontSize: '11px', color: textSecondary, marginBottom: '6px' }}>
                                                Teacher: <strong style={{ color: textPrimary }}>{item.teacherLabel}</strong>
                                                {item.unitSummaries.length > 0 && (
                                                  <span>
                                                    {' '}• Units: {item.unitSummaries.map(u => `U${u.unitNumber}: ${u.filledCount}/${r.studentCount}`).join(', ')}
                                                  </span>
                                                )}
                                              </div>
                                              {item.status === 'partial' && item.missingStudentsDisplay.length > 0 && (
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                                  {item.missingStudentsDisplay.map(st => (
                                                    <span
                                                      key={st.id}
                                                      style={{
                                                        fontSize: '11px',
                                                        padding: '2px 7px',
                                                        borderRadius: '4px',
                                                        background: cardBg,
                                                        border: `1px solid ${borderColor}`,
                                                        color: textPrimary
                                                      }}
                                                    >
                                                      {st.name} <span style={{ color: textSecondary }}>({st.note})</span>
                                                    </span>
                                                  ))}
                                                </div>
                                              )}
                                            </div>

                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                onJumpToSubject(r.kelasId, item.subjectId, semester)
                                              }}
                                              style={{
                                                background: cardBg,
                                                color: textPrimary,
                                                border: `1px solid ${borderColor}`,
                                                borderRadius: '5px',
                                                padding: '5px 10px',
                                                fontSize: '11px',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                                whiteSpace: 'nowrap'
                                              }}
                                            >
                                              <span>Open Input</span>
                                              <FontAwesomeIcon icon={faArrowRight} style={{ fontSize: '10px' }} />
                                            </button>
                                          </div>
                                        ))}
                                    </div>
                                  </div>
                                )}

                                {/* 2. Incomplete ATLs */}
                                {r.incompleteAtls.length > 0 && (
                                  <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '6px', padding: '14px 16px' }}>
                                    <div style={{ fontSize: '12px', fontWeight: 700, color: textPrimary, marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                      <FontAwesomeIcon icon={faBrain} style={{ color: textSecondary, fontSize: '12px' }} />
                                      <span>Incomplete Unit ATL ({r.incompleteAtls.length})</span>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                      {r.incompleteAtls.map(atl => (
                                        <div
                                          key={`${atl.unitId}_${atl.atlId}`}
                                          style={{
                                            padding: '9px 12px',
                                            borderRadius: '6px',
                                            border: `1px solid ${borderColor}`,
                                            background: subtleBg
                                          }}
                                        >
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: atl.status === 'partial' ? '6px' : '0' }}>
                                            <span style={{ fontWeight: 700, color: textPrimary, fontSize: '12px' }}>
                                              {atl.unitTitle} — {atl.atlName}
                                            </span>
                                            {renderStatusPill(`${atl.filledCount}/${r.studentCount} students`, atl.status)}
                                          </div>
                                          {atl.status === 'partial' && (
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                              {atl.missingStudents.map(st => (
                                                <span
                                                  key={st.id}
                                                  style={{
                                                    fontSize: '11px',
                                                    padding: '2px 7px',
                                                    borderRadius: '4px',
                                                    background: cardBg,
                                                    border: `1px solid ${borderColor}`,
                                                    color: textPrimary
                                                  }}
                                                >
                                                  {st.name}
                                                </span>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* 3. Homeroom Comment */}
                                {r.showFullClass && r.commentMissingStudents.length > 0 && (
                                  <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '6px', padding: '14px 16px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                                      <div style={{ fontSize: '12px', fontWeight: 700, color: textPrimary, display: 'flex', alignItems: 'center', gap: '7px' }}>
                                        <FontAwesomeIcon icon={faHouseUser} style={{ color: textSecondary, fontSize: '12px' }} />
                                        <span>Incomplete Semester {semester} Homeroom Comments ({r.commentCompleteCount}/{r.studentCount})</span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          onJumpToHomeroom(r.kelasId, semester)
                                        }}
                                        style={{
                                          background: subtleBg,
                                          color: textPrimary,
                                          border: `1px solid ${borderColor}`,
                                          borderRadius: '5px',
                                          padding: '5px 10px',
                                          fontSize: '11px',
                                          fontWeight: 600,
                                          cursor: 'pointer',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '5px'
                                        }}
                                      >
                                        <span>Open Comments</span>
                                        <FontAwesomeIcon icon={faArrowRight} style={{ fontSize: '10px' }} />
                                      </button>
                                    </div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                      {r.commentMissingStudents.length === r.studentCount ? (
                                        <span style={{ fontSize: '11px', color: badgePalette.missing.text, fontWeight: 600 }}>
                                          All students ({r.studentCount}) are missing Homeroom Comments.
                                        </span>
                                      ) : (
                                        r.commentMissingStudents.map(st => (
                                          <span
                                            key={st.id}
                                            style={{
                                              fontSize: '11px',
                                              padding: '2px 7px',
                                              borderRadius: '4px',
                                              background: subtleBg,
                                              border: `1px solid ${borderColor}`,
                                              color: textPrimary
                                            }}
                                          >
                                            {st.name}
                                          </span>
                                        ))
                                      )}
                                    </div>
                                  </div>
                                )}

                                {/* 4. Learning Progress */}
                                {r.showFullClass && r.hasNurseryProgression && (r.lpMilestoneMissingStudents.length > 0 || r.lpSuggestionMissingStudents.length > 0) && (
                                  <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '6px', padding: '14px 16px' }}>
                                    <div style={{ fontSize: '12px', fontWeight: 700, color: textPrimary, marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                      <FontAwesomeIcon icon={faSeedling} style={{ color: textSecondary, fontSize: '12px' }} />
                                      <span>Learning Progress — Term {lpTerm} ({r.criteriaCount} criteria)</span>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                      {r.lpMilestoneMissingStudents.length > 0 && (
                                        <div style={{ padding: '9px 12px', borderRadius: '6px', border: `1px solid ${borderColor}`, background: subtleBg }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                                            <span style={{ fontWeight: 700, fontSize: '12px', color: textPrimary }}>Milestones Score</span>
                                            {renderStatusPill(`${r.lpMilestoneCompleteCount}/${r.studentCount} students scored`, r.lpMilestoneStatus)}
                                          </div>
                                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                            {r.lpMilestoneMissingStudents.length === r.studentCount ? (
                                              <span style={{ fontSize: '11px', color: badgePalette.missing.text, fontWeight: 600 }}>
                                                All students ({r.studentCount}) have no milestones scored for Term {lpTerm}.
                                              </span>
                                            ) : (
                                              r.lpMilestoneMissingStudents.map(st => (
                                                <span
                                                  key={st.id}
                                                  style={{
                                                    fontSize: '11px',
                                                    padding: '2px 7px',
                                                    borderRadius: '4px',
                                                    background: cardBg,
                                                    border: `1px solid ${borderColor}`,
                                                    color: textPrimary
                                                  }}
                                                >
                                                  {st.name} <span style={{ color: textSecondary }}>(0 scored)</span>
                                                </span>
                                              ))
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {r.lpSuggestionMissingStudents.length > 0 && (
                                        <div style={{ padding: '9px 12px', borderRadius: '6px', border: `1px solid ${borderColor}`, background: subtleBg }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                                            <span style={{ fontWeight: 700, fontSize: '12px', color: textPrimary }}>Suggestions to Move Forward</span>
                                            {renderStatusPill(`${r.lpSuggestionCompleteCount}/${r.studentCount} students filled`, r.lpSuggestionStatus)}
                                          </div>
                                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                            {r.lpSuggestionMissingStudents.length === r.studentCount ? (
                                              <span style={{ fontSize: '11px', color: badgePalette.missing.text, fontWeight: 600 }}>
                                                All students ({r.studentCount}) are missing suggestions for Term {lpTerm}.
                                              </span>
                                            ) : (
                                              r.lpSuggestionMissingStudents.map(st => (
                                                <span
                                                  key={st.id}
                                                  style={{
                                                    fontSize: '11px',
                                                    padding: '2px 7px',
                                                    borderRadius: '4px',
                                                    background: cardBg,
                                                    border: `1px solid ${borderColor}`,
                                                    color: textPrimary
                                                  }}
                                                >
                                                  {st.name}
                                                </span>
                                              ))
                                            )}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
