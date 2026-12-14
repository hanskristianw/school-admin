import { jsPDF } from 'jspdf'
import JSZip from 'jszip'
import { supabase } from '@/lib/supabase'
import { fetchAllRows, computeAverageStrandRating, resolveEffectiveUnitRating, resolveEffectiveStrandFinalRating, PYP_NOT_GRADED } from '@/lib/utils'
import { fetchPypSemesterAttendanceByUserId } from './pypAttendanceHelper'
import autoTable from 'jspdf-autotable'

const PYP_NOT_GRADED_PDF_LABEL = 'N/A - (Not applicable)'

function isMissingStrandFinalTableError(err) {
  if (!err) return false
  const code = String(err.code || '')
  const msg = String(err.message || err.details || err.hint || '').toLowerCase()
  return code === '42P01' || code === 'PGRST205' || msg.includes('pyp_strand_final_rating')
}

async function fetchStrandFinalOverridesSafe({ classId, yearId, semester, pypSubjectIds }) {
  if (!classId || !yearId || !pypSubjectIds || pypSubjectIds.length === 0) return []
  try {
    return await fetchAllRows((from, to) =>
      supabase
        .from('pyp_strand_final_rating')
        .select('*')
        .eq('kelas_id', Number(classId))
        .eq('year_id', Number(yearId))
        .eq('semester', Number(semester))
        .in('subject_id', pypSubjectIds)
        .order('id', { ascending: true })
        .range(from, to)
    )
  } catch (err) {
    if (isMissingStrandFinalTableError(err)) return []
    console.warn('Error fetching pyp_strand_final_rating:', err)
    return []
  }
}

function populateResolvedStrandAssessmentsMap({
  targetMap,
  strandAssessData = [],
  finalOverrideRows = [],
  activeUnitIdSet,
  classStrandMap
}) {
  const groupedRatings = {}
  for (const row of strandAssessData) {
    if (activeUnitIdSet.size > 0 && row.unit_id && !activeUnitIdSet.has(Number(row.unit_id))) continue
    const key = `${row.student_id}_${row.subject_id}_${row.strand_id}`
    if (!groupedRatings[key]) groupedRatings[key] = []
    if (row.rating && row.rating !== 'N/A') groupedRatings[key].push(row.rating)
  }
  const finalOverrideMap = {}
  for (const row of finalOverrideRows) {
    if (classStrandMap && !classStrandMap.has(Number(row.strand_id))) continue
    const key = `${row.student_id}_${row.subject_id}_${row.strand_id}`
    finalOverrideMap[key] = row
  }
  const allKeys = new Set([...Object.keys(groupedRatings), ...Object.keys(finalOverrideMap)])
  for (const key of allKeys) {
    targetMap[key] = resolveEffectiveStrandFinalRating({
      savedFinalRow: finalOverrideMap[key] || null,
      unitRatings: groupedRatings[key] || []
    })
  }
}

/**
 * Loads image URL as Base64 data URI
 */
export const loadImgBase64 = async (url) => {
  if (!url) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch (err) {
    console.warn('Could not load image base64:', err)
    return null
  }
}

/**
 * Yields execution to the browser event loop so the UI remains responsive,
 * DOM paints happen smoothly, and Chromium doesn't trigger "Page Unresponsive".
 */
export const yieldToMain = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Sanitizes text to standard ASCII / WinAnsi compatible characters.
 * Prevents jsPDF from falling back to UTF-16BE encoding (which renders wide spacing between letters
 * like 'e x a m p l e' and turns symbols like '→' into '!'' in standard Helvetica fonts).
 */
export const sanitizePdfText = (str) => {
  if (!str || typeof str !== 'string') return ''
  return str
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'") // single curly quotes / apostrophes
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"') // double curly quotes
    .replace(/[\u2013\u2014\u2015]/g, '-')       // en-dash, em-dash, horizontal bar
    .replace(/\u2026/g, '...')                   // horizontal ellipsis
    .replace(/[\u2192\u21D2]/g, '->')             // right arrows →, ⇒
    .replace(/[\u2190\u21D0]/g, '<-')             // left arrows ←, ⇐
    .replace(/[\u2194\u21D4]/g, '<->')            // bi-directional arrows ↔, ⇔
    .replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, '-') // bullets
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ') // non-breaking & wide spaces
    .replace(/[^\x00-\xFF]/g, '')                // strip characters > 255 to prevent UTF-16BE space glitch
}

/**
 * Checks if a string contains characters outside standard Latin-1 (e.g. Chinese CJK, Pinyin with tone marks, etc.)
 */
export const containsNonLatin = (str) => {
  if (!str || typeof str !== 'string') return false
  return /[^\x00-\xFF]/.test(str)
}

/**
 * Checks if a string requires Unicode canvas rendering after stripping typographic characters
 * that sanitizePdfText cleanly maps to ASCII / WinAnsi (curly quotes, dashes, ellipsis, arrows, bullets, spaces).
 */
export const needsUnicodeCanvas = (str) => {
  if (!str || typeof str !== 'string') return false
  const normalized = str.replace(
    /[\u2018-\u201F\u2013-\u2015\u2026\u2190-\u2194\u21D0\u21D2\u21D4\u2022\u2023\u25E6\u2043\u2219\u00A0\u2000-\u200B\u202F\u205F\u3000]/g,
    ' '
  )
  return /[^\x00-\xFF]/.test(normalized)
}

/**
 * Wraps text into lines handling both CJK characters (which can break anywhere)
 * and Western words (which break on spaces).
 */
export const wrapMixedText = (text, maxWidthPx, measureFn) => {
  const paragraphs = text.split('\n')
  const lines = []

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('')
      continue
    }

    // Tokenize: match CJK characters / fullwidth punctuation individually, sequences of non-CJK, or whitespace
    const tokens = para.match(/[\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef]|[^\s\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef]+|\s+/g) || [para]

    let currentLine = ''

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]

      // If starting a new line and token is whitespace, skip it
      if (!currentLine && /^\s+$/.test(token)) {
        continue
      }

      const testLine = currentLine + token
      const testWidth = measureFn(testLine)

      if (testWidth <= maxWidthPx) {
        currentLine = testLine
      } else {
        if (currentLine) {
          lines.push(currentLine.trimEnd())
          currentLine = /^\s+$/.test(token) ? '' : token
        } else {
          lines.push(token)
          currentLine = ''
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine.trimEnd())
    }
  }

  return lines
}

/**
 * Draws pre-wrapped Unicode line entries ({ text, isLastInParagraph, extraGapMm }) onto a 3x DPR canvas
 * and embeds the rendered PNG onto the jsPDF document.
 */
const drawUnicodeLineEntriesToPdf = (doc, lineEntries, xMm, yMm, widthMm, options = {}) => {
  if (typeof document === 'undefined' || !lineEntries || lineEntries.length === 0) return 0

  const fontSizePt = options.fontSizePt || 10
  const lineHeightMm = options.lineHeightMm || 5.2
  const textColor = options.textColor || '#1F2937'
  const justify = Boolean(options.justify)
  const fontFamily = options.fontFamily || 'Helvetica, Arial, "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "SimHei", sans-serif'

  // Conversion: 1mm = 3.779528 CSS pixels (at 96 DPI)
  const pxPerMm = 3.779528
  const cssWidth = widthMm * pxPerMm
  const fontSizePx = fontSizePt * (96 / 72)
  const lineHeightPx = lineHeightMm * pxPerMm
  const fontString = `normal ${fontSizePx}px ${fontFamily}`

  let contentHeightPx = 0
  for (const entry of lineEntries) {
    contentHeightPx += lineHeightPx + ((entry.extraGapMm || 0) * pxPerMm)
  }

  // DPR scale factor for crisp vector-like print quality (3x = ~288-300 DPI)
  const dpr = 3
  const totalHeightPx = contentHeightPx + 6

  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(cssWidth * dpr)
  canvas.height = Math.ceil(totalHeightPx * dpr)

  const renderCtx = canvas.getContext('2d')
  if (!renderCtx) return 0

  renderCtx.scale(dpr, dpr)
  renderCtx.font = fontString
  renderCtx.fillStyle = textColor
  renderCtx.textBaseline = 'top'

  let drawY = 0
  for (const entry of lineEntries) {
    const lineText = entry.text || ''
    const isLast = entry.isLastInParagraph !== false

    if (justify && !isLast && lineText.trim()) {
      const parts = lineText.trim().split(/ +/)
      const naturalWidth = renderCtx.measureText(lineText).width

      if (parts.length > 1 && naturalWidth >= cssWidth * 0.65 && naturalWidth < cssWidth) {
        let sumPartWidths = 0
        for (const p of parts) {
          sumPartWidths += renderCtx.measureText(p).width
        }
        const gapWidth = (cssWidth - sumPartWidths) / (parts.length - 1)
        let curX = 0
        for (let i = 0; i < parts.length; i++) {
          renderCtx.fillText(parts[i], curX, drawY)
          curX += renderCtx.measureText(parts[i]).width + (i < parts.length - 1 ? gapWidth : 0)
        }
      } else {
        renderCtx.fillText(lineText, 0, drawY)
      }
    } else {
      renderCtx.fillText(lineText, 0, drawY)
    }

    drawY += lineHeightPx + ((entry.extraGapMm || 0) * pxPerMm)
  }

  const imgData = canvas.toDataURL('image/png')
  const renderedHeightMm = totalHeightPx / pxPerMm

  doc.addImage(imgData, 'PNG', xMm, yMm, widthMm, renderedHeightMm)
  return renderedHeightMm
}

/**
 * Renders mixed Latin and CJK / Unicode text onto a high-DPI canvas and draws it onto the jsPDF doc.
 * Preserves Chinese characters and pinyin tones while keeping the rest of the document's font intact.
 */
export const renderUnicodeTextToPdf = (doc, text, xMm, yMm, widthMm, options = {}) => {
  if (typeof document === 'undefined' || !text) return 0

  const fontSizePt = options.fontSizePt || 10
  const lineHeightMm = options.lineHeightMm || 5.2
  const paragraphGapMm = options.paragraphGapMm || 0
  const fontFamily = options.fontFamily || 'Helvetica, Arial, "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "SimHei", sans-serif'

  const pxPerMm = 3.779528
  const cssWidth = widthMm * pxPerMm
  const fontSizePx = fontSizePt * (96 / 72)

  const measureCanvas = document.createElement('canvas')
  const measureCtx = measureCanvas.getContext('2d')
  if (!measureCtx) return 0

  measureCtx.font = `normal ${fontSizePx}px ${fontFamily}`

  const paragraphs = String(text).split(/\r?\n/)
  const lineEntries = []

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx]
    const wrappedLines = wrapMixedText(para, cssWidth, (s) => measureCtx.measureText(s).width)
    if (wrappedLines.length === 0) {
      lineEntries.push({
        text: '',
        isLastInParagraph: true,
        extraGapMm: pIdx < paragraphs.length - 1 ? paragraphGapMm : 0
      })
      continue
    }
    for (let lIdx = 0; lIdx < wrappedLines.length; lIdx++) {
      const isLastInPara = lIdx === wrappedLines.length - 1
      lineEntries.push({
        text: wrappedLines[lIdx],
        isLastInParagraph: isLastInPara,
        extraGapMm: isLastInPara && pIdx < paragraphs.length - 1 ? paragraphGapMm : 0
      })
    }
  }

  return drawUnicodeLineEntriesToPdf(doc, lineEntries, xMm, yMm, widthMm, {
    ...options,
    fontSizePt,
    lineHeightMm,
    fontFamily
  })
}

/**
 * Draws the IB Primary Years Programme Logo vector badge on jsPDF
 */
export const drawIbPypLogo = (doc, x, y, width = 42, height = 14) => {
  try {
    // 1. Right Yellow/Gold curved pill banner
    const pillX = x + 10
    const pillY = y + 1.5
    const pillW = width - 10
    const pillH = height - 3
    const radius = 3.5

    // Yellow background fill
    doc.setFillColor(255, 199, 44) // IB Gold #FFC72C
    doc.roundedRect(pillX, pillY, pillW, pillH, radius, radius, 'F')

    // Yellow text inside pill: "Primary Years" / "Programme"
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.5)
    doc.setTextColor(0, 114, 206) // IB Blue #0072CE
    doc.text('Primary Years', pillX + 5.5, pillY + 4)
    doc.text('Programme', pillX + 5.5, pillY + 7.5)

    // 2. Left Blue Circle with "ib"
    const circleRadius = 6.2
    const circleCenterX = x + circleRadius
    const circleCenterY = y + (height / 2)

    doc.setFillColor(0, 114, 206) // #0072CE
    doc.circle(circleCenterX, circleCenterY, circleRadius, 'F')

    // White "ib" text
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10.5)
    doc.setTextColor(255, 255, 255)
    doc.text('ib', circleCenterX - 4.2, circleCenterY + 3.2)
  } catch (e) {
    console.warn('Failed to draw IB logo:', e)
  }
}

/**
 * Draws the Principal Signature vector stroke
 */
export const drawPrincipalSignature = (doc, x, y) => {
  try {
    doc.saveGraphicsState()
    doc.setDrawColor(31, 41, 55)
    doc.setLineWidth(0.45)
    
    // Artistic representation of Christin Anggraeni cursive signature loop
    doc.line(x + 4, y + 12, x + 7, y + 2)
    doc.line(x + 7, y + 2, x + 9, y + 5)
    doc.line(x + 9, y + 5, x + 6, y + 14)
    doc.line(x + 6, y + 14, x + 11, y + 4)
    doc.line(x + 11, y + 4, x + 13, y + 12)
    doc.line(x + 13, y + 12, x + 15, y + 8)
    doc.line(x + 15, y + 8, x + 17, y + 13)
    doc.line(x + 17, y + 13, x + 21, y + 6)
    doc.line(x + 21, y + 6, x + 19, y + 15)
    
    // Underline loop
    doc.line(x + 5, y + 13, x + 24, y + 11)
    doc.restoreGraphicsState()
  } catch (e) {
    console.warn('Failed to draw signature:', e)
  }
}

/**
 * Builds a single student's Page 1 PYP Report PDF on the given jsPDF doc
 */
export const renderPypReportPage1 = async (doc, {
  studentName = '',
  gradeName = '',
  homeroomTeachers = [],
  semester = '',
  yearName = '',
  preparedDate = '',
  principalName = '',
  principalTitle = '',
  signatureUrl = null,
  reportGreeting = null,
  logoBase64 = null,
  ibLogoBase64 = null,
  attendance = { absent: 0, present: 0, late: 0, excused: 0 }
}) => {
  const pw = doc.internal.pageSize.getWidth()   // 210mm
  const ph = doc.internal.pageSize.getHeight()  // 297mm
  const ml = 18
  const mr = 18
  const mt = 16
  const cw = pw - ml - mr // 174mm

  const semesterOrdinal = semester === '1' || semester === 1 ? 'First Semester' : 'Second Semester'
  const formattedYear = (yearName || '').replace('/', ' - ')

  // 1. Watermark: Subtle school crest in the center background
  if (logoBase64) {
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 100
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 2. Header: Logo + School Name + PYP Report + Semester + Prepared Date
  let y = mt
  let logoW = 0
  if (logoBase64) {
    try {
      const logoH = 25
      const imgProps = doc.getImageProperties(logoBase64)
      logoW = (imgProps.width / imgProps.height) * logoH
      doc.addImage(logoBase64, 'PNG', ml, y, logoW, logoH)
    } catch (e) {
      logoW = 0
    }
  }

  const txStart = ml + (logoW > 0 ? logoW + 5 : 0)

  // School Title & Report Name
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15.5)
  doc.setTextColor(17, 24, 39)
  doc.text('Chung Chung Christian School', txStart, y + 6.5)
  doc.text('PYP Report', txStart, y + 13)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.setTextColor(55, 65, 81)
  doc.text(`${semesterOrdinal} (${formattedYear})`, txStart, y + 19)

  doc.setFontSize(9.5)
  doc.setTextColor(107, 114, 128)
  doc.text(`Prepared : ${preparedDate || '[Set in /settings/unit]'}`, txStart, y + 24.5)

  // Top Right: IB Primary Years Programme Logo Image
  if (ibLogoBase64) {
    try {
      const ibH = 14
      const imgProps = doc.getImageProperties(ibLogoBase64)
      const ibW = (imgProps.width / imgProps.height) * ibH
      const ibX = pw - mr - ibW
      doc.addImage(ibLogoBase64, 'JPEG', ibX, y + 1.5, ibW, ibH)
    } catch (e) {
      const ibW = 40
      const ibH = 13
      drawIbPypLogo(doc, pw - mr - ibW, y + 1.5, ibW, ibH)
    }
  } else {
    const ibW = 40
    const ibH = 13
    const ibX = pw - mr - ibW
    drawIbPypLogo(doc, ibX, y + 1.5, ibW, ibH)
  }

  // 3. Student Name & Metadata (Grade + Homeroom Teachers)
  y = mt + 38

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.setTextColor(17, 24, 39)
  doc.text(studentName, ml, y)

  y += 8
  const col2X = ml + 82

  // Column 1: Grade
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(17, 24, 39)
  doc.text('Grade', ml, y)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10.5)
  doc.setTextColor(55, 65, 81)
  doc.text(gradeName, ml, y + 5.2)

  // Column 2: Homeroom Teacher(s)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(17, 24, 39)
  doc.text('Homeroom Teacher', col2X, y)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10.5)
  doc.setTextColor(55, 65, 81)

  let teacherY = y + 5.2
  const teachersList = Array.isArray(homeroomTeachers)
    ? homeroomTeachers
    : (homeroomTeachers ? [homeroomTeachers] : [])

  teachersList.forEach((t) => {
    if (t && t !== '-') {
      doc.text(t, col2X, teacherY)
      teacherY += 5
    }
  })

  // 4. Letter to Parents / Greeting (from /settings/unit report_settings)
  y = Math.max(y + 19, teacherY + 6)

  if (reportGreeting && reportGreeting.trim() !== '') {
    const semesterLabel = semester === '1' || semester === 1 ? 'Semester 1' : 'Semester 2'
    let rawText = reportGreeting.trim().replace(/\{semester\}/gi, semesterLabel)

    // Check if starts with "Dear Parents," or greeting salute
    if (/^Dear\s+Parents[,\.\:]?/i.test(rawText)) {
      const firstBreak = rawText.indexOf('\n')
      if (firstBreak !== -1) {
        const salute = rawText.substring(0, firstBreak).trim()
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(10.5)
        doc.setTextColor(17, 24, 39)
        doc.text(salute, ml, y)
        y += 7.5
        rawText = rawText.substring(firstBreak).trim()
      } else {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(10.5)
        doc.setTextColor(17, 24, 39)
        doc.text('Dear Parents,', ml, y)
        y += 7.5
        rawText = rawText.replace(/^Dear\s+Parents[,\.\:]?/i, '').trim()
      }
    } else {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10.5)
      doc.setTextColor(17, 24, 39)
      doc.text('Dear Parents,', ml, y)
      y += 7.5
    }

    // Split remaining text into paragraphs
    const paragraphs = rawText.split(/\r?\n\r?\n|\n/)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10.5)
    doc.setTextColor(17, 24, 39)
    const lineH = 5.2

    for (const para of paragraphs) {
      if (!para.trim()) continue
      const words = para.trim().split(/\s+/)
      const normalSpaceW = doc.getTextWidth(' ')
      const lines = []
      let currentLine = []
      let currentLineWidth = 0

      for (const word of words) {
        const wWidth = doc.getTextWidth(word)
        const testWidth = currentLine.length === 0 ? wWidth : currentLineWidth + normalSpaceW + wWidth

        if (testWidth > cw && currentLine.length > 0) {
          lines.push(currentLine)
          currentLine = [{ text: word, width: wWidth }]
          currentLineWidth = wWidth
        } else {
          currentLine.push({ text: word, width: wWidth })
          currentLineWidth = testWidth
        }
      }
      if (currentLine.length > 0) {
        lines.push(currentLine)
      }

      for (let lIdx = 0; lIdx < lines.length; lIdx++) {
        const line = lines[lIdx]
        const isLastLine = (lIdx === lines.length - 1)
        const totalWordsWidth = line.reduce((sum, item) => sum + item.width, 0)
        const spacesCount = line.length - 1

        let spaceW = normalSpaceW
        if (!isLastLine && spacesCount > 0 && lines.length > 1) {
          spaceW = (cw - totalWordsWidth) / spacesCount
        }

        let curX = ml
        for (let wIdx = 0; wIdx < line.length; wIdx++) {
          const item = line[wIdx]
          doc.text(item.text, curX, y)
          curX += item.width + spaceW
        }

        y += lineH
      }

      y += 3.5 // Paragraph spacing
    }
  } else {
    // Unconfigured notice
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10.5)
    doc.setTextColor(17, 24, 39)
    doc.text('Dear Parents,', ml, y)
    y += 7.5

    doc.setFont('helvetica', 'italic')
    doc.setFontSize(10)
    doc.setTextColor(107, 114, 128)
    doc.text(`[Report greeting for Semester ${semester} has not been configured. Please set it in /settings/unit]`, ml, y)
    y += 12
  }

  // Kind regards
  y += 5.5
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10.5)
  doc.setTextColor(17, 24, 39)
  doc.text('Kind regards,', ml, y)

  // Signature (Enlarged 1.5x / +50%)
  y += 5.5
  let renderedSigHeight = 16
  if (signatureUrl) {
    try {
      const sigB64 = await loadImgBase64(signatureUrl)
      if (sigB64) {
        const imgProps = doc.getImageProperties(sigB64)
        const sigH = 22.5 // 1.5x enlarged from 15mm
        const sigW = (imgProps.width / imgProps.height) * sigH
        const maxSigW = 63 // 1.5x enlarged from 42mm
        const renderW = Math.min(sigW, maxSigW)
        const renderH = (sigH * renderW) / sigW
        renderedSigHeight = renderH
        doc.addImage(sigB64, 'PNG', ml, y - 2, renderW, renderH)
      }
    } catch (e) {
      console.warn('Failed to load principal signature image:', e)
    }
  } else {
    // No signature in /settings/unit - leave clean blank space
    renderedSigHeight = 12
  }

  // Principal Name & Title
  y += Math.max(renderedSigHeight + 3, 18)
  if (principalName && principalName.trim() !== '') {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(17, 24, 39)
    doc.text(principalName, ml, y)
  } else {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(9.5)
    doc.setTextColor(156, 163, 175)
    doc.text('[Principal Name not set in /settings/unit]', ml, y)
  }

  if (principalTitle && principalTitle.trim() !== '') {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.setTextColor(55, 65, 81)
    doc.text(principalTitle, ml, y + 4.8)
  } else {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(9.5)
    doc.setTextColor(156, 163, 175)
    doc.text('[Principal Title not set in /settings/unit]', ml, y + 4.8)
  }

  // 5. Attendance Section
  y += 15
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(17, 24, 39)
  doc.text('Attendance', ml, y)

  y += 5.5
  const badges = [
    { label: 'Absent', count: attendance.absent ?? 0, bg: [239, 68, 68] },     // Red #EF4444
    { label: 'Present', count: attendance.present ?? 0, bg: [34, 197, 94] },   // Green #22C55E
    { label: 'Late', count: attendance.late ?? 0, bg: [234, 179, 8] },         // Yellow/Amber #EAB308
    { label: 'Excused', count: attendance.excused ?? 0, bg: [79, 70, 229] }    // Indigo/Blue #4F46E5
  ]

  let bx = ml
  const badgeH = 6.8
  const badgeR = 1.4

  badges.forEach((b) => {
    const txt = `${b.count} ${b.label}`
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    const tw = doc.getTextWidth(txt)
    const bw = tw + 9

    doc.setFillColor(b.bg[0], b.bg[1], b.bg[2])
    doc.roundedRect(bx, y, bw, badgeH, badgeR, badgeR, 'F')

    doc.setTextColor(255, 255, 255)
    doc.text(txt, bx + 4.5, y + 4.7)

    bx += bw + 3.5
  })

  // 6. Page Footer (Divider Line + Contact info + Address)
  renderPypReportFooter(doc)
}

