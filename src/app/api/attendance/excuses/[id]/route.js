import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { syncUserLeaveQuota } from '@/lib/leaveQuotaSync'
import { categoryRequiresReason } from '@/lib/attendanceExcuseRules'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
)

const EXCUSE_SELECT = `
  id, user_id, excuse_type, attendance_date, late_minutes, exit_time, return_time, unit_id,
  category, other_reason, attachment_url, status,
  approver1_id, approver2_id,
  approver1_action, approver1_note, approver1_at,
  approver2_action, approver2_note, approver2_at,
  created_at, updated_at,
  submitter:user_id (user_id, user_nama_depan, user_nama_belakang, user_unit_id),
  unit:unit_id (unit_id, unit_name),
  approver1:approver1_id (user_id, user_nama_depan, user_nama_belakang),
  approver2:approver2_id (user_id, user_nama_depan, user_nama_belakang)
`

// GET /api/attendance/excuses/[id]
export async function GET(request, { params }) {
  try {
    const { id } = await params
    const { data, error } = await supabaseAdmin
      .from('attendance_excuses')
      .select(EXCUSE_SELECT)
      .eq('id', id)
      .single()
    if (error) throw error
    return NextResponse.json({ success: true, data })
  } catch (err) {
    return NextResponse.json({ success: false, message: err.message }, { status: 404 })
  }
}

// PATCH /api/attendance/excuses/[id]
// Body: { action: 'approved' | 'rejected', note?: string, approver_user_id: number }
export async function PATCH(request, { params }) {
  try {
    const { id } = await params
    const body = await request.json()
    const { action, note, approver_user_id } = body

    if (!action || !['approved', 'rejected'].includes(action)) {
      return NextResponse.json({ success: false, message: 'action harus approved atau rejected' }, { status: 400 })
    }
    if (!approver_user_id) {
      return NextResponse.json({ success: false, message: 'approver_user_id wajib diisi' }, { status: 400 })
    }

    // Fetch current excuse — including fields needed for quota deduction
    const { data: excuse, error: fetchErr } = await supabaseAdmin
      .from('attendance_excuses')
      .select('id, status, approver1_id, approver2_id, user_id, category, attendance_date')
      .eq('id', id)
      .single()
    if (fetchErr) throw fetchErr

    const aid = parseInt(approver_user_id, 10)
    let updates = {}

    if (excuse.status === 'pending' && excuse.approver1_id === aid) {
      // Approver 1's turn
      const hasApprover2 = !!excuse.approver2_id

      if (action === 'approved' && hasApprover2) {
        // Dua approver: lanjut ke step 2
        updates = {
          approver1_action: 'approved',
          approver1_note:   note?.trim() || null,
          approver1_at:     new Date().toISOString(),
          status:           'approved_1',
        }
      } else if (action === 'approved' && !hasApprover2) {
        // Satu approver saja: langsung approved
        updates = {
          approver1_action: 'approved',
          approver1_note:   note?.trim() || null,
          approver1_at:     new Date().toISOString(),
          status:           'approved',
        }
      } else {
        // Ditolak (oleh siapapun)
        updates = {
          approver1_action: 'rejected',
          approver1_note:   note?.trim() || null,
          approver1_at:     new Date().toISOString(),
          status:           'rejected',
        }
      }
    } else if (excuse.status === 'approved_1' && excuse.approver2_id === aid) {
      // Approver 2's turn
      updates = {
        approver2_action: action,
        approver2_note:   note?.trim() || null,
        approver2_at:     new Date().toISOString(),
        status:           action === 'approved' ? 'approved' : 'rejected',
      }
    } else {
      return NextResponse.json({
        success: false,
        message: 'Anda tidak berwenang atau bukan giliran Anda untuk mengambil tindakan.'
      }, { status: 403 })
    }

    const { data, error } = await supabaseAdmin
      .from('attendance_excuses')
      .update(updates)
      .eq('id', id)
      .select(EXCUSE_SELECT)
      .single()

    if (error) throw error

    // ── Reconcile / Sync leave quota with ground truth attendance excuses ──
    if (excuse.user_id && excuse.attendance_date) {
      try {
        await syncUserLeaveQuota(supabaseAdmin, {
          userId: excuse.user_id,
          leaveTypeCode: excuse.category,
          attendanceDate: excuse.attendance_date
        })
      } catch (syncErr) {
        console.error('Leave quota sync error in PATCH:', syncErr)
      }
    }

    return NextResponse.json({ success: true, data })
  } catch (err) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 })
  }
}

