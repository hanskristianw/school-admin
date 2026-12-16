import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendGoogleChatMessage } from '@/lib/googleChat'
import { buildUnitHolidayMap } from '@/lib/holidayResolver'
import { fetchAllRows } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
)

// Helper: Get current WIB (Asia/Jakarta, GMT+7) date string (YYYY-MM-DD) & time string (HH:MM)
function getWibDateTime() {
  const now = new Date()

  // Use Intl.DateTimeFormat with Asia/Jakarta (GMT+7) explicitly
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })

  const parts = formatter.formatToParts(now)
  const partMap = {}
  parts.forEach(p => { partMap[p.type] = p.value })

  const year  = partMap.year
  const month = partMap.month
  const day   = partMap.day
  const hours = parseInt(partMap.hour, 10)
  const mins  = parseInt(partMap.minute, 10)

  const dateStr = `${year}-${month}-${day}`
  const timeStr = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
  const totalMins = hours * 60 + mins

  return { dateStr, timeStr, hours, mins, totalMins }
}

function formatRemainingLabel(diffMins) {
  if (diffMins <= 0) return 'starting now'
  if (diffMins >= 55) {
    const hrs = Math.floor(diffMins / 60)
    const mins = diffMins % 60
    if (mins <= 5) return `in ${hrs} ${hrs === 1 ? 'hour' : 'hours'}`
    if (mins >= 55) return `in ${hrs + 1} hours`
    return `in ${hrs}h ${mins}m`
  }
  return `in ${diffMins} mins`
}

function findUserStaffHolidayReason(user, todayStr, schoolHolidays = [], specialDayRules = []) {
  const roleId = user?.user_role_id !== null && user?.user_role_id !== undefined ? Number(user.user_role_id) : null
  const userId = user?.user_id !== null && user?.user_id !== undefined ? Number(user.user_id) : null

  for (const h of schoolHolidays || []) {
    if (!h) continue
    const start = String(h.date_start || h.date || '').slice(0, 10)
    const end = String(h.date_end || start).slice(0, 10)
    if (!start || todayStr < start || todayStr > end) continue
    const isGlobal = h.role_id === null || h.role_id === undefined || h.role_id === ''
    if (isGlobal || (roleId !== null && Number(h.role_id) === roleId)) {
      return String(h.name || '').trim() || 'School Holiday'
    }
  }

  for (const sr of specialDayRules || []) {
    if (!sr || sr.is_work_day !== false || !sr.tanggal) continue
    const dateIso = String(sr.tanggal).slice(0, 10)
    if (dateIso !== todayStr) continue
    if (
      sr.scope_type === 'all' ||
      (sr.scope_type === 'role' && roleId !== null && Number(sr.role_id) === roleId) ||
      (sr.scope_type === 'user' && userId !== null && Number(sr.user_id) === userId)
    ) {
      return String(sr.keterangan || '').trim() || 'Staff Off-Day'
    }
  }

  return null
}

export async function GET(req) {
  return handleDutyNotification(req)
}

export async function POST(req) {
  return handleDutyNotification(req)
}

