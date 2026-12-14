/**
 * Shared helpers for per-class virtual MYP Merged Report Subjects (`report_merged_subject`).
 * Teachers continue planning, grading, and commenting on each source subject separately;
 * MYP report previews and PDF exports merge configured source subjects cleanly into one entry.
 */

export function isMissingMergedSubjectTableError(err) {
  if (!err) return false
  const code = String(err.code || '')
  const msg = String(err.message || err.details || err.hint || '').toLowerCase()
  return code === '42P01' || code === 'PGRST205' || msg.includes('report_merged_subject')
}

export async function fetchMergedSubjectsForClass(supabaseClient, kelasId) {
  if (!supabaseClient || !kelasId) return []
  try {
    const { data, error } = await supabaseClient
      .from('report_merged_subject')
      .select('*')
      .eq('kelas_id', Number(kelasId))
      .eq('is_active', true)
      .order('print_order', { ascending: true })
      .order('id', { ascending: true })

    if (error) {
      if (isMissingMergedSubjectTableError(error)) return []
      console.warn('[mypMergedSubjects] fetch error:', error.message)
      return []
    }
    return data || []
  } catch (err) {
    if (!isMissingMergedSubjectTableError(err)) {
      console.warn('[mypMergedSubjects] fetch exception:', err?.message)
    }
    return []
  }
}

/**
 * Compute MYP IB 1-7 Progress Overview from `{ A, B, C, D }` criterion integers.
 * When `options.requireAllCriteria` is true (Core subjects), returns `semesterOverview: null`
 * unless all 4 criteria (A, B, C, D) are filled.
 */
export function computeIbOverviewFromGrades(grades, customGradeBoundaries = null, options = {}) {
  const { requireAllCriteria = false } = options || {}
  const vals = ['A', 'B', 'C', 'D']
    .map(cr => grades?.[cr])
    .filter(v => v !== null && v !== undefined && Number.isFinite(Number(v)))
    .map(Number)

  if (vals.length === 0) {
    return { semesterOverview: null, criteriaTotal: null, numCriteria: 0 }
  }

  const total = vals.reduce((a, b) => a + b, 0)
  if (requireAllCriteria && vals.length < 4) {
    return { semesterOverview: null, criteriaTotal: total, numCriteria: vals.length }
  }

  const scale = vals.length / 4
  const bounds = (Array.isArray(customGradeBoundaries) && customGradeBoundaries.length === 6)
    ? customGradeBoundaries.map(Number)
    : [5, 9, 14, 18, 23, 27].map(v => Math.round(v * scale))

  let overview = 7
  if (total <= bounds[0]) overview = 1
  else if (total <= bounds[1]) overview = 2
  else if (total <= bounds[2]) overview = 3
  else if (total <= bounds[3]) overview = 4
  else if (total <= bounds[4]) overview = 5
  else if (total <= bounds[5]) overview = 6

  return {
    semesterOverview: overview,
    criteriaTotal: total,
    numCriteria: vals.length
  }
}

/**
 * Compute 50:50 per-subject criterion averages (`Math.round(mean)`), ignoring null criteria on a single source.
 */
export function mergeCriterionGrades(rows) {
  const merged = { A: null, B: null, C: null, D: null }
  if (!Array.isArray(rows) || rows.length === 0) return merged

  for (const cr of ['A', 'B', 'C', 'D']) {
    const vals = rows
      .map(r => r?.grades?.[cr])
      .filter(v => v !== null && v !== undefined && Number.isFinite(Number(v)))
      .map(Number)
    merged[cr] = vals.length > 0
      ? Math.round(vals.reduce((sum, v) => sum + v, 0) / vals.length)
      : null
  }
  return merged
}

/**
 * Resolve a stable numeric subject_id for tie-breaking when two MYP subjects share the same `print_order`.
 * Mirrors `/data/subject`'s `.order('print_order').order('subject_id')`, using the lowest source subject_id
 * for virtual merged report subjects (`merged_<id>`).
 */
function resolveNumericSortSubjectId(row) {
  const directId = Number(row?.subject_id)
  if (Number.isFinite(directId)) return directId
  if (Array.isArray(row?.source_subject_ids) && row.source_subject_ids.length > 0) {
    const nums = row.source_subject_ids.map(Number).filter(Number.isFinite)
    if (nums.length > 0) return Math.min(...nums)
  }
  const fallbackId = Number(row?.criteria_source_subject_id)
  return Number.isFinite(fallbackId) ? fallbackId : Number.MAX_SAFE_INTEGER
}

