-- ==============================================================================
-- Migration: Add per-term support to nursery_student_suggestion
-- Description: Allows each Term (1-4) to store its own "Suggestion(s) to move forward".
--              Existing rows default to term = 1 (preserving all prior Term 1 data).
-- ==============================================================================

ALTER TABLE public.nursery_student_suggestion
  ADD COLUMN IF NOT EXISTS term SMALLINT NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_nursery_suggestion_term'
  ) THEN
    ALTER TABLE public.nursery_student_suggestion
      ADD CONSTRAINT chk_nursery_suggestion_term CHECK (term BETWEEN 1 AND 4);
  END IF;
END $$;

ALTER TABLE public.nursery_student_suggestion
  DROP CONSTRAINT IF EXISTS uq_nursery_student_class_suggestion;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_nursery_student_class_term_suggestion'
  ) THEN
    ALTER TABLE public.nursery_student_suggestion
      ADD CONSTRAINT uq_nursery_student_class_term_suggestion UNIQUE (kelas_id, student_user_id, term);
  END IF;
END $$;

DROP INDEX IF EXISTS idx_nursery_suggestion_lookup;
CREATE INDEX IF NOT EXISTS idx_nursery_suggestion_lookup
  ON public.nursery_student_suggestion (kelas_id, student_user_id, term);
