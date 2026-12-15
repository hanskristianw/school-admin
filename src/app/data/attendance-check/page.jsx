'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheckCircle, faClock, faExclamationTriangle,
  faSync, faTimesCircle, faCalendarAlt,
  faChevronDown, faChevronRight, faUser,
  faPaperclip, faExternalLinkAlt, faShieldAlt
} from '@fortawesome/free-solid-svg-icons'

// ── Helpers ───────────────────────────────────────────────────────────────────
function getMonthStart(ym) { return `${ym}-01` }
function getMonthEnd(ym) {
  const [y, m] = ym.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  return `${ym}-${String(lastDay).padStart(2, '0')}`
}

function fmtDuration(secs, mins) {
  const totalSecs = (secs != null && secs > 0) ? Math.round(secs) : (mins ? Math.round(mins * 60) : 0)
  if (!totalSecs || totalSecs <= 0) return ''
  const h = Math.floor(totalSecs / 3600)
  const m = Math.floor((totalSecs % 3600) / 60)
  const s = totalSecs % 60

  const parts = []
  if (h > 0) parts.push(`${h}h`)
  if (m > 0 || h > 0) parts.push(`${m}m`)
  parts.push(`${s}s`)
  return parts.join(' ')
}

function fmtMins(mins) {
  return fmtDuration(null, mins)
}

const CATEGORY_LABEL = {
  woke_up_late:          'Woke Up Late',
  traffic_jam:           'Traffic Jam / Transport Issue',
  sick:                  'Sick / Unwell',
  family_personal:       'Family / Personal Matter',
  sick_no_letter:        '(Sick) Unpaid Leave',
  sick_with_letter:      'Sick with doctor letter',
  marriage_employee:     "Employee's Marriage Leave",
  marriage_child:        "Child's Marriage Leave",
  bereavement_core:      'Bereavement Leave (Core Family)',
  bereavement_sibling:   'Bereavement Leave (Sibling)',
  childbirth:            'Childbirth / Miscarriage Leave',
  circumcision_child:    "Child's Circumcision Leave",
  baptism_child:         "Child's Baptism Leave",
  ib_trainer:            'Official IB Trainer / Examiner',
  school_duty:           'School Duty / Workshop',
  annual_leave:          'Annual Leave',
  incidental_leave:      'Incidental Leave',
  certain_leave:         'Certain Leave',
  unpaid_leave:          'Unpaid Personal Leave',
  forgot_scan:           'Forgot to check in/out',
  scanned_not_recorded:  'Scanned but not recorded',
  other:                 'Other'
}

function getApproverName(appObj) {
  if (!appObj) return null
  const name = `${appObj.user_nama_depan || ''} ${appObj.user_nama_belakang || ''}`.trim()
  return name || null
}

function getToneStyle(tone, theme, isDark) {
  switch (tone) {
    case 'red':
      return {
        bg: theme.redBg,
        text: theme.redText,
        border: isDark ? 'rgba(220,133,133,0.25)' : '#F5D0D2'
      }
    case 'yellow':
      return {
        bg: theme.yellowBg,
        text: theme.yellowText,
        border: isDark ? 'rgba(196,162,74,0.25)' : '#EFE1B8'
      }
    case 'green':
      return {
        bg: theme.greenBg,
        text: theme.greenText,
        border: isDark ? 'rgba(123,175,123,0.25)' : '#D3E4D1'
      }
    case 'blue':
      return {
        bg: theme.blueBg,
        text: theme.blueText,
        border: isDark ? 'rgba(124,184,220,0.25)' : '#C6E3F7'
      }
    default:
      return {
        bg: theme.subtleBg,
        text: theme.textSecondary,
        border: theme.border
      }
  }
}

function getIssueMeta(type, theme, isDark) {
  switch (type) {
    case 'late':
      return { name: 'Late Check-in', ...getToneStyle('yellow', theme, isDark) }
    case 'no_checkout':
      return { name: 'No Check-out', ...getToneStyle('yellow', theme, isDark) }
    case 'leave_early':
      return { name: 'Early Leave', ...getToneStyle('red', theme, isDark) }
    case 'no_checkin':
      return { name: 'No Check-in', ...getToneStyle('red', theme, isDark) }
    case 'absent':
      return { name: 'Absent', ...getToneStyle('red', theme, isDark) }
    default:
      return { name: type, ...getToneStyle('neutral', theme, isDark) }
  }
}

