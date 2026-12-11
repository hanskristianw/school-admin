-- ==============================================================================
-- Migration: Fix attendance_notification_log constraints
-- Purpose:
--   1. Allow NULL in `success` (used when a user has no email configured).
--   2. Allow 'absent' and 'duty:%' prefixes in `notif_type` check constraint so
--      attendance absence logs and multi-duty daily reminders never collide.
-- ==============================================================================

ALTER TABLE public.attendance_notification_log
  ALTER COLUMN success DROP NOT NULL;

ALTER TABLE public.attendance_notification_log
  DROP CONSTRAINT IF EXISTS attendance_notification_log_notif_type_check;

ALTER TABLE public.attendance_notification_log
  ADD CONSTRAINT attendance_notification_log_notif_type_check
  CHECK (
    notif_type IN ('absent', 'late', 'leave_early', 'no_checkin', 'no_checkout')
    OR notif_type LIKE 'duty:%'
  );
