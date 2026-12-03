-- ============================================================
-- Migrasi: Dukungan Petugas Reliever & Gantikan Tugas (Coverage)
-- pada tabel vendor_room_checklists
-- Jalankan di Supabase SQL Editor
-- ============================================================

ALTER TABLE public.vendor_room_checklists
  ADD COLUMN IF NOT EXISTS is_reliever BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS covered_for_user_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS covered_for_name VARCHAR(150);

CREATE INDEX IF NOT EXISTS idx_vendor_checklist_covered_date
  ON public.vendor_room_checklists (covered_for_user_id, check_date);

CREATE INDEX IF NOT EXISTS idx_vendor_checklist_reliever_date
  ON public.vendor_room_checklists (is_reliever, check_date);
