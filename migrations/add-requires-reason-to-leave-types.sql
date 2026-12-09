-- ==============================================================================
-- Migration: Add requires_reason column to public.leave_types
-- Requires staff to provide written explanation (attendance_excuses.other_reason)
-- for Traffic Jam / Transportation Issue, Sick / Unwell, Family / Personal Matter, and Other.
-- Existing attendance_excuses rows with NULL other_reason remain valid and untouched.
-- ==============================================================================

ALTER TABLE public.leave_types
  ADD COLUMN IF NOT EXISTS requires_reason BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.leave_types
SET requires_reason = TRUE
WHERE code IN ('traffic_jam', 'sick', 'family_personal', 'other');
