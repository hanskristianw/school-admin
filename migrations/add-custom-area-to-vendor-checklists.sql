-- ============================================================
-- Migrasi: Dukungan Area / Ruangan Tambahan (Lain-lain / Custom Area)
-- pada tabel vendor_room_checklists
-- Jalankan di Supabase SQL Editor
-- ============================================================

ALTER TABLE public.vendor_room_checklists
  ALTER COLUMN room_id DROP NOT NULL;

ALTER TABLE public.vendor_room_checklists
  ADD COLUMN IF NOT EXISTS custom_area_name TEXT,
  ADD COLUMN IF NOT EXISTS vendor_user_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL;

ALTER TABLE public.vendor_room_checklists
  DROP CONSTRAINT IF EXISTS uq_vendor_room_date;

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_room_date_not_null
  ON public.vendor_room_checklists (room_id, check_date)
  WHERE room_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vendor_checklist_user_date
  ON public.vendor_room_checklists (vendor_user_id, check_date);
