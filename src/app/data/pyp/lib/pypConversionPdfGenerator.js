import { jsPDF } from 'jspdf'
import JSZip from 'jszip'
import autoTable from 'jspdf-autotable'
import { supabase } from '@/lib/supabase'
import { fetchAllRows, PYP_RATING_SCORES } from '@/lib/utils'
import { loadImgBase64, yieldToMain, sanitizePdfText } from './pypPdfGenerator'

const GRADE_WORDS_ID = {
  1: 'Satu',
  2: 'Dua',
  3: 'Tiga',
  4: 'Empat',
  5: 'Lima',
  6: 'Enam'
}

/**
 * Extract elementary grade number (1..6) from class name such as "E1 Compassion" -> 1.
 */
function extractElementaryGradeNum(className) {
  const m = String(className || '').trim().match(/^E([1-6])\b/i)
  return m ? parseInt(m[1], 10) : null
}

/**
 * Format Indonesian semester / grade label like "1 (Satu)".
 */
function formatNumberWithWordId(num) {
  const n = parseInt(num, 10)
  if (!n || !GRADE_WORDS_ID[n]) return String(num || '-')
  return `${n} (${GRADE_WORDS_ID[n]})`
}

/**
 * Format YYYY-MM-DD into Indonesian date string e.g. "25 Desember 2026".
 */
