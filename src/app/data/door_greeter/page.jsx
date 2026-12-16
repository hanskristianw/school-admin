'use client'

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import { fetchAllRows } from '@/lib/utils'
import { fetchUnitHolidayMap } from '@/lib/holidayResolver'
import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCalendarDays,
  faSave,
  faFileExcel,
  faPrint,
  faRotate,
  faCheck,
  faExclamationTriangle,
  faCopy,
  faSearch,
  faGear,
  faCheckCircle,
  faChartBar,
  faClone,
  faCalendarXmark,
  faChevronLeft,
  faChevronRight,
  faTimes,
} from '@fortawesome/free-solid-svg-icons'
import DutyCalendarGrid from './components/DutyCalendarGrid'
import DutyDayModal from './components/DutyDayModal'
import DutySummaryModal from './components/DutySummaryModal'
import DutyPrintSheet from './components/DutyPrintSheet'
import {
  getLocalDateStr,
  getLocalMonthStr,
  getMonthDateBounds,
  getMondayOfWeek,
  shiftIsoDate,
  shiftMonthStr,
  formatMonthHeading,
  findAcademicYearForMonth,
  formatDateLabel,
  pickActiveAcademicYear,
  buildMonthWorkweekGrid,
  DEFAULT_DUTY_SETTINGS,
  DUTY_USER_FIELDS,
  resolveUnitSlotTimes,
  detectRowConflicts,
  buildDutyCsv,
  sortSchoolUnitsFirst,
} from './lib/dutyHelpers'

