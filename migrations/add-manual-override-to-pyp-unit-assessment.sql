-- ==============================================================================
-- Migration: Add manual override audit columns to public.pyp_unit_assessment
-- Allows Unit Overall Rating to auto-calculate from linked ATL skills while
-- preserving explicit teacher overrides with attribution and auto comparison.
-- ==============================================================================

ALTER TABLE public.pyp_unit_assessment
  ADD COLUMN IF NOT EXISTS is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS override_by_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS auto_rating VARCHAR(50);

-- Backfill existing non-N/A manual ratings so prior manual entries remain marked
UPDATE public.pyp_unit_assessment
SET is_manual_override = TRUE
WHERE rating IS NOT NULL
  AND rating <> 'N/A'
  AND is_manual_override IS DISTINCT FROM TRUE;
