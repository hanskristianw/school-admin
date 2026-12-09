-- ==============================================================================
-- Migration: Require supporting document upload for Incidental Leave
-- Sets requires_upload = TRUE and adds a clear upload_label on leave_types row.
-- ==============================================================================

UPDATE public.leave_types
SET requires_upload = TRUE,
    upload_label = 'Upload supporting document (Dokumen pendukung wajib)'
WHERE code = 'incidental_leave';
