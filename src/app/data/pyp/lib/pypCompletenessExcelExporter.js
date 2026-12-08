/**
 * Excel (.xlsx) exporter for PYP Grade & Report Completeness Recap (/data/pyp).
 * Dynamically imports ExcelJS so it stays lightweight until triggered.
 */

function applyHeaderStyle(row, bgArgb = 'FF18181B', fontArgb = 'FFFFFFFF') {
  row.height = 24
  row.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: fontArgb } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } }
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      bottom: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      left: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      right: { style: 'thin', color: { argb: 'FFD4D4D8' } }
    }
  })
}

function applyDataRowStyle(row, statusKey = null) {
  let fillArgb = null
  let textArgb = 'FF111111'
  if (statusKey === 'complete') {
    fillArgb = 'FFEDF3EC'
    textArgb = 'FF275B2B'
  } else if (statusKey === 'partial') {
    fillArgb = 'FFFBF3DB'
    textArgb = 'FF956400'
  } else if (statusKey === 'missing') {
    fillArgb = 'FFFCE8E6'
    textArgb = 'FF991B1B'
  }

  row.eachCell((cell, colNumber) => {
    cell.font = { size: 10, color: { argb: 'FF18181B' } }
    cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE4E4E7' } },
      bottom: { style: 'thin', color: { argb: 'FFE4E4E7' } },
      left: { style: 'thin', color: { argb: 'FFE4E4E7' } },
      right: { style: 'thin', color: { argb: 'FFE4E4E7' } }
    }
    if (fillArgb && colNumber === row.cellCount) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } }
      cell.font = { size: 10, bold: true, color: { argb: textArgb } }
    }
  })
}

function autoFitColumns(ws, minWidth = 12, maxWidth = 58) {
  ws.columns.forEach((col) => {
    let best = minWidth
    col.eachCell({ includeEmpty: false }, (cell) => {
      const str = String(cell.value ?? '')
      const longestLine = str.split('\n').reduce((m, line) => Math.max(m, line.length), 0)
      if (longestLine + 3 > best) best = longestLine + 3
    })
    col.width = Math.min(Math.max(best, minWidth), maxWidth)
  })
}

/**
 * Exports completeness summary + itemized gaps (Strands, ATL, Comments & Learning Progress)
 * to a multi-sheet .xlsx file.
 */
