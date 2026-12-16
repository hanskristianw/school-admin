-- Add affects_students flag to school_holidays so staff/global/academic holidays
-- can cleanly control whether student timetables are also marked as holiday.
-- Safe to run multiple times (idempotent).

ALTER TABLE school_holidays
  ADD COLUMN IF NOT EXISTS affects_students BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN school_holidays.affects_students IS
  'When true, this holiday also applies to student timetables, Weekly Calendar, Weekly Overview, and Dashboards.';

-- Default existing non-teaching operational role holidays to affects_students = false.
-- Teaching & academic leadership roles:
--   1 (Admin - MYP), 2 (MYP Teacher), 4 (Principal), 5 (MYP Counselor),
--   6 (Vice Principal Student Affairs), 7 (Vice Principal Curriculum),
--   15 (PYP Teacher), 16 (Admin - Head of School),
--   23 (PYP Counselor), 24 (PYP Vice Principal)
-- Global rows (role_id IS NULL) remain affects_students = true.
UPDATE school_holidays
SET affects_students = false
WHERE role_id IS NOT NULL
  AND role_id NOT IN (1, 2, 4, 5, 6, 7, 15, 16, 23, 24);
