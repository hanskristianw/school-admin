'use client'

import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import { useI18n } from '@/lib/i18n'

/**
 * Community Project Tab
 * - Skips planning; directly enters A/B/C/D grades + comment per student.
 * - Stores in assessment (semester=0) + assessment_grades + subject_comment (semester=0).
 * - Access: admin | principal | curriculum | teacher who owns the CP subject.
 */
export default function CommunityProjectTab({ currentUserId, isAdmin }) {
  const { theme } = useTheme()
  const { t } = useI18n()

  const [years,        setYears]        = useState([])
  const [selectedYear, setSelectedYear] = useState('')
  const [cpDetailKelas, setCpDetailKelas] = useState([])
  const [selectedDK,    setSelectedDK]    = useState('')
  const [loading,       setLoading]       = useState(false)
  const [fetchError,    setFetchError]    = useState('')

  const [students,  setStudents]  = useState([])
  const [grades,    setGrades]    = useState({})
  const [saving,    setSaving]    = useState(false)
  const [saveMsg,   setSaveMsg]   = useState('')

  // ── Fetch academic years ───────────────────────────────────────────────
  useEffect(() => {
    supabase.from('year').select('year_id, year_name').order('year_name', { ascending: false })
      .then(({ data }) => setYears(data || []))
  }, [])

  // ── Fetch CP detail_kelas combos ──────────────────────────────────────
  const fetchCpDetailKelas = useCallback(async () => {
    // Wait until we have userId (for non-admin) or just isAdmin flag
    if (!isAdmin && !currentUserId) return

    setLoading(true)
    setFetchError('')
    try {
      // 1. Get CP subjects (fetch all CP subjects, then filter detail_kelas by override or ownership for non-admins)
      const { data: cpSubjects, error: subErr } = await supabase
        .from('subject')
        .select('subject_id, subject_name, subject_user_id')
        .eq('is_community_project', true)
      if (subErr) throw subErr

      if (!cpSubjects?.length) {
        setCpDetailKelas([])
        setFetchError('no_subjects')
        setLoading(false)
        return
      }

      const cpSubjectIds = cpSubjects.map(s => s.subject_id)
      const subjectOwnerMap = new Map(cpSubjects.map(s => [Number(s.subject_id), Number(s.subject_user_id)]))

      // 2. Get detail_kelas for those subjects (include teacher_user_id override)
      const { data: rawDkData, error: dkErr } = await supabase
        .from('detail_kelas')
        .select('detail_kelas_id, detail_kelas_kelas_id, detail_kelas_subject_id, teacher_user_id')
        .in('detail_kelas_subject_id', cpSubjectIds)
      if (dkErr) throw dkErr

      const dkData = isAdmin
        ? (rawDkData || [])
        : (rawDkData || []).filter(dk => {
            if (dk.teacher_user_id) return Number(dk.teacher_user_id) === Number(currentUserId)
            return subjectOwnerMap.get(Number(dk.detail_kelas_subject_id)) === Number(currentUserId)
          })

      if (!dkData?.length) {
        setCpDetailKelas([])
        setFetchError(isAdmin ? 'no_detail_kelas' : 'no_subjects')
        setLoading(false)
        return
      }

      // 3. Fetch kelas names + year_id
      const kelasIds = [...new Set(dkData.map(d => d.detail_kelas_kelas_id))]
      const { data: kelasData } = await supabase
        .from('kelas').select('kelas_id, kelas_nama, kelas_year_id').in('kelas_id', kelasIds)
      const kelasMap = Object.fromEntries((kelasData || []).map(k => [k.kelas_id, k]))
      const subjectMap = Object.fromEntries(cpSubjects.map(s => [s.subject_id, s.subject_name]))

      const combined = dkData.map(dk => ({
        detail_kelas_id: dk.detail_kelas_id,
        kelas_id:        dk.detail_kelas_kelas_id,
        kelas_nama:      kelasMap[dk.detail_kelas_kelas_id]?.kelas_nama || '-',
        kelas_year_id:   kelasMap[dk.detail_kelas_kelas_id]?.kelas_year_id || null,
        subject_id:      dk.detail_kelas_subject_id,
        subject_name:    subjectMap[dk.detail_kelas_subject_id] || '-',
      })).sort((a, b) => a.kelas_nama.localeCompare(b.kelas_nama))

      setCpDetailKelas(combined)
      setFetchError('')
    } catch (e) {
      console.error('CP fetch error:', e)
      setFetchError('error: ' + e.message)
    } finally {
      setLoading(false)
    }
  }, [currentUserId, isAdmin])

  useEffect(() => { fetchCpDetailKelas() }, [fetchCpDetailKelas])

  // ── Filter DK by selected year ─────────────────────────────────────────
  const filteredDK = selectedYear
    ? cpDetailKelas.filter(dk => String(dk.kelas_year_id) === String(selectedYear))
    : []

  // Reset class when year changes
  useEffect(() => { setSelectedDK(''); setStudents([]); setGrades({}) }, [selectedYear])

  // ── Load students + existing grades when kelas+subject selected ───────
  useEffect(() => {
    if (!selectedDK) { setStudents([]); setGrades({}); return }
    loadStudentsAndGrades(selectedDK)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDK])

  const loadStudentsAndGrades = async (dkId) => {
    const dk = cpDetailKelas.find(d => String(d.detail_kelas_id) === String(dkId))
    if (!dk) return
    setLoading(true)
    try {
      const { data: siswaData, error: sisErr } = await supabase
        .from('detail_siswa')
        .select('detail_siswa_id, detail_siswa_user_id, users:detail_siswa_user_id(user_nama_depan, user_nama_belakang)')
        .eq('detail_siswa_kelas_id', dk.kelas_id)
        .order('detail_siswa_id')
      if (sisErr) throw sisErr

      const studentList = (siswaData || []).map(s => ({
        detail_siswa_id: s.detail_siswa_id,
        user_id: s.detail_siswa_user_id,
        nama: `${s.users?.user_nama_depan || ''} ${s.users?.user_nama_belakang || ''}`.trim()
      }))
      setStudents(studentList)

      const gradeMap = {}
      studentList.forEach(s => { gradeMap[s.user_id] = { A: '', B: '', C: '', D: '', comment: '', cp_topic: '' } })

      // Load existing assessment (semester=0)
      const { data: asmData } = await supabase
        .from('assessment')
        .select('assessment_id')
        .eq('assessment_detail_kelas_id', dkId)
        .eq('assessment_semester', 0)
        .maybeSingle()

      if (asmData?.assessment_id) {
        const { data: gradeData } = await supabase
          .from('assessment_grades')
          .select('detail_siswa_id, criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade, cp_topic')
          .eq('assessment_id', asmData.assessment_id)

        const siswaIdToUserId = Object.fromEntries(studentList.map(s => [s.detail_siswa_id, s.user_id]))
        ;(gradeData || []).forEach(g => {
          const uid = siswaIdToUserId[g.detail_siswa_id]
          if (uid) gradeMap[uid] = {
            ...gradeMap[uid],
            A: g.criterion_a_grade ?? '',
            B: g.criterion_b_grade ?? '',
            C: g.criterion_c_grade ?? '',
            D: g.criterion_d_grade ?? '',
            cp_topic: g.cp_topic || '',
          }
        })

        const userIds = studentList.map(s => s.user_id)
        const { data: commentData } = await supabase
          .from('subject_comment')
          .select('student_user_id, comment_text')
          .eq('subject_id', dk.subject_id)
          .eq('kelas_id', dk.kelas_id)
          .eq('semester', 0)
          .in('student_user_id', userIds)
        ;(commentData || []).forEach(c => {
          if (gradeMap[c.student_user_id]) gradeMap[c.student_user_id].comment = c.comment_text || ''
        })
      }

      setGrades(gradeMap)
    } catch (e) {
      console.error('Load students error:', e)
    } finally {
      setLoading(false)
    }
  }

  const handleGradeChange = (userId, field, val) => {
    setGrades(prev => ({ ...prev, [userId]: { ...prev[userId], [field]: val } }))
  }

  // ── Save ──────────────────────────────────────────────────────────────
  const handleSave = async () => {
    const dk = cpDetailKelas.find(d => String(d.detail_kelas_id) === String(selectedDK))
    if (!dk) return
    setSaving(true); setSaveMsg('')
    try {
      // 1. Get or create assessment (semester=0)
      let assessmentId
      const { data: existing, error: existErr } = await supabase
        .from('assessment')
        .select('assessment_id')
        .eq('assessment_detail_kelas_id', dk.detail_kelas_id)
        .eq('assessment_semester', 0)
        .maybeSingle()
      if (existErr) throw existErr

      if (existing?.assessment_id) {
        assessmentId = existing.assessment_id
      } else {
        const { data: newAsm, error: asmErr } = await supabase
          .from('assessment')
          .insert({
            assessment_nama: `Community Project — ${dk.kelas_nama}`,
            assessment_detail_kelas_id: dk.detail_kelas_id,
            assessment_semester: 0,
            assessment_status: 1,
            assessment_user_id: currentUserId,
            assessment_tanggal: new Date().toISOString().slice(0, 10),
          })
          .select('assessment_id')
          .single()
        if (asmErr) throw asmErr
        assessmentId = newAsm.assessment_id
      }

      const now = new Date().toISOString()

      for (const student of students) {
        const g = grades[student.user_id] || {}
        const aGrade = g.A !== '' ? Number(g.A) : null
        const bGrade = g.B !== '' ? Number(g.B) : null
        const cGrade = g.C !== '' ? Number(g.C) : null
        const dGrade = g.D !== '' ? Number(g.D) : null

        // 2. Save grades
        const { data: existingGrade, error: egErr } = await supabase
          .from('assessment_grades')
          .select('grade_id')
          .eq('assessment_id', assessmentId)
          .eq('detail_siswa_id', student.detail_siswa_id)
          .maybeSingle()
        if (egErr) throw egErr

        if (existingGrade?.grade_id) {
          const { error: ugErr } = await supabase.from('assessment_grades').update({
            criterion_a_grade: aGrade, criterion_b_grade: bGrade,
            criterion_c_grade: cGrade, criterion_d_grade: dGrade,
            cp_topic: (g.cp_topic || '').trim() || null,
          }).eq('grade_id', existingGrade.grade_id)
          if (ugErr) throw ugErr
        } else {
          const { error: igErr } = await supabase.from('assessment_grades').insert({
            assessment_id: assessmentId, detail_siswa_id: student.detail_siswa_id,
            criterion_a_grade: aGrade, criterion_b_grade: bGrade,
            criterion_c_grade: cGrade, criterion_d_grade: dGrade,
            cp_topic: (g.cp_topic || '').trim() || null,
          })
          if (igErr) throw igErr
        }

        // 3. Save comment
        const commentText = (g.comment || '').trim()
        const { data: existingComment, error: ecErr } = await supabase
          .from('subject_comment')
          .select('id')
          .eq('subject_id', parseInt(dk.subject_id))
          .eq('kelas_id', parseInt(dk.kelas_id))
          .eq('semester', 0)
          .eq('student_user_id', student.user_id)
          .maybeSingle()
        if (ecErr) throw ecErr

        if (existingComment?.id) {
          const { error: ucErr } = await supabase.from('subject_comment')
            .update({ comment_text: commentText, updated_at: now })
            .eq('id', existingComment.id)
          if (ucErr) throw ucErr
        } else if (commentText) {
          const { error: icErr } = await supabase.from('subject_comment').insert({
            subject_id: parseInt(dk.subject_id),
            kelas_id: parseInt(dk.kelas_id),
            semester: 0,
            student_user_id: student.user_id,
            comment_text: commentText,
            updated_at: now,
          })
          if (icErr) throw icErr
        }
      }

      setSaveMsg('Saved')
      setTimeout(() => setSaveMsg(''), 3000)
    } catch (e) {
      console.error('Save error:', e)
      setSaveMsg('Error: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  const selectedDkObj = cpDetailKelas.find(d => String(d.detail_kelas_id) === String(selectedDK))

  // ── Empty & error states ───────────────────────────────────────────────
  if (loading && !cpDetailKelas.length) {
    return (
      <div className="p-6">
        <div
          className="p-10 text-center rounded-lg border text-xs"
          style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}
        >
          Loading Community Project data...
        </div>
      </div>
    )
  }

  if (fetchError === 'no_subjects') {
    return (
      <div className="p-6">
        <div
          className="p-10 text-center rounded-lg border space-y-1.5"
          style={{ background: theme.cardBg, borderColor: theme.border }}
        >
          <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
            No Community Project subjects available.
          </p>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            Ensure a subject is configured in <strong>/data/subject</strong> with the <em>Community Project</em> toggle enabled.
          </p>
        </div>
      </div>
    )
  }

  if (fetchError === 'no_detail_kelas') {
    return (
      <div className="p-6">
        <div
          className="p-10 text-center rounded-lg border space-y-1.5"
          style={{ background: theme.cardBg, borderColor: theme.border }}
        >
          <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
            Community Project subject is not assigned to any class yet.
          </p>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            Open <strong>/data/class</strong>, select a class, and add the Community Project subject to its subject list.
          </p>
        </div>
      </div>
    )
  }

  if (fetchError && fetchError.startsWith('error:')) {
    return (
      <div className="p-6">
        <div
          className="p-6 text-center rounded-lg border text-xs"
          style={{ background: theme.redBg, borderColor: theme.border, color: theme.redText }}
        >
          {fetchError}
        </div>
      </div>
    )
  }

  if (!loading && !cpDetailKelas.length) {
    return (
      <div className="p-6">
        <div
          className="p-10 text-center rounded-lg border space-y-1.5"
          style={{ background: theme.cardBg, borderColor: theme.border }}
        >
          <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
            {t('topicNew.cp.noDetailKelas')}
          </p>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            {t('topicNew.cp.noDetailKelasHint')}
          </p>
        </div>
      </div>
    )
  }

  // ── Main render ────────────────────────────────────────────────────────
  return (
    <div className="p-6 space-y-5">
      {/* Unified Minimalist Header */}
      <div
        className="pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3"
        style={{ borderColor: theme.border }}
      >
        <div>
          <p className="text-[11px] font-medium mb-1" style={{ color: theme.textSecondary }}>
            MYP Portal · Community Project
          </p>
          <h2
            className="text-lg font-semibold tracking-tight"
            style={{ color: theme.textPrimary, letterSpacing: '-0.015em' }}
          >
            {t('topicNew.cp.title')}
          </h2>
          <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
            {t('topicNew.cp.description')}
          </p>
        </div>

        {/* Single Save Action + Inline Status */}
        {selectedDkObj && students.length > 0 && (
          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            {saveMsg && (
              <span
                className="px-2.5 py-1 rounded-full text-[11px] font-medium"
                style={{
                  background: saveMsg.startsWith('Error') ? theme.redBg : theme.greenBg,
                  color: saveMsg.startsWith('Error') ? theme.redText : theme.greenText
                }}
              >
                {saveMsg}
              </span>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-md text-xs font-medium transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer"
              style={{ background: theme.textPrimary, color: theme.cardBg, opacity: saving ? 0.6 : 1 }}
            >
              {saving ? t('topicNew.cp.saving') : t('topicNew.cp.saveAll')}
            </button>
          </div>
        )}
      </div>

      {/* Flat Filter Card */}
      <div
        className="p-4 rounded-lg border"
        style={{ background: theme.cardBg, borderColor: theme.border }}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 1. Year selector */}
          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              {t('topicNew.cp.selectYear')}
            </label>
            <select
              value={selectedYear}
              onChange={e => setSelectedYear(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md focus:outline-none cursor-pointer"
              style={{ background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
            >
              <option value="">{t('topicNew.cp.selectYearPlaceholder')}</option>
              {years.map(y => (
                <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
              ))}
            </select>
          </div>

          {/* 2. Class + Subject selector */}
          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              {t('topicNew.cp.selectClass')}
            </label>
            <select
              value={selectedDK}
              onChange={e => setSelectedDK(e.target.value)}
              disabled={!selectedYear}
              className="w-full px-3 py-2 text-xs rounded-md focus:outline-none cursor-pointer"
              style={{
                background: theme.inputBg,
                border: `1px solid ${theme.border}`,
                color: theme.textPrimary,
                opacity: !selectedYear ? 0.5 : 1
              }}
            >
              <option value="">
                {!selectedYear ? t('topicNew.cp.selectYearFirst') : t('topicNew.cp.selectClassPlaceholder')}
              </option>
              {selectedYear && (
                filteredDK.length === 0
                  ? <option disabled>{t('topicNew.cp.noClassesForYear')}</option>
                  : filteredDK.map(dk => (
                    <option key={dk.detail_kelas_id} value={dk.detail_kelas_id}>
                      {dk.kelas_nama} · {dk.subject_name}
                    </option>
                  ))
              )}
            </select>
          </div>
        </div>
      </div>

      {/* Prompt when no year or class selected */}
      {!selectedYear && (
        <div
          className="p-10 text-center rounded-lg border text-xs"
          style={{ background: theme.cardBgAlt, borderColor: theme.border, color: theme.textSecondary }}
        >
          {t('topicNew.cp.selectYearFirst')}
        </div>
      )}

      {selectedYear && !selectedDK && (
        <div
          className="p-10 text-center rounded-lg border text-xs"
          style={{ background: theme.cardBgAlt, borderColor: theme.border, color: theme.textSecondary }}
        >
          {t('topicNew.cp.selectClassPlaceholder')}
        </div>
      )}

      {/* Loading / Empty Students */}
      {loading && selectedDK && (
        <div
          className="p-10 text-center rounded-lg border text-xs"
          style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}
        >
          {t('topicNew.cp.loadingStudents')}
        </div>
      )}

      {!loading && selectedDK && students.length === 0 && (
        <div
          className="p-10 text-center rounded-lg border text-xs"
          style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}
        >
          {t('topicNew.cp.noStudents')}
        </div>
      )}

      {/* Editorial Flat Grading Table */}
      {!loading && students.length > 0 && (
        <div
          className="rounded-lg border overflow-hidden"
          style={{ background: theme.cardBg, borderColor: theme.border }}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr style={{ background: theme.subtleBg, borderBottom: `1px solid ${theme.border}` }}>
                  <th
                    className="text-left py-2.5 px-3 font-semibold text-[11px]"
                    style={{ color: theme.textSecondary, width: '22%' }}
                  >
                    {t('topicNew.cp.student')}
                  </th>
                  <th
                    className="text-left py-2.5 px-3 font-semibold text-[11px]"
                    style={{ color: theme.textSecondary, width: '24%' }}
                  >
                    {t('topicNew.cp.topic')}
                  </th>
                  {['A', 'B', 'C', 'D'].map(c => (
                    <th
                      key={c}
                      className="text-center py-2.5 px-2 font-semibold text-[11px] w-14"
                      style={{ color: theme.textSecondary }}
                    >
                      {c}
                    </th>
                  ))}
                  <th
                    className="text-left py-2.5 px-3 font-semibold text-[11px]"
                    style={{ color: theme.textSecondary }}
                  >
                    {t('topicNew.cp.comment')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {students.map((student) => {
                  const g = grades[student.user_id] || { A: '', B: '', C: '', D: '', comment: '', cp_topic: '' }
                  return (
                    <tr
                      key={student.user_id}
                      className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                      style={{ borderBottom: `1px solid ${theme.border}` }}
                    >
                      <td className="py-2.5 px-3 font-medium text-xs" style={{ color: theme.textPrimary }}>
                        {student.nama}
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          value={g.cp_topic || ''}
                          onChange={e => handleGradeChange(student.user_id, 'cp_topic', e.target.value)}
                          className="w-full rounded-md px-2.5 py-1.5 text-xs focus:outline-none"
                          style={{ background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary, minWidth: 160 }}
                          placeholder={t('topicNew.cp.topicPlaceholder')}
                        />
                      </td>
                      {['A', 'B', 'C', 'D'].map(cr => (
                        <td key={cr} className="py-2.5 px-1.5 text-center">
                          <input
                            type="number"
                            min={0}
                            max={8}
                            value={g[cr]}
                            onChange={e => handleGradeChange(student.user_id, cr, e.target.value)}
                            className="w-12 text-center rounded-md px-1 py-1.5 text-xs tabular-nums focus:outline-none"
                            style={{ background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
                            placeholder="—"
                          />
                        </td>
                      ))}
                      <td className="py-2.5 px-3">
                        <textarea
                          rows={2}
                          value={g.comment}
                          onChange={e => handleGradeChange(student.user_id, 'comment', e.target.value)}
                          className="w-full rounded-md px-2.5 py-1.5 text-xs resize-none leading-relaxed focus:outline-none"
                          style={{ background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary, minWidth: 280 }}
                          placeholder={t('topicNew.cp.commentPlaceholder')}
                        />
                      </td>
                    </tr>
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
