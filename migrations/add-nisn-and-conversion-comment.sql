-- ==============================================================================
-- Add NISN (users) and Bahasa Indonesia Conversion Comment (mentor_comment)
-- Copy & Run in Supabase SQL Editor
-- ==============================================================================

-- 1. NISN (Nomor Induk Siswa Nasional) for students on PYP SD Conversion Report
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS nisn VARCHAR(30);

-- 2. Bahasa Indonesia Homeroom Teacher Comment specifically for SD Conversion Report
ALTER TABLE public.mentor_comment
  ADD COLUMN IF NOT EXISTS conversion_comment_text TEXT;