/**
 * Sort MYP report rows consistently: Core subjects first, Non-Core second; within each group,
 * `print_order` ascending then `subject_id` ascending (matching `/data/subject`), then name.
 */
export function compareMypReportRows(a, b) {
  if (Boolean(a?.core_subject) !== Boolean(b?.core_subject)) {
    return a?.core_subject ? -1 : 1
  }
  const orderDiff = (Number(a?.print_order) || 0) - (Number(b?.print_order) || 0)
  if (orderDiff !== 0) return orderDiff

  const idDiff = resolveNumericSortSubjectId(a) - resolveNumericSortSubjectId(b)
  if (idDiff !== 0) return idDiff

  return String(a?.subject_name || '').localeCompare(String(b?.subject_name || ''))
}

/**
 * Merge configured source subjects inside `reportRows` for single/ZIP PDFs and HTML Preview.
 * Keeps `source_subject_ids` separate anywhere else (such as `/data/rank`).
 */
export function applyMergedSubjectsToReportRows({
  reportRows,
  mergedConfigs,
  commentBySubjectId = null,
  sourceMetaBySubjectId = null
}) {
  if (!Array.isArray(reportRows) || reportRows.length === 0) return []
  if (!Array.isArray(mergedConfigs) || mergedConfigs.length === 0) {
    return [...reportRows].sort(compareMypReportRows)
  }

  const consumedSubjectIds = new Set()
  const syntheticRows = []

  for (const cfg of mergedConfigs) {
    if (!cfg || !Array.isArray(cfg.source_subject_ids) || cfg.source_subject_ids.length < 2) continue
    const sourceIds = cfg.source_subject_ids.map(Number).filter(n => Number.isFinite(n))
    if (sourceIds.length < 2) continue

    const matchedById = new Map()
    for (const r of reportRows) {
      const sid = Number(r.subject_id)
      if (sourceIds.includes(sid) && !consumedSubjectIds.has(sid)) {
        matchedById.set(sid, r)
      }
    }

    // Order matched rows by sourceIds sequence
    const matchedRows = sourceIds.map(sid => matchedById.get(sid)).filter(Boolean)
    if (matchedRows.length === 0) continue

    matchedRows.forEach(r => consumedSubjectIds.add(Number(r.subject_id)))

    const grades = mergeCriterionGrades(matchedRows)
    const customBounds = (Array.isArray(cfg.custom_grade_boundaries) && cfg.custom_grade_boundaries.length === 6)
      ? cfg.custom_grade_boundaries.map(Number)
      : (matchedRows.find(r => Array.isArray(r.custom_grade_boundaries) && r.custom_grade_boundaries.length === 6)?.custom_grade_boundaries || null)

    const commentSourceId = Number(cfg.comment_source_subject_id) || sourceIds[0]
    const primaryRow = matchedById.get(commentSourceId) || matchedRows[0]
    const resolvedCore = cfg.core_subject !== undefined && cfg.core_subject !== null
      ? Boolean(cfg.core_subject)
      : Boolean(primaryRow.core_subject)

    const { semesterOverview } = computeIbOverviewFromGrades(grades, customBounds, {
      requireAllCriteria: resolvedCore
    })

    // Combined teacher names across all configured source subjects (deduplicated preserving source order)
    const teacherNames = []
    const seenTeachers = new Set()
    for (const sid of sourceIds) {
      const tName = String(
        matchedById.get(sid)?.teacher_name ||
        sourceMetaBySubjectId?.get(sid)?.teacher_name ||
        ''
      ).trim()
      if (tName && tName !== '-' && !seenTeachers.has(tName)) {
        seenTeachers.add(tName)
        teacherNames.push(tName)
      }
    }
    const combinedTeacherName = teacherNames.length > 0 ? teacherNames.join(' & ') : '-'

    let resolvedComment = ''
    if (commentBySubjectId && typeof commentBySubjectId.get === 'function' && commentBySubjectId.has(commentSourceId)) {
      resolvedComment = commentBySubjectId.get(commentSourceId) || ''
    } else {
      resolvedComment = matchedById.get(commentSourceId)?.comment || ''
    }

    const resolvedIcon =
      cfg.icon_url ||
      matchedRows.find(r => r.subject_icon)?.subject_icon ||
      sourceMetaBySubjectId?.get(sourceIds[0])?.subject_icon ||
      null

    const resolvedGroupId =
      cfg.subject_group_id ||
      matchedRows.find(r => r.subject_group_id)?.subject_group_id ||
      null

    syntheticRows.push({
      subject_id: `merged_${cfg.id}`,
      is_merged: true,
      criteria_source_subject_id: Number(primaryRow.subject_id),
      source_subject_ids: sourceIds,
      subject_name: cfg.merged_name,
      subject_icon: resolvedIcon,
      core_subject: resolvedCore,
      is_community_project: false,
      print_order: cfg.print_order !== undefined && cfg.print_order !== null ? Number(cfg.print_order) : (primaryRow.print_order ?? 0),
      teacher_name: combinedTeacherName,
      grades,
      semester_overview: semesterOverview,
      comment: resolvedComment,
      subject_group_id: resolvedGroupId,
      myp_year_s1: primaryRow.myp_year_s1 || 1,
      myp_year_s2: primaryRow.myp_year_s2 || 1,
      custom_grade_boundaries: customBounds,
      cp_topic: ''
    })
  }

  const remaining = reportRows.filter(r => !consumedSubjectIds.has(Number(r.subject_id)))
  const combined = [...remaining, ...syntheticRows]

  combined.sort(compareMypReportRows)

  return combined
}

