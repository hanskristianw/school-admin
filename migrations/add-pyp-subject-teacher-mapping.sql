-- ==============================================================================
-- MIGRATION: Dynamic Homeroom vs Specific Teacher Mapping for PYP Subjects
-- Run this in Supabase SQL Editor.
--
-- Supports both:
--   1. pyp_subject.teacher_mode = 'homeroom' -> Automatically taught by each
--      class's Homeroom Teacher(s) (kelas.kelas_user_id / kelas_user_id_2).
--   2. pyp_subject.teacher_mode = 'specific' -> Taught by specific assigned
--      teacher(s) (teacher_user_id / teacher_user_id_2) per class.
--   3. pyp_subject.teacher_mode = 'mixed' -> Per-class choice: classes with NULL
--      teacher_user_id use Homeroom Teacher(s); classes with a specific
--      teacher_user_id use that specific teacher.
-- ==============================================================================

ALTER TABLE public.pyp_subject
  ADD COLUMN IF NOT EXISTS teacher_mode VARCHAR(20) NOT NULL DEFAULT 'homeroom';

ALTER TABLE public.pyp_subject_class
  ADD COLUMN IF NOT EXISTS teacher_user_id INTEGER NULL REFERENCES public.users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS teacher_user_id_2 INTEGER NULL REFERENCES public.users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS include_homeroom BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_pyp_subject_class_teacher_1
  ON public.pyp_subject_class(teacher_user_id);

CREATE INDEX IF NOT EXISTS idx_pyp_subject_class_teacher_2
  ON public.pyp_subject_class(teacher_user_id_2);
