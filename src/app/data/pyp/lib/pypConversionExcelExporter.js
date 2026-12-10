import { PYP_RATING_SCORES } from '@/lib/utils'
import { fetchPypConversionBaseData } from './pypConversionPdfGenerator'

export const SCORE_TO_PYP_LETTER = {
  1: 'B',
  2: 'D',
  3: 'A',
  4: 'E'
}

export const PYP_LETTER_SCORES = {
  B: 1,
  D: 2,
  A: 3,
  E: 4
}

/**
 * Convert a 1-based column number into an Excel column letter (1 -> A, 3 -> C, 27 -> AA).
 */
export function excelColLetter(colNum) {
  let n = Number(colNum) || 1
  let result = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}

/**
 * Sanitize and deduplicate worksheet tab names to comply with Excel rules
 * (<= 31 chars, no \ / ? * [ ] :, non-empty, unique across workbook).
 */
export function makeUniqueExcelSheetName(rawName, usedNamesSet) {
  const cleaned = String(rawName || 'Subject')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Subject'

  let base = cleaned.slice(0, 31).trim() || 'Subject'
  let candidate = base
  let counter = 2

  while (usedNamesSet.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`
    candidate = `${base.slice(0, Math.max(1, 31 - suffix.length)).trim()}${suffix}`
    counter += 1
  }

  usedNamesSet.add(candidate.toLowerCase())
  return candidate
}

/**
 * Convert an array of PYP strand ratings in one unit into a single Excel letter ('B'|'D'|'A'|'E') or ''.
 */
export function computeUnitLetterGrade(ratings = []) {
  const validScores = []
  for (const r of ratings) {
    const score = PYP_RATING_SCORES[r]
    if (score !== undefined) validScores.push(score)
  }
  if (validScores.length === 0) return ''
  const mean = validScores.reduce((acc, s) => acc + s, 0) / validScores.length
  const rounded = Math.min(4, Math.max(1, Math.round(mean)))
  return SCORE_TO_PYP_LETTER[rounded] || ''
}

/**
 * Evaluate DIKNAS 70-100 rounded score directly from displayed unit letter grades ('B','D','A','E').
 * Returns integer 70..100 or null when all unit cells are empty.
 */
export function computeUnitLettersConversionScore(letters = []) {
  const scores = []
  for (const l of letters) {
    const val = PYP_LETTER_SCORES[String(l || '').trim().toUpperCase()]
    if (val !== undefined) scores.push(val)
  }
  if (scores.length === 0) return null
  const mean = scores.reduce((acc, s) => acc + s, 0) / scores.length
  return Math.round(70 + (mean - 1) * 10)
}

/**
 * Build universal Excel / Google Sheets formula for Nilai Diknas across N unit cell refs.
 * Produces the exact formula result as `computeUnitLettersConversionScore` for both full and partial units.
 */
export function buildNilaiDiknasFormula(cellRefs = []) {
  if (!cellRefs || cellRefs.length === 0) return null
  const scoreParts = cellRefs.map(
    ref => `IF(${ref}="B",1,IF(${ref}="D",2,IF(${ref}="A",3,IF(${ref}="E",4,0))))`
  )
  const countParts = cellRefs.map(ref => `IF(${ref}="",0,1)`)
  const sumExpr = scoreParts.join('+')
  const countExpr = countParts.join('+')
  return `IF((${countExpr})=0,"",ROUND(70+((((${sumExpr})/MAX(1,${countExpr}))-1)*10),0))`
}

const THIN_BLACK_BORDER = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } }
}

const ORANGE_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFF9900' }
}

/**
 * Build an ExcelJS Workbook where each worksheet tab represents one conversion subject,
 * formatted identically to the National Report Conversion sheet template.
 */
export function buildPypConversionWorkbook({
  ExcelJS,
  students = [],
  conversionSubjects = [],
  unitsBySemester = {},
  strandAssessData = []
}) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'CCS School Admin'
  wb.created = new Date()

  // Index assessments by `${student_id}_${subject_id}_${unit_id}` -> string[]
  // Also track unitless semester ratings by `${student_id}_${subject_id}_sem_${semester}` as fallback
  const unitRatingsMap = new Map()
  const semFallbackRatingsMap = new Map()
  for (const row of strandAssessData) {
    if (!row.rating || row.rating === 'N/A' || row.rating === 'Not Graded') continue
    if (row.unit_id) {
      const key = `${row.student_id}_${row.subject_id}_${row.unit_id}`
      if (!unitRatingsMap.has(key)) unitRatingsMap.set(key, [])
      unitRatingsMap.get(key).push(row.rating)
    } else {
      const sem = Number(row.semester || 1)
      const fKey = `${row.student_id}_${row.subject_id}_sem_${sem}`
      if (!semFallbackRatingsMap.has(fKey)) semFallbackRatingsMap.set(fKey, [])
      semFallbackRatingsMap.get(fKey).push(row.rating)
    }
  }

  // Ensure both Semester 1 and Semester 2 unit slot groups exist (fallback 3 placeholders if a semester has no units yet)
  const rawSem1Units = unitsBySemester[1] || []
  const rawSem2Units = unitsBySemester[2] || []
  const sem1Slots = rawSem1Units.length > 0
    ? rawSem1Units.map((u, idx) => ({ id: u.id, label: `Unit ${idx + 1}` }))
    : [{ id: null, label: 'Unit 1' }, { id: null, label: 'Unit 2' }, { id: null, label: 'Unit 3' }]

  const sem2StartNum = sem1Slots.length + 1
  const sem2Slots = rawSem2Units.length > 0
    ? rawSem2Units.map((u, idx) => ({ id: u.id, label: `Unit ${sem2StartNum + idx}` }))
    : [
        { id: null, label: `Unit ${sem2StartNum}` },
        { id: null, label: `Unit ${sem2StartNum + 1}` },
        { id: null, label: `Unit ${sem2StartNum + 2}` }
      ]

  const startCol = 3 // Column C = NO, Column D = Name
  const sem1FirstUnitCol = startCol + 2 // E
  const sem1LastUnitCol = sem1FirstUnitCol + sem1Slots.length - 1
  const sem1DiknasCol = sem1LastUnitCol + 1

  const sem2FirstUnitCol = sem1DiknasCol + 1
  const sem2LastUnitCol = sem2FirstUnitCol + sem2Slots.length - 1
  const sem2DiknasCol = sem2LastUnitCol + 1
  const lastTableCol = sem2DiknasCol

  const maxNameLen = students.reduce((max, st) => {
    const fullName = `${st.user_nama_depan || ''} ${st.user_nama_belakang || ''}`.trim()
    return Math.max(max, fullName.length)
  }, 24)

  const usedSheetNames = new Set()
  const subjectsToBuild = conversionSubjects.length > 0
    ? conversionSubjects
    : [{ id: 0, name: 'Subjects' }]

  for (const subj of subjectsToBuild) {
    const sheetName = makeUniqueExcelSheetName(subj.name || subj.code || 'Subject', usedSheetNames)
    const ws = wb.addWorksheet(sheetName, {
      views: [{ state: 'frozen', xSplit: 4, ySplit: 4 }]
    })

    // Column widths matching template (A/B slim spacer, C=NO, D=Name, Units, Nilai Diknas)
    ws.getColumn(1).width = 3.5
    ws.getColumn(2).width = 3.5
    ws.getColumn(3).width = 5.5
    ws.getColumn(4).width = Math.min(48, Math.max(30, maxNameLen + 5))
    for (let c = sem1FirstUnitCol; c <= sem1LastUnitCol; c++) ws.getColumn(c).width = 9.5
    ws.getColumn(sem1DiknasCol).width = 13
    for (let c = sem2FirstUnitCol; c <= sem2LastUnitCol; c++) ws.getColumn(c).width = 9.5
    ws.getColumn(sem2DiknasCol).width = 13

    ws.getRow(1).height = 16
    ws.getRow(2).height = 22
    ws.getRow(3).height = 20
    ws.getRow(4).height = 20

    // Row 2: Orange banner (`Subject | <Subject Name>`)
    for (let c = startCol; c <= lastTableCol; c++) {
      const cell = ws.getRow(2).getCell(c)
      cell.fill = ORANGE_FILL
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF000000' } }
      cell.alignment = { vertical: 'middle', horizontal: 'left' }
    }
    const labelCell = ws.getRow(2).getCell(4)
    labelCell.value = 'Subject'
    labelCell.alignment = { vertical: 'middle', horizontal: 'center' }

    const subjTitleCell = ws.getRow(2).getCell(sem1FirstUnitCol)
    subjTitleCell.value = subj.name || subj.code || '-'
    subjTitleCell.alignment = { vertical: 'middle', horizontal: 'left' }

    // Row 3 & Row 4 Headers
    ws.mergeCells(3, 3, 4, 3) // NO
    ws.getCell(3, 3).value = 'NO'

    ws.mergeCells(3, 4, 4, 4) // Name
    ws.getCell(3, 4).value = 'Name'

    if (sem1Slots.length > 1) {
      ws.mergeCells(3, sem1FirstUnitCol, 3, sem1LastUnitCol)
    }
    ws.getCell(3, sem1FirstUnitCol).value = 'Semester 1'
    sem1Slots.forEach((slot, idx) => {
      ws.getCell(4, sem1FirstUnitCol + idx).value = slot.label
    })

    ws.mergeCells(3, sem1DiknasCol, 4, sem1DiknasCol)
    ws.getCell(3, sem1DiknasCol).value = 'Nilai Diknas'

    if (sem2Slots.length > 1) {
      ws.mergeCells(3, sem2FirstUnitCol, 3, sem2LastUnitCol)
    }
    ws.getCell(3, sem2FirstUnitCol).value = 'Semester 2'
    sem2Slots.forEach((slot, idx) => {
      ws.getCell(4, sem2FirstUnitCol + idx).value = slot.label
    })

    ws.mergeCells(3, sem2DiknasCol, 4, sem2DiknasCol)
    ws.getCell(3, sem2DiknasCol).value = 'Nilai Diknas'

    for (let r = 3; r <= 4; r++) {
      for (let c = startCol; c <= lastTableCol; c++) {
        const cell = ws.getRow(r).getCell(c)
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF000000' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
        cell.border = THIN_BLACK_BORDER
      }
    }

    // Student Rows (start Row 5)
    students.forEach((st, idx) => {
      const r = 5 + idx
      const row = ws.getRow(r)
      row.height = 19

      const fullName = `${st.user_nama_depan || ''} ${st.user_nama_belakang || ''}`
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase()

      const noCell = row.getCell(3)
      noCell.value = idx + 1
      noCell.font = { name: 'Arial', size: 10, color: { argb: 'FF000000' } }
      noCell.alignment = { vertical: 'middle', horizontal: 'right' }
      noCell.border = THIN_BLACK_BORDER

      const nameCell = row.getCell(4)
      nameCell.value = fullName || `STUDENT ${idx + 1}`
      nameCell.font = { name: 'Arial', size: 10, color: { argb: 'FF000000' } }
      nameCell.alignment = { vertical: 'middle', horizontal: 'left' }
      nameCell.border = THIN_BLACK_BORDER

      const populateSemesterGroup = (slots, firstUnitCol, diknasCol, semNumber) => {
        const unitCellRefs = []
        const unitLetters = []

        slots.forEach((slot, sIdx) => {
          const colIdx = firstUnitCol + sIdx
          const colLetter = excelColLetter(colIdx)
          unitCellRefs.push(`${colLetter}${r}`)

          let ratings = slot.id
            ? (unitRatingsMap.get(`${st.user_id}_${subj.id}_${slot.id}`) || [])
            : []
          if (ratings.length === 0 && sIdx === 0 && !slot.id) {
            ratings = semFallbackRatingsMap.get(`${st.user_id}_${subj.id}_sem_${semNumber}`) || []
          }

          const letter = computeUnitLetterGrade(ratings)
          unitLetters.push(letter)

          const uCell = row.getCell(colIdx)
          uCell.value = letter || ''
          uCell.font = { name: 'Arial', size: 10, color: { argb: 'FF000000' } }
          uCell.alignment = { vertical: 'middle', horizontal: 'center' }
          uCell.border = THIN_BLACK_BORDER
        })

        const diknasCell = row.getCell(diknasCol)
        const formula = buildNilaiDiknasFormula(unitCellRefs)
        const cachedScore = computeUnitLettersConversionScore(unitLetters)
        if (formula) {
          diknasCell.value = {
            formula,
            result: cachedScore !== null ? cachedScore : ''
          }
          if (cachedScore !== null) diknasCell.numFmt = '0'
        } else {
          diknasCell.value = ''
        }
        diknasCell.font = { name: 'Arial', size: 10, color: { argb: 'FF000000' } }
        diknasCell.alignment = { vertical: 'middle', horizontal: 'center' }
        diknasCell.border = THIN_BLACK_BORDER
      }

      populateSemesterGroup(sem1Slots, sem1FirstUnitCol, sem1DiknasCol, 1)
      populateSemesterGroup(sem2Slots, sem2FirstUnitCol, sem2DiknasCol, 2)
    })
  }

  return wb
}

/**
 * Fetches PYP SD conversion data for Semester 1 & 2 and triggers an Excel (.xlsx) download
 * where every worksheet tab represents one conversion subject.
 */
export async function exportPypConversionExcel({
  classId,
  className,
  yearId,
  yearName = '',
  onLoading = () => {},
  onError = () => {}
}) {
  try {
    onLoading(true)

    const {
      activeClassName,
      students,
      conversionSubjects,
      unitsBySemester,
      strandAssessData
    } = await fetchPypConversionBaseData({
      classId,
      className,
      yearId,
      yearName,
      semesters: [1, 2],
      includeTeachers: false
    })

    if (students.length === 0) {
      alert('Tidak ada siswa terdaftar pada kelas ini untuk diekspor ke Excel.')
      return
    }

    const ExcelJS = (await import('exceljs')).default
    const wb = buildPypConversionWorkbook({
      ExcelJS,
      students,
      conversionSubjects,
      unitsBySemester,
      strandAssessData
    })

    const buffer = await wb.xlsx.writeBuffer()
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    })
    const safeClassName = String(activeClassName || 'SD-Class').replace(/[^a-zA-Z0-9\s\-]/g, '').trim() || 'SD-Class'
    const safeYear = String(yearName || '').replace(/[^a-zA-Z0-9\-]/g, '-').replace(/^-+|-+$/g, '')
    const filename = safeYear
      ? `National-Report-Conversion-${safeClassName}-${safeYear}.xlsx`
      : `National-Report-Conversion-${safeClassName}.xlsx`

    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  } catch (err) {
    console.error('Error exporting PYP Conversion Excel:', err)
    onError(err)
  } finally {
    onLoading(false)
  }
}
