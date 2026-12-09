import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/utils'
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

// GET /api/attendance/excuses
// Query params:
//   user_id         — filter by submitter
//   approver_id     — filter where this user is approver1 or approver2
//   unit_id         — filter by user unit_id
//   status          — filter by status (pending, approved_1, approved, rejected)
//   start / end     — date range
//   actionable_only — when 'true' with approver_id, return only items awaiting this approver's action
//   include_scans   — set to 'false' to skip attendances face-scan lookup
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const userId         = searchParams.get('user_id')
    const approverId     = searchParams.get('approver_id')
    const unitId         = searchParams.get('unit_id')
    const status         = searchParams.get('status')
    const start          = searchParams.get('start')
    const end            = searchParams.get('end')
    const actionableOnly = searchParams.get('actionable_only') === 'true'
    const includeScans   = searchParams.get('include_scans') !== 'false'

    const selectFields = (actionableOnly && approverId)
      ? 'id, user_id, excuse_type, attendance_date, status, approver1_id, approver2_id'
      : EXCUSE_SELECT

    const data = await fetchAllRows((from, to) => {
      let q = supabaseAdmin
        .from('attendance_excuses')
        .select(selectFields)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)

      if (userId)     q = q.eq('user_id', userId)
      if (unitId)     q = q.eq('unit_id', unitId)
      if (status)     q = q.eq('status', status)
      if (start)      q = q.gte('attendance_date', start)
      if (end)        q = q.lte('attendance_date', end)

      // For approver dashboard or lightweight badge count
      if (approverId) {
        const aid = parseInt(approverId, 10)
        if (actionableOnly) {
          q = q.or(`and(approver1_id.eq.${aid},status.eq.pending),and(approver2_id.eq.${aid},status.eq.approved_1)`)
        } else {
          q = q.or(`approver1_id.eq.${aid},approver2_id.eq.${aid}`)
        }
      }

      return q
    })

    // If filtering by approver_id, further filter to only show their actionable/processed items
    let result = data || []
    if (approverId && !actionableOnly) {
      const aid = parseInt(approverId, 10)
      result = result.filter(e => {
        if (e.approver1_id === aid && (e.status === 'pending' || e.approver1_action !== null)) return true
        if (e.approver2_id === aid && (e.status === 'approved_1' || e.approver2_action !== null)) return true
        return false
      })
    }

    // Attach face scan timestamps from attendances table using batched queries (eliminates N+1 queries)
    if (includeScans && !actionableOnly && result.length > 0) {
      const pairs = [...new Set(
        result
          .filter(e => e.user_id && /^\d{4}-\d{2}-\d{2}$/.test(String(e.attendance_date || '')))
          .map(e => `${parseInt(e.user_id, 10)}_${e.attendance_date}`)
      )]
      const scanMap = {}

      if (pairs.length > 0) {
        const PAIR_CHUNK_SIZE = 25
        const CONCURRENCY = 8
        const pairChunks = []
        for (let i = 0; i < pairs.length; i += PAIR_CHUNK_SIZE) {
          pairChunks.push(pairs.slice(i, i + PAIR_CHUNK_SIZE))
        }

        const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' })
        const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

        for (let i = 0; i < pairChunks.length; i += CONCURRENCY) {
          const batch = pairChunks.slice(i, i + CONCURRENCY)
          const batchLogs = await Promise.all(
            batch.map(chunk => {
              const orFilter = chunk.map(pair => {
                const [uidStr, dateStr] = pair.split('_')
                return `and(user_id.eq.${uidStr},scan_time.gte.${dateStr}T00:00:00+07:00,scan_time.lte.${dateStr}T23:59:59+07:00)`
              }).join(',')

              return fetchAllRows((from, to) =>
                supabaseAdmin
                  .from('attendances')
                  .select('user_id, scan_time')
                  .or(orFilter)
                  .order('scan_time', { ascending: true })
                  .order('id', { ascending: true })
                  .range(from, to)
              )
            })
          )

          for (const logs of batchLogs) {
            for (const s of logs) {
              if (!s.scan_time || !s.user_id) continue
              const dt = new Date(s.scan_time)
              const dateStr = dateFmt.format(dt)
              const key = `${s.user_id}_${dateStr}`
              const tStr = timeFmt.format(dt)
              if (!scanMap[key]) scanMap[key] = []
              if (!scanMap[key].includes(tStr)) scanMap[key].push(tStr)
            }
          }
        }
      }

      result = result.map(e => ({
        ...e,
        scans: scanMap[`${e.user_id}_${e.attendance_date}`] || []
      }))
    }

    return NextResponse.json({ success: true, data: result })
  } catch (err) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 })
  }
}

