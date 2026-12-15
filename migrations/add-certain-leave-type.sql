-- ==============================================================================
-- Migration: Add `certain_leave` ("Certain Leave") to public.leave_types
-- Category for Absent excuses with mandatory explanation (`requires_reason = true`)
-- and optional supporting document upload (`requires_upload = false`,
-- `upload_label` provided so the upload control remains visible as optional).
-- ==============================================================================

INSERT INTO public.leave_types (
  code,
  name_id,
  name_en,
  issue_types,
  max_days,
  requires_upload,
  upload_label,
  is_paid,
  sort_order,
  is_active,
  requires_reason
)
VALUES (
  'certain_leave',
  'Certain Leave',
  'Certain Leave',
  ARRAY['absent']::TEXT[],
  NULL,
  FALSE,
  'Upload supporting document',
  TRUE,
  52,
  TRUE,
  TRUE
)
ON CONFLICT (code) DO UPDATE SET
  name_id = EXCLUDED.name_id,
  name_en = EXCLUDED.name_en,
  issue_types = EXCLUDED.issue_types,
  max_days = EXCLUDED.max_days,
  requires_upload = EXCLUDED.requires_upload,
  upload_label = EXCLUDED.upload_label,
  is_paid = EXCLUDED.is_paid,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active,
  requires_reason = EXCLUDED.requires_reason;
