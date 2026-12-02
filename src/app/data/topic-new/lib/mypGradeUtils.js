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
 * 2. Sum all non-null rounded criterion averages (0-32 for 4 criteria).
 * 3. Map total to 1-7 using `customGradeBoundaries` or IB MYP default [5, 9, 14, 18, 23, 27] scaled by criteriaCount/4.
 */
export function computeMypSemesterFinalGrade(gradesData = [], customGradeBoundaries = null) {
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

  const criteriaValues = [critA, critB, critC, critD].filter(v => v !== null)
  if (criteriaValues.length === 0) return null

  const total = criteriaValues.reduce((a, b) => a + b, 0)
  const scale = criteriaValues.length / 4
  const custom = parseCustomGradeBoundaries(customGradeBoundaries)
  const b = custom || [5, 9, 14, 18, 23, 27].map(v => Math.round(v * scale))

  let finalGrade = 7
  if (total <= b[0]) finalGrade = 1
  else if (total <= b[1]) finalGrade = 2
  else if (total <= b[2]) finalGrade = 3
  else if (total <= b[3]) finalGrade = 4
  else if (total <= b[4]) finalGrade = 5
  else if (total <= b[5]) finalGrade = 6

  return {
    finalGrade,
    total,
    maxTotal: criteriaValues.length * 8,
    critA,
    critB,
    critC,
    critD
  }
}
