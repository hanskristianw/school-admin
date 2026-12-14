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

const PYP_SCORE_TO_LABEL = {
  1: 'Beginning',
  2: 'Developing',
  3: 'Achieving',
  4: 'Exceeding'
}

/**
 * Extract elementary grade number (1..6) from class name such as "E1 Compassion" -> 1.
 */
function extractElementaryGradeNum(className) {
  const m = String(className || '').trim().match(/^E([1-6])\b/i)
  return m ? parseInt(m[1], 10) : null
}

/**
 * Format Indonesian grade label like "1 (Satu)".
 */
function formatNumberWithWordId(num) {
  const n = parseInt(num, 10)
  if (!n || !GRADE_WORDS_ID[n]) return String(num || '-')
  return `${n} (${GRADE_WORDS_ID[n]})`
}

/**
 * Format YYYY-MM-DD into English date string e.g. "December 25, 2026".
 */
function formatEnglishDate(isoDate) {
  if (!isoDate) return '-'
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`)
  if (isNaN(d.getTime())) return String(isoDate)
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })
}

/**
 * Truncate any full signer name to at most `maxWords` words (default 3) so long names fit cleanly.
 */
export function formatSignatureName(name, maxWords = 3) {
  const cleaned = sanitizePdfText(name || '').trim()
  if (!cleaned) return ''
  const words = cleaned.split(/\s+/).filter(Boolean)
  return words.length > maxWords ? words.slice(0, maxWords).join(' ') : words.join(' ')
}

/**
 * Compute DIKNAS 70-100 conversion score from an array of PYP rating labels.
 * Formula: ROUND(70 + (meanScore - 1) * 10), ignoring N/A / empty ratings.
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

/**
 * Compute overall PYP Level descriptor word ("Beginning", "Developing", "Achieving", "Exceeding")
 * from an array of PYP rating labels by averaging valid ratings and rounding to 1..4.
 */
export function computePypLevelDescriptor(ratings = []) {
  const scores = []
  for (const r of ratings) {
    const score = PYP_RATING_SCORES[r]
    if (score !== undefined) scores.push(score)
  }
  if (scores.length === 0) return '-'
  const mean = scores.reduce((acc, s) => acc + s, 0) / scores.length
  const rounded = Math.min(4, Math.max(1, Math.round(mean)))
  return PYP_SCORE_TO_LABEL[rounded] || '-'
}

/**
 * Invert a 70-100 conversion score back to its nearest PYP Level descriptor word.
 */
export function conversionScoreToPypLevel(convScore) {
  if (convScore === null || convScore === undefined) return '-'
  const num = Number(convScore)
  if (Number.isNaN(num)) return '-'
  const lvl = Math.min(4, Math.max(1, Math.round(1 + (num - 70) / 10)))
  return PYP_SCORE_TO_LABEL[lvl] || '-'
}

function detectImgFmt(dataUri) {
  if (!dataUri || typeof dataUri !== 'string') return 'PNG'
  return dataUri.includes('image/jpeg') || dataUri.includes('image/jpg') ? 'JPEG' : 'PNG'
}

/**
 * Draw centered faint CCS logo watermark behind page content.
 */
function drawWatermark(doc, logoBase64) {
  if (!logoBase64) return
  try {
    const pw = doc.internal.pageSize.getWidth()
    const ph = doc.internal.pageSize.getHeight()
    const props = doc.getImageProperties(logoBase64)
    const wmW = 82
    const wmH = (props.height / props.width) * wmW
    doc.saveGraphicsState()
    if (doc.GState) {
      doc.setGState(new doc.GState({ opacity: 0.04 }))
    }
    doc.addImage(logoBase64, detectImgFmt(logoBase64), (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
    doc.restoreGraphicsState()
  } catch (_) {}
}

/**
 * Draw clean Primary School Report footer (matching MYP DIKNAS layout).
 */
function drawPrimaryFooter(doc, { studentName, ml, mr }) {
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  doc.setDrawColor(209, 213, 219)
  doc.setLineWidth(0.3)
  doc.line(ml, ph - 16, pw - mr, ph - 16)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(31, 41, 55)
  doc.text(sanitizePdfText(studentName), ml, ph - 11)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(156, 163, 175)
  doc.text('Chung Chung Christian School - Primary School Report', ml, ph - 7)
}

/**
 * Draw manual vector checkbox for Academic Status confirmation in Semester 2.
 */
function drawCheckbox(doc, x, y, checked) {
  doc.setDrawColor(0)
  doc.setLineWidth(0.3)
  const sz = 3.5
  doc.rect(x, y - sz + 0.5, sz, sz)
  if (checked) {
    doc.setLineWidth(0.5)
    doc.setDrawColor(0, 0, 0)
    const tx = x + 0.5
    const ty = y - sz + 0.5
    doc.line(tx + 0.4, ty + sz * 0.55, tx + sz * 0.38, ty + sz * 0.85)
    doc.line(tx + sz * 0.38, ty + sz * 0.85, tx + sz - 0.3, ty + sz * 0.15)
    doc.setLineWidth(0.3)
  }
}

/**
 * Renders the 1-page Primary School Report (PYP DIKNAS Conversion) matching the clean CCS format.
 * Semester 1: shows Semester 1 Progression (PYP Level | Conversion) without Academic Status.
 * Semester 2: shows Semester 1 Progression | Semester 2 Progression | Final Grade + Academic Status.
 */
function buildStudentConversionPdfDoc({
  student,
  activeClassName,
  gradeNumber,
  semester,
  yearName,
  homeroomTeachers,
  homeroomTeacherSignatureBase64,
  homeroomTeacherSigners = [],
  preparedDateEn,
  principalName,
  principalTitle,
  signatureBase64,
  stampBase64,
  logoBase64,
  subjectRows,
  paperSize
}) {
  const doc = new jsPDF('portrait', 'mm', paperSize || 'a4')
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  const ml = 18
  const mr = 18
  const mt = 16
  const mb = 24
  const cw = pw - ml - mr

  const semNum = parseInt(semester, 10) === 2 ? 2 : 1
  const fullName = `${student.user_nama_depan || ''} ${student.user_nama_belakang || ''}`.trim() || 'Student'
  const gradeLabel = gradeNumber ? `Grade ${gradeNumber} (${activeClassName})` : activeClassName

  drawWatermark(doc, logoBase64)

  // ── Header: CCS Logo + Primary School Report Title ──
  let py = mt
  let pLogoW = 0
  if (logoBase64) {
    try {
      const logoH = 26
      const imgProps = doc.getImageProperties(logoBase64)
      pLogoW = (imgProps.width / imgProps.height) * logoH
      doc.addImage(logoBase64, detectImgFmt(logoBase64), ml, py, pLogoW, logoH)
    } catch (_) {
      pLogoW = 0
    }
  }

  const ptxStart = ml + (pLogoW > 0 ? pLogoW + 6 : 0)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.setTextColor(55, 65, 81)
  doc.text('Primary School Report', ptxStart, py + 8)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.setTextColor(17, 24, 39)
  doc.text('Chung Chung Christian School', ptxStart, py + 17)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(156, 163, 175)
  doc.text(sanitizePdfText(`Prepared on ${preparedDateEn || '-'}`), ptxStart, py + 24)

  // ── Student Info Block ──
  py += 34
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(17, 24, 39)
  doc.text(sanitizePdfText(fullName), ml, py)

  py += 6
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(107, 114, 128)
  doc.text('Grade', ml, py)
  doc.text('Year Program', ml + 52, py)
  if (semNum === 1) {
    doc.text('Semester', ml + 95, py)
  }

  py += 4.5
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(31, 41, 55)
  doc.text(sanitizePdfText(gradeLabel || '-'), ml, py)
  doc.text(sanitizePdfText(yearName || '-'), ml + 52, py)
  if (semNum === 1) {
    doc.text('Semester 1', ml + 95, py)
  }

  // ── Progression Table ──
  py += 5

  const baseStyles = {
    font: 'helvetica',
    fontSize: 8,
    cellPadding: { top: 2.5, right: 2, bottom: 2.5, left: 2 },
    lineColor: [0, 0, 0],
    lineWidth: 0.2,
    textColor: [0, 0, 0],
    fillColor: [255, 255, 255],
    overflow: 'linebreak',
    valign: 'middle'
  }
  const baseHeadStyles = {
    fillColor: [255, 255, 255],
    textColor: [0, 0, 0],
    fontStyle: 'bold',
    fontSize: 7.5,
    halign: 'center',
    valign: 'middle',
    cellPadding: { top: 2, right: 1.5, bottom: 2, left: 1.5 }
  }

  if (semNum === 1) {
    const s1Body = subjectRows.length > 0
      ? subjectRows.map((row, idx) => [
          String(idx + 1),
          sanitizePdfText(row.name),
          row.s1Level || '-',
          row.s1Conv !== null && row.s1Conv !== undefined ? String(row.s1Conv) : '-'
        ])
      : [['1', 'No conversion subjects configured for this class.', '-', '-']]

    autoTable(doc, {
      startY: py,
      head: [
        [
          { content: 'No', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: 'Subjects', rowSpan: 2, styles: { valign: 'middle' } },
          { content: 'Semester 1 Progression', colSpan: 2, styles: { halign: 'center' } }
        ],
        [
          { content: 'PYP Level', styles: { halign: 'center' } },
          { content: 'Conversion', styles: { halign: 'center' } }
        ]
      ],
      body: s1Body,
      theme: 'grid',
      styles: baseStyles,
      headStyles: baseHeadStyles,
      columnStyles: {
        0: { cellWidth: 12, halign: 'center' },
        1: { cellWidth: cw - 84, halign: 'left' },
        2: { cellWidth: 44, halign: 'center' },
        3: { cellWidth: 28, halign: 'center' }
      },
      margin: { top: mt, bottom: mb, left: ml, right: mr },
      didDrawPage: (data) => {
        if (data.pageNumber > 1) drawWatermark(doc, logoBase64)
        drawPrimaryFooter(doc, { studentName: fullName, ml, mr })
      }
    })
  } else {
    const s2Body = subjectRows.length > 0
      ? subjectRows.map((row, idx) => [
          String(idx + 1),
          sanitizePdfText(row.name),
          row.s1Level || '-',
          row.s1Conv !== null && row.s1Conv !== undefined ? String(row.s1Conv) : '-',
          row.s2Level || '-',
          row.s2Conv !== null && row.s2Conv !== undefined ? String(row.s2Conv) : '-',
          row.finalLevel || '-',
          row.finalConv !== null && row.finalConv !== undefined ? String(row.finalConv) : '-'
        ])
      : [['1', 'No conversion subjects configured for this class.', '-', '-', '-', '-', '-', '-']]

    const colNo = 8
    const colLvl = 23
    const colConv = 18
    const colSubj = cw - colNo - (colLvl + colConv) * 3

    autoTable(doc, {
      startY: py,
      head: [
        [
          { content: 'No', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: 'Subjects', rowSpan: 2, styles: { valign: 'middle' } },
          { content: 'Semester 1\nProgression', colSpan: 2, styles: { halign: 'center' } },
          { content: 'Semester 2\nProgression', colSpan: 2, styles: { halign: 'center' } },
          { content: 'Final Grade', colSpan: 2, styles: { halign: 'center' } }
        ],
        [
          { content: 'PYP\nLevel', styles: { halign: 'center' } },
          { content: 'Conversion', styles: { halign: 'center' } },
          { content: 'PYP\nLevel', styles: { halign: 'center' } },
          { content: 'Conversion', styles: { halign: 'center' } },
          { content: 'PYP\nLevel', styles: { halign: 'center' } },
          { content: 'Conversion', styles: { halign: 'center' } }
        ]
      ],
      body: s2Body,
      theme: 'grid',
      styles: baseStyles,
      headStyles: baseHeadStyles,
      columnStyles: {
        0: { cellWidth: colNo, halign: 'center' },
        1: { cellWidth: colSubj, halign: 'left' },
        2: { cellWidth: colLvl, halign: 'center' },
        3: { cellWidth: colConv, halign: 'center' },
        4: { cellWidth: colLvl, halign: 'center' },
        5: { cellWidth: colConv, halign: 'center' },
        6: { cellWidth: colLvl, halign: 'center' },
        7: { cellWidth: colConv, halign: 'center' }
      },
      margin: { top: mt, bottom: mb, left: ml, right: mr },
      didDrawPage: (data) => {
        if (data.pageNumber > 1) drawWatermark(doc, logoBase64)
        drawPrimaryFooter(doc, { studentName: fullName, ml, mr })
      }
    })
  }

  let afterContentY = (doc.lastAutoTable?.finalY || py + 80) + 10

  // ── Academic Status (Semester 2 only) ──
  if (semNum === 2) {
    if (afterContentY + 34 > ph - 68) {
      doc.addPage()
      drawWatermark(doc, logoBase64)
      drawPrimaryFooter(doc, { studentName: fullName, ml, mr })
      afterContentY = mt + 4
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(17, 24, 39)
    doc.text('Academic Status', ml, afterContentY)
    afterContentY += 6

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(31, 41, 55)
    const statusText = `After the evaluation of academic performance, attendance, and behavior for the academic year ${yearName || ''}, it is hereby confirmed that:`
    const statusLines = doc.splitTextToSize(sanitizePdfText(statusText), cw)
    statusLines.forEach(line => {
      doc.text(line, ml, afterContentY)
      afterContentY += 4
    })
    afterContentY += 3

    drawCheckbox(doc, ml, afterContentY, true)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(31, 41, 55)
    const cb1Lines = doc.splitTextToSize('The student has met the required standards and is eligible to be promoted to the next grade level', cw - 6)
    cb1Lines.forEach((line, i) => { doc.text(line, ml + 5, afterContentY + i * 4) })
    afterContentY += cb1Lines.length * 4 + 2

    drawCheckbox(doc, ml, afterContentY, false)
    const cb2Lines = doc.splitTextToSize('The student is recommended for conditional promotion with required academic support', cw - 6)
    cb2Lines.forEach((line, i) => { doc.text(line, ml + 5, afterContentY + i * 4) })
    afterContentY += cb2Lines.length * 4 + 8
  }

  // ── Bottom-Anchored Signature Section ──
  const fallbackHomerooms = (homeroomTeachers || [])
    .map((name, idx) => ({
      name: sanitizePdfText(name),
      signatureBase64: idx === 0 ? homeroomTeacherSignatureBase64 : null
    }))
    .filter(ht => ht.name)
  const effectiveHomerooms = (homeroomTeacherSigners && homeroomTeacherSigners.length > 0)
    ? homeroomTeacherSigners
        .map(ht => ({ name: sanitizePdfText(ht?.name || ''), signatureBase64: ht?.signatureBase64 || null }))
        .filter(ht => ht.name)
    : fallbackHomerooms

  const primaryHomeroom = effectiveHomerooms[0] || null
  const homeroomNames = primaryHomeroom?.name
    ? [formatSignatureName(primaryHomeroom.name, 3)].filter(Boolean)
    : []

  const signers = [
    { names: [], placeholder: '....................', role: 'Parent', signatureBase64: null, stampBase64: null },
    {
      names: homeroomNames,
      placeholder: '....................',
      role: 'Homeroom Teacher',
      signatureBase64: primaryHomeroom?.signatureBase64 || homeroomTeacherSignatureBase64 || null,
      stampBase64: null
    },
    {
      names: principalName ? [formatSignatureName(principalName, 3)].filter(Boolean) : [],
      placeholder: '',
      role: sanitizePdfText(principalTitle || 'PYP Principal'),
      signatureBase64,
      stampBase64
    }
  ]

  const nCols = signers.length
  const colW = cw / nCols
  const maxTextW = colW - 4
  const nameFontSize = 9
  const roleFontSize = 8
  const nameLineH = 4.2
  const sigH = 20
  const stampH = 20

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(nameFontSize)
  const signerNameLines = signers.map(s =>
    (s.names || []).flatMap(n => (n ? doc.splitTextToSize(n, maxTextW) : []))
  )
  const maxNameLines = Math.max(1, ...signerNameLines.map(lines => lines.length))

  const roleY = ph - mb
  const nameBottomY = roleY - 5
  const nameTopY = nameBottomY - (maxNameLines - 1) * nameLineH
  const sigYAbs = nameTopY - sigH - 4.5
  const dateY = sigYAbs - 4.5

  if (afterContentY > dateY - 4) {
    doc.addPage()
    drawWatermark(doc, logoBase64)
    drawPrimaryFooter(doc, { studentName: fullName, ml, mr })
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(17, 24, 39)
  doc.text(sanitizePdfText(`Surabaya, ${preparedDateEn || '-'}`), pw / 2, dateY, { align: 'center' })

  signers.forEach((signer, idx) => {
    const colX = ml + colW * idx + colW / 2

    if (signer.signatureBase64) {
      try {
        const sProps = doc.getImageProperties(signer.signatureBase64)
        const maxSigW = colW - 6
        let drawW = (sProps.width / sProps.height) * sigH
        let drawH = sigH
        if (drawW > maxSigW) {
          drawW = maxSigW
          drawH = (sProps.height / sProps.width) * drawW
        }
        const drawY = sigYAbs + (sigH - drawH)
        doc.addImage(signer.signatureBase64, detectImgFmt(signer.signatureBase64), colX - drawW / 2, drawY, drawW, drawH)
      } catch (_) {}
    }

    if (signer.stampBase64) {
      try {
        const stProps = doc.getImageProperties(signer.stampBase64)
        const stampW = (stProps.width / stProps.height) * stampH
        const rawStampX = colX - stampW / 2 + (nCols >= 4 ? 6 : 10)
        const stampX = Math.min(rawStampX, pw - mr + 4 - stampW)
        doc.addImage(signer.stampBase64, detectImgFmt(signer.stampBase64), stampX, sigYAbs, stampW, stampH)
      } catch (_) {}
    }

    const lines = signerNameLines[idx]
    doc.setTextColor(17, 24, 39)
    if (lines.length > 0) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(nameFontSize)
      const startY = nameBottomY - (lines.length - 1) * nameLineH
      lines.forEach((line, lIdx) => {
        doc.text(line, colX, startY + lIdx * nameLineH, { align: 'center' })
      })
    } else if (signer.placeholder) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(nameFontSize)
      doc.text(signer.placeholder, colX, nameBottomY, { align: 'center' })
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(roleFontSize)
    doc.text(signer.role, colX, roleY, { align: 'center', maxWidth: maxTextW })
  })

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
  const homeroomTeacherEntries = []
  let homeroomTeacherSignatureUrl = null
  if (includeTeachers) {
    const teacherIds = [classData?.kelas_user_id, classData?.kelas_user_id_2].filter(Boolean)
    if (teacherIds.length > 0) {
      const { data: teachersData } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang, signature_url')
        .in('user_id', teacherIds)
      if (teachersData) {
        teacherIds.forEach(id => {
          const t = teachersData.find(u => u.user_id === id)
          if (t) {
            const name = `${t.user_nama_depan || ''} ${t.user_nama_belakang || ''}`.trim()
            const sigUrl = t.signature_url?.trim() || null
            homeroomTeachers.push(name)
            homeroomTeacherEntries.push({
              user_id: t.user_id,
              name,
              signatureUrl: sigUrl
            })
            if (!homeroomTeacherSignatureUrl && sigUrl) {
              homeroomTeacherSignatureUrl = sigUrl
            }
          }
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

  // 5. Allowed subject strands + paginated strand assessments & final overrides across requested semesters
  const convSubjectIds = conversionSubjects.map(s => s.id)
  const allowedStrandIdsBySem = {}
  uniqueSemesters.forEach(sem => { allowedStrandIdsBySem[sem] = new Set() })
  let strandAssessData = []
  let finalStrandOverrides = []

  if (convSubjectIds.length > 0 && studentUserIds.length > 0) {
    const semFilterValues = [...new Set([...uniqueSemesters.map(String), 'all'])]
    const [strandClassRows, assessRows, overrideRows] = await Promise.all([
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
      ),
      fetchAllRows((from, to) =>
        supabase
          .from('pyp_strand_final_rating')
          .select('student_id, subject_id, strand_id, semester, rating, is_manual_override')
          .eq('kelas_id', Number(classId))
          .eq('year_id', Number(yearId))
          .in('semester', uniqueSemesters)
          .in('subject_id', convSubjectIds)
          .in('student_id', studentUserIds)
          .eq('is_manual_override', true)
          .order('id', { ascending: true })
          .range(from, to)
      ).catch(() => [])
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
      return Boolean(row.rating && row.rating !== 'N/A' && row.rating !== 'Not Graded')
    })

    finalStrandOverrides = (overrideRows || []).filter(row => {
      const sem = Number(row.semester || 1)
      const allowedStrands = allowedStrandIdsBySem[sem]
      if (allowedStrands && allowedStrands.size > 0 && !allowedStrands.has(Number(row.strand_id))) return false
      return Boolean(row.is_manual_override && row.rating && row.rating !== 'N/A')
    })
  }

  return {
    classData,
    activeClassName,
    gradeNum,
    gradeDisplay,
    homeroomTeachers,
    homeroomTeacherEntries,
    homeroomTeacherSignatureUrl,
    students,
    studentUserIds,
    unitsBySemester,
    conversionSubjects,
    strandAssessData,
    finalStrandOverrides
  }
}

/**
 * Combine per-unit strand ratings with explicit semester manual overrides into
 * `{ [`${student_id}_${subject_id}_${semester}`]: string[] }` for Conversion scoring.
 */
export function buildEffectiveConversionRatingsByStudentSubjectSem(strandAssessData = [], finalStrandOverrides = []) {
  const unitRatingsByKey = new Map()
  for (const row of strandAssessData || []) {
    const sem = Number(row.semester || 1)
    const key = `${row.student_id}_${row.subject_id}_${sem}`
    if (!unitRatingsByKey.has(key)) unitRatingsByKey.set(key, new Map())
    const strandMap = unitRatingsByKey.get(key)
    const sid = Number(row.strand_id)
    if (!strandMap.has(sid)) strandMap.set(sid, [])
    strandMap.get(sid).push(row.rating)
  }

  const overridesByKey = new Map()
  for (const row of finalStrandOverrides || []) {
    if (!row.is_manual_override || !row.rating || row.rating === 'N/A') continue
    const sem = Number(row.semester || 1)
    const key = `${row.student_id}_${row.subject_id}_${sem}`
    if (!overridesByKey.has(key)) overridesByKey.set(key, new Map())
    overridesByKey.get(key).set(Number(row.strand_id), row.rating)
  }

  const result = {}
  const allKeys = new Set([...unitRatingsByKey.keys(), ...overridesByKey.keys()])
  for (const key of allKeys) {
    const strandMap = unitRatingsByKey.get(key) || new Map()
    const ovMap = overridesByKey.get(key) || new Map()
    const allStrandIds = new Set([...strandMap.keys(), ...ovMap.keys()])
    const flatRatings = []
    for (const sid of allStrandIds) {
      const unitRatings = strandMap.get(sid) || []
      if (ovMap.has(sid)) {
        const ovRating = ovMap.get(sid)
        if (!ovRating || ovRating === 'N/A' || ovRating === 'Not Graded') continue
        const repeatCount = Math.max(1, unitRatings.length)
        for (let i = 0; i < repeatCount; i++) {
          flatRatings.push(ovRating)
        }
      } else {
        flatRatings.push(...unitRatings)
      }
    }
    if (flatRatings.length > 0) {
      result[key] = flatRatings
    }
  }
  return result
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
  downloadDirect = false,
  onLoading = () => {},
  onProgress = () => {},
  onError = () => {}
}) => {
  try {
    onLoading(true)
    onProgress(0, 1, 'Memuat data kelas & siswa...')

    const semNum = parseInt(semester, 10) === 2 ? 2 : 1
    const {
      classData,
      activeClassName,
      gradeNum,
      homeroomTeachers,
      homeroomTeacherEntries,
      homeroomTeacherSignatureUrl,
      students,
      conversionSubjects,
      strandAssessData,
      finalStrandOverrides
    } = await fetchPypConversionBaseData({
      classId,
      className,
      yearId,
      yearName,
      semesters: semNum === 2 ? [1, 2] : [1],
      targetStudentId,
      includeTeachers: true
    })

    if (students.length === 0) {
      alert('Tidak ada siswa terdaftar pada kelas ini untuk dicetak.')
      return
    }

    // Report Settings (principal, title, report date, signature, stamp)
    let principalName = ''
    let principalTitle = 'PYP Principal'
    let preparedDateEn = '-'
    let signatureUrl = null
    let stampUrl = null
    try {
      const unitIdToUse = classData?.kelas_unit_id || 1
      let rs = null
      if (yearId) {
        const { data } = await supabase
          .from('report_settings')
          .select('principal_name, principal_title, report_date_s1, report_date_s2, signature_principal_url, stamp_url')
          .eq('unit_id', unitIdToUse)
          .eq('year_id', Number(yearId))
          .limit(1)
        if (data?.length) rs = data[0]
      }
      if (!rs) {
        const { data } = await supabase
          .from('report_settings')
          .select('principal_name, principal_title, report_date_s1, report_date_s2, signature_principal_url, stamp_url')
          .eq('unit_id', unitIdToUse)
          .order('id', { ascending: false })
          .limit(1)
        if (data?.length) rs = data[0]
      }
      if (rs) {
        if (rs.principal_name?.trim()) principalName = rs.principal_name.trim()
        if (rs.principal_title?.trim()) principalTitle = rs.principal_title.trim()
        if (rs.signature_principal_url?.trim()) signatureUrl = rs.signature_principal_url.trim()
        if (rs.stamp_url?.trim()) stampUrl = rs.stamp_url.trim()
        const rawDate = semNum === 1 ? rs.report_date_s1 : rs.report_date_s2
        if (rawDate) preparedDateEn = formatEnglishDate(rawDate)
      }
    } catch (e) {
      console.warn('Error querying report_settings:', e)
    }

    // Group ratings by student_subject_semester (applying manual final strand overrides)
    const ratingsByStudentSubjectSem = buildEffectiveConversionRatingsByStudentSubjectSem(
      strandAssessData,
      finalStrandOverrides
    )

    // Load Logo, individual Homeroom Signatures, Principal Signature & Stamp in parallel
    const resolvedEntries = (homeroomTeacherEntries && homeroomTeacherEntries.length > 0)
      ? homeroomTeacherEntries
      : (homeroomTeachers || []).map((name, idx) => ({
          name,
          signatureUrl: idx === 0 ? homeroomTeacherSignatureUrl : null
        }))

    const [logoBase64, homeroomTeacherSigners, signatureBase64, stampBase64] = await Promise.all([
      loadImgBase64('/images/login-logo.png'),
      Promise.all(
        resolvedEntries.map(async (entry) => ({
          name: entry.name,
          signatureBase64: entry.signatureUrl ? await loadImgBase64(entry.signatureUrl) : null
        }))
      ),
      signatureUrl ? loadImgBase64(signatureUrl) : null,
      stampUrl ? loadImgBase64(stampUrl) : null
    ])
    const homeroomTeacherSignatureBase64 = homeroomTeacherSigners.find(s => s.signatureBase64)?.signatureBase64 || null

    const buildDocForStudent = (st) => {
      const subjectRows = conversionSubjects.map(subj => {
        const r1 = ratingsByStudentSubjectSem[`${st.user_id}_${subj.id}_1`] || []
        const s1Conv = computePypConversionScore(r1)
        const s1Level = computePypLevelDescriptor(r1)

        if (semNum === 1) {
          return { id: subj.id, name: subj.name, s1Level, s1Conv }
        }

        const r2 = ratingsByStudentSubjectSem[`${st.user_id}_${subj.id}_2`] || []
        const s2Conv = computePypConversionScore(r2)
        const s2Level = computePypLevelDescriptor(r2)

        let finalConv = null
        if (s1Conv !== null && s2Conv !== null) finalConv = Math.round((s1Conv + s2Conv) / 2)
        else if (s2Conv !== null) finalConv = s2Conv
        else if (s1Conv !== null) finalConv = s1Conv

        const finalLevel = conversionScoreToPypLevel(finalConv)

        return {
          id: subj.id,
          name: subj.name,
          s1Level,
          s1Conv,
          s2Level,
          s2Conv,
          finalLevel,
          finalConv
        }
      })

      return buildStudentConversionPdfDoc({
        student: st,
        activeClassName,
        gradeNumber: gradeNum,
        semester: semNum,
        yearName,
        homeroomTeachers,
        homeroomTeacherSignatureBase64,
        homeroomTeacherSigners,
        preparedDateEn,
        principalName,
        principalTitle,
        signatureBase64,
        stampBase64,
        logoBase64,
        subjectRows,
        paperSize
      })
    }

    // Single PDF preview/download or Batch ZIP export
    if (students.length === 1) {
      const fullName = `${students[0].user_nama_depan || ''} ${students[0].user_nama_belakang || ''}`.trim() || 'Student'
      onProgress(1, 1, `Membuat Conversion Report untuk ${students[0].user_nama_depan || 'Student'}...`)
      const doc = buildDocForStudent(students[0])
      if (downloadDirect) {
        const safeName = fullName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim().replace(/\s+/g, '_') || 'Student'
        doc.save(`Conversion_${safeName}_${activeClassName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim()}_Sem${semNum}.pdf`)
      } else {
        const pdfUrl = URL.createObjectURL(doc.output('blob'))
        window.open(pdfUrl, '_blank')
      }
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
      a.download = `Conversion-Report-SD-${safeClassName}-Semester-${semNum}.zip`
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