/**
 * Merge Semester 1 rows using identical `merged_<id>` keys so Semester 2 Progression & DIKNAS
 * aligns S1 and S2 cleanly for merged subjects.
 */
export function applyMergedSubjectsToSemester1Rows({ semester1Rows, mergedConfigs }) {
  if (!Array.isArray(semester1Rows) || semester1Rows.length === 0) return []
  if (!Array.isArray(mergedConfigs) || mergedConfigs.length === 0) {
    return [...semester1Rows].sort(compareMypReportRows)
  }

  const consumedSubjectIds = new Set()
  const syntheticRows = []

  for (const cfg of mergedConfigs) {
    if (!cfg || !Array.isArray(cfg.source_subject_ids) || cfg.source_subject_ids.length < 2) continue
    const sourceIds = cfg.source_subject_ids.map(Number).filter(n => Number.isFinite(n))
    if (sourceIds.length < 2) continue

    const matchedById = new Map()
    for (const r of semester1Rows) {
      const sid = Number(r.subject_id)
      if (sourceIds.includes(sid) && !consumedSubjectIds.has(sid)) {
        matchedById.set(sid, r)
      }
    }

    const matchedRows = sourceIds.map(sid => matchedById.get(sid)).filter(Boolean)
    if (matchedRows.length === 0) continue

    matchedRows.forEach(r => consumedSubjectIds.add(Number(r.subject_id)))

    const grades = mergeCriterionGrades(matchedRows)
    const customBounds = (Array.isArray(cfg.custom_grade_boundaries) && cfg.custom_grade_boundaries.length === 6)
      ? cfg.custom_grade_boundaries.map(Number)
      : (matchedRows.find(r => Array.isArray(r.custom_grade_boundaries) && r.custom_grade_boundaries.length === 6)?.custom_grade_boundaries || null)

    const primaryRow = matchedRows[0]
    const resolvedCore = cfg.core_subject !== undefined && cfg.core_subject !== null
      ? Boolean(cfg.core_subject)
      : Boolean(primaryRow.core_subject)

    const { semesterOverview, criteriaTotal, numCriteria } = computeIbOverviewFromGrades(grades, customBounds, {
      requireAllCriteria: resolvedCore
    })

    syntheticRows.push({
      subject_id: `merged_${cfg.id}`,
      source_subject_ids: sourceIds,
      subject_name: cfg.merged_name,
      core_subject: resolvedCore,
      print_order: cfg.print_order !== undefined && cfg.print_order !== null ? Number(cfg.print_order) : (primaryRow.print_order ?? 0),
      grades,
      semester_overview: semesterOverview,
      criteriaTotal,
      numCriteria,
      custom_grade_boundaries: customBounds
    })
  }

  const remaining = semester1Rows.filter(r => !consumedSubjectIds.has(Number(r.subject_id)))
  const combined = [...remaining, ...syntheticRows]

  combined.sort(compareMypReportRows)

  return combined
}
