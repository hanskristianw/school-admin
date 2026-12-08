import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
)

const DEFAULT_CHECK_IN  = '07:30'
const DEFAULT_CHECK_OUT = '16:30'

function timeToMinutes(t) {
  if (!t) return null
  const parts = String(t).split(':')
  return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10)
}

/**
 * Convert time string "HH:MM" or "HH:MM:SS" to total seconds from midnight.
 * Used for second-precision lateness calculation.
 */
function timeToSeconds(t) {
  if (!t) return null
  const parts = String(t).split(':')
  const h = parseInt(parts[0], 10) || 0
  const m = parseInt(parts[1], 10) || 0
  const s = parseInt(parts[2], 10) || 0
  return h * 3600 + m * 60 + s
}

function getDayNumber(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z')
  const js = d.getUTCDay()
  return js === 0 ? 7 : js // 1=Mon…7=Sun
}

function dateRange(start, end) {
  const dates = []
  const cur = new Date(start + 'T00:00:00Z')
  const last = new Date(end + 'T00:00:00Z')
  while (cur <= last) {
    dates.push(cur.toISOString().slice(0, 10))
    cur.setUTCDate(cur.getUTCDate() + 1)
  }
  return dates
}

/**
 * Sama seperti attendance-machine: tentukan check-in vs check-out
 * berdasarkan waktu scan vs midpoint antara expected_check_in dan expected_check_out.
 * status_scan dari mesin tidak reliable.
 */
function resolveIsCheckIn(scanTimeISO, expectedCheckIn, expectedCheckOut) {
  const ciMin  = timeToMinutes(expectedCheckIn  || DEFAULT_CHECK_IN)
  const coMin  = timeToMinutes(expectedCheckOut || DEFAULT_CHECK_OUT)
  const midMin = Math.floor((ciMin + coMin) / 2)

  const dt = new Date(scanTimeISO)
  // getHours() returns local, use UTC + WIB offset
  const wibDt = new Date(dt.getTime() + 7 * 60 * 60 * 1000)
  const scanMin = wibDt.getUTCHours() * 60 + wibDt.getUTCMinutes()

  return scanMin <= midMin // true = check-in, false = check-out
}

// Returns WIB time as "HH:MM:SS" — includes seconds for accurate lateness detection.
function wibTimeStr(isoStr) {
  if (!isoStr) return null
  const dt = new Date(isoStr)
  const wib = new Date(dt.getTime() + 7 * 60 * 60 * 1000)
  return `${String(wib.getUTCHours()).padStart(2,'0')}:${String(wib.getUTCMinutes()).padStart(2,'0')}:${String(wib.getUTCSeconds()).padStart(2,'0')}`
}

function wibDateStr(isoStr) {
  if (!isoStr) return null
  const dt = new Date(isoStr)
  const wib = new Date(dt.getTime() + 7 * 60 * 60 * 1000)
  return wib.toISOString().slice(0, 10)
}

