'use client'

import React, { useState, useEffect, useMemo } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faFileExcel,
  faSearch,
  faSpinner,
  faLayerGroup,
  faInfoCircle,
  faEye,
  faCommentDots,
  faTimes,
  faBookOpen,
  faEdit,
  faCheck
} from '@fortawesome/free-solid-svg-icons'
import ExcelJS from 'exceljs'
import { fetchAllRows } from '@/lib/utils'
import { computeMypSemesterFinalGrade } from '../lib/mypGradeUtils'

export default function UnitGradeRecap({
  theme,
  isDark,
  reportYears = [],
  reportFilters = {},
  handleReportFilterChange,
  reportKelasOptions = [],
  supabase,
  isAdmin = false,
  currentUserId = null
}) {
  const [selectedUnit, setSelectedUnit] = useState(1) // Default to Unit 1
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [showInactive, setShowInactive] = useState(false)

  // Internal class list fallback in case parent options are loading or filtered out
  const [internalClasses, setInternalClasses] = useState([])
  const classesList = (reportKelasOptions && reportKelasOptions.length > 0) ? reportKelasOptions : internalClasses

  // Resolve current user ID & privileged edit access safely across all roles
  const { effectiveUserId, effectiveIsAdmin } = useMemo(() => {
    let uid = currentUserId ? Number(currentUserId) : null
    let adminAccess = Boolean(isAdmin)
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('user_data')
        if (raw) {
          const parsed = JSON.parse(raw)
          if (!uid) uid = Number(parsed.userID || parsed.user_id || parsed.userId || parsed.id || 0) || null
          const roleLower = String(parsed.roleName || parsed.role || '').toLowerCase()
          if (
            parsed.isAdmin ||
            parsed.is_admin ||
            parsed.isPrincipal ||
            parsed.is_principal ||
            parsed.isCurriculum ||
            parsed.is_curriculum ||
            roleLower === 'admin'
          ) {
            adminAccess = true
          }
        }
      } catch {}
    }
    return { effectiveUserId: uid, effectiveIsAdmin: adminAccess }
  }, [currentUserId, isAdmin])

  // Data states
  const [students, setStudents] = useState([])
  const [topics, setTopics] = useState([])
  const [assessments, setAssessments] = useState([])
  const [semesterAssessmentsBySubject, setSemesterAssessmentsBySubject] = useState({})
  const [subjectCommentsMap, setSubjectCommentsMap] = useState({})
  const [subjectTeachersBySubj, setSubjectTeachersBySubj] = useState({})
  const [grades, setGrades] = useState([])
  const [detailModalData, setDetailModalData] = useState(null)
  const [editingComment, setEditingComment] = useState(false)
  const [draftComment, setDraftComment] = useState('')
  const [savingComment, setSavingComment] = useState(false)
  const [commentNotice, setCommentNotice] = useState(null)

  const currentYearId = reportFilters.year
  const currentKelasId = reportFilters.kelas
  const targetSemester = selectedUnit <= 2 ? 1 : 2
  const semColLabel = targetSemester === 1 ? 'S1' : 'S2'

  useEffect(() => {
    if (!detailModalData) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setDetailModalData(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [detailModalData])

  const subtleBadgeBorder = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'

  // Final Grade (1-7) Badge Style Helper (Muted Monochrome Pastels)
  const getFinalGradeBadgeStyle = (grade) => {
    if (grade === null || grade === undefined || grade === '' || isNaN(grade)) {
      return null
    }
    const n = Number(grade)
    if (n >= 6) {
      return { bg: theme.greenBg, text: theme.greenText, border: subtleBadgeBorder }
    }
    if (n >= 4) {
      return { bg: theme.blueBg, text: theme.blueText, border: subtleBadgeBorder }
    }
    if (n >= 3) {
      return { bg: theme.yellowBg, text: theme.yellowText, border: subtleBadgeBorder }
    }
    return { bg: theme.redBg, text: theme.redText, border: subtleBadgeBorder }
  }

  // Criteria Badge Style Helper (0-8 scale, Muted Monochrome Pastels)
  const getCriteriaBadgeStyle = (score) => {
    if (score === null || score === undefined || score === '' || isNaN(score)) {
      return null
    }
    const n = Number(score)
    if (n >= 7) {
      return { bg: theme.greenBg, text: theme.greenText, border: subtleBadgeBorder }
    }
    if (n >= 5) {
      return { bg: theme.blueBg, text: theme.blueText, border: subtleBadgeBorder }
    }
    if (n >= 3) {
      return { bg: theme.yellowBg, text: theme.yellowText, border: subtleBadgeBorder }
    }
    return { bg: theme.redBg, text: theme.redText, border: subtleBadgeBorder }
  }

  // Fallback direct fetch of MYP classes for currentYearId
  useEffect(() => {
    if (!currentYearId) {
      setInternalClasses([])
      return
    }

    let isCancelled = false
    const fetchMypClasses = async () => {
      try {
        const { data: unitsData } = await supabase
          .from('unit')
          .select('unit_id, unit_name, is_myp')

        const mypIds = new Set(
          (unitsData || [])
            .filter(u => u.is_myp || (u.unit_name && u.unit_name.toUpperCase().includes('MYP')))
            .map(u => u.unit_id)
        )

        const { data: kData, error: kErr } = await supabase
          .from('kelas')
          .select('kelas_id, kelas_nama, kelas_unit_id')
          .eq('kelas_year_id', parseInt(currentYearId, 10))
          .order('kelas_nama')

        if (kErr) throw kErr

        if (!isCancelled) {
          const sorted = (kData || [])
            .filter(k => mypIds.has(k.kelas_unit_id))
            .sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
          setInternalClasses(sorted)
        }
      } catch (err) {
        console.error('Error fetching MYP classes in UnitGradeRecap:', err)
      }
    }

    fetchMypClasses()
    return () => {
      isCancelled = true
    }
  }, [currentYearId, supabase])

  // Load data whenever year, kelas, or selectedUnit changes
  useEffect(() => {
    if (!currentKelasId) {
      setStudents([])
      setTopics([])
      setAssessments([])
      setSemesterAssessmentsBySubject({})
      setSubjectCommentsMap({})
      setSubjectTeachersBySubj({})
      setGrades([])
      setDetailModalData(null)
      return
    }

    let isCancelled = false

    const fetchRecapData = async () => {
      setLoading(true)
      try {
        const parsedKelasId = parseInt(currentKelasId, 10)
        const semNum = selectedUnit <= 2 ? 1 : 2

        // 1. Fetch Students, All Class Topics (for unit & semester fallback mapping), and detail_kelas in parallel
        const [
          { data: detailSiswaData, error: dsErr },
          { data: allTopicData, error: tErr },
          { data: detailKelasData }
        ] = await Promise.all([
          supabase
            .from('detail_siswa')
            .select('detail_siswa_id, detail_siswa_user_id, users(user_id, user_nama_depan, user_nama_belakang, user_email, is_active, resign_date)')
            .eq('detail_siswa_kelas_id', parsedKelasId),
          supabase
            .from('topic')
            .select('topic_id, topic_nama, topic_subject_id, topic_urutan, subject(subject_id, subject_name, subject_user_id, custom_grade_boundaries, is_community_project)')
            .eq('topic_kelas_id', parsedKelasId),
          supabase
            .from('detail_kelas')
            .select('detail_kelas_id, detail_kelas_subject_id, teacher_user_id')
            .eq('detail_kelas_kelas_id', parsedKelasId)
        ])

        if (dsErr) throw dsErr
        if (tErr) throw tErr

        const formattedStudents = (detailSiswaData || [])
          .map(ds => ({
            id: ds.detail_siswa_id,
            userId: ds.detail_siswa_user_id,
            fullName: `${ds.users?.user_nama_depan || ''} ${ds.users?.user_nama_belakang || ''}`.trim() || 'Unknown Student',
            email: ds.users?.user_email || '',
            isActive: ds.users?.is_active !== false,
            resignDate: ds.users?.resign_date || null
          }))
          .sort((a, b) => a.fullName.localeCompare(b.fullName))

        const allTopicMetaMap = new Map()
        ;(allTopicData || []).forEach(t => {
          allTopicMetaMap.set(Number(t.topic_id), {
            subjectId: t.topic_subject_id,
            urutan: t.topic_urutan,
            topicName: t.topic_nama || (t.topic_urutan ? `Unit ${t.topic_urutan}` : ''),
            isCommunityProject: t.subject?.is_community_project === true
          })
        })

        const formattedTopics = (allTopicData || [])
          .filter(t => Number(t.topic_urutan) === Number(selectedUnit))
          .map(t => ({
            topicId: t.topic_id,
            topicName: t.topic_nama || `Unit ${selectedUnit}`,
            subjectId: t.topic_subject_id,
            subjectName: t.subject?.subject_name || `Subject #${t.topic_subject_id}`,
            subjectOwnerId: t.subject?.subject_user_id ? Number(t.subject.subject_user_id) : null,
            customGradeBoundaries: t.subject?.custom_grade_boundaries || null,
            isCommunityProject: t.subject?.is_community_project === true
          }))
          .sort((a, b) => a.subjectName.localeCompare(b.subjectName))

        const selectedTopicIdSet = new Set(formattedTopics.map(t => Number(t.topicId)))
        const subjectMetaById = new Map(formattedTopics.map(t => [Number(t.subjectId), t]))

        const dkSubjectMap = new Map()
        const teachersMapBySubj = {}
        const subjectHasAnyDk = new Set()
        const subjectHasDefaultDk = new Set()
        ;(detailKelasData || []).forEach(dk => {
          const sid = Number(dk.detail_kelas_subject_id)
          subjectHasAnyDk.add(sid)
          dkSubjectMap.set(Number(dk.detail_kelas_id), sid)
          if (!teachersMapBySubj[sid]) teachersMapBySubj[sid] = []
          if (dk.teacher_user_id) {
            if (!teachersMapBySubj[sid].includes(Number(dk.teacher_user_id))) {
              teachersMapBySubj[sid].push(Number(dk.teacher_user_id))
            }
          } else {
            subjectHasDefaultDk.add(sid)
          }
        })
        formattedTopics.forEach(t => {
          const sid = Number(t.subjectId)
          if (!teachersMapBySubj[sid]) teachersMapBySubj[sid] = []
          if ((!subjectHasAnyDk.has(sid) || subjectHasDefaultDk.has(sid)) && t.subjectOwnerId && !teachersMapBySubj[sid].includes(t.subjectOwnerId)) {
            teachersMapBySubj[sid].push(t.subjectOwnerId)
          }
        })

        // 2. Fetch all relevant assessments (both for selectedUnit topics and full targetSemester of those subjects)
        const allClassTopicIds = (allTopicData || []).map(t => t.topic_id)
        const detailKelasIds = (detailKelasData || []).map(dk => dk.detail_kelas_id)

        const assQueries = []
        if (allClassTopicIds.length > 0) {
          assQueries.push(
            supabase
              .from('assessment')
              .select('assessment_id, assessment_nama, assessment_topic_id, assessment_detail_kelas_id, assessment_semester, assessment_status, assessment_tanggal')
              .in('assessment_topic_id', allClassTopicIds)
          )
        }
        if (detailKelasIds.length > 0) {
          assQueries.push(
            supabase
              .from('assessment')
              .select('assessment_id, assessment_nama, assessment_topic_id, assessment_detail_kelas_id, assessment_semester, assessment_status, assessment_tanggal')
              .in('assessment_detail_kelas_id', detailKelasIds)
          )
        }

        const uniqueSubjectIds = [...new Set(formattedTopics.map(t => Number(t.subjectId)).filter(Boolean))]
        const [assResults, criteriaRes] = await Promise.all([
          Promise.all(assQueries),
          uniqueSubjectIds.length > 0
            ? supabase
                .from('criteria')
                .select('subject_id, code')
                .in('subject_id', uniqueSubjectIds)
                .order('code')
            : Promise.resolve({ data: [], error: null })
        ])

        if (criteriaRes?.error) throw criteriaRes.error
        const criteriaCodesBySubj = {}
        ;(criteriaRes?.data || []).forEach(c => {
          const sid = Number(c.subject_id)
          const code = String(c.code || '').trim().toUpperCase()
          if (!code) return
          if (!criteriaCodesBySubj[sid]) criteriaCodesBySubj[sid] = []
          if (!criteriaCodesBySubj[sid].includes(code)) criteriaCodesBySubj[sid].push(code)
        })
        formattedTopics.forEach(t => {
          t.requiredCriteria = criteriaCodesBySubj[Number(t.subjectId)] || []
        })
        const mergedAssMap = new Map()
        for (const res of assResults) {
          if (res.error) throw res.error
          for (const a of (res.data || [])) {
            mergedAssMap.set(Number(a.assessment_id), a)
          }
        }

        const allAssessments = Array.from(mergedAssMap.values())
        const unitAssessments = allAssessments.filter(a => selectedTopicIdSet.has(Number(a.assessment_topic_id)))

        // Map assessments belonging to targetSemester per subjectId (matching pdfGenerators.js rules)
        const semAssBySubj = {}
        const relevantAssessmentIds = new Set(unitAssessments.map(a => Number(a.assessment_id)))

        for (const a of allAssessments) {
          const tMeta = a.assessment_topic_id ? allTopicMetaMap.get(Number(a.assessment_topic_id)) : null
          const subjId = tMeta?.subjectId ?? (a.assessment_detail_kelas_id ? dkSubjectMap.get(Number(a.assessment_detail_kelas_id)) : null)
          if (!subjId || !subjectMetaById.has(Number(subjId))) continue

          const st = a.assessment_status
          if (st !== null && st !== undefined && ![0, 1, 3].includes(Number(st))) continue

          const isCp = subjectMetaById.get(Number(subjId))?.isCommunityProject === true
          const effectiveSem = (a.assessment_semester !== null && a.assessment_semester !== undefined)
            ? Number(a.assessment_semester)
            : (tMeta?.urutan ? (Number(tMeta.urutan) > 2 ? 2 : 1) : semNum)

          const matchesSem = isCp ? (effectiveSem === 0 || effectiveSem === semNum) : effectiveSem === semNum
          if (!matchesSem) continue

          if (!semAssBySubj[subjId]) semAssBySubj[subjId] = []
          semAssBySubj[subjId].push({
            assessment_id: Number(a.assessment_id),
            assessment_nama: a.assessment_nama || 'Assessment',
            assessment_tanggal: a.assessment_tanggal || null,
            unitUrutan: tMeta?.urutan ?? null,
            topicName: tMeta?.topicName || ''
          })
          relevantAssessmentIds.add(Number(a.assessment_id))
        }

        // Sort each subject's semester assessments by unit sequence then assessment id
        Object.keys(semAssBySubj).forEach(sid => {
          semAssBySubj[sid].sort((a, b) =>
            (a.unitUrutan ?? 99) - (b.unitUrutan ?? 99) || a.assessment_id - b.assessment_id
          )
        })

        // 3. Fetch ALL grades + subject_comment for targetSemester in parallel (paginated via fetchAllRows)
        const allIdsToFetch = Array.from(relevantAssessmentIds)
        const studentUserIds = formattedStudents.map(s => s.userId).filter(Boolean)
        const commentSemesters = semNum === 2 ? [2, 0] : [1]

        const [formattedGrades, commentRows] = await Promise.all([
          allIdsToFetch.length > 0
            ? fetchAllRows((from, to) =>
                supabase
                  .from('assessment_grades')
                  .select('grade_id, assessment_id, detail_siswa_id, criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade, final_grade, comments')
                  .in('assessment_id', allIdsToFetch)
                  .range(from, to)
              )
            : Promise.resolve([]),
          studentUserIds.length > 0
            ? fetchAllRows((from, to) =>
                supabase
                  .from('subject_comment')
                  .select('id, subject_id, student_user_id, comment_text, semester')
                  .eq('kelas_id', parsedKelasId)
                  .in('semester', commentSemesters)
                  .in('student_user_id', studentUserIds)
                  .range(from, to)
              ).catch(() => [])
            : Promise.resolve([])
        ])

        // Sort ascending by semester so semester-specific (2) takes precedence over CP annual (0)
        const nextCommentsMap = {}
        ;[...commentRows]
          .sort((a, b) => (a.semester ?? 0) - (b.semester ?? 0))
          .forEach(c => {
            nextCommentsMap[`${c.subject_id}_${c.student_user_id}`] = {
              id: c.id,
              text: c.comment_text ? c.comment_text.trim() : '',
              semester: c.semester
            }
          })

        if (!isCancelled) {
          setStudents(formattedStudents)
          setTopics(formattedTopics)
          setAssessments(unitAssessments)
          setSemesterAssessmentsBySubject(semAssBySubj)
          setSubjectCommentsMap(nextCommentsMap)
          setSubjectTeachersBySubj(teachersMapBySubj)
          setGrades(formattedGrades)
        }
      } catch (err) {
        console.error('Error fetching recap data:', err?.message || err)
      } finally {
        if (!isCancelled) setLoading(false)
      }
    }

    fetchRecapData()

    return () => {
      isCancelled = true
    }
  }, [currentKelasId, selectedUnit, supabase])

  // Map grades per student and subject (criteria A-D for selectedUnit + semester final 1-7)
  const { matrix, subjectStats, hiddenInactiveCount, hasToggleableInactive } = useMemo(() => {
    const studentGradesMap = {}
    students.forEach(st => {
      studentGradesMap[st.id] = {
        student: st,
        subjects: {},
        semesterFinals: {},
        semesterDetails: {}
      }
    })

    // Group unit assessments by topic
    const topicAssessmentMap = {}
    assessments.forEach(ass => {
      topicAssessmentMap[ass.assessment_topic_id] = topicAssessmentMap[ass.assessment_topic_id] || []
      topicAssessmentMap[ass.assessment_topic_id].push(ass)
    })

    // Index grades by assessmentId and detailSiswaId
    const gradesIndex = {}
    grades.forEach(g => {
      gradesIndex[`${g.assessment_id}_${g.detail_siswa_id}`] = g
    })

    // Populate matrix (selected unit A-D + full semester 1-7 overview + breakdowns & subject comments)
    topics.forEach(t => {
      const tAssessments = topicAssessmentMap[t.topicId] || []
      const semAssItems = semesterAssessmentsBySubject[t.subjectId] || []

      students.forEach(st => {
        let bestGrade = null
        let bestAssessment = null

        tAssessments.forEach(ass => {
          const g = gradesIndex[`${ass.assessment_id}_${st.id}`]
          if (
            g &&
            (g.criterion_a_grade != null ||
              g.criterion_b_grade != null ||
              g.criterion_c_grade != null ||
              g.criterion_d_grade != null ||
              g.final_grade != null)
          ) {
            if (!bestGrade) {
              bestGrade = g
              bestAssessment = ass
            }
          }
        })

        if (bestGrade && studentGradesMap[st.id]) {
          studentGradesMap[st.id].subjects[t.subjectId] = {
            subjectId: t.subjectId,
            subjectName: t.subjectName,
            topicId: t.topicId,
            topicName: t.topicName,
            assessmentName: bestAssessment?.assessment_nama || '',
            critA: bestGrade.criterion_a_grade,
            critB: bestGrade.criterion_b_grade,
            critC: bestGrade.criterion_c_grade,
            critD: bestGrade.criterion_d_grade,
            comments: bestGrade.comments || ''
          }
        }

        // Build per-unit / per-assessment breakdown & Semester Final Grade (1-7 scale)
        const semStudentGrades = []
        const unitAssessments = []
        for (const item of semAssItems) {
          const g = gradesIndex[`${item.assessment_id}_${st.id}`]
          if (g) semStudentGrades.push(g)
          unitAssessments.push({
            assessmentId: item.assessment_id,
            assessmentName: item.assessment_nama,
            unitUrutan: item.unitUrutan,
            topicName: item.topicName,
            critA: g?.criterion_a_grade ?? null,
            critB: g?.criterion_b_grade ?? null,
            critC: g?.criterion_c_grade ?? null,
            critD: g?.criterion_d_grade ?? null,
            comments: g?.comments ? String(g.comments).trim() : ''
          })
        }

        const semFinalObj = computeMypSemesterFinalGrade(semStudentGrades, t.customGradeBoundaries, t.requiredCriteria)
        const commentEntry = st.userId ? subjectCommentsMap[`${t.subjectId}_${st.userId}`] : null
        const subjectComment = commentEntry?.text || ''
        const subjectCommentId = commentEntry?.id || null

        if (studentGradesMap[st.id]) {
          if (semFinalObj) {
            studentGradesMap[st.id].semesterFinals[t.subjectId] = semFinalObj
          }
          studentGradesMap[st.id].semesterDetails[t.subjectId] = {
            semFinal: semFinalObj,
            unitAssessments,
            subjectComment,
            subjectCommentId
          }
        }
      })
    })

    const hasAnyGrade = (stId) =>
      Object.keys(studentGradesMap[stId]?.subjects || {}).length > 0 ||
      Object.keys(studentGradesMap[stId]?.semesterFinals || {}).length > 0 ||
      Object.values(studentGradesMap[stId]?.semesterDetails || {}).some(d => Boolean(d?.subjectComment))
    const effectiveStudents = students.filter(st => st.isActive || showInactive || hasAnyGrade(st.id))
    const hiddenInactive = students.filter(st => !st.isActive && !hasAnyGrade(st.id)).length

    // Calculate Subject Statistics (A, B, C, D averages, semester final average, assessed count)
    const statsPerSubject = {}
    topics.forEach(t => {
      const aScores = []
      const bScores = []
      const cScores = []
      const dScores = []
      const finalScores = []
      let assessedCount = 0

      effectiveStudents.forEach(st => {
        const cell = studentGradesMap[st.id]?.subjects[t.subjectId]
        if (cell) {
          let hasAny = false
          if (cell.critA != null) { aScores.push(Number(cell.critA)); hasAny = true }
          if (cell.critB != null) { bScores.push(Number(cell.critB)); hasAny = true }
          if (cell.critC != null) { cScores.push(Number(cell.critC)); hasAny = true }
          if (cell.critD != null) { dScores.push(Number(cell.critD)); hasAny = true }
          if (hasAny) assessedCount++
        }
        const semFinal = studentGradesMap[st.id]?.semesterFinals[t.subjectId]
        if (semFinal?.finalGrade != null) {
          finalScores.push(Number(semFinal.finalGrade))
        }
      })

      const calcAvg = (arr) => arr.length > 0 ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : null

      statsPerSubject[t.subjectId] = {
        subjectId: t.subjectId,
        subjectName: t.subjectName,
        gradedCount: assessedCount,
        totalStudents: effectiveStudents.length,
        critA_avg: calcAvg(aScores),
        critB_avg: calcAvg(bScores),
        critC_avg: calcAvg(cScores),
        critD_avg: calcAvg(dScores),
        semFinal_avg: calcAvg(finalScores)
      }
    })

    return {
      matrix: effectiveStudents.map(st => studentGradesMap[st.id]),
      subjectStats: statsPerSubject,
      hiddenInactiveCount: hiddenInactive,
      hasToggleableInactive: hiddenInactive > 0
    }
  }, [students, topics, assessments, semesterAssessmentsBySubject, subjectCommentsMap, grades, showInactive])

  // Filter matrix by student search query
  const filteredMatrix = useMemo(() => {
    if (!searchQuery.trim()) return matrix
    const q = searchQuery.toLowerCase()
    return matrix.filter(r => r.student.fullName.toLowerCase().includes(q))
  }, [matrix, searchQuery])

  // Current selected class name & year name
  const selectedKelasObj = classesList.find(k => k.kelas_id === parseInt(currentKelasId, 10))
  const selectedYearObj = reportYears.find(y => y.year_id === parseInt(currentYearId, 10))
  const kelasName = selectedKelasObj?.kelas_nama || 'Class'
  const yearName = selectedYearObj?.year_name || 'Academic Year'

  // Export to Excel function
  const handleExportExcel = async () => {
    if (exporting || !filteredMatrix.length || !topics.length) return
    setExporting(true)
    try {
      const wb = new ExcelJS.Workbook()
      wb.creator = 'School Admin System'
      wb.created = new Date()

      const ws = wb.addWorksheet(`Unit ${selectedUnit} Recap`)

      const thinBorder = {
        top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        right: { style: 'thin', color: { argb: 'FFD1D5DB' } }
      }

      // ── Header Title Info ──
      ws.mergeCells('A1:L1')
      const titleCell = ws.getCell('A1')
      titleCell.value = `IB MYP GRADE RECAP - UNIT ${selectedUnit}`
      titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF1E3A5F' } }
      titleCell.alignment = { vertical: 'middle' }
      ws.getRow(1).height = 24

      ws.mergeCells('A2:L2')
      const subCell = ws.getCell('A2')
      const formattedDate = new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
      subCell.value = `Class: ${kelasName}  |  Academic Year: ${yearName}  |  Export Date: ${formattedDate}`
      subCell.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF4B5563' } }
      ws.getRow(2).height = 18

      const startCol = 3 // Col C

      // Setup row 4 and row 5 for table header
      const row4 = ws.getRow(4)
      const row5 = ws.getRow(5)
      row4.height = 24
      row5.height = 20

      // Fixed columns: No & Student Name
      ws.getCell('A4').value = 'No'
      ws.getCell('B4').value = 'Student Name'
      ws.mergeCells('A4:A5')
      ws.mergeCells('B4:B5')

      let currentCol = startCol

      topics.forEach(t => {
        // Span 5 columns: A, B, C, D + Semester Final (S1/S2)
        const endCol = currentCol + 4
        ws.mergeCells(4, currentCol, 4, endCol)
        const cell = ws.getCell(4, currentCol)
        cell.value = t.subjectName
        cell.font = { name: 'Arial', size: 10, bold: true }
        cell.alignment = { horizontal: 'center', vertical: 'middle' }

        ws.getCell(5, currentCol).value = 'A'
        ws.getCell(5, currentCol + 1).value = 'B'
        ws.getCell(5, currentCol + 2).value = 'C'
        ws.getCell(5, currentCol + 3).value = 'D'
        ws.getCell(5, currentCol + 4).value = semColLabel

        currentCol = endCol + 1
      })

      const totalCols = currentCol - 1

      // Style header rows
      for (let r = 4; r <= 5; r++) {
        const row = ws.getRow(r)
        for (let c = 1; c <= totalCols; c++) {
          const cell = row.getCell(c)
          const isSemColHeader = r === 5 && c >= startCol && (c - startCol) % 5 === 4
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: isSemColHeader ? 'FF312E81' : 'FF1E3A5F' }
          }
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } }
          cell.border = thinBorder
          cell.alignment = { horizontal: 'center', vertical: 'middle' }
        }
      }

      // Column widths
      ws.getColumn(1).width = 6 // No
      ws.getColumn(2).width = 30 // Student Name
      let wIdx = startCol
      topics.forEach(() => {
        ws.getColumn(wIdx++).width = 6 // A
        ws.getColumn(wIdx++).width = 6 // B
        ws.getColumn(wIdx++).width = 6 // C
        ws.getColumn(wIdx++).width = 6 // D
        ws.getColumn(wIdx++).width = 7.5 // S1/S2 Final Grade (1-7)
      })

      // ── Data Rows ──
      let dataRowIdx = 6
      filteredMatrix.forEach((rowItem, idx) => {
        const r = ws.getRow(dataRowIdx++)
        r.height = 20

        r.getCell(1).value = idx + 1
        r.getCell(2).value = rowItem.student.fullName

        let cIdx = startCol
        topics.forEach(t => {
          const cellData = rowItem.subjects[t.subjectId]
          const cVals = [
            cellData?.critA,
            cellData?.critB,
            cellData?.critC,
            cellData?.critD
          ]

          cVals.forEach(v => {
            const cell = r.getCell(cIdx++)
            cell.value = v != null ? v : '-'
            if (v != null) {
              const n = Number(v)
              if (n >= 7) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } }
                cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF065F46' } }
              } else if (n >= 5) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } }
                cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF1E40AF' } }
              } else if (n >= 3) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }
                cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF92400E' } }
              } else {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } }
                cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF991B1B' } }
              }
            }
          })

          // Column 5: Semester Final Grade (1-7)
          const semFinal = rowItem.semesterFinals?.[t.subjectId]
          const fCell = r.getCell(cIdx++)
          const fg = semFinal?.finalGrade
          fCell.value = fg != null ? fg : '-'
          if (fg != null) {
            const fn = Number(fg)
            if (fn >= 6) {
              fCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } }
              fCell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF065F46' } }
            } else if (fn >= 4) {
              fCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } }
              fCell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF1E40AF' } }
            } else if (fn >= 3) {
              fCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }
              fCell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF92400E' } }
            } else {
              fCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } }
              fCell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF991B1B' } }
            }
          } else {
            fCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
          }
        })

        // Borders & Alignments
        for (let c = 1; c <= totalCols; c++) {
          const cell = r.getCell(c)
          cell.border = thinBorder
          if (c === 2) {
            cell.font = { name: 'Arial', size: 9.5 }
            cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 0.5 }
          } else {
            cell.alignment = { horizontal: 'center', vertical: 'middle' }
          }
        }
      })

      // ── Footer Statistics ──
      // Row 1: Criterion Average (+ Semester Final Average)
      const avgRow = ws.getRow(dataRowIdx++)
      avgRow.height = 21
      avgRow.getCell(1).value = ''
      avgRow.getCell(2).value = 'Criterion Average'
      let statColIdx = startCol
      topics.forEach(t => {
        const stat = subjectStats[t.subjectId]
        avgRow.getCell(statColIdx++).value = stat?.critA_avg ? Number(stat.critA_avg) : '-'
        avgRow.getCell(statColIdx++).value = stat?.critB_avg ? Number(stat.critB_avg) : '-'
        avgRow.getCell(statColIdx++).value = stat?.critC_avg ? Number(stat.critC_avg) : '-'
        avgRow.getCell(statColIdx++).value = stat?.critD_avg ? Number(stat.critD_avg) : '-'
        avgRow.getCell(statColIdx++).value = stat?.semFinal_avg ? Number(stat.semFinal_avg) : '-'
      })

      // Row 2: Students Assessed
      const compRow = ws.getRow(dataRowIdx++)
      compRow.height = 20
      compRow.getCell(1).value = ''
      compRow.getCell(2).value = 'Students Assessed'
      let compColIdx = startCol
      topics.forEach(t => {
        const stat = subjectStats[t.subjectId]
        const val = stat ? `${stat.gradedCount}/${stat.totalStudents}` : '-'
        ws.mergeCells(dataRowIdx - 1, compColIdx, dataRowIdx - 1, compColIdx + 4)
        compRow.getCell(compColIdx).value = val
        compColIdx += 5
      })

      // Format footer rows
      for (let r = dataRowIdx - 2; r < dataRowIdx; r++) {
        const row = ws.getRow(r)
        for (let c = 1; c <= totalCols; c++) {
          const cell = row.getCell(c)
          cell.border = thinBorder
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF111827' } }
          cell.alignment = c === 2 ? { horizontal: 'left', vertical: 'middle', indent: 0.5 } : { horizontal: 'center', vertical: 'middle' }
        }
      }

      // Legend note at bottom
      const legendRow = ws.getRow(dataRowIdx + 1)
      legendRow.height = 18
      legendRow.getCell(2).value = `* IB MYP Criteria Scale (A-D): 0–8 for Unit ${selectedUnit} | ${semColLabel}: IB MYP Semester ${targetSemester} Final Grade (1–7) combined from Semester ${targetSemester} units.`
      legendRow.getCell(2).font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF6B7280' } }

      // Write and download buffer
      const buf = await wb.xlsx.writeBuffer()
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const safeKelas = kelasName.replace(/[\/\s]/g, '_')
      const safeYear = yearName.replace(/[\/\s]/g, '-')
      a.download = `IB_MYP_Unit_${selectedUnit}_Criteria_Recap_${safeKelas}_${safeYear}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Error generating Excel recap:', err)
      alert('Failed to export Excel: ' + (err.message || 'An error occurred'))
    } finally {
      setExporting(false)
    }
  }

  // Helper to render criterion score cell with muted pastel badge
  const renderCriterionCell = (val, isLastInSubject = false) => {
    const badgeStyle = getCriteriaBadgeStyle(val)
    return (
      <td
        className="px-1 py-1.5 text-center"
        style={{
          borderRight: isLastInSubject ? `1px solid ${theme.border}` : `1px dashed ${theme.border}`
        }}
      >
        {badgeStyle ? (
          <span
            className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1 rounded font-semibold text-xs tabular-nums"
            style={{
              background: badgeStyle.bg,
              color: badgeStyle.text,
              border: `1px solid ${badgeStyle.border}`
            }}
          >
            {val}
          </span>
        ) : (
          <span className="opacity-30 text-xs tabular-nums">—</span>
        )}
      </td>
    )
  }

  const handleOpenDetailModal = ({ student, topic, semFinalObj, detailObj }) => {
    setEditingComment(false)
    setDraftComment(detailObj?.subjectComment || '')
    setCommentNotice(null)
    setDetailModalData({
      student,
      topic,
      semFinal: semFinalObj || null,
      unitAssessments: detailObj?.unitAssessments || [],
      subjectComment: detailObj?.subjectComment || '',
      subjectCommentId: detailObj?.subjectCommentId || null
    })
  }

  const canEditModalComment = useMemo(() => {
    if (!detailModalData) return false
    if (effectiveIsAdmin) return true
    if (!effectiveUserId) return false
    const sid = Number(detailModalData.topic.subjectId)
    const allowedTeachers = subjectTeachersBySubj[sid] || []
    return allowedTeachers.includes(Number(effectiveUserId))
  }, [detailModalData, effectiveIsAdmin, effectiveUserId, subjectTeachersBySubj])

  const handleSaveModalComment = async () => {
    if (!detailModalData || !currentKelasId || !detailModalData.student?.userId) return
    const trimmed = draftComment.trim()
    const parsedKelasId = parseInt(currentKelasId, 10)
    const subjectId = Number(detailModalData.topic.subjectId)
    const studentUserId = Number(detailModalData.student.userId)
    const semToSave = detailModalData.topic.isCommunityProject ? 0 : targetSemester
    const now = new Date().toISOString()

    try {
      setSavingComment(true)
      setCommentNotice(null)

      let targetId = detailModalData.subjectCommentId
      if (!targetId) {
        const { data: existingRow } = await supabase
          .from('subject_comment')
          .select('id')
          .eq('subject_id', subjectId)
          .eq('kelas_id', parsedKelasId)
          .eq('student_user_id', studentUserId)
          .eq('semester', semToSave)
          .maybeSingle()
        if (existingRow?.id) targetId = existingRow.id
      }

      if (targetId) {
        const { error } = await supabase
          .from('subject_comment')
          .update({ comment_text: trimmed || null, updated_at: now })
          .eq('id', targetId)
        if (error) throw error
      } else if (trimmed) {
        const { data: inserted, error } = await supabase
          .from('subject_comment')
          .insert([{
            subject_id: subjectId,
            kelas_id: parsedKelasId,
            student_user_id: studentUserId,
            semester: semToSave,
            comment_text: trimmed,
            updated_at: now
          }])
          .select('id')
          .single()
        if (error) throw error
        targetId = inserted?.id || null
      }

      const mapKey = `${subjectId}_${studentUserId}`
      setSubjectCommentsMap(prev => ({
        ...prev,
        [mapKey]: {
          id: targetId || null,
          text: trimmed,
          semester: semToSave
        }
      }))
      setDetailModalData(prev => (prev ? { ...prev, subjectComment: trimmed, subjectCommentId: targetId || null } : prev))
      setEditingComment(false)
      setCommentNotice({ type: 'success', text: 'Comment saved successfully.' })
    } catch (err) {
      console.error('Error saving subject comment:', err)
      setCommentNotice({ type: 'error', text: 'Failed to save comment: ' + (err?.message || 'Unknown error') })
    } finally {
      setSavingComment(false)
    }
  }

  // Helper to render interactive Semester Final Grade (1-7 scale) cell opening detail & comment popup
  const renderSemesterFinalCell = (semFinalObj, detailObj, student, topic) => {
    const fg = semFinalObj?.finalGrade
    const badgeStyle = getFinalGradeBadgeStyle(fg)
    const hasComment = Boolean(detailObj?.subjectComment)
    const breakdown = fg != null
      ? `Semester ${targetSemester} Final Grade: ${fg} (Total ${semFinalObj.total}/${semFinalObj.maxTotal}) • Click to view grade breakdown & comment`
      : (semFinalObj && !semFinalObj.isComplete
          ? `Incomplete (${semFinalObj.filledCount}/${semFinalObj.requiredCount} criteria — waiting for ${semFinalObj.missingCriteria.join(', ')}) • Click to view breakdown & comment`
          : `Click to view Semester ${targetSemester} breakdown & comment`)
    return (
      <td
        className="px-1.5 py-1.5 text-center"
        style={{
          borderRight: `1px solid ${theme.border}`,
          background: theme.cardBgAlt
        }}
      >
        <button
          type="button"
          onClick={() => handleOpenDetailModal({ student, topic, semFinalObj, detailObj })}
          title={breakdown}
          className="relative inline-flex items-center justify-center cursor-pointer transition-transform hover:scale-105 active:scale-95 focus:outline-none"
        >
          {badgeStyle ? (
            <span
              className="inline-flex items-center justify-center min-w-[24px] h-[22px] px-1.5 rounded-md font-semibold text-xs tabular-nums"
              style={{
                background: badgeStyle.bg,
                color: badgeStyle.text,
                border: `1px solid ${badgeStyle.border}`
              }}
            >
              {fg}
            </span>
          ) : (
            <span
              className="inline-flex items-center justify-center min-w-[24px] h-[22px] px-1.5 rounded-md text-xs tabular-nums opacity-45 hover:opacity-85 border border-dashed"
              style={{ borderColor: theme.border, color: theme.textSecondary }}
            >
              —
            </span>
          )}
          {hasComment && (
            <span
              className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full"
              style={{ background: theme.blueText }}
              aria-label="Has subject comment"
            />
          )}
        </button>
      </td>
    )
  }

  // Helper to render average footer cell
  const renderAvgCell = (avgVal, isLastInSubject = false, highlightSem = false) => {
    const badgeStyle = highlightSem ? getFinalGradeBadgeStyle(avgVal) : getCriteriaBadgeStyle(avgVal)
    return (
      <td
        className="px-1 py-2 text-center text-xs font-semibold tabular-nums"
        style={{
          borderRight: isLastInSubject ? `1px solid ${theme.border}` : `1px dashed ${theme.border}`,
          background: highlightSem ? theme.cardBgAlt : undefined,
          color: badgeStyle ? badgeStyle.text : theme.textSecondary
        }}
      >
        {avgVal || '—'}
      </td>
    )
  }

  // Unit Options: strictly 4 units as standard in IB MYP
  const unitOptions = [1, 2, 3, 4]

  return (
    <div className="space-y-5">
      {/* ── TOP FILTER BAR & ACTIONS ── */}
      <div
        className="p-4 rounded-lg border"
        style={{ background: theme.cardBg, borderColor: theme.border }}
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          {/* Year Filter */}
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textSecondary }}>
              Academic Year
            </label>
            <select
              value={currentYearId || ''}
              onChange={(e) => handleReportFilterChange('year', e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md focus:outline-none cursor-pointer"
              style={{
                border: `1px solid ${theme.border}`,
                background: theme.inputBg,
                color: theme.textPrimary
              }}
            >
              <option value="">Select Academic Year</option>
              {reportYears.map(year => (
                <option key={year.year_id} value={year.year_id}>{year.year_name}</option>
              ))}
            </select>
          </div>

          {/* Kelas Filter */}
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textSecondary }}>
              Class
            </label>
            <select
              value={currentKelasId || ''}
              onChange={(e) => handleReportFilterChange('kelas', e.target.value)}
              disabled={!currentYearId}
              className="w-full px-3 py-2 text-xs rounded-md focus:outline-none cursor-pointer"
              style={{
                border: `1px solid ${theme.border}`,
                background: theme.inputBg,
                color: theme.textPrimary,
                opacity: !currentYearId ? 0.5 : 1
              }}
            >
              <option value="">
                {!currentYearId ? 'Select Academic Year First' : (classesList.length === 0 ? 'No Classes Found' : 'Select Class')}
              </option>
              {classesList.map(kelas => (
                <option key={kelas.kelas_id} value={kelas.kelas_id}>{kelas.kelas_nama}</option>
              ))}
            </select>
          </div>

          {/* Unit Selector */}
          <div className="md:col-span-2">
            <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textSecondary }}>
              Unit Sequence
            </label>
            <div
              className="inline-flex items-center gap-1 p-1 rounded-md border flex-wrap"
              style={{ background: theme.subtleBg, borderColor: theme.border }}
            >
              {unitOptions.map(unitNum => {
                const isActive = selectedUnit === unitNum
                return (
                  <button
                    key={unitNum}
                    type="button"
                    onClick={() => setSelectedUnit(unitNum)}
                    className="px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer flex items-center gap-1.5"
                    style={{
                      background: isActive ? theme.textPrimary : 'transparent',
                      color: isActive ? theme.cardBg : theme.textSecondary
                    }}
                  >
                    <FontAwesomeIcon icon={faLayerGroup} className="text-[10px]" />
                    <span>Unit {unitNum}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Second Row: Search & Export */}
        {currentKelasId && (
          <div className="mt-4 pt-4 border-t flex flex-col md:flex-row md:items-center justify-between gap-3" style={{ borderColor: theme.border }}>
            {/* Student Search */}
            <div className="relative w-full md:w-72">
              <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-xs" style={{ color: theme.textSecondary }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student name..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md focus:outline-none"
                style={{
                  border: `1px solid ${theme.border}`,
                  background: theme.inputBg,
                  color: theme.textPrimary
                }}
              />
            </div>

            {/* Export & Toggle Withdrawn Buttons */}
            <div className="flex items-center gap-2 flex-wrap">
              {hasToggleableInactive && (
                <button
                  type="button"
                  onClick={() => setShowInactive(prev => !prev)}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border transition-colors flex items-center gap-1.5 cursor-pointer"
                  style={{
                    background: showInactive ? theme.redBg : theme.cardBg,
                    borderColor: theme.border,
                    color: showInactive ? theme.redText : theme.textSecondary
                  }}
                  title="Show or hide inactive/withdrawn students with no saved grades"
                >
                  <FontAwesomeIcon icon={faEye} className="text-[11px]" />
                  <span>{showInactive ? `Hide withdrawn (${hiddenInactiveCount})` : `Show withdrawn (${hiddenInactiveCount})`}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={exporting || loading || !filteredMatrix.length || !topics.length}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md border transition-opacity flex items-center gap-2 hover:opacity-85 active:scale-[0.98] cursor-pointer"
                style={{
                  background: theme.cardBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                  opacity: (exporting || loading || !filteredMatrix.length || !topics.length) ? 0.5 : 1,
                  cursor: (exporting || loading || !filteredMatrix.length || !topics.length) ? 'not-allowed' : 'pointer'
                }}
                title="Export Detailed Criteria Recap to Excel (.xlsx)"
              >
                <FontAwesomeIcon
                  icon={exporting ? faSpinner : faFileExcel}
                  className={exporting ? 'animate-spin' : ''}
                  style={{ color: theme.greenText }}
                />
                <span>{exporting ? 'Exporting...' : 'Export to Excel'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── MAIN MATRIX TABLE CONTAINER ── */}
      {!currentKelasId ? (
        <div className="p-12 text-center rounded-lg border" style={{ background: theme.cardBgAlt, borderColor: theme.border }}>
          <FontAwesomeIcon icon={faInfoCircle} className="text-xl mb-2 opacity-40" style={{ color: theme.textSecondary }} />
          <h3 className="text-sm font-semibold" style={{ color: theme.textPrimary }}>Select Academic Year and Class</h3>
          <p className="text-xs mt-1 max-w-sm mx-auto" style={{ color: theme.textSecondary }}>
            Please select an academic year and class above to view the Unit {selectedUnit} criteria matrix.
          </p>
        </div>
      ) : loading ? (
        <div className="p-16 text-center rounded-lg border" style={{ background: theme.cardBg, borderColor: theme.border }}>
          <FontAwesomeIcon icon={faSpinner} className="animate-spin text-xl mb-2.5" style={{ color: theme.textSecondary }} />
          <p className="text-xs" style={{ color: theme.textSecondary }}>Loading Unit {selectedUnit} criteria recap data...</p>
        </div>
      ) : topics.length === 0 ? (
        <div className="p-12 text-center rounded-lg border" style={{ background: theme.cardBgAlt, borderColor: theme.border }}>
          <FontAwesomeIcon icon={faLayerGroup} className="text-xl mb-2 opacity-40" style={{ color: theme.textSecondary }} />
          <h3 className="text-sm font-semibold" style={{ color: theme.textPrimary }}>No Unit Planner Found for Unit {selectedUnit}</h3>
          <p className="text-xs mt-1 max-w-md mx-auto" style={{ color: theme.textSecondary }}>
            No topics or assessments have been created for Unit {selectedUnit} in class {kelasName}. Please select another unit sequence above or create unit topics in the Planning tab.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border overflow-hidden" style={{ background: theme.cardBg, borderColor: theme.border }}>
          <div className="overflow-x-auto max-h-[70vh]">
            <table className="w-full text-xs border-collapse">
              {/* ── Table Header ── */}
              <thead className="sticky top-0 z-20" style={{ background: theme.subtleBg }}>
                <tr className="border-b" style={{ borderColor: theme.border }}>
                  <th
                    rowSpan={2}
                    className="px-3 py-2.5 text-center text-[11px] font-semibold w-12 sticky left-0 z-30"
                    style={{ background: theme.subtleBg, borderColor: theme.border, borderRight: `1px solid ${theme.border}`, color: theme.textSecondary }}
                  >
                    No
                  </th>
                  <th
                    rowSpan={2}
                    className="px-4 py-2.5 text-left text-[11px] font-semibold min-w-[200px] sticky left-12 z-30"
                    style={{ background: theme.subtleBg, borderColor: theme.border, borderRight: `1px solid ${theme.border}`, color: theme.textSecondary }}
                  >
                    Student Name
                  </th>

                  {topics.map(t => (
                    <th
                      key={t.topicId}
                      colSpan={5}
                      className="px-3 py-2 text-center font-semibold border-r"
                      style={{ borderColor: theme.border, color: theme.textPrimary }}
                    >
                      <div className="truncate max-w-[230px] mx-auto text-xs" title={t.subjectName}>
                        {t.subjectName}
                      </div>
                      <div className="text-[11px] font-normal truncate max-w-[220px] mx-auto mt-0.5" style={{ color: theme.textSecondary }} title={t.topicName}>
                        {t.topicName}
                      </div>
                    </th>
                  ))}
                </tr>

                {/* Sub-header for criteria A, B, C, D + Semester Final (S1/S2) */}
                <tr className="border-b text-[11px] font-medium" style={{ borderColor: theme.border, background: theme.cardBgAlt }}>
                  {topics.map(t => (
                    <React.Fragment key={`sub_${t.topicId}`}>
                      <th className="px-2 py-1 text-center w-9" style={{ borderRight: `1px dashed ${theme.border}`, color: theme.textSecondary }}>A</th>
                      <th className="px-2 py-1 text-center w-9" style={{ borderRight: `1px dashed ${theme.border}`, color: theme.textSecondary }}>B</th>
                      <th className="px-2 py-1 text-center w-9" style={{ borderRight: `1px dashed ${theme.border}`, color: theme.textSecondary }}>C</th>
                      <th className="px-2 py-1 text-center w-9" style={{ borderRight: `1px dashed ${theme.border}`, color: theme.textSecondary }}>D</th>
                      <th
                        className="px-2 py-1 text-center w-11 font-semibold"
                        title={`Semester ${targetSemester} Final Grade (1–7 scale, combined across Semester ${targetSemester} units)`}
                        style={{
                          borderRight: `1px solid ${theme.border}`,
                          background: theme.cardBgAlt,
                          color: theme.textPrimary
                        }}
                      >
                        {semColLabel}
                      </th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>

              {/* ── Table Body ── */}
              <tbody className="divide-y" style={{ borderColor: theme.border }}>
                {filteredMatrix.length === 0 ? (
                  <tr>
                    <td colSpan={topics.length * 5 + 2} className="py-8 text-center text-xs" style={{ color: theme.textSecondary }}>
                      No students match the search filter.
                    </td>
                  </tr>
                ) : (
                  filteredMatrix.map((rowItem, idx) => (
                    <tr
                      key={rowItem.student.id}
                      className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                    >
                      {/* Col 1: No */}
                      <td
                        className="px-3 py-2.5 text-center text-[11px] tabular-nums sticky left-0 z-10"
                        style={{ background: theme.cardBg, borderRight: `1px solid ${theme.border}`, color: theme.textSecondary }}
                      >
                        {idx + 1}
                      </td>

                      {/* Col 2: Student Name */}
                      <td
                        className="px-4 py-2.5 font-medium whitespace-nowrap sticky left-12 z-10"
                        style={{ background: theme.cardBg, borderRight: `1px solid ${theme.border}`, color: theme.textPrimary }}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-xs">{rowItem.student.fullName}</span>
                          {!rowItem.student.isActive && (
                            <span
                              className="px-1.5 py-0.5 rounded-full text-[10px] font-medium"
                              style={{
                                background: theme.redBg,
                                color: theme.redText
                              }}
                              title={rowItem.student.resignDate ? `Student inactive since ${rowItem.student.resignDate}` : 'Student is inactive / withdrawn'}
                            >
                              Withdrawn
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Subject Criteria Cells: A, B, C, D + Semester Final (S1/S2) */}
                      {topics.map(t => {
                        const cellData = rowItem.subjects[t.subjectId]
                        const semFinalObj = rowItem.semesterFinals?.[t.subjectId]
                        const detailObj = rowItem.semesterDetails?.[t.subjectId]

                        return (
                          <React.Fragment key={`${rowItem.student.id}_${t.subjectId}`}>
                            {renderCriterionCell(cellData?.critA, false)}
                            {renderCriterionCell(cellData?.critB, false)}
                            {renderCriterionCell(cellData?.critC, false)}
                            {renderCriterionCell(cellData?.critD, false)}
                            {renderSemesterFinalCell(semFinalObj, detailObj, rowItem.student, t)}
                          </React.Fragment>
                        )
                      })}
                    </tr>
                  ))
                )}
              </tbody>

              {/* ── Table Footer Statistics ── */}
              <tfoot className="border-t font-medium" style={{ borderColor: theme.border, background: theme.subtleBg }}>
                {/* Row 1: Average per Criterion + Semester Final Average */}
                <tr className="border-b" style={{ borderColor: theme.border }}>
                  <td colSpan={2} className="px-4 py-2.5 text-left text-[11px] font-semibold sticky left-0 z-10" style={{ background: theme.subtleBg, borderRight: `1px solid ${theme.border}`, color: theme.textPrimary }}>
                    Criterion Average
                  </td>
                  {topics.map(t => {
                    const stat = subjectStats[t.subjectId]
                    return (
                      <React.Fragment key={`avg_${t.topicId}`}>
                        {renderAvgCell(stat?.critA_avg, false)}
                        {renderAvgCell(stat?.critB_avg, false)}
                        {renderAvgCell(stat?.critC_avg, false)}
                        {renderAvgCell(stat?.critD_avg, false)}
                        {renderAvgCell(stat?.semFinal_avg, true, true)}
                      </React.Fragment>
                    )
                  })}
                </tr>

                {/* Row 2: Students Assessed */}
                <tr>
                  <td colSpan={2} className="px-4 py-2 text-left text-[11px] sticky left-0 z-10" style={{ background: theme.subtleBg, borderRight: `1px solid ${theme.border}`, color: theme.textSecondary }}>
                    Students Assessed
                  </td>
                  {topics.map(t => {
                    const stat = subjectStats[t.subjectId]
                    const text = stat ? `${stat.gradedCount}/${stat.totalStudents}` : '—'
                    return (
                      <td
                        key={`comp_${t.topicId}`}
                        colSpan={5}
                        className="px-2 py-1.5 text-center text-[11px] tabular-nums"
                        style={{ borderRight: `1px solid ${theme.border}`, color: theme.textSecondary }}
                      >
                        {text}
                      </td>
                    )
                  })}
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Table Legend */}
          <div className="p-3 border-t flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
            <div className="flex items-center gap-4 flex-wrap">
              <span className="font-medium" style={{ color: theme.textPrimary }}>IB MYP Criteria (A–D: 0–8):</span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: theme.greenBg, border: `1px solid ${theme.greenText}` }}></span>
                <span>7–8 (Excellent)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: theme.blueBg, border: `1px solid ${theme.blueText}` }}></span>
                <span>5–6 (Proficient)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: theme.yellowBg, border: `1px solid ${theme.yellowText}` }}></span>
                <span>3–4 (Basic)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: theme.redBg, border: `1px solid ${theme.redText}` }}></span>
                <span>1–2 (Limited)</span>
              </span>
              <span
                className="px-2 py-0.5 rounded border font-semibold text-[11px]"
                style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
              >
                {semColLabel} = Final Semester {targetSemester} (1–7)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: theme.blueText }}></span>
                <span>Has Subject Comment (click {semColLabel} for details &amp; comment)</span>
              </span>
            </div>
            <div className="text-[11px]" style={{ color: theme.textSecondary }}>
              Criteria A–D are from Unit {selectedUnit}; click any {semColLabel} cell for unit breakdown and subject comment.
            </div>
          </div>
        </div>
      )}

      {/* ── DETAIL GRADE & SUBJECT COMMENT POPUP MODAL ── */}
      {detailModalData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          onClick={() => setDetailModalData(null)}
        >
          <div
            className="w-full max-w-2xl rounded-lg border overflow-hidden max-h-[90vh] flex flex-col"
            style={{
              background: theme.cardBg,
              borderColor: theme.border,
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.06)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b flex items-start justify-between gap-4 shrink-0" style={{ borderColor: theme.border, background: theme.subtleBg }}>
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-medium mb-1" style={{ color: theme.textSecondary }}>
                  <FontAwesomeIcon icon={faBookOpen} className="text-[10px]" />
                  <span>Semester {targetSemester} · {kelasName} · {yearName}</span>
                </div>
                <h3 className="text-base font-semibold tracking-tight leading-snug" style={{ color: theme.textPrimary }}>
                  {detailModalData.student.fullName}
                </h3>
                <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                  {detailModalData.topic.subjectName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailModalData(null)}
                className="p-1.5 rounded-md border hover:opacity-80 cursor-pointer"
                style={{ borderColor: theme.border, color: theme.textSecondary, background: theme.cardBg }}
                aria-label="Close modal"
              >
                <FontAwesomeIcon icon={faTimes} className="text-xs" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-5 overflow-y-auto text-xs">
              {/* 1. Semester Final Grade Overview Card */}
              <div className="p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-4" style={{ borderColor: theme.border, background: theme.cardBgAlt }}>
                <div>
                  <div className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
                    Semester {targetSemester} Final Grade (1–7)
                  </div>
                  {detailModalData.semFinal ? (
                    detailModalData.semFinal.isComplete ? (
                      <p className="text-xs mt-1 tabular-nums" style={{ color: theme.textBody }}>
                        Semester Criteria Total: <strong style={{ color: theme.textPrimary }}>{detailModalData.semFinal.total}/{detailModalData.semFinal.maxTotal}</strong>
                      </p>
                    ) : (
                      <div className="mt-1 space-y-0.5">
                        <p className="text-xs font-medium" style={{ color: theme.yellowText }}>
                          Incomplete ({detailModalData.semFinal.filledCount}/{detailModalData.semFinal.requiredCount} criteria · Waiting for {detailModalData.semFinal.missingCriteria.join(', ')})
                        </p>
                        <p className="text-[11px] tabular-nums" style={{ color: theme.textSecondary }}>
                          Current Total: {detailModalData.semFinal.total}/{detailModalData.semFinal.maxTotal}
                        </p>
                      </div>
                    )
                  ) : (
                    <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>
                      No criterion scores saved yet for Semester {targetSemester}.
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  {detailModalData.semFinal && (
                    <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
                      {(detailModalData.semFinal.requiredCriteria?.length ? detailModalData.semFinal.requiredCriteria : ['A', 'B', 'C', 'D']).map((label) => {
                        const val = detailModalData.semFinal[`crit${label}`]
                        return (
                          <span
                            key={label}
                            className="px-2 py-1 rounded border font-medium"
                            style={{ borderColor: theme.border, background: theme.cardBg, color: theme.textPrimary }}
                          >
                            {label}: {val ?? '—'}
                          </span>
                        )
                      })}
                    </div>
                  )}

                  {(() => {
                    const fg = detailModalData.semFinal?.finalGrade
                    const bStyle = getFinalGradeBadgeStyle(fg)
                    return bStyle ? (
                      <div
                        className="w-11 h-11 rounded-lg flex items-center justify-center text-lg font-bold border tabular-nums shrink-0"
                        style={{ background: bStyle.bg, color: bStyle.text, borderColor: bStyle.border }}
                      >
                        {fg}
                      </div>
                    ) : (
                      <div
                        className="w-11 h-11 rounded-lg flex items-center justify-center text-base border border-dashed tabular-nums shrink-0"
                        style={{ borderColor: theme.border, color: theme.textSecondary }}
                      >
                        —
                      </div>
                    )
                  })()}
                </div>
              </div>

              {/* 2. Subject Comment (from subject_comment table, editable for Admin/Curriculum/Principal/Subject Teacher) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: theme.textPrimary }}>
                    <FontAwesomeIcon icon={faCommentDots} style={{ color: theme.textSecondary }} />
                    <span>Subject Comment (Semester {targetSemester} Report)</span>
                  </div>

                  {canEditModalComment && !editingComment && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftComment(detailModalData.subjectComment || '')
                        setEditingComment(true)
                        setCommentNotice(null)
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border inline-flex items-center gap-1.5 cursor-pointer hover:opacity-85 transition-opacity"
                      style={{
                        borderColor: theme.border,
                        background: theme.cardBg,
                        color: theme.textPrimary
                      }}
                    >
                      <FontAwesomeIcon icon={faEdit} className="text-[10px]" />
                      <span>{detailModalData.subjectComment ? 'Edit Comment' : 'Add Comment'}</span>
                    </button>
                  )}
                </div>

                {commentNotice && (
                  <div
                    className="px-3 py-1.5 rounded-md border text-[11px]"
                    style={{
                      borderColor: theme.border,
                      background: commentNotice.type === 'error' ? theme.redBg : theme.greenBg,
                      color: commentNotice.type === 'error' ? theme.redText : theme.greenText
                    }}
                  >
                    {commentNotice.text}
                  </div>
                )}

                {editingComment ? (
                  <div className="space-y-2.5">
                    <textarea
                      rows={5}
                      value={draftComment}
                      onChange={(e) => setDraftComment(e.target.value)}
                      placeholder={`Write report card comment for ${detailModalData.student.fullName} in ${detailModalData.topic.subjectName}...`}
                      className="w-full p-3 rounded-lg border text-xs leading-relaxed outline-none focus:ring-1 focus:ring-stone-400/50"
                      style={{
                        background: theme.inputBg,
                        borderColor: theme.borderHover,
                        color: theme.textPrimary
                      }}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] tabular-nums" style={{ color: theme.textSecondary }}>
                        {draftComment.trim().length} characters
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={savingComment}
                          onClick={() => {
                            setEditingComment(false)
                            setDraftComment(detailModalData.subjectComment || '')
                            setCommentNotice(null)
                          }}
                          className="px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer hover:opacity-85"
                          style={{ borderColor: theme.border, background: theme.cardBg, color: theme.textSecondary }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingComment}
                          onClick={handleSaveModalComment}
                          className="px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 active:scale-[0.98]"
                          style={{
                            background: theme.textPrimary,
                            color: theme.cardBg,
                            opacity: savingComment ? 0.6 : 1
                          }}
                        >
                          <FontAwesomeIcon icon={savingComment ? faSpinner : faCheck} className={savingComment ? 'animate-spin' : ''} />
                          <span>{savingComment ? 'Saving...' : 'Save Comment'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className="p-3.5 rounded-lg border text-xs leading-relaxed whitespace-pre-line"
                    style={{
                      borderColor: theme.border,
                      background: theme.cardBgAlt,
                      color: detailModalData.subjectComment ? theme.textBody : theme.textSecondary
                    }}
                  >
                    {detailModalData.subjectComment || `No subject comment has been entered for Semester ${targetSemester} yet.`}
                  </div>
                )}
              </div>

              {/* 3. Unit / Assessment Breakdown in this Semester */}
              <div className="space-y-2">
                <div className="text-xs font-semibold" style={{ color: theme.textPrimary }}>
                  Semester {targetSemester} Assessment Breakdown ({detailModalData.unitAssessments.length})
                </div>
                {detailModalData.unitAssessments.length === 0 ? (
                  <div className="p-3 rounded-lg border text-xs" style={{ borderColor: theme.border, color: theme.textSecondary, background: theme.cardBgAlt }}>
                    No assessments recorded for Semester {targetSemester}.
                  </div>
                ) : (
                  <div className="rounded-lg border overflow-hidden" style={{ borderColor: theme.border }}>
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b text-[11px] font-medium" style={{ borderColor: theme.border, background: theme.subtleBg, color: theme.textSecondary }}>
                          <th className="px-3 py-2 text-left">Unit / Assessment</th>
                          <th className="px-2 py-2 text-center w-10">A</th>
                          <th className="px-2 py-2 text-center w-10">B</th>
                          <th className="px-2 py-2 text-center w-10">C</th>
                          <th className="px-2 py-2 text-center w-10">D</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y" style={{ borderColor: theme.border }}>
                        {detailModalData.unitAssessments.map(ua => (
                          <React.Fragment key={ua.assessmentId}>
                            <tr>
                              <td className="px-3 py-2">
                                <div className="font-medium" style={{ color: theme.textPrimary }}>
                                  {ua.unitUrutan ? `Unit ${ua.unitUrutan}` : 'Assessment'} — {ua.assessmentName}
                                </div>
                                {ua.topicName && (
                                  <div className="text-[11px] mt-0.5" style={{ color: theme.textSecondary }}>
                                    {ua.topicName}
                                  </div>
                                )}
                              </td>
                              {[ua.critA, ua.critB, ua.critC, ua.critD].map((val, idx) => {
                                const bs = getCriteriaBadgeStyle(val)
                                return (
                                  <td key={idx} className="px-2 py-2 text-center">
                                    {bs ? (
                                      <span
                                        className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1 rounded font-semibold text-xs tabular-nums"
                                        style={{ background: bs.bg, color: bs.text, border: `1px solid ${bs.border}` }}
                                      >
                                        {val}
                                      </span>
                                    ) : (
                                      <span className="opacity-30">—</span>
                                    )}
                                  </td>
                                )
                              })}
                            </tr>
                            {ua.comments && (
                              <tr>
                                <td colSpan={5} className="px-3 pb-2.5 pt-0 text-[11px]" style={{ color: theme.textSecondary }}>
                                  Assessment Note: {ua.comments}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 border-t flex justify-end shrink-0" style={{ borderColor: theme.border, background: theme.subtleBg }}>
              <button
                type="button"
                onClick={() => setDetailModalData(null)}
                className="px-4 py-1.5 text-xs font-medium rounded-md border cursor-pointer hover:opacity-85"
                style={{ borderColor: theme.border, background: theme.cardBg, color: theme.textPrimary }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