export default function AttendanceCheckPage() {
  const { theme, isDark } = useTheme()

  // ── Filters & State ────────────────────────────────────────────────────────
  const todayStr = new Date().toISOString().slice(0, 10)

  const [selectedMonth, setSelectedMonth]       = useState(todayStr.slice(0, 7))
  const [statusFilter, setStatusFilter]         = useState('all') // 'all' | 'unfiled' | 'pending' | 'approved' | 'rejected'
  const [selectedUnit, setSelectedUnit]         = useState('all')     // 'all' | unit_id
  const [selectedEmployee, setSelectedEmployee] = useState('all') // 'all' | user_id

  const [loading, setLoading]                   = useState(true)
  const [units, setUnits]                       = useState([])
  const [rawIssues, setRawIssues]               = useState([])
  const [notif, setNotif]                       = useState({ show: false, message: '', type: 'success' })

  // Track expanded employee cards (set of user_ids)
  const [expandedUsers, setExpandedUsers]       = useState(new Set())

  const showNotification = (message, type = 'success') => {
    setNotif({ show: true, message, type })
    setTimeout(() => setNotif({ show: false, message: '', type: 'success' }), 4000)
  }

  // ── 1. Fetch metadata (Units) ──────────────────────────────────────────────
  useEffect(() => {
    const fetchMeta = async () => {
      const { data } = await supabase.from('unit').select('unit_id, unit_name').order('unit_name')
      const unitList = data || []
      setUnits(unitList)
    }
    fetchMeta()
  }, [])

  // ── 2. Fetch Attendance Report & Excuses ───────────────────────────────────
  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const start = getMonthStart(selectedMonth)
      const end   = getMonthEnd(selectedMonth)

      // Fetch attendance report and submitted excuses in parallel
      const [rRes, eRes] = await Promise.all([
        fetch(`/api/attendance/report?start=${start}&end=${end}`),
        fetch(`/api/attendance/excuses?start=${start}&end=${end}`),
      ])

      const rJson = await rRes.json()
      const eJson = await eRes.json()

      const excusesList = eJson.success ? eJson.data || [] : []
      // Map excuses by user_id and date for instant lookup
      const excuseMap = new Map()
      excusesList.forEach(e => {
        const key = `${e.user_id}_${e.attendance_date}`
        excuseMap.set(key, e)
      })

      // Combine report daily logs with excuses
      const combinedIssues = []
      if (rJson.success && rJson.data) {
        for (const user of rJson.data) {
          // Skip users with part-time staff or vendor roles
          if (user.is_part_time_staff || user.is_vendor) continue

          for (const day of user.daily || []) {
            if (['holiday', 'dayoff', 'off'].includes(day.status)) continue

            // Skip future dates if no excuse form has been submitted yet
            const key = `${user.user_id}_${day.date}`
            const excuse = excuseMap.get(key) || null
            if (day.date > todayStr && !excuse) continue

            // Check if day has any issue flags
            let issueTypes = (day.issues || []).filter(i =>
              ['late', 'leave_early', 'absent', 'no_checkin', 'no_checkout'].includes(i)
            )
            const roleNameLower = (user.role_name || '').toLowerCase()
            const isOnCall = user.is_on_call_staff || roleNameLower.includes('on call') || roleNameLower.includes('on-call')
            if (isOnCall) {
              issueTypes = issueTypes.filter(i => i !== 'absent')
            }

            if (issueTypes.length > 0) {
              let excuseStatus = 'unfiled'
              if (excuse) {
                if (excuse.status === 'approved' || excuse.status === 'approved_2') excuseStatus = 'approved'
                else if (excuse.status === 'rejected') excuseStatus = 'rejected'
                else excuseStatus = 'pending' // pending or approved_1
              }

              combinedIssues.push({
                key,
                user_id: user.user_id,
                name: user.name,
                email: user.user_email,
                unit_id: user.unit_id,
                unit_name: user.unit_name,
                role_name: user.role_name,
                photo: user.photo || null,
                date: day.date,
                checkIn: day.checkin_time || '—',
                checkOut: day.checkout_time || '—',
                lateMins: day.late_minutes || 0,
                lateSecs: day.late_seconds != null ? day.late_seconds : (day.late_minutes ? day.late_minutes * 60 : 0),
                earlyMins: day.leave_early_minutes || 0,
                earlySecs: day.leave_early_seconds != null ? day.leave_early_seconds : (day.leave_early_minutes ? day.leave_early_minutes * 60 : 0),
                issueTypes,
                excuse,
                excuseStatus
              })
            }
          }
        }
      }

      setRawIssues(combinedIssues)
    } catch (e) {
      console.error('Error loading attendance check data:', e)
      showNotification('Failed to load attendance monitoring data: ' + e.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [selectedMonth])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // ── Employee Options (Derived from rawIssues filtered by selectedUnit) ────
  const employeeOptions = useMemo(() => {
    const filteredByUnit = selectedUnit === 'all'
      ? rawIssues
      : rawIssues.filter(i => String(i.unit_id) === String(selectedUnit))

    const empMap = new Map()
    filteredByUnit.forEach(i => {
      if (!empMap.has(i.user_id)) {
        empMap.set(i.user_id, {
          user_id: i.user_id,
          name: i.name,
          unit_name: i.unit_name
        })
      }
    })

    return Array.from(empMap.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [rawIssues, selectedUnit])

  const handleUnitChange = (unitVal) => {
    setSelectedUnit(unitVal)
    setSelectedEmployee('all')
  }

  // ── Filtered Raw Issues ─────────────────────────────────────────────────────
  const filteredIssues = useMemo(() => {
    return rawIssues.filter(item => {
      // Status filter
      if (statusFilter !== 'all' && item.excuseStatus !== statusFilter) return false
      // Unit filter
      if (selectedUnit !== 'all' && String(item.unit_id) !== String(selectedUnit)) return false
      // Employee filter
      if (selectedEmployee !== 'all' && String(item.user_id) !== String(selectedEmployee)) return false
      return true
    })
  }, [rawIssues, statusFilter, selectedUnit, selectedEmployee])

  // ── Grouped Employees ──────────────────────────────────────────────────────
  const groupedEmployees = useMemo(() => {
    const groupsMap = new Map()

    for (const item of filteredIssues) {
      if (!groupsMap.has(item.user_id)) {
        groupsMap.set(item.user_id, {
          user_id: item.user_id,
          name: item.name,
          email: item.email,
          unit_name: item.unit_name,
          role_name: item.role_name,
          photo: item.photo,
          items: [],
          unfiledCount: 0,
          pendingCount: 0,
          approvedCount: 0,
          rejectedCount: 0
        })
      }

      const group = groupsMap.get(item.user_id)
      group.items.push(item)
      if (item.excuseStatus === 'unfiled') group.unfiledCount++
      else if (item.excuseStatus === 'pending') group.pendingCount++
      else if (item.excuseStatus === 'approved') group.approvedCount++
      else if (item.excuseStatus === 'rejected') group.rejectedCount++
    }

    return Array.from(groupsMap.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [filteredIssues])

  // Automatically expand all users if total grouped count is small (e.g. <= 5)
  useEffect(() => {
    if (groupedEmployees.length > 0 && groupedEmployees.length <= 5) {
      setExpandedUsers(new Set(groupedEmployees.map(g => g.user_id)))
    }
  }, [groupedEmployees])

  const toggleExpandUser = (userId) => {
    setExpandedUsers(prev => {
      const next = new Set(prev)
      if (next.has(userId)) next.delete(userId)
      else next.add(userId)
      return next
    })
  }

  const handleExpandAll = () => {
    setExpandedUsers(new Set(groupedEmployees.map(g => g.user_id)))
  }

  const handleCollapseAll = () => {
    setExpandedUsers(new Set())
  }

  // ── Counters ───────────────────────────────────────────────────────────────
  const counts = useMemo(() => {
    const unfiled  = rawIssues.filter(i => i.excuseStatus === 'unfiled')
    const pending  = rawIssues.filter(i => i.excuseStatus === 'pending')
    const approved = rawIssues.filter(i => i.excuseStatus === 'approved')
    const rejected = rawIssues.filter(i => i.excuseStatus === 'rejected')

    const unfiledUserCount = new Set(unfiled.map(i => i.user_id)).size

    return {
      unfiled: unfiled.length,
      unfiledUsers: unfiledUserCount,
      pending: pending.length,
      approved: approved.length,
      rejected: rejected.length,
      total: rawIssues.length
    }
  }, [rawIssues])

  // ── Shared Minimalist UI Tokens ────────────────────────────────────────────
  const redTone     = getToneStyle('red', theme, isDark)
  const yellowTone  = getToneStyle('yellow', theme, isDark)
  const greenTone   = getToneStyle('green', theme, isDark)
  const blueTone    = getToneStyle('blue', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)

  const notifTone = notif.type === 'error'
    ? redTone
    : notif.type === 'warning'
      ? yellowTone
      : greenTone

  const filterControlStyle = {
    width: '100%',
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    fontSize: '13px',
    padding: '8px 12px',
    outline: 'none'
  }

  const statusTabs = [
    { id: 'all',      label: 'All Issues',       count: counts.total,    tone: 'neutral' },
    { id: 'unfiled',  label: 'Unfiled',          count: counts.unfiled,  tone: 'red' },
    { id: 'pending',  label: 'Pending Approval', count: counts.pending,  tone: 'yellow' },
    { id: 'approved', label: 'Approved',         count: counts.approved, tone: 'green' },
    { id: 'rejected', label: 'Rejected',         count: counts.rejected, tone: 'neutral' },
  ]

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="px-4 py-5 md:px-8 md:py-6 space-y-6" style={{ color: theme.textBody }}>

      {/* Toast Notification */}
      {notif.show && (
        <div
          className="fixed top-4 right-4 z-50 px-4 py-3 text-xs font-medium flex items-center gap-2 transition-all"
          style={{
            background: notifTone.bg,
            color: notifTone.text,
            border: `1px solid ${notifTone.border}`,
            borderRadius: '8px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
          }}
        >
          <FontAwesomeIcon
            icon={notif.type === 'error' ? faTimesCircle : notif.type === 'warning' ? faExclamationTriangle : faCheckCircle}
          />
          <span>{notif.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="pb-5 border-b" style={{ borderColor: theme.border }}>
        <p className="text-[11px] font-medium mb-1.5" style={{ color: theme.textSecondary }}>
          Attendance · HCM Audit &amp; HR Control
        </p>
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-md flex items-center justify-center border flex-shrink-0"
            style={{
              background: theme.subtleBg,
              borderColor: theme.border,
              color: theme.textPrimary
            }}
          >
            <FontAwesomeIcon icon={faShieldAlt} className="text-sm" />
          </div>
          <div>
            <h1
              className="text-xl font-semibold tracking-tight"
              style={{ color: theme.textPrimary, letterSpacing: '-0.02em', margin: 0 }}
            >
              HCM Form Checker
            </h1>
            <p className="text-xs mt-0.5" style={{ color: theme.textSecondary, margin: '2px 0 0 0' }}>
              Monitor employee attendance issues, excuse submissions, and L1/L2 approval progress.
            </p>
          </div>
        </div>
      </div>

      {/* Flat Filter Card */}
      <div
        className="border"
        style={{
          background: theme.cardBg,
          borderColor: theme.border,
          borderRadius: '8px',
          padding: '16px 20px'
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Monthly Picker Filter */}
          <div>
            <label
              className="flex items-center gap-1.5 text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              <FontAwesomeIcon icon={faCalendarAlt} />
              <span>Month</span>
            </label>
            <input
              type="month"
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
              style={filterControlStyle}
            />
          </div>

          {/* Unit Filter */}
          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Unit
            </label>
            <select
              value={selectedUnit}
              onChange={e => handleUnitChange(e.target.value)}
              className="cursor-pointer"
              style={filterControlStyle}
            >
              <option value="all">Semua Unit</option>
              {units.map(u => (
                <option key={u.unit_id} value={u.unit_id}>{u.unit_name}</option>
              ))}
            </select>
          </div>

          {/* Karyawan Filter */}
          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Karyawan
            </label>
            <select
              value={selectedEmployee}
              onChange={e => setSelectedEmployee(e.target.value)}
              className="cursor-pointer truncate"
              style={filterControlStyle}
            >
              <option value="all">Semua Karyawan</option>
              {employeeOptions.map(emp => (
                <option key={emp.user_id} value={emp.user_id}>
                  {emp.name} {selectedUnit === 'all' && emp.unit_name ? `(${emp.unit_name})` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Underline Status Filter Tabs (matching /data/pyp) */}
      <div
        className="flex flex-wrap items-center"
        style={{ borderBottom: `1px solid ${theme.border}`, gap: '24px' }}
      >
        {statusTabs.map(t => {
          const isActive = statusFilter === t.id
          const badgeTone = (t.count > 0 && t.tone !== 'neutral')
            ? getToneStyle(t.tone, theme, isDark)
            : neutralTone

          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusFilter(t.id)}
              style={{
                padding: '10px 0',
                fontSize: '13px',
                fontWeight: isActive ? 600 : 400,
                border: 'none',
                borderBottom: isActive ? `2px solid ${theme.textPrimary}` : '2px solid transparent',
                background: 'none',
                cursor: 'pointer',
                color: isActive ? theme.textPrimary : theme.textSecondary,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'color 0.15s ease, border-color 0.15s ease'
              }}
            >
              <span>{t.label}</span>
              <span
                className="rounded-full text-[10px] font-semibold px-2 py-0.5"
                style={{
                  background: badgeTone.bg,
                  color: badgeTone.text,
                  border: `1px solid ${badgeTone.border}`,
                  fontVariantNumeric: 'tabular-nums'
                }}
              >
                {t.count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Main Grouped Employee Accordion View */}
      <div className="space-y-3">

        {/* Table Top Controls & Expand/Collapse All */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs">
          <div style={{ color: theme.textSecondary }}>
            Showing{' '}
            <span className="font-semibold" style={{ color: theme.textPrimary }}>
              {groupedEmployees.length}
            </span>{' '}
            Employee(s) (
            <span className="font-semibold" style={{ color: theme.textPrimary }}>
              {filteredIssues.length}
            </span>{' '}
            Attendance Issues)
          </div>
          {groupedEmployees.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExpandAll}
                className="font-medium transition-opacity hover:opacity-80 active:scale-[0.98] cursor-pointer"
                style={{
                  border: `1px solid ${theme.border}`,
                  background: theme.cardBg,
                  color: theme.textPrimary,
                  borderRadius: '6px',
                  padding: '5px 12px',
                  fontSize: '12px'
                }}
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={handleCollapseAll}
                className="font-medium transition-opacity hover:opacity-80 active:scale-[0.98] cursor-pointer"
                style={{
                  border: `1px solid ${theme.border}`,
                  background: theme.cardBg,
                  color: theme.textPrimary,
                  borderRadius: '6px',
                  padding: '5px 12px',
                  fontSize: '12px'
                }}
              >
                Collapse All
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div
            className="text-center text-xs border"
            style={{
              background: theme.cardBg,
              borderColor: theme.border,
              borderRadius: '8px',
              padding: '48px 24px',
              color: theme.textSecondary
            }}
          >
            <FontAwesomeIcon
              icon={faSync}
              spin
              className="text-lg mb-2.5 block mx-auto"
              style={{ color: theme.textSecondary }}
            />
            Loading attendance issues and excuse forms...
          </div>
        ) : groupedEmployees.length === 0 ? (
          <div
            className="text-center space-y-2 border"
            style={{
              background: theme.cardBg,
              borderColor: theme.border,
              borderRadius: '8px',
              padding: '48px 24px'
            }}
          >
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center mx-auto mb-2 border"
              style={{
                background: greenTone.bg,
                color: greenTone.text,
                borderColor: greenTone.border
              }}
            >
              <FontAwesomeIcon icon={faCheckCircle} className="text-base" />
            </div>
            <h3 className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
              No Attendance Issues Found
            </h3>
            <p className="text-xs max-w-sm mx-auto" style={{ color: theme.textSecondary }}>
              {statusFilter === 'unfiled'
                ? 'Great news! All employees with attendance issues for this period have submitted their excuse forms.'
                : 'No attendance issues matching the selected filters.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {groupedEmployees.map((group) => {
              const isExpanded = expandedUsers.has(group.user_id)

              return (
                <div
                  key={group.user_id}
                  className="border overflow-hidden transition-colors"
                  style={{
                    background: theme.cardBg,
                    borderColor: theme.border,
                    borderRadius: '8px'
                  }}
                >

                  {/* Employee Card Header (Click to Expand / Collapse) */}
                  <div
                    onClick={() => toggleExpandUser(group.user_id)}
                    onMouseEnter={(e) => { e.currentTarget.style.background = theme.subtleBg }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
                    className="flex flex-col md:flex-row md:items-center justify-between gap-3 cursor-pointer transition-colors"
                    style={{ padding: '14px 18px' }}
                  >

                    {/* Left: User Info & Expand Icon */}
                    <div className="flex items-center gap-3">
                      <div className="w-5 text-center flex-shrink-0" style={{ color: theme.textSecondary }}>
                        <FontAwesomeIcon icon={isExpanded ? faChevronDown : faChevronRight} className="text-xs" />
                      </div>

                      {group.photo ? (
                        <img
                          src={group.photo}
                          alt={group.name}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover flex-shrink-0"
                          style={{ border: `1px solid ${theme.border}` }}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none'
                            if (e.currentTarget.nextSibling) {
                              e.currentTarget.nextSibling.style.display = 'flex'
                            }
                          }}
                        />
                      ) : null}
                      <div
                        className="w-9 h-9 rounded-full items-center justify-center text-xs font-semibold flex-shrink-0"
                        style={{
                          display: group.photo ? 'none' : 'flex',
                          background: theme.subtleBg,
                          color: theme.textSecondary,
                          border: `1px solid ${theme.border}`
                        }}
                      >
                        <FontAwesomeIcon icon={faUser} />
                      </div>

                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-sm" style={{ color: theme.textPrimary, margin: 0 }}>
                            {group.name}
                          </h3>
                          <span
                            className="rounded-full text-[10px] font-medium uppercase px-2 py-0.5"
                            style={{
                              background: theme.subtleBg,
                              color: theme.textSecondary,
                              border: `1px solid ${theme.border}`,
                              letterSpacing: '0.04em'
                            }}
                          >
                            {group.unit_name || '—'}
                          </span>
                        </div>
                        <div className="text-xs flex items-center gap-2 mt-0.5 flex-wrap" style={{ color: theme.textSecondary }}>
                          <span>{group.email}</span>
                          <span>•</span>
                          <span>{group.role_name || '—'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Summary Counter Badges */}
                    <div className="flex items-center gap-3 ml-8 md:ml-0" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          style={{
                            borderRadius: '9999px',
                            fontSize: '10px',
                            fontWeight: 600,
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                            padding: '3px 9px',
                            background: neutralTone.bg,
                            color: theme.textPrimary,
                            border: `1px solid ${neutralTone.border}`
                          }}
                        >
                          {group.items.length} {group.items.length === 1 ? 'Issue' : 'Issues'}
                        </span>

                        {group.unfiledCount > 0 && (
                          <span
                            style={{
                              borderRadius: '9999px',
                              fontSize: '10px',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '3px 9px',
                              background: redTone.bg,
                              color: redTone.text,
                              border: `1px solid ${redTone.border}`
                            }}
                          >
                            {group.unfiledCount} Unfiled
                          </span>
                        )}

                        {group.pendingCount > 0 && (
                          <span
                            style={{
                              borderRadius: '9999px',
                              fontSize: '10px',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '3px 9px',
                              background: yellowTone.bg,
                              color: yellowTone.text,
                              border: `1px solid ${yellowTone.border}`
                            }}
                          >
                            {group.pendingCount} Pending
                          </span>
                        )}

                        {group.approvedCount > 0 && (
                          <span
                            style={{
                              borderRadius: '9999px',
                              fontSize: '10px',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '3px 9px',
                              background: greenTone.bg,
                              color: greenTone.text,
                              border: `1px solid ${greenTone.border}`
                            }}
                          >
                            {group.approvedCount} Approved
                          </span>
                        )}

                        {group.rejectedCount > 0 && (
                          <span
                            style={{
                              borderRadius: '9999px',
                              fontSize: '10px',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '3px 9px',
                              background: neutralTone.bg,
                              color: neutralTone.text,
                              border: `1px solid ${neutralTone.border}`
                            }}
                          >
                            {group.rejectedCount} Rejected
                          </span>
                        )}
                      </div>
                    </div>

                  </div>

                  {/* Expandable Sub-Table of Attendance Issues */}
                  {isExpanded && (
                    <div
                      className="overflow-x-auto"
                      style={{
                        borderTop: `1px solid ${theme.border}`,
                        background: theme.cardBg
                      }}
                    >
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr
                            className="uppercase tracking-wider text-[10px]"
                            style={{
                              background: theme.subtleBg,
                              color: theme.textSecondary,
                              borderBottom: `1px solid ${theme.border}`
                            }}
                          >
                            <th className="p-3 pl-12 font-semibold">Date</th>
                            <th className="p-3 font-semibold">Scan Times</th>
                            <th className="p-3 font-semibold">Attendance Issues</th>
                            <th className="p-3 font-semibold">Excuse Form &amp; Approval Status</th>
                            <th className="p-3 pr-5 font-semibold text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((item, idx) => {
                            return (
                              <tr
                                key={item.key}
                                className="transition-colors"
                                style={{
                                  background: theme.cardBg,
                                  borderBottom: idx < group.items.length - 1 ? `1px solid ${theme.border}` : 'none'
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = theme.cardBgAlt }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = theme.cardBg }}
                              >

                                {/* Date */}
                                <td
                                  className="p-3 pl-12 font-mono font-medium whitespace-nowrap"
                                  style={{ color: theme.textPrimary }}
                                >
                                  {item.date}
                                </td>

                                {/* Scan Times */}
                                <td className="p-3 whitespace-nowrap text-[11px]" style={{ color: theme.textSecondary }}>
                                  <div>
                                    CI:{' '}
                                    <span className="font-mono font-medium" style={{ color: theme.textPrimary }}>
                                      {item.checkIn || '—'}
                                    </span>
                                  </div>
                                  <div>
                                    CO:{' '}
                                    <span className="font-mono font-medium" style={{ color: theme.textPrimary }}>
                                      {item.checkOut || '—'}
                                    </span>
                                  </div>
                                </td>

                                {/* Issues */}
                                <td className="p-3">
                                  <div className="flex flex-wrap gap-1.5">
                                    {item.issueTypes.map(t => {
                                      const meta = getIssueMeta(t, theme, isDark)
                                      let extraInfo = ''
                                      if (t === 'late' && (item.lateSecs || item.lateMins)) extraInfo = ` (${fmtDuration(item.lateSecs, item.lateMins)})`
                                      if (t === 'leave_early' && (item.earlySecs || item.earlyMins)) extraInfo = ` (${fmtDuration(item.earlySecs, item.earlyMins)})`
                                      return (
                                        <span
                                          key={t}
                                          className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-full border"
                                          style={{
                                            background: meta.bg,
                                            color: meta.text,
                                            borderColor: meta.border
                                          }}
                                        >
                                          {meta.name}{extraInfo}
                                        </span>
                                      )
                                    })}
                                  </div>
                                </td>

                                {/* Excuse Form & Approval Progress */}
                                <td className="p-3">
                                  {item.excuseStatus === 'unfiled' ? (
                                    <span
                                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-full border"
                                      style={{
                                        background: redTone.bg,
                                        color: redTone.text,
                                        borderColor: redTone.border
                                      }}
                                    >
                                      <FontAwesomeIcon icon={faExclamationTriangle} className="text-[10px]" />
                                      Belum Mengajukan (Unfiled)
                                    </span>
                                  ) : (
                                    <div className="space-y-1.5 min-w-[220px]">
                                      {/* Category / Reason Label */}
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-semibold text-xs" style={{ color: theme.textPrimary }}>
                                          {CATEGORY_LABEL[item.excuse?.category] || item.excuse?.category || 'Form Submitted'}
                                        </span>
                                        {item.excuse?.other_reason && (
                                          <span
                                            className="text-[11px] italic max-w-xs truncate"
                                            style={{ color: theme.textSecondary }}
                                            title={item.excuse.other_reason}
                                          >
                                            ({item.excuse.other_reason})
                                          </span>
                                        )}
                                      </div>

                                      {/* Attachment File Link (If uploaded by employee) */}
                                      {item.excuse?.attachment_url && (
                                        <div className="pt-0.5">
                                          <a
                                            href={item.excuse.attachment_url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border hover:underline transition-opacity hover:opacity-85"
                                            style={{
                                              background: blueTone.bg,
                                              color: blueTone.text,
                                              borderColor: blueTone.border
                                            }}
                                            title="Click to view/download uploaded attachment"
                                          >
                                            <FontAwesomeIcon icon={faPaperclip} className="text-[10px]" />
                                            Attachment File <FontAwesomeIcon icon={faExternalLinkAlt} className="text-[9px]" />
                                          </a>
                                        </div>
                                      )}

                                      {/* Approver 1 (L1) Status */}
                                      {item.excuse?.approver1 ? (
                                        <div className="flex items-center gap-1.5 text-[11px]">
                                          <span className="font-semibold w-6" style={{ color: theme.textSecondary }}>L1:</span>
                                          {item.excuse.approver1_action === 'approved' || item.excuse.status === 'approved_1' || item.excuse.status === 'approved' ? (
                                            <span className="font-medium flex items-center gap-1" style={{ color: theme.greenText }}>
                                              <FontAwesomeIcon icon={faCheckCircle} className="text-xs" />
                                              {getApproverName(item.excuse.approver1)} (Approved)
                                            </span>
                                          ) : item.excuse.approver1_action === 'rejected' || item.excuse.status === 'rejected' ? (
                                            <span className="font-medium flex items-center gap-1" style={{ color: theme.redText }}>
                                              <FontAwesomeIcon icon={faTimesCircle} className="text-xs" />
                                              {getApproverName(item.excuse.approver1)} (Rejected)
                                            </span>
                                          ) : (
                                            <span className="font-medium flex items-center gap-1" style={{ color: theme.yellowText }}>
                                              <FontAwesomeIcon icon={faClock} className="text-xs" />
                                              {getApproverName(item.excuse.approver1)} (Pending)
                                            </span>
                                          )}
                                        </div>
                                      ) : null}

                                      {/* Approver 2 (L2) Status */}
                                      {item.excuse?.approver2 ? (
                                        <div className="flex items-center gap-1.5 text-[11px]">
                                          <span className="font-semibold w-6" style={{ color: theme.textSecondary }}>L2:</span>
                                          {item.excuse.approver2_action === 'approved' || item.excuse.status === 'approved' ? (
                                            <span className="font-medium flex items-center gap-1" style={{ color: theme.greenText }}>
                                              <FontAwesomeIcon icon={faCheckCircle} className="text-xs" />
                                              {getApproverName(item.excuse.approver2)} (Approved)
                                            </span>
                                          ) : item.excuse.approver2_action === 'rejected' ? (
                                            <span className="font-medium flex items-center gap-1" style={{ color: theme.redText }}>
                                              <FontAwesomeIcon icon={faTimesCircle} className="text-xs" />
                                              {getApproverName(item.excuse.approver2)} (Rejected)
                                            </span>
                                          ) : (
                                            <span className="font-medium flex items-center gap-1" style={{ color: theme.yellowText }}>
                                              <FontAwesomeIcon icon={faClock} className="text-xs" />
                                              {getApproverName(item.excuse.approver2)} (Pending)
                                            </span>
                                          )}
                                        </div>
                                      ) : null}
                                    </div>
                                  )}
                                </td>

                                {/* Status Column */}
                                <td className="p-3 pr-5 text-right whitespace-nowrap">
                                  {item.excuseStatus === 'unfiled' ? (
                                    <span
                                      className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full border"
                                      style={{
                                        background: redTone.bg,
                                        color: redTone.text,
                                        borderColor: redTone.border
                                      }}
                                    >
                                      <FontAwesomeIcon icon={faExclamationTriangle} /> Unfiled
                                    </span>
                                  ) : item.excuseStatus === 'pending' ? (
                                    <span
                                      className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full border"
                                      style={{
                                        background: yellowTone.bg,
                                        color: yellowTone.text,
                                        borderColor: yellowTone.border
                                      }}
                                    >
                                      <FontAwesomeIcon icon={faClock} /> Pending Approval
                                    </span>
                                  ) : item.excuseStatus === 'approved' ? (
                                    <span
                                      className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full border"
                                      style={{
                                        background: greenTone.bg,
                                        color: greenTone.text,
                                        borderColor: greenTone.border
                                      }}
                                    >
                                      <FontAwesomeIcon icon={faCheckCircle} /> Completed
                                    </span>
                                  ) : (
                                    <span
                                      className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full border"
                                      style={{
                                        background: redTone.bg,
                                        color: redTone.text,
                                        borderColor: redTone.border
                                      }}
                                    >
                                      <FontAwesomeIcon icon={faTimesCircle} /> Rejected
                                    </span>
                                  )}
                                </td>

                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                </div>
              )
            })}
          </div>
        )}

      </div>

    </div>
  )
}
