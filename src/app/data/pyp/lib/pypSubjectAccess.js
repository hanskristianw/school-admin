/**
 * Shared dynamic PYP Subject <-> Teacher access & resolution helpers.
 * Supports subjects taught by Homeroom Teacher(s) ('homeroom') and/or
 * Specific Subject Teacher(s) assigned per class in `pyp_subject_class`.
 */

/**
 * Returns true when `userId` is Homeroom Teacher 1 or 2 for `cls`.
 */
export function isHomeroomOfClass(cls, userId) {
  if (!cls || !userId) return false
  const uid = Number(userId)
  if (!uid) return false
  return Number(cls.kelas_user_id) === uid || Number(cls.kelas_user_id_2) === uid
}

/**
 * Determine effective teaching assignment for one (subject, subjectClassRow) pair.
 * Per-class `teacher_user_id` / `teacher_user_id_2` takes precedence when assigned;
 * otherwise falls back to `subject.teacher_mode` ('homeroom' by default).
 */
export function canUserAccessPypSubjectInClass({
  userId,
  isAdminOrPrincipal = false,
  subject,
  subjectClassRow = null,
  cls = null
}) {
  if (isAdminOrPrincipal) return true
  const uid = Number(userId)
  if (!uid) return false

  if (subjectClassRow) {
    const t1 = subjectClassRow.teacher_user_id ? Number(subjectClassRow.teacher_user_id) : null
    const t2 = subjectClassRow.teacher_user_id_2 ? Number(subjectClassRow.teacher_user_id_2) : null
    if (t1 || t2) {
      if (t1 === uid || t2 === uid) return true
      // Collaborative mode: Homeroom Teachers share access alongside the specific teacher(s)
      return Boolean(subjectClassRow.include_homeroom) && isHomeroomOfClass(cls, uid)
    }
  }

  const mode = String(subject?.teacher_mode || 'homeroom').trim().toLowerCase()
  if (mode === 'homeroom' || mode === 'mixed') {
    return isHomeroomOfClass(cls, uid)
  }

  return false
}

/**
 * Build a concise human-readable label describing who teaches a PYP subject
 * across its assigned `pyp_subject_class` rows.
 */
export function summarizeSubjectTeachers({ subject, subjectClassRows = [], userNameById = new Map() }) {
  const mode = String(subject?.teacher_mode || 'homeroom').trim().toLowerCase()
  const teacherIds = new Set()
  let hasHomeroomClass = false

  for (const sc of subjectClassRows) {
    const t1 = sc.teacher_user_id ? Number(sc.teacher_user_id) : null
    const t2 = sc.teacher_user_id_2 ? Number(sc.teacher_user_id_2) : null
    if (t1) teacherIds.add(t1)
    if (t2) teacherIds.add(t2)
    if (t1 || t2) {
      if (sc.include_homeroom) hasHomeroomClass = true
    } else if (mode === 'homeroom' || mode === 'mixed') {
      hasHomeroomClass = true
    }
  }

  const teacherNames = Array.from(teacherIds)
    .map(id => userNameById.get(id))
    .filter(Boolean)

  if (teacherNames.length === 0) {
    return mode === 'specific'
      ? { mode: 'specific', label: 'Specific Teacher (Unassigned)', names: [], hasHomeroomFallback: false }
      : { mode: 'homeroom', label: 'Homeroom Teacher', names: [], hasHomeroomFallback: true }
  }

  if (hasHomeroomClass) {
    return {
      mode: 'mixed',
      label: `Homeroom + ${teacherNames.join(', ')}`,
      names: teacherNames,
      hasHomeroomFallback: true
    }
  }

  return {
    mode: 'specific',
    label: teacherNames.join(', '),
    names: teacherNames,
    hasHomeroomFallback: false
  }
}