/**
 * Renders the standardized School Footer on the current page
 */
export const renderPypReportFooter = (doc, pageText = '') => {
  try {
    const pw = doc.internal.pageSize.getWidth()
    const ph = doc.internal.pageSize.getHeight()
    const ml = 18
    const mr = 18

    // Dynamically anchored to the bottom of the active page size (A4, Letter, etc.)
    const footerLineY = ph - 16
    const line1Y = ph - 11
    const line2Y = ph - 6.5

    doc.saveGraphicsState()
    
    // Thin separator line across the page width
    doc.setDrawColor(209, 213, 219) // #D1D5DB
    doc.setLineWidth(0.25)
    doc.line(ml, footerLineY, pw - mr, footerLineY)

    // Line 1: Contact information
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(31, 41, 55) // #1F2937
    doc.text('admin@ccs.sch.id | +62 81 2165 11168 | www.ccs.sch.id', pw / 2, line1Y, { align: 'center' })

    // Line 2: School address
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(75, 85, 99) // #4B5563
    doc.text('Raya Gunung Anyar Sawah No 18 Surabaya, East Java - 60294', pw / 2, line2Y, { align: 'center' })

    // Optional Right: Page number (e.g. Page 1 of 3)
    if (pageText) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      doc.setTextColor(75, 85, 99)
      doc.text(pageText, pw - mr, line1Y, { align: 'right' })
    }

    doc.restoreGraphicsState()
  } catch (e) {
    console.warn('Failed to render PYP footer:', e)
  }
}

/**
 * Stamps page number into the right side of the footer on the current page
 */
export const renderPypFooterPageNumber = (doc, pageText) => {
  if (!pageText) return
  try {
    const pw = doc.internal.pageSize.getWidth()
    const ph = doc.internal.pageSize.getHeight()
    const mr = 18
    const line1Y = ph - 11

    doc.saveGraphicsState()
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(75, 85, 99)
    doc.text(pageText, pw - mr, line1Y, { align: 'right' })
    doc.restoreGraphicsState()
  } catch (e) {
    console.warn('Failed to stamp footer page number:', e)
  }
}

/**
 * Builds Page 2: Student Progress Descriptor on the given jsPDF doc
 */
export const renderPypReportPage2 = async (doc, {
  logoBase64 = null,
  descriptorIconBase64 = null
}) => {
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  const ml = 18
  const mr = 18
  const mt = 18
  const cw = pw - ml - mr

  // 1. Watermark: Subtle school crest in the center background
  if (logoBase64) {
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 100
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 2. Header Card / Box
  const boxY = mt
  const boxH = 22

  doc.saveGraphicsState()
  doc.setDrawColor(31, 41, 55) // Dark border
  doc.setLineWidth(0.35)
  doc.rect(ml, boxY, cw, boxH, 'S')

  const iconH = 14
  const iconW = 14
  const iconX = ml + 5
  const iconY = boxY + (boxH - iconH) / 2

  if (descriptorIconBase64) {
    try {
      doc.addImage(descriptorIconBase64, 'PNG', iconX, iconY, iconW, iconH)
    } catch (e) {
      console.warn('Could not render descriptor icon image:', e)
    }
  }

  // Title: Student Progress Descriptor
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14.5)
  doc.setTextColor(17, 24, 39)
  doc.text('Student Progress Descriptor', iconX + iconW + 4, boxY + (boxH / 2) + 1.8)
  doc.restoreGraphicsState()

  // 3. Descriptors Bullet List
  const descriptors = [
    {
      title: 'Beginning',
      desc: 'This indicates that a student is just starting to acquire the skills or knowledge related to a specific learning outcome or objective. They are at the initial stages of development and may require additional support and guidance to progress further.'
    },
    {
      title: 'Developing',
      desc: 'This suggests that a student is making progress and showing improvement in the targeted areas. They are in the process of acquiring the skills and knowledge expected at their grade level but may not have fully mastered them yet.'
    },
    {
      title: 'Achieving',
      desc: 'When a student is described as achieving, it means they have successfully reached the expected level of competence or proficiency in the given subject or skill. They have met the learning outcomes and are performing at or near the expected grade level.'
    },
    {
      title: 'Exceeding',
      desc: 'Exceeding indicates that a student has surpassed the expected level of achievement. They have not only met the learning objectives but have demonstrated a higher level of mastery.'
    }
  ]

  let curY = boxY + boxH + 11
  const bulletX = ml
  const textX = ml + 5.5
  const textW = cw - 5.5
  const lineHeight = 5.2
  const fontSize = 10.5

  descriptors.forEach((item) => {
    doc.setFontSize(fontSize)

    // 1. Draw bullet symbol at bulletX
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(17, 24, 39)
    doc.text('•', bulletX, curY)

    // 2. Tokenize: Title (bold) + Description words (normal)
    const titleText = `${item.title}:`
    const descWords = item.desc.trim().split(/\s+/)
    const allWords = [
      { text: titleText, isBold: true },
      ...descWords.map(w => ({ text: w, isBold: false }))
    ]

    // 3. Break into lines using natural word widths
    const lines = []
    let currentLine = []
    let currentLineWidth = 0

    doc.setFont('helvetica', 'normal')
    const normalSpaceW = doc.getTextWidth(' ')

    for (const wordObj of allWords) {
      if (wordObj.isBold) {
        doc.setFont('helvetica', 'bold')
      } else {
        doc.setFont('helvetica', 'normal')
      }
      const wWidth = doc.getTextWidth(wordObj.text)

      const testWidth = currentLine.length === 0
        ? wWidth
        : currentLineWidth + normalSpaceW + wWidth

      if (testWidth > textW && currentLine.length > 0) {
        lines.push(currentLine)
        currentLine = [{ ...wordObj, width: wWidth }]
        currentLineWidth = wWidth
      } else {
        currentLine.push({ ...wordObj, width: wWidth })
        currentLineWidth = testWidth
      }
    }
    if (currentLine.length > 0) {
      lines.push(currentLine)
    }

    // 4. Render lines (Justified for all lines except the last line)
    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const line = lines[lIdx]
      const isLastLine = (lIdx === lines.length - 1)

      const totalWordsWidth = line.reduce((sum, itm) => sum + itm.width, 0)
      const spacesCount = line.length - 1

      let spaceW = normalSpaceW
      if (!isLastLine && spacesCount > 0) {
        spaceW = (textW - totalWordsWidth) / spacesCount
      }

      let lineX = textX
      for (let wIdx = 0; wIdx < line.length; wIdx++) {
        const itm = line[wIdx]
        if (itm.isBold) {
          doc.setFont('helvetica', 'bold')
          doc.setTextColor(17, 24, 39)
        } else {
          doc.setFont('helvetica', 'normal')
          doc.setTextColor(31, 41, 55)
        }

        doc.text(itm.text, lineX, curY)
        lineX += itm.width + spaceW
      }

      curY += lineHeight
    }

    curY += 4 // Gap between descriptor paragraphs
  })

  // 4. Render Standardized Footer on Page 2
  renderPypReportFooter(doc)
}

/**
 * Builds Page 3: IB Learner Profile on the given jsPDF doc
 */
export const renderPypReportPage3 = async (doc, {
  logoBase64 = null,
  headerIconBase64 = null,
  diagramBase64 = null,
  icons = {}
}) => {
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  const ml = 18
  const mr = 18
  const mt = 16
  const cw = pw - ml - mr

  // 1. Watermark: Subtle school crest in the center background
  if (logoBase64) {
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 100
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 2. Header Card / Box
  const boxY = mt
  const boxH = 22

  doc.saveGraphicsState()
  doc.setDrawColor(31, 41, 55) // Dark border
  doc.setLineWidth(0.35)
  doc.rect(ml, boxY, cw, boxH, 'S')

  const hIconH = 14
  const hIconW = 14
  const hIconX = ml + 5
  const hIconY = boxY + (boxH - hIconH) / 2

  if (headerIconBase64) {
    try {
      const imgFmt = headerIconBase64.includes('image/png') ? 'PNG' : 'JPEG'
      doc.addImage(headerIconBase64, imgFmt, hIconX, hIconY, hIconW, hIconH)
    } catch (e) {
      console.warn('Could not render LP header icon:', e)
    }
  }

  // Title: IB Learner Profile
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14.5)
  doc.setTextColor(17, 24, 39)
  doc.text('IB Learner Profile', hIconX + hIconW + 4, boxY + (boxH / 2) + 1.8)
  doc.restoreGraphicsState()

  // 3. Center Circular Diagram
  const diaW = 60
  const diaH = 60
  const diaX = (pw - diaW) / 2
  const diaY = boxY + boxH + 5

  if (diagramBase64) {
    try {
      const imgFmt = diagramBase64.includes('image/png') ? 'PNG' : 'JPEG'
      doc.addImage(diagramBase64, imgFmt, diaX, diaY, diaW, diaH)
    } catch (e) {
      console.warn('Could not render LP diagram image:', e)
    }
  }

  // 4. Learner Profile Attributes List
  const attributes = [
    {
      key: 'balanced',
      title: 'Balanced',
      desc: 'We understand the importance of balancing different aspects of our lives - intellectual, physical, (spiritual) and emotional - to achieve well-being for ourselves and others. We recognise our interdependence with other people and with the world in which we live.'
    },
    {
      key: 'caring',
      title: 'Caring',
      desc: 'We show empathy, compassion and respect. We have a commitment to service, and we act to make a positive difference in the lives of others and in the world around us.'
    },
    {
      key: 'communicators',
      title: 'Communicators',
      desc: 'We express ourselves confidently and creatively in more than one language and in many ways. We collaborate effectively, listening carefully to the perspectives of other individuals and groups.'
    },
    {
      key: 'inquirers',
      title: 'Inquirers',
      desc: 'We nurture our curiosity, developing skills for inquiry and research. We know how to learn independently and with others. We learn with enthusiasm and sustain our love of learning throughout life.'
    },
    {
      key: 'knowledgeable',
      title: 'Knowledgeable',
      desc: 'We develop and use conceptual understanding, exploring knowledge across a range of disciplines. We engage with issues and ideas that have local and global significance.'
    },
    {
      key: 'open-minded',
      title: 'Open-minded',
      desc: 'We critically appreciate our own cultures and personal histories, as well as the values and traditions of others. We seek and evaluate a range of points of view, and we are willing to grow from the experience.'
    },
    {
      key: 'principled',
      title: 'Principled',
      desc: 'We act with integrity and honesty, with a strong sense of fairness and justice, and with respect for the dignity and rights of people everywhere. We take responsibility for our actions and their consequences.'
    },
    {
      key: 'reflective',
      title: 'Reflective',
      desc: 'We thoughtfully consider the world and our own ideas and experience. We work to understand our strengths and weaknesses in order to support our learning and personal development.'
    }
  ]

  let curY = diaY + diaH + 6
  const textX = ml + 14
  const textW = cw - 14
  const iconW = 8.5
  const iconH = 8.5
  const lineH = 4.4
  const fontSize = 9.8

  attributes.forEach((attr) => {
    const iconB64 = icons[attr.key]
    if (iconB64) {
      const ext = iconB64.includes('image/jpeg') ? 'JPEG' : 'PNG'
      try {
        doc.addImage(iconB64, ext, ml + 2, curY - 0.5, iconW, iconH)
      } catch (e) {}
    }

    // Title
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10.5)
    doc.setTextColor(17, 24, 39)
    doc.text(attr.title, textX, curY + 2.5)

    // Justified Description
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(fontSize)
    doc.setTextColor(31, 41, 55)

    const words = attr.desc.trim().split(/\s+/)
    const normalSpaceW = doc.getTextWidth(' ')
    const lines = []
    let currentLine = []
    let currentLineWidth = 0

    for (const word of words) {
      const wWidth = doc.getTextWidth(word)
      const testWidth = currentLine.length === 0 ? wWidth : currentLineWidth + normalSpaceW + wWidth
      if (testWidth > textW && currentLine.length > 0) {
        lines.push(currentLine)
        currentLine = [{ text: word, width: wWidth }]
        currentLineWidth = wWidth
      } else {
        currentLine.push({ text: word, width: wWidth })
        currentLineWidth = testWidth
      }
    }
    if (currentLine.length > 0) lines.push(currentLine)

    let descY = curY + 7.2
    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const line = lines[lIdx]
      const isLastLine = (lIdx === lines.length - 1)
      const totalWordsWidth = line.reduce((sum, itm) => sum + itm.width, 0)
      const spacesCount = line.length - 1

      let spaceW = normalSpaceW
      if (!isLastLine && spacesCount > 0) {
        spaceW = (textW - totalWordsWidth) / spacesCount
      }

      let lineX = textX
      for (let wIdx = 0; wIdx < line.length; wIdx++) {
        const itm = line[wIdx]
        doc.text(itm.text, lineX, descY)
        lineX += itm.width + spaceW
      }
      descY += lineH
    }

    curY = Math.max(curY + iconH + 3.8, descY + 2.2)
  })

  // 5. Render Standardized Footer on Page 3
  renderPypReportFooter(doc)
}

/**
 * Builds Page 4: IB Learner Profile (Part 2: Risk-takers & Thinkers) on the given jsPDF doc
 */
export const renderPypReportPage4 = async (doc, {
  logoBase64 = null,
  headerIconBase64 = null,
  diagramBase64 = null,
  icons = {}
}) => {
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  const ml = 18
  const mr = 18
  const mt = 18
  const cw = pw - ml - mr

  // 1. Watermark: Subtle school crest in the center background
  if (logoBase64) {
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 100
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 2. Header Box (identical to Page 3 Header Box)
  const boxY = mt
  const boxH = 20
  doc.setDrawColor(20, 45, 85) // Dark navy border
  doc.setLineWidth(0.6)
  doc.rect(ml, boxY, cw, boxH)

  // Header Box Icon (Blue circular profile icon)
  if (headerIconBase64) {
    const ext = headerIconBase64.includes('image/jpeg') ? 'JPEG' : 'PNG'
    try {
      doc.addImage(headerIconBase64, ext, ml + 5, boxY + 3.5, 13, 13)
    } catch (e) {}
  } else {
    // Vector fallback if image not available
    doc.setFillColor(235, 245, 255)
    doc.circle(ml + 11.5, boxY + 10, 6.5, 'F')
    doc.setDrawColor(59, 130, 246)
    doc.setLineWidth(0.5)
    doc.circle(ml + 11.5, boxY + 10, 6.5, 'S')
    doc.setFillColor(59, 130, 246)
    doc.circle(ml + 11.5, boxY + 8, 2.2, 'F')
  }

  // Header Title
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14.5)
  doc.setTextColor(20, 45, 85)
  doc.text('IB Learner Profile', ml + 23, boxY + 12.5)

  // 3. Center Circular Infographic Diagram (same as Page 3)
  const diaW = 58
  const diaH = 58
  const diaX = (pw - diaW) / 2
  const diaY = boxY + boxH + 6

  if (diagramBase64) {
    const ext = diagramBase64.includes('image/jpeg') ? 'JPEG' : 'PNG'
    try {
      doc.addImage(diagramBase64, ext, diaX, diaY, diaW, diaH)
    } catch (e) {}
  }

  // 4. Learner Profile Attributes (Part 2: Risk-takers & Thinkers)
  const attributes = [
    {
      key: 'risk-takers',
      title: 'Risk-takers (Courageous)',
      desc: 'We approach uncertainty with forethought and determination; we work independently and cooperatively to explore new ideas and innovative strategies. We are resourceful and resilient in the face of challenges and change.'
    },
    {
      key: 'thinkers',
      title: 'Thinkers',
      desc: 'We use critical and creative thinking skills to analyse and take responsible action on complex problems. We exercise initiative in making reasoned, ethical decisions.'
    }
  ]

  let curY = diaY + diaH + 7
  const textX = ml + 14
  const textW = cw - 14
  const iconW = 8.5
  const iconH = 8.5
  const lineH = 4.8
  const fontSize = 10

  attributes.forEach((attr) => {
    const iconB64 = icons[attr.key]
    if (iconB64) {
      const ext = iconB64.includes('image/jpeg') ? 'JPEG' : 'PNG'
      try {
        doc.addImage(iconB64, ext, ml + 2, curY - 0.5, iconW, iconH)
      } catch (e) {}
    }

    // Title
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10.5)
    doc.setTextColor(17, 24, 39)
    doc.text(attr.title, textX, curY + 2.5)

    // Justified Description
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(fontSize)
    doc.setTextColor(31, 41, 55)

    const words = attr.desc.trim().split(/\s+/)
    const normalSpaceW = doc.getTextWidth(' ')
    const lines = []
    let currentLine = []
    let currentLineWidth = 0

    for (const word of words) {
      const wWidth = doc.getTextWidth(word)
      const testWidth = currentLine.length === 0 ? wWidth : currentLineWidth + normalSpaceW + wWidth
      if (testWidth > textW && currentLine.length > 0) {
        lines.push(currentLine)
        currentLine = [{ text: word, width: wWidth }]
        currentLineWidth = wWidth
      } else {
        currentLine.push({ text: word, width: wWidth })
        currentLineWidth = testWidth
      }
    }
    if (currentLine.length > 0) lines.push(currentLine)

    let descY = curY + 7.2
    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const line = lines[lIdx]
      const isLastLine = (lIdx === lines.length - 1)
      const totalWordsWidth = line.reduce((sum, itm) => sum + itm.width, 0)
      const spacesCount = line.length - 1

      let spaceW = normalSpaceW
      if (!isLastLine && spacesCount > 0) {
        spaceW = (textW - totalWordsWidth) / spacesCount
      }

      let lineX = textX
      for (let wIdx = 0; wIdx < line.length; wIdx++) {
        const itm = line[wIdx]
        doc.text(itm.text, lineX, descY)
        lineX += itm.width + spaceW
      }
      descY += lineH
    }

    curY = Math.max(curY + iconH + 4, descY + 5)
  })

  // 3. Render Standardized Footer on Page 4
  renderPypReportFooter(doc)
}