export default function DutySchedulePage() {
  const { theme, isDark } = useTheme()

  // Dynamic Styles tied to useTheme()
  const inputStyle = { background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary, borderRadius: '6px' }
  const selectStyle = { background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary, borderRadius: '6px' }
  const btnPrimaryStyle = { background: theme.textPrimary, color: isDark ? '#18171A' : '#FFFFFF', border: 'none' }
  const btnSecondaryStyle = { background: theme.cardBg, color: theme.textPrimary, border: `1px solid ${theme.border}` }

  // ── Core Metadata State ────────────────────────────────────────────────────
  const [loading, setLoading]               = useState(true)
  const [tableExists, setTableExists]       = useState(true)
  const [copiedSql, setCopiedSql]           = useState(false)
  const [years, setYears]                   = useState([])
  const [selectedYearId, setSelectedYearId] = useState('')
  const [schoolUnits, setSchoolUnits]       = useState([])
  const [selectedUnitId, setSelectedUnitId] = useState('')
  const [roles, setRoles]                   = useState([])
  const [allUsers, setAllUsers]             = useState([])

  // Month navigation & search
  const [filterMonth, setFilterMonth] = useState(() => getLocalMonthStr())
  const [searchQuery, setSearchQuery] = useState('')

  // Schedule rows & holidays for current month + unit
  const [rows, setRows]             = useState([])
  const [holidayMap, setHolidayMap] = useState(() => new Map())
  const [notif, setNotif]           = useState({ show: false, message: '', type: 'success' })
  const notifTimerRef = useRef(null)

  // Modal: Click-to-Edit Single Day
  const [selectedDateStr, setSelectedDateStr] = useState(null)
  const [savingDay, setSavingDay]             = useState(false)
  const [deletingDay, setDeletingDay]         = useState(false)

  // Modal: Copy Week
  const [copyModalOpen, setCopyModalOpen]       = useState(false)
  const [copySourceMonday, setCopySourceMonday] = useState('')
  const [copyTargetMonday, setCopyTargetMonday] = useState('')
  const [copyOnlyEmpty, setCopyOnlyEmpty]       = useState(true)
  const [copyLoading, setCopyLoading]           = useState(false)

  // Modal: Summary
  const [summaryModalOpen, setSummaryModalOpen] = useState(false)

  // Modal: Duty Time & Reminder Settings
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [dutySettings, setDutySettings]           = useState(DEFAULT_DUTY_SETTINGS)
  const [settingsUnit, setSettingsUnit]           = useState('global')
  const [allDbDutySettings, setAllDbDutySettings] = useState([])
  const [savingSettings, setSavingSettings]       = useState(false)

  const showNotification = useCallback((message, type = 'success') => {
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current)
    setNotif({ show: true, message, type })
    notifTimerRef.current = setTimeout(() => {
      setNotif({ show: false, message: '', type: 'success' })
    }, 4500)
  }, [])

  useEffect(() => {
    return () => {
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current)
    }
  }, [])

  // Active unit & year metadata
  const activeUnit = useMemo(
    () => schoolUnits.find((u) => String(u.unit_id) === String(selectedUnitId)) || null,
    [schoolUnits, selectedUnitId]
  )
  const activeYear = useMemo(
    () => years.find((y) => String(y.year_id) === String(selectedYearId)) || null,
    [years, selectedYearId]
  )

  const activeUnitSlotTimes = useMemo(
    () => resolveUnitSlotTimes(allDbDutySettings, selectedUnitId || 'global'),
    [allDbDutySettings, selectedUnitId]
  )

  const populateSettingsForUnit = useCallback(
    (targetUnitId, rawData) => {
      setDutySettings(resolveUnitSlotTimes(rawData || allDbDutySettings, targetUnitId))
    },
    [allDbDutySettings]
  )

  const fetchDutySettings = useCallback(async () => {
    try {
      const data = await fetchAllRows((from, to) =>
        supabase.from('duty_settings').select('*').order('id', { ascending: true }).range(from, to)
      )
      setAllDbDutySettings(data || [])
      return data || []
    } catch (_) {
      return []
    }
  }, [])

  // ── 1. Fetch initial metadata (Years, Units, Roles & Users with fetchAllRows) ─
  useEffect(() => {
    fetchDutySettings()
    const fetchMeta = async () => {
      try {
        setLoading(true)
        const [yRows, uRows, rRows, userRows] = await Promise.all([
          fetchAllRows((from, to) =>
            supabase.from('year').select('year_id, year_name, start_date, end_date').order('start_date', { ascending: false }).range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase.from('unit').select('unit_id, unit_name, is_school, is_myp').order('unit_id').range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase.from('role').select('role_id, role_name, is_student, is_teacher').order('role_id').range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase
              .from('users')
              .select('user_id, user_nama_depan, user_nama_belakang, user_unit_id, user_role_id, is_active, resign_date')
              .order('user_nama_depan')
              .range(from, to)
          ),
        ])

        if (yRows && yRows.length > 0) {
          setYears(yRows)
          const active = pickActiveAcademicYear(yRows, getLocalDateStr())
          if (active) setSelectedYearId(String(active.year_id))
        }

        if (uRows && uRows.length > 0) {
          const sortedUnits = sortSchoolUnitsFirst(uRows)
          setSchoolUnits(sortedUnits)
          const mypUnit = sortedUnits.find((u) => Number(u.unit_id) === 2)
          setSelectedUnitId(String(mypUnit ? mypUnit.unit_id : sortedUnits[0].unit_id))
        }

        if (rRows) setRoles(rRows)
        if (userRows) setAllUsers(userRows)
      } catch (e) {
        console.error('[duty_schedules] fetch meta error:', e)
        showNotification('Failed to load master metadata: ' + (e.message || e), 'error')
      } finally {
        setLoading(false)
      }
    }

    fetchMeta()
  }, [fetchDutySettings, showNotification])

  // ── 2. Fetch active unit's month schedules & holiday map ──────────────────
  const fetchSchedulesAndHolidays = useCallback(async () => {
    if (!selectedUnitId || !filterMonth) return
    const bounds = getMonthDateBounds(filterMonth)
    if (!bounds) return

    setLoading(true)
    try {
      const unitIdNum = parseInt(selectedUnitId, 10)
      const unitMeta = schoolUnits.find((u) => Number(u.unit_id) === unitIdNum)
      const isDefaultMyp = unitIdNum === 2

      const [scheduleRows, unitHolidays] = await Promise.all([
        fetchAllRows((from, to) =>
          supabase
            .from('duty_schedules')
            .select('*')
            .gte('duty_date', bounds.startDate)
            .lte('duty_date', bounds.endDate)
            .order('duty_date', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchUnitHolidayMap(supabase, {
          startDate: bounds.startDate,
          endDate: bounds.endDate,
          unitId: unitIdNum,
          isSchool: unitMeta ? Boolean(unitMeta.is_school) : true,
          isMyp: unitMeta ? Boolean(unitMeta.is_myp) : isDefaultMyp,
        }).catch((err) => {
          console.warn('[duty_schedules] holiday fetch warning:', err?.message || err)
          return new Map()
        }),
      ])

      const defaultUnit = schoolUnits.find((u) => Number(u.unit_id) === 2)?.unit_id || schoolUnits[0]?.unit_id
      const scopedRows = (scheduleRows || []).filter((r) => {
        if (r.unit_id !== undefined && r.unit_id !== null) {
          return Number(r.unit_id) === unitIdNum
        }
        return !defaultUnit || Number(defaultUnit) === unitIdNum
      })

      setTableExists(true)
      setRows(scopedRows)
      setHolidayMap(unitHolidays || new Map())
    } catch (error) {
      const msg = error?.message || error?.details || error?.hint || JSON.stringify(error)
      const isTableMissing =
        error?.code === '42P01' ||
        error?.code === 'PGRST204' ||
        error?.code === 'PGRST301' ||
        (msg && msg.toLowerCase().includes('duty_schedules') && msg.toLowerCase().includes('exist'))

      if (isTableMissing) {
        setTableExists(false)
      } else {
        console.error('[duty_schedules] fetch schedules error:', error)
        showNotification('Failed to load duty schedules: ' + msg, 'error')
      }
    } finally {
      setLoading(false)
    }
  }, [selectedUnitId, filterMonth, schoolUnits, showNotification])

  useEffect(() => {
    if (selectedUnitId && filterMonth) {
      fetchSchedulesAndHolidays()
    }
  }, [selectedUnitId, filterMonth, fetchSchedulesAndHolidays])

  // ── Month & Academic Year Navigation ──────────────────────────────────────
  const updateMonthAndSyncYear = (nextMonth) => {
    if (!nextMonth) return
    setFilterMonth(nextMonth)
    const matchedYear = findAcademicYearForMonth(years, nextMonth)
    if (matchedYear && String(matchedYear.year_id) !== String(selectedYearId)) {
      setSelectedYearId(String(matchedYear.year_id))
    }
  }

  const handleYearChange = (newYearId) => {
    setSelectedYearId(newYearId)
    const targetYear = years.find((y) => String(y.year_id) === String(newYearId))
    if (!targetYear?.start_date) return

    const startMonth = String(targetYear.start_date).slice(0, 7)
    const endMonth = targetYear.end_date ? String(targetYear.end_date).slice(0, 7) : ''
    if (filterMonth < startMonth || (endMonth && filterMonth > endMonth)) {
      const todayMonth = getLocalMonthStr()
      if (todayMonth >= startMonth && (!endMonth || todayMonth <= endMonth)) {
        setFilterMonth(todayMonth)
      } else {
        setFilterMonth(startMonth)
      }
    }
  }

  // ── Build active staffOptions & full allUserById lookup Map ────────────────
  const { staffOptions, allUserById } = useMemo(() => {
    const unitMap = new Map((schoolUnits || []).map((u) => [Number(u.unit_id), u.unit_name]))
    const roleMap = new Map((roles || []).map((r) => [Number(r.role_id), r]))
    const todayStr = getLocalDateStr()

    const byId = new Map()
    const activeStaff = []

    ;(allUsers || []).forEach((u) => {
      const roleObj = roleMap.get(Number(u.user_role_id))
      const uName = unitMap.get(Number(u.user_unit_id)) || ''
      const rName = roleObj?.role_name || ''
      const cleanName = `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim() || `User #${u.user_id}`
      const isStudent =
        Boolean(roleObj?.is_student) ||
        Number(u.user_role_id) === 3 ||
        String(rName).toLowerCase() === 'student'

      const infoParts = [uName, rName].filter(Boolean).join(' · ')
      const displayName = infoParts ? `${cleanName} (${infoParts})` : cleanName
      const isResigned = Boolean(u.resign_date && String(u.resign_date).slice(0, 10) <= todayStr)
      const isActiveStaff = Boolean(u.is_active) && !isResigned && !isStudent
      const isCurrentUnit = String(u.user_unit_id) === String(selectedUnitId)

      const entry = {
        id: Number(u.user_id),
        cleanName,
        name: displayName,
        unit_id: u.user_unit_id,
        unitName: uName,
        role_id: u.user_role_id,
        roleName: rName,
        isCurrentUnit,
        isStudent,
        isActiveStaff,
      }

      byId.set(entry.id, entry)
      if (isActiveStaff) {
        activeStaff.push(entry)
      }
    })

    activeStaff.sort((a, b) => {
      if (a.isCurrentUnit !== b.isCurrentUnit) return a.isCurrentUnit ? -1 : 1
      const uCmp = a.unitName.localeCompare(b.unitName)
      if (uCmp !== 0) return uCmp
      return a.cleanName.localeCompare(b.cleanName, undefined, { sensitivity: 'base' })
    })

    return { staffOptions: activeStaff, allUserById: byId }
  }, [allUsers, schoolUnits, roles, selectedUnitId])

  // Quick lookup by YYYY-MM-DD
  const rowByDate = useMemo(() => {
    const map = new Map()
    ;(rows || []).forEach((r) => {
      if (r.duty_date) {
        map.set(String(r.duty_date).slice(0, 10), r)
      }
    })
    return map
  }, [rows])

  // Filtered rows (for Search match count, Summary, CSV Export, Print)
  const filteredRows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    if (!q) return rows

    return rows.filter((r) => {
      const dateIso = String(r.duty_date).slice(0, 10)
      const { formatted, dayName } = formatDateLabel(dateIso)
      const holiday = holidayMap.get(dateIso)
      const staffNames = DUTY_USER_FIELDS.map((field) => {
        const uid = r[field]
        return uid ? allUserById.get(Number(uid))?.cleanName || '' : ''
      })

      const fields = [
        formatted,
        dayName,
        dateIso,
        r.teacher_to_be_prayed,
        r.student_to_be_prayed,
        r.note,
        holiday?.label,
        ...staffNames,
      ].map((v) => String(v || '').toLowerCase())

      return fields.some((f) => f.includes(q))
    })
  }, [rows, searchQuery, holidayMap, allUserById])

  // Conflict count in current month
  const totalConflicts = useMemo(
    () => rows.reduce((sum, r) => sum + detectRowConflicts(r, activeUnitSlotTimes).conflicts.length, 0),
    [rows, activeUnitSlotTimes]
  )

  // Count of in-month Mon–Fri holidays for active unit
  const monthHolidayCount = useMemo(() => {
    const weeks = buildMonthWorkweekGrid(filterMonth)
    let count = 0
    weeks.forEach((week) => {
      week.forEach((cell) => {
        if (cell.inCurrentMonth && holidayMap.has(cell.dateStr)) {
          count += 1
        }
      })
    })
    return count
  }, [filterMonth, holidayMap])

  // Navigable dates for Prev Day / Next Day inside DutyDayModal
  const navigableDates = useMemo(() => {
    const weeks = buildMonthWorkweekGrid(filterMonth)
    const list = []
    weeks.forEach((week) => {
      week.forEach((cell) => {
        if (!cell.inCurrentMonth) return
        if (!holidayMap.has(cell.dateStr) || rowByDate.has(cell.dateStr)) {
          list.push(cell.dateStr)
        }
      })
    })
    return list
  }, [filterMonth, holidayMap, rowByDate])

  const { prevDateStr, nextDateStr } = useMemo(() => {
    if (!selectedDateStr) return { prevDateStr: null, nextDateStr: null }
    const idx = navigableDates.indexOf(selectedDateStr)
    if (idx === -1) return { prevDateStr: null, nextDateStr: null }
    return {
      prevDateStr: idx > 0 ? navigableDates[idx - 1] : null,
      nextDateStr: idx < navigableDates.length - 1 ? navigableDates[idx + 1] : null,
    }
  }, [selectedDateStr, navigableDates])

  // ── Direct Single-Day Save & Delete (from DutyDayModal) ───────────────────
  const upsertBatchRecords = async (records) => {
    let { error } = await supabase
      .from('duty_schedules')
      .upsert(records, { onConflict: 'unit_id,year_id,duty_date' })

    if (error && (error.code === '42703' || error.message?.includes('unit_id'))) {
      const noUnitRecords = records.map(({ unit_id, ...rest }) => rest)
      const retry = await supabase
        .from('duty_schedules')
        .upsert(noUnitRecords, { onConflict: 'year_id,duty_date' })
      error = retry.error
    }

    // Resilient fallback if unique constraint name differs (`42P10`)
    if (error && error.code === '42P10') {
      const dates = records.map((r) => r.duty_date)
      const unitIdNum = records[0]?.unit_id
      const existingQuery = await fetchAllRows((from, to) => {
        let q = supabase.from('duty_schedules').select('id, duty_date').in('duty_date', dates).range(from, to)
        if (unitIdNum !== null && unitIdNum !== undefined) q = q.eq('unit_id', unitIdNum)
        return q
      })
      const idByDate = new Map((existingQuery || []).map((r) => [String(r.duty_date).slice(0, 10), r.id]))
      const toInsert = []
      const toUpdate = []
      records.forEach((rec) => {
        const hitId = idByDate.get(rec.duty_date)
        if (hitId) toUpdate.push({ id: hitId, rec })
        else toInsert.push(rec)
      })
      if (toInsert.length > 0) {
        const { error: insErr } = await supabase.from('duty_schedules').insert(toInsert)
        if (insErr) throw insErr
      }
      if (toUpdate.length > 0) {
        const updResults = await Promise.all(
          toUpdate.map(({ id, rec }) => supabase.from('duty_schedules').update(rec).eq('id', id))
        )
        const updErr = updResults.find((res) => res.error)?.error
        if (updErr) throw updErr
      }
      return
    }

    if (error) throw error
  }

  const handleSaveDay = async ({ dateStr, fields }) => {
    if (!dateStr) return
    if (holidayMap.has(dateStr)) {
      showNotification(`Cannot save schedule on holiday (${holidayMap.get(dateStr).label}).`, 'error')
      return
    }

    setSavingDay(true)
    try {
      const matchedYear = findAcademicYearForMonth(years, dateStr.slice(0, 7))
      const yearId = matchedYear?.year_id || parseInt(selectedYearId, 10)
      const unitId = parseInt(selectedUnitId, 10)

      const record = {
        year_id: yearId,
        unit_id: unitId,
        duty_date: dateStr,
        ...fields,
        updated_at: new Date().toISOString(),
      }

      await upsertBatchRecords([record])
      showNotification(`Saved duty schedule for ${formatDateLabel(dateStr).formatted}.`, 'success')
      await fetchSchedulesAndHolidays()
      setSelectedDateStr(null)
    } catch (e) {
      console.error('[duty_schedules] save day error:', e)
      showNotification('Failed to save schedule: ' + (e.message || e), 'error')
    } finally {
      setSavingDay(false)
    }
  }

  const handleDeleteDay = async (rowId) => {
    if (!rowId) return
    setDeletingDay(true)
    try {
      const { error } = await supabase.from('duty_schedules').delete().eq('id', rowId)
      if (error) throw error
      setRows((prev) => prev.filter((r) => r.id !== rowId))
      setSelectedDateStr(null)
      showNotification('Schedule deleted successfully.', 'success')
    } catch (e) {
      showNotification('Failed to delete schedule: ' + (e.message || e), 'error')
    } finally {
      setDeletingDay(false)
    }
  }

  // ── Quick-Fill: Copy Week (direct batch upsert, works even on uncreated dates)
  const openCopyWeekModal = () => {
    const filledRow = rows.find((r) => DUTY_USER_FIELDS.some((f) => Boolean(r[f])))
    const baseDate = filledRow?.duty_date || `${filterMonth}-01`
    const sourceMon = getMondayOfWeek(baseDate)
    const targetMon = shiftIsoDate(sourceMon, 7)
    setCopySourceMonday(sourceMon)
    setCopyTargetMonday(targetMon)
    setCopyModalOpen(true)
  }

  const handleApplyCopyWeek = async () => {
    if (!copySourceMonday || !copyTargetMonday) {
      showNotification('Please select both source and target week dates.', 'warning')
      return
    }
    if (copySourceMonday === copyTargetMonday) {
      showNotification('Source week and target week cannot be the same.', 'warning')
      return
    }

    setCopyLoading(true)
    try {
      const srcMon = getMondayOfWeek(copySourceMonday)
      const tgtMon = getMondayOfWeek(copyTargetMonday)
      const srcEnd = shiftIsoDate(srcMon, 4)
      const tgtEnd = shiftIsoDate(tgtMon, 4)
      const unitIdNum = parseInt(selectedUnitId, 10)
      const unitMeta = schoolUnits.find((u) => Number(u.unit_id) === unitIdNum)

      const [srcDbRows, tgtDbRows, tgtHolidayMap] = await Promise.all([
        fetchAllRows((from, to) =>
          supabase
            .from('duty_schedules')
            .select('*')
            .eq('unit_id', unitIdNum)
            .gte('duty_date', srcMon)
            .lte('duty_date', srcEnd)
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase
            .from('duty_schedules')
            .select('*')
            .eq('unit_id', unitIdNum)
            .gte('duty_date', tgtMon)
            .lte('duty_date', tgtEnd)
            .range(from, to)
        ),
        fetchUnitHolidayMap(supabase, {
          startDate: tgtMon,
          endDate: tgtEnd,
          unitId: unitIdNum,
          isSchool: unitMeta ? Boolean(unitMeta.is_school) : true,
          isMyp: unitMeta ? Boolean(unitMeta.is_myp) : unitIdNum === 2,
        }),
      ])

      const sourceByDate = new Map((srcDbRows || []).map((r) => [String(r.duty_date).slice(0, 10), r]))
      const targetByDate = new Map((tgtDbRows || []).map((r) => [String(r.duty_date).slice(0, 10), r]))

      const upsertPayload = []
      let skippedHolidayCount = 0
      const nowIso = new Date().toISOString()

      for (let offset = 0; offset < 5; offset++) {
        const sDate = shiftIsoDate(srcMon, offset)
        const tDate = shiftIsoDate(tgtMon, offset)

        if (tgtHolidayMap.has(tDate)) {
          skippedHolidayCount += 1
          continue
        }

        const srcRow = sourceByDate.get(sDate)
        if (!srcRow) continue

        const hasSourceDuty = DUTY_USER_FIELDS.some((f) => Boolean(srcRow[f]))
        if (!hasSourceDuty) continue

        const existingTgt = targetByDate.get(tDate) || null
        const matchedYear = findAcademicYearForMonth(years, tDate.slice(0, 7))
        const targetYearId = matchedYear?.year_id || existingTgt?.year_id || parseInt(selectedYearId, 10)

        const nextRecord = {
          year_id: targetYearId,
          unit_id: unitIdNum,
          duty_date: tDate,
          teacher_to_be_prayed: existingTgt?.teacher_to_be_prayed || '',
          student_to_be_prayed: existingTgt?.student_to_be_prayed || '',
          updated_at: nowIso,
        }

        let changed = false
        DUTY_USER_FIELDS.forEach((field) => {
          const existingVal = existingTgt?.[field] ?? null
          const srcVal = srcRow[field] ?? null
          if (copyOnlyEmpty && existingVal) {
            nextRecord[field] = existingVal
          } else if (srcVal) {
            nextRecord[field] = srcVal
            if (existingVal !== srcVal) changed = true
          } else {
            nextRecord[field] = existingVal
          }
        })

        if (changed) {
          upsertPayload.push(nextRecord)
        }
      }

      if (upsertPayload.length === 0) {
        showNotification(
          `No dates updated (${skippedHolidayCount} holiday date(s) skipped, or source week has no staff assignments).`,
          'info'
        )
        return
      }

      await upsertBatchRecords(upsertPayload)

      const targetMonth = tgtMon.slice(0, 7)
      setCopyModalOpen(false)
      showNotification(
        `Copied week into ${upsertPayload.length} day(s)${skippedHolidayCount > 0 ? ` (skipped ${skippedHolidayCount} holiday)` : ''}.`,
        'success'
      )

      if (targetMonth !== filterMonth) {
        updateMonthAndSyncYear(targetMonth)
      } else {
        await fetchSchedulesAndHolidays()
      }
    } catch (e) {
      showNotification('Failed to copy week: ' + (e.message || e), 'error')
    } finally {
      setCopyLoading(false)
    }
  }

  // ── Duty Time Settings Handlers ────────────────────────────────────────────
  const openDutySettingsModal = () => {
    const initialUnit = selectedUnitId || 'global'
    setSettingsUnit(initialUnit)
    populateSettingsForUnit(initialUnit, allDbDutySettings)
    setSettingsModalOpen(true)
  }

  const formatTimeForDb = (timeStr, fallback = null) => {
    const val = (timeStr || fallback || '').trim()
    if (!val) return null
    const parts = val.split(':')
    if (parts.length >= 2) {
      const h = parts[0].padStart(2, '0')
      const m = parts[1].padStart(2, '0')
      const s = parts[2] ? parts[2].slice(0, 2).padStart(2, '0') : '00'
      return `${h}:${m}:${s}`
    }
    return null
  }

  const handleSaveDutySettings = async () => {
    setSavingSettings(true)
    try {
      const suffix = settingsUnit === 'global' ? '' : `_unit_${settingsUnit}`
      const foundUnit = schoolUnits.find((u) => String(u.unit_id) === String(settingsUnit))
      const unitNameLabel =
        !settingsUnit || settingsUnit === 'global'
          ? ''
          : ` (Unit ${foundUnit ? foundUnit.unit_name : settingsUnit})`

      const rowsToUpsert = [
        {
          slot_key: `devotion${suffix}`,
          slot_name: `Morning Devotion Leader${unitNameLabel}`,
          start_time: formatTimeForDb(dutySettings.devotion?.startTime, '07:30'),
          end_time: formatTimeForDb(dutySettings.devotion?.endTime, '08:00'),
          reminder_minutes_before: parseInt(dutySettings.devotion?.reminderMins ?? 60, 10),
        },
        {
          slot_key: `greeter${suffix}`,
          slot_name: `Morning Door Greeter${unitNameLabel}`,
          start_time: formatTimeForDb(dutySettings.greeter?.startTime, '07:30'),
          end_time: formatTimeForDb(dutySettings.greeter?.endTime, '08:00'),
          reminder_minutes_before: parseInt(dutySettings.greeter?.reminderMins ?? 30, 10),
        },
        {
          slot_key: `break${suffix}`,
          slot_name: `Break Duty${unitNameLabel}`,
          start_time: formatTimeForDb(dutySettings.break?.startTime, '09:45'),
          end_time: formatTimeForDb(dutySettings.break?.endTime, '10:15'),
          reminder_minutes_before: parseInt(dutySettings.break?.reminderMins ?? 15, 10),
        },
        {
          slot_key: `lunch${suffix}`,
          slot_name: `Lunch Duty${unitNameLabel}`,
          start_time: formatTimeForDb(dutySettings.lunch?.startTime, '12:30'),
          end_time: formatTimeForDb(dutySettings.lunch?.endTime, '13:00'),
          reminder_minutes_before: parseInt(dutySettings.lunch?.reminderMins ?? 15, 10),
        },
      ]

      const { error } = await supabase.from('duty_settings').upsert(rowsToUpsert, { onConflict: 'slot_key' })
      if (error) throw error

      showNotification('Duty time settings saved successfully!', 'success')
      const updated = await fetchDutySettings()
      populateSettingsForUnit(settingsUnit, updated)
      setSettingsModalOpen(false)
    } catch (e) {
      showNotification('Failed to save duty settings: ' + (e.message || e), 'error')
    } finally {
      setSavingSettings(false)
    }
  }

  // ── Export Filtered Unit Rows to CSV ───────────────────────────────────────
  const handleExportCSV = () => {
    if (filteredRows.length === 0) {
      showNotification('No scheduled dates found in this month to export.', 'warning')
      return
    }
    const unitName = activeUnit?.unit_name || 'Unit'
    const csvContent = buildDutyCsv(filteredRows, allUserById, unitName)
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `Duty_Schedule_${unitName.replace(/\s+/g, '_')}_${filterMonth}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const ddlSql = `-- 1. Add unit_id column
ALTER TABLE duty_schedules ADD COLUMN IF NOT EXISTS unit_id INTEGER REFERENCES unit(unit_id);

-- 2. Drop old single-unit unique constraint & add multi-unit unique constraint
ALTER TABLE duty_schedules DROP CONSTRAINT IF EXISTS duty_schedules_year_date_unique;
ALTER TABLE duty_schedules ADD CONSTRAINT duty_schedules_unit_year_date_unique UNIQUE (unit_id, year_id, duty_date);`

  const copyDdlSql = () => {
    navigator.clipboard.writeText(ddlSql)
    setCopiedSql(true)
    setTimeout(() => setCopiedSql(false), 2000)
  }

  const todayMonth = getLocalMonthStr()

  return (
    <>
      <div className="min-h-screen p-4 sm:p-6 md:p-8 font-sans antialiased space-y-5 print:hidden" style={{ background: theme.pageBg, color: theme.textPrimary }}>

        {/* Toast Notification */}
        {notif.show && (
          <div
            className="fixed top-5 right-5 z-[95] px-4 py-3 rounded-md border shadow-md text-xs font-medium tracking-tight flex items-center gap-2 max-w-md"
            style={
              notif.type === 'error'
                ? { background: theme.redBg, color: theme.redText, borderColor: theme.redText }
                : notif.type === 'warning' || notif.type === 'info'
                  ? { background: theme.yellowBg, color: theme.yellowText, borderColor: theme.yellowText }
                  : { background: theme.greenBg, color: theme.greenText, borderColor: theme.greenText }
            }
          >
            <FontAwesomeIcon icon={notif.type === 'error' || notif.type === 'warning' ? faExclamationTriangle : faCheckCircle} />
            <span>{notif.message}</span>
          </div>
        )}

        {/* ─── Header & Single Action Toolbar ─── */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b" style={{ borderColor: theme.border }}>
          <div>
            <div
              className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wider uppercase mb-2"
              style={{ background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}
            >
              <FontAwesomeIcon icon={faCalendarDays} className="text-xs" />
              <span>School Duty Management</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight" style={{ color: theme.textPrimary }}>
              Duty &amp; Devotion Calendar
            </h1>
            <p className="text-xs sm:text-sm mt-1" style={{ color: theme.textSecondary }}>
              Click any date on the calendar to assign Devotion Leader, Door Greeter, Break Duty, and Lunch Duty.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCopyWeekModal}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium px-3 py-2 rounded-md cursor-pointer transition-colors"
              style={btnSecondaryStyle}
            >
              <FontAwesomeIcon icon={faClone} className="text-xs" style={{ color: theme.textSecondary }} />
              <span>Copy Week</span>
            </button>

            <button
              type="button"
              onClick={() => setSummaryModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium px-3 py-2 rounded-md cursor-pointer transition-colors"
              style={btnSecondaryStyle}
            >
              <FontAwesomeIcon icon={faChartBar} className="text-xs" style={{ color: theme.textSecondary }} />
              <span>Summary</span>
            </button>

            <button
              type="button"
              onClick={openDutySettingsModal}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium px-3 py-2 rounded-md cursor-pointer transition-colors"
              style={btnSecondaryStyle}
            >
              <FontAwesomeIcon icon={faGear} className="text-xs" style={{ color: theme.textSecondary }} />
              <span>Duty Settings</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium px-3 py-2 rounded-md cursor-pointer transition-colors"
              style={btnSecondaryStyle}
            >
              <FontAwesomeIcon icon={faFileExcel} className="text-xs" style={{ color: theme.textSecondary }} />
              <span>Export</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium px-3 py-2 rounded-md cursor-pointer transition-colors"
              style={btnSecondaryStyle}
            >
              <FontAwesomeIcon icon={faPrint} className="text-xs" style={{ color: theme.textSecondary }} />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Database Missing Banner */}
        {!tableExists && (
          <div className="p-4 rounded-lg border space-y-3" style={{ background: theme.yellowBg, borderColor: theme.yellowText, color: theme.yellowText }}>
            <div className="flex items-center gap-2 font-semibold text-xs uppercase tracking-wider">
              <FontAwesomeIcon icon={faExclamationTriangle} />
              <span>duty_schedules Table Missing in Supabase Database</span>
            </div>
            <p className="text-xs opacity-90">
              Run the SQL DDL statement below inside the Supabase SQL Editor to enable duty scheduling:
            </p>
            <div className="relative p-3 rounded font-mono text-[11px] overflow-x-auto border" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}>
              <pre>{ddlSql}</pre>
              <button
                type="button"
                onClick={copyDdlSql}
                className="absolute top-2 right-2 px-2 py-1 text-[10px] font-sans font-medium rounded border cursor-pointer"
                style={btnSecondaryStyle}
              >
                <FontAwesomeIcon icon={copiedSql ? faCheck : faCopy} className="mr-1" />
                {copiedSql ? 'Copied!' : 'Copy SQL'}
              </button>
            </div>
          </div>
        )}

        {/* Unit Selector Tabs */}
        {schoolUnits.length > 0 && (
          <div className="flex items-center gap-1.5 p-1 rounded-lg border overflow-x-auto" style={{ background: theme.subtleBg, borderColor: theme.border }}>
            <span className="text-[10px] font-semibold uppercase tracking-wider px-3 shrink-0" style={{ color: theme.textSecondary }}>Unit:</span>
            {schoolUnits.map((u) => {
              const active = String(u.unit_id) === String(selectedUnitId)
              return (
                <button
                  key={u.unit_id}
                  type="button"
                  onClick={() => {
                    if (!active) setSelectedUnitId(String(u.unit_id))
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded transition-all cursor-pointer whitespace-nowrap"
                  style={{
                    background: active ? theme.textPrimary : 'transparent',
                    color: active ? (isDark ? '#18171A' : '#FFFFFF') : theme.textSecondary,
                    fontWeight: active ? '600' : '400',
                  }}
                >
                  <span>Unit {u.unit_name}</span>
                </button>
              )
            })}
          </div>
        )}

        {/* Calendar Navigation & Search Bar */}
        <div className="rounded-lg p-4 border space-y-3" style={{ background: theme.cardBg, borderColor: theme.border }}>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            {/* Month Stepper + Academic Year */}
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: theme.textSecondary }}>
                  Month
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateMonthAndSyncYear(shiftMonthStr(filterMonth, -1))}
                    className="px-2.5 py-1.5 rounded-md text-xs cursor-pointer"
                    style={btnSecondaryStyle}
                    title="Previous month"
                  >
                    <FontAwesomeIcon icon={faChevronLeft} />
                  </button>

                  <div
                    className="px-3 py-1.5 rounded-md border flex items-center gap-2 text-xs font-semibold min-w-[175px] justify-between"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary }}
                  >
                    <span>{formatMonthHeading(filterMonth)}</span>
                    <input
                      type="month"
                      value={filterMonth}
                      onChange={(e) => updateMonthAndSyncYear(e.target.value)}
                      className="w-5 opacity-75 cursor-pointer bg-transparent outline-none"
                      aria-label="Pick month"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => updateMonthAndSyncYear(shiftMonthStr(filterMonth, 1))}
                    className="px-2.5 py-1.5 rounded-md text-xs cursor-pointer"
                    style={btnSecondaryStyle}
                    title="Next month"
                  >
                    <FontAwesomeIcon icon={faChevronRight} />
                  </button>

                  {filterMonth !== todayMonth && (
                    <button
                      type="button"
                      onClick={() => updateMonthAndSyncYear(todayMonth)}
                      className="px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                      style={btnSecondaryStyle}
                    >
                      Today
                    </button>
                  )}
                </div>
              </div>

              <div className="w-40">
                <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: theme.textSecondary }}>
                  Academic Year
                </label>
                <select
                  value={selectedYearId}
                  onChange={(e) => handleYearChange(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-md"
                  style={selectStyle}
                >
                  {years.map((y) => (
                    <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Search Staff / Prayer */}
            <div className="w-full lg:max-w-xs">
              <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: theme.textSecondary }}>
                Highlight Staff / Prayer Subject
              </label>
              <div className="relative">
                <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: theme.textSecondary }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Type staff name or prayer subject..."
                  className="w-full pl-8 pr-8 py-1.5 text-xs rounded-md"
                  style={inputStyle}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs cursor-pointer opacity-70 hover:opacity-100"
                    style={{ color: theme.textSecondary }}
                    title="Clear search"
                  >
                    <FontAwesomeIcon icon={faTimes} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Inline Status Strip */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t text-[11px]" style={{ borderColor: theme.border }}>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium" style={{ background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}>
              <FontAwesomeIcon icon={faCalendarDays} />
              <span>{rows.length} day(s) scheduled in {formatMonthHeading(filterMonth)}</span>
            </span>

            {monthHolidayCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium" style={{ background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}>
                <FontAwesomeIcon icon={faCalendarXmark} style={{ color: theme.redText }} />
                <span>
                  {monthHolidayCount} {activeUnit?.is_school === false ? 'Operational' : 'unit'} holiday weekday(s)
                </span>
              </span>
            )}

            {totalConflicts > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium" style={{ background: theme.redBg, color: theme.redText }}>
                <FontAwesomeIcon icon={faExclamationTriangle} />
                <span>{totalConflicts} double-booking conflict(s) detected</span>
              </span>
            )}

            {searchQuery.trim() && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium" style={{ background: theme.blueBg, color: theme.blueText }}>
                <span>{filteredRows.length} matching day(s)</span>
              </span>
            )}
          </div>
        </div>

        {/* ─── Monthly Workweek Calendar View ─── */}
        {loading ? (
          <div className="rounded-lg border text-center py-20 text-xs font-medium" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}>
            <FontAwesomeIcon icon={faRotate} spin className="text-base mb-2" style={{ color: theme.textPrimary }} />
            <p>Loading duty calendar...</p>
          </div>
        ) : (
          <DutyCalendarGrid
            monthStr={filterMonth}
            unit={activeUnit}
            rowByDate={rowByDate}
            holidayMap={holidayMap}
            allUserById={allUserById}
            resolvedSettings={activeUnitSlotTimes}
            searchQuery={searchQuery}
            onSelectDate={(dateStr) => setSelectedDateStr(dateStr)}
            theme={theme}
            isDark={isDark}
          />
        )}

        {/* ─── Modal: Click-to-Edit Day Schedule (with Collapsible Sections) ─── */}
        <DutyDayModal
          isOpen={Boolean(selectedDateStr)}
          onClose={() => setSelectedDateStr(null)}
          dateStr={selectedDateStr}
          existingRow={selectedDateStr ? rowByDate.get(selectedDateStr) || null : null}
          holiday={selectedDateStr ? holidayMap.get(selectedDateStr) || null : null}
          unit={activeUnit}
          year={activeYear}
          staffOptions={staffOptions}
          allUserById={allUserById}
          resolvedSettings={activeUnitSlotTimes}
          onSave={handleSaveDay}
          onDelete={handleDeleteDay}
          onNavigateDate={(nextDate) => setSelectedDateStr(nextDate)}
          prevDateStr={prevDateStr}
          nextDateStr={nextDateStr}
          saving={savingDay}
          deleting={deletingDay}
          theme={theme}
          isDark={isDark}
        />

        {/* ─── Modal: Copy Week ─── */}
        <Modal isOpen={copyModalOpen} onClose={() => setCopyModalOpen(false)} title="Copy Weekly Assignments" size="sm">
          <div className="space-y-4 text-xs">
            <p style={{ color: theme.textSecondary }}>
              Copies staff duty assignments (Mon–Fri) from one week directly to a target week for Unit{' '}
              <strong>{activeUnit?.unit_name || ''}</strong>, automatically skipping holiday dates.
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
                  Source Week (Pick any day in source week)
                </label>
                <input
                  type="date"
                  value={copySourceMonday}
                  onChange={(e) => setCopySourceMonday(getMondayOfWeek(e.target.value))}
                  className="w-full text-xs px-3 py-2 rounded-md font-mono"
                  style={inputStyle}
                />
                {copySourceMonday && (
                  <p className="text-[10px] mt-1 font-mono" style={{ color: theme.textSecondary }}>
                    Range: {copySourceMonday} to {shiftIsoDate(copySourceMonday, 4)}
                  </p>
                )}
              </div>

              <div>
                <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
                  Target Week (Pick any day in target week)
                </label>
                <input
                  type="date"
                  value={copyTargetMonday}
                  onChange={(e) => setCopyTargetMonday(getMondayOfWeek(e.target.value))}
                  className="w-full text-xs px-3 py-2 rounded-md font-mono"
                  style={inputStyle}
                />
                {copyTargetMonday && (
                  <p className="text-[10px] mt-1 font-mono" style={{ color: theme.textSecondary }}>
                    Range: {copyTargetMonday} to {shiftIsoDate(copyTargetMonday, 4)}
                  </p>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs cursor-pointer pt-1" style={{ color: theme.textPrimary }}>
                <input
                  type="checkbox"
                  checked={copyOnlyEmpty}
                  onChange={(e) => setCopyOnlyEmpty(e.target.checked)}
                  className="rounded"
                />
                <span>Only fill empty slots (keep existing assignments)</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: theme.border }}>
              <button type="button" onClick={() => setCopyModalOpen(false)} className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer" style={btnSecondaryStyle}>
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyCopyWeek}
                disabled={copyLoading}
                className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                style={btnPrimaryStyle}
              >
                <FontAwesomeIcon icon={copyLoading ? faRotate : faClone} spin={copyLoading} />
                <span>{copyLoading ? 'Copying...' : 'Copy to Target Week'}</span>
              </button>
            </div>
          </div>
        </Modal>

        {/* ─── Modal: Duty Time & Reminder Settings ─── */}
        <Modal isOpen={settingsModalOpen} onClose={() => setSettingsModalOpen(false)} title="Duty Time & Google Chat Settings" size="md">
          <div className="space-y-4 text-xs">
            <p style={{ color: theme.textSecondary }}>
              Configure operational hours and Google Chat reminder timing for each duty slot per Unit.
            </p>

            <div className="p-3 rounded-md border flex items-center justify-between gap-3" style={{ background: theme.subtleBg, borderColor: theme.border }}>
              <label className="text-xs font-medium whitespace-nowrap" style={{ color: theme.textPrimary }}>
                Target Unit Settings:
              </label>
              <select
                value={settingsUnit}
                onChange={(e) => {
                  const uVal = e.target.value
                  setSettingsUnit(uVal)
                  populateSettingsForUnit(uVal)
                }}
                className="text-xs px-3 py-1.5 rounded-md font-medium border cursor-pointer flex-1 max-w-[240px]"
                style={selectStyle}
              >
                <option value="global">Global Default (All Units)</option>
                {schoolUnits.map((u) => (
                  <option key={u.unit_id} value={String(u.unit_id)}>Unit {u.unit_name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-3">
              {[
                { key: 'devotion', title: 'Morning Devotion Leader' },
                { key: 'greeter',  title: 'Morning Door Greeter' },
                { key: 'break',    title: 'Break Duty' },
                { key: 'lunch',    title: 'Lunch Duty' },
              ].map((slot) => (
                <div key={slot.key} className="p-3 rounded-md border space-y-2.5" style={{ background: theme.subtleBg, borderColor: theme.border }}>
                  <div className="text-xs font-medium" style={{ color: theme.textPrimary }}>{slot.title}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-medium block mb-1" style={{ color: theme.textSecondary }}>Start Time</label>
                      <input
                        type="time"
                        value={dutySettings[slot.key]?.startTime || '07:30'}
                        onChange={(e) => setDutySettings((st) => ({ ...st, [slot.key]: { ...st[slot.key], startTime: e.target.value } }))}
                        className="w-full text-xs px-2 py-1.5 rounded border font-mono"
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium block mb-1" style={{ color: theme.textSecondary }}>End Time</label>
                      <input
                        type="time"
                        value={dutySettings[slot.key]?.endTime || '08:00'}
                        onChange={(e) => setDutySettings((st) => ({ ...st, [slot.key]: { ...st[slot.key], endTime: e.target.value } }))}
                        className="w-full text-xs px-2 py-1.5 rounded border font-mono"
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium block mb-1" style={{ color: theme.textSecondary }}>Chat Reminder</label>
                      <select
                        value={dutySettings[slot.key]?.reminderMins ?? 60}
                        onChange={(e) => setDutySettings((st) => ({ ...st, [slot.key]: { ...st[slot.key], reminderMins: parseInt(e.target.value, 10) } }))}
                        className="w-full text-xs px-2 py-1.5 rounded border"
                        style={selectStyle}
                      >
                        <option value={15}>15 mins before</option>
                        <option value={30}>30 mins before</option>
                        <option value={60}>1 hour before</option>
                        <option value={120}>2 hours before</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: theme.border }}>
              <button type="button" onClick={() => setSettingsModalOpen(false)} className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer" style={btnSecondaryStyle}>
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveDutySettings}
                disabled={savingSettings}
                className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                style={btnPrimaryStyle}
              >
                <FontAwesomeIcon icon={savingSettings ? faRotate : faSave} spin={savingSettings} />
                <span>{savingSettings ? 'Saving...' : 'Save Duty Settings'}</span>
              </button>
            </div>
          </div>
        </Modal>

        {/* ─── Modal: Workload Summary ─── */}
        <DutySummaryModal
          isOpen={summaryModalOpen}
          onClose={() => setSummaryModalOpen(false)}
          rows={filteredRows}
          staffById={allUserById}
          holidayMap={holidayMap}
          resolvedSettings={activeUnitSlotTimes}
          unitName={activeUnit?.unit_name || ''}
          monthLabel={formatMonthHeading(filterMonth)}
          theme={theme}
          isDark={isDark}
        />

      </div>

      {/* ─── Print-Only A4 Landscape Sheet ─── */}
      <DutyPrintSheet
        rows={filteredRows}
        staffById={allUserById}
        holidayMap={holidayMap}
        resolvedSettings={activeUnitSlotTimes}
        unitName={activeUnit?.unit_name || ''}
        yearName={activeYear?.year_name || ''}
        monthLabel={formatMonthHeading(filterMonth)}
      />
    </>
  )
}
