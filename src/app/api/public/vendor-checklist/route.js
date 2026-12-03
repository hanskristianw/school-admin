import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getCleanerAssignmentsMap } from '@/app/api/vendor-checklist/assignments/route'

export const dynamic = 'force-dynamic'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
)

const VALID_SECRETS = [
  process.env.VENDOR_CHECKLIST_SECRET_KEY,
  process.env.COURT_RENTAL_SECRET_KEY,
  'ccs_vendor_auth_2026_v9x2k7p4',
  'ccs_court_auth_2026_x7k9p2m4'
].filter(Boolean)

function verifyAuth(request, bodySecret) {
  const authHeader = request.headers.get('authorization') || ''
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()
  return (token && VALID_SECRETS.includes(token)) || (bodySecret && VALID_SECRETS.includes(bodySecret))
}

// Helper WIB date (YYYY-MM-DD)
function getTodayWIB() {
  const now = new Date()
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000)
  return wib.toISOString().slice(0, 10)
}

/**
 * GET /api/public/vendor-checklist
 * Mendukung:
 * - ?action=get_cleaners
 * - ?action=get_cleaner_rooms&user_id=xxx (atau &worker_name=xxx)
 * - ?action=get_active_reports
 * - ?action=get_resolved_reports
 * - ?room_id=xxx atau ?room_token=xxx
 */
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const action = searchParams.get('action')

    // 0a. Ambil daftar komplain fasilitas (aktif ATAU riwayat resolved) untuk pihak cleaning
    if (action === 'get_active_reports' || action === 'get_resolved_reports') {
      const isResolved = action === 'get_resolved_reports'
      let query = supabaseAdmin
        .from('room_facility_reports')
        .select(`
          id,
          room_id,
          reporter_name,
          reporter_contact,
          issue_description,
          photo_file,
          hosting_url,
          status,
          notes,
          created_at,
          resolved_at,
          resolved_by_name,
          resolution_photo_file,
          resolution_notes,
          room:room_id (room_id, room_name, qr_code_token)
        `)

      if (isResolved) {
        query = query.eq('status', 'resolved').order('resolved_at', { ascending: false }).limit(50)
      } else {
        query = query.in('status', ['pending', 'in_progress']).order('created_at', { ascending: false }).limit(30)
      }

      const { data: reports, error: rErr } = await query

      if (rErr) {
        if (rErr.code === '42P01') {
          return NextResponse.json({ success: true, reports: [] })
        }
        return NextResponse.json({ success: false, message: rErr.message }, { status: 500 })
      }

      const formatted = (reports || []).map(r => {
        const isGeneralQr = !r.room_id || r.notes === 'GENERAL_QR'
        const hostingUrl = r.hosting_url || 'https://ccs.sch.id/reportfacility/'
        const cleanHost = hostingUrl.replace(/\/$/, '')
        const photoUrl = r.photo_file
          ? (r.photo_file.startsWith('http://') || r.photo_file.startsWith('https://')
              ? r.photo_file
              : `${cleanHost}/index.php?action=view_uploaded_photo&file=${encodeURIComponent(r.photo_file)}`)
          : ''

        return {
          id: r.id,
          room_id: isGeneralQr ? null : r.room_id,
          room_name: isGeneralQr ? 'Laporan Umum (QR General)' : (r.room?.room_name || `Ruangan #${r.room_id}`),
          room_token: isGeneralQr ? '' : (r.room?.qr_code_token || ''),
          reporter_name: r.reporter_name || 'Anonim',
          reporter_contact: r.reporter_contact,
          issue_description: r.issue_description,
          photo_file: r.photo_file,
          photo_url: photoUrl,
          hosting_url: r.hosting_url,
          status: r.status,
          created_at: r.created_at,
          resolved_at: r.resolved_at,
          resolved_by_name: r.resolved_by_name,
          resolution_photo_file: r.resolution_photo_file,
          resolution_notes: r.resolution_notes
        }
      })

      return NextResponse.json({ success: true, reports: formatted })
    }

    // 0b. Ambil daftar petugas kebersihan (role_id 14: Cleaning, is_active: true) beserta jumlah ruangan tugasnya
    if (action === 'get_cleaners') {
      const [cleanersRes, maps] = await Promise.all([
        supabaseAdmin
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, user_role_id')
          .eq('user_role_id', 14)
          .eq('is_active', true)
          .order('user_nama_depan', { ascending: true }),
        getCleanerAssignmentsMap()
      ])

      if (cleanersRes.error) {
        return NextResponse.json({ success: false, message: cleanersRes.error.message }, { status: 500 })
      }

      const assignmentsMap = maps.byCleanerMap || {}

      const list = (cleanersRes.data || []).map(u => {
        const fullName = `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim()
        const assignedRoomIds = assignmentsMap[String(u.user_id)] || []
        return {
          user_id: u.user_id,
          name: fullName,
          full_name: fullName,
          assigned_room_ids: assignedRoomIds
        }
      })

      return NextResponse.json({ success: true, cleaners: list })
    }

    // 0c. Ambil daftar ruangan yang di-handle oleh petugas tertentu (Si X -> Ruangan A, B, C, D)
    //     serta dukungan mode Reliever (all rooms / cover) & Gantikan Tugas (cover_user_id)
    if (action === 'get_cleaner_rooms') {
      const userIdParam = searchParams.get('user_id')
      const workerNameParam = (searchParams.get('worker_name') || '').trim()
      const coverUserIdParam = (searchParams.get('cover_user_id') || '').trim()
      const isRelieverParam = searchParams.get('is_reliever') === '1' || searchParams.get('is_reliever') === 'true'
      const relieverNameParam = (searchParams.get('reliever_name') || '').trim()

      const [cleanersRes, roomsRes, maps] = await Promise.all([
        supabaseAdmin
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang')
          .eq('user_role_id', 14)
          .eq('is_active', true),
        supabaseAdmin
          .from('room')
          .select('room_id, room_name, qr_code_token, is_active')
          .eq('is_active', true)
          .order('room_name', { ascending: true }),
        getCleanerAssignmentsMap()
      ])

      if (roomsRes.error) {
        return NextResponse.json({ success: false, message: roomsRes.error.message }, { status: 500 })
      }

      const assignmentsMap = maps.byCleanerMap || {}
      const allActiveRooms = roomsRes.data || []

      const allCleaners = (cleanersRes.data || []).map(u => ({
        user_id: u.user_id,
        name: `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim()
      }))

      const today = getTodayWIB()

      // Helper: Fetch today's custom area checklists for cleaner / reliever
      const fetchCustomChecklists = async ({ targetUid, nameToMatch, relieverMode }) => {
        let result = []
        try {
          const { data: customRows, error: customErr } = await supabaseAdmin
            .from('vendor_room_checklists')
            .select('*')
            .is('room_id', null)
            .eq('check_date', today)
            .order('created_at', { ascending: true })

          if (!customErr && Array.isArray(customRows)) {
            const rawLower = (nameToMatch || '').trim().toLowerCase()
            const relieverWithTagLower = rawLower ? `${rawLower} (reliever)` : ''
            result = customRows
              .filter(c => {
                if (!relieverMode && targetUid && c.vendor_user_id && Number(c.vendor_user_id) === Number(targetUid)) {
                  return true
                }
                const workerLower = (c.vendor_worker_name || '').trim().toLowerCase()
                if (rawLower && (workerLower === rawLower || (relieverMode && workerLower === relieverWithTagLower))) {
                  return true
                }
                return false
              })
              .map(c => ({
                id: c.id,
                checklist_id: c.id,
                room_id: null,
                is_custom: true,
                custom_area_name: c.custom_area_name || 'Area Tambahan',
                room_name: c.custom_area_name || 'Area Tambahan',
                checklist: c,
                status: c.status || 'pending_review'
              }))
          }
        } catch {
          result = []
        }
        return result
      }

      // ── MODE A: RELIEVER (PETUGAS PENGGANTI VENDOR — WAJIB GANTIKAN PETUGAS) ──
      if (isRelieverParam) {
        const coveredCleanerObj = coverUserIdParam
          ? (allCleaners.find(c => String(c.user_id) === coverUserIdParam) || null)
          : null

        const targetRooms = coveredCleanerObj
          ? allActiveRooms.filter(r => (assignmentsMap[String(coveredCleanerObj.user_id)] || []).includes(Number(r.room_id)))
          : []

        let checklistsByRoom = {}
        if (targetRooms.length > 0) {
          const rIds = targetRooms.map(r => r.room_id)
          const { data: chkData } = await supabaseAdmin
            .from('vendor_room_checklists')
            .select('*')
            .in('room_id', rIds)
            .eq('check_date', today)

          ;(chkData || []).forEach(c => {
            checklistsByRoom[c.room_id] = c
          })
        }

        const formattedRooms = targetRooms.map(r => {
          const chk = checklistsByRoom[r.room_id] || null
          return {
            room_id: r.room_id,
            room_name: r.room_name,
            room_token: r.qr_code_token || `rm_${r.room_id}`,
            is_coverage: Boolean(coveredCleanerObj),
            covered_for_user_id: coveredCleanerObj ? coveredCleanerObj.user_id : null,
            covered_for_name: coveredCleanerObj ? coveredCleanerObj.name : '',
            checklist: chk,
            status: chk ? chk.status : 'not_started'
          }
        })

        const formattedCustom = await fetchCustomChecklists({
          targetUid: null,
          nameToMatch: relieverNameParam || workerNameParam,
          relieverMode: true
        })

        return NextResponse.json({
          success: true,
          todayDate: today,
          is_reliever: true,
          cleaner: { user_id: null, name: relieverNameParam || workerNameParam || 'Reliever' },
          covered_cleaner: coveredCleanerObj,
          rooms: formattedRooms,
          covered_rooms: [],
          custom_checklists: formattedCustom
        })
      }

      // ── MODE B: CLEANER REGULER (+ OPSIONAL GANTIKAN REKAN) ──
      let targetUserId = userIdParam ? String(userIdParam) : null
      let cleanerObj = null

      if (targetUserId) {
        cleanerObj = allCleaners.find(c => String(c.user_id) === targetUserId) || null
      } else if (workerNameParam) {
        cleanerObj = allCleaners.find(c => c.name.toLowerCase() === workerNameParam.toLowerCase()) || null
        if (cleanerObj) targetUserId = String(cleanerObj.user_id)
      }

      const assignedRoomIds = targetUserId ? (assignmentsMap[targetUserId] || []) : []
      const assignedRooms = allActiveRooms.filter(r => assignedRoomIds.includes(Number(r.room_id)))

      const coveredCleanerObj = (coverUserIdParam && coverUserIdParam !== 'all' && coverUserIdParam !== String(targetUserId))
        ? (allCleaners.find(c => String(c.user_id) === coverUserIdParam) || null)
        : null
      const coveredRoomIds = coveredCleanerObj ? (assignmentsMap[String(coveredCleanerObj.user_id)] || []) : []
      const extraCoveredRooms = allActiveRooms.filter(
        r => coveredRoomIds.includes(Number(r.room_id)) && !assignedRoomIds.includes(Number(r.room_id))
      )

      const allQueryRoomIds = Array.from(new Set([
        ...assignedRooms.map(r => r.room_id),
        ...extraCoveredRooms.map(r => r.room_id)
      ]))

      let checklistsByRoom = {}
      if (allQueryRoomIds.length > 0) {
        const { data: chkData } = await supabaseAdmin
          .from('vendor_room_checklists')
          .select('*')
          .in('room_id', allQueryRoomIds)
          .eq('check_date', today)

        ;(chkData || []).forEach(c => {
          checklistsByRoom[c.room_id] = c
        })
      }

      const formattedRooms = assignedRooms.map(r => {
        const chk = checklistsByRoom[r.room_id] || null
        return {
          room_id: r.room_id,
          room_name: r.room_name,
          room_token: r.qr_code_token || `rm_${r.room_id}`,
          checklist: chk,
          status: chk ? chk.status : 'not_started'
        }
      })

      const formattedCoveredRooms = extraCoveredRooms.map(r => {
        const chk = checklistsByRoom[r.room_id] || null
        return {
          room_id: r.room_id,
          room_name: r.room_name,
          room_token: r.qr_code_token || `rm_${r.room_id}`,
          is_coverage: true,
          covered_for_user_id: coveredCleanerObj ? coveredCleanerObj.user_id : null,
          covered_for_name: coveredCleanerObj ? coveredCleanerObj.name : '',
          checklist: chk,
          status: chk ? chk.status : 'not_started'
        }
      })

      const formattedCustom = await fetchCustomChecklists({
        targetUid: targetUserId,
        nameToMatch: cleanerObj?.name || workerNameParam,
        relieverMode: false
      })

      return NextResponse.json({
        success: true,
        todayDate: today,
        is_reliever: false,
        cleaner: cleanerObj || { user_id: targetUserId, name: workerNameParam },
        covered_cleaner: coveredCleanerObj,
        rooms: formattedRooms,
        covered_rooms: formattedCoveredRooms,
        custom_checklists: formattedCustom
      })
    }

    // 1. Cari ruangan berdasarkan room_id ATAU room_token
    const roomIdParam = searchParams.get('room_id')
    const roomToken = searchParams.get('room_token')

    if (!roomIdParam && !roomToken) {
      return NextResponse.json(
        { success: false, message: 'Parameter room_id atau room_token diperlukan' },
        { status: 400 }
      )
    }

    let roomQuery = supabaseAdmin
      .from('room')
      .select('room_id, room_name, qr_code_token, is_active')

    if (roomIdParam) {
      roomQuery = roomQuery.eq('room_id', Number(roomIdParam))
    } else {
      roomQuery = roomQuery.eq('qr_code_token', roomToken)
    }

    const { data: room, error: roomErr } = await roomQuery.maybeSingle()

    if (roomErr) {
      return NextResponse.json({ success: false, message: roomErr.message }, { status: 500 })
    }

    if (!room) {
      return NextResponse.json(
        { success: false, message: 'Ruangan tidak ditemukan di sistem.' },
        { status: 404 }
      )
    }

    if (room.is_active === false) {
      return NextResponse.json(
        { success: false, message: `Ruangan "${room.room_name}" sedang dinonaktifkan dari jadwal kebersihan.` },
        { status: 403 }
      )
    }

    // 2. Ambil data checklist hari ini (WIB)
    const today = getTodayWIB()
    const { data: checklist, error: checkErr } = await supabaseAdmin
      .from('vendor_room_checklists')
      .select('*')
      .eq('room_id', room.room_id)
      .eq('check_date', today)
      .maybeSingle()

    if (checkErr && checkErr.code !== 'PGRST116' && checkErr.code !== '42P01') {
      console.error('[VendorChecklist API] Error fetching checklist:', checkErr)
    }

    return NextResponse.json({
      success: true,
      room: {
        id: room.room_id,
        name: room.room_name,
        token: room.qr_code_token || `rm_${room.room_id}`
      },
      todayDate: today,
      checklist: checklist || null
    })

  } catch (err) {
    console.error('[VendorChecklist API GET] Error:', err)
    return NextResponse.json({ success: false, message: err.message }, { status: 500 })
  }
}