/**
 * GET /api/attendance/report
 * Query params: start, end, unit_id, role_id, grace
 */
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const now    = new Date()
    const defEnd = wibDateStr(now.toISOString())
    const defStart = `${defEnd.slice(0, 7)}-01`

    const start      = searchParams.get('start')   || defStart
    const end        = searchParams.get('end')     || defEnd
    const unitId     = searchParams.get('unit_id') || null
    const roleId     = searchParams.get('role_id') || null
    const singleUser = searchParams.get('user_id') || null  // filter satu karyawan
    const grace      = parseInt(searchParams.get('grace') || '0', 10)

    if (start > end) {
      return NextResponse.json({ success: false, message: 'start harus <= end' }, { status: 400 })
    }

    const allDates = dateRange(start, end)

    // ── 1. Holidays ──────────────────────────────────────────────────────────
    // Try new schema (date_start/date_end) first, fall back to old `date` column
    let holidays = []
    try {
      holidays = await fetchAllRows((from, to) =>
        supabaseAdmin
          .from('school_holidays')
          .select('date_start, date_end, role_id, name')
          .lte('date_start', end)
          .gte('date_end', start)
          .order('id', { ascending: true })
          .range(from, to)
      )
    } catch (_) {
      try {
        const old = await fetchAllRows((from, to) =>
          supabaseAdmin
            .from('school_holidays')
            .select('date, role_id, name')
            .gte('date', start)
            .lte('date', end)
            .order('id', { ascending: true })
            .range(from, to)
        )
        holidays = old.map(h => ({ date_start: h.date, date_end: h.date, role_id: h.role_id, name: h.name }))
      } catch (_) {
        holidays = []
      }
    }

    const isHoliday = (dateStr, userRoleId) => {
      return holidays.some(h => {
        if (dateStr < h.date_start || dateStr > h.date_end) return false
        if (h.role_id === null || h.role_id === undefined) return true   // global
        return String(h.role_id) === String(userRoleId)                  // role-specific
      })
    }

    const getHolidayName = (dateStr, userRoleId) => {
      // Find most specific matching holiday name (role-specific > global)
      const matching = holidays.filter(h =>
        dateStr >= h.date_start && dateStr <= h.date_end &&
        (h.role_id === null || h.role_id === undefined || String(h.role_id) === String(userRoleId))
      )
      const roleSpecific = matching.find(h => h.role_id !== null && h.role_id !== undefined)
      const found = roleSpecific || matching[0]
      return found?.name || null
    }

    // ── 1b. Special Day Rules ─────────────────────────────────────────────────
    // Aturan hari khusus: Sabtu wajib masuk, jam pulang lebih awal, dsb.
    // Prioritas: user-specific > role > global
    let specialRules = []
    try {
      specialRules = await fetchAllRows((from, to) =>
        supabaseAdmin
          .from('special_day_rules')
          .select('id, tanggal, scope_type, role_id, user_id, is_work_day, is_flexible_hours, custom_check_in, custom_check_out, keterangan')
          .gte('tanggal', start)
          .lte('tanggal', end)
          .order('id', { ascending: true })
          .range(from, to)
      )
    } catch (_) {
      specialRules = []
    }

    /**
     * Cari aturan khusus yang berlaku untuk (tanggal, roleId, userId).
     * Prioritas: user > role > global. Kembalikan null jika tidak ada.
     */
    const resolveSpecialRule = (dateStr, userRoleId, userId) => {
      const matching = specialRules.filter(r => r.tanggal === dateStr)
      // user-specific (highest priority)
      const userRule = matching.find(r => r.scope_type === 'user' && String(r.user_id) === String(userId))
      if (userRule) return userRule
      // role-specific
      const roleRule = matching.find(r => r.scope_type === 'role' && String(r.role_id) === String(userRoleId))
      if (roleRule) return roleRule
      // global
      const globalRule = matching.find(r => r.scope_type === 'all')
      return globalRule || null
    }

    // ── 2. Units ─────────────────────────────────────────────────────────────
    const { data: unitList } = await supabaseAdmin
      .from('unit').select('unit_id, unit_name')
    const unitMap = Object.fromEntries((unitList || []).map(u => [String(u.unit_id), u.unit_name]))

    // ── 3. Users — include those with PIN (user_pin NOT NULL)
    //   Remove expected_check_in filter: use DEFAULT if null
    //   Support join_date and optional resign_date (with graceful fallback if column not yet added)
    const baseUserFields = `
      user_id, user_nama_depan, user_nama_belakang,
      user_unit_id, user_role_id, user_pin,
      user_manual_picture, user_profile_picture,
      expected_check_in, expected_check_out, join_date,
      role:user_role_id (role_name, work_days, is_vendor, is_part_time_staff, is_flexible_hours, is_on_call_staff)
    `

    let users = []
    try {
      let q = supabaseAdmin
        .from('users')
        .select(`${baseUserFields}, resign_date`)
        .not('user_pin', 'is', null)
        .or(`is_active.eq.true,resign_date.gte.${start}`)
        .or(`join_date.is.null,join_date.lte.${end}`)
        .or(`resign_date.is.null,resign_date.gte.${start}`)

      if (unitId)     q = q.eq('user_unit_id', parseInt(unitId, 10))
      if (roleId)     q = q.eq('user_role_id', parseInt(roleId, 10))
      if (singleUser) q = q.eq('user_id',      parseInt(singleUser, 10))

      const { data, error } = await q
      if (error) throw error
      users = data || []
    } catch (_) {
      let q = supabaseAdmin
        .from('users')
        .select(baseUserFields)
        .eq('is_active', true)
        .not('user_pin', 'is', null)
        .or(`join_date.is.null,join_date.lte.${end}`)

      if (unitId)     q = q.eq('user_unit_id', parseInt(unitId, 10))
      if (roleId)     q = q.eq('user_role_id', parseInt(roleId, 10))
      if (singleUser) q = q.eq('user_id',      parseInt(singleUser, 10))

      const { data, error } = await q
      if (error) throw error
      users = data || []
    }

    if (!users?.length) {
      return NextResponse.json({
        success: true, data: [], dates: allDates,
        debug: 'No active users with PIN found'
      })
    }

    const userIds = users.map(u => u.user_id)

    // ── 4. All attendances for the range ─────────────────────────────────────
    // Supabase default limit = 1000 rows. Monthly reports can have thousands of
    // scans (100 users × 2 scans × 25 days = ~5000). We paginate in batches of
    // 1000 to collect ALL records without hitting the row limit.
    const tsStart = `${start}T00:00:00+07:00`
    const tsEnd   = `${end}T23:59:59+07:00`

    const BATCH_SIZE = 1000
    let allAttendances = []
    let offset = 0
    let hasMore = true

    while (hasMore) {
      const { data: batch, error: attErr } = await supabaseAdmin
        .from('attendances')
        .select('user_id, scan_time, status_scan')
        .in('user_id', userIds)
        .gte('scan_time', tsStart)
        .lte('scan_time', tsEnd)
        .order('scan_time', { ascending: true })
        .range(offset, offset + BATCH_SIZE - 1)

      if (attErr) throw attErr
      if (!batch || batch.length === 0) break

      allAttendances = allAttendances.concat(batch)
      hasMore = batch.length === BATCH_SIZE
      offset += BATCH_SIZE
    }

    const attendances = allAttendances

    // Index: attMap[user_id][date] = [{ scan_time, isCheckIn }]
    const attMap = {}
    for (const att of (attendances || [])) {
      const dateStr = wibDateStr(att.scan_time)
      if (!dateStr) continue
      if (!attMap[att.user_id]) attMap[att.user_id] = {}
      if (!attMap[att.user_id][dateStr]) attMap[att.user_id][dateStr] = []
      attMap[att.user_id][dateStr].push(att)
    }

    // ── 4b. Excuse Map ────────────────────────────────────────────────────────
    // Fetch approved/rejected excuses for this date range to overlay on report
    let excuseMap = {} // excuseMap[user_id][dateStr] = array of excuse rows
    try {
      const { data: excuses } = await supabaseAdmin
        .from('attendance_excuses')
        .select('user_id, excuse_type, attendance_date, exit_time, return_time, category, other_reason, status, approver1_id, approver2_id, approver1_action, approver1_note, approver2_action, approver2_note')
        .in('user_id', userIds)
        .gte('attendance_date', start)
        .lte('attendance_date', end)
      for (const ex of (excuses || [])) {
        if (!excuseMap[ex.user_id]) excuseMap[ex.user_id] = {}
        if (!excuseMap[ex.user_id][ex.attendance_date]) excuseMap[ex.user_id][ex.attendance_date] = []
        excuseMap[ex.user_id][ex.attendance_date].push(ex)
      }
    } catch (_) {}

    // Leave types dictionary for human-readable category labels
    const leaveTypeMap = {}
    try {
      const { data: ltData } = await supabaseAdmin
        .from('leave_types')
        .select('code, name_id, name_en')
      for (const lt of (ltData || [])) {
        leaveTypeMap[lt.code] = lt.name_id || lt.name_en
      }
    } catch (_) {}

    // ── 5b. Position History ───────────────────────────────────────────────
    // positionMap[user_id] = position_title active during the report period
    const positionMap = {}
    try {
      const { data: posHistory } = await supabaseAdmin
        .from('user_position_history')
        .select('user_id, position_title, start_date, end_date')
        .in('user_id', userIds)
        .lte('start_date', end)   // started before or during period

      for (const ph of (posHistory || [])) {
        // Active during period: end_date is null OR end_date >= start of period
        if (ph.end_date && ph.end_date < start) continue
        const uid = ph.user_id
        // Keep the one with the latest start_date (most recent position)
        if (!positionMap[uid] || ph.start_date > positionMap[uid].start_date) {
          positionMap[uid] = ph
        }
      }
    } catch (_) {}

    // ── 5. Compute per-user stats ─────────────────────────────────────────────

    const results = []

    for (const user of users) {
      const workDays = (user.role?.work_days || '1,2,3,4,5').split(',').map(Number)
      const isPartTime = !!user.role?.is_part_time_staff
      const isFlexible = !!user.role?.is_flexible_hours
      const roleNameLower = (user.role?.role_name || '').toLowerCase()
      const isOnCall   = !!user.role?.is_on_call_staff || roleNameLower.includes('on call') || roleNameLower.includes('on-call')
      const expectedIn  = user.expected_check_in  || DEFAULT_CHECK_IN
      const expectedOut = user.expected_check_out || DEFAULT_CHECK_OUT
      const expectedInMins  = timeToMinutes(expectedIn)
      const expectedOutMins = timeToMinutes(expectedOut)

      const summary = {
        user_id:    user.user_id,
        name:       `${user.user_nama_depan || ''} ${user.user_nama_belakang || ''}`.trim(),
        user_pin:   user.user_pin || null,
        unit_id:    user.user_unit_id,
        unit_name:  unitMap[String(user.user_unit_id)] || '—',
        role_name:  user.role?.role_name || '—',
        photo:      user.user_manual_picture || user.user_profile_picture || null,
        is_vendor:  !!user.role?.is_vendor,
        is_part_time_staff: !!user.role?.is_part_time_staff,
        is_flexible_hours:  !!user.role?.is_flexible_hours,
        is_on_call_staff:   !!user.role?.is_on_call_staff,
        position:   positionMap[user.user_id]?.position_title || '',
        expected_check_in:  expectedIn.slice(0, 5),
        expected_check_out: expectedOut.slice(0, 5),
        join_date:          user.join_date || null,
        resign_date:        user.resign_date || null,
        late_count:                0,
        late_minutes_total:        0,
        leave_early_count:         0,
        leave_early_minutes_total: 0,
        absent_count:              0,
        annual_leave_count:        0,
        no_checkout_count:         0,
        work_days_in_range:        0,
        daily: []
      }

      for (const dateStr of allDates) {
        const dayNum = getDayNumber(dateStr)
        const specialRule = resolveSpecialRule(dateStr, user.user_role_id, user.user_id)

        // Tentukan apakah hari ini dihitung hari kerja:
        // - Jika ada special rule dengan is_work_day=true  → paksa jadi hari kerja (override weekend/libur)
        // - Jika ada special rule dengan is_work_day=false → skip (bukan hari kerja)
        // - Tanpa special rule → ikut jadwal normal (work_days + bukan libur)
        let isWorkDay
        let dayIsHoliday = false
        let dayIsDayOff  = false
        let dayHolidayName = null
        if (specialRule) {
          isWorkDay = specialRule.is_work_day
        } else {
          dayIsHoliday = isHoliday(dateStr, user.user_role_id)
          dayIsDayOff  = !workDays.includes(dayNum)
          isWorkDay    = !dayIsHoliday && !dayIsDayOff
        }

        // ── Filter join_date: skip hari sebelum tanggal masuk karyawan ─────
        if (user.join_date && dateStr < user.join_date) continue

        // ── Filter resign_date: skip hari setelah tanggal keluar karyawan ─────
        if (user.resign_date && dateStr > user.resign_date) continue

        if (!isWorkDay) {
          // Include non-workdays in daily[] for Excel & UI (holiday/dayoff rows)
          let statusType = 'dayoff'
          if (dayIsHoliday) {
            statusType = 'holiday'
            dayHolidayName = getHolidayName(dateStr, user.user_role_id)
          } else if (specialRule && !specialRule.is_work_day) {
            statusType = specialRule.keterangan ? 'holiday' : 'dayoff'
            dayHolidayName = specialRule.keterangan || null
          }

          // Scan detection on non-work days (weekends, holidays, day-offs):
          // Jika user melakukan scan, catat waktu kedatangan dan kepulangannya untuk display (tidak dihitung alpa/terlambat)
          let nonWorkCheckIn = null
          let nonWorkCheckOut = null
          const nonWorkAtts = attMap[user.user_id]?.[dateStr] || []
          if (nonWorkAtts.length > 0) {
            const sorted = [...nonWorkAtts].sort((a, b) => new Date(a.scan_time) - new Date(b.scan_time))
            if (sorted.length === 1) {
              if (resolveIsCheckIn(sorted[0].scan_time, expectedIn, expectedOut)) {
                nonWorkCheckIn = wibTimeStr(sorted[0].scan_time)
              } else {
                nonWorkCheckOut = wibTimeStr(sorted[0].scan_time)
              }
            } else if (sorted.length >= 2) {
              const firstScan = sorted[0]
              const lastScan  = sorted[sorted.length - 1]
              const firstTime = new Date(firstScan.scan_time).getTime()
              const lastTime  = new Date(lastScan.scan_time).getTime()
              const gapMinutes = (lastTime - firstTime) / 60000

              if (gapMinutes < 5) {
                if (resolveIsCheckIn(firstScan.scan_time, expectedIn, expectedOut)) {
                  nonWorkCheckIn = wibTimeStr(firstScan.scan_time)
                } else {
                  nonWorkCheckOut = wibTimeStr(lastScan.scan_time)
                }
              } else {
                nonWorkCheckIn = wibTimeStr(firstScan.scan_time)
                nonWorkCheckOut = wibTimeStr(lastScan.scan_time)
              }
            }
          }

          summary.daily.push({
            date: dateStr, status: statusType,
            holiday_name: dayHolidayName,
            checkin_time: nonWorkCheckIn, checkout_time: nonWorkCheckOut,
            late_minutes: 0, leave_early_minutes: 0, issues: [],
          })
          continue
        }

        // Jam masuk/keluar: pakai custom dari special rule jika ada, atau default user/role
        const effIn  = (specialRule?.custom_check_in  ? String(specialRule.custom_check_in).slice(0,5)  : null) || expectedIn
        const effOut = (specialRule?.custom_check_out ? String(specialRule.custom_check_out).slice(0,5) : null) || expectedOut
        const effInMins  = timeToMinutes(effIn)
        const effOutMins = timeToMinutes(effOut)
        const isRuleFlexible = !!specialRule?.is_flexible_hours || (specialRule?.keterangan || '').includes('[BEBAS_JAM]')
        const effIsFlexible = isFlexible || isRuleFlexible

        summary.work_days_in_range++

        const dayAtts = attMap[user.user_id]?.[dateStr] || []

        // Classify each scan as check-in or check-out:
        // Skema: Scan Pertama = Check-In, Scan Terakhir = Check-Out
        // Dilengkapi proteksi jeda minimum 5 menit untuk mencegah double-scan beruntun.
        let checkins = []
        let checkouts = []

        const sortedAtts = [...dayAtts].sort((a, b) => new Date(a.scan_time) - new Date(b.scan_time))

        if (sortedAtts.length === 1) {
          // Hanya 1 scan dalam sehari:
          // Gunakan midpoint untuk menentukan apakah ini scan masuk (pagi) atau scan pulang (sore)
          if (resolveIsCheckIn(sortedAtts[0].scan_time, expectedIn, expectedOut)) {
            checkins = [sortedAtts[0]]
            checkouts = []
          } else {
            checkins = []
            checkouts = [sortedAtts[0]]
          }
        } else if (sortedAtts.length >= 2) {
          const firstScan = sortedAtts[0]
          const lastScan  = sortedAtts[sortedAtts.length - 1]

          const firstTime = new Date(firstScan.scan_time).getTime()
          const lastTime  = new Date(lastScan.scan_time).getTime()
          const gapMinutes = (lastTime - firstTime) / 60000

          // Ambang batas jeda minimum 5 menit untuk proteksi double scan tak sengaja
          if (gapMinutes < 5) {
            if (resolveIsCheckIn(firstScan.scan_time, expectedIn, expectedOut)) {
              checkins = [firstScan]
              checkouts = []
            } else {
              checkins = []
              checkouts = [lastScan]
            }
          } else {
            checkins = [firstScan]
            checkouts = [lastScan]
          }
        }

        const dayRecord = {
          date:               dateStr,
          checkin_time:       null,
          checkout_time:      null,
          late_minutes:       0,
          late_seconds:       0,
          leave_early_minutes:0,
          leave_early_seconds:0,
          status:             'ok',
          issues:             []
        }

        const noCheckIn  = checkins.length === 0
        const noCheckOut = checkouts.length === 0

        const isFutureDate = dateStr > defEnd

        if (noCheckIn && noCheckOut) {
          if (isPartTime || isOnCall) {
            // Part-time / On-Call: tidak masuk = tidak dicatat sebagai absen
            dayRecord.status = 'ok'
          } else if (isFutureDate) {
            // Hari kerja di masa depan belum terjadi, tidak dicatat sebagai absen
            dayRecord.status = 'ok'
          } else {
            // ── Tidak masuk sama sekali ───────────────────────────────────
            summary.absent_count++
            dayRecord.status = 'absent'
            dayRecord.issues.push('absent')
          }

        } else {
          // ── Analisis Check-In ────────────────────────────────────────
          if (!noCheckIn) {
            const timeStr = wibTimeStr(checkins[0].scan_time) // "HH:MM:SS"
            dayRecord.checkin_time = timeStr
            if (!isPartTime && !effIsFlexible) {
              // Second-precision: effIn is "HH:MM", timeStr is "HH:MM:SS"
              // grace is in minutes → convert to seconds for comparison
              const actualInSecs = timeToSeconds(timeStr)
              const effInSecs    = timeToSeconds(effIn)
              const graceSecs    = grace * 60
              const lateSecs = actualInSecs - effInSecs - graceSecs
              if (lateSecs > 0) {
                // Ceil to nearest minute: 1 second late = 1 minute recorded
                const lateMins = Math.ceil(lateSecs / 60)
                summary.late_count++
                summary.late_minutes_total += lateMins
                dayRecord.late_minutes = lateMins
                dayRecord.late_seconds = lateSecs
                dayRecord.issues.push('late')
              }
            }
          } else if (!isPartTime) {
            dayRecord.issues.push('no_checkin')
          }

          // ── Analisis Check-Out ───────────────────────────────────────
          if (!noCheckOut) {
            const timeStr = wibTimeStr(checkouts[checkouts.length - 1].scan_time) // "HH:MM:SS"
            dayRecord.checkout_time = timeStr
            if (!isPartTime && !effIsFlexible) {
              const actualOutSecs = timeToSeconds(timeStr)
              const effOutSecs    = timeToSeconds(effOut)
              const graceSecs     = grace * 60
              const earlySecs = effOutSecs - actualOutSecs - graceSecs
              if (earlySecs > 0) {
                const earlyMins = Math.ceil(earlySecs / 60)
                summary.leave_early_count++
                summary.leave_early_minutes_total += earlyMins
                dayRecord.leave_early_minutes = earlyMins
                dayRecord.leave_early_seconds = earlySecs
                dayRecord.issues.push('leave_early')
              }
            }
          } else if (!noCheckIn && !isPartTime) {
            // Check-in ada tapi belum/tidak check-out
            // Hanya tandai `no_checkout` jika tanggal sudah lalu ATAU jika jam kerja hari ini sudah selesai (> effOut)
            const isToday = dateStr === defEnd
            const nowWibStr = wibTimeStr(new Date().toISOString())
            const nowWibSecs = timeToSeconds(nowWibStr)
            const effOutSecs = timeToSeconds(effOut)

            if (!isToday || (nowWibSecs && effOutSecs && nowWibSecs > effOutSecs)) {
              if (!effIsFlexible) {
                summary.no_checkout_count++
                dayRecord.issues.push('no_checkout')
              }
            }
          }

          dayRecord.status = dayRecord.issues.length === 0
            ? 'ok'
            : dayRecord.issues.length === 1
              ? dayRecord.issues[0]
              : 'multiple'
        }

        // Simpan info special rule di dayRecord agar frontend bisa tampilkan
        if (specialRule) {
          dayRecord.special_rule = {
            keterangan:       specialRule.keterangan || null,
            custom_check_in:  effIn !== expectedIn  ? effIn  : null,
            custom_check_out: effOut !== expectedOut ? effOut : null,
            is_work_day:      specialRule.is_work_day,
          }
        }

        // ── Overlay: Excuse (Surat Keterangan) ───────────────────────────────
        dayRecord.original_issues = [...dayRecord.issues]
        const dayExcuses = excuseMap[user.user_id]?.[dateStr] || []
        if (dayExcuses.length > 0) {
          dayRecord.excuses = dayExcuses.map(ex => {
            const rejectedBy = ex.approver1_action === 'rejected'
              ? ex.approver1_note || 'Approver 1'
              : ex.approver2_note || 'Approver 2'
            return {
              status:         ex.status,
              excuse_type:    ex.excuse_type,
              exit_time:      ex.exit_time,
              return_time:    ex.return_time,
              category:       ex.category,
              category_label: leaveTypeMap[ex.category] || null,
              other_reason:   ex.other_reason || null,
              rejected_note:  ex.status === 'rejected' ? rejectedBy : null,
            }
          })

          dayRecord.excuse = dayRecord.excuses.find(e => e.excuse_type !== 'temporary_exit') || dayRecord.excuses[0] || null

          for (const ex of dayExcuses) {
            // Temporary exit is an intra-day exit permission, never a full-day absence/excuse override
            if (ex.excuse_type === 'temporary_exit') continue

            if (ex.status === 'approved') {
              // Disetujui: tandai sebagai excused
              dayRecord.excused = true

              // Jika kategori adalah annual_leave, tambahkan ke annual_leave_count dan kurangi absent_count
              if (ex.category === 'annual_leave') {
                summary.annual_leave_count = (summary.annual_leave_count || 0) + 1
                if (dayRecord.issues.includes('absent')) {
                  summary.absent_count = Math.max(0, summary.absent_count - 1)
                }
              }

            } else if (ex.status === 'approved_1' || ex.status === 'pending') {
              // Dalam proses / disetujui tahap 1
              dayRecord.excuse_pending = true
              if (ex.category === 'annual_leave') {
                summary.annual_leave_count = (summary.annual_leave_count || 0) + 1
                if (dayRecord.issues.includes('absent')) {
                  summary.absent_count = Math.max(0, summary.absent_count - 1)
                }
              }

            } else if (ex.status === 'rejected') {
              const rejectedBy = ex.approver1_action === 'rejected'
                ? ex.approver1_note || 'Approver 1'
                : ex.approver2_note || 'Approver 2'

              // Batalkan counter sebelumnya jika sudah dihitung late/leave_early
              if (dayRecord.issues.includes('late')) {
                summary.late_count = Math.max(0, summary.late_count - 1)
                summary.late_minutes_total = Math.max(0, summary.late_minutes_total - (dayRecord.late_minutes || 0))
              }
              if (dayRecord.issues.includes('leave_early')) {
                summary.leave_early_count = Math.max(0, summary.leave_early_count - 1)
                summary.leave_early_minutes_total = Math.max(0, summary.leave_early_minutes_total - (dayRecord.leave_early_minutes || 0))
              }
              // Tambahkan ke absent counter jika belum absent
              if (!dayRecord.issues.includes('absent')) {
                summary.absent_count++
              }

              dayRecord.status  = 'absent'
              dayRecord.issues  = ['absent']
              if (dayRecord.excuse) {
                dayRecord.excuse.rejected_note = rejectedBy
              }
            }
          }
        }

        summary.daily.push(dayRecord)

      }

      results.push(summary)
    }

    results.sort((a, b) => {
      if (a.unit_name !== b.unit_name) return a.unit_name.localeCompare(b.unit_name)
      return a.name.localeCompare(b.name)
    })

    return NextResponse.json({
      success: true,
      data:   results,
      dates:  allDates,
      range:  { start, end },
      grace,
      meta: {
        total_users:       results.length,
        total_attendances: attendances?.length || 0,
      }
    })

  } catch (err) {
    console.error('[AttendanceReport]', err)
    let msg = err.message
    if (msg.includes('fetch failed')) {
      msg = 'Koneksi ke server Supabase terputus (Network Timeout). Silakan coba lagi.'
    }
    return NextResponse.json({ success: false, message: msg }, { status: 500 })
  }
}