/**
 * Builds a single Programme of Inquiry (Unit of Inquiry) Page for a student on the given jsPDF doc
 */
export const renderPypProgrammeOfInquiryPage = async (doc, {
  unit = {},
  lois = [],
  kcs = [],
  rating = '',
  logoBase64 = null,
  headerIconBase64 = null,
  sectionIcons = {},
  kcIcons = {}
}) => {
  const pw = doc.internal.pageSize.getWidth()   // 210mm
  const ph = doc.internal.pageSize.getHeight()  // 297mm
  const ml = 18
  const mr = 18
  const mt = 16
  const cw = pw - ml - mr // 174mm

  // 1. Watermark: Subtle school crest in the center background
  if (logoBase64) {
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 100
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 2. Header Box: "Programme of Inquiry" with blue circular book icon
  let y = mt
  const boxH = 20
  doc.setDrawColor(20, 45, 85) // Navy border
  doc.setLineWidth(0.6)
  doc.rect(ml, y, cw, boxH)

  if (headerIconBase64) {
    try {
      const ext = headerIconBase64.includes('image/jpeg') ? 'JPEG' : 'PNG'
      doc.addImage(headerIconBase64, ext, ml + 5, y + 2.5, 15, 15)
    } catch (e) {}
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.setTextColor(17, 24, 39) // #111827
  doc.text('Programme of Inquiry', ml + 24, y + 12.8)

  y += boxH + 8

  // 3. Unit Banner
  const bannerH = 10
  doc.setFillColor(235, 237, 240) // #EBEDF0 light grey
  doc.rect(ml, y, cw, bannerH, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(17, 24, 39)
  const unitTitle = unit.title || 'Unit of Inquiry'
  doc.text(unitTitle, ml + 3.5, y + 6.8)

  // Descriptor / Rating on the right
  if (rating) {
    const isNotGradedLabel = rating === PYP_NOT_GRADED_PDF_LABEL
    doc.setFont('helvetica', isNotGradedLabel ? 'bolditalic' : 'bold')
    doc.setFontSize(isNotGradedLabel ? 10 : 11.5)
    doc.setTextColor(...(isNotGradedLabel ? [100, 116, 139] : [31, 41, 55]))
    const ratingW = doc.getTextWidth(rating)
    doc.text(rating, ml + cw - 3.5 - ratingW, y + 6.8)
  }

  // Spacing between Unit banner and The Central Idea
  y += bannerH + 8.5

  // Helper for section header with icon
  const drawSectionHeader = (title, iconKey, currentY) => {
    const iconB64 = sectionIcons[iconKey]
    let txX = ml
    if (iconB64) {
      try {
        const ext = iconB64.includes('image/jpeg') ? 'JPEG' : 'PNG'
        doc.addImage(iconB64, ext, ml, currentY - 4.2, 5, 5)
        txX = ml + 7
      } catch (e) {}
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11.5)
    doc.setTextColor(17, 24, 39)
    doc.text(title, txX, currentY)
    return currentY + 6
  }

  // 4. The Central Idea
  y = drawSectionHeader('The Central Idea', 'ci', y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10.5)
  doc.setTextColor(31, 41, 55)
  const ciText = unit.central_idea || unit.centralIdea || '-'
  const ciLines = doc.splitTextToSize(ciText, cw)
  doc.text(ciLines, ml, y)
  y += (ciLines.length * 4.8) + 8.5 // Generous gap to Lines of Inquiry

  // 5. Lines of Inquiry
  y = drawSectionHeader('Lines of Inquiry', 'loi', y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(31, 41, 55)

  if (lois && lois.length > 0) {
    lois.forEach(loi => {
      doc.text('•', ml + 2, y)
      const loiLines = doc.splitTextToSize(loi, cw - 8)
      doc.text(loiLines, ml + 6, y)
      y += (loiLines.length * 4.6) + 1.8
    })
  } else {
    doc.setFont('helvetica', 'italic')
    doc.text('No lines of inquiry specified for this unit.', ml + 2, y)
    y += 6
  }

  // Generous gap to Specified Concepts table
  y += 8

  // 6. Specified Concepts
  y = drawSectionHeader('Specified Concepts', 'key', y)

  // Table Header
  const col1W = 55
  const col2W = cw - col1W // 119mm
  const tableHeaderH = 8.5

  doc.setFillColor(235, 237, 240)
  doc.rect(ml, y, cw, tableHeaderH, 'F')
  doc.setDrawColor(31, 41, 55)
  doc.setLineWidth(0.3)
  doc.rect(ml, y, cw, tableHeaderH, 'S')
  doc.line(ml + col1W, y, ml + col1W, y + tableHeaderH)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(17, 24, 39)
  doc.text('Specified Concept', ml + 3, y + 5.8)
  doc.text('Question and Definition', ml + col1W + 3, y + 5.8)

  y += tableHeaderH

  // Concept Rows
  if (kcs && kcs.length > 0) {
    const textPaddingX = 4
    const maxTextW = col2W - (textPaddingX * 2)
    const fontSize = 10
    const lineH = 4.8

    kcs.forEach(kc => {
      const qText = (kc.question || '').trim()
      const dText = (kc.definition || '').trim()

      // 1. Format Question (Bold 10pt)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(fontSize)
      const qLines = qText ? doc.splitTextToSize(qText, maxTextW) : []

      // 2. Format Definition (Normal 10pt with custom justified wrapping)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(fontSize)
      const words = dText ? dText.split(/\s+/) : []
      const normalSpaceW = doc.getTextWidth(' ')
      const defLines = []
      let curLine = []
      let curLineW = 0

      for (const w of words) {
        const wW = doc.getTextWidth(w)
        const testW = curLine.length === 0 ? wW : curLineW + normalSpaceW + wW
        if (testW > maxTextW && curLine.length > 0) {
          defLines.push(curLine)
          curLine = [{ text: w, width: wW }]
          curLineW = wW
        } else {
          curLine.push({ text: w, width: wW })
          curLineW = testW
        }
      }
      if (curLine.length > 0) defLines.push(curLine)

      // Calculate exact height of right-cell text block
      const qHeight = qLines.length * lineH
      const dHeight = defLines.length * lineH
      const gapBetweenQD = (qLines.length > 0 && defLines.length > 0) ? 1.2 : 0
      const totalContentH = qHeight + gapBetweenQD + dHeight
      
      // Row height with comfortable top and bottom padding (minimum 26mm)
      const rowH = Math.max(totalContentH + 10, 26)

      // Draw row borders
      doc.rect(ml, y, cw, rowH, 'S')
      doc.line(ml + col1W, y, ml + col1W, y + rowH)

      // Left Cell: Centered Unit (Icon if uploaded + Name)
      const iconB64 = kc.iconBase64 || null
      if (iconB64) {
        const iconW = 12
        const iconH = 11
        const nameGap = 2.5
        const textH = 3.5
        const leftBlockH = iconH + nameGap + textH // Total block height ~17mm
        const leftBlockY = y + (rowH - leftBlockH) / 2

        try {
          const ext = iconB64.includes('image/png') ? 'PNG' : 'JPEG'
          doc.addImage(iconB64, ext, ml + (col1W / 2) - (iconW / 2), leftBlockY, iconW, iconH)
        } catch (e) {}

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(10)
        doc.setTextColor(17, 24, 39)
        const nameW = doc.getTextWidth(kc.key || kc.name || '')
        doc.text(kc.key || kc.name || '', ml + (col1W / 2) - (nameW / 2), leftBlockY + iconH + nameGap + 2.8)
      } else {
        // No uploaded image: cleanly center the Key Concept name vertically in the left cell
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(10.5)
        doc.setTextColor(17, 24, 39)
        const nameW = doc.getTextWidth(kc.key || kc.name || '')
        doc.text(kc.key || kc.name || '', ml + (col1W / 2) - (nameW / 2), y + (rowH / 2) + 1.8)
      }

      // Right Cell: Perfectly Vertically Centered (Question + Definition)
      const rightPadTop = (rowH - totalContentH) / 2
      let rY = y + rightPadTop + 3.6

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(fontSize)
      doc.setTextColor(17, 24, 39)
      for (const ql of qLines) {
        doc.text(ql, ml + col1W + textPaddingX, rY)
        rY += lineH
      }

      rY += gapBetweenQD

      // Right Cell: Justified Definition (Identical 10pt font size across all concepts)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(fontSize)
      doc.setTextColor(31, 41, 55)

      for (let lIdx = 0; lIdx < defLines.length; lIdx++) {
        const line = defLines[lIdx]
        const isLastLine = (lIdx === defLines.length - 1)
        const wordsW = line.reduce((sum, itm) => sum + itm.width, 0)
        const spacesCount = line.length - 1

        let spaceW = normalSpaceW
        if (!isLastLine && spacesCount > 0) {
          spaceW = (maxTextW - wordsW) / spacesCount
        }

        let lineX = ml + col1W + textPaddingX
        for (let wIdx = 0; wIdx < line.length; wIdx++) {
          const itm = line[wIdx]
          doc.text(itm.text, lineX, rY)
          lineX += itm.width + spaceW
        }
        rY += lineH
      }

      y += rowH
    })
  }

  // 7. Render Standardized Footer on Programme of Inquiry page
  renderPypReportFooter(doc)
}

/**
 * Builds the "Approaches to Learning" (ATL) Page for a student on the given jsPDF doc
 */
export const renderPypApproachesToLearningPage = async (doc, {
  student = {},
  semesterAtlItems = [],
  atlAssessmentsMap = {},
  logoBase64 = null,
  headerIconBase64 = null,
  lpIcons = {}
}) => {
  const pw = doc.internal.pageSize.getWidth()   // 210mm
  const ph = doc.internal.pageSize.getHeight()  // 297mm
  const ml = 18
  const mr = 18
  const mt = 16
  const mb = 22
  const cw = pw - ml - mr // 174mm

  // 1. Watermark: Subtle school crest in the center background
  if (logoBase64) {
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 105
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 2. Header Box: "Approaches to Learning" with blue circular icon
  let y = mt
  const boxH = 20
  doc.setDrawColor(20, 45, 85) // Navy border
  doc.setLineWidth(0.6)
  doc.rect(ml, y, cw, boxH)

  if (headerIconBase64) {
    try {
      const ext = headerIconBase64.includes('image/jpeg') ? 'JPEG' : 'PNG'
      doc.addImage(headerIconBase64, ext, ml + 5, y + 2.5, 15, 15)
    } catch (e) {}
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.setTextColor(17, 24, 39) // #111827
  doc.text('Approaches to Learning', ml + 24, y + 12.8)

  y += boxH + 8

  // 3. Main Outer Content Container Box
  const contentTopY = y
  const contentBoxH = ph - mb - contentTopY - 2

  doc.setDrawColor(20, 45, 85)
  doc.setLineWidth(0.5)
  doc.rect(ml, contentTopY, cw, contentBoxH)

  // Inner padding for the list
  let itemY = contentTopY + 8

  if (semesterAtlItems.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(11)
    doc.setTextColor(107, 114, 128)
    doc.text('No Approaches to Learning skills configured for this semester.', ml + 10, itemY + 8)
  } else {
    for (let idx = 0; idx < semesterAtlItems.length; idx++) {
      const item = semesterAtlItems[idx]
      const rawRating = atlAssessmentsMap[`${student.user_id}_${item.unitId}_${item.atlId}`]?.rating
      const rating = rawRating === PYP_NOT_GRADED
        ? PYP_NOT_GRADED_PDF_LABEL
        : ((rawRating && rawRating !== 'N/A' && rawRating.trim() !== '') ? rawRating.trim() : '')

      // Determine skill icon based on ATL category
      let iconToUse = null
      const lowerName = (item.atlName || '').toLowerCase()
      if (lowerName.includes('think')) iconToUse = lpIcons.thinkers
      else if (lowerName.includes('research') || lowerName.includes('inquir')) iconToUse = lpIcons.inquirers || lpIcons.knowledgeable
      else if (lowerName.includes('self') || lowerName.includes('manage') || lowerName.includes('balanc')) iconToUse = lpIcons.balanced || lpIcons.reflective
      else if (lowerName.includes('communicat')) iconToUse = lpIcons.communicators
      else if (lowerName.includes('social') || lowerName.includes('car')) iconToUse = lpIcons.caring || lpIcons.principled

      // Draw mini icon or clean bullet
      const iconX = ml + 6
      const iconY = itemY
      const iconSize = 7

      if (iconToUse) {
        try {
          doc.addImage(iconToUse, 'JPEG', iconX, iconY - 1, iconSize, iconSize)
        } catch (e) {
          doc.setFillColor(37, 99, 235)
          doc.circle(iconX + 3.5, iconY + 2.5, 2, 'F')
        }
      } else {
        doc.setFillColor(37, 99, 235)
        doc.circle(iconX + 3.5, iconY + 2.5, 2, 'F')
      }

      // Title on left: Unit X - Skill Name
      const textStartX = ml + 16
      let formattedTitle = item.unitTitle || `Unit ${item.unitIndex}`
      const match = formattedTitle.match(/Unit\s*\d+/i)
      if (match) {
        formattedTitle = match[0]
      } else if (!formattedTitle.toLowerCase().includes('unit')) {
        formattedTitle = `Unit ${item.unitIndex}`
      }
      const displayHeader = `${formattedTitle} - ${item.atlName}`

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11.5)
      doc.setTextColor(17, 24, 39)
      doc.text(displayHeader, textStartX, itemY + 4)

      // Rating on right - identical font size and weight to the unit title
      if (rating) {
        const isNotGradedLabel = rating === PYP_NOT_GRADED_PDF_LABEL
        doc.setFont('helvetica', isNotGradedLabel ? 'bolditalic' : 'bold')
        doc.setFontSize(isNotGradedLabel ? 10 : 11.5)
        doc.setTextColor(...(isNotGradedLabel ? [100, 116, 139] : [17, 24, 39]))
        const ratingW = doc.getTextWidth(rating)
        doc.text(rating, ml + cw - 8 - ratingW, itemY + 4)
      }

      itemY += 8.5

      // Parse bullet points from item.keterangan
      if (item.keterangan && item.keterangan.trim()) {
        const rawLines = item.keterangan
          .split(/[\r\n]+/)
          .map(l => l.trim().replace(/^[•\-\*\s]+/, ''))
          .filter(Boolean)

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9.5)
        doc.setTextColor(31, 41, 55)

        const bulletIndent = textStartX + 4
        const maxTextW = cw - 30

        for (const line of rawLines) {
          const splitLines = doc.splitTextToSize(line, maxTextW)
          doc.text('•', bulletIndent - 3, itemY + 1)
          doc.text(splitLines, bulletIndent, itemY + 1)
          itemY += splitLines.length * 4.2 + 1.2
        }
      }

      itemY += 5.5 // Gap between ATL skills
    }
  }

  // 4. Render Footer
  renderPypReportFooter(doc)
}

/**
 * Helper to draw a crisp vector document icon next to each subject name
 */
const drawMiniSubjectDocIcon = (doc, x, y) => {
  try {
    doc.saveGraphicsState()
    doc.setDrawColor(147, 197, 253) // #93C5FD
    doc.setFillColor(239, 246, 255) // #EFF6FF
    doc.setLineWidth(0.35)
    doc.roundedRect(x, y - 4.5, 4.8, 5.8, 0.5, 0.5, 'FD')
    doc.setDrawColor(96, 165, 250)  // #60A5FA
    doc.line(x + 1.1, y - 3.0, x + 3.7, y - 3.0)
    doc.line(x + 1.1, y - 1.7, x + 3.7, y - 1.7)
    doc.line(x + 1.1, y - 0.4, x + 2.7, y - 0.4)
    doc.restoreGraphicsState()
  } catch (e) {}
}

/**
 * Builds the "Subjects" (Subject Strands Assessment) Page(s) for a student on the given jsPDF doc
 */
export const renderPypSubjectsPage = async (doc, {
  student = {},
  classSubjects = [],
  subjectStrandsMap = {},
  strandAssessmentsMap = {},
  logoBase64 = null,
  headerIconBase64 = null
}) => {
  const pw = doc.internal.pageSize.getWidth()   // 210mm
  const ph = doc.internal.pageSize.getHeight()  // 297mm
  const ml = 18
  const mr = 18
  const mt = 16
  const mb = 22
  const cw = pw - ml - mr // 174mm

  // Function to render page background, header box & watermark
  const renderHeaderAndBackground = () => {
    // 1. Watermark
    if (logoBase64) {
      try {
        doc.saveGraphicsState()
        doc.setGState(new doc.GState({ opacity: 0.05 }))
        const wmW = 105
        const imgProps = doc.getImageProperties(logoBase64)
        const wmH = (imgProps.height / imgProps.width) * wmW
        doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
        doc.restoreGraphicsState()
      } catch (e) {}
    }

    // 2. Header Box: "Subjects"
    let y = mt
    const boxH = 20
    doc.setDrawColor(20, 45, 85) // Navy border
    doc.setLineWidth(0.6)
    doc.rect(ml, y, cw, boxH)

    if (headerIconBase64) {
      try {
        const ext = headerIconBase64.includes('image/jpeg') ? 'JPEG' : 'PNG'
        doc.addImage(headerIconBase64, ext, ml + 4.5, y + 2.5, 15, 15)
      } catch (e) {}
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(17)
    doc.setTextColor(17, 24, 39) // #111827
    doc.text('Subjects', ml + 24, y + 12.8)

    return y + boxH + 8
  }

  let contentTopY = renderHeaderAndBackground()
  const contentBoxH = ph - mb - contentTopY - 2

  doc.setDrawColor(20, 45, 85)
  doc.setLineWidth(0.5)
  doc.rect(ml, contentTopY, cw, contentBoxH)

  let itemY = contentTopY + 10

  // Filter subjects that have at least one assessed strand for this student
  const activeSubjectsWithGradedStrands = classSubjects.map(sub => {
    const allStrands = subjectStrandsMap[sub.id] || []
    const gradedStrands = allStrands.filter(strand => {
      const rawRating = strandAssessmentsMap[`${student.user_id}_${sub.id}_${strand.id}`]?.rating
      return rawRating && rawRating !== 'N/A' && rawRating.trim() !== ''
    })
    return {
      ...sub,
      gradedStrands
    }
  }).filter(sub => sub.gradedStrands.length > 0)

  const MAX_SUBJECTS_PER_PAGE = 5
  let subjectsOnCurrentPage = 0

  if (activeSubjectsWithGradedStrands.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(11)
    doc.setTextColor(107, 114, 128)
    doc.text('No subject strand evaluations available for this semester.', ml + 10, itemY + 8)
  } else {
    for (let sIdx = 0; sIdx < activeSubjectsWithGradedStrands.length; sIdx++) {
      const subject = activeSubjectsWithGradedStrands[sIdx]
      const strands = subject.gradedStrands || []

      // Calculate required height for this subject block:
      // subject header (7.5mm) + each strand (4.5mm) + gap (7mm)
      const blockH = 7.5 + strands.length * 4.5 + 7
      if (subjectsOnCurrentPage >= MAX_SUBJECTS_PER_PAGE || (itemY + blockH > ph - mb - 8)) {
        // Render footer on current page
        renderPypReportFooter(doc)

        // Add new page
        doc.addPage()
        contentTopY = renderHeaderAndBackground()
        doc.setDrawColor(20, 45, 85)
        doc.setLineWidth(0.5)
        doc.rect(ml, contentTopY, cw, contentBoxH)
        itemY = contentTopY + 10
        subjectsOnCurrentPage = 0
      }

      // Subject Header Row
      const iconX = ml + 6
      drawMiniSubjectDocIcon(doc, iconX, itemY + 3.5)

      // Subject Name
      const textStartX = ml + 14
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11.5)
      doc.setTextColor(17, 24, 39)
      doc.text(subject.name, textStartX, itemY + 4)

      // "Student Progress" column label
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10.5)
      doc.setTextColor(31, 41, 55)
      const progressLabel = 'Student Progress'
      const progressW = doc.getTextWidth(progressLabel)
      doc.text(progressLabel, ml + cw - 8 - progressW, itemY + 4)

      itemY += 8.5

      // Strands list under this Subject
      for (const strand of strands) {
        const rawRating = strandAssessmentsMap[`${student.user_id}_${subject.id}_${strand.id}`]?.rating
        const rating = rawRating === PYP_NOT_GRADED
          ? PYP_NOT_GRADED_PDF_LABEL
          : ((rawRating && rawRating !== 'N/A') ? rawRating : '')

        // Strand Name
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(10)
        doc.setTextColor(31, 41, 55)
        doc.text(strand.name, textStartX, itemY + 3)

        // Student Rating
        const isNotGradedLabel = rating === PYP_NOT_GRADED_PDF_LABEL
        doc.setFont('helvetica', isNotGradedLabel ? 'italic' : 'normal')
        doc.setFontSize(isNotGradedLabel ? 9.5 : 10)
        doc.setTextColor(...(isNotGradedLabel ? [100, 116, 139] : [31, 41, 55]))
        const ratingW = doc.getTextWidth(rating)
        doc.text(rating, ml + cw - 8 - ratingW, itemY + 3)

        itemY += 4.8
      }

      itemY += 5.5 // Gap between subjects
      subjectsOnCurrentPage++
    }
  }

  // Render Footer on final subjects page
  renderPypReportFooter(doc)
}

/**
 * Builds the "Teacher's Comment" Page for a student on the given jsPDF doc
 */
export const renderPypTeacherCommentPage = async (doc, {
  student = {},
  commentText = '',
  logoBase64 = null,
  headerIconBase64 = null
}) => {
  const pw = doc.internal.pageSize.getWidth()   // 210mm
  const ph = doc.internal.pageSize.getHeight()  // 297mm
  const ml = 18
  const mr = 18
  const mt = 16
  const mb = 22
  const cw = pw - ml - mr // 174mm
  const maxBottomY = ph - mb // 275mm

  const drawWatermark = () => {
    if (!logoBase64) return
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 105
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 1. Watermark
  drawWatermark()

  // 2. Header Box: "Teacher's Comment"
  let y = mt
  const boxH = 20
  doc.setDrawColor(20, 45, 85) // Navy border
  doc.setLineWidth(0.6)
  doc.rect(ml, y, cw, boxH)

  if (headerIconBase64) {
    try {
      const ext = headerIconBase64.includes('image/jpeg') ? 'JPEG' : 'PNG'
      doc.addImage(headerIconBase64, ext, ml + 4.5, y + 2.5, 15, 15)
    } catch (e) {}
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.setTextColor(17, 24, 39) // #111827
  doc.text("Teacher's Comment", ml + 24, y + 12.8)

  // 3. Comment Content
  let textY = y + boxH + 12
  const maxTextW = cw

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10.5)
  doc.setTextColor(17, 24, 39) // #111827

  if (commentText && commentText.trim() !== '') {
    if (needsUnicodeCanvas(commentText) && typeof document !== 'undefined') {
      // Unicode path (CJK Chinese characters, Pinyin diacritics, etc.) via high-DPI justified canvas
      const fontSizePt = 10.5
      const lineHeightMm = 6
      const paragraphExtraGapMm = 3
      const fontFamily = 'Helvetica, Arial, "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "SimHei", sans-serif'
      const pxPerMm = 3.779528
      const cssWidth = maxTextW * pxPerMm
      const fontSizePx = fontSizePt * (96 / 72)

      const measureCanvas = document.createElement('canvas')
      const measureCtx = measureCanvas.getContext('2d')
      if (measureCtx) {
        measureCtx.font = `normal ${fontSizePx}px ${fontFamily}`
        const paragraphs = commentText.split(/\r?\n\r?\n|\n/).map((p) => p.trim()).filter(Boolean)
        const lineEntries = []

        for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
          const wrappedLines = wrapMixedText(paragraphs[pIdx], cssWidth, (s) => measureCtx.measureText(s).width)
          for (let lIdx = 0; lIdx < wrappedLines.length; lIdx++) {
            const isLastInPara = lIdx === wrappedLines.length - 1
            lineEntries.push({
              text: wrappedLines[lIdx],
              isLastInParagraph: isLastInPara,
              extraGapMm: isLastInPara && pIdx < paragraphs.length - 1 ? paragraphExtraGapMm : 0
            })
          }
        }

        // Paginate wrapped entries cleanly so long Unicode comments never overflow the footer
        let currentY = textY - 3.2
        let batch = []
        let batchHeightMm = 0
        const bufferMm = 6 / pxPerMm

        for (const entry of lineEntries) {
          const entryHeightMm = lineHeightMm + (entry.extraGapMm || 0)
          const availableMm = maxBottomY - currentY
          if (batch.length > 0 && batchHeightMm + entryHeightMm + bufferMm > availableMm) {
            drawUnicodeLineEntriesToPdf(doc, batch, ml, currentY, maxTextW, {
              fontSizePt,
              lineHeightMm,
              textColor: '#111827',
              fontFamily,
              justify: true
            })
            renderPypReportFooter(doc)
            doc.addPage()
            drawWatermark()
            currentY = mt + 4
            batch = []
            batchHeightMm = 0
          }
          batch.push(entry)
          batchHeightMm += entryHeightMm
        }

        if (batch.length > 0) {
          drawUnicodeLineEntriesToPdf(doc, batch, ml, currentY, maxTextW, {
            fontSizePt,
            lineHeightMm,
            textColor: '#111827',
            fontFamily,
            justify: true
          })
        }
      }
    } else {
      // Standard Latin-1 / WinAnsi path: sanitize curly quotes/dashes and justify natively
      const cleanComment = sanitizePdfText(commentText)
      const paragraphs = cleanComment.split(/\r?\n\r?\n|\n/)

      const ensureLineRoom = () => {
        if (textY > maxBottomY - 4) {
          renderPypReportFooter(doc)
          doc.addPage()
          drawWatermark()
          textY = mt + 8
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(10.5)
          doc.setTextColor(17, 24, 39)
        }
      }

      for (const para of paragraphs) {
        if (!para.trim()) continue

        const words = para.trim().split(/\s+/)
        const normalSpaceW = doc.getTextWidth(' ')
        let currentLine = []
        let currentLineWidth = 0

        for (const word of words) {
          const wWidth = doc.getTextWidth(word)
          const testWidth = currentLine.length === 0 ? wWidth : currentLineWidth + normalSpaceW + wWidth

          if (testWidth <= maxTextW) {
            currentLine.push(word)
            currentLineWidth = testWidth
          } else {
            ensureLineRoom()
            // Render justified line
            if (currentLine.length > 1) {
              const extraSpace = maxTextW - currentLineWidth
              const spaceIncrement = extraSpace / (currentLine.length - 1)
              let curX = ml
              for (let i = 0; i < currentLine.length; i++) {
                doc.text(currentLine[i], curX, textY)
                curX += doc.getTextWidth(currentLine[i]) + normalSpaceW + (i < currentLine.length - 1 ? spaceIncrement : 0)
              }
            } else if (currentLine.length === 1) {
              doc.text(currentLine[0], ml, textY)
            }

            textY += 6
            currentLine = [word]
            currentLineWidth = wWidth
          }
        }

        // Last line of paragraph (left-aligned)
        if (currentLine.length > 0) {
          ensureLineRoom()
          doc.text(currentLine.join(' '), ml, textY)
          textY += 9 // Space between paragraphs
        }
      }
    }
  } else {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(10.5)
    doc.setTextColor(107, 114, 128)
    doc.text('No homeroom teacher comments recorded for this semester.', ml, textY)
  }

  // 4. Render Footer
  renderPypReportFooter(doc)
}

/**
 * Builds the PYP Health Report Card as the final page of the PYP Student Report Card PDF
 */
export const renderPypHealthReportPage = async (doc, {
  studentName = '',
  studentDOB = '-',
  className = '',
  yearName = '',
  semesterLabel = '',
  semester = '',
  isNursery = false,
  preparedDate = '',
  healthData = null,
  nurseName = '',
  nurseSigBase64 = null,
  stampBase64 = null,
  logoBase64 = null
}) => {
  try {
    const pw = doc.internal.pageSize.getWidth()
    const ph = doc.internal.pageSize.getHeight()
    const ml = 18
    const mr = 18
    const mt = 14
    const cw = pw - ml - mr

    // 1. Watermark: Subtle school crest in the center background
    if (logoBase64) {
      try {
        const wmH = 75
        const wmProps = doc.getImageProperties(logoBase64)
        const wmW = (wmProps.width / wmProps.height) * wmH
        doc.saveGraphicsState()
        doc.setGState(new doc.GState({ opacity: 0.05 }))
        doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
        doc.restoreGraphicsState()
      } catch (e) {}
    }

    // 2. Top Header: Logo + Title + School Name + Divider Line
    let hy = mt
    if (logoBase64) {
      try {
        const logoH = 22
        const imgP = doc.getImageProperties(logoBase64)
        const logoW = (imgP.width / imgP.height) * logoH
        doc.addImage(logoBase64, 'PNG', ml, hy, logoW, logoH)
      } catch (e) {}
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(15)
    doc.setTextColor(17, 24, 39)
    doc.text('PYP HEALTH REPORT CARD', pw / 2, hy + 9.5, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(107, 114, 128)
    doc.text('Chung Chung Christian School', pw / 2, hy + 15.5, { align: 'center' })
    hy += 24

    doc.setDrawColor(209, 213, 219)
    doc.setLineWidth(0.35)
    doc.line(ml, hy, pw - mr, hy)
    hy += 3

    // 3. Student Information Metadata Table
    autoTable(doc, {
      startY: hy,
      body: [
        ['Name:', (studentName || '').toUpperCase()],
        ['DOB:', studentDOB || '-'],
        ['Class:', `${className || ''} - ${yearName || ''} ${semesterLabel || ''}`],
        ['Allergy:', healthData?.allergy || '-'],
      ],
      theme: 'plain',
      styles: {
        fontSize: 8.5,
        cellPadding: { top: 1.2, right: 3, bottom: 1.2, left: 3 },
        lineColor: [209, 213, 219],
        lineWidth: 0.25,
        textColor: [31, 41, 55]
      },
      columnStyles: {
        0: { cellWidth: 22, fontStyle: 'bold', textColor: [107, 114, 128] },
        1: { cellWidth: 'auto' }
      },
      margin: { left: ml, right: mr },
      pageBreak: 'avoid'
    })
    hy = doc.lastAutoTable.finalY + 4

    const hHalfW = (cw - 4) / 2
    const H_BLUE = [37, 99, 235]
    const H_HEAD_BG = [219, 234, 254]
    const H_HEAD_TX = [30, 64, 175]

    const drawSectionHdr = (x, y, w, label) => {
      doc.setFillColor(...H_BLUE)
      doc.rect(x, y, w, 6, 'F')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.5)
      doc.setTextColor(255, 255, 255)
      doc.text(label, x + w / 2, y + 4.2, { align: 'center' })
    }

    // 4. Physical Check & Growth Development (Side by Side)
    drawSectionHdr(ml, hy, hHalfW, 'PHYSICAL CHECK')
    drawSectionHdr(ml + hHalfW + 4, hy, hHalfW, 'GROWTH DEVELOPMENT')
    hy += 6

    // Left: Physical Check (Nursery: Sem 1 = Telinga, Rambut, Kuku, Gigi; Sem 2 = None. Non-Nursery: Sem 1 = Mata, Telinga, Gigi, TD; Sem 2 = Telinga)
    const isSemester2 = String(semester) === '2' || semesterLabel?.includes('2')
    let pcHead
    let pcRows
    let pcColStyles

    if (isNursery) {
      if (isSemester2) {
        // Nursery Semester 2: No physical examination
        pcHead = [['STATUS']]
        pcRows = [['No physical examination in Semester 2']]
        pcColStyles = { 0: { halign: 'center', textColor: [107, 114, 128], fontStyle: 'italic' } }
      } else {
        // Nursery Semester 1: Ear, Hair, Nails, Dental
        pcHead = [['MONTH', 'EAR', 'HAIR', 'NAILS', 'DENTAL']]
        pcRows = healthData?.physicalChecks && healthData.physicalChecks.length > 0
          ? healthData.physicalChecks.map(r => [
              r.month || '',
              r.ear || '',
              r.hair || '',
              r.nails || '',
              r.dental || ''
            ])
          : [['', '', '', '', '']]
        pcColStyles = {
          0: { halign: 'center' },
          1: { halign: 'center' },
          2: { halign: 'center' },
          3: { halign: 'center' },
          4: { halign: 'center' }
        }
      }
    } else {
      // PYP Non-Nursery (Primary / SD)
      if (isSemester2) {
        pcHead = [['MONTH', 'EAR']]
        pcRows = healthData?.physicalChecks && healthData.physicalChecks.length > 0
          ? healthData.physicalChecks.map(r => [r.month || '', r.ear || ''])
          : [['', '']]
        pcColStyles = {
          0: { cellWidth: 24, halign: 'center' },
          1: { halign: 'center' }
        }
      } else {
        pcHead = [['MONTH', 'EYE', 'EAR', 'DENTAL', 'BLOOD PRESSURE']]
        pcRows = healthData?.physicalChecks && healthData.physicalChecks.length > 0
          ? healthData.physicalChecks.map(r => [
              r.month || '',
              r.eye || '',
              r.ear || '',
              r.dental || '',
              r.blood_pressure || ''
            ])
          : [['', '', '', '', '']]
        pcColStyles = {
          0: { halign: 'center' },
          1: { halign: 'center' },
          2: { halign: 'center' },
          3: { halign: 'center' },
          4: { halign: 'center' }
        }
      }
    }

    autoTable(doc, {
      startY: hy,
      head: pcHead,
      body: pcRows,
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.8, textColor: [31, 41, 55], lineColor: [209, 213, 219], lineWidth: 0.25 },
      headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5, halign: 'center' },
      columnStyles: pcColStyles,
      tableWidth: hHalfW,
      margin: { left: ml, right: pw - ml - hHalfW },
      pageBreak: 'avoid'
    })
    const hPcY = doc.lastAutoTable.finalY

    // Right: Growth Development (Month, Weight, Height, and HC for Nursery)
    const gdHead = isNursery
      ? [['MONTH', 'WEIGHT (kg)', 'HEIGHT (cm)', 'HC (cm)']]
      : [['MONTH', 'WEIGHT (kg)', 'HEIGHT (cm)']]

    const gdRows = healthData?.growthRecords && healthData.growthRecords.length > 0
      ? healthData.growthRecords.map(r => (
          isNursery
            ? [
                r.month || '',
                r.weight != null ? String(r.weight) : '',
                r.height != null ? String(r.height) : '',
                r.head_circumference != null ? String(r.head_circumference) : (r.hc != null ? String(r.hc) : '')
              ]
            : [
                r.month || '',
                r.weight != null ? String(r.weight) : '',
                r.height != null ? String(r.height) : ''
              ]
        ))
      : [isNursery ? ['', '', '', ''] : ['', '', '']]

    autoTable(doc, {
      startY: hy,
      head: gdHead,
      body: gdRows,
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.8, textColor: [31, 41, 55], lineColor: [209, 213, 219], lineWidth: 0.25 },
      headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5, halign: 'center' },
      columnStyles: isNursery
        ? {
            0: { halign: 'center' },
            1: { halign: 'center' },
            2: { halign: 'center' },
            3: { halign: 'center' }
          }
        : {
            0: { halign: 'center' },
            1: { halign: 'center' },
            2: { halign: 'center' }
          },
      tableWidth: hHalfW,
      margin: { left: ml + hHalfW + 4, right: mr },
      pageBreak: 'avoid'
    })
    hy = Math.max(hPcY, doc.lastAutoTable.finalY) + 4

    // 5. Immunization Table (Full Width)
    drawSectionHdr(ml, hy, cw, 'IMMUNIZATION')
    hy += 6

    const immRows = healthData?.immunizations && healthData.immunizations.length > 0
      ? healthData.immunizations.map(r => [
          r.type || '',
          r.date ? new Date(r.date).toLocaleDateString('en-GB') : ''
        ])
      : [['', '']]

    autoTable(doc, {
      startY: hy,
      head: [['TYPE', 'DATE']],
      body: immRows,
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.8, textColor: [31, 41, 55], lineColor: [209, 213, 219], lineWidth: 0.25 },
      headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5, halign: 'center' },
      columnStyles: { 0: { cellWidth: cw * 0.65 }, 1: { cellWidth: cw * 0.35 } },
      margin: { left: ml, right: mr },
      pageBreak: 'avoid'
    })
    hy = doc.lastAutoTable.finalY + 4

    // 6. Health Record Table (Full Width)
    drawSectionHdr(ml, hy, cw, 'HEALTH RECORD')
    hy += 6

    const hrRows = healthData?.healthRecords && healthData.healthRecords.length > 0
      ? healthData.healthRecords.map(r => [
          r.month || '',
          r.date_day != null ? String(r.date_day) : '',
          r.chronology || '',
          r.treatment || ''
        ])
      : [['', '', '', '']]

    autoTable(doc, {
      startY: hy,
      head: [['MONTH', 'DATE', 'CHRONOLOGY', 'TREATMENT']],
      body: hrRows,
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.8, textColor: [31, 41, 55], lineColor: [209, 213, 219], lineWidth: 0.25, overflow: 'linebreak' },
      headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5, halign: 'center' },
      columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 14 }, 2: { cellWidth: 'auto' }, 3: { cellWidth: 44 } },
      margin: { left: ml, right: mr },
      pageBreak: 'avoid'
    })
    hy = doc.lastAutoTable.finalY + 4

    // 7. Notes (Left) + Nurse Signature & Stamp (Right)
    const notesColW = cw * 0.58
    const sigColW = cw * 0.38
    const sigColX = ml + cw - sigColW
    const hSigCX = sigColX + sigColW / 2

    const notesTextW = notesColW - 8
    const notesLines = healthData?.notes
      ? doc.splitTextToSize(healthData.notes.toUpperCase(), notesTextW)
      : []
    const sectionH = Math.max(notesLines.length * 4.2 + 12, 42)

    // Left Notes Box
    drawSectionHdr(ml, hy, notesColW, 'NOTES')
    const nbY = hy + 6
    const nbH = sectionH - 6
    doc.setFillColor(249, 250, 251)
    doc.rect(ml, nbY, notesColW, nbH, 'F')
    doc.setDrawColor(209, 213, 219)
    doc.setLineWidth(0.25)
    doc.rect(ml, nbY, notesColW, nbH)

    if (notesLines.length > 0) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7.5)
      doc.setTextColor(31, 41, 55)
      let ny = nbY + 4.5
      notesLines.forEach(line => {
        doc.text(line, ml + 4, ny)
        ny += 4.2
      })
    }

    // Right: Date + Signature + Stamp + Nurse Name
    const sigStartY = hy
    const displayDate = preparedDate || ''
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(17, 24, 39)
    if (displayDate) {
      doc.text('Surabaya, ' + displayDate, hSigCX, sigStartY + 4.5, { align: 'center' })
    }

    const sigImgY = sigStartY + 7
    if (nurseSigBase64) {
      try {
        const nsH = 15
        const nsProp = doc.getImageProperties(nurseSigBase64)
        const nsW = (nsProp.width / nsProp.height) * nsH
        doc.addImage(nurseSigBase64, 'PNG', hSigCX - nsW / 2, sigImgY, nsW, nsH)
      } catch (e) {}
    }
    if (stampBase64) {
      try {
        const stH = 17
        const stProp = doc.getImageProperties(stampBase64)
        const stW = (stProp.width / stProp.height) * stH
        doc.addImage(stampBase64, 'PNG', hSigCX - stW / 2 + 7, sigImgY, stW, stH)
      } catch (e) {}
    }

    const nameY = sigImgY + 17 + 2.5
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(17, 24, 39)
    doc.text(nurseName || '....................', hSigCX, nameY, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.text('(School Nurse)', hSigCX, nameY + 4, { align: 'center' })

    // 8. Render Standard PYP Footer (Address & Contact Info)
    renderPypReportFooter(doc)
  } catch (err) {
    console.error('Error rendering PYP Health Report page:', err)
  }
}