/**
 * POST: Simpan aksi checklist & laporan fasilitas
 * Actions:
 * - 'submit_before_after' (Upload Foto Before & After sekaligus untuk ruangan Si X)
 * - 'start_progress' (Before)
 * - 'submit_finish' (After)
 * - 'submit_revision' (Revision)
 * - 'submit_report' / 'submit_complaint' (Pelaporan Keluhan General QR /report_facility)
 * - 'resolve_report' (Penyelesaian komplain oleh Cleaner)
 */
export async function POST(request) {
  try {
    const body = await request.json()
    const {
      secret_token,
      action,
      room_id,
      room_token,
      is_custom_area,
      custom_area_name,
      worker_user_id,
      checklist_id,
      is_reliever,
      covered_for_user_id,
      covered_for_name,
      worker_name,
      image_file,
      image_before_file,
      image_after_file,
      hosting_url,
      notes,
      reporter_name,
      reporter_contact,
      issue_description
    } = body

    const isRelieverFlag = Boolean(is_reliever)
    const coveredForUid = covered_for_user_id ? Number(covered_for_user_id) : null
    const coveredForNameTrim = (covered_for_name || '').trim() || null
    const rawWorkerName = (worker_name || '').trim()
    const effectiveWorkerName = (isRelieverFlag && rawWorkerName && !/\(reliever\)\s*$/i.test(rawWorkerName))
      ? `${rawWorkerName} (Reliever)`
      : rawWorkerName
    const hasRelieverOrCoverageMeta = isRelieverFlag || Boolean(coveredForUid) || Boolean(coveredForNameTrim)

    if (!verifyAuth(request, secret_token)) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Invalid secret token' },
        { status: 401 }
      )
    }

    if (!action) {
      return NextResponse.json(
        { success: false, message: 'Parameter action wajib diisi' },
        { status: 400 }
      )
    }

    const today = getTodayWIB()
    const nowISO = new Date().toISOString()

    // ── AKSI 1: SUBMIT REPORT / COMPLAINT (Dari QR General /report_facility) ──
    if (action === 'submit_report' || action === 'submit_complaint') {
      const repName = (reporter_name || '').trim() || 'Anonim'
      const desc = (issue_description || notes || '').trim()

      if (!desc) {
        return NextResponse.json({ success: false, message: 'Deskripsi keluhan wajib diisi' }, { status: 400 })
      }

      let finalPhotoFile = image_file || null

      // Jika dikirim menggunakan image_base64
      if (!finalPhotoFile && body.image_base64) {
        try {
          const base64Data = body.image_base64.replace(/^data:image\/\w+;base64,/, '')
          const buffer = Buffer.from(base64Data, 'base64')
          const filePath = `facility-reports/report_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`
          const { error: upErr } = await supabaseAdmin.storage
            .from('attachments')
            .upload(filePath, buffer, { contentType: 'image/jpeg', upsert: false })
          if (!upErr) {
            const { data: pubData } = supabaseAdmin.storage.from('attachments').getPublicUrl(filePath)
            if (pubData?.publicUrl) finalPhotoFile = pubData.publicUrl
          }
        } catch (e) {
          console.warn('[VendorChecklist API] Failed uploading base64 photo to storage:', e)
        }
      }

      if (!finalPhotoFile) {
        return NextResponse.json(
          { success: false, message: 'Foto kondisi wajib dilampirkan' },
          { status: 400 }
        )
      }

      // Cari room_id jika kebetulan disertakan (opsional), jika tidak biarkan null (General QR)
      let targetRoomId = room_id ? Number(room_id) : null
      if (!targetRoomId && room_token) {
        const { data: rm } = await supabaseAdmin
          .from('room')
          .select('room_id')
          .eq('qr_code_token', room_token)
          .maybeSingle()
        if (rm) targetRoomId = rm.room_id
      }

      const insertPayload = {
        room_id: targetRoomId,
        reporter_name: repName,
        reporter_contact: reporter_contact?.trim() || null,
        issue_description: desc,
        photo_file: finalPhotoFile,
        hosting_url: hosting_url || null,
        status: 'pending',
        notes: targetRoomId ? null : 'GENERAL_QR'
      }

      let { data: reportData, error: reportErr } = await supabaseAdmin
        .from('room_facility_reports')
        .insert(insertPayload)
        .select()
        .maybeSingle()

      // Fallback jika ALTER TABLE room_id DROP NOT NULL belum dijalankan di Supabase
      if (reportErr && reportErr.code === '23502' && !targetRoomId) {
        const { data: firstRoom } = await supabaseAdmin
          .from('room')
          .select('room_id')
          .order('room_id', { ascending: true })
          .limit(1)
          .maybeSingle()

        if (firstRoom?.room_id) {
          const retryRes = await supabaseAdmin
            .from('room_facility_reports')
            .insert({
              ...insertPayload,
              room_id: firstRoom.room_id,
              notes: 'GENERAL_QR'
            })
            .select()
            .maybeSingle()
          reportData = retryRes.data
          reportErr = retryRes.error
        }
      }

      if (reportErr) {
        console.error('[VendorChecklist API] Error inserting report:', reportErr)
        return NextResponse.json({ success: false, message: reportErr.message }, { status: 500 })
      }

      return NextResponse.json({
        success: true,
        message: 'Laporan keluhan fasilitas berhasil dikirim',
        data: reportData
      })
    }

    // ── AKSI 2: RESOLVE REPORT / COMPLAINT OLEH PIHAK CLEANING ────────────
    if (action === 'resolve_report') {
      const reportId = body.report_id
      const workerName = (body.worker_name || '').trim()
      const resNotes = (body.resolution_notes || '').trim()
      const imageFile = body.image_file

      if (!reportId) {
        return NextResponse.json({ success: false, message: 'ID laporan wajib disertakan' }, { status: 400 })
      }
      if (!workerName) {
        return NextResponse.json({ success: false, message: 'Nama petugas wajib diisi' }, { status: 400 })
      }
      if (!imageFile) {
        return NextResponse.json({ success: false, message: 'Foto bukti penanganan komplain wajib diunggah' }, { status: 400 })
      }

      // 1. Cek status laporan saat ini terlebih dahulu untuk mencegah race condition (2 cleaner menyelesaikan komplain yang sama)
      const { data: existingReport } = await supabaseAdmin
        .from('room_facility_reports')
        .select('id, status, resolved_by_name, resolved_at')
        .eq('id', reportId)
        .maybeSingle()

      if (!existingReport) {
        return NextResponse.json({ success: false, message: 'Data komplain tidak ditemukan' }, { status: 404 })
      }

      if (existingReport.status === 'resolved') {
        const resolver = existingReport.resolved_by_name || 'petugas lain'
        let timeStr = ''
        if (existingReport.resolved_at) {
          try {
            timeStr = new Date(existingReport.resolved_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) + ' WIB'
          } catch (e) {}
        }
        return NextResponse.json({
          success: false,
          already_resolved: true,
          message: `Komplain ini sudah diselesaikan lebih dulu oleh ${resolver}${timeStr ? ` pada pukul ${timeStr}` : ''}. Halaman Anda akan diperbarui.`
        }, { status: 409 })
      }

      // 2. Lakukan atomic update hanya jika status masih pending atau in_progress
      const { data: updData, error: updErr } = await supabaseAdmin
        .from('room_facility_reports')
        .update({
          status: 'resolved',
          resolved_at: nowISO,
          resolved_by_name: workerName,
          resolution_photo_file: imageFile,
          resolution_notes: resNotes || null,
          hosting_url: body.hosting_url || null,
          updated_at: nowISO
        })
        .eq('id', reportId)
        .in('status', ['pending', 'in_progress'])
        .select()
        .maybeSingle()

      if (updErr) {
        console.error('[VendorChecklist API] Error resolving report:', updErr)
        return NextResponse.json({ success: false, message: updErr.message }, { status: 500 })
      }

      if (!updData) {
        // Berarti rekan cleaner lain baru saja menekan tombol selesai beberapa detik sebelumnya
        return NextResponse.json({
          success: false,
          already_resolved: true,
          message: 'Komplain ini baru saja diselesaikan oleh rekan cleaner lain. Halaman Anda akan diperbarui.'
        }, { status: 409 })
      }

      return NextResponse.json({
        success: true,
        message: 'Komplain fasilitas berhasil ditandai selesai (resolved)',
        data: updData
      })
    }

    // ── AKSI 2B: SUBMIT CUSTOM AREA (RUANGAN / LOKASI LAINNYA) ─────────────
    if (action === 'submit_before_after' && (Boolean(is_custom_area) || (!room_id && !room_token && custom_area_name))) {
      const areaName = (custom_area_name || '').trim()
      if (!worker_name?.trim()) {
        return NextResponse.json({ success: false, message: 'Nama petugas wajib dipilih' }, { status: 400 })
      }
      if (isRelieverFlag && !coveredForUid) {
        return NextResponse.json({ success: false, message: 'Reliever wajib memilih petugas yang digantikan terlebih dahulu' }, { status: 400 })
      }
      if (!areaName) {
        return NextResponse.json({ success: false, message: 'Nama area / ruangan tambahan wajib diisi' }, { status: 400 })
      }
      if (!image_before_file || !image_after_file) {
        return NextResponse.json(
          { success: false, message: 'Foto Before dan Foto After wajib diunggah keduanya' },
          { status: 400 }
        )
      }

      let resolvedUserId = (!isRelieverFlag && worker_user_id) ? Number(worker_user_id) : null
      if (!isRelieverFlag && !resolvedUserId) {
        const { data: cleanerRows } = await supabaseAdmin
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang')
          .eq('user_role_id', 14)
          .eq('is_active', true)
        const targetLower = rawWorkerName.toLowerCase()
        const match = (cleanerRows || []).find(
          u => `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim().toLowerCase() === targetLower
        )
        if (match) resolvedUserId = match.user_id
      }

      let savedData = null
      let saveErr = null

      if (checklist_id) {
        const { data: existingCustom } = await supabaseAdmin
          .from('vendor_room_checklists')
          .select('id, hosting_url, notes, start_time')
          .eq('id', Number(checklist_id))
          .maybeSingle()

        const baseUpd = {
          custom_area_name: areaName,
          vendor_worker_name: effectiveWorkerName,
          vendor_user_id: resolvedUserId,
          image_before_file,
          image_after_file,
          hosting_url: hosting_url || existingCustom?.hosting_url || null,
          notes: notes?.trim() || existingCustom?.notes || null,
          status: 'pending_review',
          start_time: existingCustom?.start_time || nowISO,
          end_time: nowISO,
          updated_at: nowISO
        }

        let resUpd = await supabaseAdmin
          .from('vendor_room_checklists')
          .update(hasRelieverOrCoverageMeta ? {
            ...baseUpd,
            is_reliever: isRelieverFlag,
            covered_for_user_id: coveredForUid,
            covered_for_name: coveredForNameTrim
          } : baseUpd)
          .eq('id', Number(checklist_id))
          .select()
          .maybeSingle()

        if (resUpd.error && resUpd.error.code === '42703' && hasRelieverOrCoverageMeta) {
          resUpd = await supabaseAdmin
            .from('vendor_room_checklists')
            .update(baseUpd)
            .eq('id', Number(checklist_id))
            .select()
            .maybeSingle()
        }
        savedData = resUpd.data
        saveErr = resUpd.error
      } else {
        const baseIns = {
          room_id: null,
          custom_area_name: areaName,
          vendor_user_id: resolvedUserId,
          check_date: today,
          vendor_worker_name: effectiveWorkerName,
          image_before_file,
          image_after_file,
          hosting_url: hosting_url || null,
          notes: notes?.trim() || null,
          status: 'pending_review',
          start_time: nowISO,
          end_time: nowISO
        }

        let resIns = await supabaseAdmin
          .from('vendor_room_checklists')
          .insert(hasRelieverOrCoverageMeta ? {
            ...baseIns,
            is_reliever: isRelieverFlag,
            covered_for_user_id: coveredForUid,
            covered_for_name: coveredForNameTrim
          } : baseIns)
          .select()
          .maybeSingle()

        if (resIns.error && resIns.error.code === '42703' && hasRelieverOrCoverageMeta) {
          resIns = await supabaseAdmin
            .from('vendor_room_checklists')
            .insert(baseIns)
            .select()
            .maybeSingle()
        }
        savedData = resIns.data
        saveErr = resIns.error
      }

      if (saveErr) {
        if (saveErr.code === '23502' || saveErr.code === '42703') {
          return NextResponse.json(
            {
              success: false,
              message: 'Skema database belum mendukung Area Tambahan. Harap jalankan migrasi SQL add-custom-area-to-vendor-checklists.sql di Supabase SQL Editor.'
            },
            { status: 500 }
          )
        }
        throw saveErr
      }

      return NextResponse.json({
        success: true,
        message: 'Foto Before & After area tambahan berhasil disimpan dan dikirim untuk ditinjau supervisor',
        data: savedData
      })
    }

    // ── AKSI 2C: SUBMIT REVISION BERDASARKAN CHECKLIST ID (AREA TAMBAHAN) ───
    if (action === 'submit_revision' && checklist_id && !room_id && !room_token) {
      if (!image_file) {
        return NextResponse.json({ success: false, message: 'Foto perbaikan revisi wajib diunggah' }, { status: 400 })
      }

      const { data: existingCustom, error: fetchErr } = await supabaseAdmin
        .from('vendor_room_checklists')
        .select('*')
        .eq('id', Number(checklist_id))
        .maybeSingle()

      if (fetchErr) throw fetchErr
      if (!existingCustom) {
        return NextResponse.json({ success: false, message: 'Data checklist tidak ditemukan' }, { status: 404 })
      }

      const { error: updErr } = await supabaseAdmin
        .from('vendor_room_checklists')
        .update({
          image_revision_file: image_file,
          notes: notes?.trim() ? `${existingCustom.notes ? existingCustom.notes + ' | ' : ''}Revisi: ${notes.trim()}` : existingCustom.notes,
          status: 'pending_review',
          updated_at: nowISO
        })
        .eq('id', existingCustom.id)

      if (updErr) throw updErr
      return NextResponse.json({ success: true, message: 'Foto revisi berhasil dikirim ulang ke supervisor' })
    }

    // ── UNTUK AKSI CHECKLIST RUANGAN: Cari Ruangan via room_id atau room_token ──
    if (!room_id && !room_token) {
      return NextResponse.json(
        { success: false, message: 'Parameter room_id atau room_token wajib diisi' },
        { status: 400 }
      )
    }

    let rQuery = supabaseAdmin.from('room').select('room_id, room_name, is_active')
    if (room_id) {
      rQuery = rQuery.eq('room_id', Number(room_id))
    } else {
      rQuery = rQuery.eq('qr_code_token', room_token)
    }
    const { data: room, error: roomErr } = await rQuery.maybeSingle()

    if (roomErr || !room) {
      return NextResponse.json(
        { success: false, message: 'Ruangan tidak ditemukan' },
        { status: 404 }
      )
    }

    // Cek apakah sudah ada checklist untuk ruangan ini hari ini
    const { data: existing } = await supabaseAdmin
      .from('vendor_room_checklists')
      .select('*')
      .eq('room_id', room.room_id)
      .eq('check_date', today)
      .maybeSingle()

    // ── AKSI 3: SUBMIT BEFORE & AFTER SEKALIGUS (1 Halaman Praktis) ──────────
    if (action === 'submit_before_after') {
      if (!effectiveWorkerName) {
        return NextResponse.json({ success: false, message: 'Nama petugas wajib dipilih' }, { status: 400 })
      }
      if (isRelieverFlag && !coveredForUid) {
        return NextResponse.json({ success: false, message: 'Reliever wajib memilih petugas yang digantikan terlebih dahulu' }, { status: 400 })
      }
      if (!image_before_file || !image_after_file) {
        return NextResponse.json(
          { success: false, message: 'Foto Before dan Foto After wajib diunggah keduanya' },
          { status: 400 }
        )
      }

      const relieverOrCovNotesPrefix = coveredForNameTrim ? `[Menggantikan: ${coveredForNameTrim}] ` : ''
      const resolvedNotes = notes?.trim() || (existing ? existing.notes : null)

      if (existing) {
        const baseUpd = {
          vendor_worker_name: effectiveWorkerName,
          image_before_file,
          image_after_file,
          hosting_url: hosting_url || existing.hosting_url || null,
          notes: resolvedNotes,
          status: 'pending_review',
          start_time: existing.start_time || nowISO,
          end_time: nowISO,
          updated_at: nowISO
        }

        let { error: updErr } = await supabaseAdmin
          .from('vendor_room_checklists')
          .update(hasRelieverOrCoverageMeta ? {
            ...baseUpd,
            is_reliever: isRelieverFlag,
            covered_for_user_id: coveredForUid,
            covered_for_name: coveredForNameTrim
          } : baseUpd)
          .eq('id', existing.id)

        if (updErr && updErr.code === '42703' && hasRelieverOrCoverageMeta) {
          const fallbackUpd = {
            ...baseUpd,
            notes: relieverOrCovNotesPrefix ? `${relieverOrCovNotesPrefix}${resolvedNotes || ''}`.trim() : resolvedNotes
          }
          const retry = await supabaseAdmin
            .from('vendor_room_checklists')
            .update(fallbackUpd)
            .eq('id', existing.id)
          updErr = retry.error
        }

        if (updErr) throw updErr
      } else {
        const baseIns = {
          room_id: room.room_id,
          check_date: today,
          vendor_worker_name: effectiveWorkerName,
          image_before_file,
          image_after_file,
          hosting_url: hosting_url || null,
          notes: resolvedNotes,
          status: 'pending_review',
          start_time: nowISO,
          end_time: nowISO
        }

        let { error: insErr } = await supabaseAdmin
          .from('vendor_room_checklists')
          .insert(hasRelieverOrCoverageMeta ? {
            ...baseIns,
            is_reliever: isRelieverFlag,
            covered_for_user_id: coveredForUid,
            covered_for_name: coveredForNameTrim
          } : baseIns)

        if (insErr && insErr.code === '42703' && hasRelieverOrCoverageMeta) {
          const fallbackIns = {
            ...baseIns,
            notes: relieverOrCovNotesPrefix ? `${relieverOrCovNotesPrefix}${resolvedNotes || ''}`.trim() : resolvedNotes
          }
          const retry = await supabaseAdmin
            .from('vendor_room_checklists')
            .insert(fallbackIns)
          insErr = retry.error
        }

        if (insErr) throw insErr
      }

      return NextResponse.json({
        success: true,
        message: 'Foto Before & After berhasil disimpan dan dikirim untuk ditinjau supervisor'
      })
    }

    // ── AKSI 4: START PROGRESS (Upload Foto Before saja - kompatibilitas) ───
    if (action === 'start_progress') {
      if (!worker_name?.trim()) {
        return NextResponse.json({ success: false, message: 'Nama petugas wajib diisi' }, { status: 400 })
      }
      if (!image_file) {
        return NextResponse.json({ success: false, message: 'Foto Before wajib diunggah' }, { status: 400 })
      }

      if (existing) {
        const { error: updErr } = await supabaseAdmin
          .from('vendor_room_checklists')
          .update({
            vendor_worker_name: worker_name.trim(),
            image_before_file: image_file,
            hosting_url: hosting_url || null,
            status: 'in_progress',
            start_time: nowISO,
            updated_at: nowISO
          })
          .eq('id', existing.id)

        if (updErr) throw updErr
        return NextResponse.json({ success: true, message: 'Pekerjaan kebersihan dimulai (Before diupdate)' })
      } else {
        const { error: insErr } = await supabaseAdmin
          .from('vendor_room_checklists')
          .insert({
            room_id: room.room_id,
            check_date: today,
            vendor_worker_name: worker_name.trim(),
            image_before_file: image_file,
            hosting_url: hosting_url || null,
            status: 'in_progress',
            start_time: nowISO
          })

        if (insErr) throw insErr
        return NextResponse.json({ success: true, message: 'Pekerjaan kebersihan berhasil dimulai' })
      }
    }

    // ── AKSI 5: SUBMIT FINISH (Upload Foto After saja - kompatibilitas) ─────
    if (action === 'submit_finish') {
      if (!existing) {
        return NextResponse.json(
          { success: false, message: 'Ruangan belum difoto Sebelum (Before). Harap mulai dari foto Before.' },
          { status: 400 }
        )
      }
      if (!image_file) {
        return NextResponse.json({ success: false, message: 'Foto After wajib diunggah' }, { status: 400 })
      }

      const { error: updErr } = await supabaseAdmin
        .from('vendor_room_checklists')
        .update({
          image_after_file: image_file,
          notes: notes?.trim() || existing.notes || null,
          status: 'pending_review',
          end_time: nowISO,
          updated_at: nowISO
        })
        .eq('id', existing.id)

      if (updErr) throw updErr
      return NextResponse.json({ success: true, message: 'Pekerjaan selesai dan dikirim untuk ditinjau supervisor' })
    }

    // ── AKSI 6: SUBMIT REVISION (Upload Foto Perbaikan) ────────────────────
    if (action === 'submit_revision') {
      if (!existing) {
        return NextResponse.json({ success: false, message: 'Data checklist tidak ditemukan' }, { status: 404 })
      }
      if (!image_file) {
        return NextResponse.json({ success: false, message: 'Foto perbaikan revisi wajib diunggah' }, { status: 400 })
      }

      const { error: updErr } = await supabaseAdmin
        .from('vendor_room_checklists')
        .update({
          image_revision_file: image_file,
          notes: notes?.trim() ? `${existing.notes ? existing.notes + ' | ' : ''}Revisi: ${notes.trim()}` : existing.notes,
          status: 'pending_review',
          updated_at: nowISO
        })
        .eq('id', existing.id)

      if (updErr) throw updErr
      return NextResponse.json({ success: true, message: 'Foto revisi berhasil dikirim ulang ke supervisor' })
    }

    return NextResponse.json({ success: false, message: `Action "${action}" tidak dikenali` }, { status: 400 })

  } catch (err) {
    console.error('[VendorChecklist API POST] Error:', err)
    return NextResponse.json({ success: false, message: err.message }, { status: 500 })
  }
}