async function handleDutyNotification(req) {
  try {
    const { searchParams } = new URL(req.url)
    const forceAll   = searchParams.get('force_all') === 'true'
    const targetDate = searchParams.get('date')

    const wib = getWibDateTime()
    const todayStr = targetDate || wib.dateStr

    console.log(`[DutyNotify] Checking duty notifications for ${todayStr} at ${wib.timeStr} WIB`)

    // 1. Query today's duty schedules (across all units)
    const { data: schedules, error: schedErr } = await supabaseAdmin
      .from('duty_schedules')
      .select('*')
      .eq('duty_date', todayStr)

    if (schedErr || !schedules || schedules.length === 0) {
      return NextResponse.json({
        success: true,
        message: `No duty schedule found for date ${todayStr}`,
        notified: [],
        skippedHolidays: []
      })
    }

    // 2. Fetch dynamic duty_settings + unit/holiday metadata in parallel
    let timeSettings = {
      devotion: { start: '07:30 AM', end: '', startMins: 450, reminderMins: 60 },
      greeter:  { start: '07:30 AM', end: '08:00 AM', startMins: 450, reminderMins: 30 },
      break:    { start: '09:45 AM', end: '10:15 AM', startMins: 585, reminderMins: 15 },
      lunch:    { start: '12:30 PM', end: '01:00 PM', startMins: 750, reminderMins: 15 },
    }

    let unitList = []
    let kelasMetaList = []
    let timetableExceptions = []
    let schoolHolidays = []
    let specialDayRules = []

    try {
      const [dbSettingsRes, unitRows, kelasRows, exRows, holidayRows, srRows] = await Promise.all([
        supabaseAdmin.from('duty_settings').select('*'),
        fetchAllRows((from, to) =>
          supabaseAdmin.from('unit').select('unit_id, unit_name, is_school, is_myp').range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabaseAdmin.from('kelas').select('kelas_id, kelas_unit_id').range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabaseAdmin
            .from('timetable_exception')
            .select('*')
            .eq('exception_date', todayStr)
            .eq('exception_type', 'holiday')
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabaseAdmin
            .from('school_holidays')
            .select('*')
            .lte('date_start', todayStr)
            .gte('date_end', todayStr)
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabaseAdmin
            .from('special_day_rules')
            .select('id, tanggal, scope_type, role_id, user_id, is_work_day, keterangan')
            .eq('tanggal', todayStr)
            .eq('is_work_day', false)
            .range(from, to)
        ),
      ])

      unitList = unitRows || []
      const unitIsMypMap = new Map(unitList.map(u => [Number(u.unit_id), Boolean(u.is_myp)]))
      kelasMetaList = (kelasRows || []).map(k => ({
        kelas_id: k.kelas_id,
        kelas_unit_id: k.kelas_unit_id,
        is_myp: unitIsMypMap.get(Number(k.kelas_unit_id)) ?? Number(k.kelas_unit_id) === 2,
      }))
      timetableExceptions = exRows || []
      schoolHolidays = holidayRows || []
      specialDayRules = srRows || []

      const dbSettings = dbSettingsRes?.data
      if (dbSettings && dbSettings.length > 0) {
        for (const s of dbSettings) {
          if (!s.slot_key || !s.start_time) continue
          const [h, m] = String(s.start_time).split(':').map(Number)
          const sMins = h * 60 + m
          const remMins = s.reminder_minutes_before ?? 60

          const formatTimeStr = `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
          let formatEndStr = ''
          if (s.end_time) {
            const [eh, em] = String(s.end_time).split(':').map(Number)
            formatEndStr = `${String(eh % 12 || 12).padStart(2, '0')}:${String(em).padStart(2, '0')} ${eh >= 12 ? 'PM' : 'AM'}`
          }

          timeSettings[s.slot_key] = {
            start: formatTimeStr,
            end: formatEndStr,
            startMins: sMins,
            reminderMins: remMins
          }
        }
      }
    } catch (metaErr) {
      console.warn('[DutyNotify] Warning fetching settings/holiday metadata:', metaErr?.message || metaErr)
    }

    const unitMap = new Map(unitList.map(u => [Number(u.unit_id), u]))

    const dutyConfigs = [
      {
        key: 'devotion_leader_user_id',
        title: 'Morning Devotion Leader',
        timeLabel: timeSettings.devotion.start,
        startMins: timeSettings.devotion.startMins,
        targetMins: timeSettings.devotion.startMins - timeSettings.devotion.reminderMins,
        reminderMins: timeSettings.devotion.reminderMins,
        type: 'devotion'
      },
      {
        key: 'greeter_1st_floor_user_id',
        title: 'Morning Door Greeter (1st Floor)',
        timeLabel: `${timeSettings.greeter.start} – ${timeSettings.greeter.end}`,
        startMins: timeSettings.greeter.startMins,
        targetMins: timeSettings.greeter.startMins - timeSettings.greeter.reminderMins,
        reminderMins: timeSettings.greeter.reminderMins,
        type: 'greeter'
      },
      {
        key: 'greeter_2nd_floor_user_id',
        title: 'Morning Door Greeter (2nd Floor)',
        timeLabel: `${timeSettings.greeter.start} – ${timeSettings.greeter.end}`,
        startMins: timeSettings.greeter.startMins,
        targetMins: timeSettings.greeter.startMins - timeSettings.greeter.reminderMins,
        reminderMins: timeSettings.greeter.reminderMins,
        type: 'greeter'
      },
      {
        key: 'break_canteen_user_id',
        title: 'Break Duty (Canteen)',
        timeLabel: `${timeSettings.break.start} – ${timeSettings.break.end}`,
        startMins: timeSettings.break.startMins,
        targetMins: timeSettings.break.startMins - timeSettings.break.reminderMins,
        reminderMins: timeSettings.break.reminderMins,
        type: 'break'
      },
      {
        key: 'break_pe_field_user_id',
        title: 'Break Duty (PE Field)',
        timeLabel: `${timeSettings.break.start} – ${timeSettings.break.end}`,
        startMins: timeSettings.break.startMins,
        targetMins: timeSettings.break.startMins - timeSettings.break.reminderMins,
        reminderMins: timeSettings.break.reminderMins,
        type: 'break'
      },
      {
        key: 'break_2nd_floor_user_id',
        title: 'Break Duty (2nd Floor)',
        timeLabel: `${timeSettings.break.start} – ${timeSettings.break.end}`,
        startMins: timeSettings.break.startMins,
        targetMins: timeSettings.break.startMins - timeSettings.break.reminderMins,
        reminderMins: timeSettings.break.reminderMins,
        type: 'break'
      },
      {
        key: 'break_3rd_floor_user_id',
        title: 'Break Duty (3rd Floor)',
        timeLabel: `${timeSettings.break.start} – ${timeSettings.break.end}`,
        startMins: timeSettings.break.startMins,
        targetMins: timeSettings.break.startMins - timeSettings.break.reminderMins,
        reminderMins: timeSettings.break.reminderMins,
        type: 'break'
      },
      {
        key: 'lunch_canteen_user_id',
        title: 'Lunch Duty (Canteen)',
        timeLabel: `${timeSettings.lunch.start} – ${timeSettings.lunch.end}`,
        startMins: timeSettings.lunch.startMins,
        targetMins: timeSettings.lunch.startMins - timeSettings.lunch.reminderMins,
        reminderMins: timeSettings.lunch.reminderMins,
        type: 'lunch'
      },
      {
        key: 'lunch_pe_field_user_id',
        title: 'Lunch Duty (PE Field)',
        timeLabel: `${timeSettings.lunch.start} – ${timeSettings.lunch.end}`,
        startMins: timeSettings.lunch.startMins,
        targetMins: timeSettings.lunch.startMins - timeSettings.lunch.reminderMins,
        reminderMins: timeSettings.lunch.reminderMins,
        type: 'lunch'
      },
      {
        key: 'lunch_2nd_floor_user_id',
        title: 'Lunch Duty (2nd Floor)',
        timeLabel: `${timeSettings.lunch.start} – ${timeSettings.lunch.end}`,
        startMins: timeSettings.lunch.startMins,
        targetMins: timeSettings.lunch.startMins - timeSettings.lunch.reminderMins,
        reminderMins: timeSettings.lunch.reminderMins,
        type: 'lunch'
      },
      {
        key: 'lunch_3rd_floor_user_id',
        title: 'Lunch Duty (3rd Floor)',
        timeLabel: `${timeSettings.lunch.start} – ${timeSettings.lunch.end}`,
        startMins: timeSettings.lunch.startMins,
        targetMins: timeSettings.lunch.startMins - timeSettings.lunch.reminderMins,
        reminderMins: timeSettings.lunch.reminderMins,
        type: 'lunch'
      }
    ]

    // 3. Collect assigned user IDs across ALL schedules for today
    const assignedUserIds = [...new Set(
      schedules.flatMap(sch => dutyConfigs.map(c => sch[c.key])).filter(id => id && typeof id === 'number')
    )]

    if (assignedUserIds.length === 0) {
      return NextResponse.json({
        success: true,
        message: 'No users assigned to duties today',
        notified: [],
        skippedHolidays: []
      })
    }

    const { data: users, error: userErr } = await supabaseAdmin
      .from('users')
      .select('user_id, user_email, user_nama_depan, user_nama_belakang, user_role_id, is_active, resign_date')
      .in('user_id', assignedUserIds)

    if (userErr) throw userErr

    const userMap = new Map((users || []).map(u => [u.user_id, u]))
    const notifiedResults = []
    const skippedHolidays = []
    const testEmail  = searchParams.get('test_email') || (searchParams.get('test') === 'true' ? 'hans@ccs.sch.id' : null)

    // Helper function to resolve per-unit time settings with global fallback
    const getTimeSettings = (slotType, unitId) => {
      if (unitId && timeSettings[`${slotType}_unit_${unitId}`]) {
        return timeSettings[`${slotType}_unit_${unitId}`]
      }
      return timeSettings[slotType] || { start: '07:30 AM', end: '', startMins: 450, reminderMins: 60 }
    }

    // 4. Evaluate each schedule (per unit) and each duty slot
    for (const schedule of schedules) {
      const unitId = schedule.unit_id
      const unitMeta = unitId ? unitMap.get(Number(unitId)) : null
      const unitName = unitMeta?.unit_name || (unitId ? `Unit ${unitId}` : 'Default')
      const isSchool = unitMeta ? Boolean(unitMeta.is_school) : true
      const isMyp = unitMeta ? Boolean(unitMeta.is_myp) : Number(unitId) === 2

      // Skip entire unit schedule if today is a unit holiday (unless forceAll is passed)
      const unitHolidayMap = buildUnitHolidayMap({
        startDate: todayStr,
        endDate: todayStr,
        unitId,
        isSchool,
        isMyp,
        timetableExceptions,
        schoolHolidays,
        specialDayRules,
        kelasMetaList,
      })
      const unitHoliday = unitHolidayMap.get(todayStr)
      if (unitHoliday && !forceAll) {
        console.log(`[DutyNotify] Skipping Unit ${unitName} on ${todayStr}: ${unitHoliday.label}`)
        skippedHolidays.push({
          unit_id: unitId,
          unit_name: unitName,
          reason: unitHoliday.label
        })
        continue
      }

      for (const cfg of dutyConfigs) {
        const userId = schedule[cfg.key]
        if (!userId) continue

        const user = userMap.get(userId)
        if (!user || !user.user_email) continue
        if (user.is_active === false || (user.resign_date && String(user.resign_date).slice(0, 10) <= todayStr)) {
          continue
        }

        const staffHolidayReason = !forceAll
          ? findUserStaffHolidayReason(user, todayStr, schoolHolidays, specialDayRules)
          : null
        if (staffHolidayReason) {
          skippedHolidays.push({
            unit_id: unitId,
            unit_name: unitName,
            user_id: user.user_id,
            duty: cfg.title,
            reason: staffHolidayReason
          })
          continue
        }

        const st = getTimeSettings(cfg.type, unitId)
        const startMins = st.startMins
        const reminderMins = st.reminderMins
        const targetMins = startMins - reminderMins
        const timeLabel = st.end ? `${st.start} – ${st.end}` : st.start

        // Check if current time is within reminder window (targetMins - 5 mins up to targetMins + 25 mins) or forceAll
        const isInWindow = (wib.totalMins >= targetMins - 5) && (wib.totalMins < targetMins + 25)

        if (!isInWindow && !forceAll && !testEmail) {
          continue
        }

        // DEDUPLICATION CHECK: Check if this duty notification has already been sent to this user today
        // Covers unit-scoped keys ('duty:<key>:u<id>'), legacy 'duty:<key>', and legacy 'no_checkin' rows
        const legacyKey = `duty:${cfg.key}`
        const notifTypeKey = unitId ? `duty:${cfg.key}:u${unitId}` : legacyKey
        const { data: existingDutyLogs } = await supabaseAdmin
          .from('attendance_notification_log')
          .select('id')
          .eq('notif_date', todayStr)
          .eq('user_id', user.user_id)
          .eq('success', true)
          .or(`notif_type.eq.${notifTypeKey},notif_type.eq.${legacyKey},and(notif_type.eq.no_checkin,scheduled_time.eq.${legacyKey})`)
          .limit(1)

        if (existingDutyLogs && existingDutyLogs.length > 0 && !forceAll && !testEmail) {
          console.log(`[DutyNotify] Already sent ${notifTypeKey} to ${user.user_email} on ${todayStr}, skipping.`)
          continue
        }

        // If testing mode is active, send to test recipient only and skip writing to attendance_notification_log
        const recipientEmail = testEmail || user.user_email
        const name = `${user.user_nama_depan || ''} ${user.user_nama_belakang || ''}`.trim()

        // Calculate dynamic remaining time label
        const diffMins = startMins ? (startMins - wib.totalMins) : reminderMins
        const remLabel = formatRemainingLabel(diffMins)

        let messageText = ''
        if (cfg.type === 'devotion') {
          const teacherPrayed = schedule.teacher_to_be_prayed || '—'
          const studentPrayed = schedule.student_to_be_prayed || '—'

          messageText = `🔔 *REMINDER: Morning Devotion Duty (${remLabel})*\n\n` +
            `Hello *${name}*,\n` +
            `You are scheduled as the *Devotion Leader* today at *${timeLabel}*.\n\n` +
            `🙏 *Prayer Subjects:*\n` +
            `• *Teacher to Pray For:* ${teacherPrayed}\n` +
            `• *Student to Pray For:* ${studentPrayed}\n\n` +
            `Please prepare and be ready at the devotion area. Thank you!`
        } else {
          messageText = `🔔 *REMINDER: ${cfg.title} (${remLabel})*\n\n` +
            `Hello *${name}*,\n` +
            `Your duty assignment for *${cfg.title}* starts ${remLabel} at *${timeLabel}*.\n\n` +
            `Please be ready at your assigned location. Thank you for your service!`
        }

        try {
          console.log(`[DutyNotify] Sending Google Chat message to ${recipientEmail} for ${cfg.title}`)
          await sendGoogleChatMessage(recipientEmail, messageText)

          // Never write test notifications into attendance_notification_log so real notifications later still fire
          if (!testEmail) {
            try {
              const { error: logErr } = await supabaseAdmin
                .from('attendance_notification_log')
                .upsert(
                  {
                    user_id: user.user_id,
                    notif_date: todayStr,
                    notif_type: notifTypeKey,
                    scheduled_time: notifTypeKey,
                    email_to: [recipientEmail],
                    success: true,
                    sent_at: new Date().toISOString()
                  },
                  { onConflict: 'user_id,notif_date,notif_type', ignoreDuplicates: true }
                )
              if (logErr) {
                console.warn(`[DutyNotify] Failed to log notification (${notifTypeKey}):`, logErr.message)
              }
            } catch (logErr) {
              console.warn(`[DutyNotify] Failed to log notification:`, logErr.message)
            }
          }

          notifiedResults.push({
            user_id: user.user_id,
            user_email: user.user_email,
            unit_id: unitId,
            duty: cfg.title,
            status: testEmail ? 'test_sent' : 'sent'
          })
        } catch (err) {
          console.error(`[DutyNotify] Error sending Google Chat to ${user.user_email}:`, err.message)
          notifiedResults.push({
            user_id: user.user_id,
            user_email: user.user_email,
            unit_id: unitId,
            duty: cfg.title,
            status: 'failed',
            error: err.message
          })
        }
      }
    }

    return NextResponse.json({
      success: true,
      today: todayStr,
      time: wib.timeStr,
      notified: notifiedResults,
      skippedHolidays
    })
  } catch (e) {
    console.error('[DutyNotify] Fatal error:', e)
    return NextResponse.json({ success: false, error: e.message }, { status: 500 })
  }
}
