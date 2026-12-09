-- ==============================================================================
-- Migration: Add SMP/SMA dual school stamp support for MYP report cards
-- 1. report_settings.stamp_url_sma: separate stamp slot for Senior High (SMA)
-- 2. kelas.stamp_level: explicit 'SMP' | 'SMA' selection per class (optional; auto-detected from grade name when NULL)
-- ==============================================================================

ALTER TABLE public.report_settings
  ADD COLUMN IF NOT EXISTS stamp_url_sma TEXT;

ALTER TABLE public.kelas
  ADD COLUMN IF NOT EXISTS stamp_level VARCHAR(20);

-- Backfill existing MYP classes (kelas_unit_id = 2): Grade 10-12 -> 'SMA', others -> 'SMP'
UPDATE public.kelas
SET stamp_level = CASE
  WHEN kelas_nama ~* '\m(grade|kelas|g)\s*(10|11|12)\M' THEN 'SMA'
  ELSE 'SMP'
END
WHERE kelas_unit_id = 2
  AND (stamp_level IS NULL OR stamp_level = '');
