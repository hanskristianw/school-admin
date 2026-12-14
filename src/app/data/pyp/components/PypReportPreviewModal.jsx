'use client'

import { useState, useEffect, useMemo } from 'react'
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
import {
  fetchPypClassReportPreviewData,
  generatePypClassReportPDF,
} from '../lib/pypPdfGenerator'
import {
  fetchPypConversionBaseData,
  generatePypConversionReportPDF,
  computePypConversionScore,
  computePypLevelDescriptor,
  conversionScoreToPypLevel,
  buildEffectiveConversionRatingsByStudentSubjectSem,
  formatSignatureName,
} from '../lib/pypConversionPdfGenerator'

const RATING_PILL_STYLES = {
  Beginning: { bg: '#FEE2E2', fg: '#B91C1C', border: '#FECACA' },
  Developing: { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
  Achieving: { bg: '#DBEAFE', fg: '#1D4ED8', border: '#BFDBFE' },
  Exceeding: { bg: '#DCFCE7', fg: '#15803D', border: '#BBF7D0' },
}

function RatingPill({ rating }) {
  if (!rating || rating === 'N/A' || rating === '-') {
    return <span className="text-xs text-gray-400">-</span>
  }
  if (rating === 'Not Graded') {
    return (
      <span
        className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border whitespace-nowrap"
        style={{ background: '#F1F5F9', color: '#475569', borderColor: '#CBD5E1' }}
      >
        N/A — (Not applicable)
      </span>
    )
  }
  const st = RATING_PILL_STYLES[rating] || {
    bg: '#F3F4F6',
    fg: '#374151',
    border: '#E5E7EB',
  }
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border whitespace-nowrap"
      style={{ background: st.bg, color: st.fg, borderColor: st.border }}
    >
      {rating}
    </span>
  )
}

