'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faTimes,
  faChevronLeft,
  faChevronRight,
  faDownload,
  faSpinner,
  faExclamationTriangle,
  faEye,
} from '@fortawesome/free-solid-svg-icons'
import { fetchStudentReportData, downloadStudentReportPDF } from '../lib/pdfGenerators'
import {
  normalizeMypHealthConfig,
  MYP_PHYSICAL_COLUMN_DEFS,
  MYP_GROWTH_COLUMN_DEFS,
} from '@/lib/healthReportConfig'

const gradeToBandMin = (g) => (g <= 2 ? 1 : g <= 4 ? 3 : g <= 6 ? 5 : 7)

function formatBoundaries(row) {
  if (row.custom_grade_boundaries && row.custom_grade_boundaries.length === 6) {
    const cb = row.custom_grade_boundaries
    return [
      `0–${cb[0]}`,
      `${cb[0] + 1}–${cb[1]}`,
      `${cb[1] + 1}–${cb[2]}`,
      `${cb[2] + 1}–${cb[3]}`,
      `${cb[3] + 1}–${cb[4]}`,
      `${cb[4] + 1}–${cb[5]}`,
      `${cb[5] + 1}+`,
    ]
  }
  return ['0–5', '6–9', '10–14', '15–18', '19–23', '24–27', '28–32']
}

const DEFAULT_GREETING_PARAGRAPHS = (semesterLabel) => [
  'Dear Parents,',
  `This report is designed to share meaningful feedback about your child's learning journey during ${semesterLabel}. It reflects their engagement, growth, and progress across all subject areas, guided by the principles of the IB Middle Years Programme.`,
  'We encourage you to review the report together with your child and discuss areas of strength and opportunities for growth. Please do not hesitate to contact us should you have any questions or wish to arrange a conference.',
  "Thank you for your continued partnership in your child's education.",
]

