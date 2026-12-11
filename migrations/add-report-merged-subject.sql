-- ==============================================================================
-- Migration: Virtual Merged Report Subjects per Class (MYP)
-- Purpose: Allow specific classes (e.g., Grade 10 BioChem + Physics) to be
--          merged on official MYP report cards with custom name, averaged
--          criterion scores, combined teacher names, selected comment source,
--          and custom uploaded icon while teachers keep grading separately.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.report_merged_subject (
  id BIGSERIAL PRIMARY KEY,
  kelas_id INTEGER NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
  merged_name VARCHAR(120) NOT NULL,
  source_subject_ids INTEGER[] NOT NULL,
  comment_source_subject_id INTEGER NULL REFERENCES public.subject(subject_id) ON DELETE SET NULL,
  icon_url TEXT NULL,
  core_subject BOOLEAN NOT NULL DEFAULT TRUE,
  print_order INTEGER NOT NULL DEFAULT 0,
  subject_group_id INTEGER NULL REFERENCES public.subject_group(id) ON DELETE SET NULL,
  custom_grade_boundaries JSONB NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT report_merged_subject_min_sources CHECK (array_length(source_subject_ids, 1) >= 2)
);

CREATE INDEX IF NOT EXISTS idx_report_merged_subject_kelas_id
  ON public.report_merged_subject (kelas_id);

ALTER TABLE public.report_merged_subject ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all select report_merged_subject" ON public.report_merged_subject;
CREATE POLICY "Allow all select report_merged_subject"
  ON public.report_merged_subject FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow all insert report_merged_subject" ON public.report_merged_subject;
CREATE POLICY "Allow all insert report_merged_subject"
  ON public.report_merged_subject FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all update report_merged_subject" ON public.report_merged_subject;
CREATE POLICY "Allow all update report_merged_subject"
  ON public.report_merged_subject FOR UPDATE USING (true);

DROP POLICY IF EXISTS "Allow all delete report_merged_subject" ON public.report_merged_subject;
CREATE POLICY "Allow all delete report_merged_subject"
  ON public.report_merged_subject FOR DELETE USING (true);