// PUT /api/attendance/excuses/[id]
// Edit a pending excuse (only if status = 'pending')
export async function PUT(request, { params }) {
  try {
    const { id } = await params
    const body = await request.json()
    const { category, other_reason, attachment_url, user_id, attendance_date, exit_time, return_time } = body

    // Verify ownership + pending status
    const { data: excuse, error: fetchErr } = await supabaseAdmin
      .from('attendance_excuses')
      .select('id, status, user_id, excuse_type')
      .eq('id', id)
      .single()
    if (fetchErr) throw fetchErr

    if (excuse.status !== 'pending') {
      return NextResponse.json({
        success: false,
        message: 'Pengajuan tidak dapat diubah karena sudah diproses oleh approver.',
      }, { status: 403 })
    }
    if (excuse.user_id !== parseInt(user_id, 10)) {
      return NextResponse.json({ success: false, message: 'Tidak diizinkan.' }, { status: 403 })
    }

    if (!category) {
      return NextResponse.json({ success: false, message: 'category wajib diisi' }, { status: 400 })
    }

    let leaveTypeRow = null
    try {
      const { data: ltData, error: ltErr } = await supabaseAdmin
        .from('leave_types')
        .select('code, requires_reason, requires_upload')
        .eq('code', category)
        .maybeSingle()
      if (!ltErr) {
        leaveTypeRow = ltData
      } else {
        const { data: ltFallback } = await supabaseAdmin
          .from('leave_types')
          .select('code, requires_upload')
          .eq('code', category)
          .maybeSingle()
        leaveTypeRow = ltFallback || null
      }
    } catch {
      // Fallback before migration
    }
    const requiresReason = categoryRequiresReason(category, leaveTypeRow)
    if (requiresReason && !other_reason?.trim()) {
      return NextResponse.json({ success: false, message: 'Keterangan wajib diisi untuk kategori ini.' }, { status: 400 })
    }
    if (leaveTypeRow?.requires_upload && !String(attachment_url || '').trim()) {
      return NextResponse.json({ success: false, message: 'Dokumen pendukung wajib dilampirkan untuk kategori ini.' }, { status: 400 })
    }

    const updates = {
      category,
      other_reason: requiresReason ? (other_reason?.trim() || null) : null,
      attachment_url: attachment_url || null,
      updated_at: new Date().toISOString(),
    }

    if (excuse.excuse_type === 'temporary_exit') {
      if (!exit_time || !return_time) {
        return NextResponse.json({ success: false, message: 'Exit time and return time are required for temporary exit requests.' }, { status: 400 })
      }
      const [exH, exM] = String(exit_time).split(':').map(Number)
      const [reH, reM] = String(return_time).split(':').map(Number)
      const diffMinutes = (reH * 60 + reM) - (exH * 60 + exM)
      if (Number.isNaN(diffMinutes) || diffMinutes <= 0) {
        return NextResponse.json({ success: false, message: 'Return time must be after exit time.' }, { status: 400 })
      }
      if (diffMinutes > 180) {
        return NextResponse.json({ success: false, message: 'Temporary exit duration is limited to a maximum of 3 hours (180 minutes).' }, { status: 400 })
      }
      if (attendance_date !== undefined) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(attendance_date))) {
          return NextResponse.json({ success: false, message: 'Format attendance_date tidak valid' }, { status: 400 })
        }
        updates.attendance_date = attendance_date
      }
      updates.exit_time = exit_time
      updates.return_time = return_time
      updates.other_reason = other_reason?.trim() || null
    }

    const { data, error } = await supabaseAdmin
      .from('attendance_excuses')
      .update(updates)
      .eq('id', id)
      .select(EXCUSE_SELECT)
      .single()
    if (error) {
      if (error.code === '23505') {
        return NextResponse.json({
          success: false,
          message: 'Anda sudah mengajukan surat keterangan untuk tanggal dan tipe yang sama.'
        }, { status: 409 })
      }
      throw error
    }

    return NextResponse.json({ success: true, data })
  } catch (err) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 })
  }
}

// DELETE /api/attendance/excuses/[id]?user_id=X
// Hanya boleh jika status masih 'pending' dan dilakukan oleh pemilik, approver terkait, atau admin
export async function DELETE(request, { params }) {
  try {
    const { id } = await params
    const { searchParams } = new URL(request.url)
    let rawUserId = searchParams.get('user_id')
    if (!rawUserId) {
      try {
        const body = await request.json()
        rawUserId = body?.user_id
      } catch {
        // DELETE requests may not have a JSON body
      }
    }

    const actorId = parseInt(rawUserId, 10)
    if (!rawUserId || Number.isNaN(actorId)) {
      return NextResponse.json({
        success: false,
        message: 'Tidak diizinkan menghapus pengajuan ini.'
      }, { status: 403 })
    }

    // Cek status & kepemilikan dulu
    const { data: excuse, error: fetchErr } = await supabaseAdmin
      .from('attendance_excuses')
      .select('id, status, user_id, attendance_date, category, approver1_id, approver2_id')
      .eq('id', id)
      .single()
    if (fetchErr) throw fetchErr

    const isOwnerOrApprover =
      excuse.user_id === actorId ||
      excuse.approver1_id === actorId ||
      excuse.approver2_id === actorId

    if (!isOwnerOrApprover) {
      const { data: actorUser } = await supabaseAdmin
        .from('users')
        .select('user_id, role:user_role_id(is_admin)')
        .eq('user_id', actorId)
        .maybeSingle()

      if (!actorUser?.role?.is_admin) {
        return NextResponse.json({
          success: false,
          message: 'Anda tidak berwenang menghapus pengajuan ini.'
        }, { status: 403 })
      }
    }

    if (excuse.status !== 'pending') {
      return NextResponse.json({
        success: false,
        message: 'Pengajuan tidak dapat dihapus karena sudah diproses oleh approver.'
      }, { status: 403 })
    }

    const { error } = await supabaseAdmin
      .from('attendance_excuses')
      .delete()
      .eq('id', id)
    if (error) throw error

    if (excuse.user_id && excuse.attendance_date) {
      try {
        await syncUserLeaveQuota(supabaseAdmin, {
          userId: excuse.user_id,
          leaveTypeCode: excuse.category,
          attendanceDate: excuse.attendance_date
        })
      } catch (syncErr) {
        console.error('Leave quota sync error in DELETE:', syncErr)
      }
    }

    return NextResponse.json({ success: true, message: 'Pengajuan berhasil dihapus' })
  } catch (err) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 })
  }
}
