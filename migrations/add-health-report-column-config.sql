-- ==============================================================================
-- Migration: Configurable MYP Health Report Columns per Academic Year, Class & Semester
-- Purpose: Prevent year-to-year curriculum/health-check policy changes from breaking
--          or altering historical MYP Health Report Cards.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.health_report_column_config (
  id BIGSERIAL PRIMARY KEY,
  year_id BIGINT NOT NULL REFERENCES public.year(year_id) ON DELETE CASCADE,
  kelas_id BIGINT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
  semester SMALLINT NOT NULL CHECK (semester IN (1, 2)),
  physical_columns JSONB NOT NULL DEFAULT '["eye","ear","dental","blood_pressure","gda","hb","color_blindness","nails","hair"]'::jsonb,
  growth_columns JSONB NOT NULL DEFAULT '["height","weight"]'::jsonb,
  show_immunization BOOLEAN NOT NULL DEFAULT TRUE,
  show_health_record BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_health_report_col_config UNIQUE (year_id, kelas_id, semester)
);

CREATE INDEX IF NOT EXISTS idx_hr_col_config_year_sem
  ON public.health_report_column_config (year_id, semester);

ALTER TABLE public.health_report_column_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all select health_report_column_config" ON public.health_report_column_config;
CREATE POLICY "Allow all select health_report_column_config"
  ON public.health_report_column_config FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow all insert health_report_column_config" ON public.health_report_column_config;
CREATE POLICY "Allow all insert health_report_column_config"
  ON public.health_report_column_config FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all update health_report_column_config" ON public.health_report_column_config;
CREATE POLICY "Allow all update health_report_column_config"
  ON public.health_report_column_config FOR UPDATE USING (true);

DROP POLICY IF EXISTS "Allow all delete health_report_column_config" ON public.health_report_column_config;
CREATE POLICY "Allow all delete health_report_column_config"
  ON public.health_report_column_config FOR DELETE USING (true);
