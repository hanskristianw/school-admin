-- ==============================================================================
-- Add include_in_conversion column to pyp_subject
-- Determines whether a PYP master subject appears in the Conversion Report
-- (0-100 DIKNAS / Evaluasi Belajar Akhir Semester).
-- Copy & Run in Supabase SQL Editor
-- ==============================================================================

ALTER TABLE public.pyp_subject
  ADD COLUMN IF NOT EXISTS include_in_conversion BOOLEAN NOT NULL DEFAULT TRUE;

-- Exclude non-DIKNAS subjects by default (Technology & Kurikulum PAUD)
UPDATE public.pyp_subject
  SET include_in_conversion = FALSE
  WHERE UPPER(COALESCE(code, '')) IN ('IT', 'PAUD');