export default function PypReportPreviewModal({
  isOpen,
  onClose,
  classId,
  className,
  isNursery = false,
  yearId,
  yearName,
  semester = '1',
  initialStudentId,
  initialReportType = 'ib',
  paperSize = 'a4',
  theme,
  isDark,
}) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [classDataBundle, setClassDataBundle] = useState(null)
  const [convDataBundle, setConvDataBundle] = useState(null)
  const [activeStudentId, setActiveStudentId] = useState('')
  const [reportType, setReportType] = useState(initialReportType || 'ib')
  const [activeSection, setActiveSection] = useState('all')
  const [downloadingPdf, setDownloadingPdf] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setReportType(isNursery ? 'ib' : (initialReportType || 'ib'))
      setActiveStudentId(initialStudentId ? String(initialStudentId) : '')
      setActiveSection('all')
    } else {
      setClassDataBundle(null)
      setConvDataBundle(null)
      setError('')
    }
  }, [isOpen, initialStudentId, initialReportType, isNursery])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  // Load whole class preview data once per modal open (switching students is instant!)
  useEffect(() => {
    if (!isOpen || !classId || !yearId) return
    let cancelled = false
    setLoading(true)
    setError('')

    const semNum = parseInt(semester, 10) === 2 ? 2 : 1
    Promise.all([
      fetchPypClassReportPreviewData({
        classId,
        className,
        yearId,
        yearName,
        semester: String(semNum),
      }),
      !isNursery
        ? fetchPypConversionBaseData({
            classId,
            className,
            yearId,
            yearName,
            semesters: semNum === 2 ? [1, 2] : [1],
            includeTeachers: true,
          }).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([pypBundle, convBundle]) => {
        if (cancelled) return
        setClassDataBundle(pypBundle)
        setConvDataBundle(convBundle)
        if (!initialStudentId && pypBundle?.students?.length > 0) {
          setActiveStudentId(String(pypBundle.students[0].user_id))
        }
      })
      .catch((err) => {
        if (cancelled) return
        setError(err?.message || 'Gagal memuat data preview rapor PYP')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isOpen, classId, className, yearId, yearName, semester, isNursery, initialStudentId])

  const students = useMemo(() => classDataBundle?.students || [], [classDataBundle])

  const studentIdx = useMemo(() => {
    if (!students.length) return -1
    const idx = students.findIndex((s) => String(s.user_id) === String(activeStudentId))
    return idx >= 0 ? idx : 0
  }, [students, activeStudentId])

  const activeStudent = studentIdx >= 0 ? students[studentIdx] : null

  const handlePrev = () => {
    if (studentIdx > 0) {
      setActiveStudentId(String(students[studentIdx - 1].user_id))
    }
  }

  const handleNext = () => {
    if (studentIdx >= 0 && studentIdx < students.length - 1) {
      setActiveStudentId(String(students[studentIdx + 1].user_id))
    }
  }

  const handleDownloadPdf = async () => {
    if (!activeStudent || downloadingPdf) return
    try {
      setDownloadingPdf(true)
      const opts = {
        classId,
        className,
        yearId,
        yearName,
        semester: String(semester),
        paperSize,
        targetStudentId: activeStudent.user_id,
        downloadDirect: true,
        onError: (err) => alert('Gagal membuat PDF: ' + (err?.message || err)),
      }
      if (reportType === 'conversion' && !isNursery) {
        await generatePypConversionReportPDF(opts)
      } else {
        await generatePypClassReportPDF(opts)
      }
    } catch (err) {
      alert('Gagal membuat PDF: ' + (err?.message || err))
    } finally {
      setDownloadingPdf(false)
    }
  }

  const conversionRows = useMemo(() => {
    if (reportType !== 'conversion' || !convDataBundle || !activeStudent) return []
    const semNum = parseInt(semester, 10) === 2 ? 2 : 1
    const stAssess = (convDataBundle.strandAssessData || []).filter(
      (row) => String(row.student_id) === String(activeStudent.user_id)
    )
    const stOverrides = (convDataBundle.finalStrandOverrides || []).filter(
      (row) => String(row.student_id) === String(activeStudent.user_id)
    )
    const ratingsByKey = buildEffectiveConversionRatingsByStudentSubjectSem(stAssess, stOverrides)
    return (convDataBundle.conversionSubjects || []).map((subj) => {
      const r1 = ratingsByKey[`${activeStudent.user_id}_${subj.id}_1`] || []
      const s1Conv = computePypConversionScore(r1)
      const s1Level = computePypLevelDescriptor(r1)
      if (semNum === 1) {
        return { id: subj.id, name: subj.name, s1Level, s1Conv }
      }
      const r2 = ratingsByKey[`${activeStudent.user_id}_${subj.id}_2`] || []
      const s2Conv = computePypConversionScore(r2)
      const s2Level = computePypLevelDescriptor(r2)
      let finalConv = null
      if (s1Conv !== null && s2Conv !== null) finalConv = Math.round((s1Conv + s2Conv) / 2)
      else if (s2Conv !== null) finalConv = s2Conv
      else if (s1Conv !== null) finalConv = s1Conv
      const finalLevel = conversionScoreToPypLevel(finalConv)
      return { id: subj.id, name: subj.name, s1Level, s1Conv, s2Level, s2Conv, finalLevel, finalConv }
    })
  }, [reportType, convDataBundle, activeStudent, semester])

  if (!isOpen) return null

  const activeFullName = activeStudent
    ? `${activeStudent.user_nama_depan || ''} ${activeStudent.user_nama_belakang || ''}`.trim()
    : '-'

  const att = activeStudent
    ? classDataBundle?.attendanceMap?.[activeStudent.user_id] || {
        absent: 0,
        present: 0,
        late: 0,
        excused: 0,
      }
    : { absent: 0, present: 0, late: 0, excused: 0 }

  const commentText = activeStudent
    ? classDataBundle?.homeroomCommentsMap?.[activeStudent.user_id] || ''
    : ''

  const healthData = activeStudent
    ? classDataBundle?.healthDataMap?.[activeStudent.user_id] || null
    : null

  const studentAssessedSubjects = activeStudent
    ? (classDataBundle?.classSubjects || [])
        .map((sub) => {
          const allStrands = classDataBundle?.subjectStrandsMap?.[sub.id] || []
          const gradedStrands = allStrands.filter((strand) => {
            const rawRating =
              classDataBundle?.strandAssessmentsMap?.[
                `${activeStudent.user_id}_${sub.id}_${strand.id}`
              ]?.rating
            return rawRating && rawRating !== 'N/A' && rawRating.trim() !== ''
          })
          return { ...sub, gradedStrands }
        })
        .filter((sub) => sub.gradedStrands.length > 0)
    : []

  const sectionTabs = [
    { key: 'all', label: 'All' },
    { key: 'cover', label: 'Cover' },
    { key: 'poi', label: 'POI' },
    { key: 'atl', label: 'ATL' },
    { key: 'subjects', label: 'Subjects' },
    { key: 'comment', label: "Teacher's Comment" },
    { key: 'health', label: 'Health' },
  ]

  const showSection = (k) => activeSection === 'all' || activeSection === k
  const semNum = parseInt(semester, 10) === 2 ? 2 : 1
  const textColorPrimary = theme?.textPrimary || (isDark ? '#F4F4F5' : '#18181B')
  const textColorSecondary = theme?.textSecondary || (isDark ? '#A1A1AA' : '#71717A')
  const cardBackground = theme?.cardBg || (isDark ? '#18181B' : '#FFFFFF')
  const subtleBackground = theme?.subtleBg || (isDark ? '#27272A' : '#F4F4F5')
  const borderCol = theme?.border || (isDark ? '#27272A' : '#E4E4E7')

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      style={{ background: isDark ? 'rgba(9, 9, 11, 0.88)' : 'rgba(24, 24, 27, 0.65)' }}
      onClick={onClose}
    >
      <div
        className="w-full h-full max-w-[1060px] mx-auto my-0 sm:my-4 sm:h-[calc(100vh-2rem)] sm:rounded-lg border flex flex-col overflow-hidden"
        style={{
          background: cardBackground,
          borderColor: borderCol,
          color: textColorPrimary,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div
          className="px-4 py-3 border-b flex flex-col gap-2.5 shrink-0"
          style={{ background: cardBackground, borderColor: borderCol }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-7 h-7 rounded flex items-center justify-center shrink-0 border"
                style={{ background: subtleBackground, borderColor: borderCol }}
              >
                <FontAwesomeIcon icon={faEye} className="text-xs" style={{ color: textColorPrimary }} />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate" style={{ color: textColorPrimary }}>
                  {reportType === 'conversion' ? 'PYP Conversion Report Preview' : 'PYP Report Preview'}
                </h3>
                <p className="text-[11px] truncate" style={{ color: textColorSecondary }}>
                  {classDataBundle?.activeClassName || className} · Semester {semNum} · {yearName}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Report Type Switcher for non-nursery */}
              {!isNursery && (
                <div
                  className="inline-flex items-center p-0.5 rounded border"
                  style={{ background: subtleBackground, borderColor: borderCol }}
                >
                  {[
                    { key: 'ib', label: 'PYP Report' },
                    { key: 'conversion', label: 'Conversion (70–100)' },
                  ].map((rt) => {
                    const active = reportType === rt.key
                    return (
                      <button
                        key={rt.key}
                        type="button"
                        onClick={() => setReportType(rt.key)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer transition-colors"
                        style={{
                          background: active ? textColorPrimary : 'transparent',
                          color: active ? cardBackground : textColorSecondary,
                        }}
                      >
                        {rt.label}
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Student Switcher */}
              {students.length > 0 && (
                <div
                  className="flex items-center gap-1 px-1.5 py-1 rounded border"
                  style={{ background: subtleBackground, borderColor: borderCol }}
                >
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={studentIdx <= 0}
                    className="px-2 py-1 text-xs rounded disabled:opacity-35 cursor-pointer"
                    style={{ color: textColorPrimary }}
                    title="Previous Student"
                  >
                    <FontAwesomeIcon icon={faChevronLeft} />
                  </button>
                  <select
                    value={activeStudent ? String(activeStudent.user_id) : ''}
                    onChange={(e) => setActiveStudentId(e.target.value)}
                    className="text-xs font-medium bg-transparent outline-none max-w-[170px] sm:max-w-[220px] truncate cursor-pointer"
                    style={{ color: textColorPrimary }}
                  >
                    {students.map((st, idx) => {
                      const fn = `${st.user_nama_depan || ''} ${st.user_nama_belakang || ''}`.trim()
                      return (
                        <option
                          key={st.user_id}
                          value={String(st.user_id)}
                          style={{ background: cardBackground, color: textColorPrimary }}
                        >
                          {idx + 1}. {fn}
                        </option>
                      )
                    })}
                  </select>
                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={studentIdx < 0 || studentIdx >= students.length - 1}
                    className="px-2 py-1 text-xs rounded disabled:opacity-35 cursor-pointer"
                    style={{ color: textColorPrimary }}
                    title="Next Student"
                  >
                    <FontAwesomeIcon icon={faChevronRight} />
                  </button>
                  {studentIdx >= 0 && (
                    <span
                      className="text-[10px] tabular-nums pr-1"
                      style={{ color: textColorSecondary }}
                    >
                      {studentIdx + 1}/{students.length}
                    </span>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={!activeStudent || loading || downloadingPdf}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-opacity hover:opacity-90 disabled:opacity-45 cursor-pointer"
                style={{ background: textColorPrimary, color: cardBackground }}
              >
                <FontAwesomeIcon icon={downloadingPdf ? faSpinner : faDownload} spin={downloadingPdf} />
                <span>{downloadingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded border cursor-pointer hover:opacity-80"
                style={{ borderColor: borderCol, color: textColorSecondary }}
                title="Close (Esc)"
              >
                <FontAwesomeIcon icon={faTimes} className="text-sm" />
              </button>
            </div>
          </div>

          {reportType === 'ib' && !loading && !error && activeStudent && (
            <div className="flex items-center gap-4 border-t pt-2 overflow-x-auto" style={{ borderColor: borderCol }}>
              {sectionTabs.map((tab) => {
                const isActive = activeSection === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveSection(tab.key)}
                    className="pb-1 text-xs font-medium whitespace-nowrap cursor-pointer border-b-2 transition-colors"
                    style={{
                      borderColor: isActive ? textColorPrimary : 'transparent',
                      color: isActive ? textColorPrimary : textColorSecondary,
                    }}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Scrollable Sheet Preview */}
        <div
          className="flex-1 overflow-y-auto p-4 sm:p-6"
          style={{ background: isDark ? '#141416' : '#F3F2EE' }}
        >
          {loading ? (
            <div className="max-w-[820px] mx-auto bg-white text-gray-800 rounded border border-gray-200 p-16 text-center">
              <FontAwesomeIcon icon={faSpinner} spin className="text-xl text-gray-500 mb-3" />
              <p className="text-xs text-gray-500">Loading PYP class & student report data...</p>
            </div>
          ) : error ? (
            <div className="max-w-[820px] mx-auto bg-white text-gray-800 rounded border border-red-200 p-12 text-center">
              <FontAwesomeIcon icon={faExclamationTriangle} className="text-xl text-red-500 mb-2" />
              <p className="text-sm font-semibold text-gray-900">Unable to load PYP report preview</p>
              <p className="text-xs text-gray-600 mt-1">{error}</p>
            </div>
          ) : !activeStudent ? (
            <div className="max-w-[820px] mx-auto bg-white text-gray-800 rounded border border-gray-200 p-12 text-center">
              <p className="text-xs text-gray-500">No students enrolled in this class.</p>
            </div>
          ) : reportType === 'conversion' ? (
            /* CONVERSION REPORT PREVIEW */
            <div className="max-w-[820px] mx-auto bg-white text-gray-900 rounded border border-gray-200 p-6 sm:p-10 space-y-6">
              <div className="flex items-center justify-between border-b border-gray-200 pb-4">
                <div className="flex items-center gap-3">
                  <img src="/images/login-logo.png" alt="School Logo" className="h-12 w-auto object-contain" />
                  <div>
                    <h2 className="text-base font-bold text-gray-900">
                      Primary School Progress Conversion Report
                    </h2>
                    <p className="text-xs text-gray-500">
                      Chung Chung Christian School · {classDataBundle?.yearName} · Semester {semNum}
                    </p>
                  </div>
                </div>
                {classDataBundle?.preparedDate && (
                  <span className="text-xs text-gray-400">{classDataBundle.preparedDate}</span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs bg-gray-50 p-4 rounded border border-gray-200">
                <div>
                  <span className="text-gray-400 font-semibold uppercase text-[10px] block">Student Name</span>
                  <span className="font-bold text-gray-900">{activeFullName}</span>
                </div>
                <div>
                  <span className="text-gray-400 font-semibold uppercase text-[10px] block">Class / Grade</span>
                  <span className="font-medium text-gray-800">
                    {convDataBundle?.gradeDisplay || classDataBundle?.activeClassName}
                  </span>
                </div>
                <div>
                  <span className="text-gray-400 font-semibold uppercase text-[10px] block">Homeroom Teacher</span>
                  <span className="font-medium text-gray-800">
                    {(classDataBundle?.homeroomTeachers || []).join(' & ') || '-'}
                  </span>
                </div>
              </div>

              <div className="border border-gray-300 rounded overflow-hidden">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-300 text-gray-600 font-bold">
                      <th className="w-10 text-center py-2.5 px-2">No</th>
                      <th className="text-left py-2.5 px-3">Subject</th>
                      {semNum === 1 ? (
                        <>
                          <th className="w-32 text-center py-2.5 px-2">PYP Level</th>
                          <th className="w-28 text-center py-2.5 px-2">Score (70–100)</th>
                        </>
                      ) : (
                        <>
                          <th className="text-center py-2.5 px-2">Sem 1 Level</th>
                          <th className="text-center py-2.5 px-2">Sem 1 Score</th>
                          <th className="text-center py-2.5 px-2">Sem 2 Level</th>
                          <th className="text-center py-2.5 px-2">Sem 2 Score</th>
                          <th className="text-center py-2.5 px-2">Final Level</th>
                          <th className="text-center py-2.5 px-2">Final Score</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {conversionRows.length === 0 ? (
                      <tr>
                        <td colSpan={semNum === 1 ? 4 : 8} className="text-center py-8 text-gray-400">
                          No conversion subjects assigned to this class.
                        </td>
                      </tr>
                    ) : (
                      conversionRows.map((r, idx) => (
                        <tr key={r.id}>
                          <td className="text-center py-2.5 text-gray-500">{idx + 1}</td>
                          <td className="px-3 py-2.5 font-medium text-gray-900">{r.name}</td>
                          {semNum === 1 ? (
                            <>
                              <td className="text-center py-2.5">
                                <RatingPill rating={r.s1Level} />
                              </td>
                              <td className="text-center py-2.5 font-bold text-gray-900 tabular-nums">
                                {r.s1Conv ?? '-'}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="text-center py-2.5"><RatingPill rating={r.s1Level} /></td>
                              <td className="text-center py-2.5 tabular-nums">{r.s1Conv ?? '-'}</td>
                              <td className="text-center py-2.5"><RatingPill rating={r.s2Level} /></td>
                              <td className="text-center py-2.5 tabular-nums">{r.s2Conv ?? '-'}</td>
                              <td className="text-center py-2.5"><RatingPill rating={r.finalLevel} /></td>
                              <td className="text-center py-2.5 font-bold text-gray-900 tabular-nums">
                                {r.finalConv ?? '-'}
                              </td>
                            </>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Conversion Report Signature Block */}
              {(() => {
                const htEntries =
                  convDataBundle?.homeroomTeacherEntries?.length > 0
                    ? convDataBundle.homeroomTeacherEntries
                    : (classDataBundle?.homeroomTeachers || []).map((name, idx) => ({
                        name,
                        signatureUrl:
                          idx === 0 ? convDataBundle?.homeroomTeacherSignatureUrl || null : null,
                      }))
                const primaryHt = htEntries[0] || null
                const homeroomDisplayNames = primaryHt?.name
                  ? [formatSignatureName(primaryHt.name, 3)].filter(Boolean)
                  : []
                const principalDisplayName = formatSignatureName(classDataBundle?.principalName || '', 3)
                const signerCols = [
                  { key: 'parent', names: [], placeholder: '....................', role: 'Parent', signatureUrl: null },
                  {
                    key: 'ht_0',
                    names: homeroomDisplayNames,
                    placeholder: '....................',
                    role: 'Homeroom Teacher',
                    signatureUrl: primaryHt?.signatureUrl || null,
                  },
                  {
                    key: 'principal',
                    names: principalDisplayName ? [principalDisplayName] : [],
                    placeholder: '',
                    role: classDataBundle?.principalTitle || 'PYP Principal',
                    signatureUrl: classDataBundle?.signatureUrl || null,
                    stampUrl: classDataBundle?.stampUrl || null,
                  },
                ]
                return (
                  <div className="pt-4 space-y-5 text-center text-xs text-gray-900">
                    {classDataBundle?.preparedDate && (
                      <p className="text-gray-700">Surabaya, {classDataBundle.preparedDate}</p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                      {signerCols.map((col) => (
                        <div key={col.key} className="flex flex-col items-center justify-end gap-1.5 min-w-0">
                          <div className="h-14 flex items-end justify-center relative w-full">
                            {col.signatureUrl && (
                              <img
                                src={col.signatureUrl}
                                alt={`${col.role} Signature`}
                                className="max-h-14 max-w-full object-contain"
                              />
                            )}
                            {col.stampUrl && (
                              <img
                                src={col.stampUrl}
                                alt="School Stamp"
                                className="max-h-14 w-auto object-contain ml-2 opacity-90"
                              />
                            )}
                          </div>
                          <div className="font-bold text-gray-900 leading-tight break-words px-1 min-h-[2.5rem] flex flex-col justify-end items-center">
                            {col.names.length > 0 ? (
                              col.names.map((n, nIdx) => (
                                <span key={nIdx} className="block">
                                  {n}
                                </span>
                              ))
                            ) : (
                              <span className="font-normal">{col.placeholder}</span>
                            )}
                          </div>
                          <p className="text-[11px] font-semibold text-gray-600">{col.role}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })()}
            </div>
          ) : (
            /* IB PYP REPORT PREVIEW */
            <div className="max-w-[820px] mx-auto space-y-6 text-gray-900">
              {/* 1. COVER + ATTENDANCE + MESSAGE */}
              {showSection('cover') && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-6">
                  <div className="flex items-center justify-between gap-4 border-b border-gray-200 pb-4">
                    <div className="flex items-center gap-3.5">
                      <img src="/images/login-logo.png" alt="School Logo" className="h-14 w-auto object-contain" />
                      <div>
                        <h2 className="text-lg font-bold" style={{ color: '#1E3A5F' }}>
                          IB Primary Years Programme Report
                        </h2>
                        <p className="text-xs text-gray-600">
                          Chung Chung Christian School · {classDataBundle?.yearName} · Semester {semNum}
                        </p>
                      </div>
                    </div>
                    {classDataBundle?.preparedDate && (
                      <span className="text-xs text-gray-400">{classDataBundle.preparedDate}</span>
                    )}
                  </div>

                  <div>
                    <h1 className="text-2xl font-bold text-gray-900">{activeFullName}</h1>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 pt-3 border-t border-gray-100 text-xs">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                          Class / Grade
                        </span>
                        <span className="font-medium text-gray-800">
                          {classDataBundle?.activeClassName}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                          Homeroom Teacher(s)
                        </span>
                        <span className="font-medium text-gray-800">
                          {(classDataBundle?.homeroomTeachers || []).join(' & ') || '-'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Attendance Summary (4 PYP badges) */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                      Attendance Summary
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { label: 'Absent', val: att.absent ?? 0, bg: '#FEE2E2', fg: '#B91C1C' },
                        { label: 'Present', val: att.present ?? 0, bg: '#DCFCE7', fg: '#15803D' },
                        { label: 'Late', val: att.late ?? 0, bg: '#FFEDD5', fg: '#C2410C' },
                        { label: 'Excused', val: att.excused ?? 0, bg: '#DBEAFE', fg: '#1D4ED8' },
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
                  </div>

                  {/* Principal Message */}
                  {classDataBundle?.reportGreeting && (
                    <div className="space-y-2 text-xs leading-relaxed text-gray-800 pt-2 border-t border-gray-100 text-justify whitespace-pre-line">
                      {classDataBundle.reportGreeting.replace(
                        /\{semester\}/g,
                        `Semester ${semNum}`
                      )}
                    </div>
                  )}

                  {(classDataBundle?.principalName || classDataBundle?.signatureUrl) && (
                    <div className="pt-1 space-y-1.5">
                      {classDataBundle.signatureUrl && (
                        <img
                          src={classDataBundle.signatureUrl}
                          alt="Principal Signature"
                          className="h-10 w-auto object-contain"
                        />
                      )}
                      {classDataBundle.principalName && (
                        <p className="text-xs font-bold text-gray-900">
                          {classDataBundle.principalName}
                        </p>
                      )}
                      {classDataBundle.principalTitle && (
                        <p className="text-[11px] text-gray-500">
                          {classDataBundle.principalTitle}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 2. PROGRAMME OF INQUIRY (POI) */}
              {showSection('poi') && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-4">
                  <div className="border-b border-gray-200 pb-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                      Transdisciplinary Themes
                    </p>
                    <h2 className="text-base font-bold text-gray-900">Programme of Inquiry</h2>
                  </div>

                  {(classDataBundle?.classUnits || []).length === 0 ? (
                    <p className="text-xs text-gray-400">No units recorded for this semester.</p>
                  ) : (
                    <div className="space-y-4">
                      {classDataBundle.classUnits.map((unit) => {
                        const rawRating =
                          classDataBundle.unitAssessmentsMap?.[
                            `${activeStudent.user_id}_${unit.id}`
                          ]?.rating || ''
                        const lois = classDataBundle.unitLoiMap?.[unit.id] || []
                        const kcs = classDataBundle.unitKcMap?.[unit.id] || []
                        return (
                          <div
                            key={unit.id}
                            className="border border-gray-200 rounded p-4 space-y-2.5 bg-gray-50/40"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
                                  {unit.theme || 'Transdisciplinary Theme'}
                                </p>
                                <h3 className="text-sm font-bold text-gray-900">
                                  {unit.title || 'Unit of Inquiry'}
                                </h3>
                              </div>
                              <RatingPill rating={rawRating} />
                            </div>
                            {unit.central_idea && (
                              <div className="text-xs text-gray-800">
                                <span className="font-semibold text-gray-600">Central Idea: </span>
                                {unit.central_idea}
                              </div>
                            )}
                            {lois.length > 0 && (
                              <div className="text-xs text-gray-700">
                                <span className="font-semibold text-gray-600 block mb-0.5">
                                  Lines of Inquiry:
                                </span>
                                <ul className="list-disc list-inside space-y-0.5">
                                  {lois.map((l, idx) => (
                                    <li key={idx}>{l}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {kcs.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <span className="text-[11px] font-semibold text-gray-500">
                                  Key Concepts:
                                </span>
                                {kcs.map((k, idx) => (
                                  <span
                                    key={idx}
                                    className="px-2 py-0.5 text-[11px] font-medium rounded bg-white border border-gray-200 text-gray-700"
                                  >
                                    {k.key || k.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 3. APPROACHES TO LEARNING (ATL) */}
              {showSection('atl') && (classDataBundle?.semesterAtlItems || []).length > 0 && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-4">
                  <div className="border-b border-gray-200 pb-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                      Skills Evaluation
                    </p>
                    <h2 className="text-base font-bold text-gray-900">Approaches to Learning</h2>
                  </div>

                  <div className="border border-gray-200 rounded overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold">
                          <th className="text-left px-3 py-2 w-40">Unit</th>
                          <th className="text-left px-3 py-2">ATL Skill</th>
                          <th className="text-center px-3 py-2 w-44">Rating</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200">
                        {classDataBundle.semesterAtlItems.map((item, idx) => {
                          const assess =
                            classDataBundle.atlAssessmentsMap?.[
                              `${activeStudent.user_id}_${item.unitId}_${item.atlId}`
                            ]
                          return (
                            <tr key={`${item.unitId}_${item.atlId}_${idx}`}>
                              <td className="px-3 py-2 font-medium text-gray-700 align-top">
                                {item.unitTitle}
                              </td>
                              <td className="px-3 py-2">
                                <p className="font-semibold text-gray-900">{item.atlName}</p>
                                {item.keterangan && (
                                  <p className="text-[11px] text-gray-500 mt-0.5">
                                    {item.keterangan}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2 text-center align-top">
                                <RatingPill rating={assess?.rating || ''} />
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 4. SUBJECTS STRANDS ASSESSMENT */}
              {showSection('subjects') && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-4">
                  <div className="border-b border-gray-200 pb-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                      Academic Areas
                    </p>
                    <h2 className="text-base font-bold text-gray-900">
                      Subjects &amp; Strands Assessment
                    </h2>
                  </div>

                  {studentAssessedSubjects.length === 0 ? (
                    <p className="text-xs text-gray-400">
                      No subject strand ratings recorded for this student yet.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {studentAssessedSubjects.map((sub) => (
                        <div key={sub.id} className="border border-gray-200 rounded overflow-hidden">
                          <div className="bg-gray-50 px-3.5 py-2 border-b border-gray-200 font-bold text-xs text-gray-900">
                            {sub.name}
                          </div>
                          <table className="w-full text-xs border-collapse">
                            <tbody className="divide-y divide-gray-200">
                              {sub.gradedStrands.map((strand) => {
                                const avgObj =
                                  classDataBundle.strandAssessmentsMap?.[
                                    `${activeStudent.user_id}_${sub.id}_${strand.id}`
                                  ]
                                return (
                                  <tr key={strand.id}>
                                    <td className="px-3.5 py-2 text-gray-800">{strand.name}</td>
                                    <td className="px-3.5 py-2 text-right w-44">
                                      <RatingPill rating={avgObj?.rating || ''} />
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 5. TEACHER'S COMMENT */}
              {showSection('comment') && commentText && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-3">
                  <div className="border-b border-gray-200 pb-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                      Homeroom Holistic Feedback
                    </p>
                    <h2 className="text-base font-bold text-gray-900">Teacher&apos;s Comment</h2>
                  </div>
                  <p className="text-xs sm:text-[13px] leading-relaxed text-gray-800 whitespace-pre-wrap text-justify">
                    {commentText}
                  </p>
                </div>
              )}

              {/* 6. HEALTH REPORT */}
              {showSection('health') && healthData && (
                <div className="bg-white rounded border border-gray-200 p-6 sm:p-10 space-y-4">
                  <div className="border-b border-gray-200 pb-3 flex items-center justify-between">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                        Student Health Record
                      </p>
                      <h2 className="text-base font-bold text-gray-900">PYP Health Report Card</h2>
                    </div>
                    {classDataBundle?.nurseName && (
                      <span className="text-xs text-gray-500">
                        Nurse: {classDataBundle.nurseName}
                      </span>
                    )}
                  </div>

                  {healthData.allergy && (
                    <div className="p-3 rounded bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <span className="font-bold">Allergy: </span>
                      {healthData.allergy}
                    </div>
                  )}

                  {healthData.physicalChecks?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-gray-700">Physical Check</p>
                      <div className="border border-gray-200 rounded overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-blue-50 text-blue-900 font-bold border-b border-gray-200">
                              <th className="px-3 py-1.5 text-left">Month</th>
                              {!isNursery && semNum === 1 && <th className="px-3 py-1.5">Eye</th>}
                              <th className="px-3 py-1.5">Ear</th>
                              {isNursery && semNum === 1 && (
                                <>
                                  <th className="px-3 py-1.5">Hair</th>
                                  <th className="px-3 py-1.5">Nails</th>
                                </>
                              )}
                              {semNum === 1 && <th className="px-3 py-1.5">Dental</th>}
                              {!isNursery && semNum === 1 && <th className="px-3 py-1.5">Blood Pressure</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 text-center">
                            {healthData.physicalChecks.map((r, i) => (
                              <tr key={r.id || i}>
                                <td className="px-3 py-1.5 text-left font-medium text-gray-800">{r.month || '-'}</td>
                                {!isNursery && semNum === 1 && <td className="px-3 py-1.5">{r.eye || '-'}</td>}
                                <td className="px-3 py-1.5">{r.ear || '-'}</td>
                                {isNursery && semNum === 1 && (
                                  <>
                                    <td className="px-3 py-1.5">{r.hair || '-'}</td>
                                    <td className="px-3 py-1.5">{r.nails || '-'}</td>
                                  </>
                                )}
                                {semNum === 1 && <td className="px-3 py-1.5">{r.dental || '-'}</td>}
                                {!isNursery && semNum === 1 && (
                                  <td className="px-3 py-1.5">{r.blood_pressure || '-'}</td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {healthData.growthRecords?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-gray-700">Growth Development</p>
                      <div className="border border-gray-200 rounded overflow-hidden">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-blue-50 text-blue-900 font-bold border-b border-gray-200">
                              <th className="px-3 py-1.5 text-left">Month</th>
                              <th className="px-3 py-1.5 text-center">Weight (kg)</th>
                              <th className="px-3 py-1.5 text-center">Height (cm)</th>
                              {isNursery && <th className="px-3 py-1.5 text-center">HC (cm)</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200">
                            {healthData.growthRecords.map((r, i) => (
                              <tr key={r.id || i}>
                                <td className="px-3 py-1.5 font-medium text-gray-800">{r.month || '-'}</td>
                                <td className="px-3 py-1.5 text-center">{r.weight != null ? r.weight : '-'}</td>
                                <td className="px-3 py-1.5 text-center">{r.height != null ? r.height : '-'}</td>
                                {isNursery && (
                                  <td className="px-3 py-1.5 text-center">
                                    {r.head_circumference != null ? r.head_circumference : (r.hc != null ? r.hc : '-')}
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {healthData.notes && (
                    <div className="p-3 rounded bg-gray-50 border border-gray-200 text-xs text-gray-800 whitespace-pre-wrap">
                      <span className="font-bold block mb-1">Nurse Notes</span>
                      {healthData.notes}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
