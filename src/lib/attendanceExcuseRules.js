// Shared rules for attendance excuse categories requiring written details (`other_reason`)

export const DEFAULT_REASON_REQUIRED_CODES = [
  'traffic_jam',
  'sick',
  'family_personal',
  'personal_family',
  'certain_leave',
  'other',
]

/**
 * Determines whether an attendance excuse category requires a written explanation (`other_reason`).
 * Reads the DB flag `leave_types.requires_reason` when available, with fallback to default required codes
 * for environments where the migration column has not yet been applied or for static Temporary Exit categories.
 */
export function categoryRequiresReason(categoryCode, leaveTypeRow = null) {
  if (!categoryCode) return false
  if (categoryCode === 'other') return true
  if (leaveTypeRow && typeof leaveTypeRow.requires_reason === 'boolean') {
    return Boolean(leaveTypeRow.requires_reason)
  }
  return DEFAULT_REASON_REQUIRED_CODES.includes(categoryCode)
}