export async function exportPypCompletenessExcel({
  classReports = [],
  semester = '1',
  lpTerm = '1',
  yearName = ''
}) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'CCS School Admin - PYP Grade Recap'
  wb.created = new Date()

  // ── Sheet 1: Class Summary ──────────────────────────────────────────────────
  const wsSummary = wb.addWorksheet('Class Summary', {
    views: [{ state: 'frozen', ySplit: 1 }]
  })
  const summaryHeader = wsSummary.addRow([
    'Class',
    'Level',
    'Homeroom Teacher',
    'Active Students',
    'Strands (Complete/Total)',
    'ATL (Complete/Total)',
    'Homeroom Comment (Filled/Students)',
    `Learning Progress Milestones T${lpTerm}`,
    `Learning Progress Suggestions T${lpTerm}`,
    'Total Gaps',
    'Status'
  ])
  applyHeaderStyle(summaryHeader)

  for (const r of classReports) {
    const strandText = r.strandTotal > 0 ? `${r.strandComplete}/${r.strandTotal}` : '-'
    const atlText = r.showFullClass
      ? (r.atlTotal > 0 ? `${r.atlComplete}/${r.atlTotal}` : 'No ATL')
      : 'Homeroom / Admin Only'
    const commentText = r.showFullClass
      ? `${r.commentCompleteCount}/${r.studentCount}`
      : 'Homeroom / Admin Only'
    const lpMilestoneText = r.showFullClass && r.hasNurseryProgression
      ? `${r.lpMilestoneCompleteCount}/${r.studentCount}`
      : '-'
    const lpSuggestionText = r.showFullClass && r.hasNurseryProgression
      ? `${r.lpSuggestionCompleteCount}/${r.studentCount}`
      : '-'
    const statusLabel = r.totalIssues === 0
      ? 'Complete'
      : (r.hasMissingTotal ? 'Has Empty Items' : 'Incomplete')
    const statusKey = r.totalIssues === 0 ? 'complete' : (r.hasMissingTotal ? 'missing' : 'partial')

    const row = wsSummary.addRow([
      r.kelasName,
      r.levelLabel,
      r.homeroomNames || '-',
      r.studentCount,
      strandText,
      atlText,
      commentText,
      lpMilestoneText,
      lpSuggestionText,
      r.totalIssues,
      statusLabel
    ])
    applyDataRowStyle(row, statusKey)
  }
  autoFitColumns(wsSummary, 14, 42)

  // ── Sheet 2: Missing Strands ───────────────────────────────────────────────
  const wsStrands = wb.addWorksheet('Missing Strands', {
    views: [{ state: 'frozen', ySplit: 1 }]
  })
  const strandHeader = wsStrands.addRow([
    'Class',
    'Subject',
    'Strand',
    'Assigned Teacher',
    'Status',
    'Unit Breakdown',
    'Missing Count',
    'Students Missing Grades'
  ])
  applyHeaderStyle(strandHeader)

  let strandGapCount = 0
  for (const r of classReports) {
    for (const item of r.incompleteStrands) {
      strandGapCount++
      const unitDetail = item.unitSummaries
        .map(u => `U${u.unitNumber}: ${u.filledCount}/${r.studentCount}`)
        .join(', ') || `No S${semester} Units`
      const statusLabel = item.status === 'missing' ? 'All Empty' : 'Partial'
      const missingCountLabel = item.status === 'missing'
        ? `${r.studentCount}/${r.studentCount} students`
        : `${item.missingStudentsDisplay.length} student(s)`
      const row = wsStrands.addRow([
        r.kelasName,
        item.subjectName,
        item.strandName,
        item.teacherLabel || '-',
        statusLabel,
        unitDetail,
        missingCountLabel,
        item.missingStudentsText || 'All students in class'
      ])
      applyDataRowStyle(row)
    }
  }
  if (strandGapCount === 0) {
    const emptyRow = wsStrands.addRow(['All selected classes have 100% complete Strand grades.', '', '', '', '', '', '', ''])
    applyDataRowStyle(emptyRow)
  }
  autoFitColumns(wsStrands, 14, 60)

  // ── Sheet 3: Missing ATL ───────────────────────────────────────────────────
  const wsAtl = wb.addWorksheet('Missing ATL', {
    views: [{ state: 'frozen', ySplit: 1 }]
  })
  const atlHeader = wsAtl.addRow([
    'Class',
    'Unit',
    'ATL Skill',
    'Homeroom Teacher',
    'Status',
    'Filled / Total',
    'Students Missing Assessment'
  ])
  applyHeaderStyle(atlHeader)

  let atlGapCount = 0
  for (const r of classReports) {
    for (const item of r.incompleteAtls) {
      atlGapCount++
      const statusLabel = item.status === 'missing' ? 'All Empty' : 'Partial'
      const row = wsAtl.addRow([
        r.kelasName,
        item.unitTitle,
        item.atlName,
        r.homeroomNames || '-',
        statusLabel,
        `${item.filledCount}/${r.studentCount}`,
        item.missingStudents.length === r.studentCount
          ? 'All students in class'
          : item.missingStudents.map(s => s.name).join(', ')
      ])
      applyDataRowStyle(row)
    }
  }
  if (atlGapCount === 0) {
    const emptyRow = wsAtl.addRow(['All ATL assessments for units in this semester are complete.', '', '', '', '', '', ''])
    applyDataRowStyle(emptyRow)
  }
  autoFitColumns(wsAtl, 14, 58)

  // ── Sheet 4: Comments & Learning Progress ──────────────────────────────────
  const wsOther = wb.addWorksheet('Comments & Learning Progress', {
    views: [{ state: 'frozen', ySplit: 1 }]
  })
  const otherHeader = wsOther.addRow([
    'Class',
    'Category',
    'Period',
    'Homeroom Teacher',
    'Status',
    'Filled / Total',
    'Incomplete Students'
  ])
  applyHeaderStyle(otherHeader)

  let otherGapCount = 0
  for (const r of classReports) {
    if (!r.showFullClass) continue
    if (r.commentMissingStudents.length > 0) {
      otherGapCount++
      const row = wsOther.addRow([
        r.kelasName,
        'Homeroom Comment',
        `Semester ${semester}`,
        r.homeroomNames || '-',
        r.commentCompleteCount === 0 ? 'All Empty' : 'Partial',
        `${r.commentCompleteCount}/${r.studentCount}`,
        r.commentMissingStudents.length === r.studentCount
          ? 'All students in class'
          : r.commentMissingStudents.map(s => s.name).join(', ')
      ])
      applyDataRowStyle(row)
    }
    if (r.hasNurseryProgression && r.lpMilestoneMissingStudents.length > 0) {
      otherGapCount++
      const row = wsOther.addRow([
        r.kelasName,
        'Learning Progress Milestones',
        `Term ${lpTerm}`,
        r.homeroomNames || '-',
        r.lpMilestoneCompleteCount === 0 ? 'All Empty' : 'Partial',
        `${r.lpMilestoneCompleteCount}/${r.studentCount}`,
        r.lpMilestoneMissingStudents.length === r.studentCount
          ? 'All students in class'
          : r.lpMilestoneMissingStudents.map(s => s.name).join(', ')
      ])
      applyDataRowStyle(row)
    }
    if (r.hasNurseryProgression && r.lpSuggestionMissingStudents.length > 0) {
      otherGapCount++
      const row = wsOther.addRow([
        r.kelasName,
        'Learning Progress Suggestions',
        `Term ${lpTerm}`,
        r.homeroomNames || '-',
        r.lpSuggestionCompleteCount === 0 ? 'All Empty' : 'Partial',
        `${r.lpSuggestionCompleteCount}/${r.studentCount}`,
        r.lpSuggestionMissingStudents.length === r.studentCount
          ? 'All students in class'
          : r.lpSuggestionMissingStudents.map(s => s.name).join(', ')
      ])
      applyDataRowStyle(row)
    }
  }
  if (otherGapCount === 0) {
    const emptyRow = wsOther.addRow(['All Homeroom Comments and Learning Progress items are complete.', '', '', '', '', '', ''])
    applyDataRowStyle(emptyRow)
  }
  autoFitColumns(wsOther, 14, 62)

  // Trigger browser download
  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  })
  const safeYear = String(yearName || '').replace(/[^a-zA-Z0-9\-]/g, '-').replace(/^-+|-+$/g, '') || 'AY'
  const todayWIB = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)
  const filename = `PYP_Completeness_Recap_Sem${semester}_${safeYear}_${todayWIB}.xlsx`

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