// POST /api/attendance/excuses
// Submit a new excuse form
export async function POST(request) {
  try {
    const body = await request.json()
    const { user_id, excuse_type, attendance_date, late_minutes, exit_time, return_time, category, other_reason, attachment_url } = body

    if (!user_id)         return NextResponse.json({ success: false, message: 'user_id wajib diisi' }, { status: 400 })
    if (!attendance_date) return NextResponse.json({ success: false, message: 'attendance_date wajib diisi' }, { status: 400 })
    if (!category)        return NextResponse.json({ success: false, message: 'category wajib diisi' }, { status: 400 })

    // Check leave_types.requires_reason & requires_upload (with graceful fallback if requires_reason column is not yet migrated)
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
      // Fallback to default required codes if lookup fails
    }
    const requiresReason = categoryRequiresReason(category, leaveTypeRow)
    if (requiresReason && !other_reason?.trim()) {
      return NextResponse.json({ success: false, message: 'Keterangan wajib diisi untuk kategori ini.' }, { status: 400 })
    }
    if (leaveTypeRow?.requires_upload && !String(attachment_url || '').trim()) {
      return NextResponse.json({ success: false, message: 'Dokumen pendukung wajib dilampirkan untuk kategori ini.' }, { status: 400 })
    }

    if (excuse_type === 'temporary_exit') {
      if (!exit_time || !return_time) {
        return NextResponse.json({ success: false, message: 'Exit time and return time are required for temporary exit requests.' }, { status: 400 })
      }
      const [exH, exM] = exit_time.split(':').map(Number)
      const [reH, reM] = return_time.split(':').map(Number)
      const diffMinutes = (reH * 60 + reM) - (exH * 60 + exM)
      if (diffMinutes <= 0) {
        return NextResponse.json({ success: false, message: 'Return time must be after exit time.' }, { status: 400 })
      }
      if (diffMinutes > 180) {
        return NextResponse.json({ success: false, message: 'Temporary exit duration is limited to a maximum of 3 hours (180 minutes).' }, { status: 400 })
      }
    }

    // Get user's unit & role to determine approvers
    const { data: userData, error: uErr } = await supabaseAdmin
      .from('users')
      .select('user_role_id, user_unit_id')
      .eq('user_id', user_id)
      .single()
    if (uErr) throw uErr

    // Determine approvers from role_approvers
    let approver1_id = null
    let approver2_id = null

    if (userData.user_role_id) {
      const { data: roleApp } = await supabaseAdmin
        .from('role_approvers')
        .select('approver1_id, approver2_id')
        .eq('role_id', userData.user_role_id)
        .maybeSingle()
      if (roleApp) {
        approver1_id = roleApp.approver1_id
        approver2_id = roleApp.approver2_id
      }
    }

    if (!approver1_id) {
      return NextResponse.json({
        success: false,
        message: 'Approver/Principal belum dikonfigurasi untuk unit/jabatan Anda. Hubungi admin.'
      }, { status: 422 })
    }

    const payload = {
      user_id,
      unit_id: userData.user_unit_id || null,
      excuse_type: excuse_type || 'late',
      attendance_date,
      late_minutes: late_minutes || null,
      exit_time: exit_time || null,
      return_time: return_time || null,
      category,
      other_reason: (excuse_type === 'temporary_exit' || requiresReason)
        ? (other_reason?.trim() || null)
        : null,
      attachment_url: attachment_url || null,
      approver1_id,
      approver2_id,
      status: 'pending',
    }

    const { data, error } = await supabaseAdmin
      .from('attendance_excuses')
      .insert([payload])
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