/**
 * Main handler to generate and open PYP Report PDF for a class & semester
 */
export const generatePypClassReportPDF = async ({
  classId,
  className,
  yearId,
  yearName,
  semester = '1',
  paperSize = 'a4',
  targetStudentId = null, // null | 'all' | student_user_id (number/string)
  customReportDate = null,
  downloadDirect = false,
  onLoading = () => {},
  onProgress = () => {},
  onError = () => {}
}) => {
  try {
    onLoading(true)
    onProgress(0, 1, 'Fetching class & student details...')

    // 1. Fetch Class details & Homeroom teacher(s)
    let classData = null
    const resClass = await supabase
      .from('kelas')
      .select('kelas_id, kelas_nama, kelas_user_id, kelas_user_id_2, kelas_unit_id, kelas_year_id, is_nursery')
      .eq('kelas_id', Number(classId))
      .single()

    if (resClass.error && resClass.error.message?.includes('kelas_user_id_2')) {
      const resFallback = await supabase
        .from('kelas')
        .select('kelas_id, kelas_nama, kelas_user_id, kelas_unit_id, kelas_year_id, is_nursery')
        .eq('kelas_id', Number(classId))
        .single()
      classData = resFallback.data
    } else {
      classData = resClass.data
    }

    const isNurseryClass = Boolean(classData?.is_nursery)
    const activeClassName = className || classData?.kelas_nama || ''

    let homeroomTeachers = []
    const teacherIds = [classData?.kelas_user_id, classData?.kelas_user_id_2].filter(Boolean)
    if (teacherIds.length > 0) {
      const { data: teachersData } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang')
        .in('user_id', teacherIds)

      if (teachersData && teachersData.length > 0) {
        teacherIds.forEach(id => {
          const t = teachersData.find(u => u.user_id === id)
          if (t) {
            homeroomTeachers.push(`${t.user_nama_depan || ''} ${t.user_nama_belakang || ''}`.trim())
          }
        })
      }
    }

    // 2. Fetch Students in Class via detail_siswa and users (per DATABASE_SCHEMA.md)
    const { data: detailSiswaData, error: dsErr } = await supabase
      .from('detail_siswa')
      .select('detail_siswa_id, detail_siswa_user_id')
      .eq('detail_siswa_kelas_id', Number(classId))

    if (dsErr) {
      console.warn('Error querying detail_siswa:', dsErr)
    }

    let students = []
    if (detailSiswaData && detailSiswaData.length > 0) {
      const userIds = [...new Set(detailSiswaData.map(ds => ds.detail_siswa_user_id).filter(Boolean))]
      if (userIds.length > 0) {
        const { data: usersData, error: uErr } = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, user_birth_date, user_tanggal_lahir, resign_date')
          .in('user_id', userIds)

        if (!uErr && usersData) {
          const userMap = new Map()
          usersData.forEach(u => userMap.set(u.user_id, u))

          students = detailSiswaData.map(ds => {
            const u = userMap.get(ds.detail_siswa_user_id)
            return {
              detail_siswa_id: ds.detail_siswa_id,
              user_id: ds.detail_siswa_user_id,
              user_nama_depan: u?.user_nama_depan || '',
              user_nama_belakang: u?.user_nama_belakang || '',
              user_birth_date: u?.user_tanggal_lahir || u?.user_birth_date || null,
              resign_date: u?.resign_date || null
            }
          }).sort((a, b) => (a.user_nama_depan || '').localeCompare(b.user_nama_depan || ''))
        }
      }
    }

    if (students.length === 0) {
      alert('Tidak ada siswa terdaftar pada kelas ini untuk dicetak.')
      return
    }

    // Filter to single target student if requested
    if (targetStudentId && targetStudentId !== 'all') {
      const singleMatch = students.filter(s => String(s.user_id) === String(targetStudentId))
      if (singleMatch.length > 0) {
        students = singleMatch
      }
    }

    // 3. Fetch Mentor Comment / Attendance records for these students
    const studentUserIds = students.map(s => s.user_id).filter(id => id > 0)
    let attendanceMap = {}
    let homeroomCommentsMap = {}
    if (studentUserIds.length > 0) {
      const { data: mentorComments } = await supabase
        .from('mentor_comment')
        .select('student_user_id, comment_text, absent, present, late, excused')
        .eq('kelas_id', Number(classId))
        .eq('semester', Number(semester))
        .in('student_user_id', studentUserIds)

      for (const mc of (mentorComments || [])) {
        attendanceMap[mc.student_user_id] = {
          absent: mc.absent ?? 0,
          present: mc.present ?? 0,
          late: mc.late ?? 0,
          excused: mc.excused ?? 0
        }
        if (mc.comment_text && mc.comment_text.trim() !== '') {
          homeroomCommentsMap[mc.student_user_id] = mc.comment_text.trim()
        }
      }
    }

    // Override with live PYP Daily Attendance from Semester 2 (2026/2027) onwards when records exist
    let effectiveYearName = yearName
    if (!effectiveYearName && (yearId || classData?.kelas_year_id)) {
      const { data: yrRow } = await supabase
        .from('year')
        .select('year_name')
        .eq('year_id', Number(yearId || classData.kelas_year_id))
        .single()
      effectiveYearName = yrRow?.year_name || ''
    }
    const { enabled: autoAttEnabled, byUserId: autoAttByUser } = await fetchPypSemesterAttendanceByUserId({
      kelasId: classId,
      yearName: effectiveYearName,
      semester,
      students
    })
    if (autoAttEnabled && autoAttByUser.size > 0) {
      for (const st of students) {
        const autoCounts = autoAttByUser.get(Number(st.user_id))
        if (autoCounts && autoCounts.totalRows > 0) {
          attendanceMap[st.user_id] = {
            absent: autoCounts.absent,
            present: autoCounts.present,
            late: autoCounts.late,
            excused: autoCounts.excused
          }
        }
      }
    }

    // 4. Fetch PYP Report Settings strictly from /settings/unit (per DATABASE_SCHEMA.md)
    let principalName = ''
    let principalTitle = ''
    let preparedDate = ''
    let signatureUrl = null
    let stampUrl = null
    let reportGreeting = null

    try {
      const unitIdToUse = classData?.kelas_unit_id || 1

      // Strictly query report_settings table (configured via /settings/unit)
      let rs = null
      if (yearId) {
        const { data: matchedRs } = await supabase
          .from('report_settings')
          .select('principal_name, principal_title, report_greeting_s1, report_greeting_s2, report_date_s1, report_date_s2, signature_principal_url, stamp_url')
          .eq('unit_id', unitIdToUse)
          .eq('year_id', Number(yearId))
          .limit(1)
        if (matchedRs && matchedRs.length > 0) rs = matchedRs[0]
      }

      if (!rs) {
        const { data: fallbackRs } = await supabase
          .from('report_settings')
          .select('principal_name, principal_title, report_greeting_s1, report_greeting_s2, report_date_s1, report_date_s2, signature_principal_url, stamp_url')
          .eq('unit_id', unitIdToUse)
          .order('id', { ascending: false })
          .limit(1)
        if (fallbackRs && fallbackRs.length > 0) rs = fallbackRs[0]
      }

      if (rs) {
        if (rs.principal_name && rs.principal_name.trim() !== '') {
          principalName = rs.principal_name.trim()
        }
        if (rs.principal_title && rs.principal_title.trim() !== '') {
          principalTitle = rs.principal_title.trim()
        }
        if (rs.signature_principal_url && rs.signature_principal_url.trim() !== '') {
          signatureUrl = rs.signature_principal_url.trim()
        }
        if (rs.stamp_url && rs.stamp_url.trim() !== '') {
          stampUrl = rs.stamp_url.trim()
        }
        const greeting = semester === '1' ? rs.report_greeting_s1 : rs.report_greeting_s2
        if (greeting && greeting.trim() !== '') {
          reportGreeting = greeting.trim()
        }
        const rawDate = semester === '1' ? rs.report_date_s1 : rs.report_date_s2
        if (rawDate) {
          preparedDate = new Date(rawDate + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
        }
      }
    } catch (e) {
      console.warn('Error querying report_settings from /settings/unit:', e)
    }

    // Override with custom user-selected report date if provided
    if (customReportDate) {
      try {
        const dateObj = new Date(customReportDate + (customReportDate.includes('T') ? '' : 'T00:00:00'))
        if (!isNaN(dateObj.getTime())) {
          preparedDate = dateObj.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
        }
      } catch (e) {
        console.warn('Custom date parsing fallback:', e)
      }
    }

    // 4.1 Fetch School Nurse details for Health Report
    let nurseName = ''
    let nurseSignatureUrl = null
    try {
      const { data: nurseRoles } = await supabase.from('role').select('role_id').eq('is_nurse', true)
      if (nurseRoles && nurseRoles.length > 0) {
        const nurseRoleIds = nurseRoles.map(r => r.role_id)
        const { data: nurseUser } = await supabase
          .from('users')
          .select('user_nama_depan, user_nama_belakang, signature_url')
          .in('user_role_id', nurseRoleIds)
          .limit(1)
          .maybeSingle()
        if (nurseUser) {
          nurseName = `${nurseUser.user_nama_depan || ''} ${nurseUser.user_nama_belakang || ''}`.trim()
          nurseSignatureUrl = nurseUser.signature_url || null
        }
      }
    } catch (e) {
      console.warn('Error querying school nurse details:', e)
    }

    // 4.2 Fetch Health Report Cards for all students in batch
    let healthDataMap = {}
    if (studentUserIds.length > 0 && yearId) {
      try {
        const { data: hrCards } = await supabase
          .from('health_report_card')
          .select('*')
          .in('student_user_id', studentUserIds)
          .eq('year_id', Number(yearId))
          .eq('semester', Number(semester))

        if (hrCards && hrCards.length > 0) {
          const hrCardIds = hrCards.map(h => h.id)
          const [pcRes, gdRes, immRes, hrRes] = await Promise.all([
            supabase.from('health_physical_check').select('*').in('health_report_id', hrCardIds).order('id'),
            supabase.from('health_growth_development').select('*').in('health_report_id', hrCardIds).order('id'),
            supabase.from('health_immunization').select('*').in('health_report_id', hrCardIds).order('id'),
            supabase.from('health_record').select('*').in('health_report_id', hrCardIds).order('id')
          ])

          for (const card of hrCards) {
            healthDataMap[card.student_user_id] = {
              allergy: card.allergy || '',
              notes: card.notes || '',
              reportType: card.report_type || 'PYP',
              physicalChecks: (pcRes.data || []).filter(r => r.health_report_id === card.id),
              growthRecords: (gdRes.data || []).filter(r => r.health_report_id === card.id),
              immunizations: (immRes.data || []).filter(r => r.health_report_id === card.id),
              healthRecords: (hrRes.data || []).filter(r => r.health_report_id === card.id)
            }
          }
        }
      } catch (err) {
        console.warn('Error fetching health report batch in PYP PDF generator:', err)
      }
    }

    // 5. Fetch Units of Inquiry for this class in this semester
    const semNum = parseInt(semester, 10) || 1
    let classUnits = []
    try {
      const { data: dedicatedUnits } = await supabase
        .from('pyp_unit')
        .select('*')
        .eq('kelas_id', Number(classId))
        .eq('semester', semNum)
        .or('is_deleted.eq.0,is_deleted.is.null')
        .order('id', { ascending: true })

      if (dedicatedUnits && dedicatedUnits.length > 0) {
        classUnits = dedicatedUnits
      } else {
        // Fallback: Check if there are units without semester column populated
        const { data: allDedicated } = await supabase
          .from('pyp_unit')
          .select('*')
          .eq('kelas_id', Number(classId))
          .or('is_deleted.eq.0,is_deleted.is.null')
          .order('id', { ascending: true })

        if (allDedicated && allDedicated.length > 0) {
          classUnits = allDedicated.filter(u => Number(u.semester || 1) === semNum)
        }
      }
    } catch (e) {
      console.warn('Error querying class units for PYP report:', e)
    }

    // Strict: only use pyp_unit rows belonging to this class & semester (no MYP topic fallback)

    // Fetch LOI & Key Concept pivots for the units
    const unitIds = classUnits.map(u => u.id)
    let unitLoiMap = {}
    let unitKcMap = {}
    const unitAtlMap = {}

    if (unitIds.length > 0) {
      try {
        const [resLoiPiv, resKcPiv, resAtlPiv, resLoiList, resKcList, resAtlList] = await Promise.all([
          supabase.from('pyploiunit').select('*').in('unitId', unitIds).or('is_deleted.eq.0,is_deleted.is.null'),
          supabase.from('pypkcunit').select('*').in('unitId', unitIds).or('is_deleted.eq.0,is_deleted.is.null'),
          supabase.from('pypatlsunit').select('*').in('unitId', unitIds).or('is_deleted.eq.0,is_deleted.is.null'),
          supabase.from('pyp_loi_list').select('*').or('is_deleted.eq.0,is_deleted.is.null'),
          supabase.from('pyp_kc_list').select('*').or('is_deleted.eq.0,is_deleted.is.null'),
          supabase.from('pyp_atls_list').select('*').or('is_deleted.eq.0,is_deleted.is.null')
        ])

        const loiMap = {}
        if (resLoiList.data) resLoiList.data.forEach(l => { loiMap[l.id] = l.name })

        const atlMap = {}
        if (resAtlList.data) resAtlList.data.forEach(a => { atlMap[a.id] = a })

        const kcMap = {}
        if (resKcList.data) {
          await Promise.all(resKcList.data.map(async (k) => {
            let b64 = null
            const customImgUrl = k.image_url || (k.icon && (k.icon.startsWith('http') || k.icon.startsWith('/') || k.icon.startsWith('data:')) ? k.icon : null)
            if (customImgUrl) {
              b64 = await loadImgBase64(customImgUrl)
            }
            kcMap[k.id] = { ...k, iconBase64: b64 }
          }))
        }

        if (resLoiPiv.data) {
          resLoiPiv.data.forEach(p => {
            if (!unitLoiMap[p.unitId]) unitLoiMap[p.unitId] = []
            if (loiMap[p.loiId]) unitLoiMap[p.unitId].push(loiMap[p.loiId])
          })
        }

        if (resKcPiv.data) {
          resKcPiv.data.forEach(p => {
            if (!unitKcMap[p.unitId]) unitKcMap[p.unitId] = []
            if (kcMap[p.kcId]) unitKcMap[p.unitId].push(kcMap[p.kcId])
          })
        }

        if (resAtlPiv.data) {
          resAtlPiv.data.forEach(p => {
            if (!unitAtlMap[p.unitId]) unitAtlMap[p.unitId] = []
            const matched = atlMap[p.atlId]
            unitAtlMap[p.unitId].push({
              atlId: p.atlId,
              name: matched?.name || `ATL #${p.atlId}`,
              sub_skill: matched?.sub_skill || '',
              deskripsi: matched?.deskripsi || '',
              keterangan: p.keterangan || matched?.deskripsi || matched?.sub_skill || ''
            })
          })
        }

        // Build list of all ATL skills linked to units in this semester
        var semesterAtlItems = []
        for (let i = 0; i < classUnits.length; i++) {
          const u = classUnits[i]
          const atls = unitAtlMap[u.id] || []
          for (const a of atls) {
            semesterAtlItems.push({
              unitId: u.id,
              unitTitle: u.title || `Unit ${i + 1}`,
              unitIndex: u.order_index || (i + 1),
              atlId: a.atlId,
              atlName: a.name,
              keterangan: a.keterangan || ''
            })
          }
        }
      } catch (e) {
        console.warn('Error loading LOI/KC/ATL pivots for POI & ATL pages:', e)
      }
    }

    // 5.1 Fetch Student Unit & ATL Assessments (paginated via fetchAllRows to bypass 1000-row ceiling)
    let unitAssessmentsMap = {}
    let atlAssessmentsMap = {}
    if (unitIds.length > 0) {
      try {
        const [uAssessRows, aAssessRows] = await Promise.all([
          fetchAllRows((from, to) =>
            supabase
              .from('pyp_unit_assessment')
              .select('*')
              .in('unit_id', unitIds)
              .order('id', { ascending: true })
              .range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase
              .from('pyp_atl_assessment')
              .select('*')
              .in('unit_id', unitIds)
              .order('id', { ascending: true })
              .range(from, to)
          )
        ])

        uAssessRows.forEach(row => {
          unitAssessmentsMap[`${row.student_id}_${row.unit_id}`] = row
        })
        aAssessRows.forEach(row => {
          atlAssessmentsMap[`${row.student_id}_${row.unit_id}_${row.atl_id}`] = row
        })
      } catch (e) {
        console.warn('Error loading unit/ATL assessments for report PDF:', e)
      }
    }

    // 5.2 Fetch PYP Subjects, Strands, and Student Strand Assessments for this Class & Semester
    let classSubjects = []
    let subjectStrandsMap = {}
    let strandAssessmentsMap = {}

    try {
      // 1. Get subjects strictly assigned to this class
      const { data: subjectClassRows } = await supabase
        .from('pyp_subject_class')
        .select('subject_id')
        .eq('kelas_id', Number(classId))

      const assignedSubjectIds = (subjectClassRows || []).map(r => r.subject_id)

      if (assignedSubjectIds.length > 0) {
        const { data: subjectsData } = await supabase
          .from('pyp_subject')
          .select('*')
          .eq('is_active', true)
          .in('id', assignedSubjectIds)
          .order('order_index', { ascending: true })
        classSubjects = subjectsData || []
      } else {
        classSubjects = []
      }

      const pypSubjectIds = classSubjects.map(s => s.id)

      if (pypSubjectIds.length > 0) {
        const [strandsData, strandClassRows, strandAssessData, finalOverrideRows] = await Promise.all([
          fetchAllRows((from, to) =>
            supabase
              .from('pyp_subject_strand')
              .select('*')
              .in('subject_id', pypSubjectIds)
              .eq('is_active', true)
              .order('order_index', { ascending: true })
              .order('id', { ascending: true })
              .range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase
              .from('pyp_subject_strand_class')
              .select('strand_id, kelas_id, semester, order_index')
              .eq('kelas_id', Number(classId))
              .in('semester', [String(semester), 'all'])
              .order('order_index', { ascending: true })
              .range(from, to)
          ).catch(() => []),
          fetchAllRows((from, to) =>
            supabase
              .from('pyp_strand_assessment')
              .select('*')
              .eq('kelas_id', Number(classId))
              .eq('year_id', Number(yearId))
              .eq('semester', Number(semester))
              .in('subject_id', pypSubjectIds)
              .order('id', { ascending: true })
              .range(from, to)
          ),
          fetchStrandFinalOverridesSafe({ classId, yearId, semester, pypSubjectIds })
        ])

        const classStrandMap = new Map()
        for (const sc of strandClassRows) {
          classStrandMap.set(Number(sc.strand_id), sc)
        }

        for (const strand of strandsData) {
          const classMapping = classStrandMap.get(Number(strand.id))
          if (!classMapping) continue // Strict per-class: only include strands assigned to this class & semester
          if (!subjectStrandsMap[strand.subject_id]) subjectStrandsMap[strand.subject_id] = []
          subjectStrandsMap[strand.subject_id].push({
            ...strand,
            semester: classMapping.semester,
            order_index: classMapping.order_index ?? strand.order_index
          })
        }

        for (const sid of Object.keys(subjectStrandsMap)) {
          subjectStrandsMap[sid].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
        }

        // Resolve per-unit averages + explicit semester final manual overrides per (student, subject, strand)
        const activeUnitIdSet = new Set(unitIds.map(id => Number(id)))
        populateResolvedStrandAssessmentsMap({
          targetMap: strandAssessmentsMap,
          strandAssessData,
          finalOverrideRows,
          activeUnitIdSet,
          classStrandMap
        })
      }
    } catch (e) {
      console.warn('Error loading PYP subjects/strands/assessments for report PDF:', e)
    }

    // 6. Load Logos & Page Icons Base64
    const [
      logoBase64,
      descriptorIconBase64,
      ibLogoBase64,
      lpHeaderIconBase64,
      lpDiagramBase64,
      iconBalanced,
      iconCaring,
      iconCommunicators,
      iconInquirers,
      iconKnowledgeable,
      iconOpenMinded,
      iconPrincipled,
      iconReflective,
      iconRiskTakers,
      iconThinkers,
      poiHeaderIconBase64,
      poiCiIconBase64,
      poiLoiIconBase64,
      poiKeyIconBase64,
      kcHeadingBase64,
      kcFormBase64,
      kcFuncBase64,
      kcCausBase64,
      kcChanBase64,
      kcConnBase64,
      kcPerspBase64,
      kcRespBase64,
      atlHeaderIconBase64,
      subjectHeaderIconBase64,
      teacherCommentHeaderIconBase64,
      stampBase64,
      nurseSigBase64
    ] = await Promise.all([
      loadImgBase64('/images/login-logo.png'),
      loadImgBase64('/images/pyp-descriptor-icon.png'),
      loadImgBase64('/images/ib-pyp-logo.jpg'),
      loadImgBase64('/images/lp-header-icon.jpg'),
      loadImgBase64('/images/lp-diagram.jpg'),
      loadImgBase64('/images/lp-balanced.jpg'),
      loadImgBase64('/images/lp-caring.jpg'),
      loadImgBase64('/images/lp-communicators.jpg'),
      loadImgBase64('/images/lp-inquirers.jpg'),
      loadImgBase64('/images/lp-knowledgeable.jpg'),
      loadImgBase64('/images/lp-open-minded.jpg'),
      loadImgBase64('/images/lp-principled.jpg'),
      loadImgBase64('/images/lp-reflective.jpg'),
      loadImgBase64('/images/lp-risk-takers.jpg'),
      loadImgBase64('/images/lp-thinkers.jpg'),
      loadImgBase64('/images/poi-header-icon.jpg') || loadImgBase64('/images/poi-header-icon.png'),
      loadImgBase64('/images/poi-ci-icon.jpg') || loadImgBase64('/images/poi-ci-icon.png'),
      loadImgBase64('/images/poi-loi-icon.jpg') || loadImgBase64('/images/poi-loi-icon.png'),
      loadImgBase64('/images/poi-key-icon.jpg') || loadImgBase64('/images/poi-key-icon.png'),
      loadImgBase64('/images/kc_heading.jpg'),
      loadImgBase64('/images/kc_form.jpg'),
      loadImgBase64('/images/kc_function.jpg'),
      loadImgBase64('/images/kc_causation.jpg'),
      loadImgBase64('/images/kc_change.jpg'),
      loadImgBase64('/images/kc_connection.jpg'),
      loadImgBase64('/images/kc_perspective.jpg'),
      loadImgBase64('/images/kc_responsibility.jpg'),
      loadImgBase64('/images/atl-header-icon.jpg') || loadImgBase64('/images/atl-header-icon.png'),
      loadImgBase64('/images/subject-header-icon.jpg') || loadImgBase64('/images/subject-header-icon.png'),
      loadImgBase64('/images/teacher-comment-header-icon.png') || loadImgBase64('/images/teacher-comment-header-icon.jpg'),
      stampUrl ? loadImgBase64(stampUrl) : null,
      nurseSignatureUrl ? loadImgBase64(nurseSignatureUrl) : null
    ])

    const lpIcons = {
      balanced: iconBalanced,
      caring: iconCaring,
      communicators: iconCommunicators,
      inquirers: iconInquirers,
      knowledgeable: iconKnowledgeable,
      'open-minded': iconOpenMinded,
      principled: iconPrincipled,
      reflective: iconReflective,
      'risk-takers': iconRiskTakers,
      thinkers: iconThinkers
    }

    const sectionIcons = {
      ci: poiCiIconBase64,
      loi: poiLoiIconBase64,
      key: kcHeadingBase64 || poiKeyIconBase64
    }

    const kcIcons = {
      form: kcFormBase64,
      function: kcFuncBase64,
      causation: kcCausBase64,
      change: kcChanBase64,
      connection: kcConnBase64,
      perspective: kcPerspBase64,
      responsibility: kcRespBase64,
      kc_form: kcFormBase64,
      kc_function: kcFuncBase64,
      kc_causation: kcCausBase64,
      kc_change: kcChanBase64,
      kc_connection: kcConnBase64,
      kc_perspective: kcPerspBase64,
      kc_responsibility: kcRespBase64
    }

    // Helper to generate a complete multi-page PYP Report PDF for a single student
    const generateStudentPdfDoc = async (st) => {
      const doc = new jsPDF('portrait', 'mm', paperSize || 'a4')
      const fullName = `${st.user_nama_depan || ''} ${st.user_nama_belakang || ''}`.trim()
      const att = attendanceMap[st.user_id] || { absent: 0, present: 0, late: 0, excused: 0 }

      // ── Page 1: Student Details, Message to Parents, Signature, Attendance ──
      await renderPypReportPage1(doc, {
        studentName: fullName,
        gradeName: activeClassName,
        homeroomTeachers: homeroomTeachers,
        semester: semester,
        yearName: yearName || '',
        preparedDate: preparedDate,
        principalName: principalName,
        principalTitle: principalTitle,
        signatureUrl: signatureUrl,
        reportGreeting: reportGreeting,
        logoBase64: logoBase64,
        ibLogoBase64: ibLogoBase64,
        attendance: att
      })

      // ── Page 2: Student Progress Descriptor ──
      doc.addPage()
      await renderPypReportPage2(doc, {
        logoBase64: logoBase64,
        descriptorIconBase64: descriptorIconBase64
      })

      // ── Page 3: IB Learner Profile (Part 1) ──
      doc.addPage()
      await renderPypReportPage3(doc, {
        logoBase64: logoBase64,
        headerIconBase64: lpHeaderIconBase64,
        diagramBase64: lpDiagramBase64,
        icons: lpIcons
      })

      // ── Page 4: IB Learner Profile (Part 2: Risk-takers & Thinkers) ──
      doc.addPage()
      await renderPypReportPage4(doc, {
        logoBase64: logoBase64,
        headerIconBase64: lpHeaderIconBase64,
        diagramBase64: lpDiagramBase64,
        icons: lpIcons
      })

      // ── Page 5+: Programme of Inquiry (1 page per Unit in this semester) ──
      for (const unit of classUnits) {
        const savedUnitRow = unitAssessmentsMap[`${st.user_id}_${unit.id}`] || null
        const unitAtlRatings = (unitAtlMap[unit.id] || []).map(
          a => atlAssessmentsMap[`${st.user_id}_${unit.id}_${a.atlId}`]?.rating || 'N/A'
        )
        const resolvedUnit = resolveEffectiveUnitRating({
          savedUnitRow,
          atlRatings: unitAtlRatings
        })
        const rawUnitRating = resolvedUnit.rating || ''
        doc.addPage()
        await renderPypProgrammeOfInquiryPage(doc, {
          unit: unit,
          lois: unitLoiMap[unit.id] || [],
          kcs: unitKcMap[unit.id] || [],
          rating: rawUnitRating === PYP_NOT_GRADED
            ? PYP_NOT_GRADED_PDF_LABEL
            : ((rawUnitRating && rawUnitRating !== 'N/A') ? rawUnitRating : ''),
          logoBase64: logoBase64,
          headerIconBase64: poiHeaderIconBase64,
          sectionIcons: sectionIcons,
          kcIcons: kcIcons
        })
      }

      // ── Page: Approaches to Learning (ATL Skills evaluated in this semester) ──
      if (semesterAtlItems && semesterAtlItems.length > 0) {
        doc.addPage()
        await renderPypApproachesToLearningPage(doc, {
          student: st,
          semesterAtlItems: semesterAtlItems,
          atlAssessmentsMap: atlAssessmentsMap,
          logoBase64: logoBase64,
          headerIconBase64: atlHeaderIconBase64 || poiHeaderIconBase64 || lpHeaderIconBase64,
          lpIcons: lpIcons
        })
      }

      // ── Page: Subjects (Subject Strands Assessment in this semester) ──
      // Only include subjects that have at least one assessed/graded strand for this student
      const studentAssessedSubjects = classSubjects.map(sub => {
        const allStrands = subjectStrandsMap[sub.id] || []
        const gradedStrands = allStrands.filter(strand => {
          const rawRating = strandAssessmentsMap[`${st.user_id}_${sub.id}_${strand.id}`]?.rating
          return rawRating && rawRating !== 'N/A' && rawRating.trim() !== ''
        })
        return {
          ...sub,
          gradedStrands
        }
      }).filter(sub => sub.gradedStrands.length > 0)

      if (studentAssessedSubjects.length > 0) {
        doc.addPage()
        await renderPypSubjectsPage(doc, {
          student: st,
          classSubjects: studentAssessedSubjects,
          subjectStrandsMap: subjectStrandsMap,
          strandAssessmentsMap: strandAssessmentsMap,
          logoBase64: logoBase64,
          headerIconBase64: subjectHeaderIconBase64 || poiHeaderIconBase64 || lpHeaderIconBase64
        })
      }

      // ── Page: Teacher's Comment (Homeroom Teacher Holistic Comment) ──
      const studentCommentText = homeroomCommentsMap[st.user_id] || ''
      if (studentCommentText) {
        doc.addPage()
        await renderPypTeacherCommentPage(doc, {
          student: st,
          commentText: studentCommentText,
          logoBase64: logoBase64,
          headerIconBase64: teacherCommentHeaderIconBase64 || poiHeaderIconBase64 || lpHeaderIconBase64
        })
      }

      // ── Page: PYP Health Report Card (Final Page) ──
      const studentHealthData = healthDataMap[st.user_id] || {
        allergy: '',
        notes: '',
        reportType: 'PYP',
        physicalChecks: [],
        growthRecords: [],
        immunizations: [],
        healthRecords: []
      }

      doc.addPage()
      await renderPypHealthReportPage(doc, {
        studentName: fullName,
        studentDOB: st.user_birth_date
          ? new Date(st.user_birth_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
          : '-',
        className: activeClassName,
        yearName: yearName || '',
        semesterLabel: semester === '1' ? 'Semester 1' : 'Semester 2',
        semester: semester,
        isNursery: isNurseryClass,
        preparedDate: preparedDate,
        healthData: studentHealthData,
        nurseName: nurseName,
        nurseSigBase64: nurseSigBase64,
        stampBase64: stampBase64,
        logoBase64: logoBase64
      })

      // Stamp page numbers into footer: "Page X of Y"
      const totalStudentPages = doc.internal.getNumberOfPages()
      for (let p = 1; p <= totalStudentPages; p++) {
        doc.setPage(p)
        renderPypFooterPageNumber(doc, `Page ${p} of ${totalStudentPages}`)
      }
      doc.setPage(totalStudentPages)

      return doc
    }

    // 7. Output Result: Single PDF preview/download for 1 student, or ZIP archive for multiple students
    if (students.length === 1) {
      const fullName = `${students[0].user_nama_depan || ''} ${students[0].user_nama_belakang || ''}`.trim() || 'Student'
      onProgress(1, 1, `Generating report for ${students[0].user_nama_depan || 'Student'}...`)
      const doc = await generateStudentPdfDoc(students[0])
      if (downloadDirect) {
        const safeName = fullName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim().replace(/\s+/g, '_') || 'Student'
        const safeClassName = activeClassName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim().replace(/\s+/g, '_') || 'Class'
        doc.save(`Report-PYP-${safeName}-${safeClassName}-Sem${semester}.pdf`)
      } else {
        const pdfBlob = doc.output('blob')
        const pdfUrl = URL.createObjectURL(pdfBlob)
        window.open(pdfUrl, '_blank')
      }
    } else {
      const zip = new JSZip()
      let generated = 0

      for (let i = 0; i < students.length; i++) {
        const st = students[i]
        const fullName = `${st.user_nama_depan || ''} ${st.user_nama_belakang || ''}`.trim() || `Student-${i + 1}`
        
        onProgress(i + 1, students.length, `${fullName} (${i + 1}/${students.length})`)
        await yieldToMain(25)

        const doc = await generateStudentPdfDoc(st)
        const pdfBlob = doc.output('blob')
        const safeName = fullName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim() || `Student-${i + 1}`
        zip.file(`${safeName}.pdf`, pdfBlob)
        generated++

        await yieldToMain(10)
      }

      if (generated === 0) {
        alert('Tidak ada data siswa untuk digenerate')
        return
      }

      onProgress(students.length, students.length, 'Creating ZIP archive...')
      await yieldToMain(30)
      const zipBlob = await zip.generateAsync(
        { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } },
        (metadata) => {
          if (metadata.percent) {
            onProgress(students.length, students.length, `Creating ZIP (${Math.round(metadata.percent)}%)...`)
          }
        }
      )
      const zipUrl = URL.createObjectURL(zipBlob)
      const a = document.createElement('a')
      a.href = zipUrl
      const safeClassName = activeClassName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim() || 'Class'
      a.download = `Report-PYP-${safeClassName}-Semester-${semester}.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(zipUrl)
    }
  } catch (err) {
    console.error('Error generating PYP report PDF/ZIP:', err)
    onError(err)
  } finally {
    onLoading(false)
  }
}

/**
 * Fetches all class & student data required for fast HTML pop-up preview of PYP Reports
 * without generating heavy PDFs or preloading 15+ base64 images.
 */
export const fetchPypClassReportPreviewData = async ({
  classId,
  className,
  yearId,
  yearName,
  semester = '1',
}) => {
  // 1. Class details & Homeroom teacher(s)
  let classData = null
  const resClass = await supabase
    .from('kelas')
    .select('kelas_id, kelas_nama, kelas_user_id, kelas_user_id_2, kelas_unit_id, kelas_year_id, is_nursery')
    .eq('kelas_id', Number(classId))
    .single()

  if (resClass.error && resClass.error.message?.includes('kelas_user_id_2')) {
    const resFallback = await supabase
      .from('kelas')
      .select('kelas_id, kelas_nama, kelas_user_id, kelas_unit_id, kelas_year_id, is_nursery')
      .eq('kelas_id', Number(classId))
      .single()
    classData = resFallback.data
  } else {
    classData = resClass.data
  }

  const isNurseryClass = Boolean(classData?.is_nursery)
  const activeClassName = className || classData?.kelas_nama || ''

  const homeroomTeachers = []
  const teacherIds = [classData?.kelas_user_id, classData?.kelas_user_id_2].filter(Boolean)
  if (teacherIds.length > 0) {
    const { data: teachersData } = await supabase
      .from('users')
      .select('user_id, user_nama_depan, user_nama_belakang')
      .in('user_id', teacherIds)
    if (teachersData?.length) {
      teacherIds.forEach((id) => {
        const t = teachersData.find((u) => u.user_id === id)
        if (t) homeroomTeachers.push(`${t.user_nama_depan || ''} ${t.user_nama_belakang || ''}`.trim())
      })
    }
  }

  // 2. Enrolled students
  const { data: detailSiswaData } = await supabase
    .from('detail_siswa')
    .select('detail_siswa_id, detail_siswa_user_id')
    .eq('detail_siswa_kelas_id', Number(classId))

  let students = []
  if (detailSiswaData?.length > 0) {
    const userIds = [...new Set(detailSiswaData.map((ds) => ds.detail_siswa_user_id).filter(Boolean))]
    if (userIds.length > 0) {
      const { data: usersData } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang, user_birth_date, user_tanggal_lahir, resign_date')
        .in('user_id', userIds)
      if (usersData) {
        const userMap = new Map(usersData.map((u) => [u.user_id, u]))
        students = detailSiswaData
          .map((ds) => {
            const u = userMap.get(ds.detail_siswa_user_id)
            return {
              detail_siswa_id: ds.detail_siswa_id,
              user_id: ds.detail_siswa_user_id,
              user_nama_depan: u?.user_nama_depan || '',
              user_nama_belakang: u?.user_nama_belakang || '',
              user_birth_date: u?.user_tanggal_lahir || u?.user_birth_date || null,
              resign_date: u?.resign_date || null,
            }
          })
          .sort((a, b) => (a.user_nama_depan || '').localeCompare(b.user_nama_depan || ''))
      }
    }
  }

  const studentUserIds = students.map((s) => s.user_id).filter((id) => id > 0)

  // 3. Mentor comments + Attendance + Report Settings + Units + Subjects + Nurse in parallel
  const semNum = parseInt(semester, 10) || 1
  const unitIdToUse = classData?.kelas_unit_id || 1

  const [
    mentorRes,
    rsMatchedRes,
    unitsRes,
    subjClassRes,
    nurseRolesRes,
    hrCardsRes,
  ] = await Promise.all([
    studentUserIds.length > 0
      ? supabase
          .from('mentor_comment')
          .select('student_user_id, comment_text, absent, present, late, excused')
          .eq('kelas_id', Number(classId))
          .eq('semester', semNum)
          .in('student_user_id', studentUserIds)
      : Promise.resolve({ data: [] }),
    yearId
      ? supabase
          .from('report_settings')
          .select('principal_name, principal_title, report_greeting_s1, report_greeting_s2, report_date_s1, report_date_s2, signature_principal_url')
          .eq('unit_id', unitIdToUse)
          .eq('year_id', Number(yearId))
          .limit(1)
      : Promise.resolve({ data: [] }),
    supabase
      .from('pyp_unit')
      .select('*')
      .eq('kelas_id', Number(classId))
      .or('is_deleted.eq.0,is_deleted.is.null')
      .order('id', { ascending: true }),
    supabase
      .from('pyp_subject_class')
      .select('subject_id')
      .eq('kelas_id', Number(classId)),
    supabase.from('role').select('role_id').eq('is_nurse', true),
    studentUserIds.length > 0 && yearId
      ? supabase
          .from('health_report_card')
          .select('*')
          .in('student_user_id', studentUserIds)
          .eq('year_id', Number(yearId))
          .eq('semester', semNum)
      : Promise.resolve({ data: [] }),
  ])

  const attendanceMap = {}
  const homeroomCommentsMap = {}
  for (const mc of mentorRes.data || []) {
    attendanceMap[mc.student_user_id] = {
      absent: mc.absent ?? 0,
      present: mc.present ?? 0,
      late: mc.late ?? 0,
      excused: mc.excused ?? 0,
    }
    if (mc.comment_text?.trim()) {
      homeroomCommentsMap[mc.student_user_id] = mc.comment_text.trim()
    }
  }

  let effectivePreviewYearName = yearName
  if (!effectivePreviewYearName && (yearId || classData?.kelas_year_id)) {
    const { data: yrRow } = await supabase
      .from('year')
      .select('year_name')
      .eq('year_id', Number(yearId || classData.kelas_year_id))
      .single()
    effectivePreviewYearName = yrRow?.year_name || ''
  }
  const { enabled: previewAutoAttEnabled, byUserId: previewAutoAttByUser } = await fetchPypSemesterAttendanceByUserId({
    kelasId: classId,
    yearName: effectivePreviewYearName,
    semester: semNum,
    students,
  })
  if (previewAutoAttEnabled && previewAutoAttByUser.size > 0) {
    for (const st of students) {
      const autoCounts = previewAutoAttByUser.get(Number(st.user_id))
      if (autoCounts && autoCounts.totalRows > 0) {
        attendanceMap[st.user_id] = {
          absent: autoCounts.absent,
          present: autoCounts.present,
          late: autoCounts.late,
          excused: autoCounts.excused,
        }
      }
    }
  }

  let rs = rsMatchedRes.data?.[0] || null
  if (!rs) {
    const { data: fallbackRs } = await supabase
      .from('report_settings')
      .select('principal_name, principal_title, report_greeting_s1, report_greeting_s2, report_date_s1, report_date_s2, signature_principal_url')
      .eq('unit_id', unitIdToUse)
      .order('id', { ascending: false })
      .limit(1)
    if (fallbackRs?.length) rs = fallbackRs[0]
  }
  const principalName = rs?.principal_name?.trim() || ''
  const principalTitle = rs?.principal_title?.trim() || ''
  const signatureUrl = rs?.signature_principal_url?.trim() || null
  const greetingRaw = semNum === 1 ? rs?.report_greeting_s1 : rs?.report_greeting_s2
  const reportGreeting = greetingRaw?.trim() || null
  const rawDate = semNum === 1 ? rs?.report_date_s1 : rs?.report_date_s2
  const preparedDate = rawDate
    ? new Date(`${rawDate}T00:00:00`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : ''

  let nurseName = ''
  const nurseRoleIds = (nurseRolesRes.data || []).map((r) => r.role_id)
  if (nurseRoleIds.length > 0) {
    const { data: nurseUser } = await supabase
      .from('users')
      .select('user_nama_depan, user_nama_belakang')
      .in('user_role_id', nurseRoleIds)
      .limit(1)
      .maybeSingle()
    if (nurseUser) {
      nurseName = `${nurseUser.user_nama_depan || ''} ${nurseUser.user_nama_belakang || ''}`.trim()
    }
  }

  const healthDataMap = {}
  const hrCards = hrCardsRes.data || []
  if (hrCards.length > 0) {
    const hrCardIds = hrCards.map((h) => h.id)
    const [pcRes, gdRes, immRes, hrRes] = await Promise.all([
      supabase.from('health_physical_check').select('*').in('health_report_id', hrCardIds).order('id'),
      supabase.from('health_growth_development').select('*').in('health_report_id', hrCardIds).order('id'),
      supabase.from('health_immunization').select('*').in('health_report_id', hrCardIds).order('id'),
      supabase.from('health_record').select('*').in('health_report_id', hrCardIds).order('id'),
    ])
    for (const card of hrCards) {
      healthDataMap[card.student_user_id] = {
        allergy: card.allergy || '',
        notes: card.notes || '',
        reportType: card.report_type || 'PYP',
        physicalChecks: (pcRes.data || []).filter((r) => r.health_report_id === card.id),
        growthRecords: (gdRes.data || []).filter((r) => r.health_report_id === card.id),
        immunizations: (immRes.data || []).filter((r) => r.health_report_id === card.id),
        healthRecords: (hrRes.data || []).filter((r) => r.health_report_id === card.id),
      }
    }
  }

  const classUnits = (unitsRes.data || []).filter((u) => Number(u.semester || 1) === semNum)
  const unitIds = classUnits.map((u) => u.id)
  const unitLoiMap = {}
  const unitKcMap = {}
  const semesterAtlItems = []
  const unitAssessmentsMap = {}
  const atlAssessmentsMap = {}

  if (unitIds.length > 0) {
    const [
      resLoiPiv,
      resKcPiv,
      resAtlPiv,
      resLoiList,
      resKcList,
      resAtlList,
      uAssessRows,
      aAssessRows,
    ] = await Promise.all([
      supabase.from('pyploiunit').select('*').in('unitId', unitIds).or('is_deleted.eq.0,is_deleted.is.null'),
      supabase.from('pypkcunit').select('*').in('unitId', unitIds).or('is_deleted.eq.0,is_deleted.is.null'),
      supabase.from('pypatlsunit').select('*').in('unitId', unitIds).or('is_deleted.eq.0,is_deleted.is.null'),
      supabase.from('pyp_loi_list').select('*').or('is_deleted.eq.0,is_deleted.is.null'),
      supabase.from('pyp_kc_list').select('*').or('is_deleted.eq.0,is_deleted.is.null'),
      supabase.from('pyp_atls_list').select('*').or('is_deleted.eq.0,is_deleted.is.null'),
      fetchAllRows((from, to) =>
        supabase
          .from('pyp_unit_assessment')
          .select('*')
          .in('unit_id', unitIds)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllRows((from, to) =>
        supabase
          .from('pyp_atl_assessment')
          .select('*')
          .in('unit_id', unitIds)
          .order('id', { ascending: true })
          .range(from, to)
      ),
    ])

    const loiMap = {}
    ;(resLoiList.data || []).forEach((l) => { loiMap[l.id] = l.name })
    const kcMap = {}
    ;(resKcList.data || []).forEach((k) => { kcMap[k.id] = k })
    const atlMap = {}
    ;(resAtlList.data || []).forEach((a) => { atlMap[a.id] = a })

    ;(resLoiPiv.data || []).forEach((p) => {
      if (!unitLoiMap[p.unitId]) unitLoiMap[p.unitId] = []
      if (loiMap[p.loiId]) unitLoiMap[p.unitId].push(loiMap[p.loiId])
    })
    ;(resKcPiv.data || []).forEach((p) => {
      if (!unitKcMap[p.unitId]) unitKcMap[p.unitId] = []
      if (kcMap[p.kcId]) unitKcMap[p.unitId].push(kcMap[p.kcId])
    })
    const unitAtlMap = {}
    ;(resAtlPiv.data || []).forEach((p) => {
      if (!unitAtlMap[p.unitId]) unitAtlMap[p.unitId] = []
      const matched = atlMap[p.atlId]
      unitAtlMap[p.unitId].push({
        atlId: p.atlId,
        name: matched?.name || `ATL #${p.atlId}`,
        keterangan: p.keterangan || matched?.deskripsi || matched?.sub_skill || '',
      })
    })
    classUnits.forEach((u, i) => {
      for (const a of unitAtlMap[u.id] || []) {
        semesterAtlItems.push({
          unitId: u.id,
          unitTitle: u.title || `Unit ${i + 1}`,
          unitIndex: u.order_index || i + 1,
          atlId: a.atlId,
          atlName: a.name,
          keterangan: a.keterangan || '',
        })
      }
    })
    uAssessRows.forEach((row) => {
      unitAssessmentsMap[`${row.student_id}_${row.unit_id}`] = row
    })
    aAssessRows.forEach((row) => {
      atlAssessmentsMap[`${row.student_id}_${row.unit_id}_${row.atl_id}`] = row
    })

    // Resolve effective Unit Overall Rating per (student, unit) so HTML preview matches PDF
    for (const st of students) {
      for (const u of classUnits) {
        const key = `${st.user_id}_${u.id}`
        const savedUnitRow = unitAssessmentsMap[key] || null
        const unitAtlRatings = (unitAtlMap[u.id] || []).map(
          (a) => atlAssessmentsMap[`${st.user_id}_${u.id}_${a.atlId}`]?.rating || 'N/A'
        )
        const resolved = resolveEffectiveUnitRating({
          savedUnitRow,
          atlRatings: unitAtlRatings,
        })
        unitAssessmentsMap[key] = {
          ...(savedUnitRow || {}),
          rating: resolved.rating,
          autoRating: resolved.autoRating,
          isManualOverride: resolved.isManualOverride,
          overrideByName: resolved.overrideByName,
        }
      }
    }
  }

  let classSubjects = []
  const subjectStrandsMap = {}
  const strandAssessmentsMap = {}
  const assignedSubjectIds = (subjClassRes.data || []).map((r) => r.subject_id)
  if (assignedSubjectIds.length > 0) {
    const { data: subjectsData } = await supabase
      .from('pyp_subject')
      .select('*')
      .eq('is_active', true)
      .in('id', assignedSubjectIds)
      .order('order_index', { ascending: true })
    classSubjects = subjectsData || []
  }

  const pypSubjectIds = classSubjects.map((s) => s.id)
  if (pypSubjectIds.length > 0) {
    const [strandsData, strandClassRows, strandAssessData, finalOverrideRows] = await Promise.all([
      fetchAllRows((from, to) =>
        supabase
          .from('pyp_subject_strand')
          .select('*')
          .in('subject_id', pypSubjectIds)
          .eq('is_active', true)
          .order('order_index', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllRows((from, to) =>
        supabase
          .from('pyp_subject_strand_class')
          .select('strand_id, kelas_id, semester, order_index')
          .eq('kelas_id', Number(classId))
          .in('semester', [String(semester), 'all'])
          .order('order_index', { ascending: true })
          .range(from, to)
      ).catch(() => []),
      fetchAllRows((from, to) =>
        supabase
          .from('pyp_strand_assessment')
          .select('*')
          .eq('kelas_id', Number(classId))
          .eq('year_id', Number(yearId))
          .eq('semester', semNum)
          .in('subject_id', pypSubjectIds)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchStrandFinalOverridesSafe({ classId, yearId, semester: semNum, pypSubjectIds }),
    ])

    const classStrandMap = new Map()
    for (const sc of strandClassRows) {
      classStrandMap.set(Number(sc.strand_id), sc)
    }
    for (const strand of strandsData) {
      const classMapping = classStrandMap.get(Number(strand.id))
      if (!classMapping) continue
      if (!subjectStrandsMap[strand.subject_id]) subjectStrandsMap[strand.subject_id] = []
      subjectStrandsMap[strand.subject_id].push({
        ...strand,
        semester: classMapping.semester,
        order_index: classMapping.order_index ?? strand.order_index,
      })
    }
    for (const sid of Object.keys(subjectStrandsMap)) {
      subjectStrandsMap[sid].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
    }

    const activeUnitIdSet = new Set(unitIds.map((id) => Number(id)))
    populateResolvedStrandAssessmentsMap({
      targetMap: strandAssessmentsMap,
      strandAssessData,
      finalOverrideRows,
      activeUnitIdSet,
      classStrandMap,
    })
  }

  return {
    classData,
    isNurseryClass,
    activeClassName,
    semester: String(semNum),
    yearName: yearName || '',
    homeroomTeachers,
    students,
    attendanceMap,
    homeroomCommentsMap,
    principalName,
    principalTitle,
    signatureUrl,
    reportGreeting,
    preparedDate,
    nurseName,
    healthDataMap,
    classUnits,
    unitLoiMap,
    unitKcMap,
    semesterAtlItems,
    unitAssessmentsMap,
    atlAssessmentsMap,
    classSubjects,
    subjectStrandsMap,
    strandAssessmentsMap,
  }
}

// ---------------------------------------------------------------------------
// NURSERY LEARNING PROGRESSION PDF REPORT GENERATORS
// ---------------------------------------------------------------------------

/**
 * Renders Page 1 (Cover & Rubric Legend) for Nursery Learning Progression
 */
export const renderNurseryLearningProgressionPage1 = (doc, {
  studentName = '',
  className = '',
  dateRangeText = '',
  homeroomTeachers = '',
  logoBase64 = null,
  ibLogoBase64 = null
}) => {
  const pw = doc.internal.pageSize.getWidth()   // 210mm
  const ph = doc.internal.pageSize.getHeight()  // 297mm
  const ml = 18
  const mr = 18
  const mt = 18
  const cw = pw - ml - mr // 174mm

  // 1. Watermark
  if (logoBase64) {
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 105
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 2. Header
  let y = mt
  let logoW = 0
  if (logoBase64) {
    try {
      const logoH = 22
      const imgProps = doc.getImageProperties(logoBase64)
      logoW = (imgProps.width / imgProps.height) * logoH
      doc.addImage(logoBase64, 'PNG', ml, y, logoW, logoH)
    } catch (e) {
      logoW = 0
    }
  }

  const txStart = ml + (logoW > 0 ? logoW + 5 : 0)

  // School Title & Report Name & Date Range
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.setTextColor(17, 24, 39)
  doc.text('Chung Chung Christian School', txStart, y + 6.5)

  doc.setFontSize(12.5)
  doc.text('Learning Progression', txStart, y + 13)

  if (dateRangeText) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(17, 24, 39)
    doc.text(dateRangeText, txStart, y + 19)
  }

  // Top Right: IB Primary Years Programme Logo
  if (ibLogoBase64) {
    try {
      const ibH = 14
      const imgProps = doc.getImageProperties(ibLogoBase64)
      const ibW = (imgProps.width / imgProps.height) * ibH
      const ibX = pw - mr - ibW
      doc.addImage(ibLogoBase64, 'JPEG', ibX, y + 1.5, ibW, ibH)
    } catch (e) {
      const ibW = 40
      const ibH = 13
      drawIbPypLogo(doc, pw - mr - ibW, y + 1.5, ibW, ibH)
    }
  } else {
    const ibW = 40
    const ibH = 13
    const ibX = pw - mr - ibW
    drawIbPypLogo(doc, ibX, y + 1.5, ibW, ibH)
  }

  // 3. Student & Grade Details (Left) + Homeroom Teacher (Right)
  y = mt + 36

  // Left: Name
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(17, 24, 39)
  doc.text('Name :', ml, y)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(31, 41, 55)
  doc.text(sanitizePdfText(studentName), ml + 16, y)

  // Left: Grade
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(17, 24, 39)
  doc.text('Grade :', ml, y + 7.5)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(31, 41, 55)
  doc.text(sanitizePdfText(className), ml + 16, y + 7.5)

  // Right: Homeroom Teacher (aligned horizontally with Name at y)
  const rightX = 115
  const teacherStr = Array.isArray(homeroomTeachers) ? homeroomTeachers.join(' & ') : (homeroomTeachers || '-')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(17, 24, 39)
  doc.text('Homeroom Teacher :', rightX, y)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(31, 41, 55)
  const teacherLines = doc.splitTextToSize(sanitizePdfText(teacherStr), pw - mr - rightX)
  let tY = y + 7.5
  teacherLines.forEach(line => {
    doc.text(line, rightX, tY)
    tY += 5
  })

  // 4. Letter to Parents (Dear Parents, ...)
  const infoEndY = Math.max(y + 7.5, tY - 5)
  y = infoEndY + 18

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(31, 41, 55)
  doc.text('Dear Parents,', ml, y)

  // Enter / blank line after "Dear Parents,"
  y += 8

  const letterBodyText = "At Chung Chung Christian School, we believe early childhood is a time of wonder, discovery, and joyful learning. Our goal is to nurture each child's natural curiosity, encouraging students to courageously explore new ideas and build confidence in their unique abilities. While foundational skills are essential, our commitment goes far beyond standard milestone. We aim to help every child uncover the excitement of learning something new every day. This progress report is designed to reflect each child's continuous growth, offering a clear view of individual development across each term. Through active collaboration between home and school, a supportive environment is created where young learners flourish step-by-step."

  const splitLetterLines = doc.splitTextToSize(letterBodyText, cw)
  doc.text(letterBodyText, ml, y, { align: 'justify', maxWidth: cw, lineHeightFactor: 1.65 })

  const letterHeight = splitLetterLines.length * (9.5 * 0.352778 * 1.65)

  // 5. Rubric / Progression Legend (matching media_1788253652718.png)
  y = y + letterHeight + 14
  const legendX = ml + 20
  const boxW = 8.5
  const boxH = 7.5

  const drawRubricBoxes = (startX, startY, filledCount) => {
    doc.saveGraphicsState()
    doc.setDrawColor(75, 85, 99)
    doc.setLineWidth(0.25)
    for (let i = 0; i < 3; i++) {
      if (i < filledCount) {
        doc.setFillColor(254, 240, 138) // #FEF08A
      } else {
        doc.setFillColor(229, 231, 235) // #E5E7EB
      }
      doc.rect(startX + (i * boxW), startY, boxW, boxH, 'FD')
    }
    doc.restoreGraphicsState()
  }

  const labelX = legendX + (boxW * 3) + 12

  // Item 1: Not Assessed (0 filled)
  drawRubricBoxes(legendX, y, 0)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(17, 24, 39)
  doc.text(': Not Assessed', labelX, y + 4.5)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(9)
  doc.setTextColor(17, 24, 39)
  doc.text('The skill has not been assessed yet.', labelX + 3, y + 10)

  // Item 2: Beginning (1 filled)
  y += 18
  drawRubricBoxes(legendX, y, 1)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(17, 24, 39)
  doc.text(': Beginning', labelX, y + 4.5)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(9)
  doc.setTextColor(17, 24, 39)
  doc.text('Has not yet shown the skill or just starting.', labelX + 3, y + 10)

  // Item 3: In Progress (2 filled)
  y += 18
  drawRubricBoxes(legendX, y, 2)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(17, 24, 39)
  doc.text(': In Progress', labelX, y + 4.5)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(9)
  doc.setTextColor(17, 24, 39)
  doc.text('Demonstrates the skill with help or inconsistently.', labelX + 3, y + 10)

  // Item 4: Achieved (3 filled)
  y += 18
  drawRubricBoxes(legendX, y, 3)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(17, 24, 39)
  doc.text(': Achieved', labelX, y + 4.5)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(9)
  doc.setTextColor(17, 24, 39)
  doc.text('Demonstrates the skill independently and consistently.', labelX + 3, y + 10)

  // 5. Footer
  renderPypReportFooter(doc)
}

/**
 * Renders Table Pages (Page 2+) containing the Developmental Milestone assessment table
 */
export const renderNurseryLearningProgressionTablePages = (doc, {
  studentName = '',
  className = '',
  areasWithCriteria = [],
  studentScores = {},
  homeroomTeachers = '',
  selectedTerm = null,
  logoBase64 = null
}) => {
  const parsedTerm = selectedTerm ? parseInt(String(selectedTerm).replace(/\D/g, ''), 10) : null
  const maxTerm = (parsedTerm && !isNaN(parsedTerm) && parsedTerm >= 1 && parsedTerm <= 4) ? parsedTerm : 4

  const pw = doc.internal.pageSize.getWidth()   // 210mm
  const ph = doc.internal.pageSize.getHeight()  // 297mm
  const ml = 18
  const mr = 18
  const mt = 18
  const bottomLimit = ph - 22 // leaving room for footer

  const colWidths = {
    milestone: 118,
    term1: 14,
    term2: 14,
    term3: 14,
    term4: 14
  }

  const drawPageBackgroundAndHeader = (yPos) => {
    // Watermark
    if (logoBase64) {
      try {
        doc.saveGraphicsState()
        doc.setGState(new doc.GState({ opacity: 0.05 }))
        const wmW = 105
        const imgProps = doc.getImageProperties(logoBase64)
        const wmH = (imgProps.height / imgProps.width) * wmW
        doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
        doc.restoreGraphicsState()
      } catch (e) {}
    }

    // Data siswa/kelas/guru hanya ditampilkan di halaman 1, tidak diulang di halaman tabel
    return yPos
  }

  const drawTableHeader = (yPos) => {
    const h = 8.5
    doc.saveGraphicsState()
    doc.setFillColor(243, 244, 246) // #F3F4F6
    doc.setDrawColor(75, 85, 99)
    doc.setLineWidth(0.3)
    doc.rect(ml, yPos, pw - ml - mr, h, 'FD')

    // Column separators
    let x = ml + colWidths.milestone
    for (let i = 0; i < 4; i++) {
      doc.line(x, yPos, x, yPos + h)
      x += 14
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(17, 24, 39)
    doc.text('Term Developmental Milestone', ml + 4, yPos + 5.5)

    doc.text('Term 1', ml + colWidths.milestone + 7, yPos + 5.5, { align: 'center' })
    doc.text('Term 2', ml + colWidths.milestone + 14 + 7, yPos + 5.5, { align: 'center' })
    doc.text('Term 3', ml + colWidths.milestone + 28 + 7, yPos + 5.5, { align: 'center' })
    doc.text('Term 4', ml + colWidths.milestone + 42 + 7, yPos + 5.5, { align: 'center' })
    doc.restoreGraphicsState()

    return yPos + h
  }

  const drawTermBoxesInCell = (cellX, cellY, cellW, cellH, score) => {
    const boxW = 3.4
    const boxH = 3.4
    const totalW = boxW * 3
    const startX = cellX + (cellW - totalW) / 2
    const startY = cellY + (cellH - boxH) / 2

    doc.saveGraphicsState()
    doc.setDrawColor(75, 85, 99)
    doc.setLineWidth(0.2)
    for (let i = 0; i < 3; i++) {
      if (i < score) {
        doc.setFillColor(254, 240, 138) // yellow #FEF08A
      } else {
        doc.setFillColor(229, 231, 235) // grey #E5E7EB
      }
      doc.rect(startX + (i * boxW), startY, boxW, boxH, 'FD')
    }
    doc.restoreGraphicsState()
  }

  // Page 2 starts
  let currentY = drawPageBackgroundAndHeader(mt)
  currentY = drawTableHeader(currentY)

  for (let aIdx = 0; aIdx < areasWithCriteria.length; aIdx++) {
    const area = areasWithCriteria[aIdx]
    const areaTitle = `${aIdx + 1}. ${sanitizePdfText(area.area_name || '')}`
    const areaRowH = 7.5

    // Check if area row exceeds page
    if (currentY + areaRowH > bottomLimit) {
      renderPypReportFooter(doc)
      doc.addPage()
      currentY = drawPageBackgroundAndHeader(mt)
      currentY = drawTableHeader(currentY)
    }

    // Draw Area Row Header
    doc.saveGraphicsState()
    doc.setFillColor(250, 249, 245) // subtle warm tint #FAF9F5
    doc.setDrawColor(75, 85, 99)
    doc.setLineWidth(0.25)
    doc.rect(ml, currentY, pw - ml - mr, areaRowH, 'FD')

    // Column separators across the area row
    let xSep = ml + colWidths.milestone
    for (let i = 0; i < 4; i++) {
      doc.line(xSep, currentY, xSep, currentY + areaRowH)
      xSep += 14
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(17, 24, 39)
    doc.text(areaTitle, ml + 4, currentY + 5)
    doc.restoreGraphicsState()

    currentY += areaRowH

    // Criteria Rows under this area
    const criteriaList = area.criteria || []
    for (let cIdx = 0; cIdx < criteriaList.length; cIdx++) {
      const crit = criteriaList[cIdx]
      const letter = String.fromCharCode(97 + cIdx) // 'a', 'b', ...
      const bullet = `${letter}.`

      // Split lines for English text and translation (sanitized to prevent UTF-16BE letter spacing glitch)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      const engLines = doc.splitTextToSize(sanitizePdfText(crit.criteria_text || ''), 108)

      let transLines = []
      if (crit.criteria_translation) {
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(7.5)
        transLines = doc.splitTextToSize(sanitizePdfText(crit.criteria_translation || ''), 108)
      }

      const engLineHeight = 3.8
      const transLineHeight = 3.4
      const textBlockHeight = (engLines.length * engLineHeight) + (transLines.length > 0 ? (transLines.length * transLineHeight) + 1.5 : 0)
      const rowH = Math.max(8.5, textBlockHeight + 4)

      // Pagination check
      if (currentY + rowH > bottomLimit) {
        renderPypReportFooter(doc)
        doc.addPage()
        currentY = drawPageBackgroundAndHeader(mt)
        currentY = drawTableHeader(currentY)

        // Re-draw Area sub-header to indicate continuation
        doc.saveGraphicsState()
        doc.setFillColor(250, 249, 245)
        doc.setDrawColor(75, 85, 99)
        doc.setLineWidth(0.25)
        doc.rect(ml, currentY, pw - ml - mr, areaRowH, 'FD')
        let xSep2 = ml + colWidths.milestone
        for (let i = 0; i < 4; i++) {
          doc.line(xSep2, currentY, xSep2, currentY + areaRowH)
          xSep2 += 14
        }
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(9)
        doc.setTextColor(17, 24, 39)
        doc.text(`${areaTitle} (cont.)`, ml + 4, currentY + 5)
        doc.restoreGraphicsState()
        currentY += areaRowH
      }

      // Draw Row Border
      doc.saveGraphicsState()
      doc.setDrawColor(156, 163, 175) // #9CA3AF
      doc.setLineWidth(0.2)
      doc.rect(ml, currentY, pw - ml - mr, rowH)

      // Column vertical borders
      let xCol = ml + colWidths.milestone
      for (let i = 0; i < 4; i++) {
        doc.line(xCol, currentY, xCol, currentY + rowH)
        xCol += 14
      }

      // Render Text in Col 1
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8.5)
      doc.setTextColor(75, 85, 99)
      doc.text(bullet, ml + 3, currentY + 4.5)

      doc.setFont('helvetica', 'normal')
      doc.setTextColor(17, 24, 39)
      let textY = currentY + 4.5
      engLines.forEach((line) => {
        doc.text(line, ml + 7.5, textY)
        textY += engLineHeight
      })

      if (transLines.length > 0) {
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(7.5)
        doc.setTextColor(107, 114, 128)
        textY += 0.5
        transLines.forEach((line) => {
          doc.text(line, ml + 7.5, textY)
          textY += transLineHeight
        })
      }

      // Render 3-box indicator in Terms 1-4
      let termCellX = ml + colWidths.milestone
      for (let tNum = 1; tNum <= 4; tNum++) {
        // Only display scores up to the selected term; future terms remain unassessed/blank (score = 0)
        const score = (maxTerm && tNum > maxTerm) ? 0 : (Number(studentScores[`${crit.criteria_id}_${tNum}`]) || 0)
        drawTermBoxesInCell(termCellX, currentY, 14, rowH, score)
        termCellX += 14
      }

      doc.restoreGraphicsState()
      currentY += rowH
    }
  }

  // Footer on the last table page
  renderPypReportFooter(doc)
}

/**
 * Renders the Final Page (Suggestion to Move Forward) for Nursery Learning Progression
 */
export const renderNurseryLearningProgressionSuggestionPage = (doc, {
  studentName = '',
  className = '',
  dateRangeText = '',
  suggestionText = '',
  homeroomTeachers = '',
  logoBase64 = null,
  ibLogoBase64 = null
}) => {
  const pw = doc.internal.pageSize.getWidth()   // 210mm
  const ph = doc.internal.pageSize.getHeight()  // 297mm
  const ml = 18
  const mr = 18
  const mt = 18
  const cw = pw - ml - mr // 174mm

  // 1. Watermark
  if (logoBase64) {
    try {
      doc.saveGraphicsState()
      doc.setGState(new doc.GState({ opacity: 0.05 }))
      const wmW = 105
      const imgProps = doc.getImageProperties(logoBase64)
      const wmH = (imgProps.height / imgProps.width) * wmW
      doc.addImage(logoBase64, 'PNG', (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH)
      doc.restoreGraphicsState()
    } catch (e) {}
  }

  // 2. Top Header (matching Page 1)
  let y = mt
  let logoW = 0
  if (logoBase64) {
    try {
      const logoH = 22
      const imgProps = doc.getImageProperties(logoBase64)
      logoW = (imgProps.width / imgProps.height) * logoH
      doc.addImage(logoBase64, 'PNG', ml, y, logoW, logoH)
    } catch (e) {
      logoW = 0
    }
  }

  const txStart = ml + (logoW > 0 ? logoW + 5 : 0)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.setTextColor(17, 24, 39)
  doc.text('Chung Chung Christian School', txStart, y + 6.5)

  doc.setFontSize(12.5)
  doc.text('Learning Progression', txStart, y + 13)

  if (dateRangeText) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(17, 24, 39)
    doc.text(dateRangeText, txStart, y + 19)
  }

  // Top Right: IB Primary Years Programme Logo
  if (ibLogoBase64) {
    try {
      const ibH = 14
      const imgProps = doc.getImageProperties(ibLogoBase64)
      const ibW = (imgProps.width / imgProps.height) * ibH
      const ibX = pw - mr - ibW
      doc.addImage(ibLogoBase64, 'JPEG', ibX, y + 1.5, ibW, ibH)
    } catch (e) {
      const ibW = 40
      const ibH = 13
      drawIbPypLogo(doc, pw - mr - ibW, y + 1.5, ibW, ibH)
    }
  } else {
    const ibW = 40
    const ibH = 13
    const ibX = pw - mr - ibW
    drawIbPypLogo(doc, ibX, y + 1.5, ibW, ibH)
  }

  // 3. Section: Suggestion(s) to move forward (per user screenshot)
  y = mt + 32
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11.5)
  doc.setTextColor(17, 24, 39)
  doc.text('Suggestion(s) to move forward', ml, y)

  y += 8
  const rawSuggestion = (suggestionText || '').trim()
  if (rawSuggestion) {
    if (containsNonLatin(rawSuggestion) && typeof document !== 'undefined') {
      const addedH = renderUnicodeTextToPdf(doc, rawSuggestion, ml, y - 2.5, cw, {
        fontSizePt: 10,
        lineHeightMm: 5.2,
        textColor: '#1F2937'
      })
      y += addedH
    } else {
      const trimmed = sanitizePdfText(rawSuggestion)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.setTextColor(31, 41, 55) // #1F2937
      const lines = doc.splitTextToSize(trimmed, cw)
      const lineHeight = 5.2
      lines.forEach((line) => {
        doc.text(line, ml, y)
        y += lineHeight
      })
    }
  } else {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(10)
    doc.setTextColor(107, 114, 128)
    doc.text('-', ml, y)
  }

  // 5. Footer
  renderPypReportFooter(doc)
}

/**
 * Master generator for Nursery Learning Progression PDF Report
 */
export const generateNurseryLearningProgressionPDF = async ({
  classId,
  className,
  studentsList = [],
  term = null,
  startDate = '',
  endDate = '',
  homeroomTeachers = '',
  onProgress = () => {},
  onError = (e) => { alert(e.message || e) }
}) => {
  try {
    if (!classId || !studentsList || studentsList.length === 0) {
      throw new Error('No students selected for printing')
    }

    // 1. Fetch Area of Development & Criteria
    const { data: areasData, error: aErr } = await supabase
      .from('class_development_areas')
      .select(`
        area_id,
        kelas_id,
        area_name,
        sort_order,
        class_development_criteria (
          criteria_id,
          area_id,
          criteria_text,
          criteria_translation,
          sort_order
        )
      `)
      .eq('kelas_id', Number(classId))
      .order('sort_order', { ascending: true })

    if (aErr) throw aErr

    const areasWithCriteria = (areasData || []).map(a => ({
      ...a,
      criteria: (a.class_development_criteria || []).sort((x, y) => (x.sort_order || 0) - (y.sort_order || 0))
    }))

    // 2. Fetch all scores for target students in this class (with pagination to bypass 1000-row PostgREST ceiling)
    const targetStudentIds = (studentsList || []).map(s => Number(s.user_id)).filter(id => !isNaN(id) && id > 0)
    let allScores = []
    let from = 0
    const pageSize = 1000
    let hasMoreScores = true

    while (hasMoreScores) {
      let q = supabase
        .from('nursery_student_progress')
        .select('student_user_id, criteria_id, term, score')
        .eq('kelas_id', Number(classId))
        .range(from, from + pageSize - 1)

      if (targetStudentIds.length > 0) {
        q = q.in('student_user_id', targetStudentIds)
      }

      const { data: chunk, error: sErr } = await q
      if (sErr) throw sErr

      if (chunk && chunk.length > 0) {
        allScores = allScores.concat(chunk)
        if (chunk.length < pageSize) {
          hasMoreScores = false
        } else {
          from += pageSize
        }
      } else {
        hasMoreScores = false
      }
    }

    // Map scores by student: studentScoresMap[studentId][`${criteriaId}_${term}`] = score
    const studentScoresMap = {}
    allScores.forEach(sc => {
      const sId = sc.student_user_id
      if (!studentScoresMap[sId]) {
        studentScoresMap[sId] = {}
      }
      studentScoresMap[sId][`${sc.criteria_id}_${sc.term}`] = Number(sc.score) || 0

      // Support string key lookups as fallback
      const sIdStr = String(sId)
      if (!studentScoresMap[sIdStr]) {
        studentScoresMap[sIdStr] = {}
      }
      studentScoresMap[sIdStr][`${sc.criteria_id}_${sc.term}`] = Number(sc.score) || 0
    })

    // 3. Fetch student suggestions for this class strictly filtered by selected Term (1-4)
    const targetTermNum = term ? (parseInt(String(term).replace(/\D/g, ''), 10) || 1) : 1
    let suggestionQuery = supabase
      .from('nursery_student_suggestion')
      .select('student_user_id, suggestion_text, term')
      .eq('kelas_id', Number(classId))
      .eq('term', targetTermNum)

    if (targetStudentIds.length > 0) {
      suggestionQuery = suggestionQuery.in('student_user_id', targetStudentIds)
    }

    let { data: suggestionsData, error: sgErr } = await suggestionQuery
    if (sgErr && (sgErr.code === '42703' || sgErr.message?.includes('term'))) {
      // Schema not yet migrated to per-term: legacy rows represent Term 1 only; keep Term 2-4 strictly empty
      if (targetTermNum === 1) {
        let legacyQuery = supabase
          .from('nursery_student_suggestion')
          .select('student_user_id, suggestion_text')
          .eq('kelas_id', Number(classId))
        if (targetStudentIds.length > 0) {
          legacyQuery = legacyQuery.in('student_user_id', targetStudentIds)
        }
        const legacyRes = await legacyQuery
        suggestionsData = legacyRes.data || []
        sgErr = legacyRes.error
      } else {
        suggestionsData = []
        sgErr = null
      }
    }

    if (sgErr) {
      console.warn('Could not fetch nursery suggestions:', sgErr)
    }

    const suggestionsMap = {}
    ;(suggestionsData || []).forEach(sg => {
      suggestionsMap[sg.student_user_id] = sg.suggestion_text || ''
      suggestionsMap[String(sg.student_user_id)] = sg.suggestion_text || ''
    })

    // 4. Load logos
    const [logoBase64, ibLogoBase64] = await Promise.all([
      loadImgBase64('/images/login-logo.png'),
      loadImgBase64('/images/ib-pyp-logo.jpg')
    ])

    // Format date range text: "01 September 2026 - 01 September 2026"
    const formatDateLong = (dateStr) => {
      if (!dateStr) return ''
      const parts = dateStr.split('-')
      if (parts.length === 3) {
        const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
        const day = parts[2]
        const mIdx = parseInt(parts[1], 10) - 1
        const year = parts[0]
        return `${day} ${months[mIdx] || ''} ${year}`
      }
      return dateStr
    }

    const sFmt = formatDateLong(startDate)
    const eFmt = formatDateLong(endDate)
    const rawDateRange = sFmt && eFmt ? `${sFmt} - ${eFmt}` : (sFmt || eFmt || '')
    const termLabel = term ? (String(term).toLowerCase().startsWith('term') ? term : `Term ${term}`) : ''
    let dateRangeText = ''
    if (termLabel && rawDateRange) {
      dateRangeText = `${termLabel} (${rawDateRange})`
    } else if (termLabel) {
      dateRangeText = termLabel
    } else if (rawDateRange) {
      dateRangeText = `(${rawDateRange})`
    }

    // Auto-fetch Homeroom Teacher(s) from class if not passed
    let activeTeachers = homeroomTeachers || ''
    if (!activeTeachers && classId) {
      try {
        const { data: cData } = await supabase
          .from('kelas')
          .select('kelas_user_id, kelas_user_id_2')
          .eq('kelas_id', Number(classId))
          .single()
        const tIds = [cData?.kelas_user_id, cData?.kelas_user_id_2].filter(Boolean)
        if (tIds.length > 0) {
          const { data: uData } = await supabase
            .from('users')
            .select('user_id, user_nama_depan, user_nama_belakang')
            .in('user_id', tIds)
          if (uData) {
            const names = tIds
              .map(id => uData.find(u => u.user_id === id))
              .filter(Boolean)
              .map(u => `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim())
            activeTeachers = names.join(' & ')
          }
        }
      } catch (err) {
        console.warn('Could not auto-fetch homeroom teachers for nursery PDF:', err)
      }
    }

    // 5. Helper to build a single student's jsPDF doc
    const buildStudentDoc = (st, sIdx) => {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const fullName = `${st.user_nama_depan || ''} ${st.user_nama_belakang || ''}`.trim() || `Student ${sIdx + 1}`

      // Page 1: Cover / Rubric Legend
      renderNurseryLearningProgressionPage1(doc, {
        studentName: fullName,
        className: className,
        dateRangeText: dateRangeText,
        homeroomTeachers: activeTeachers,
        logoBase64,
        ibLogoBase64
      })

      // Page 2+: Milestone Table
      doc.addPage()
      renderNurseryLearningProgressionTablePages(doc, {
        studentName: fullName,
        className: className,
        areasWithCriteria,
        studentScores: studentScoresMap[st.user_id] || studentScoresMap[String(st.user_id)] || {},
        homeroomTeachers: activeTeachers,
        selectedTerm: term,
        logoBase64
      })

      // Final Page: Suggestion to move forward (per media_1788325586302.png)
      doc.addPage()
      renderNurseryLearningProgressionSuggestionPage(doc, {
        studentName: fullName,
        className: className,
        dateRangeText: dateRangeText,
        suggestionText: suggestionsMap[st.user_id] || suggestionsMap[String(st.user_id)] || '',
        homeroomTeachers: activeTeachers,
        logoBase64,
        ibLogoBase64
      })

      // Stamp per-student page numbers in footer: "Page X of Y"
      const totalStudentPages = doc.internal.getNumberOfPages()
      for (let p = 1; p <= totalStudentPages; p++) {
        doc.setPage(p)
        renderPypFooterPageNumber(doc, `Page ${p} of ${totalStudentPages}`)
      }

      return { doc, fullName }
    }

    const safeClassName = (className || 'Nursery').replace(/[^a-zA-Z0-9\s\-]/g, '').trim().replace(/\s+/g, '_')
    const termSuffix = term ? `_Term_${term}` : ''

    // 6. Single student: Direct PDF download
    if (studentsList.length === 1) {
      const st = studentsList[0]
      onProgress(1, 1, `Generating ${st.user_nama_depan || 'Student'}...`)
      await yieldToMain(25)
      const { doc, fullName } = buildStudentDoc(st, 0)
      const safeName = fullName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim().replace(/\s+/g, '_') || 'Student'
      const filename = `Learning_Progression_${safeName}_${safeClassName}${termSuffix}.pdf`
      doc.save(filename)
    } else {
      // 7. Multiple students: Batch print packaged as ZIP (matching /data/topic-new pattern)
      const zip = new JSZip()
      let generated = 0

      for (let sIdx = 0; sIdx < studentsList.length; sIdx++) {
        const st = studentsList[sIdx]
        const fullName = `${st.user_nama_depan || ''} ${st.user_nama_belakang || ''}`.trim() || `Student ${sIdx + 1}`
        onProgress(sIdx + 1, studentsList.length, `Generating ${fullName} (${sIdx + 1}/${studentsList.length})...`)

        // Yield control to browser so UI remains responsive, spinner updates, and watchdog doesn't trigger
        await yieldToMain(25)

        const { doc } = buildStudentDoc(st, sIdx)
        const pdfBlob = doc.output('blob')
        const safeName = fullName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim() || `Student_${sIdx + 1}`
        let pdfFilename = `${safeName}.pdf`
        if (zip.file(pdfFilename)) {
          pdfFilename = `${safeName}_${sIdx + 1}.pdf`
        }
        zip.file(pdfFilename, pdfBlob)
        generated++

        // Brief yield after blob encoding to ensure UI responsiveness
        await yieldToMain(10)
      }

      if (generated === 0) {
        throw new Error('No student reports generated')
      }

      onProgress(studentsList.length, studentsList.length, 'Creating ZIP archive...')
      await yieldToMain(30)
      const zipBlob = await zip.generateAsync(
        { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } },
        (metadata) => {
          if (metadata.percent) {
            onProgress(studentsList.length, studentsList.length, `Compressing ZIP (${Math.round(metadata.percent)}%)...`)
          }
        }
      )
      const zipUrl = URL.createObjectURL(zipBlob)
      const a = document.createElement('a')
      a.href = zipUrl
      a.download = `Learning_Progression_${safeClassName}${termSuffix}.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(zipUrl)
    }
  } catch (err) {
    console.error('Error generating nursery learning progression PDF:', err)
    onError(err)
  }
}

