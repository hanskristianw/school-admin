/**
 * Parse custom_grade_boundaries cleanly whether stored as an array or JSON string.
 */
export function parseCustomGradeBoundaries(raw) {
  if (!raw) return null
  if (Array.isArray(raw)) {
    const nums = raw.map(Number)
    return nums.length === 6 && nums.every(n => !Number.isNaN(n)) ? nums : null
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parseCustomGradeBoundaries(parsed)
    } catch {
      return null
    }
  }
  return null
}

/**
 * Compute official IB MYP Semester Final Grade (1-7 scale), matching pdfGenerators.js:
 * 1. Average each Criterion (A, B, C, D) across all assessments in that semester, rounded per criterion.
 * 2. Require all criteria configured for the subject (`requiredCriteria`, e.g. ['A','B'], ['A','B','C'], or ['A','B','C','D'])
 *    to have scores before emitting a Semester Final Grade (1-7).
 * 3. Sum the criteria and map total to 1-7 using `customGradeBoundaries` or IB MYP default [5, 9, 14, 18, 23, 27] scaled by criteriaCount/4.
 */
export function computeMypSemesterFinalGrade(gradesData = [], customGradeBoundaries = null, requiredCriteria = null) {
  if (!gradesData || gradesData.length === 0) return null

  const avgCrit = (key) => {
    const vals = gradesData
      .map(g => g[key])
      .filter(v => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v)))
      .map(Number)
    return vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null
  }

  const critA = avgCrit('criterion_a_grade')
  const critB = avgCrit('criterion_b_grade')
  const critC = avgCrit('criterion_c_grade')
  const critD = avgCrit('criterion_d_grade')
  const critByCode = { A: critA, B: critB, C: critC, D: critD }

  const VALID_CODES = ['A', 'B', 'C', 'D']
  const normalizedRequired = Array.isArray(requiredCriteria)
    ? VALID_CODES.filter(code => requiredCriteria.some(c => String(c || '').trim().toUpperCase() === code))
    : []

  const expectedCodes = normalizedRequired.length > 0
    ? normalizedRequired
    : VALID_CODES.filter(code => critByCode[code] !== null)

  const filledCriteria = expectedCodes.filter(code => critByCode[code] !== null)
  const missingCriteria = expectedCodes.filter(code => critByCode[code] === null)

  // If no criteria have any recorded grade at all, nothing to display
  if (filledCriteria.length === 0 && VALID_CODES.every(code => critByCode[code] === null)) {
    return null
  }

  const isComplete = expectedCodes.length > 0 && missingCriteria.length === 0
  const criteriaValues = filledCriteria.map(code => critByCode[code])
  const total = criteriaValues.reduce((a, b) => a + b, 0)
  const maxTotal = expectedCodes.length * 8

  let finalGrade = null
  if (isComplete) {
    const scale = criteriaValues.length / 4
    const custom = parseCustomGradeBoundaries(customGradeBoundaries)
    const b = custom || [5, 9, 14, 18, 23, 27].map(v => Math.round(v * scale))

    finalGrade = 7
    if (total <= b[0]) finalGrade = 1
    else if (total <= b[1]) finalGrade = 2
    else if (total <= b[2]) finalGrade = 3
    else if (total <= b[3]) finalGrade = 4
    else if (total <= b[4]) finalGrade = 5
    else if (total <= b[5]) finalGrade = 6
  }

  return {
    finalGrade,
    isComplete,
    requiredCriteria: expectedCodes,
    missingCriteria,
    filledCount: filledCriteria.length,
    requiredCount: expectedCodes.length,
    total,
    maxTotal,
    critA,
    critB,
    critC,
    critD
  }
}