export default function MypReportPreviewModal({
  isOpen,
  onClose,
  reportFilters,
  reportStudents,
  reportKelasOptions,
  reportYears,
  includeCpPage,
  onSelectStudent,
  theme,
  isDark,
}) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reportData, setReportData] = useState(null)
  const [downloadingPdf, setDownloadingPdf] = useState(false)
  const [activeSection, setActiveSection] = useState('all')
  const cacheRef = useRef(new Map())

  const studentIdx = useMemo(() => {
    if (!reportFilters?.student || !reportStudents?.length) return -1
    return reportStudents.findIndex(
      (s) => String(s.detail_siswa_id) === String(reportFilters.student)
    )
  }, [reportFilters?.student, reportStudents])

  // Clear cache when class/semester/year/CP toggle changes or modal closes
  useEffect(() => {
    if (!isOpen) {
      cacheRef.current.clear()
      setReportData(null)
      setError('')
      setActiveSection('all')
    }
  }, [isOpen])

  useEffect(() => {
    cacheRef.current.clear()
  }, [reportFilters?.year, reportFilters?.kelas, reportFilters?.semester, includeCpPage])

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [isOpen, onClose])

  // Fetch (or read from cache) whenever open + student changes
  useEffect(() => {
    if (!isOpen || !reportFilters?.kelas || !reportFilters?.student) return
    const cacheKey = `${reportFilters.year}_${reportFilters.kelas}_${reportFilters.semester}_${reportFilters.student}_${includeCpPage}`
    const cached = cacheRef.current.get(cacheKey)
    if (cached) {
      setReportData(cached)
      setError('')
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    setError('')
    fetchStudentReportData({
      reportFilters,
      reportStudents,
      reportKelasOptions,
      reportYears,
      includeCpPage,
    })
      .then((data) => {
        if (cancelled) return
        cacheRef.current.set(cacheKey, data)
        setReportData(data)
      })
      .catch((err) => {
        if (cancelled) return
        setReportData(null)
        setError(err?.message || 'Gagal memuat data rapor siswa')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    isOpen,
    reportFilters?.year,
    reportFilters?.kelas,
    reportFilters?.semester,
    reportFilters?.student,
    includeCpPage,
    reportStudents,
    reportKelasOptions,
    reportYears,
  ])

  const handleDownloadPdf = async () => {
    if (!reportData || downloadingPdf) return
    try {
      setDownloadingPdf(true)
      await downloadStudentReportPDF(reportData)
    } catch (err) {
      alert('Gagal membuat PDF: ' + (err?.message || err))
    } finally {
      setDownloadingPdf(false)
    }
  }

  const handlePrev = () => {
    if (studentIdx > 0 && onSelectStudent) {
      onSelectStudent(reportStudents[studentIdx - 1].detail_siswa_id)
    }
  }

  const handleNext = () => {
    if (studentIdx >= 0 && studentIdx < reportStudents.length - 1 && onSelectStudent) {
      onSelectStudent(reportStudents[studentIdx + 1].detail_siswa_id)
    }
  }

  if (!isOpen) return null

  const coreRows = (reportData?.reportRows || []).filter(
    (r) => r.core_subject && !r.is_community_project
  )
  const nonCoreRows = (reportData?.reportRows || []).filter(
    (r) => !r.core_subject && !r.is_community_project
  )
  const cpRows = (reportData?.reportRows || []).filter((r) => r.is_community_project)

  const hasCpSection = Boolean(reportData?.includeCpPage && cpRows.length > 0)
  const hasHealthSection = Boolean(reportData?.healthData)
  const hasProgression =
    String(reportData?.semester) === '2' && (reportData?.semester1Rows?.length || 0) > 0

  const preparedDate = reportData?.unitReportDate
    ? new Date(`${reportData.unitReportDate}T00:00:00`).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : new Date().toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })

  const sectionTabs = [
    { key: 'all', label: 'All' },
    { key: 'summary', label: 'Summary' },
    { key: 'details', label: 'Subject Details' },
    ...(hasCpSection ? [{ key: 'cp', label: 'Community Project' }] : []),
    ...(hasHealthSection ? [{ key: 'health', label: 'Health' }] : []),
  ]

  const currentClassName =
    reportKelasOptions?.find((k) => String(k.kelas_id) === String(reportFilters?.kelas))
      ?.kelas_nama || ''
  const currentYearName =
    reportYears?.find((y) => String(y.year_id) === String(reportFilters?.year))
      ?.year_name || ''

  const showSection = (name) => activeSection === 'all' || activeSection === name

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      style={{ background: isDark ? 'rgba(9, 9, 11, 0.88)' : 'rgba(24, 24, 27, 0.65)' }}
      onClick={onClose}
    >
      <div
        className="w-full h-full max-w-[1060px] mx-auto my-0 sm:my-4 sm:h-[calc(100vh-2rem)] sm:rounded-lg border flex flex-col overflow-hidden"
        style={{
          background: theme.cardBg,
          borderColor: theme.border,
          color: theme.textPrimary,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Toolbar */}
        <div
          className="px-4 py-3 border-b flex flex-col gap-2.5 shrink-0"
          style={{ background: theme.cardBg, borderColor: theme.border }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-7 h-7 rounded flex items-center justify-center shrink-0"
                style={{ background: theme.subtleBg, border: `1px solid ${theme.border}` }}
              >
                <FontAwesomeIcon icon={faEye} className="text-xs" style={{ color: theme.textPrimary }} />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate" style={{ color: theme.textPrimary }}>
                  MYP Report Preview
                </h3>
                <p className="text-[11px] truncate" style={{ color: theme.textSecondary }}>
                  {currentClassName} · Semester {reportFilters?.semester || '1'} · {currentYearName}
                </p>
              </div>
            </div>

            {/* Right Controls: Student Switcher + Download PDF + Close */}
            <div className="flex flex-wrap items-center gap-2">
              {reportStudents?.length > 0 && (
                <div
                  className="flex items-center gap-1 px-1.5 py-1 rounded border"
                  style={{ background: theme.subtleBg, borderColor: theme.border }}
                >
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={studentIdx <= 0}
                    className="px-2 py-1 text-xs rounded disabled:opacity-35 cursor-pointer"
                    style={{ color: theme.textPrimary }}
                    title="Previous Student"
                  >
                    <FontAwesomeIcon icon={faChevronLeft} />
                  </button>
                  <select
                    value={reportFilters?.student || ''}
                    onChange={(e) => onSelectStudent?.(e.target.value)}
                    className="text-xs font-medium bg-transparent outline-none max-w-[180px] sm:max-w-[220px] truncate cursor-pointer"
                    style={{ color: theme.textPrimary }}
                  >
                    {reportStudents.map((st, idx) => (
                      <option
                        key={st.detail_siswa_id}
                        value={st.detail_siswa_id}
                        style={{ background: theme.cardBg, color: theme.textPrimary }}
                      >
                        {idx + 1}. {st.nama}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={studentIdx < 0 || studentIdx >= reportStudents.length - 1}
                    className="px-2 py-1 text-xs rounded disabled:opacity-35 cursor-pointer"
                    style={{ color: theme.textPrimary }}
                    title="Next Student"
                  >
                    <FontAwesomeIcon icon={faChevronRight} />
                  </button>
                  {studentIdx >= 0 && (
                    <span
                      className="text-[10px] tabular-nums pr-1"
                      style={{ color: theme.textSecondary }}
                    >
                      {studentIdx + 1}/{reportStudents.length}
                    </span>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={!reportData || loading || downloadingPdf}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-opacity hover:opacity-90 disabled:opacity-45 cursor-pointer"
                style={{ background: theme.textPrimary, color: theme.cardBg }}
              >
                <FontAwesomeIcon icon={downloadingPdf ? faSpinner : faDownload} spin={downloadingPdf} />
                <span>{downloadingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded border cursor-pointer hover:opacity-80"
                style={{ borderColor: theme.border, color: theme.textSecondary }}
                title="Close (Esc)"
              >
                <FontAwesomeIcon icon={faTimes} className="text-sm" />
              </button>
            </div>
          </div>

          {/* Section Filter Tabs */}
          {reportData && !loading && !error && (
            <div className="flex items-center gap-4 border-t pt-2 overflow-x-auto" style={{ borderColor: theme.border }}>
              {sectionTabs.map((tab) => {
                const isActive = activeSection === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveSection(tab.key)}
                    className="pb-1 text-xs font-medium whitespace-nowrap cursor-pointer border-b-2 transition-colors"
                    style={{
                      borderColor: isActive ? theme.textPrimary : 'transparent',
                      color: isActive ? theme.textPrimary : theme.textSecondary,
                    }}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Scrollable Sheet Canvas */}
        <div
          className="flex-1 overflow-y-auto p-4 sm:p-6"
          style={{ background: isDark ? '#141416' : '#F3F2EE' }}
        >
          {loading ? (
            <div
              className="max-w-[820px] mx-auto bg-white text-gray-800 rounded border border-gray-200 p-16 text-center"
            >
              <FontAwesomeIcon icon={faSpinner} spin className="text-xl text-gray-500 mb-3" />
              <p className="text-xs text-gray-500">Loading student report data...</p>
            </div>
          ) : error ? (
            <div className="max-w-[820px] mx-auto bg-white text-gray-800 rounded border border-red-200 p-12 text-center">
              <FontAwesomeIcon icon={faExclamationTriangle} className="text-xl text-red-500 mb-2" />
              <p className="text-sm font-semibold text-gray-900">Unable to load report</p>
              <p className="text-xs text-gray-600 mt-1">{error}</p>
            </div>
          ) : reportData ? (
            <div className="max-w-[820px] mx-auto space-y-6 text-gray-900">
              {/* 1. COVER LETTER */}
              {showSection('summary') && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-6">
                  <div className="flex items-center gap-4">
                    {reportData.logoBase64 && (
                      <img
                        src={reportData.logoBase64}
                        alt="School Logo"
                        className="h-16 w-auto object-contain"
                      />
                    )}
                    <div>
                      <h2 className="text-xl font-bold" style={{ color: '#1E3A5F' }}>
                        Middle School Report
                      </h2>
                      <p className="text-sm text-gray-700">Chung Chung Christian School</p>
                      <p className="text-xs text-gray-400 mt-0.5">Prepared on {preparedDate}</p>
                    </div>
                  </div>

                  <div className="pt-2">
                    <h1 className="text-2xl font-bold text-gray-900">{reportData.studentName}</h1>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 pt-3 border-t border-gray-100">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Grade
                        </p>
                        <p className="text-xs font-medium text-gray-800 mt-0.5">{reportData.kelasName}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Date of Birth
                        </p>
                        <p className="text-xs font-medium text-gray-800 mt-0.5">{reportData.studentDOB}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Homeroom Teacher
                        </p>
                        <p className="text-xs font-medium text-gray-800 mt-0.5">
                          {reportData.homeroomTeacherName}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5 text-xs sm:text-[13px] leading-relaxed text-gray-800 text-justify">
                    {reportData.unitGreeting ? (
                      <p className="whitespace-pre-line">
                        {reportData.unitGreeting.replace(/\{semester\}/g, reportData.semesterLabel)}
                      </p>
                    ) : (
                      DEFAULT_GREETING_PARAGRAPHS(reportData.semesterLabel).map((p, idx) => (
                        <p key={idx}>{p}</p>
                      ))
                    )}
                  </div>

                  <div className="pt-2 space-y-2">
                    <p className="text-xs text-gray-700">Kind regards,</p>
                    {(reportData.unitSignaturePrincipalUrl || reportData.unitStampUrl) && (
                      <div className="relative inline-flex items-center min-h-[48px]">
                        {reportData.unitSignaturePrincipalUrl && (
                          <img
                            src={reportData.unitSignaturePrincipalUrl}
                            alt="Principal Signature"
                            className="h-10 w-auto object-contain relative z-10"
                          />
                        )}
                        {reportData.unitStampUrl && (
                          <img
                            src={reportData.unitStampUrl}
                            alt="School Stamp"
                            className={`h-14 w-auto object-contain opacity-90 ${
                              reportData.unitSignaturePrincipalUrl ? '-ml-5 z-20' : ''
                            }`}
                          />
                        )}
                      </div>
                    )}
                    <div>
                      {reportData.unitPrincipalName && (
                        <p className="text-xs font-bold text-gray-900">{reportData.unitPrincipalName}</p>
                      )}
                      {reportData.unitPrincipalTitle && (
                        <p className="text-[11px] text-gray-500">{reportData.unitPrincipalTitle}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 2. SUMMARY OF STUDENT PROGRESS + ATTENDANCE + MENTOR COMMENT */}
              {showSection('summary') && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-6">
                  <div className="flex items-center justify-between border-b border-gray-200 pb-3">
                    <h2 className="text-base font-bold text-gray-900">
                      Summary of {reportData.semesterLabel} Student Progress
                    </h2>
                    <span className="text-xs text-gray-400">{reportData.studentName}</span>
                  </div>

                  {[
                    { title: 'Core Subjects', rows: coreRows },
                    { title: 'Elective & Other Subjects', rows: nonCoreRows },
                  ]
                    .filter((g) => g.rows.length > 0)
                    .map((group) => (
                      <div key={group.title} className="space-y-2">
                        {nonCoreRows.length > 0 && coreRows.length > 0 && (
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                            {group.title}
                          </p>
                        )}
                        <div className="border border-gray-300 rounded overflow-hidden">
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="bg-gray-50 border-b border-gray-300 text-gray-500 font-bold text-[11px]">
                                <th className="text-left px-3 py-2">Subject</th>
                                <th className="w-10 text-center py-2">A</th>
                                <th className="w-10 text-center py-2">B</th>
                                <th className="w-10 text-center py-2">C</th>
                                <th className="w-10 text-center py-2">D</th>
                                <th className="w-24 text-center px-2 py-2 leading-tight">
                                  {reportData.semesterLabel}
                                  <br />
                                  Overview
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {group.rows.map((row) => {
                                const iconB64 = reportData.iconBySubjectId?.[row.subject_id]
                                return (
                                  <tr key={row.subject_id} className="border-t border-gray-200">
                                    <td colSpan={6} className="p-0">
                                      <div className="grid grid-cols-[1fr_2.5rem_2.5rem_2.5rem_2.5rem_6rem] items-center">
                                        <div className="px-3 py-2.5 flex items-center gap-2.5 min-w-0">
                                          {iconB64 ? (
                                            <img
                                              src={iconB64}
                                              alt={row.subject_name}
                                              className="w-7 h-7 object-contain shrink-0"
                                            />
                                          ) : (
                                            <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-800 text-xs font-bold flex items-center justify-center shrink-0">
                                              {row.subject_name.charAt(0).toUpperCase()}
                                            </div>
                                          )}
                                          <div className="min-w-0">
                                            <p className="font-bold text-[13px] truncate" style={{ color: '#1E3A5F' }}>
                                              {row.subject_name}
                                            </p>
                                            <p className="text-[11px] text-gray-500 truncate">
                                              {row.teacher_name}
                                            </p>
                                          </div>
                                        </div>
                                        {['A', 'B', 'C', 'D'].map((cr) => (
                                          <div
                                            key={cr}
                                            className="text-center font-medium text-gray-900 border-l border-gray-200 py-3 h-full flex items-center justify-center"
                                          >
                                            {row.grades[cr] ?? '-'}
                                          </div>
                                        ))}
                                        <div className="text-center font-semibold text-gray-900 border-l border-gray-200 py-3 h-full flex items-center justify-center">
                                          {row.semester_overview ?? '-'}
                                        </div>
                                      </div>
                                      {row.comment && (
                                        <div className="px-3 py-2.5 border-t border-gray-200 text-xs leading-relaxed text-gray-700 bg-gray-50/40 whitespace-pre-wrap text-justify">
                                          {row.comment}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}

                  {/* Attendance + Mentor Comment */}
                  {reportData.mentorComment && (
                    <div className="pt-2 space-y-3 border-t border-gray-200">
                      <h3 className="text-sm font-bold text-gray-900">Attendance</h3>
                      <div className="flex flex-wrap gap-2">
                        {[
                          { label: 'Absent', val: reportData.mentorComment.absent ?? 0, bg: '#FEE2E2', fg: '#B91C1C' },
                          { label: 'Present', val: reportData.mentorComment.present ?? 0, bg: '#DCFCE7', fg: '#15803D' },
                          { label: 'Late', val: reportData.mentorComment.late ?? 0, bg: '#FFEDD5', fg: '#C2410C' },
                          { label: 'Sick', val: reportData.mentorComment.sick ?? 0, bg: '#F3F4F6', fg: '#374151' },
                          { label: 'Excused', val: reportData.mentorComment.excused ?? 0, bg: '#DBEAFE', fg: '#1D4ED8' },
                        ].map((b) => (
                          <span
                            key={b.label}
                            className="inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold tabular-nums"
                            style={{ background: b.bg, color: b.fg }}
                          >
                            {b.val} {b.label}
                          </span>
                        ))}
                      </div>

                      {reportData.mentorComment.comment_text && (
                        <div className="pt-2 space-y-1.5">
                          <p className="text-xs">
                            <span className="font-bold text-gray-900">
                              {reportData.homeroomTeacherName}
                            </span>{' '}
                            <span className="text-gray-500">— Grade Mentor Comments</span>
                          </p>
                          <p className="text-xs leading-relaxed text-gray-800 whitespace-pre-wrap text-justify">
                            {reportData.mentorComment.comment_text}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 3. PER-SUBJECT DETAIL PAGES */}
              {showSection('details') &&
                [...coreRows, ...nonCoreRows].map((row) => {
                  const iconB64 = reportData.iconBySubjectId?.[row.subject_id]
                  const crNames = reportData.criteriaNameCache?.[row.subject_id] || {}
                  const mypYr =
                    String(reportData.semester) === '1'
                      ? row.myp_year_s1 || 1
                      : row.myp_year_s2 || 1
                  const dKey = row.subject_group_id
                    ? `${row.subject_group_id}_${mypYr}_${parseInt(reportData.semester, 10)}`
                    : null
                  const descriptors = dKey ? reportData.descriptorCache?.[dKey] || null : null
                  const activeCriteria = row.core_subject
                    ? ['A', 'B', 'C', 'D']
                    : ['A', 'B', 'C', 'D'].filter((cr) => row.grades[cr] !== null)

                  return (
                    <div
                      key={`detail_${row.subject_id}`}
                      className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-4"
                    >
                      <div className="border border-gray-300 rounded overflow-hidden">
                        {/* Header row */}
                        <div className="grid grid-cols-[1fr_auto] border-b border-gray-300 bg-white">
                          <div className="px-3.5 py-3 flex items-center gap-3 min-w-0">
                            {iconB64 ? (
                              <img
                                src={iconB64}
                                alt={row.subject_name}
                                className="w-8 h-8 object-contain shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-800 text-xs font-bold flex items-center justify-center shrink-0">
                                {row.subject_name.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <h3 className="text-sm font-bold truncate" style={{ color: '#1E3A5F' }}>
                                {row.subject_name}
                              </h3>
                              <p className="text-xs text-gray-500 truncate">{row.teacher_name}</p>
                            </div>
                          </div>

                          <div className="flex items-stretch border-l border-gray-300">
                            {activeCriteria.map((cr) => (
                              <div
                                key={cr}
                                className="w-11 flex flex-col items-center justify-center border-r border-gray-200 py-2"
                              >
                                <span className="text-[10px] font-bold text-gray-400">{cr}</span>
                                <span className="text-xs font-bold text-gray-900">
                                  {row.grades[cr] ?? '-'}
                                </span>
                              </div>
                            ))}
                            <div className="w-20 flex flex-col items-center justify-center py-2 px-1">
                              <span className="text-[10px] font-bold text-gray-400">Overview</span>
                              <span className="text-xs font-bold text-gray-900">
                                {row.semester_overview ?? '-'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Criterion Descriptors */}
                        <div className="px-3.5 py-2 bg-gray-50 border-b border-gray-200 text-[11px] font-bold text-gray-500">
                          Criterion Descriptors
                        </div>
                        <div className="divide-y divide-gray-200">
                          {['A', 'B', 'C', 'D'].map((cr) => {
                            const gradeVal = row.grades[cr]
                            if (gradeVal === null) return null
                            const crLabel = crNames[cr] ? `${cr}: ${crNames[cr]}` : `Criterion ${cr}`
                            const bMin = descriptors ? gradeToBandMin(gradeVal) : null
                            const descText =
                              descriptors && bMin
                                ? (descriptors[cr]?.[bMin] || '').replace(
                                    /\bstudent\b/gi,
                                    reportData.studentFirstName
                                  )
                                : ''
                            return (
                              <div key={cr} className="px-3.5 py-3 space-y-1">
                                <p className="text-xs font-bold text-gray-900">{crLabel}</p>
                                {descText && (
                                  <p className="text-xs text-gray-700 leading-relaxed">{descText}</p>
                                )}
                              </div>
                            )
                          })}
                        </div>

                        {/* Teacher Comment */}
                        {row.comment && (
                          <div className="px-3.5 py-3 border-t border-gray-300 bg-gray-50/40">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                              Teacher Comment
                            </p>
                            <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-wrap text-justify">
                              {row.comment}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Boundaries table for core subjects */}
                      {row.core_subject && (
                        <div className="border border-gray-300 rounded overflow-x-auto">
                          <table className="w-full text-[11px] text-center border-collapse">
                            <thead>
                              <tr className="border-b border-gray-200 text-gray-500">
                                <th className="text-left px-3 py-1.5 font-normal">Grade</th>
                                {[1, 2, 3, 4, 5, 6, 7].map((g) => (
                                  <th key={g} className="py-1.5 font-medium">
                                    {g}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              <tr className="text-gray-700">
                                <td className="text-left px-3 py-1.5 font-bold text-gray-500">
                                  Boundaries
                                </td>
                                {formatBoundaries(row).map((bRange, bi) => (
                                  <td key={bi} className="py-1.5">
                                    {bRange}
                                  </td>
                                ))}
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )
                })}

              {/* 4. COMMUNITY PROJECT SECTION */}
              {showSection('cp') &&
                hasCpSection &&
                cpRows.map((row) => {
                  const crNames = reportData.criteriaNameCache?.[row.subject_id] || {}
                  const mypYr =
                    String(reportData.semester) === '1'
                      ? row.myp_year_s1 || 1
                      : row.myp_year_s2 || 1
                  const dKey = row.subject_group_id
                    ? `${row.subject_group_id}_${mypYr}_${parseInt(reportData.semester, 10)}`
                    : null
                  const descriptors = dKey ? reportData.descriptorCache?.[dKey] || null : null
                  const cpNumCr = ['A', 'B', 'C', 'D'].filter((c) => row.grades[c] !== null).length
                  const cpScale = cpNumCr / 4
                  const cpBounds =
                    row.custom_grade_boundaries?.length === 6
                      ? row.custom_grade_boundaries
                      : [5, 9, 14, 18, 23, 27].map((v) => Math.round(v * cpScale))

                  return (
                    <div
                      key={`cp_${row.subject_id}`}
                      className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-4"
                    >
                      <div className="border-b border-gray-200 pb-3 flex items-center justify-between">
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                            MYP Community Project
                          </p>
                          <h2 className="text-base font-bold text-gray-900">
                            {row.cp_topic ? `Topic: ${row.cp_topic}` : row.subject_name}
                          </h2>
                        </div>
                        <span className="text-xs text-gray-500">Supervisor: {row.teacher_name}</span>
                      </div>

                      <div className="border border-gray-300 rounded overflow-hidden">
                        <div className="grid grid-cols-5 text-center border-b border-gray-300 bg-gray-50 py-2 text-xs">
                          {['A', 'B', 'C', 'D'].map((cr) => (
                            <div key={cr}>
                              <span className="text-[10px] font-bold text-gray-400 block">
                                Criterion {cr}
                              </span>
                              <span className="font-bold text-gray-900">{row.grades[cr] ?? '-'}</span>
                            </div>
                          ))}
                          <div>
                            <span className="text-[10px] font-bold text-gray-400 block">Overview</span>
                            <span className="font-bold text-gray-900">
                              {row.semester_overview ?? '-'}
                            </span>
                          </div>
                        </div>

                        <div className="divide-y divide-gray-200">
                          {['A', 'B', 'C', 'D'].map((cr) => {
                            const gradeVal = row.grades[cr]
                            if (gradeVal === null) return null
                            const crLabel = crNames[cr] ? `${cr}: ${crNames[cr]}` : `Criterion ${cr}`
                            const bMin = descriptors ? gradeToBandMin(gradeVal) : null
                            const descText =
                              descriptors && bMin
                                ? (descriptors[cr]?.[bMin] || '').replace(
                                    /\bstudent\b/gi,
                                    reportData.studentFirstName
                                  )
                                : ''
                            return (
                              <div key={cr} className="px-3.5 py-3 space-y-1">
                                <p className="text-xs font-bold text-gray-900">{crLabel}</p>
                                {descText && (
                                  <p className="text-xs text-gray-700 leading-relaxed">{descText}</p>
                                )}
                              </div>
                            )
                          })}
                        </div>

                        {row.comment && (
                          <div className="px-3.5 py-3 border-t border-gray-300 bg-gray-50/40">
                            <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-wrap text-justify">
                              {row.comment}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-300 rounded overflow-x-auto">
                        <table className="w-full text-[11px] text-center border-collapse">
                          <thead>
                            <tr className="border-b border-gray-200 text-gray-500">
                              <th className="text-left px-3 py-1.5 font-normal">Grade</th>
                              {[1, 2, 3, 4, 5, 6, 7].map((g) => (
                                <th key={g} className="py-1.5 font-medium">
                                  {g}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td className="text-left px-3 py-1.5 font-bold text-gray-500">
                                Boundaries
                              </td>
                              <td className="py-1.5">0–{cpBounds[0]}</td>
                              <td className="py-1.5">{cpBounds[0] + 1}–{cpBounds[1]}</td>
                              <td className="py-1.5">{cpBounds[1] + 1}–{cpBounds[2]}</td>
                              <td className="py-1.5">{cpBounds[2] + 1}–{cpBounds[3]}</td>
                              <td className="py-1.5">{cpBounds[3] + 1}–{cpBounds[4]}</td>
                              <td className="py-1.5">{cpBounds[4] + 1}–{cpBounds[5]}</td>
                              <td className="py-1.5">{cpBounds[5] + 1}–{cpNumCr * 8}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )
                })}

              {/* 5. SEMESTER 2 PROGRESSION OVERVIEW */}
              {showSection('summary') && hasProgression && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-4">
                  <div className="border-b border-gray-200 pb-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                      Progression Summary
                    </p>
                    <h2 className="text-base font-bold text-gray-900">
                      Semester 1 vs Semester 2 Overview
                    </h2>
                  </div>
                  <div className="border border-gray-300 rounded overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-300 text-gray-600 font-bold">
                          <th className="text-left px-3 py-2">Subject</th>
                          <th className="w-24 text-center py-2">Semester 1</th>
                          <th className="w-24 text-center py-2">Semester 2</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200">
                        {[...coreRows, ...nonCoreRows].map((r2) => {
                          const r1 = reportData.semester1Rows.find(
                            (x) => x.subject_id === r2.subject_id
                          )
                          return (
                            <tr key={`prog_${r2.subject_id}`}>
                              <td className="px-3 py-2 font-medium text-gray-800">{r2.subject_name}</td>
                              <td className="text-center py-2">{r1?.semester_overview ?? '-'}</td>
                              <td className="text-center py-2 font-semibold">{r2.semester_overview ?? '-'}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 6. HEALTH REPORT */}
              {showSection('health') && hasHealthSection && (() => {
                const mypHealthCfg = normalizeMypHealthConfig(reportData.healthData?.columnConfig)
                const activePhysDefs = MYP_PHYSICAL_COLUMN_DEFS.filter(d =>
                  mypHealthCfg.physical_columns.includes(d.key)
                )
                const activeGrowthDefs = MYP_GROWTH_COLUMN_DEFS.filter(d =>
                  mypHealthCfg.growth_columns.includes(d.key)
                )
                return (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-4">
                  <div className="border-b border-gray-200 pb-3 flex items-center justify-between">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                        Student Health Record
                      </p>
                      <h2 className="text-base font-bold text-gray-900">Health Report Card</h2>
                    </div>
                    {reportData.nurseName && (
                      <span className="text-xs text-gray-500">Nurse: {reportData.nurseName}</span>
                    )}
                  </div>

                  {reportData.healthData.allergy && (
                    <div className="p-3 rounded bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <span className="font-bold">Allergy: </span>
                      {reportData.healthData.allergy}
                    </div>
                  )}

                  {activePhysDefs.length > 0 && reportData.healthData.physicalChecks?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-gray-700">Clinical & Physical Check</p>
                      <div className="border border-gray-200 rounded overflow-x-auto">
                        <table className="w-full text-[11px] border-collapse">
                          <thead>
                            <tr className="bg-blue-50 text-blue-900 font-bold border-b border-gray-200">
                              <th className="px-2 py-1.5 text-left">Month</th>
                              {activePhysDefs.map(col => (
                                <th key={col.key} className="px-2 py-1.5">
                                  {activePhysDefs.length <= 6 ? col.fullLabel : col.pdfShort}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 text-center">
                            {reportData.healthData.physicalChecks.map((r, i) => (
                              <tr key={r.id || i}>
                                <td className="px-2 py-1.5 text-left font-medium text-gray-800">{r.month || '-'}</td>
                                {activePhysDefs.map(col => (
                                  <td key={col.key} className="px-2 py-1.5">{r[col.key] || '-'}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {activeGrowthDefs.length > 0 && reportData.healthData.growthRecords?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-gray-700">Growth & Development</p>
                      <div className="border border-gray-200 rounded overflow-hidden">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-blue-50 text-blue-900 font-bold border-b border-gray-200">
                              <th className="px-3 py-1.5 text-left">Month</th>
                              {activeGrowthDefs.map(col => (
                                <th key={col.key} className="px-3 py-1.5 text-center">{col.fullLabel}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200">
                            {reportData.healthData.growthRecords.map((r, i) => (
                              <tr key={r.id || i}>
                                <td className="px-3 py-1.5 font-medium text-gray-800">{r.month || '-'}</td>
                                {activeGrowthDefs.map(col => {
                                  const rawVal = col.key === 'head_circumference'
                                    ? (r.head_circumference != null ? r.head_circumference : r.hc)
                                    : r[col.key]
                                  return (
                                    <td key={col.key} className="px-3 py-1.5 text-center">
                                      {rawVal != null ? rawVal : '-'}
                                    </td>
                                  )
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {mypHealthCfg.show_immunization !== false && reportData.healthData.immunizations?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-gray-700">Immunization</p>
                      <div className="border border-gray-200 rounded overflow-hidden">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-blue-50 text-blue-900 font-bold border-b border-gray-200">
                              <th className="px-3 py-1.5 text-left">Type</th>
                              <th className="px-3 py-1.5 text-left">Date</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200">
                            {reportData.healthData.immunizations.map((r, i) => (
                              <tr key={r.id || i}>
                                <td className="px-3 py-1.5 text-gray-800">{r.type || '-'}</td>
                                <td className="px-3 py-1.5 text-gray-600">
                                  {r.date ? new Date(r.date).toLocaleDateString('en-GB') : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {mypHealthCfg.show_health_record !== false && reportData.healthData.healthRecords?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-gray-700">Health Record</p>
                      <div className="border border-gray-200 rounded overflow-hidden">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-blue-50 text-blue-900 font-bold border-b border-gray-200">
                              <th className="px-3 py-1.5 text-left">Month</th>
                              <th className="px-3 py-1.5 text-center">Date</th>
                              <th className="px-3 py-1.5 text-left">Chronology</th>
                              <th className="px-3 py-1.5 text-left">Treatment</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200">
                            {reportData.healthData.healthRecords.map((r, i) => (
                              <tr key={r.id || i}>
                                <td className="px-3 py-1.5 text-gray-800">{r.month || '-'}</td>
                                <td className="px-3 py-1.5 text-center">{r.date_day != null ? r.date_day : '-'}</td>
                                <td className="px-3 py-1.5 text-gray-700">{r.chronology || '-'}</td>
                                <td className="px-3 py-1.5 text-gray-700">{r.treatment || '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {reportData.healthData.notes && (
                    <div className="p-3 rounded bg-gray-50 border border-gray-200 text-xs text-gray-800 whitespace-pre-wrap">
                      <span className="font-bold block mb-1">Nurse Notes</span>
                      {reportData.healthData.notes}
                    </div>
                  )}
                </div>
                )
              })()}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