function formatIndonesianDate(isoDate) {
  if (!isoDate) return '-'
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`)
  if (isNaN(d.getTime())) return String(isoDate)
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
}

/**
 * Compute DIKNAS 70-100 conversion score from an array of PYP rating labels.
 * Formula: ROUND(70 + (meanScore - 1) * 10), ignoring N/A / empty ratings.
 * Equivalent to Excel: ROUND(70 + ((sum - N) * 30 / (3 * N))).
 */
export function computePypConversionScore(ratings = []) {
  const scores = []
  for (const r of ratings) {
    const score = PYP_RATING_SCORES[r]
    if (score !== undefined) scores.push(score)
  }
  if (scores.length === 0) return null
  const mean = scores.reduce((acc, s) => acc + s, 0) / scores.length
  return Math.round(70 + (mean - 1) * 10)
}

function detectImgFmt(dataUri) {
  if (!dataUri || typeof dataUri !== 'string') return 'PNG'
  return dataUri.includes('image/jpeg') || dataUri.includes('image/jpg') ? 'JPEG' : 'PNG'
}

/**
 * Draw consistent CCS stationery header and footer on the current page.
 */
function drawConversionHeaderAndFooter(doc, {
  logoBase64 = null,
  ibLogoBase64 = null,
  footerLabel = '',
  topBandH = 22
}) {
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()

  // Top navy & gold stationery bar
  doc.setFillColor(23, 50, 94) // #17325E
  doc.rect(0, 0, pw, topBandH, 'F')
  doc.setFillColor(208, 162, 62) // Gold diagonal/bottom accent
  doc.rect(0, topBandH, pw, 1.4, 'F')

  if (logoBase64) {
    try {
      const lH = 14
      const props = doc.getImageProperties(logoBase64)
      const lW = (props.width / props.height) * lH
      doc.addImage(logoBase64, 'PNG', 12, (topBandH - lH) / 2, lW, lH)

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10.5)
      doc.setTextColor(255, 255, 255)
      doc.text('CHUNG CHUNG', 12 + lW + 3.5, 9.8)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.2)
      doc.setTextColor(229, 231, 235)
      doc.text('CHRISTIAN SCHOOL', 12 + lW + 3.5, 14.8)
    } catch (_) {}
  } else {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(255, 255, 255)
    doc.text('CHUNG CHUNG CHRISTIAN SCHOOL', 14, 13)
  }

  if (ibLogoBase64) {
    try {
      const ibH = 10
      const props = doc.getImageProperties(ibLogoBase64)
      const ibW = (props.width / props.height) * ibH
      doc.setFillColor(255, 255, 255)
      doc.roundedRect(pw - 12 - ibW - 2, (topBandH - ibH) / 2 - 1, ibW + 4, ibH + 2, 1.5, 1.5, 'F')
      doc.addImage(ibLogoBase64, 'JPEG', pw - 12 - ibW, (topBandH - ibH) / 2, ibW, ibH)
    } catch (_) {}
  }

  // Bottom contact footer
  const bottomBarH = 11
  const footerLineY = ph - bottomBarH - 5
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8)
  doc.setTextColor(55, 65, 81)
  if (footerLabel) {
    doc.text(sanitizePdfText(footerLabel), pw - 14, footerLineY, { align: 'right' })
  }

  doc.setFillColor(23, 50, 94)
  doc.rect(0, ph - bottomBarH, pw, bottomBarH, 'F')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(243, 244, 246)
  doc.text(
    'admin@ccs.sch.id   |   +62 81 2165 11168   |   www.ccs.sch.id   |   Raya Gunung Anyar Sawah No.18, Surabaya',
    pw / 2,
    ph - bottomBarH + 6.8,
    { align: 'center' }
  )
}

/**
 * Renders the complete SD Conversion Report ("EVALUASI BELAJAR AKHIR SEMESTER") for a single student.
 */
function buildStudentConversionPdfDoc({
  student,
  gradeDisplay,
  gradeNumber,
  semester,
  yearName,
  homeroomTeachers,
  preparedDateId,
  principalName,
  signatureBase64,
  stampBase64,
  logoBase64,
  ibLogoBase64,
  subjectRows,
  attendance,
  conversionComment,
  paperSize
}) {
  const doc = new jsPDF('portrait', 'mm', paperSize || 'a4')
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  const ml = 18
  const mr = 18
  const cw = pw - ml - mr

  const fullName = `${student.user_nama_depan || ''} ${student.user_nama_belakang || ''}`.trim() || 'Student'
  const nisnText = student.nisn ? String(student.nisn) : '-'
  const semText = formatNumberWithWordId(semester)
  const kelasLabel = gradeNumber ? `Kelas ${gradeNumber}` : gradeDisplay
  const footerLabel = `Rapor Tahun Ajaran ${yearName || '-'} - ${kelasLabel} - Semester ${semester} - ${fullName}`

  const headerFooterOpts = { logoBase64, ibLogoBase64, footerLabel }

  // ── PAGE 1: Cover / Pengantar Evaluasi Belajar ─────────────────────────────
  drawConversionHeaderAndFooter(doc, headerFooterOpts)

  let y = 38
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.setTextColor(17, 24, 39)
  doc.text('EVALUASI BELAJAR AKHIR SEMESTER', pw / 2, y, { align: 'center' })

  y += 12
  doc.setFontSize(10.5)

  const leftMeta = [
    ['Nama Murid', ':', sanitizePdfText(fullName)],
    ['NISN', ':', sanitizePdfText(nisnText)]
  ]
  const rightMeta = [
    ['Kelas', ':', sanitizePdfText(gradeDisplay)],
    ['Semester', ':', sanitizePdfText(semText)]
  ]

  leftMeta.forEach(([label, sep, val], idx) => {
    const ry = y + idx * 7
    doc.setFont('helvetica', 'normal')
    doc.text(label, ml, ry)
    doc.text(sep, ml + 28, ry)
    doc.text(val, ml + 32, ry)
  })

  const rightX = ml + cw * 0.56
  rightMeta.forEach(([label, sep, val], idx) => {
    const ry = y + idx * 7
    doc.setFont('helvetica', 'normal')
    doc.text(label, rightX, ry)
    doc.text(sep, rightX + 24, ry)
    doc.text(val, rightX + 28, ry)
  })

  y += 20
  const schoolMeta = [
    ['Sekolah', ':', 'SD Chung Chung Christian School'],
    ['Alamat', ':', 'Jl. Raya Gn. Anyar Sawah No.18, Surabaya'],
    ['Tahun Ajaran', ':', sanitizePdfText(yearName || '-')]
  ]
  schoolMeta.forEach(([label, sep, val], idx) => {
    const ry = y + idx * 7
    doc.setFont('helvetica', 'normal')
    doc.text(label, ml, ry)
    doc.text(sep, ml + 28, ry)
    doc.text(val, ml + 32, ry)
  })

  y += 28
  const semNumStr = String(semester) === '2' ? '2' : '1'
  const semWordLower = semNumStr === '2' ? 'kedua' : 'pertama'
  const para1 = `Dengan penuh sukacita, kami menyampaikan Laporan Hasil Belajar Semester ${semNumStr} Tahun Ajaran ini. Laporan ini merupakan gambaran perkembangan dan pencapaian putra/putri Bapak/Ibu selama proses pembelajaran di semester ${semWordLower}, yang telah dikonversikan ke dalam skala nilai 0–100 untuk setiap mata pelajaran.`
  const para2 = 'Kami berharap laporan ini dapat menjadi sarana bagi sekolah dan orang tua untuk bersama-sama memahami perkembangan siswa serta mendukung proses belajar mereka. Mari terus bekerja sama dalam menciptakan lingkungan yang mendorong setiap siswa untuk bertumbuh, berkembang, dan mencapai potensi terbaiknya.'

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10.5)
  doc.setTextColor(17, 24, 39)
  const p1Lines = doc.splitTextToSize(sanitizePdfText(para1), cw)
  doc.text(p1Lines, ml, y, { lineHeightFactor: 1.55 })
  y += p1Lines.length * 6.2 + 6

  const p2Lines = doc.splitTextToSize(sanitizePdfText(para2), cw)
  doc.text(p2Lines, ml, y, { lineHeightFactor: 1.55 })

  // Principal Signature Block (Bottom Right of Page 1)
  const sigBlockY = Math.max(y + p2Lines.length * 6.2 + 24, ph - 82)
  const sigRightX = pw - mr
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10.5)
  doc.setTextColor(17, 24, 39)
  doc.text(sanitizePdfText(`Surabaya, ${preparedDateId || '-'}`), sigRightX, sigBlockY, { align: 'right' })

  if (stampBase64) {
    try {
      const sW = 28
      const props = doc.getImageProperties(stampBase64)
      const sH = (props.height / props.width) * sW
      doc.addImage(stampBase64, detectImgFmt(stampBase64), sigRightX - 54, sigBlockY + 2, sW, sH)
    } catch (_) {}
  }

  if (signatureBase64) {
    try {
      const sigH = 17
      const props = doc.getImageProperties(signatureBase64)
      const sigW = (props.width / props.height) * sigH
      doc.addImage(signatureBase64, detectImgFmt(signatureBase64), sigRightX - sigW - 2, sigBlockY + 4, sigW, sigH)
    } catch (_) {}
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.text(sanitizePdfText(principalName || 'Kepala Sekolah'), sigRightX, sigBlockY + 26, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.text('Kepala Sekolah', sigRightX, sigBlockY + 32, { align: 'right' })

  // ── PAGE 2+: Subjects Table (Nilai Akhir 0-100 & Capaian Kompetensi) ──────
  doc.addPage()

  const tableBody = subjectRows.length > 0
    ? subjectRows.map((row, idx) => [
        `${idx + 1}.`,
        sanitizePdfText(row.name),
        row.score !== null && row.score !== undefined ? String(row.score) : '-',
        sanitizePdfText(row.competency || '')
      ])
    : [['1.', 'Belum ada mata pelajaran conversion yang terkonfigurasi.', '-', '']]

  autoTable(doc, {
    startY: 32,
    head: [[
      { content: 'No', styles: { halign: 'center', valign: 'middle' } },
      { content: 'Mata Pelajaran', styles: { halign: 'center', valign: 'middle' } },
      { content: 'Nilai Akhir', styles: { halign: 'center', valign: 'middle' } },
      { content: 'Capaian Kompetensi', styles: { halign: 'center', valign: 'middle' } }
    ]],
    body: tableBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9.5,
      textColor: [17, 24, 39],
      lineColor: [31, 41, 55],
      lineWidth: 0.3,
      cellPadding: { top: 3.5, right: 3, bottom: 3.5, left: 3 },
      fillColor: [255, 255, 255],
      valign: 'middle',
      minCellHeight: 11
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [17, 24, 39],
      fontStyle: 'bold',
      fontSize: 10,
      lineColor: [31, 41, 55],
      lineWidth: 0.35,
      minCellHeight: 10
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      1: { cellWidth: 44, halign: 'left' },
      2: { cellWidth: 24, halign: 'center' },
      3: { cellWidth: cw - 80, halign: 'left' }
    },
    margin: { top: 32, bottom: 26, left: ml, right: mr },
    didDrawPage: () => {
      drawConversionHeaderAndFooter(doc, headerFooterOpts)
    }
  })

  // ── Attendance & Catatan Wali Kelas Section below table ───────────────────
  const absW = 54
  const noteX = ml + absW + 10
  const noteW = cw - absW - 10
  const noteHeaderH = 8
  const commentStr = sanitizePdfText(conversionComment || '').trim()
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  const commentLines = commentStr ? doc.splitTextToSize(commentStr, noteW - 8) : []
  const commentContentH = Math.max(24, commentLines.length * 4.8 + 8)
  const teacherFooterH = 14
  const totalNoteH = noteHeaderH + commentContentH + teacherFooterH

  let bottomY = (doc.lastAutoTable?.finalY || 120) + 12
  if (bottomY + Math.max(36, totalNoteH) > ph - 22) {
    doc.addPage()
    drawConversionHeaderAndFooter(doc, headerFooterOpts)
    bottomY = 34
  }

  // Left box: Absensi
  autoTable(doc, {
    startY: bottomY,
    head: [[
      { content: 'Absensi', colSpan: 3, styles: { halign: 'center', fontStyle: 'bold' } }
    ]],
    body: [
      ['Absen', String(attendance?.absent ?? 0), 'hari'],
      ['Hadir', String(attendance?.present ?? 0), 'hari'],
      ['Terlambat', String(attendance?.late ?? 0), 'hari']
    ],
    theme: 'grid',
    tableWidth: absW,
    margin: { left: ml },
    styles: {
      fontSize: 9.5,
      textColor: [17, 24, 39],
      lineColor: [31, 41, 55],
      lineWidth: 0.3,
      cellPadding: { top: 2.2, right: 2.5, bottom: 2.2, left: 2.5 },
      fillColor: [255, 255, 255]
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [17, 24, 39],
      fontSize: 9.5,
      lineColor: [31, 41, 55],
      lineWidth: 0.35
    },
    columnStyles: {
      0: { cellWidth: 26, halign: 'left' },
      1: { cellWidth: 13, halign: 'center' },
      2: { cellWidth: 15, halign: 'left' }
    }
  })

  // Right box: Catatan Wali Kelas (Indonesian)
  doc.setDrawColor(31, 41, 55)
  doc.setLineWidth(0.3)
  doc.rect(noteX, bottomY, noteW, noteHeaderH)
  doc.rect(noteX, bottomY + noteHeaderH, noteW, commentContentH + teacherFooterH)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  doc.setTextColor(17, 24, 39)
  doc.text('Catatan Wali Kelas', noteX + noteW / 2, bottomY + 5.3, { align: 'center' })

  if (commentLines.length > 0) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.text(commentLines, noteX + 4, bottomY + noteHeaderH + 6, { lineHeightFactor: 1.4 })
  }

  const waliLabel = gradeNumber ? `Wali Kelas ${gradeNumber}` : `Wali Kelas ${gradeDisplay}`
  const teacherNames = sanitizePdfText((homeroomTeachers || []).join(' / ') || 'Wali Kelas')
  const teacherY = bottomY + noteHeaderH + commentContentH + 4
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text(teacherNames, noteX + noteW / 2, teacherY, { align: 'center' })
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(9)
  doc.text(waliLabel, noteX + noteW / 2, teacherY + 5, { align: 'center' })

  return doc
}

/**
 * Shared loader for PYP Elementary (SD) conversion datasets (class, students,
 * active units per semester, conversion subjects, allowed strands, and assessments).
 */
export async function fetchPypConversionBaseData({
  classId,
  className,
  yearId,
  yearName = '',
  semesters = [1],
  targetStudentId = null,
  includeTeachers = false
}) {
  const uniqueSemesters = [...new Set(semesters.map(s => Number(s)).filter(Boolean))]

  // 1. Class & optional homeroom teachers
  let classData = null
  const resClass = await supabase
    .from('kelas')
    .select('kelas_id, kelas_nama, kelas_user_id, kelas_user_id_2, kelas_unit_id, kelas_year_id, is_nursery')
    .eq('kelas_id', Number(classId))
    .single()

  if (resClass.error && resClass.error.message?.includes('kelas_user_id_2')) {
    const resFb = await supabase
      .from('kelas')
      .select('kelas_id, kelas_nama, kelas_user_id, kelas_unit_id, kelas_year_id, is_nursery')
      .eq('kelas_id', Number(classId))
      .single()
    classData = resFb.data
  } else {
    classData = resClass.data
  }

  const activeClassName = className || classData?.kelas_nama || 'SD Class'
  const gradeNum = extractElementaryGradeNum(activeClassName)
  const gradeDisplay = gradeNum ? formatNumberWithWordId(gradeNum) : activeClassName

  const homeroomTeachers = []
  if (includeTeachers) {
    const teacherIds = [classData?.kelas_user_id, classData?.kelas_user_id_2].filter(Boolean)
    if (teacherIds.length > 0) {
      const { data: teachersData } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang')
        .in('user_id', teacherIds)
      if (teachersData) {
        teacherIds.forEach(id => {
          const t = teachersData.find(u => u.user_id === id)
          if (t) homeroomTeachers.push(`${t.user_nama_depan || ''} ${t.user_nama_belakang || ''}`.trim())
        })
      }
    }
  }

  // 2. Enrolled students (with graceful fallback if `nisn` column isn't migrated yet)
  const { data: detailSiswaData } = await supabase
    .from('detail_siswa')
    .select('detail_siswa_id, detail_siswa_user_id')
    .eq('detail_siswa_kelas_id', Number(classId))

  let students = []
  if (detailSiswaData && detailSiswaData.length > 0) {
    const userIds = [...new Set(detailSiswaData.map(ds => ds.detail_siswa_user_id).filter(Boolean))]
    if (userIds.length > 0) {
      let { data: usersData, error: uErr } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang, nisn, nik')
        .in('user_id', userIds)
      if (uErr && (uErr.code === '42703' || uErr.message?.includes('nisn'))) {
        const resFb = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, nik')
          .in('user_id', userIds)
        usersData = resFb.data
      }
      if (usersData) {
        const userMap = new Map(usersData.map(u => [u.user_id, u]))
        students = detailSiswaData
          .map(ds => {
            const u = userMap.get(ds.detail_siswa_user_id)
            return {
              user_id: ds.detail_siswa_user_id,
              user_nama_depan: u?.user_nama_depan || 'Unknown',
              user_nama_belakang: u?.user_nama_belakang || '',
              nisn: u?.nisn || null
            }
          })
          .sort((a, b) => {
            const nameA = `${a.user_nama_depan || ''} ${a.user_nama_belakang || ''}`.trim()
            const nameB = `${b.user_nama_depan || ''} ${b.user_nama_belakang || ''}`.trim()
            return nameA.localeCompare(nameB)
          })
      }
    }
  }

  if (targetStudentId && targetStudentId !== 'all') {
    students = students.filter(s => String(s.user_id) === String(targetStudentId))
  }

  const studentUserIds = students.map(s => s.user_id).filter(id => id > 0)

  // 3. Active PYP units for this class (filtered by academic year when recorded on row)
  const { data: unitRowsRaw } = await supabase
    .from('pyp_unit')
    .select('id, title, semester, year_name')
    .eq('kelas_id', Number(classId))
    .or('is_deleted.eq.0,is_deleted.is.null')
    .order('id', { ascending: true })

  const unitRows = (unitRowsRaw || []).filter(u =>
    !yearName || !u.year_name || u.year_name === yearName
  )

  const unitsBySemester = {}
  const activeUnitIdSetBySem = {}
  for (const sem of uniqueSemesters) {
    const semUnits = unitRows.filter(u => Number(u.semester || 1) === sem)
    unitsBySemester[sem] = semUnits
    activeUnitIdSetBySem[sem] = new Set(semUnits.map(u => Number(u.id)))
  }

  // 4. Conversion subjects assigned to this class
  const { data: subjectClassRows } = await supabase
    .from('pyp_subject_class')
    .select('subject_id')
    .eq('kelas_id', Number(classId))

  const assignedSubjectIds = (subjectClassRows || []).map(r => r.subject_id)
  let subjectQuery = supabase
    .from('pyp_subject')
    .select('*')
    .eq('is_active', true)
    .order('order_index', { ascending: true })
    .order('id', { ascending: true })
  if (assignedSubjectIds.length > 0) {
    subjectQuery = subjectQuery.in('id', assignedSubjectIds)
  } else if (yearId) {
    subjectQuery = subjectQuery.eq('year_id', Number(yearId))
  }
  const { data: allClassSubjects } = await subjectQuery

  const hasConversionCol = (allClassSubjects || []).length > 0 && ('include_in_conversion' in allClassSubjects[0])
  const conversionSubjects = (allClassSubjects || []).filter(s =>
    hasConversionCol
      ? s.include_in_conversion !== false
      : !['IT', 'PAUD'].includes(String(s.code || '').toUpperCase())
  )

  // 5. Allowed subject strands + paginated strand assessments across requested semesters
  const convSubjectIds = conversionSubjects.map(s => s.id)
  const allowedStrandIdsBySem = {}
  uniqueSemesters.forEach(sem => { allowedStrandIdsBySem[sem] = new Set() })
  let strandAssessData = []

  if (convSubjectIds.length > 0 && studentUserIds.length > 0) {
    const semFilterValues = [...new Set([...uniqueSemesters.map(String), 'all'])]
    const [strandClassRows, assessRows] = await Promise.all([
      fetchAllRows((from, to) =>
        supabase
          .from('pyp_subject_strand_class')
          .select('strand_id, semester')
          .eq('kelas_id', Number(classId))
          .in('semester', semFilterValues)
          .range(from, to)
      ).catch(() => []),
      fetchAllRows((from, to) =>
        supabase
          .from('pyp_strand_assessment')
          .select('student_id, subject_id, strand_id, semester, unit_id, rating')
          .eq('kelas_id', Number(classId))
          .eq('year_id', Number(yearId))
          .in('semester', uniqueSemesters)
          .in('subject_id', convSubjectIds)
          .in('student_id', studentUserIds)
          .range(from, to)
      )
    ])

    for (const sc of strandClassRows) {
      const scSem = String(sc.semester || 'all')
      for (const sem of uniqueSemesters) {
        if (scSem === 'all' || scSem === String(sem)) {
          allowedStrandIdsBySem[sem].add(Number(sc.strand_id))
        }
      }
    }

    strandAssessData = assessRows.filter(row => {
      const sem = Number(row.semester || 1)
      const allowedStrands = allowedStrandIdsBySem[sem]
      if (allowedStrands && allowedStrands.size > 0 && !allowedStrands.has(Number(row.strand_id))) return false
      const activeUnits = activeUnitIdSetBySem[sem]
      if (activeUnits && activeUnits.size > 0 && row.unit_id && !activeUnits.has(Number(row.unit_id))) return false
      return Boolean(row.rating && row.rating !== 'N/A')
    })
  }

  return {
    classData,
    activeClassName,
    gradeNum,
    gradeDisplay,
    homeroomTeachers,
    students,
    studentUserIds,
    unitsBySemester,
    conversionSubjects,
    strandAssessData
  }
}

/**
 * Generates PYP SD Conversion Report PDF (single student preview) or ZIP (all students in class).
 */
export const generatePypConversionReportPDF = async ({
  classId,
  className,
  yearId,
  yearName,
  semester = '1',
  paperSize = 'a4',
  targetStudentId = null,
  onLoading = () => {},
  onProgress = () => {},
  onError = () => {}
}) => {
  try {
    onLoading(true)
    onProgress(0, 1, 'Memuat data kelas & siswa...')

    const semNum = parseInt(semester, 10) || 1
    const {
      classData,
      activeClassName,
      gradeNum,
      gradeDisplay,
      homeroomTeachers,
      students,
      studentUserIds,
      conversionSubjects,
      strandAssessData
    } = await fetchPypConversionBaseData({
      classId,
      className,
      yearId,
      yearName,
      semesters: [semNum],
      targetStudentId,
      includeTeachers: true
    })

    if (students.length === 0) {
      alert('Tidak ada siswa terdaftar pada kelas ini untuk dicetak.')
      return
    }

    // Mentor comments (Indonesian conversion_comment_text + attendance)
    const attendanceMap = {}
    const conversionCommentMap = {}
    if (studentUserIds.length > 0) {
      let { data: mentorComments, error: mcErr } = await supabase
        .from('mentor_comment')
        .select('student_user_id, conversion_comment_text, absent, present, late')
        .eq('kelas_id', Number(classId))
        .eq('semester', Number(semester))
        .in('student_user_id', studentUserIds)

      if (mcErr && (mcErr.code === '42703' || mcErr.message?.includes('conversion_comment_text'))) {
        const resFb = await supabase
          .from('mentor_comment')
          .select('student_user_id, absent, present, late')
          .eq('kelas_id', Number(classId))
          .eq('semester', Number(semester))
          .in('student_user_id', studentUserIds)
        mentorComments = resFb.data
      }

      for (const mc of (mentorComments || [])) {
        attendanceMap[mc.student_user_id] = {
          absent: mc.absent ?? 0,
          present: mc.present ?? 0,
          late: mc.late ?? 0
        }
        if (mc.conversion_comment_text && mc.conversion_comment_text.trim() !== '') {
          conversionCommentMap[mc.student_user_id] = mc.conversion_comment_text.trim()
        }
      }
    }

    // Report Settings (principal, report date, signature, stamp)
    let principalName = 'Christin Anggraeni'
    let preparedDateId = '-'
    let signatureUrl = null
    let stampUrl = null
    try {
      const unitIdToUse = classData?.kelas_unit_id || 1
      let rs = null
      if (yearId) {
        const { data } = await supabase
          .from('report_settings')
          .select('principal_name, report_date_s1, report_date_s2, signature_principal_url, stamp_url')
          .eq('unit_id', unitIdToUse)
          .eq('year_id', Number(yearId))
          .limit(1)
        if (data?.length) rs = data[0]
      }
      if (!rs) {
        const { data } = await supabase
          .from('report_settings')
          .select('principal_name, report_date_s1, report_date_s2, signature_principal_url, stamp_url')
          .eq('unit_id', unitIdToUse)
          .order('id', { ascending: false })
          .limit(1)
        if (data?.length) rs = data[0]
      }
      if (rs) {
        if (rs.principal_name?.trim()) principalName = rs.principal_name.trim()
        if (rs.signature_principal_url?.trim()) signatureUrl = rs.signature_principal_url.trim()
        if (rs.stamp_url?.trim()) stampUrl = rs.stamp_url.trim()
        const rawDate = String(semester) === '1' ? rs.report_date_s1 : rs.report_date_s2
        if (rawDate) preparedDateId = formatIndonesianDate(rawDate)
      }
    } catch (e) {
      console.warn('Error querying report_settings:', e)
    }

    const ratingsByStudentSubject = {}
    for (const row of strandAssessData) {
      const key = `${row.student_id}_${row.subject_id}`
      if (!ratingsByStudentSubject[key]) ratingsByStudentSubject[key] = []
      ratingsByStudentSubject[key].push(row.rating)
    }

    // 6. Load Logos & Signatures Base64
    const [logoBase64, ibLogoBase64, signatureBase64, stampBase64] = await Promise.all([
      loadImgBase64('/images/login-logo.png'),
      loadImgBase64('/images/ib-pyp-logo.jpg'),
      signatureUrl ? loadImgBase64(signatureUrl) : null,
      stampUrl ? loadImgBase64(stampUrl) : null
    ])

    const buildDocForStudent = (st) => {
      const subjectRows = conversionSubjects.map(subj => ({
        id: subj.id,
        name: subj.name,
        score: computePypConversionScore(ratingsByStudentSubject[`${st.user_id}_${subj.id}`] || []),
        competency: '' // Intentionally left blank per admin configuration
      }))

      return buildStudentConversionPdfDoc({
        student: st,
        gradeDisplay,
        gradeNumber: gradeNum,
        semester,
        yearName,
        homeroomTeachers,
        preparedDateId,
        principalName,
        signatureBase64,
        stampBase64,
        logoBase64,
        ibLogoBase64,
        subjectRows,
        attendance: attendanceMap[st.user_id] || { absent: 0, present: 0, late: 0 },
        conversionComment: conversionCommentMap[st.user_id] || '',
        paperSize
      })
    }

    // 7. Single PDF preview or Batch ZIP export
    if (students.length === 1) {
      onProgress(1, 1, `Membuat Conversion Report untuk ${students[0].user_nama_depan || 'Student'}...`)
      const doc = buildDocForStudent(students[0])
      const pdfUrl = URL.createObjectURL(doc.output('blob'))
      window.open(pdfUrl, '_blank')
    } else {
      const zip = new JSZip()
      for (let i = 0; i < students.length; i++) {
        const st = students[i]
        const fullName = `${st.user_nama_depan || ''} ${st.user_nama_belakang || ''}`.trim() || `Student-${i + 1}`
        onProgress(i + 1, students.length, `${fullName} (${i + 1}/${students.length})`)
        await yieldToMain(20)

        const doc = buildDocForStudent(st)
        const safeName = fullName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim() || `Student-${i + 1}`
        zip.file(`${safeName}-Conversion.pdf`, doc.output('blob'))
        await yieldToMain(10)
      }

      onProgress(students.length, students.length, 'Membuat arsip ZIP...')
      await yieldToMain(25)
      const zipBlob = await zip.generateAsync(
        { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } },
        (metadata) => {
          if (metadata.percent) {
            onProgress(students.length, students.length, `Membuat ZIP (${Math.round(metadata.percent)}%)...`)
          }
        }
      )
      const zipUrl = URL.createObjectURL(zipBlob)
      const a = document.createElement('a')
      a.href = zipUrl
      const safeClassName = activeClassName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim() || 'SD-Class'
      a.download = `Conversion-Report-SD-${safeClassName}-Semester-${semester}.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(zipUrl)
    }
  } catch (err) {
    console.error('Error generating PYP Conversion Report PDF/ZIP:', err)
    onError(err)
  } finally {
    onLoading(false)
  }
}
