-- ==============================================================================
-- MIGRATION: Collaborative Homeroom + Specific Teacher Access on pyp_subject_class
-- Run this in Supabase SQL Editor.
--
-- Allows a Specific Subject Teacher assignment on `pyp_subject_class` to also
-- grant access to the class's Homeroom Teacher(s) (`include_homeroom = TRUE`),
-- e.g. for PYP English co-taught by Homeroom + Native/English Specialist.
-- ==============================================================================

ALTER TABLE public.pyp_subject_class
  ADD COLUMN IF NOT EXISTS include_homeroom BOOLEAN NOT NULL DEFAULT FALSE;
