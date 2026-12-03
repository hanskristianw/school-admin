'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from '@/lib/theme'
import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faBroom,
  faCalendarAlt,
  faSearch,
  faEye,
  faCheckCircle,
  faClock,
  faRotateRight,
  faBuilding,
  faUser,
  faExclamationTriangle,
  faChevronLeft,
  faChevronRight,
  faSlidersH,
  faCheck,
  faCopy,
  faQrcode,
  faList,
  faThLarge,
  faCheckDouble,
  faExternalLinkAlt,
  faUsersCog,
  faSave,
  faPrint,
  faDownload,
  faFilePdf,
  faSpinner,
  faCalendarWeek,
  faUserCheck,
  faUserTimes,
  faExclamationCircle,
  faInfoCircle
} from '@fortawesome/free-solid-svg-icons'
import {
  DEFAULT_GENERAL_REPORT_URL,
  generateGeneralReporterPDF,
  getGeneralReportQrDataUrl
} from '@/app/data/room/lib/roomPdfGenerator'
import { GeneralReporterStickerCard } from '@/app/data/room/page'
import { fetchAllRows } from '@/lib/utils'

const SQL_MIGRATION_TEXT = `-- Jalankan di Supabase SQL Editor untuk tabel relasi Many-to-Many & QR General
CREATE TABLE IF NOT EXISTS public.vendor_cleaner_rooms (
    id BIGSERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES public.room(room_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_vendor_cleaner_room UNIQUE (user_id, room_id)
);

ALTER TABLE public.room_facility_reports
    ALTER COLUMN room_id DROP NOT NULL,
    ALTER COLUMN reporter_name DROP NOT NULL,
    ALTER COLUMN reporter_name SET DEFAULT 'Anonim';`

const CUSTOM_AREA_SQL_TEXT = `-- Jalankan di Supabase SQL Editor untuk mendukung Area / Ruangan Tambahan (Lain-lain)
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
    ON public.vendor_room_checklists (vendor_user_id, check_date);`

const RELIEVER_SQL_TEXT = `-- Jalankan di Supabase SQL Editor untuk mendukung Petugas Reliever & Gantikan Tugas
ALTER TABLE public.vendor_room_checklists
    ADD COLUMN IF NOT EXISTS is_reliever BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS covered_for_user_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS covered_for_name VARCHAR(150);

CREATE INDEX IF NOT EXISTS idx_vendor_checklist_covered_date
    ON public.vendor_room_checklists (covered_for_user_id, check_date);

CREATE INDEX IF NOT EXISTS idx_vendor_checklist_reliever_date
    ON public.vendor_room_checklists (is_reliever, check_date);`

function isChecklistReliever(chk) {
  if (!chk) return false
  return Boolean(chk.is_reliever) || /\(reliever\)/i.test(chk.vendor_worker_name || '')
}

function isChecklistCoverage(chk) {
  if (!chk) return false
  return Boolean(chk.covered_for_user_id || chk.covered_for_name)
}

function doesChecklistMatchCleaner(chk, cleaner) {
  if (!chk || !cleaner) return false
  if (isChecklistReliever(chk)) return false
  if (chk.vendor_user_id && Number(chk.vendor_user_id) === Number(cleaner.user_id)) return true
  const workerName = (chk.vendor_worker_name || '').trim().toLowerCase()
  const cleanerName = (cleaner.full_name || '').trim().toLowerCase()
  return Boolean(workerName && cleanerName && workerName === cleanerName)
}

function getWibDate(date = new Date()) {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000)
  return wib.toISOString().slice(0, 10)
}

function formatWibTime(dateStr) {
  if (!dateStr) return '-'
  try {
    const d = new Date(dateStr)
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB'
  } catch {
    return dateStr
  }
}

function calculateDuration(startStr, endStr) {
  if (!startStr || !endStr) return null
  try {
    const s = new Date(startStr).getTime()
    const e = new Date(endStr).getTime()
    const diffMin = Math.round((e - s) / (1000 * 60))
    if (diffMin < 1) return '< 1 mnt'
    if (diffMin >= 60) {
      const h = Math.floor(diffMin / 60)
      const m = diffMin % 60
      return `${h}j ${m}m`
    }
    return `${diffMin} menit`
  } catch {
    return null
  }
}

function getWeekBounds(dateStr) {
  if (!dateStr) return { startDate: '', endDate: '', days: [] }
  const [y, m, d] = dateStr.split('-').map(Number)
  const curr = new Date(y, m - 1, d)
  const dayOfWeek = curr.getDay() // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const distanceToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
  const monday = new Date(curr)
  monday.setDate(curr.getDate() + distanceToMonday)

  const todayStr = getWibDate()
  const days = []
  for (let i = 0; i < 7; i++) {
    const dt = new Date(monday)
    dt.setDate(monday.getDate() + i)
    const yr = dt.getFullYear()
    const mo = String(dt.getMonth() + 1).padStart(2, '0')
    const da = String(dt.getDate()).padStart(2, '0')
    const iso = `${yr}-${mo}-${da}`
    days.push({
      dateStr: iso,
      dayIndex: dt.getDay(),
      dayName: ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][dt.getDay()],
      dayShort: ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][dt.getDay()],
      formatted: dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
      isToday: iso === todayStr,
      isSelected: iso === dateStr
    })
  }
  return {
    startDate: days[0].dateStr,
    endDate: days[6].dateStr,
    days
  }
}

export default function VendorChecklistDashboardPage() {
  const router = useRouter()
  const { isDark } = useTheme()

  // Clean design tokens matching /data/court-rental & /data/pyp
  const pageBg = isDark ? '#09090B' : '#FBFBFA'
  const cardBg = isDark ? '#18181B' : '#FFFFFF'
  const borderColor = isDark ? '#27272A' : '#EAEAEA'
  const textPrimary = isDark ? '#F4F4F5' : '#111111'
  const textSecondary = isDark ? '#A1A1AA' : '#787774'

  // State
  const [selectedDate, setSelectedDate] = useState(() => getWibDate())
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [tableExists, setTableExists] = useState(true)
  const [rooms, setRooms] = useState([])
  const [checklists, setChecklists] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [cleanerFilter, setCleanerFilter] = useState('all')
  const [activeTab, setActiveTab] = useState('all') // 'all' | 'pending_review' | 'in_progress' | 'revision' | 'approved' | 'not_started'
  const [viewMode, setViewMode] = useState('weekly') // 'weekly' (default) | 'table' | 'grid'
  const [cleanerDayModal, setCleanerDayModal] = useState(null) // { cleaner, day } modal detail popup

  // Main Tab Navigation: 'checklists' | 'complaints'
  const [mainTab, setMainTab] = useState('checklists')
  const [checklistSubTab, setChecklistSubTab] = useState('matrix') // 'matrix' | 'custom_areas'
  const [customAreaSchemaReady, setCustomAreaSchemaReady] = useState(true)
  const [copiedCustomSql, setCopiedCustomSql] = useState(false)
  const [relieverSchemaReady, setRelieverSchemaReady] = useState(true)
  const [copiedRelieverSql, setCopiedRelieverSql] = useState(false)

  // Room -> Cleaners Assignment state (1 ruangan bisa 1 atau lebih cleaner)
  const [cleaners, setCleaners] = useState([])
  const [assignmentsMap, setAssignmentsMap] = useState({})
  const [roomCleanersMap, setRoomCleanersMap] = useState({})
  const [assignmentsLoading, setAssignmentsLoading] = useState(false)
  const [savingRoomId, setSavingRoomId] = useState(null)
  const [editingRoomModal, setEditingRoomModal] = useState(null) // room item object
  const [draftRoomCleaners, setDraftRoomCleaners] = useState([]) // array of user_ids
  const [cleanerModalSearch, setCleanerModalSearch] = useState('')
  const [manageAssignmentsModalOpen, setManageAssignmentsModalOpen] = useState(false)
  const [assignmentSearch, setAssignmentSearch] = useState('')
  const [assignmentCleanerFilter, setAssignmentCleanerFilter] = useState('all')

  // General QR Modal state
  const [generalQrModalOpen, setGeneralQrModalOpen] = useState(false)
  const [generalQrDataUrl, setGeneralQrDataUrl] = useState('')
  const [targetReportUrl, setTargetReportUrl] = useState(DEFAULT_GENERAL_REPORT_URL)
  const [printCopies, setPrintCopies] = useState(1)
  const [copiedQrUrl, setCopiedQrUrl] = useState(false)
  const [generatingPdf, setGeneratingPdf] = useState(false)

  // Facility Complaints state
  const [complaints, setComplaints] = useState([])
  const [complaintsLoading, setComplaintsLoading] = useState(false)
  const [complaintFilter, setComplaintFilter] = useState('all') // 'all' | 'pending' | 'in_progress' | 'resolved'
  const [complaintSearch, setComplaintSearch] = useState('')
  const [selectedComplaint, setSelectedComplaint] = useState(null)
  const [complaintModalOpen, setComplaintModalOpen] = useState(false)
  const [complaintActionLoading, setComplaintActionLoading] = useState(false)
  const [supervisorNoteInput, setSupervisorNoteInput] = useState('')

  // User auth state
  const [currentUser, setCurrentUser] = useState(null)
  const [supervisorRoleIds, setSupervisorRoleIds] = useState([1, 11, 16])
  const [isSupervisor, setIsSupervisor] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)

  // Inspection modal
  const [inspectionModalOpen, setInspectionModalOpen] = useState(false)
  const [activeItem, setActiveItem] = useState(null)
  const [reviewNoteInput, setReviewNoteInput] = useState('')
  const [reviewActionLoading, setReviewActionLoading] = useState(false)
  const [zoomImage, setZoomImage] = useState(null)
  const [photoLoadErrors, setPhotoLoadErrors] = useState({})
  const [photoRetryKey, setPhotoRetryKey] = useState(0)

  const handleRetryPhoto = (photoKey) => {
    setPhotoLoadErrors(prev => ({ ...prev, [photoKey]: false }))
    setPhotoRetryKey(prev => prev + 1)
  }

  // Roles modal
  const [rolesModalOpen, setRolesModalOpen] = useState(false)
  const [allRoles, setAllRoles] = useState([])
  const [selectedRoleIds, setSelectedRoleIds] = useState([])
  const [savingRoles, setSavingRoles] = useState(false)
  const [copiedSql, setCopiedSql] = useState(false)

  // 1. Auth & Supervisor permissions check
  useEffect(() => {
    const krId = typeof window !== 'undefined' ? localStorage.getItem('kr_id') : null
    if (!krId) {
      router.replace('/login')
      return
    }

    try {
      const userRaw = localStorage.getItem('user_data')
      if (userRaw) {
        const u = JSON.parse(userRaw)
        setCurrentUser(u)
        const userAdmin = Boolean(u.isAdmin || u.roleID === 1 || u.roleID === 16)
        setIsAdmin(userAdmin)
      }
    } catch (e) {
      console.warn('Failed parsing user_data', e)
    }

    fetchSupervisorRoles()
  }, [router])

  useEffect(() => {
    if (!targetReportUrl) return
    getGeneralReportQrDataUrl(targetReportUrl).then(setGeneralQrDataUrl).catch(() => {})
  }, [targetReportUrl])

  const fetchSupervisorRoles = async () => {
    try {
      const res = await fetch('/api/vendor-checklist/supervisor-roles')
      const json = await res.json()
      if (json.success) {
        setSupervisorRoleIds(json.supervisor_role_ids || [1, 11, 16])
        setAllRoles(json.all_roles || [])
        setSelectedRoleIds(json.supervisor_role_ids || [1, 11, 16])
      }
    } catch (e) {
      console.warn('Error fetching supervisor roles:', e)
    }
  }

  useEffect(() => {
    if (currentUser) {
      const userRoleId = currentUser.roleID
      const userAdmin = Boolean(currentUser.isAdmin || userRoleId === 1 || userRoleId === 16)
      const allowed = userAdmin || supervisorRoleIds.includes(userRoleId)
      setIsSupervisor(allowed)
    }
  }, [currentUser, supervisorRoleIds])

  // Fetch Cleaner Room Assignments (Many-to-Many)
  const fetchAssignments = useCallback(async () => {
    setAssignmentsLoading(true)
    try {
      const res = await fetch('/api/vendor-checklist/assignments')
      const json = await res.json()
      if (json.success) {
        setCleaners(json.cleaners || [])
        setAssignmentsMap(json.assignments_map || {})
        setRoomCleanersMap(json.room_cleaners_map || {})
      }
    } catch (e) {
      console.warn('Error fetching cleaner assignments:', e)
    } finally {
      setAssignmentsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAssignments()
  }, [fetchAssignments])

  // 2. Fetch data (rooms & checklists for selectedDate)
  const fetchData = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true)
    else setRefreshing(true)

    try {
      const { createClient } = await import('@supabase/supabase-js')
      const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      )

      const roomList = await fetchAllRows((from, to) =>
        supabase
          .from('room')
          .select('*')
          .order('room_name', { ascending: true })
          .range(from, to)
      )
      setRooms(roomList || [])

      const currentBounds = getWeekBounds(selectedDate)

      let checklistList = []
      try {
        checklistList = await fetchAllRows((from, to) =>
          supabase
            .from('vendor_room_checklists')
            .select('*')
            .gte('check_date', currentBounds.startDate)
            .lte('check_date', currentBounds.endDate)
            .order('id', { ascending: true })
            .range(from, to)
        )
      } catch (checkErr) {
        if (checkErr.code === '42P01' || checkErr.message?.includes('does not exist')) {
          setTableExists(false)
          setChecklists([])
          return
        }
        throw checkErr
      }

      setTableExists(true)
      setChecklists(checklistList || [])

      const { error: schemaProbeErr } = await supabase
        .from('vendor_room_checklists')
        .select('custom_area_name')
        .limit(1)
      if (schemaProbeErr && (schemaProbeErr.code === '42703' || schemaProbeErr.message?.includes('custom_area_name'))) {
        setCustomAreaSchemaReady(false)
      } else {
        setCustomAreaSchemaReady(true)
      }

      const { error: relProbeErr } = await supabase
        .from('vendor_room_checklists')
        .select('is_reliever, covered_for_name')
        .limit(1)
      if (relProbeErr && (relProbeErr.code === '42703' || relProbeErr.message?.includes('is_reliever'))) {
        setRelieverSchemaReady(false)
      } else {
        setRelieverSchemaReady(true)
      }
    } catch (err) {
      console.error('[Vendor Checklist Dashboard] Fetch error:', err)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [selectedDate])

  useEffect(() => {
    fetchData(true)
  }, [fetchData])

  const fetchComplaints = useCallback(async () => {
    setComplaintsLoading(true)
    try {
      const res = await fetch('/api/vendor-checklist/facility-reports')
      const json = await res.json()
      if (json.success && Array.isArray(json.reports)) {
        setComplaints(json.reports)
      }
    } catch (e) {
      console.warn('Error fetching facility complaints:', e)
    } finally {
      setComplaintsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchComplaints()
  }, [fetchComplaints])

  const unresolvedComplaintsCount = useMemo(() => {
    return complaints.filter(c => c.status !== 'resolved').length
  }, [complaints])

  const complaintStats = useMemo(() => {
    const total = complaints.length
    let pending = 0
    let inProgress = 0
    let resolved = 0
    complaints.forEach(c => {
      if (c.status === 'pending') pending++
      else if (c.status === 'in_progress') inProgress++
      else if (c.status === 'resolved') resolved++
    })
    return { total, pending, inProgress, resolved }
  }, [complaints])

  const filteredComplaints = useMemo(() => {
    return complaints.filter(c => {
      if (complaintFilter !== 'all' && c.status !== complaintFilter) return false
      if (complaintSearch.trim()) {
        const q = complaintSearch.toLowerCase()
        const roomMatch = (c.room_name || '').toLowerCase().includes(q)
        const reporterMatch = (c.reporter_name || '').toLowerCase().includes(q)
        const descMatch = (c.issue_description || '').toLowerCase().includes(q)
        const workerMatch = (c.resolved_by_name || '').toLowerCase().includes(q)
        if (!roomMatch && !reporterMatch && !descMatch && !workerMatch) return false
      }
      return true
    })
  }, [complaints, complaintFilter, complaintSearch])

  const handleUpdateComplaintStatus = async (reportId, newStatus, notes) => {
    setComplaintActionLoading(true)
    try {
      const res = await fetch('/api/vendor-checklist/facility-reports', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: reportId,
          status: newStatus,
          resolution_notes: notes !== undefined ? notes : undefined
        })
      })
      const json = await res.json()
      if (json.success) {
        setComplaintModalOpen(false)
        fetchComplaints()
      } else {
        alert(json.message || 'Gagal memperbarui status komplain')
      }
    } catch (e) {
      alert('Terjadi kesalahan koneksi')
    } finally {
      setComplaintActionLoading(false)
    }
  }

  // Open Room -> Cleaners Assignment Modal (misal Computer Lab -> atur siapa saja yang membersihkan)
  const openEditRoomCleaners = (roomItem) => {
    const currentCleaners = roomCleanersMap[roomItem.room_id] || []
    setEditingRoomModal(roomItem)
    setDraftRoomCleaners(currentCleaners.map(c => Number(c.user_id)))
    setCleanerModalSearch('')
  }

  const toggleDraftCleaner = (userId) => {
    const numId = Number(userId)
    setDraftRoomCleaners(prev =>
      prev.includes(numId) ? prev.filter(id => id !== numId) : [...prev, numId]
    )
  }

  const handleSaveRoomCleaners = async () => {
    if (!editingRoomModal) return
    setSavingRoomId(editingRoomModal.room_id)
    try {
      const res = await fetch('/api/vendor-checklist/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room_id: editingRoomModal.room_id,
          user_ids: draftRoomCleaners
        })
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.message || 'Gagal menyimpan petugas ruangan')
      setEditingRoomModal(null)
      await fetchAssignments()
    } catch (err) {
      alert('Gagal menyimpan petugas ruangan: ' + err.message)
    } finally {
      setSavingRoomId(null)
    }
  }

  // 3. Combine Rooms, Assigned Cleaners, and Checklist data for selectedDate
  const mergedItems = useMemo(() => {
    const checklistMap = new Map()
    checklists
      .filter(c => c.check_date === selectedDate)
      .forEach(c => checklistMap.set(c.room_id, c))

    return rooms.map(room => {
      const check = checklistMap.get(room.room_id)
      const assignedCleaners = roomCleanersMap[room.room_id] || []
      return {
        room_id: room.room_id,
        room_name: room.room_name,
        qr_code_token: room.qr_code_token,
        is_active: room.is_active !== false,
        assigned_cleaners: assignedCleaners,
        checklist: check || null,
        status: check ? check.status : 'not_started'
      }
    })
  }, [rooms, checklists, selectedDate, roomCleanersMap])

  // Unassigned active rooms
  const unassignedRooms = useMemo(() => {
    return mergedItems.filter(item => item.is_active && (!item.assigned_cleaners || item.assigned_cleaners.length === 0))
  }, [mergedItems])

  // Filtered rooms for Manage Assignments modal
  const filteredAssignmentRooms = useMemo(() => {
    return rooms.filter(rm => {
      if (assignmentCleanerFilter !== 'all') {
        if (assignmentCleanerFilter === 'unassigned') {
          const cleanersForRoom = roomCleanersMap[rm.room_id] || []
          if (cleanersForRoom.length > 0) return false
        } else {
          const targetId = Number(assignmentCleanerFilter)
          const cleanersForRoom = roomCleanersMap[rm.room_id] || []
          if (!cleanersForRoom.some(c => Number(c.user_id) === targetId)) return false
        }
      }

      if (assignmentSearch.trim()) {
        const q = assignmentSearch.toLowerCase()
        const roomMatch = rm.room_name.toLowerCase().includes(q)
        const cleanerMatch = (roomCleanersMap[rm.room_id] || []).some(c => c.full_name.toLowerCase().includes(q))
        if (!roomMatch && !cleanerMatch) return false
      }

      return true
    })
  }, [rooms, roomCleanersMap, assignmentCleanerFilter, assignmentSearch])

  // 4. Statistics Calculation
  const stats = useMemo(() => {
    const total = mergedItems.length
    let notStarted = 0
    let inProgress = 0
    let pendingReview = 0
    let approved = 0
    let revision = 0
    let rejected = 0

    mergedItems.forEach(item => {
      if (item.status === 'not_started') notStarted++
      else if (item.status === 'in_progress') inProgress++
      else if (item.status === 'pending_review') pendingReview++
      else if (item.status === 'approved') approved++
      else if (item.status === 'revision') revision++
      else if (item.status === 'rejected') rejected++
    })

    return { total, notStarted, inProgress, pendingReview, approved, revision, rejected }
  }, [mergedItems])

  // 5. Filtered items
  const filteredItems = useMemo(() => {
    return mergedItems.filter(item => {
      if (activeTab !== 'all') {
        if (item.status !== activeTab) return false
      }

      if (cleanerFilter !== 'all') {
        if (cleanerFilter === 'unassigned') {
          if (item.assigned_cleaners && item.assigned_cleaners.length > 0) return false
        } else {
          const targetUserId = Number(cleanerFilter)
          const isAssigned = (item.assigned_cleaners || []).some(c => Number(c.user_id) === targetUserId)
          if (!isAssigned) return false
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const roomMatch = item.room_name.toLowerCase().includes(q)
        const workerMatch = item.checklist?.vendor_worker_name?.toLowerCase().includes(q)
        const assignedMatch = (item.assigned_cleaners || []).some(c => (c.full_name || '').toLowerCase().includes(q))
        if (!roomMatch && !workerMatch && !assignedMatch) return false
      }

      return true
    })
  }, [mergedItems, activeTab, cleanerFilter, searchQuery])

  // 6. Weekly Matrix Calculation (Cleaner Rows x Weekday Columns)
  const weekBounds = useMemo(() => getWeekBounds(selectedDate), [selectedDate])

  const weeklyCustomItems = useMemo(() => {
    return checklists
      .filter(chk => !chk.room_id)
      .filter(chk => {
        if (cleanerFilter !== 'all' && cleanerFilter !== 'unassigned') {
          const target = cleaners.find(c => Number(c.user_id) === Number(cleanerFilter))
          if (target && !doesChecklistMatchCleaner(chk, target)) return false
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase()
          const areaMatch = (chk.custom_area_name || '').toLowerCase().includes(q)
          const workerMatch = (chk.vendor_worker_name || '').toLowerCase().includes(q)
          const notesMatch = (chk.notes || '').toLowerCase().includes(q)
          if (!areaMatch && !workerMatch && !notesMatch) return false
        }
        return true
      })
      .sort((a, b) => {
        if (a.check_date !== b.check_date) return b.check_date.localeCompare(a.check_date)
        return Number(b.id) - Number(a.id)
      })
      .map(chk => ({
        key: `custom_${chk.id}`,
        room_id: null,
        is_custom: true,
        room_name: chk.custom_area_name || 'Area Tambahan',
        qr_code_token: null,
        assigned_cleaners: [],
        checklist: chk,
        status: chk.status || 'pending_review'
      }))
  }, [checklists, cleanerFilter, cleaners, searchQuery])

  const weeklyMatrixData = useMemo(() => {
    const customChecklistsInWeek = checklists.filter(chk => !chk.room_id)
    let targetCleaners = cleaners.filter(c =>
      (assignmentsMap[String(c.user_id)] || []).length > 0 ||
      customChecklistsInWeek.some(chk => doesChecklistMatchCleaner(chk, c))
    )
    if (cleanerFilter !== 'all' && cleanerFilter !== 'unassigned') {
      const targetId = Number(cleanerFilter)
      targetCleaners = targetCleaners.filter(c => Number(c.user_id) === targetId)
    }

    const roomMap = new Map(rooms.map(r => [r.room_id, r]))
    const todayStr = getWibDate()

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      targetCleaners = targetCleaners.filter(c => {
        const cleanerMatch = (c.full_name || '').toLowerCase().includes(q)
        const assignedIds = assignmentsMap[String(c.user_id)] || []
        const roomMatch = assignedIds.some(rId => {
          const rm = roomMap.get(rId)
          return rm && rm.room_name.toLowerCase().includes(q)
        })
        const customMatch = customChecklistsInWeek.some(
          chk => doesChecklistMatchCleaner(chk, c) && (chk.custom_area_name || '').toLowerCase().includes(q)
        )
        return cleanerMatch || roomMatch || customMatch
      })
    }

    const checklistLookup = new Map()
    checklists.forEach(chk => {
      if (chk.room_id) {
        checklistLookup.set(`${chk.check_date}_${chk.room_id}`, chk)
      }
    })

    const rows = targetCleaners.map(cleaner => {
      const assignedRoomIds = assignmentsMap[String(cleaner.user_id)] || []
      const totalAssignedRooms = assignedRoomIds.length

      let weeklyReportedTotal = 0
      let weeklyApprovedTotal = 0
      let weeklyPendingTotal = 0
      let weeklyRevisionTotal = 0
      let weeklyCustomTotal = 0

      const daysData = weekBounds.days.map(d => {
        const isFuture = d.dateStr > todayStr
        const isToday = d.dateStr === todayStr
        const isPast = d.dateStr < todayStr

        const roomsForCleaner = assignedRoomIds.map(rId => {
          const roomObj = roomMap.get(rId) || { room_id: rId, room_name: `Ruangan #${rId}` }
          const chk = checklistLookup.get(`${d.dateStr}_${rId}`)
          return {
            room_id: rId,
            room_name: roomObj.room_name,
            qr_code_token: roomObj.qr_code_token,
            assigned_cleaners: roomCleanersMap[rId] || [],
            checklist: chk || null,
            status: chk ? chk.status : 'not_started'
          }
        })

        const customAreasForCleaner = customChecklistsInWeek
          .filter(chk => chk.check_date === d.dateStr && doesChecklistMatchCleaner(chk, cleaner))
          .map(chk => ({
            key: `custom_${chk.id}`,
            room_id: null,
            is_custom: true,
            room_name: chk.custom_area_name || 'Area Tambahan',
            qr_code_token: null,
            assigned_cleaners: [cleaner],
            checklist: chk,
            status: chk.status || 'pending_review'
          }))

        let approved = 0
        let pendingReview = 0
        let inProgress = 0
        let revision = 0
        let rejected = 0
        let notStarted = 0
        let relieverCount = 0
        let coverageCount = 0

        roomsForCleaner.forEach(r => {
          if (r.status === 'approved') approved++
          else if (r.status === 'pending_review') pendingReview++
          else if (r.status === 'in_progress') inProgress++
          else if (r.status === 'revision') revision++
          else if (r.status === 'rejected') rejected++
          else notStarted++

          if (r.checklist) {
            if (isChecklistReliever(r.checklist)) relieverCount++
            else if (isChecklistCoverage(r.checklist)) coverageCount++
          }
        })

        const customCount = customAreasForCleaner.length
        const reportedCount = approved + pendingReview + inProgress + revision + rejected
        const completedCount = approved + pendingReview

        weeklyReportedTotal += reportedCount
        weeklyApprovedTotal += approved
        weeklyPendingTotal += pendingReview
        weeklyRevisionTotal += revision
        weeklyCustomTotal += customCount

        let dayStatus = 'not_started'
        if (totalAssignedRooms === 0) {
          dayStatus = customCount > 0 ? 'custom_only' : 'no_tasks'
        } else if (completedCount >= totalAssignedRooms && totalAssignedRooms > 0) {
          dayStatus = 'completed'
        } else if (reportedCount > 0 || customCount > 0) {
          dayStatus = 'partial'
        } else if (isFuture) {
          dayStatus = 'future'
        } else {
          dayStatus = 'not_started'
        }

        return {
          dateStr: d.dateStr,
          dayName: d.dayName,
          dayShort: d.dayShort,
          formatted: d.formatted,
          isToday,
          isPast,
          isFuture,
          totalAssigned: totalAssignedRooms,
          reportedCount,
          completedCount,
          approved,
          pendingReview,
          inProgress,
          revision,
          rejected,
          notStarted,
          relieverCount,
          coverageCount,
          customAreas: customAreasForCleaner,
          customCount,
          dayStatus,
          rooms: roomsForCleaner
        }
      })

      const activeDaysCount = weekBounds.days.filter(d => d.dateStr <= todayStr).length || 1
      const maxPossibleForActiveDays = totalAssignedRooms * activeDaysCount
      const weeklyPercent = maxPossibleForActiveDays > 0
        ? Math.round(((weeklyApprovedTotal + weeklyPendingTotal) / maxPossibleForActiveDays) * 100)
        : 0

      return {
        cleaner,
        totalAssignedRooms,
        assignedRoomNames: assignedRoomIds.map(rId => roomMap.get(rId)?.room_name || `#${rId}`),
        days: daysData,
        weeklyStats: {
          reported: weeklyReportedTotal,
          approved: weeklyApprovedTotal,
          pending: weeklyPendingTotal,
          revision: weeklyRevisionTotal,
          custom: weeklyCustomTotal,
          percent: weeklyPercent
        }
      }
    })

    const todayIndex = weekBounds.days.findIndex(d => d.isToday)
    const todayUnreportedCleaners = []
    const todayPartialCleaners = []
    const todayCompletedCleaners = []

    rows.forEach(r => {
      const todayDay = todayIndex >= 0 ? r.days[todayIndex] : null
      if (todayDay && r.totalAssignedRooms > 0) {
        if (todayDay.dayStatus === 'completed') {
          todayCompletedCleaners.push({
            cleaner: r.cleaner,
            completed: todayDay.completedCount,
            total: r.totalAssignedRooms,
            dayData: todayDay
          })
        } else if (todayDay.dayStatus === 'partial') {
          todayPartialCleaners.push({
            cleaner: r.cleaner,
            completed: todayDay.completedCount,
            total: r.totalAssignedRooms,
            dayData: todayDay
          })
        } else {
          todayUnreportedCleaners.push({
            cleaner: r.cleaner,
            completed: 0,
            total: r.totalAssignedRooms,
            dayData: todayDay
          })
        }
      }
    })

    const dayTotals = weekBounds.days.map((d, dIdx) => {
      let sumAssigned = 0
      let sumCompleted = 0
      let sumReported = 0
      let sumPending = 0
      let sumApproved = 0
      let sumCustom = 0

      rows.forEach(r => {
        const day = r.days[dIdx]
        if (day) {
          sumAssigned += day.totalAssigned
          sumCompleted += day.completedCount
          sumReported += day.reportedCount
          sumPending += day.pendingReview
          sumApproved += day.approved
          sumCustom += (day.customCount || 0)
        }
      })

      const percent = sumAssigned > 0 ? Math.round((sumCompleted / sumAssigned) * 100) : 0

      return {
        dateStr: d.dateStr,
        dayName: d.dayName,
        formatted: d.formatted,
        isToday: d.isToday,
        sumAssigned,
        sumCompleted,
        sumReported,
        sumPending,
        sumApproved,
        sumCustom,
        percent
      }
    })

    // Dedicated summary row for Vendor Relievers in this week (if any Reliever submissions exist)
    const relieverChecklistsInWeek = checklists.filter(chk => isChecklistReliever(chk))
    let relieverRow = null
    if (relieverChecklistsInWeek.length > 0 && cleanerFilter === 'all') {
      let relApprovedTotal = 0
      let relReportedTotal = 0
      let relCustomTotal = 0
      const relDays = weekBounds.days.map(d => {
        const dayRelChecks = relieverChecklistsInWeek.filter(c => c.check_date === d.dateStr)
        const relRooms = dayRelChecks
          .filter(c => c.room_id)
          .map(c => {
            const rObj = roomMap.get(c.room_id) || { room_id: c.room_id, room_name: `Ruangan #${c.room_id}` }
            return {
              room_id: c.room_id,
              room_name: rObj.room_name,
              qr_code_token: rObj.qr_code_token,
              assigned_cleaners: roomCleanersMap[c.room_id] || [],
              checklist: c,
              status: c.status || 'pending_review'
            }
          })
        const relCustom = dayRelChecks
          .filter(c => !c.room_id)
          .map(c => ({
            key: `custom_${c.id}`,
            room_id: null,
            is_custom: true,
            room_name: c.custom_area_name || 'Area Tambahan',
            qr_code_token: null,
            assigned_cleaners: [],
            checklist: c,
            status: c.status || 'pending_review'
          }))

        let approved = 0
        let pendingReview = 0
        dayRelChecks.forEach(c => {
          if (c.status === 'approved') approved++
          else if (c.status === 'pending_review') pendingReview++
        })
        relApprovedTotal += approved
        relReportedTotal += dayRelChecks.length
        relCustomTotal += relCustom.length

        return {
          dateStr: d.dateStr,
          dayName: d.dayName,
          dayShort: d.dayShort,
          formatted: d.formatted,
          isToday: d.isToday,
          isPast: d.dateStr < todayStr,
          isFuture: d.dateStr > todayStr,
          totalAssigned: relRooms.length,
          reportedCount: dayRelChecks.length,
          completedCount: approved + pendingReview,
          approved,
          pendingReview,
          inProgress: 0,
          revision: dayRelChecks.filter(c => c.status === 'revision').length,
          rejected: 0,
          notStarted: 0,
          relieverCount: dayRelChecks.length,
          coverageCount: 0,
          customAreas: relCustom,
          customCount: relCustom.length,
          dayStatus: dayRelChecks.length > 0 ? 'reliever_active' : 'no_tasks',
          rooms: relRooms
        }
      })

      relieverRow = {
        cleaner: { user_id: '__reliever__', full_name: 'Reliever (Pengganti Vendor)' },
        totalAssignedRooms: 0,
        assignedRoomNames: [],
        days: relDays,
        weeklyStats: {
          reported: relReportedTotal,
          approved: relApprovedTotal,
          pending: 0,
          revision: 0,
          custom: relCustomTotal,
          percent: 100
        }
      }
    }

    return {
      rows,
      relieverRow,
      dayTotals,
      todaySpotlight: {
        unreported: todayUnreportedCleaners,
        partial: todayPartialCleaners,
        completed: todayCompletedCleaners,
        allReported: todayUnreportedCleaners.length === 0 && todayPartialCleaners.length === 0 && todayCompletedCleaners.length > 0
      }
    }
  }, [cleaners, assignmentsMap, rooms, checklists, selectedDate, cleanerFilter, weekBounds, roomCleanersMap, searchQuery])

  // 6. Review checklist action
  const handleReviewAction = async (newStatus) => {
    if (!activeItem?.checklist?.id) return

    if (newStatus === 'revision' && !reviewNoteInput.trim()) {
      alert('Mohon ketikkan catatan instruksi revisi sebelum meminta perbaikan!')
      return
    }

    setReviewActionLoading(true)
    try {
      const res = await fetch('/api/vendor-checklist/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeItem.checklist.id,
          status: newStatus,
          review_notes: reviewNoteInput.trim(),
          reviewed_by: currentUser?.userID || null
        })
      })

      const json = await res.json()
      if (!json.success) throw new Error(json.message || 'Gagal menyimpan tinjauan')

      setInspectionModalOpen(false)
      setReviewNoteInput('')
      fetchData(false)
    } catch (err) {
      alert('Terjadi kesalahan: ' + err.message)
    } finally {
      setReviewActionLoading(false)
    }
  }

  // 7. Save supervisor roles action
  const handleSaveRoles = async () => {
    setSavingRoles(true)
    try {
      const res = await fetch('/api/vendor-checklist/supervisor-roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role_ids: selectedRoleIds })
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.message)

      setSupervisorRoleIds(selectedRoleIds)
      setRolesModalOpen(false)
      alert('Pengaturan role supervisor berhasil disimpan!')
    } catch (err) {
      alert('Gagal menyimpan role: ' + err.message)
    } finally {
      setSavingRoles(false)
    }
  }

  const openInspection = (item) => {
    setActiveItem(item)
    setReviewNoteInput(item.checklist?.review_notes || '')
    setInspectionModalOpen(true)
  }

  const changeDateBy = (days) => {
    const d = new Date(selectedDate)
    d.setDate(d.getDate() + days)
    setSelectedDate(d.toISOString().slice(0, 10))
  }

  const changeWeekBy = (weeks) => {
    const d = new Date(selectedDate)
    d.setDate(d.getDate() + (weeks * 7))
    setSelectedDate(d.toISOString().slice(0, 10))
  }

  const openCleanerDayModal = (cleaner, dayData) => {
    setCleanerDayModal({ cleaner, day: dayData })
  }

  const isToday = selectedDate === getWibDate()

  // Status Badge Rendering (Identik /data/court-rental)
  const renderStatusBadge = (status) => {
    switch (status) {
      case 'pending_review':
        return (
          <span
            style={{
              fontSize: '11px',
              fontFamily: 'monospace',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: '4px',
              background: isDark ? 'rgba(245, 158, 11, 0.15)' : '#FEF3C7',
              color: isDark ? '#FBBF24' : '#92400E',
              border: `1px solid ${isDark ? '#B45309' : '#FDE68A'}`,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
            UNDER REVIEW
          </span>
        )
      case 'in_progress':
        return (
          <span
            style={{
              fontSize: '11px',
              fontFamily: 'monospace',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: '4px',
              background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#DBEAFE',
              color: isDark ? '#60A5FA' : '#1E40AF',
              border: `1px solid ${isDark ? '#2563EB' : '#BFDBFE'}`
            }}
          >
            IN PROGRESS
          </span>
        )
      case 'approved':
        return (
          <span
            style={{
              fontSize: '11px',
              fontFamily: 'monospace',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: '4px',
              background: isDark ? 'rgba(34, 197, 94, 0.15)' : '#DCFCE7',
              color: isDark ? '#4ADE80' : '#166534',
              border: `1px solid ${isDark ? '#16A34A' : '#BBF7D0'}`
            }}
          >
            APPROVED
          </span>
        )
      case 'revision':
        return (
          <span
            style={{
              fontSize: '11px',
              fontFamily: 'monospace',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: '4px',
              background: isDark ? 'rgba(244, 63, 94, 0.15)' : '#FFE4E6',
              color: isDark ? '#FB7185' : '#9F1239',
              border: `1px solid ${isDark ? '#E11D48' : '#FECDD3'}`
            }}
          >
            REVISION NEEDED
          </span>
        )
      case 'rejected':
        return (
          <span
            style={{
              fontSize: '11px',
              fontFamily: 'monospace',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: '4px',
              background: isDark ? '#27272A' : '#F3F4F6',
              color: textSecondary,
              border: `1px solid ${borderColor}`
            }}
          >
            REJECTED
          </span>
        )
      default:
        return (
          <span
            style={{
              fontSize: '11px',
              fontFamily: 'monospace',
              fontWeight: 500,
              padding: '2px 8px',
              borderRadius: '4px',
              background: isDark ? '#1C1917' : '#F5F5F4',
              color: textSecondary,
              border: `1px solid ${borderColor}`
            }}
          >
            NOT STARTED
          </span>
        )
    }
  }

  return (
    <div className="min-h-screen p-3 sm:p-6 lg:p-8" style={{ background: pageBg, color: textPrimary }}>

      {/* ── HEADER & BREADCRUMBS (EXACT MATCHING /data/court-rental & /data/pyp) ── */}
      <div className="pb-4 sm:pb-5 border-b flex flex-col md:flex-row md:items-end justify-between gap-4 mb-5 sm:mb-6" style={{ borderColor }}>
        <div>
          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[10px] font-mono tracking-wider uppercase mb-1.5" style={{ color: textSecondary }}>
            <span>[OPERATIONAL]</span>
            <span>/</span>
            <span>[FACILITY MANAGEMENT]</span>
            <span>/</span>
            <span className="font-semibold" style={{ color: isDark ? '#60A5FA' : '#0284C7' }}>[VENDOR ROOM CHECKLIST]</span>
          </div>
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded flex items-center justify-center border shrink-0"
              style={{
                background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#E1F3FE',
                borderColor: isDark ? '#2563EB' : '#BAE6FD',
                color: isDark ? '#60A5FA' : '#0284C7'
              }}
            >
              <FontAwesomeIcon icon={faBroom} className="text-base" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight leading-snug" style={{ color: textPrimary, letterSpacing: '-0.02em', margin: 0 }}>
                Vendor Cleaning &amp; Facility Reporting Management
              </h1>
            </div>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-2 w-full md:w-auto">
          {/* Refresh Button */}
          <button
            onClick={() => {
              fetchData(false)
              fetchAssignments()
              fetchComplaints()
            }}
            disabled={refreshing}
            style={{
              background: 'transparent',
              color: textPrimary,
              border: `1px solid ${borderColor}`,
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 600,
              padding: '7px 12px',
              cursor: 'pointer'
            }}
            className="flex items-center justify-center gap-1.5"
          >
            <FontAwesomeIcon icon={faRotateRight} className={`text-xs ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {/* Admin Supervisor Setting */}
          {isAdmin && (
            <button
              onClick={() => setRolesModalOpen(true)}
              style={{
                background: 'transparent',
                color: textPrimary,
                border: `1px solid ${borderColor}`,
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                padding: '7px 12px',
                cursor: 'pointer'
              }}
              className="flex items-center justify-center gap-1.5"
            >
              <FontAwesomeIcon icon={faSlidersH} className="text-amber-500 text-xs" />
              <span>Role Supervisor</span>
            </button>
          )}

          {/* Kelola Penugasan Petugas Ruangan (Room PIC) */}
          <button
            onClick={() => {
              setAssignmentCleanerFilter('all')
              setAssignmentSearch('')
              setManageAssignmentsModalOpen(true)
            }}
            style={{
              background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF',
              border: `1px solid ${isDark ? '#2563EB' : '#BFDBFE'}`,
              color: isDark ? '#60A5FA' : '#1D4ED8',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 600,
              padding: '7px 12px',
              cursor: 'pointer'
            }}
            className="flex items-center justify-center gap-1.5"
          >
            <FontAwesomeIcon icon={faUsersCog} className="text-xs shrink-0" />
            <span>Atur Petugas Ruangan</span>
          </button>

          {/* General QR Pelapor Modal Button */}
          <button
            onClick={() => setGeneralQrModalOpen(true)}
            style={{
              background: isDark ? 'rgba(241, 97, 1, 0.15)' : '#FFF7ED',
              border: `1px solid ${isDark ? '#EA580C' : '#FDBA74'}`,
              color: isDark ? '#FB923C' : '#C2410C',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 700,
              padding: '7px 12px',
              cursor: 'pointer'
            }}
            className="flex items-center justify-center gap-1.5"
          >
            <FontAwesomeIcon icon={faQrcode} className="text-xs shrink-0" />
            <span>QR General Pelapor</span>
          </button>
        </div>
      </div>

      {/* ── TOP-LEVEL NAVIGATION TABS: CHECKLIST vs KOMPLAIN FASILITAS ── */}
      <div className="flex items-center gap-1 sm:gap-2 border-b mb-5 sm:mb-6 overflow-x-auto no-scrollbar" style={{ borderColor }}>
        <button
          onClick={() => setMainTab('checklists')}
          style={{
            fontWeight: 600,
            cursor: 'pointer',
            background: 'none',
            border: 'none',
            borderBottom: mainTab === 'checklists' ? `2px solid #F16101` : '2px solid transparent',
            color: mainTab === 'checklists' ? textPrimary : textSecondary,
            whiteSpace: 'nowrap'
          }}
          className="px-3 sm:px-4 py-2.5 sm:py-3 text-xs sm:text-[13px] flex items-center gap-2 shrink-0"
        >
          <FontAwesomeIcon icon={faBroom} className="text-xs text-orange-500" />
          <span>Checklist Kebersihan Ruangan</span>
        </button>

        <button
          onClick={() => setMainTab('complaints')}
          style={{
            fontWeight: 600,
            cursor: 'pointer',
            background: 'none',
            border: 'none',
            borderBottom: mainTab === 'complaints' ? `2px solid #EF4444` : '2px solid transparent',
            color: mainTab === 'complaints' ? textPrimary : textSecondary,
            whiteSpace: 'nowrap'
          }}
          className="px-3 sm:px-4 py-2.5 sm:py-3 text-xs sm:text-[13px] flex items-center gap-2 shrink-0"
        >
          <FontAwesomeIcon icon={faExclamationTriangle} className={unresolvedComplaintsCount > 0 ? "text-rose-500 text-xs" : "text-amber-500 text-xs"} />
          <span>Laporan &amp; Komplain Pelapor (QR General)</span>
          {unresolvedComplaintsCount > 0 && (
            <span
              style={{
                fontSize: '10px',
                fontWeight: 700,
                background: '#EF4444',
                color: '#FFFFFF',
                borderRadius: '9999px',
                padding: '1px 7px',
                lineHeight: '14px'
              }}
            >
              {unresolvedComplaintsCount}
            </span>
          )}
        </button>
      </div>

      {/* ── TAB CONTENT 1: CHECKLIST KEBERSIHAN RUANGAN ── */}
      {mainTab === 'checklists' && (
        <div>
          {/* ── BANNER JIKA TABEL BELUM DIBUAT ── */}
          {!tableExists && (
            <div style={{ background: cardBg, border: `1px solid #F59E0B`, borderRadius: '8px', padding: '16px 20px', marginBottom: '24px' }}>
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <FontAwesomeIcon icon={faExclamationTriangle} className="text-amber-500 text-lg mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm" style={{ color: textPrimary }}>Supabase Tables Required</div>
                    <div className="text-xs mt-0.5" style={{ color: textSecondary }}>
                      Tabel <code className="font-mono text-[11px] bg-neutral-100 dark:bg-neutral-800 px-1 py-0.5 rounded">vendor_room_checklists</code> belum aktif di Supabase. Salin dan jalankan skrip migrasi di SQL Editor Supabase untuk mengaktifkannya.
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(SQL_MIGRATION_TEXT)
                    setCopiedSql(true)
                    setTimeout(() => setCopiedSql(false), 2500)
                  }}
                  style={{
                    background: textPrimary,
                    color: isDark ? '#111111' : '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '8px 16px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <FontAwesomeIcon icon={copiedSql ? faCheck : faCopy} className="text-xs" />
                  {copiedSql ? 'SQL Tersalin!' : 'Salin Skrip SQL Migrasi'}
                </button>
              </div>
            </div>
          )}

          {/* ── BANNER JIKA KOLOM CUSTOM AREA BELUM DIMIGRASI ── */}
          {tableExists && !customAreaSchemaReady && (
            <div style={{ background: cardBg, border: `1px solid #F59E0B`, borderRadius: '8px', padding: '16px 20px', marginBottom: '20px' }}>
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <FontAwesomeIcon icon={faExclamationTriangle} className="text-amber-500 text-lg mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm" style={{ color: textPrimary }}>Migrasi SQL Area Tambahan Diperlukan</div>
                    <div className="text-xs mt-0.5" style={{ color: textSecondary }}>
                      Jalankan skrip <code className="font-mono text-[11px] bg-neutral-100 dark:bg-neutral-800 px-1 py-0.5 rounded">migrations/add-custom-area-to-vendor-checklists.sql</code> di Supabase SQL Editor agar vendor dapat mengirim laporan area / ruangan lainnya.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(CUSTOM_AREA_SQL_TEXT)
                    setCopiedCustomSql(true)
                    setTimeout(() => setCopiedCustomSql(false), 2500)
                  }}
                  style={{
                    background: textPrimary,
                    color: isDark ? '#111111' : '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '8px 16px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <FontAwesomeIcon icon={copiedCustomSql ? faCheck : faCopy} className="text-xs" />
                  {copiedCustomSql ? 'SQL Tersalin!' : 'Salin SQL Area Lainnya'}
                </button>
              </div>
            </div>
          )}

          {/* ── BANNER JIKA KOLOM RELIEVER & COVERAGE BELUM DIMIGRASI ── */}
          {tableExists && !relieverSchemaReady && (
            <div style={{ background: cardBg, border: `1px solid #8B5CF6`, borderRadius: '8px', padding: '14px 18px', marginBottom: '20px' }}>
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <FontAwesomeIcon icon={faExclamationTriangle} className="text-purple-500 text-lg mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm" style={{ color: textPrimary }}>Migrasi SQL Reliever &amp; Gantikan Tugas Diperlukan</div>
                    <div className="text-xs mt-0.5" style={{ color: textSecondary }}>
                      Jalankan skrip <code className="font-mono text-[11px] bg-neutral-100 dark:bg-neutral-800 px-1 py-0.5 rounded">migrations/add-reliever-and-coverage-to-vendor-checklists.sql</code> di Supabase SQL Editor untuk menyimpan metadata Reliever &amp; Pengganti Tugas.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(RELIEVER_SQL_TEXT)
                    setCopiedRelieverSql(true)
                    setTimeout(() => setCopiedRelieverSql(false), 2500)
                  }}
                  style={{
                    background: textPrimary,
                    color: isDark ? '#111111' : '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '8px 16px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <FontAwesomeIcon icon={copiedRelieverSql ? faCheck : faCopy} className="text-xs" />
                  {copiedRelieverSql ? 'SQL Tersalin!' : 'Salin SQL Reliever'}
                </button>
              </div>
            </div>
          )}

          {/* ── TABS NAVIGATION (ALL ROOMS vs AREA LAINNYA) ── */}
          <div style={{ display: 'flex', borderBottom: `1px solid ${borderColor}`, marginBottom: '20px', gap: '24px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setChecklistSubTab('matrix')}
              style={{
                padding: '12px 0',
                fontSize: '13px',
                fontFamily: 'monospace',
                fontWeight: 700,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                color: checklistSubTab === 'matrix' ? textPrimary : textSecondary,
                borderBottom: checklistSubTab === 'matrix' ? `2px solid ${textPrimary}` : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <span>All Rooms</span>
              <span className="text-[11px] opacity-75">({rooms.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setChecklistSubTab('custom_areas')}
              style={{
                padding: '12px 0',
                fontSize: '13px',
                fontFamily: 'monospace',
                fontWeight: 700,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                color: checklistSubTab === 'custom_areas' ? textPrimary : textSecondary,
                borderBottom: checklistSubTab === 'custom_areas' ? `2px solid ${textPrimary}` : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <span>Area Lainnya</span>
              <span className={`text-[11px] px-1.5 py-0.5 rounded-full ${weeklyCustomItems.length > 0 ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' : 'opacity-75'}`}>
                {weeklyCustomItems.length}
              </span>
            </button>
          </div>

          {/* ── CONTENT AREA ── */}
          {loading ? (
            <div className="py-24 text-center">
              <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-xs font-mono" style={{ color: textSecondary }}>MEMUAT DATA CHECKLIST...</p>
            </div>
          ) : (
            /* ── KALENDER MINGGUAN MATRIKS (PETUGAS X HARI) ── */
            <div className="space-y-4">
              {/* Alert jika ada ruangan tanpa cleaner (informasi saja; aksi terpusat di bilah atas) */}
              {unassignedRooms.length > 0 && (
                <div
                  className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-lg border text-xs font-mono"
                  style={{
                    background: isDark ? 'rgba(245, 158, 11, 0.1)' : '#FFFBEB',
                    borderColor: isDark ? '#78350F' : '#FCD34D',
                    color: isDark ? '#FCD34D' : '#92400E'
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <FontAwesomeIcon icon={faExclamationCircle} className="text-amber-500 text-sm shrink-0" />
                    <span>
                      Terdapat <strong>{unassignedRooms.length} ruangan</strong> yang belum memiliki jadwal petugas cleaner. Gunakan tombol <strong>Atur Petugas Ruangan</strong> pada bilah atas untuk menetapkan petugas.
                    </span>
                  </div>
                </div>
              )}

              <div
                style={{
                  background: cardBg,
                  border: `1px solid ${borderColor}`,
                  borderRadius: '10px'
                }}
                className="overflow-hidden shadow-2xs"
              >
                {/* Header Navigasi Kalender */}
                <div
                  className="p-3 sm:p-4 border-b flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 sm:gap-3"
                  style={{ borderColor, background: isDark ? '#141416' : '#F9F9F8' }}
                >
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    <span className="hidden sm:inline text-xs font-mono font-bold tracking-wider uppercase text-neutral-500">
                      MINGGU:
                    </span>
                    <button
                      type="button"
                      onClick={() => changeWeekBy(-1)}
                      className="px-2.5 py-1.5 sm:py-1 rounded border text-xs font-mono hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer shrink-0"
                      style={{ borderColor, color: textPrimary }}
                      aria-label="Minggu sebelumnya"
                    >
                      <FontAwesomeIcon icon={faChevronLeft} className="sm:mr-1" />
                      <span className="hidden sm:inline">Sebelumnya</span>
                    </button>
                    <span className="flex-1 sm:flex-none text-center px-2.5 sm:px-3 py-1.5 sm:py-1 rounded border text-xs font-mono font-bold truncate" style={{ borderColor, background: cardBg, color: textPrimary }}>
                      {weekBounds.days[0]?.formatted} – {weekBounds.days[6]?.formatted} {selectedDate.slice(0, 4)}
                    </span>
                    <button
                      type="button"
                      onClick={() => changeWeekBy(1)}
                      className="px-2.5 py-1.5 sm:py-1 rounded border text-xs font-mono hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer shrink-0"
                      style={{ borderColor, color: textPrimary }}
                      aria-label="Minggu berikutnya"
                    >
                      <span className="hidden sm:inline">Berikutnya</span>
                      <FontAwesomeIcon icon={faChevronRight} className="sm:ml-1" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDate(getWibDate())}
                      className="px-2.5 py-1.5 sm:py-1 rounded text-xs font-mono font-bold bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 hover:opacity-90 transition cursor-pointer shrink-0"
                    >
                      Minggu Ini
                    </button>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 text-[11px] sm:text-xs font-mono text-neutral-400">
                    {checklistSubTab === 'matrix' ? (
                      <>
                        <span>
                          <strong className="text-neutral-700 dark:text-neutral-200">{weeklyMatrixData.rows.length}</strong> Cleaner Aktif
                        </span>
                        <span className="hidden sm:inline">•</span>
                        <span>
                          <strong className="text-neutral-700 dark:text-neutral-200">{rooms.length}</strong> Ruangan Terdaftar
                        </span>
                      </>
                    ) : (
                      <span>
                        <strong className="text-neutral-700 dark:text-neutral-200">{weeklyCustomItems.length}</strong> Laporan Area Lainnya
                      </span>
                    )}
                  </div>
                </div>

                {checklistSubTab === 'custom_areas' ? (
                  <div>
                    {weeklyCustomItems.length === 0 ? (
                      <div className="py-12 px-4 text-center">
                        <FontAwesomeIcon icon={faBroom} className="text-neutral-300 dark:text-neutral-700 text-3xl mb-3" />
                        <div className="font-semibold text-sm" style={{ color: textPrimary }}>
                          Belum Ada Laporan Area Lainnya Minggu Ini
                        </div>
                        <div className="text-xs mt-1 text-neutral-400">
                          Laporan area / ruangan tambahan di luar daftar master yang diunggah petugas pada minggu ini akan muncul di sini.
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Mobile Cards: Area Lainnya */}
                        <div className="md:hidden divide-y" style={{ borderColor }}>
                          {weeklyCustomItems.map(item => (
                            <div key={item.key} className="p-3.5 space-y-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-bold text-sm leading-snug" style={{ color: textPrimary }}>
                                    {item.room_name}
                                  </div>
                                  <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                      Area Lainnya
                                    </span>
                                    <span className="text-[11px] font-mono text-neutral-400">
                                      {item.checklist.check_date}
                                    </span>
                                  </div>
                                </div>
                                <div className="shrink-0">{renderStatusBadge(item.status)}</div>
                              </div>

                              <div className="text-xs text-neutral-500 flex items-center justify-between gap-2 font-mono">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold" style={{ color: textPrimary }}>
                                    {item.checklist.vendor_worker_name}
                                  </span>
                                  {isChecklistReliever(item.checklist) && (
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                      RELIEVER
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] text-neutral-400">
                                  {item.checklist.end_time
                                    ? formatWibTime(item.checklist.end_time)
                                    : item.checklist.start_time
                                    ? formatWibTime(item.checklist.start_time)
                                    : '—'}
                                </span>
                              </div>

                              {item.checklist.notes && (
                                <div className="text-xs text-neutral-500 bg-neutral-50 dark:bg-neutral-900/60 border rounded p-2" style={{ borderColor }}>
                                  {item.checklist.notes}
                                </div>
                              )}

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <div className="flex items-center gap-1.5 font-mono text-[10px]">
                                  {item.checklist.image_before_file && (
                                    <button
                                      type="button"
                                      onClick={() => openInspection(item)}
                                      className="px-2 py-1 rounded border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold cursor-pointer"
                                    >
                                      Before
                                    </button>
                                  )}
                                  {item.checklist.image_after_file && (
                                    <button
                                      type="button"
                                      onClick={() => openInspection(item)}
                                      className="px-2 py-1 rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer"
                                    >
                                      After
                                    </button>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openInspection(item)}
                                  className="px-3 py-1.5 rounded border text-xs font-semibold cursor-pointer"
                                  style={{ borderColor, color: textPrimary }}
                                >
                                  {item.status === 'pending_review' ? 'Tinjau' : 'Detail'}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Desktop Table: Area Lainnya */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="border-b font-mono text-[11px] uppercase tracking-wider" style={{ borderColor, background: isDark ? '#111113' : '#F4F4F3', color: textSecondary }}>
                                <th className="py-3 px-4 font-semibold">TANGGAL</th>
                                <th className="py-3 px-4 font-semibold">NAMA AREA / LOKASI</th>
                                <th className="py-3 px-4 font-semibold">PETUGAS VENDOR</th>
                                <th className="py-3 px-4 font-semibold">STATUS</th>
                                <th className="py-3 px-4 font-semibold">JAM SELESAI</th>
                                <th className="py-3 px-4 font-semibold">BUKTI FOTO</th>
                                <th className="py-3 px-4 font-semibold text-right">AKSI</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y" style={{ borderColor }}>
                              {weeklyCustomItems.map(item => (
                                <tr key={item.key} className="hover:bg-neutral-50/40 dark:hover:bg-neutral-800/20 transition">
                                  <td className="py-3 px-4 font-mono whitespace-nowrap" style={{ color: textPrimary }}>
                                    {item.checklist.check_date}
                                  </td>
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-bold" style={{ color: textPrimary }}>{item.room_name}</span>
                                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                        Area Lainnya
                                      </span>
                                    </div>
                                    {item.checklist.notes && (
                                      <div className="text-[11px] text-neutral-400 mt-0.5 line-clamp-1">{item.checklist.notes}</div>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 font-semibold" style={{ color: textPrimary }}>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span>{item.checklist.vendor_worker_name}</span>
                                      {isChecklistReliever(item.checklist) && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                          RELIEVER
                                        </span>
                                      )}
                                      {item.checklist.covered_for_name && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                          Gantikan: {item.checklist.covered_for_name}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-3 px-4">
                                    {renderStatusBadge(item.status)}
                                  </td>
                                  <td className="py-3 px-4 font-mono text-neutral-400 whitespace-nowrap">
                                    {item.checklist.end_time
                                      ? formatWibTime(item.checklist.end_time)
                                      : item.checklist.start_time
                                      ? formatWibTime(item.checklist.start_time)
                                      : '—'}
                                  </td>
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                                      {item.checklist.image_before_file && (
                                        <button
                                          type="button"
                                          onClick={() => openInspection(item)}
                                          className="px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold hover:opacity-80 cursor-pointer"
                                        >
                                          Before
                                        </button>
                                      )}
                                      {item.checklist.image_after_file && (
                                        <button
                                          type="button"
                                          onClick={() => openInspection(item)}
                                          className="px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold hover:opacity-80 cursor-pointer"
                                        >
                                          After
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-3 px-4 text-right">
                                    <button
                                      type="button"
                                      onClick={() => openInspection(item)}
                                      className="px-2.5 py-1 rounded border text-[11px] font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                                      style={{ borderColor, color: textPrimary }}
                                    >
                                      {item.status === 'pending_review' ? 'Tinjau' : 'Detail'}
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                <>
                {/* Mobile Card Matrix (Petugas x 7 Hari Mini-Grid) */}
                <div className="md:hidden divide-y" style={{ borderColor }}>
                  {weeklyMatrixData.rows.length === 0 ? (
                    <div className="py-12 px-4 text-center text-xs text-neutral-400">
                      Belum ada jadwal penugasan cleaner yang terdaftar.
                    </div>
                  ) : (
                    weeklyMatrixData.rows.map(row => (
                      <div key={row.cleaner.user_id} className="p-3.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-sm leading-snug" style={{ color: textPrimary }}>
                              {row.cleaner.full_name}
                            </div>
                            <div className="font-mono text-[10px] text-blue-600 dark:text-blue-400 mt-0.5">
                              {row.totalAssignedRooms > 0
                                ? `${row.totalAssignedRooms} Ruangan Ditugaskan`
                                : 'Area Tambahan (Non-Rutin)'}
                            </div>
                            {row.assignedRoomNames.length > 0 && (
                              <div className="text-[10px] text-neutral-400 mt-0.5 line-clamp-1">
                                {row.assignedRoomNames.slice(0, 3).join(', ')}
                                {row.assignedRoomNames.length > 3 ? ` +${row.assignedRoomNames.length - 3} lainnya` : ''}
                              </div>
                            )}
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-mono text-xs font-bold" style={{ color: textPrimary }}>
                              {row.weeklyStats.percent}%
                            </div>
                            <div className="text-[9px] font-mono text-neutral-400">
                              {row.weeklyStats.approved} OK
                            </div>
                            {row.weeklyStats.custom > 0 && (
                              <div className="text-[9px] font-mono font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                                +{row.weeklyStats.custom} Lainnya
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 7-Day Tappable Strip */}
                        <div className="grid grid-cols-7 gap-1">
                          {row.days.map(day => {
                            const isCompleted = day.dayStatus === 'completed'
                            const isPartial = day.dayStatus === 'partial'
                            const isNotStarted = day.dayStatus === 'not_started'
                            const isCustomOnly = day.dayStatus === 'custom_only'

                            return (
                              <button
                                key={day.dateStr}
                                type="button"
                                onClick={() => openCleanerDayModal(row.cleaner, day)}
                                className={`p-1.5 rounded border text-center cursor-pointer transition active:scale-95 flex flex-col items-center justify-center ${
                                  day.isToday ? 'ring-1 ring-blue-500' : ''
                                }`}
                                style={{
                                  background: isCompleted
                                    ? (isDark ? 'rgba(34, 197, 94, 0.14)' : '#F0FDF4')
                                    : isPartial
                                    ? (isDark ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB')
                                    : isCustomOnly
                                    ? (isDark ? 'rgba(59, 130, 246, 0.14)' : '#EFF6FF')
                                    : isNotStarted
                                    ? (isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2')
                                    : (isDark ? '#1F1F23' : '#F9F9F8'),
                                  borderColor: isCompleted
                                    ? (isDark ? '#15803D' : '#BBF7D0')
                                    : isPartial
                                    ? (isDark ? '#B45309' : '#FDE68A')
                                    : isCustomOnly
                                    ? (isDark ? '#1D4ED8' : '#BFDBFE')
                                    : isNotStarted
                                    ? (isDark ? '#B91C1C' : '#FECDD3')
                                    : borderColor
                                }}
                              >
                                <span className={`text-[9px] font-mono ${day.isToday ? 'font-bold text-blue-600 dark:text-blue-400' : 'text-neutral-400'}`}>
                                  {day.dayShort}
                                </span>
                                <span className="text-[10px] font-mono font-bold leading-tight" style={{ color: textPrimary }}>
                                  {Number(day.dateStr.slice(8))}
                                </span>
                                <span
                                  className={`text-[9px] font-mono font-bold mt-0.5 ${
                                    isCompleted
                                      ? 'text-emerald-700 dark:text-emerald-300'
                                      : isPartial
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : isCustomOnly
                                      ? 'text-blue-700 dark:text-blue-300'
                                      : isNotStarted
                                      ? 'text-rose-700 dark:text-rose-300'
                                      : 'text-neutral-400'
                                  }`}
                                >
                                  {isCustomOnly
                                    ? `+${day.customCount}`
                                    : day.totalAssigned > 0
                                    ? `${day.completedCount}/${day.totalAssigned}`
                                    : '—'}
                                </span>
                                {!isCustomOnly && day.customCount > 0 && (
                                  <span className="text-[8px] font-mono font-bold text-blue-600 dark:text-blue-400 leading-none mt-0.5">
                                    +{day.customCount}
                                  </span>
                                )}
                                {day.relieverCount > 0 && (
                                  <span className="text-[7px] font-mono font-bold text-purple-700 dark:text-purple-300 leading-none mt-0.5">
                                    REL
                                  </span>
                                )}
                                {day.coverageCount > 0 && day.relieverCount === 0 && (
                                  <span className="text-[7px] font-mono font-bold text-amber-700 dark:text-amber-300 leading-none mt-0.5">
                                    GNT
                                  </span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))
                  )}

                  {/* Mobile Dedicated Reliever Summary Card (If Relievers Worked This Week) */}
                  {weeklyMatrixData.relieverRow && (
                    <div className="p-3.5 space-y-2.5" style={{ background: isDark ? 'rgba(139, 92, 246, 0.06)' : '#FAF5FF' }}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-sm leading-snug" style={{ color: textPrimary }}>
                              {weeklyMatrixData.relieverRow.cleaner.full_name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                              RELIEVER
                            </span>
                          </div>
                          <div className="font-mono text-[10px] text-purple-600 dark:text-purple-400 mt-0.5">
                            Total {weeklyMatrixData.relieverRow.weeklyStats.reported} Laporan Minggu Ini
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-7 gap-1">
                        {weeklyMatrixData.relieverRow.days.map(day => {
                          const hasWork = day.reportedCount > 0
                          return (
                            <button
                              key={day.dateStr}
                              type="button"
                              onClick={() => openCleanerDayModal(weeklyMatrixData.relieverRow.cleaner, day)}
                              className={`p-1.5 rounded border text-center cursor-pointer transition active:scale-95 flex flex-col items-center justify-center ${
                                day.isToday ? 'ring-1 ring-purple-500' : ''
                              }`}
                              style={{
                                background: hasWork ? (isDark ? 'rgba(139, 92, 246, 0.16)' : '#F3E8FF') : cardBg,
                                borderColor: hasWork ? (isDark ? '#7C3AED' : '#DDD6FE') : borderColor
                              }}
                            >
                              <span className="text-[9px] font-mono text-neutral-400">{day.dayShort}</span>
                              <span className="text-[10px] font-mono font-bold leading-tight" style={{ color: textPrimary }}>
                                {Number(day.dateStr.slice(8))}
                              </span>
                              <span className={`text-[9px] font-mono font-bold mt-0.5 ${hasWork ? 'text-purple-700 dark:text-purple-300' : 'text-neutral-400'}`}>
                                {hasWork ? `+${day.reportedCount}` : '—'}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Mobile School Daily Total Footer */}
                  {weeklyMatrixData.rows.length > 0 && (
                    <div className="p-3.5" style={{ background: isDark ? '#141416' : '#F9F9F8' }}>
                      <div className="font-mono text-[10px] font-bold text-neutral-500 uppercase mb-2">
                        Total Kelengkapan Sekolah (7 Hari)
                      </div>
                      <div className="grid grid-cols-7 gap-1">
                        {weeklyMatrixData.dayTotals.map((total, idx) => (
                          <div
                            key={total.dateStr}
                            className={`p-1 rounded border text-center font-mono ${total.isToday ? 'ring-1 ring-blue-500' : ''}`}
                            style={{ borderColor, background: cardBg }}
                          >
                            <div className="text-[9px] text-neutral-400">
                              {weekBounds.days[idx]?.dayShort}
                            </div>
                            <div
                              className="text-[9px] font-bold"
                              style={{
                                color: total.percent === 100 ? '#16A34A' : total.percent > 0 ? '#D97706' : textSecondary
                              }}
                            >
                              {total.sumCompleted}/{total.sumAssigned}
                            </div>
                            {total.sumCustom > 0 && (
                              <div className="text-[8px] text-blue-600 dark:text-blue-400 font-bold">
                                +{total.sumCustom}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Tabel Matriks Kalender (Desktop) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b font-mono text-[11px] uppercase tracking-wider" style={{ borderColor, background: isDark ? '#111113' : '#F4F4F3', color: textSecondary }}>
                        <th className="py-3 px-4 font-semibold min-w-[200px]">PETUGAS CLEANER</th>
                        {weekBounds.days.map(d => (
                          <th
                            key={d.dateStr}
                            onClick={() => setSelectedDate(d.dateStr)}
                            className={`py-2.5 px-3 font-semibold min-w-[125px] text-center cursor-pointer transition ${
                              d.isToday
                                ? 'bg-blue-50/70 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-x border-blue-200 dark:border-blue-900'
                                : d.isSelected
                                ? 'bg-neutral-200/50 dark:bg-neutral-800/50 text-neutral-800 dark:text-neutral-200'
                                : 'hover:bg-neutral-100 dark:hover:bg-neutral-800/40'
                            }`}
                          >
                            <div className="flex items-center justify-center gap-1">
                              <span>{d.dayShort}</span>
                              {d.isToday && (
                                <span className="text-[9px] px-1 py-0.2 rounded bg-blue-600 text-white font-bold">
                                  HARI INI
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] opacity-75 font-normal mt-0.5">
                              {d.formatted}
                            </div>
                          </th>
                        ))}
                        <th className="py-3 px-4 font-semibold min-w-[140px] text-center">PROGRES MINGGUAN</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor }}>
                      {weeklyMatrixData.rows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-12 text-center text-neutral-400">
                            Belum ada jadwal penugasan cleaner yang terdaftar.
                          </td>
                        </tr>
                      ) : (
                        weeklyMatrixData.rows.map(row => (
                          <tr key={row.cleaner.user_id} className="hover:bg-neutral-50/30 dark:hover:bg-neutral-800/20 transition">
                            {/* Kolom Profil Cleaner */}
                            <td className="py-3.5 px-4 font-medium" style={{ color: textPrimary }}>
                              <div className="font-bold text-xs">{row.cleaner.full_name}</div>
                              <div className="font-mono text-[10px] text-blue-600 dark:text-blue-400 mt-0.5">
                                {row.totalAssignedRooms > 0
                                  ? `${row.totalAssignedRooms} Ruangan Ditugaskan`
                                  : 'Area Tambahan (Non-Rutin)'}
                              </div>
                              {row.assignedRoomNames.length > 0 && (
                                <div className="text-[10px] text-neutral-400 mt-1 line-clamp-1" title={row.assignedRoomNames.join(', ')}>
                                  {row.assignedRoomNames.slice(0, 3).join(', ')}
                                  {row.assignedRoomNames.length > 3 ? ` +${row.assignedRoomNames.length - 3} lainnya` : ''}
                                </div>
                              )}
                              {row.weeklyStats.custom > 0 && (
                                <div className="text-[10px] font-mono text-blue-600 dark:text-blue-400 mt-1">
                                  +{row.weeklyStats.custom} Area Lainnya minggu ini
                                </div>
                              )}
                            </td>

                            {/* 7 Kolom Hari */}
                            {row.days.map(day => {
                              const isCompleted = day.dayStatus === 'completed'
                              const isPartial = day.dayStatus === 'partial'
                              const isNotStarted = day.dayStatus === 'not_started'
                              const isCustomOnly = day.dayStatus === 'custom_only'
                              const isFuture = day.dayStatus === 'future'

                              return (
                                <td
                                  key={day.dateStr}
                                  onClick={() => openCleanerDayModal(row.cleaner, day)}
                                  className={`py-2 px-2 text-center align-middle cursor-pointer transition border-r ${
                                    day.isToday ? 'bg-blue-50/30 dark:bg-blue-950/20' : ''
                                  }`}
                                  style={{ borderColor }}
                                  title={`Klik untuk melihat detail ruangan ${row.cleaner.full_name} pada ${day.dayName}, ${day.formatted}`}
                                >
                                  <div
                                    className="p-2 rounded-md transition hover:scale-[1.02] border"
                                    style={{
                                      background: isCompleted
                                        ? (isDark ? 'rgba(34, 197, 94, 0.12)' : '#F0FDF4')
                                        : isPartial
                                        ? (isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB')
                                        : isCustomOnly
                                        ? (isDark ? 'rgba(59, 130, 246, 0.12)' : '#EFF6FF')
                                        : isNotStarted
                                        ? (isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2')
                                        : (isDark ? '#1F1F23' : '#F9F9F8'),
                                      borderColor: isCompleted
                                        ? (isDark ? '#15803D' : '#BBF7D0')
                                        : isPartial
                                        ? (isDark ? '#B45309' : '#FDE68A')
                                        : isCustomOnly
                                        ? (isDark ? '#1D4ED8' : '#BFDBFE')
                                        : isNotStarted
                                        ? (isDark ? '#B91C1C' : '#FECDD3')
                                        : borderColor
                                    }}
                                  >
                                    {isCompleted ? (
                                      <div>
                                        <div className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300">
                                          <FontAwesomeIcon icon={faCheck} className="text-[9px]" />
                                          LENGKAP
                                        </div>
                                        <div className="font-mono text-[11px] font-bold text-emerald-800 dark:text-emerald-200 mt-0.5">
                                          {day.completedCount}/{day.totalAssigned}
                                        </div>
                                        {/* Progress Bar 100% */}
                                        <div className="w-full bg-emerald-200 dark:bg-emerald-950 h-1 rounded-full mt-1.5 overflow-hidden">
                                          <div className="bg-emerald-500 h-full w-full rounded-full" />
                                        </div>
                                      </div>
                                    ) : isPartial ? (
                                      <div>
                                        <div className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-amber-700 dark:text-amber-300">
                                          <FontAwesomeIcon icon={faClock} className="text-[9px]" />
                                          PROSES
                                        </div>
                                        <div className="font-mono text-[11px] font-bold text-amber-800 dark:text-amber-200 mt-0.5">
                                          {day.completedCount}/{day.totalAssigned}
                                        </div>
                                        {/* Progress Bar */}
                                        <div className="w-full bg-amber-200 dark:bg-amber-950 h-1 rounded-full mt-1.5 overflow-hidden">
                                          <div
                                            className="bg-amber-500 h-full rounded-full"
                                            style={{ width: `${day.totalAssigned > 0 ? Math.round((day.completedCount / day.totalAssigned) * 100) : 0}%` }}
                                          />
                                        </div>
                                      </div>
                                    ) : isCustomOnly ? (
                                      <div>
                                        <div className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-blue-700 dark:text-blue-300">
                                          <FontAwesomeIcon icon={faCheck} className="text-[9px]" />
                                          AREA LAINNYA
                                        </div>
                                        <div className="font-mono text-[11px] font-bold text-blue-800 dark:text-blue-200 mt-0.5">
                                          +{day.customCount} Laporan
                                        </div>
                                      </div>
                                    ) : isNotStarted ? (
                                      <div>
                                        <div className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-rose-700 dark:text-rose-300">
                                          <FontAwesomeIcon icon={faExclamationCircle} className="text-[9px]" />
                                          BELUM LAPOR
                                        </div>
                                        <div className="font-mono text-[11px] font-bold text-rose-800 dark:text-rose-200 mt-0.5">
                                          0/{day.totalAssigned}
                                        </div>
                                        <div className="w-full bg-rose-200 dark:bg-rose-950 h-1 rounded-full mt-1.5 overflow-hidden">
                                          <div className="bg-rose-500 h-full w-0 rounded-full" />
                                        </div>
                                      </div>
                                    ) : (
                                      <div>
                                        <div className="text-[10px] font-mono text-neutral-400">
                                          JADWAL
                                        </div>
                                        <div className="font-mono text-[11px] text-neutral-500 font-semibold mt-0.5">
                                          {day.totalAssigned} Ruang
                                        </div>
                                        <div className="w-full bg-neutral-200 dark:bg-neutral-800 h-1 rounded-full mt-1.5" />
                                      </div>
                                    )}
                                    {!isCustomOnly && day.customCount > 0 && (
                                      <div className="mt-1.5 text-[9px] font-mono font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded px-1 py-0.5">
                                        +{day.customCount} Lainnya
                                      </div>
                                    )}
                                    {day.relieverCount > 0 && (
                                      <div className="mt-1 text-[9px] font-mono font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 rounded px-1 py-0.5">
                                        {day.relieverCount} Reliever
                                      </div>
                                    )}
                                    {day.coverageCount > 0 && (
                                      <div className="mt-1 text-[9px] font-mono font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded px-1 py-0.5">
                                        {day.coverageCount} Digantikan
                                      </div>
                                    )}
                                  </div>
                                </td>
                              )
                            })}

                            {/* Kolom Progres Mingguan */}
                            <td className="py-3 px-4 text-center align-middle">
                              <div className="font-mono text-xs font-bold" style={{ color: textPrimary }}>
                                {row.weeklyStats.percent}%
                              </div>
                              <div className="w-full bg-neutral-200 dark:bg-neutral-800 h-1.5 rounded-full mt-1 overflow-hidden max-w-[100px] mx-auto">
                                <div
                                  className={`h-full rounded-full ${
                                    row.weeklyStats.percent === 100
                                      ? 'bg-emerald-500'
                                      : row.weeklyStats.percent > 50
                                      ? 'bg-blue-500'
                                      : 'bg-amber-500'
                                  }`}
                                  style={{ width: `${row.weeklyStats.percent}%` }}
                                />
                              </div>
                              <div className="text-[9px] font-mono text-neutral-400 mt-1">
                                {row.weeklyStats.approved} Disetujui
                              </div>
                            </td>
                          </tr>
                        ))
                      )}

                      {/* Dedicated Summary Row for Reliever Submissions (Desktop) */}
                      {weeklyMatrixData.relieverRow && (
                        <tr style={{ background: isDark ? 'rgba(139, 92, 246, 0.06)' : '#FAF5FF' }}>
                          <td className="py-3.5 px-4 font-medium" style={{ color: textPrimary }}>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs">{weeklyMatrixData.relieverRow.cleaner.full_name}</span>
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                RELIEVER
                              </span>
                            </div>
                            <div className="font-mono text-[10px] text-purple-600 dark:text-purple-400 mt-0.5">
                              Petugas Pengganti Vendor (Lintas Ruangan)
                            </div>
                          </td>
                          {weeklyMatrixData.relieverRow.days.map(day => {
                            const hasWork = day.reportedCount > 0
                            return (
                              <td
                                key={day.dateStr}
                                onClick={() => openCleanerDayModal(weeklyMatrixData.relieverRow.cleaner, day)}
                                className="py-2 px-2 text-center align-middle cursor-pointer transition border-r"
                                style={{ borderColor }}
                              >
                                <div
                                  className="p-2 rounded-md border transition hover:scale-[1.02]"
                                  style={{
                                    background: hasWork ? (isDark ? 'rgba(139, 92, 246, 0.14)' : '#F3E8FF') : (isDark ? '#1F1F23' : '#FFFFFF'),
                                    borderColor: hasWork ? (isDark ? '#7C3AED' : '#DDD6FE') : borderColor
                                  }}
                                >
                                  {hasWork ? (
                                    <div>
                                      <div className="text-[10px] font-mono font-bold text-purple-700 dark:text-purple-300">
                                        RELIEVER
                                      </div>
                                      <div className="font-mono text-[11px] font-bold text-purple-800 dark:text-purple-200 mt-0.5">
                                        +{day.reportedCount} Laporan
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="font-mono text-[11px] text-neutral-400">—</div>
                                  )}
                                </div>
                              </td>
                            )
                          })}
                          <td className="py-3 px-4 text-center align-middle font-mono">
                            <div className="text-xs font-bold text-purple-700 dark:text-purple-300">
                              {weeklyMatrixData.relieverRow.weeklyStats.reported} Total
                            </div>
                            <div className="text-[9px] text-neutral-400 mt-0.5">
                              {weeklyMatrixData.relieverRow.weeklyStats.approved} Disetujui
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>

                    {/* Ringkasan Total Sekolah di Baris Bawah */}
                    <tfoot>
                      <tr className="border-t font-mono text-[11px] font-bold" style={{ borderColor, background: isDark ? '#141416' : '#F9F9F8' }}>
                        <td className="py-3 px-4 text-neutral-600 dark:text-neutral-300">
                          TOTAL KELENGKAPAN SEKOLAH
                        </td>
                        {weeklyMatrixData.dayTotals.map(total => (
                          <td key={total.dateStr} className={`py-3 px-2 text-center border-r ${total.isToday ? 'bg-blue-50/40 dark:bg-blue-950/30' : ''}`} style={{ borderColor }}>
                            <div className="text-[11px]" style={{
                              color: total.percent === 100
                                ? '#16A34A'
                                : total.percent > 0
                                ? '#D97706'
                                : textSecondary
                            }}>
                              {total.sumCompleted} / {total.sumAssigned}
                            </div>
                            <div className="text-[10px] text-neutral-400 font-normal">
                              ({total.percent}%)
                            </div>
                            {total.sumCustom > 0 && (
                              <div className="text-[9px] text-blue-600 dark:text-blue-400 font-semibold mt-0.5">
                                +{total.sumCustom} lainnya
                              </div>
                            )}
                          </td>
                        ))}
                        <td className="py-3 px-4 text-center text-neutral-400 text-[10px]">
                          7 HARI
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB CONTENT 2: LAPORAN & KOMPLAIN FASILITAS RUANGAN ── */}
      {mainTab === 'complaints' && (
        <div className="space-y-6">
          {/* Bento Metric Cards for Complaints */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div
              onClick={() => setComplaintFilter('all')}
              style={{
                background: cardBg,
                border: `1px solid ${complaintFilter === 'all' ? '#022C46' : borderColor}`,
                borderRadius: '8px',
                padding: '14px 18px',
                cursor: 'pointer'
              }}
              className="hover:border-neutral-400 transition"
            >
              <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: textSecondary }}>
                TOTAL LAPORAN
              </div>
              <div className="text-2xl font-bold font-mono mt-1" style={{ color: textPrimary }}>
                {complaintStats.total}
              </div>
            </div>

            <div
              onClick={() => setComplaintFilter('pending')}
              style={{
                background: complaintFilter === 'pending' ? (isDark ? 'rgba(245, 158, 11, 0.1)' : '#FEF8EE') : cardBg,
                border: `1px solid ${complaintFilter === 'pending' ? '#F59E0B' : borderColor}`,
                borderRadius: '8px',
                padding: '14px 18px',
                cursor: 'pointer'
              }}
              className="hover:border-amber-400 transition"
            >
              <div className="text-[11px] font-mono uppercase tracking-wider text-amber-500">
                MENUNGGU PENANGANAN
              </div>
              <div className="text-2xl font-bold font-mono mt-1 text-amber-600 dark:text-amber-400">
                {complaintStats.pending}
              </div>
            </div>

            <div
              onClick={() => setComplaintFilter('in_progress')}
              style={{
                background: complaintFilter === 'in_progress' ? (isDark ? 'rgba(59, 130, 246, 0.1)' : '#EFF6FF') : cardBg,
                border: `1px solid ${complaintFilter === 'in_progress' ? '#3B82F6' : borderColor}`,
                borderRadius: '8px',
                padding: '14px 18px',
                cursor: 'pointer'
              }}
              className="hover:border-blue-400 transition"
            >
              <div className="text-[11px] font-mono uppercase tracking-wider text-blue-500">
                SEDANG DITANGANI
              </div>
              <div className="text-2xl font-bold font-mono mt-1 text-blue-600 dark:text-blue-400">
                {complaintStats.inProgress}
              </div>
            </div>

            <div
              onClick={() => setComplaintFilter('resolved')}
              style={{
                background: complaintFilter === 'resolved' ? (isDark ? 'rgba(16, 185, 129, 0.1)' : '#ECFDF5') : cardBg,
                border: `1px solid ${complaintFilter === 'resolved' ? '#10B981' : borderColor}`,
                borderRadius: '8px',
                padding: '14px 18px',
                cursor: 'pointer'
              }}
              className="hover:border-emerald-400 transition"
            >
              <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-500">
                SELESAI (RESOLVED)
              </div>
              <div className="text-2xl font-bold font-mono mt-1 text-emerald-600 dark:text-emerald-400">
                {complaintStats.resolved}
              </div>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div
            style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px' }}
            className="p-3.5 flex flex-col md:flex-row items-center justify-between gap-3"
          >
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 flex-wrap w-full md:w-auto">
              {[
                { id: 'all', label: 'Semua Laporan' },
                { id: 'pending', label: 'Menunggu' },
                { id: 'in_progress', label: 'Sedang Ditangani' },
                { id: 'resolved', label: 'Selesai' }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setComplaintFilter(f.id)}
                  style={{
                    background: complaintFilter === f.id ? textPrimary : 'transparent',
                    color: complaintFilter === f.id ? (isDark ? '#111111' : '#FFFFFF') : textSecondary,
                    border: `1px solid ${complaintFilter === f.id ? textPrimary : borderColor}`,
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '5px 12px',
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Search Input & Refresh */}
            <div className="flex items-center gap-2 w-full md:w-auto">
              <div className="relative flex-1 md:w-64">
                <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 text-xs" />
                <input
                  type="text"
                  placeholder="Cari keluhan, pelapor..."
                  value={complaintSearch}
                  onChange={(e) => setComplaintSearch(e.target.value)}
                  style={{
                    background: isDark ? '#111111' : '#F9F9F8',
                    border: `1px solid ${borderColor}`,
                    color: textPrimary,
                    borderRadius: '6px',
                    fontSize: '12px',
                    padding: '6px 12px 6px 30px',
                    width: '100%',
                    outline: 'none'
                  }}
                />
              </div>

              <button
                onClick={fetchComplaints}
                disabled={complaintsLoading}
                style={{
                  background: 'transparent',
                  color: textPrimary,
                  border: `1px solid ${borderColor}`,
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  padding: '6px 12px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
                title="Muat Ulang Data Komplain"
              >
                <FontAwesomeIcon icon={faRotateRight} className={`text-xs ${complaintsLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>

          {/* Table / List Container */}
          <div
            style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px' }}
            className="overflow-hidden shadow-2xs"
          >
            {filteredComplaints.length === 0 ? (
              <div className="p-10 sm:p-12 text-center">
                <FontAwesomeIcon icon={faCheckDouble} className="text-neutral-300 dark:text-neutral-700 text-3xl mb-3" />
                <div className="font-semibold text-sm" style={{ color: textPrimary }}>
                  Tidak Ada Laporan Komplain
                </div>
                <div className="text-xs mt-1" style={{ color: textSecondary }}>
                  {complaintSearch.trim() || complaintFilter !== 'all'
                    ? 'Tidak ditemukan laporan yang cocok dengan filter atau kata kunci pencarian.'
                    : 'Belum ada keluhan masuk dari QR General.'}
                </div>
              </div>
            ) : (
              <>
                {/* Mobile Card List: Complaints */}
                <div className="md:hidden divide-y" style={{ borderColor }}>
                  {filteredComplaints.map(item => {
                    const isResolved = item.status === 'resolved'
                    const isInProgress = item.status === 'in_progress'

                    return (
                      <div key={item.id} className="p-3.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-sm leading-snug" style={{ color: textPrimary }}>
                              {item.room_name}
                            </div>
                            <div className="text-[10px] font-mono text-neutral-400 mt-0.5">
                              {item.room_token || 'QR General'} • ID #{item.id}
                            </div>
                          </div>
                          <div className="shrink-0">
                            {isResolved ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                <FontAwesomeIcon icon={faCheckCircle} className="text-[9px]" />
                                Selesai
                              </span>
                            ) : isInProgress ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                                <FontAwesomeIcon icon={faClock} className="text-[9px]" />
                                Ditangani
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                                <FontAwesomeIcon icon={faExclamationTriangle} className="text-[9px]" />
                                Menunggu
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-xs leading-relaxed font-medium" style={{ color: textPrimary }}>
                          {item.issue_description}
                        </div>

                        <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400">
                          <span>Pelapor: <strong style={{ color: textPrimary }}>{item.reporter_name || 'Anonim'}</strong></span>
                          <span>{formatWibTime(item.created_at)}</span>
                        </div>

                        {isResolved && (
                          <div className="p-2 rounded border text-[11px] bg-emerald-50/60 dark:bg-emerald-950/20" style={{ borderColor }}>
                            <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                              Ditangani oleh {item.resolved_by_name || 'Petugas Cleaning'}
                              {item.resolved_at ? ` (${formatWibTime(item.resolved_at)})` : ''}
                            </div>
                            {item.resolution_notes && (
                              <div className="text-neutral-500 italic mt-0.5">&quot;{item.resolution_notes}&quot;</div>
                            )}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5">
                            {item.photo_file && (
                              <button
                                type="button"
                                onClick={() => setZoomImage({
                                  url: `/api/vendor-checklist/facility-reports/${item.id}/photo?type=issue`,
                                  title: `Foto Keluhan Pelapor`
                                })}
                                className="px-2 py-1 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-mono text-[10px] font-semibold cursor-pointer"
                              >
                                Foto Kendala
                              </button>
                            )}
                            {item.resolution_photo_file && (
                              <button
                                type="button"
                                onClick={() => setZoomImage({
                                  url: `/api/vendor-checklist/facility-reports/${item.id}/photo?type=resolution`,
                                  title: `Bukti Penyelesaian`
                                })}
                                className="px-2 py-1 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-mono text-[10px] font-bold cursor-pointer"
                              >
                                Foto Selesai
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedComplaint(item)
                              setSupervisorNoteInput(item.resolution_notes || '')
                              setComplaintModalOpen(true)
                            }}
                            style={{
                              background: textPrimary,
                              color: isDark ? '#111111' : '#FFFFFF',
                              border: 'none',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: 600,
                              padding: '6px 12px',
                              cursor: 'pointer'
                            }}
                            className="inline-flex items-center gap-1.5 shrink-0"
                          >
                            <FontAwesomeIcon icon={faEye} className="text-[10px]" />
                            <span>Detail</span>
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Desktop Table: Complaints */}
                <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr style={{ background: isDark ? '#121214' : '#FAFAFA', borderBottom: `1px solid ${borderColor}` }} className="font-mono text-[11px] text-neutral-400 uppercase">
                      <th className="py-3 px-4 font-semibold">SUMBER / LOKASI</th>
                      <th className="py-3 px-4 font-semibold">KELUHAN / LAPORAN</th>
                      <th className="py-3 px-4 font-semibold">NAMA PELAPOR</th>
                      <th className="py-3 px-4 font-semibold">STATUS</th>
                      <th className="py-3 px-4 font-semibold">PENANGANAN CLEANER</th>
                      <th className="py-3 px-4 font-semibold text-center">BUKTI FOTO</th>
                      <th className="py-3 px-4 font-semibold text-right">AKSI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {filteredComplaints.map(item => {
                      const isResolved = item.status === 'resolved'
                      const isInProgress = item.status === 'in_progress'

                      return (
                        <tr key={item.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/20 transition">
                          <td className="py-3.5 px-4">
                            <div className="font-bold" style={{ color: textPrimary }}>{item.room_name}</div>
                            <div className="text-[10px] font-mono text-neutral-400 mt-0.5">{item.room_token || 'QR General'}</div>
                          </td>

                          <td className="py-3.5 px-4 max-w-xs">
                            <div className="font-medium text-xs leading-relaxed" style={{ color: textPrimary }}>
                              {item.issue_description}
                            </div>
                            <div className="text-[10px] text-neutral-400 mt-1">
                              ID: #{item.id} • {formatWibTime(item.created_at)}
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="font-semibold" style={{ color: textPrimary }}>{item.reporter_name || 'Anonim'}</div>
                          </td>

                          <td className="py-3.5 px-4">
                            {isResolved ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                <FontAwesomeIcon icon={faCheckCircle} className="text-[9px]" />
                                Selesai
                              </span>
                            ) : isInProgress ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                                <FontAwesomeIcon icon={faClock} className="text-[9px]" />
                                Ditangani
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                                <FontAwesomeIcon icon={faExclamationTriangle} className="text-[9px]" />
                                Menunggu
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-4">
                            {isResolved ? (
                              <div>
                                <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  {item.resolved_by_name || 'Petugas Cleaning'}
                                </div>
                                {item.resolution_notes && (
                                  <div className="text-[11px] text-neutral-500 italic mt-0.5 line-clamp-1">
                                    &quot;{item.resolution_notes}&quot;
                                  </div>
                                )}
                                {item.resolved_at && (
                                  <div className="text-[10px] text-neutral-400 mt-0.5 font-mono">
                                    {formatWibTime(item.resolved_at)}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-neutral-400 italic">Belum ditangani</span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {item.photo_file ? (
                                <button
                                  type="button"
                                  onClick={() => setZoomImage({
                                    url: `/api/vendor-checklist/facility-reports/${item.id}/photo?type=issue`,
                                    title: `Foto Keluhan Pelapor`
                                  })}
                                  className="px-2 py-1 rounded bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-neutral-700 dark:text-neutral-300 font-mono text-[10px] font-semibold transition cursor-pointer"
                                  title="Lihat Foto Kendala"
                                >
                                  Kendala
                                </button>
                              ) : (
                                <span className="text-[10px] text-neutral-400 font-mono">Tanpa Foto</span>
                              )}
                              {item.resolution_photo_file && (
                                <button
                                  type="button"
                                  onClick={() => setZoomImage({
                                    url: `/api/vendor-checklist/facility-reports/${item.id}/photo?type=resolution`,
                                    title: `Bukti Penyelesaian`
                                  })}
                                  className="px-2 py-1 rounded bg-emerald-100 dark:bg-emerald-950 hover:bg-emerald-200 text-emerald-800 dark:text-emerald-300 font-mono text-[10px] font-bold transition cursor-pointer"
                                  title="Lihat Bukti Selesai"
                                >
                                  Selesai
                                </button>
                              )}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedComplaint(item)
                                setSupervisorNoteInput(item.resolution_notes || '')
                                setComplaintModalOpen(true)
                              }}
                              style={{
                                background: textPrimary,
                                color: isDark ? '#111111' : '#FFFFFF',
                                border: 'none',
                                borderRadius: '6px',
                                fontSize: '11px',
                                fontWeight: 600,
                                padding: '5px 12px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px'
                              }}
                            >
                              <FontAwesomeIcon icon={faEye} className="text-[10px]" />
                              Detail
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL: ATUR PETUGAS CLEANER PER RUANGAN (MISAL COMPUTER LAB -> SIAPA SAJA YANG MEMBERSIHKAN) ── */}
      <Modal
        isOpen={Boolean(editingRoomModal)}
        onClose={() => setEditingRoomModal(null)}
        title={`Atur Petugas Cleaning: ${editingRoomModal?.room_name || ''}`}
        size="md"
        zIndex="z-60"
      >
        {editingRoomModal && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b" style={{ borderColor }}>
              <p style={{ color: textSecondary }}>
                Pilih siapa yang membersihkan ruangan <strong>{editingRoomModal.room_name}</strong> (bisa 1 orang atau lebih dari 1):
              </p>
              {draftRoomCleaners.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftRoomCleaners([])}
                  className="px-2 py-1 rounded border text-[11px] font-mono cursor-pointer hover:opacity-80 shrink-0"
                  style={{ borderColor, color: textSecondary }}
                >
                  Kosongkan
                </button>
              )}
            </div>

            <div className="relative">
              <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 text-xs" />
              <input
                type="text"
                value={cleanerModalSearch}
                onChange={(e) => setCleanerModalSearch(e.target.value)}
                placeholder="Cari nama petugas cleaning..."
                className="w-full pl-8 pr-3 py-1.5 rounded border text-xs outline-none"
                style={{ background: cardBg, borderColor, color: textPrimary }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto p-1">
              {cleaners
                .filter(c => !cleanerModalSearch.trim() || (c.full_name || '').toLowerCase().includes(cleanerModalSearch.toLowerCase()))
                .map(c => {
                  const isChecked = draftRoomCleaners.includes(Number(c.user_id))
                  return (
                    <label
                      key={c.user_id}
                      onClick={() => toggleDraftCleaner(c.user_id)}
                      style={{
                        background: isChecked
                          ? (isDark ? 'rgba(37, 99, 235, 0.2)' : '#EFF6FF')
                          : (isDark ? '#141416' : '#F9FAFB'),
                        borderColor: isChecked ? '#3B82F6' : borderColor,
                        color: textPrimary
                      }}
                      className="p-2.5 rounded-lg border flex items-center gap-2.5 cursor-pointer transition select-none"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}}
                        className="rounded text-blue-600 cursor-pointer"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-xs truncate">{c.full_name}</div>
                        <div className="text-[10px] text-neutral-400 font-mono">
                          ID #{c.user_id}
                        </div>
                      </div>
                    </label>
                  )
                })}
            </div>

            <div className="flex items-center justify-between pt-3 border-t" style={{ borderColor }}>
              <span className="font-mono text-xs" style={{ color: textSecondary }}>
                Terpilih: <strong style={{ color: textPrimary }}>{draftRoomCleaners.length} Petugas</strong>
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingRoomModal(null)}
                  style={{
                    background: 'transparent',
                    color: textSecondary,
                    border: `1px solid ${borderColor}`,
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '7px 14px',
                    cursor: 'pointer'
                  }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveRoomCleaners}
                  disabled={savingRoomId === editingRoomModal.room_id}
                  style={{
                    background: textPrimary,
                    color: isDark ? '#111111' : '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '7px 16px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <FontAwesomeIcon icon={faSave} />
                  <span>{savingRoomId === editingRoomModal.room_id ? 'Menyimpan...' : 'Simpan Petugas'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* ── MODAL: GENERAL QR PELAPOR ── */}
      <Modal
        isOpen={generalQrModalOpen}
        onClose={() => setGeneralQrModalOpen(false)}
        title="QR Code General — Khusus Pelapor"
        size="md"
      >
        <div className="space-y-4">
          <div className="p-3 rounded-lg border text-xs" style={{ background: isDark ? '#141416' : '#F8FAFC', borderColor }}>
            <div className="font-semibold mb-1.5" style={{ color: textPrimary }}>
              URL Tujuan Saat Pelapor Scan QR:
            </div>
            <input
              type="text"
              value={targetReportUrl}
              onChange={(e) => setTargetReportUrl(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded border outline-none"
              style={{ background: cardBg, borderColor, color: textPrimary }}
            />
            <div className="flex items-center justify-between gap-2 mt-2">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setTargetReportUrl('https://ccs.sch.id/reportfacility')}
                  className="text-[10px] font-mono px-2 py-0.5 rounded border hover:opacity-80 cursor-pointer"
                  style={{ borderColor, color: textSecondary }}
                >
                  https://ccs.sch.id/reportfacility
                </button>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px]" style={{ color: textSecondary }}>Lembar:</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={printCopies}
                  onChange={(e) => setPrintCopies(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                  className="w-14 px-2 py-1 text-xs font-mono rounded border text-center"
                  style={{ background: cardBg, borderColor, color: textPrimary }}
                />
              </div>
            </div>
          </div>

          <GeneralReporterStickerCard
            qrUrl={generalQrDataUrl}
            targetUrl={targetReportUrl}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t" style={{ borderColor }}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(targetReportUrl)
                  setCopiedQrUrl(true)
                  setTimeout(() => setCopiedQrUrl(false), 2000)
                }}
                style={{
                  background: 'transparent',
                  border: `1px solid ${borderColor}`,
                  color: textPrimary,
                  borderRadius: '6px',
                  padding: '6px 10px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FontAwesomeIcon icon={copiedQrUrl ? faCheck : faCopy} className={copiedQrUrl ? 'text-emerald-600' : 'text-neutral-400'} />
                <span>{copiedQrUrl ? 'Tersalin' : 'Salin URL'}</span>
              </button>

              <a
                href={targetReportUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  background: 'transparent',
                  border: `1px solid ${borderColor}`,
                  color: isDark ? '#60A5FA' : '#0284C7',
                  borderRadius: '6px',
                  padding: '6px 10px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  textDecoration: 'none'
                }}
              >
                <FontAwesomeIcon icon={faExternalLinkAlt} />
                <span>Buka Web CCS</span>
              </a>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    setGeneratingPdf(true)
                    await generateGeneralReporterPDF({ targetUrl: targetReportUrl, copies: printCopies, action: 'download' })
                  } finally {
                    setGeneratingPdf(false)
                  }
                }}
                disabled={generatingPdf}
                style={{
                  background: 'transparent',
                  border: `1px solid ${borderColor}`,
                  color: textPrimary,
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FontAwesomeIcon icon={faFilePdf} style={{ color: '#DC2626' }} />
                <span>Unduh PDF</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    setGeneratingPdf(true)
                    await generateGeneralReporterPDF({ targetUrl: targetReportUrl, copies: printCopies, action: 'print' })
                  } finally {
                    setGeneratingPdf(false)
                  }
                }}
                disabled={generatingPdf}
                style={{
                  background: textPrimary,
                  color: isDark ? '#111111' : '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '6px 14px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FontAwesomeIcon icon={generatingPdf ? faSpinner : faPrint} className={generatingPdf ? 'animate-spin' : ''} />
                <span>Cetak PDF ({printCopies} Lembar)</span>
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* ── MODAL: INSPEKSI CHECKLIST ── */}
      <Modal
        isOpen={inspectionModalOpen}
        onClose={() => setInspectionModalOpen(false)}
        title={`Inspeksi Kebersihan: ${activeItem?.room_name || ''}${activeItem?.is_custom ? ' (Area Lainnya)' : ''}`}
        size="lg"
      >
        {activeItem?.checklist ? (
          <div className="space-y-4 text-xs">
            {/* Meta Strip */}
            <div
              style={{ background: isDark ? '#141416' : '#F9F9F8', border: `1px solid ${borderColor}`, borderRadius: '6px' }}
              className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-[11px]"
            >
              <div>
                <span className="text-neutral-400 block text-[10px]">PETUGAS VENDOR:</span>
                <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                  <span className="font-bold">{activeItem.checklist.vendor_worker_name}</span>
                  {isChecklistReliever(activeItem.checklist) && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                      RELIEVER
                    </span>
                  )}
                  {activeItem.checklist.covered_for_name && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                      Gantikan: {activeItem.checklist.covered_for_name}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <span className="text-neutral-400 block text-[10px]">MULAI:</span>
                <span>{formatWibTime(activeItem.checklist.start_time)}</span>
              </div>
              <div>
                <span className="text-neutral-400 block text-[10px]">SELESAI:</span>
                <span>{formatWibTime(activeItem.checklist.end_time)}</span>
              </div>
              <div>
                <span className="text-neutral-400 block text-[10px]">JADWAL PIC:</span>
                <span className="font-bold text-blue-600 dark:text-blue-400">
                  {activeItem.is_custom
                    ? 'Area Tambahan (Non-Master)'
                    : activeItem.assigned_cleaners && activeItem.assigned_cleaners.length > 0
                    ? activeItem.assigned_cleaners.map(c => c.full_name).join(', ')
                    : '—'}
                </span>
              </div>
            </div>

            {activeItem.checklist.notes && (
              <div style={{ background: isDark ? '#141416' : '#F4F7FB', border: `1px solid ${borderColor}`, borderRadius: '6px' }} className="p-3">
                <span className="font-bold text-blue-600 dark:text-blue-400 font-mono text-[10px]">CATATAN PETUGAS:</span>
                <p className="mt-0.5">{activeItem.checklist.notes}</p>
              </div>
            )}

            {/* SIDE-BY-SIDE PHOTO COMPARISON */}
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-2">
                HASIL PEMERIKSAAN FOTO KAMERA (BEFORE &amp; AFTER)
              </div>

              <div className={`grid gap-3 ${activeItem.checklist.image_revision_file ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
                {/* 1. Before */}
                <div className="space-y-1">
                  <div className="font-mono text-[11px] font-bold text-neutral-600 dark:text-neutral-300 flex items-center justify-between">
                    <span>1. SEBELUM (BEFORE)</span>
                    <span className="text-[10px] text-neutral-400 cursor-pointer">Klik zoom</span>
                  </div>
                  <div
                    onClick={() => {
                      if (activeItem.checklist.image_before_file && !photoLoadErrors[`chk_${activeItem.checklist.id}_before`]) {
                        setZoomImage({
                          url: `/api/vendor-checklist/${activeItem.checklist.id}/photo?type=before&v=${photoRetryKey}`,
                          title: 'Foto Sebelum (Before)'
                        })
                      }
                    }}
                    className="rounded overflow-hidden bg-black aspect-4/3 cursor-pointer border border-neutral-700 relative group flex items-center justify-center"
                  >
                    {activeItem.checklist.image_before_file ? (
                      photoLoadErrors[`chk_${activeItem.checklist.id}_before`] ? (
                        <div className="p-4 text-center text-neutral-400 space-y-2" onClick={(e) => e.stopPropagation()}>
                          <div className="font-mono text-[11px] text-rose-400">Gagal memuat foto hosting</div>
                          <button
                            type="button"
                            onClick={() => handleRetryPhoto(`chk_${activeItem.checklist.id}_before`)}
                            className="px-3 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-white font-mono text-[11px] cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <FontAwesomeIcon icon={faRotateRight} className="text-[10px]" />
                            <span>Coba Lagi</span>
                          </button>
                        </div>
                      ) : (
                        <img
                          key={`chk_${activeItem.checklist.id}_before_${photoRetryKey}`}
                          src={`/api/vendor-checklist/${activeItem.checklist.id}/photo?type=before&v=${photoRetryKey}`}
                          alt="Before"
                          className="w-full h-full object-contain"
                          onError={() => {
                            setPhotoLoadErrors(prev => ({ ...prev, [`chk_${activeItem.checklist.id}_before`]: true }))
                          }}
                        />
                      )
                    ) : (
                      <div className="h-full flex items-center justify-center text-neutral-500 font-mono text-xs">
                        Tidak ada foto
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. After */}
                <div className="space-y-1">
                  <div className="font-mono text-[11px] font-bold text-neutral-600 dark:text-neutral-300 flex items-center justify-between">
                    <span>2. SESUDAH (AFTER)</span>
                    <span className="text-[10px] text-neutral-400 cursor-pointer">Klik zoom</span>
                  </div>
                  <div
                    onClick={() => {
                      if (activeItem.checklist.image_after_file && !photoLoadErrors[`chk_${activeItem.checklist.id}_after`]) {
                        setZoomImage({
                          url: `/api/vendor-checklist/${activeItem.checklist.id}/photo?type=after&v=${photoRetryKey}`,
                          title: 'Foto Sesudah (After)'
                        })
                      }
                    }}
                    className="rounded overflow-hidden bg-black aspect-4/3 cursor-pointer border border-neutral-700 relative group flex items-center justify-center"
                  >
                    {activeItem.checklist.image_after_file ? (
                      photoLoadErrors[`chk_${activeItem.checklist.id}_after`] ? (
                        <div className="p-4 text-center text-neutral-400 space-y-2" onClick={(e) => e.stopPropagation()}>
                          <div className="font-mono text-[11px] text-rose-400">Gagal memuat foto hosting</div>
                          <button
                            type="button"
                            onClick={() => handleRetryPhoto(`chk_${activeItem.checklist.id}_after`)}
                            className="px-3 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-white font-mono text-[11px] cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <FontAwesomeIcon icon={faRotateRight} className="text-[10px]" />
                            <span>Coba Lagi</span>
                          </button>
                        </div>
                      ) : (
                        <img
                          key={`chk_${activeItem.checklist.id}_after_${photoRetryKey}`}
                          src={`/api/vendor-checklist/${activeItem.checklist.id}/photo?type=after&v=${photoRetryKey}`}
                          alt="After"
                          className="w-full h-full object-contain"
                          onError={() => {
                            setPhotoLoadErrors(prev => ({ ...prev, [`chk_${activeItem.checklist.id}_after`]: true }))
                          }}
                        />
                      )
                    ) : (
                      <div className="h-full flex items-center justify-center text-neutral-500 font-mono text-xs">
                        Belum diunggah
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Revision (if any) */}
                {activeItem.checklist.image_revision_file && (
                  <div className="space-y-1">
                    <div className="font-mono text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center justify-between">
                      <span>3. HASIL REVISI</span>
                      <span className="text-[10px] text-neutral-400 cursor-pointer">Klik zoom</span>
                    </div>
                    <div
                      onClick={() => {
                        if (!photoLoadErrors[`chk_${activeItem.checklist.id}_rev`]) {
                          setZoomImage({
                            url: `/api/vendor-checklist/${activeItem.checklist.id}/photo?type=revision&v=${photoRetryKey}`,
                            title: 'Foto Hasil Revisi'
                          })
                        }
                      }}
                      className="rounded overflow-hidden bg-black aspect-4/3 cursor-pointer border-2 border-rose-500 relative group flex items-center justify-center"
                    >
                      {photoLoadErrors[`chk_${activeItem.checklist.id}_rev`] ? (
                        <div className="p-4 text-center text-neutral-400 space-y-2" onClick={(e) => e.stopPropagation()}>
                          <div className="font-mono text-[11px] text-rose-400">Gagal memuat foto hosting</div>
                          <button
                            type="button"
                            onClick={() => handleRetryPhoto(`chk_${activeItem.checklist.id}_rev`)}
                            className="px-3 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-white font-mono text-[11px] cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <FontAwesomeIcon icon={faRotateRight} className="text-[10px]" />
                            <span>Coba Lagi</span>
                          </button>
                        </div>
                      ) : (
                        <img
                          key={`chk_${activeItem.checklist.id}_rev_${photoRetryKey}`}
                          src={`/api/vendor-checklist/${activeItem.checklist.id}/photo?type=revision&v=${photoRetryKey}`}
                          alt="Revision"
                          className="w-full h-full object-contain"
                          onError={() => {
                            setPhotoLoadErrors(prev => ({ ...prev, [`chk_${activeItem.checklist.id}_rev`]: true }))
                          }}
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* SUPERVISOR ACTIONS */}
            <div
              style={{ background: isDark ? '#141416' : '#F9F9F8', border: `1px solid ${borderColor}`, borderRadius: '6px' }}
              className="p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="font-bold text-neutral-700 dark:text-neutral-300">
                  KEPUTUSAN SUPERVISOR
                </span>
                {!isSupervisor && (
                  <span className="text-neutral-400 italic">Hanya supervisor yang berwenang</span>
                )}
              </div>

              <div>
                <label className="text-[11px] font-mono text-neutral-500 block mb-1">
                  CATATAN / INSTRUKSI REVISI (Wajib diisi jika minta revisi):
                </label>
                <textarea
                  value={reviewNoteInput}
                  onChange={(e) => setReviewNoteInput(e.target.value)}
                  placeholder="Ketik catatan perbaikan jika ruangan perlu dibersihkan ulang..."
                  rows={2}
                  disabled={!isSupervisor || reviewActionLoading}
                  style={{ background: cardBg, borderColor, color: textPrimary }}
                  className="w-full p-2.5 rounded text-xs border focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {isSupervisor ? (
                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t" style={{ borderColor }}>
                  <button
                    onClick={() => handleReviewAction('rejected')}
                    disabled={reviewActionLoading}
                    style={{
                      background: 'transparent',
                      color: textSecondary,
                      border: `1px solid ${borderColor}`,
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '8px 12px',
                      cursor: 'pointer'
                    }}
                    className="w-full sm:w-auto flex items-center justify-center"
                  >
                    Tolak
                  </button>

                  <button
                    onClick={() => handleReviewAction('revision')}
                    disabled={reviewActionLoading}
                    style={{
                      background: '#E11D48',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '8px 14px',
                      cursor: 'pointer'
                    }}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5"
                  >
                    <FontAwesomeIcon icon={faExclamationTriangle} className="text-[10px]" />
                    Minta Revisi Petugas
                  </button>

                  <button
                    onClick={() => handleReviewAction('approved')}
                    disabled={reviewActionLoading}
                    style={{
                      background: '#16A34A',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '8px 16px',
                      cursor: 'pointer'
                    }}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5"
                  >
                    <FontAwesomeIcon icon={faCheckCircle} className="text-[10px]" />
                    Setujui (Approve)
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-neutral-400 text-center py-1 italic">
                  Akun Anda saat ini berstatus viewer (bukan supervisor).
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="text-center py-8 text-neutral-400 text-xs">
            Belum ada data checklist untuk ruangan ini.
          </div>
        )}
      </Modal>

      {/* ── MODAL: IMAGE ZOOM LIGHTBOX ── */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-60 bg-black/90 backdrop-blur-xs flex flex-col items-center justify-center p-4 cursor-pointer"
          onClick={() => setZoomImage(null)}
        >
          <div className="max-w-4xl w-full flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
            <div className="w-full flex items-center justify-between text-white pb-3 px-2 font-mono text-xs">
              <span>{zoomImage.title}</span>
              <button
                onClick={() => setZoomImage(null)}
                className="text-white hover:text-rose-400 font-bold px-2 py-1 cursor-pointer"
              >
                ✕ TUTUP
              </button>
            </div>
            <div className="relative max-h-[80vh] overflow-auto rounded bg-black border border-neutral-800 p-2">
              <img
                src={zoomImage.url}
                alt={zoomImage.title}
                className="max-h-[75vh] w-auto max-w-full rounded object-contain mx-auto"
              />
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: PENGATURAN ROLE SUPERVISOR (ADMIN ONLY) ── */}
      <Modal
        isOpen={rolesModalOpen}
        onClose={() => setRolesModalOpen(false)}
        title="Pengaturan Role Supervisor Checklist Vendor"
        size="md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-neutral-500">
            Pilih role pengguna yang diizinkan untuk memeriksa dan menyetujui hasil kebersihan vendor:
          </p>

          <div className="max-h-64 overflow-y-auto space-y-2 border rounded p-3" style={{ borderColor }}>
            {allRoles.map(r => {
              const checked = selectedRoleIds.includes(r.role_id)
              return (
                <label
                  key={r.role_id}
                  className="flex items-center space-x-2.5 p-2 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer transition"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedRoleIds([...selectedRoleIds, r.role_id])
                      } else {
                        setSelectedRoleIds(selectedRoleIds.filter(id => id !== r.role_id))
                      }
                    }}
                    className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4"
                  />
                  <div className="flex-1">
                    <span className="font-semibold" style={{ color: textPrimary }}>
                      {r.role_name}
                    </span>
                    <span className="text-[10px] text-neutral-400 ml-2 font-mono">
                      (ID: {r.role_id})
                    </span>
                  </div>
                </label>
              )
            })}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t" style={{ borderColor }}>
            <button
              onClick={() => setRolesModalOpen(false)}
              style={{
                background: 'transparent',
                color: textSecondary,
                border: `1px solid ${borderColor}`,
                borderRadius: '4px',
                fontSize: '12px',
                fontWeight: 600,
                padding: '7px 14px',
                cursor: 'pointer'
              }}
            >
              Batal
            </button>
            <button
              onClick={handleSaveRoles}
              disabled={savingRoles}
              style={{
                background: textPrimary,
                color: isDark ? '#111111' : '#FFFFFF',
                border: 'none',
                borderRadius: '4px',
                fontSize: '12px',
                fontWeight: 600,
                padding: '7px 16px',
                cursor: 'pointer'
              }}
            >
              {savingRoles ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        </div>
      </Modal>

      {/* ── MODAL: DETAIL & INSPEKSI KOMPLAIN FASILITAS ── */}
      <Modal
        isOpen={complaintModalOpen}
        onClose={() => setComplaintModalOpen(false)}
        title={`Inspeksi Komplain: ${selectedComplaint?.room_name || ''}`}
        size="lg"
      >
        {selectedComplaint && (
          <div className="space-y-4 text-xs">
            {/* Meta Strip */}
            <div
              style={{ background: isDark ? '#141416' : '#F9F9F8', border: `1px solid ${borderColor}`, borderRadius: '6px' }}
              className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-[11px]"
            >
              <div>
                <span className="text-neutral-400 block text-[10px]">PELAPOR:</span>
                <span className="font-bold">{selectedComplaint.reporter_name || 'Anonim'}</span>
              </div>
              <div>
                <span className="text-neutral-400 block text-[10px]">WAKTU LAPOR:</span>
                <span>{formatWibTime(selectedComplaint.created_at)}</span>
              </div>
              <div>
                <span className="text-neutral-400 block text-[10px]">STATUS:</span>
                <span className="font-bold uppercase tracking-wider">
                  {selectedComplaint.status === 'resolved' ? 'SELESAI' : selectedComplaint.status === 'in_progress' ? 'SEDANG DITANGANI' : 'MENUNGGU'}
                </span>
              </div>
              <div>
                <span className="text-neutral-400 block text-[10px]">PETUGAS CLEANING:</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {selectedComplaint.resolved_by_name || '—'}
                </span>
              </div>
            </div>

            {/* Issue Description Box */}
            <div style={{ background: isDark ? '#141416' : '#FEF8EE', border: `1px solid ${borderColor}`, borderRadius: '6px' }} className="p-3">
              <span className="font-bold text-amber-600 font-mono text-[10px]">DESKRIPSI KELUHAN / KERUSAKAN:</span>
              <p className="mt-1 text-sm leading-relaxed" style={{ color: textPrimary }}>
                {selectedComplaint.issue_description}
              </p>
            </div>

            {/* SIDE-BY-SIDE PHOTO COMPARISON */}
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-2">
                HASIL PEMERIKSAAN FOTO (OPSIONAL PELAPOR vs BUKTI PENYELESAIAN CLEANER)
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 1. Foto Kendala */}
                <div className="space-y-1">
                  <div className="font-mono text-[11px] font-bold text-neutral-600 dark:text-neutral-300 flex items-center justify-between">
                    <span>1. FOTO KENDALA (PELAPOR)</span>
                    <span className="text-[10px] text-neutral-400">Klik zoom</span>
                  </div>
                  <div
                    onClick={() => {
                      if (selectedComplaint.photo_file && !photoLoadErrors[`complaint_${selectedComplaint.id}_issue`]) {
                        setZoomImage({
                          url: `/api/vendor-checklist/facility-reports/${selectedComplaint.id}/photo?type=issue&v=${photoRetryKey}`,
                          title: `Foto Kendala Pelapor`
                        })
                      }
                    }}
                    className="rounded overflow-hidden bg-black aspect-4/3 cursor-pointer border border-neutral-700 relative group flex items-center justify-center"
                  >
                    {selectedComplaint.photo_file ? (
                      photoLoadErrors[`complaint_${selectedComplaint.id}_issue`] ? (
                        <div className="p-4 text-center text-neutral-400 space-y-2" onClick={(e) => e.stopPropagation()}>
                          <div className="font-mono text-[11px] text-rose-400">Koneksi hosting sempat terputus</div>
                          <button
                            type="button"
                            onClick={() => handleRetryPhoto(`complaint_${selectedComplaint.id}_issue`)}
                            className="px-3 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-white font-mono text-[11px] cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <FontAwesomeIcon icon={faRotateRight} className="text-[10px]" />
                            <span>Coba Lagi</span>
                          </button>
                        </div>
                      ) : (
                        <img
                          key={`complaint_${selectedComplaint.id}_issue_${photoRetryKey}`}
                          src={`/api/vendor-checklist/facility-reports/${selectedComplaint.id}/photo?type=issue&v=${photoRetryKey}`}
                          alt="Foto Kendala"
                          className="w-full h-full object-contain"
                          onError={() => {
                            setPhotoLoadErrors(prev => ({ ...prev, [`complaint_${selectedComplaint.id}_issue`]: true }))
                          }}
                        />
                      )
                    ) : (
                      <div className="h-full flex items-center justify-center text-neutral-500 font-mono text-xs">
                        Pelapor tidak melampirkan foto
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. Foto Penyelesaian */}
                <div className="space-y-1">
                  <div className="font-mono text-[11px] font-bold text-neutral-600 dark:text-neutral-300 flex items-center justify-between">
                    <span>2. BUKTI PENYELESAIAN (CLEANER)</span>
                    <span className="text-[10px] text-neutral-400">Klik zoom</span>
                  </div>
                  <div
                    onClick={() => {
                      if (selectedComplaint.resolution_photo_file && !photoLoadErrors[`complaint_${selectedComplaint.id}_resolution`]) {
                        setZoomImage({
                          url: `/api/vendor-checklist/facility-reports/${selectedComplaint.id}/photo?type=resolution&v=${photoRetryKey}`,
                          title: `Bukti Penyelesaian`
                        })
                      }
                    }}
                    className="rounded overflow-hidden bg-black aspect-4/3 cursor-pointer border border-neutral-700 relative group flex items-center justify-center"
                  >
                    {selectedComplaint.resolution_photo_file ? (
                      photoLoadErrors[`complaint_${selectedComplaint.id}_resolution`] ? (
                        <div className="p-4 text-center text-neutral-400 space-y-2" onClick={(e) => e.stopPropagation()}>
                          <div className="font-mono text-[11px] text-rose-400">Koneksi hosting sempat terputus</div>
                          <button
                            type="button"
                            onClick={() => handleRetryPhoto(`complaint_${selectedComplaint.id}_resolution`)}
                            className="px-3 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-white font-mono text-[11px] cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <FontAwesomeIcon icon={faRotateRight} className="text-[10px]" />
                            <span>Coba Lagi</span>
                          </button>
                        </div>
                      ) : (
                        <img
                          key={`complaint_${selectedComplaint.id}_resolution_${photoRetryKey}`}
                          src={`/api/vendor-checklist/facility-reports/${selectedComplaint.id}/photo?type=resolution&v=${photoRetryKey}`}
                          alt="Bukti Selesai"
                          className="w-full h-full object-contain"
                          onError={() => {
                            setPhotoLoadErrors(prev => ({ ...prev, [`complaint_${selectedComplaint.id}_resolution`]: true }))
                          }}
                        />
                      )
                    ) : (
                      <div className="h-full flex items-center justify-center text-neutral-500 font-mono text-xs">
                        Belum ada bukti selesai
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Resolution Notes Box */}
            {selectedComplaint.resolution_notes && (
              <div style={{ background: isDark ? '#141416' : '#ECFDF5', border: `1px solid ${borderColor}`, borderRadius: '6px' }} className="p-3">
                <span className="font-bold text-emerald-600 font-mono text-[10px]">CATATAN PENANGANAN CLEANER:</span>
                <p className="mt-0.5 text-xs text-neutral-700 dark:text-neutral-300">{selectedComplaint.resolution_notes}</p>
              </div>
            )}

            {/* Supervisor Action Box */}
            {isSupervisor && (
              <div style={{ background: isDark ? '#141416' : '#F9F9F8', border: `1px solid ${borderColor}`, borderRadius: '6px' }} className="p-3 space-y-2">
                <div className="font-bold text-[11px]" style={{ color: textPrimary }}>
                  Tindakan Supervisor:
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedComplaint.status !== 'resolved' && (
                    <button
                      type="button"
                      disabled={complaintActionLoading}
                      onClick={() => handleUpdateComplaintStatus(selectedComplaint.id, 'resolved')}
                      className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition cursor-pointer"
                    >
                      <FontAwesomeIcon icon={faCheckCircle} className="mr-1.5" />
                      Tandai Selesai (Resolve)
                    </button>
                  )}

                  {selectedComplaint.status === 'pending' && (
                    <button
                      type="button"
                      disabled={complaintActionLoading}
                      onClick={() => handleUpdateComplaintStatus(selectedComplaint.id, 'in_progress')}
                      className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition cursor-pointer"
                    >
                      <FontAwesomeIcon icon={faClock} className="mr-1.5" />
                      Tandai Sedang Ditangani
                    </button>
                  )}

                  {selectedComplaint.status === 'resolved' && (
                    <button
                      type="button"
                      disabled={complaintActionLoading}
                      onClick={() => handleUpdateComplaintStatus(selectedComplaint.id, 'pending')}
                      className="px-3 py-1.5 rounded bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 text-neutral-800 dark:text-neutral-200 font-semibold text-xs transition cursor-pointer"
                    >
                      <FontAwesomeIcon icon={faRotateRight} className="mr-1.5" />
                      Buka Kembali Komplain (Re-open)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* ── MODAL DETAIL TUGAS CLEANER PADA HARI TERTENTU ── */}
      <Modal
        isOpen={Boolean(cleanerDayModal)}
        onClose={() => setCleanerDayModal(null)}
        title={cleanerDayModal ? `Detail Tugas: ${cleanerDayModal.cleaner.full_name}` : ''}
        size="lg"
      >
        {cleanerDayModal && (
          <div className="space-y-4">
            {/* Header info */}
            <div
              className="p-3.5 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border"
              style={{ background: isDark ? '#141416' : '#F9F9F8', borderColor }}
            >
              <div>
                <div className="font-bold text-sm" style={{ color: textPrimary }}>
                  {cleanerDayModal.cleaner.full_name}
                </div>
                <div className="text-xs text-neutral-400 font-mono mt-0.5">
                  Hari: <strong className="text-neutral-700 dark:text-neutral-200">{cleanerDayModal.day.dayName}, {cleanerDayModal.day.formatted} {cleanerDayModal.day.dateStr.slice(0, 4)}</strong>
                  {cleanerDayModal.day.isToday && (
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                      HARI INI
                    </span>
                  )}
                </div>
              </div>

              {/* Status pills */}
              <div className="flex items-center gap-1.5 flex-wrap text-xs font-mono">
                <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  {cleanerDayModal.day.approved} Disetujui
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  {cleanerDayModal.day.pendingReview} Under Review
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                  {cleanerDayModal.day.notStarted} Belum Lapor
                </span>
                {cleanerDayModal.day.customCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    +{cleanerDayModal.day.customCount} Area Lainnya
                  </span>
                )}
              </div>
            </div>

            {/* List Ruangan Table / Mobile Cards */}
            {cleanerDayModal.day.rooms.length > 0 && (
            <div className="border rounded-lg overflow-hidden" style={{ borderColor }}>
              {/* Mobile Cards */}
              <div className="md:hidden divide-y max-h-[45vh] overflow-y-auto" style={{ borderColor }}>
                {cleanerDayModal.day.rooms.map(r => (
                  <div key={r.room_id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-xs leading-snug" style={{ color: textPrimary }}>
                          {r.room_name}
                        </div>
                        {r.checklist && (isChecklistReliever(r.checklist) || isChecklistCoverage(r.checklist) || r.checklist.vendor_worker_name !== cleanerDayModal.cleaner.full_name) && (
                          <div className="flex items-center gap-1.5 flex-wrap mt-1">
                            <span className="text-[10px] font-mono text-neutral-500">
                              Oleh: <strong>{r.checklist.vendor_worker_name}</strong>
                            </span>
                            {isChecklistReliever(r.checklist) && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                RELIEVER
                              </span>
                            )}
                            {r.checklist.covered_for_name && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                Gantikan: {r.checklist.covered_for_name}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="shrink-0">{renderStatusBadge(r.status)}</div>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-neutral-400">
                      <span>
                        {r.checklist?.end_time
                          ? `Selesai ${formatWibTime(r.checklist.end_time)}`
                          : r.checklist?.start_time
                          ? `Mulai ${formatWibTime(r.checklist.start_time)}`
                          : 'Belum ada foto'}
                      </span>
                      {r.checklist && (
                        <div className="flex items-center gap-1.5">
                          {r.checklist.image_before_file && (
                            <button
                              type="button"
                              onClick={() => openInspection(r)}
                              className="px-2 py-0.5 rounded border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold text-[10px] cursor-pointer"
                            >
                              Before
                            </button>
                          )}
                          {r.checklist.image_after_file && (
                            <button
                              type="button"
                              onClick={() => openInspection(r)}
                              className="px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-[10px] cursor-pointer"
                            >
                              After
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCleanerDayModal(null)
                              openInspection(r)
                            }}
                            className="px-2.5 py-1 rounded border text-[11px] font-sans font-semibold cursor-pointer"
                            style={{ borderColor, color: textPrimary }}
                          >
                            {r.status === 'pending_review' ? 'Tinjau' : 'Detail'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto max-h-[50vh]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b font-mono text-[11px] uppercase tracking-wider" style={{ borderColor, background: isDark ? '#141416' : '#F4F4F3', color: textSecondary }}>
                      <th className="py-2.5 px-3">RUANGAN</th>
                      <th className="py-2.5 px-3">STATUS</th>
                      <th className="py-2.5 px-3">JAM SELESAI</th>
                      <th className="py-2.5 px-3">BUKTI FOTO</th>
                      <th className="py-2.5 px-3 text-right">AKSI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor }}>
                    {cleanerDayModal.day.rooms.map(r => (
                      <tr key={r.room_id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30">
                        <td className="py-2.5 px-3 font-semibold" style={{ color: textPrimary }}>
                          <div>{r.room_name}</div>
                          {r.checklist && (isChecklistReliever(r.checklist) || isChecklistCoverage(r.checklist) || r.checklist.vendor_worker_name !== cleanerDayModal.cleaner.full_name) && (
                            <div className="flex items-center gap-1.5 flex-wrap mt-1">
                              <span className="text-[10px] font-mono font-normal text-neutral-500">
                                Oleh: <strong className="text-neutral-700 dark:text-neutral-300">{r.checklist.vendor_worker_name}</strong>
                              </span>
                              {isChecklistReliever(r.checklist) && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                  RELIEVER
                                </span>
                              )}
                              {r.checklist.covered_for_name && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                  Gantikan: {r.checklist.covered_for_name}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {renderStatusBadge(r.status)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-neutral-400">
                          {r.checklist?.end_time
                            ? formatWibTime(r.checklist.end_time)
                            : r.checklist?.start_time
                            ? formatWibTime(r.checklist.start_time)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          {r.checklist ? (
                            <div className="flex items-center gap-1.5 font-mono text-[10px]">
                              {r.checklist.image_before_file && (
                                <button
                                  type="button"
                                  onClick={() => openInspection(r)}
                                  className="px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold hover:opacity-80 cursor-pointer"
                                >
                                  Before
                                </button>
                              )}
                              {r.checklist.image_after_file && (
                                <button
                                  type="button"
                                  onClick={() => openInspection(r)}
                                  className="px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold hover:opacity-80 cursor-pointer"
                                >
                                  After
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="font-mono text-neutral-400 italic">Belum ada foto</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {r.checklist ? (
                            <button
                              type="button"
                              onClick={() => {
                                setCleanerDayModal(null)
                                openInspection(r)
                              }}
                              className="px-2.5 py-1 rounded border text-[11px] font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                              style={{ borderColor, color: textPrimary }}
                            >
                              {r.status === 'pending_review' ? 'Tinjau' : 'Detail'}
                            </button>
                          ) : (
                            <span className="text-[11px] text-neutral-400 italic">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            )}

            {/* List Area / Ruangan Tambahan (Lain-lain) */}
            {cleanerDayModal.day.customAreas && cleanerDayModal.day.customAreas.length > 0 && (
              <div className="border rounded-lg overflow-hidden" style={{ borderColor }}>
                <div className="px-3 py-2 border-b font-mono text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/30" style={{ borderColor }}>
                  Area / Ruangan Tambahan (Lain-lain) — {cleanerDayModal.day.customAreas.length} Laporan
                </div>
                {/* Mobile Cards: Custom Areas */}
                <div className="md:hidden divide-y max-h-[35vh] overflow-y-auto" style={{ borderColor }}>
                  {cleanerDayModal.day.customAreas.map(cItem => (
                    <div key={cItem.key} className="p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-xs leading-snug" style={{ color: textPrimary }}>{cItem.room_name}</div>
                          {cItem.checklist?.notes && (
                            <div className="text-[11px] text-neutral-400 mt-0.5 line-clamp-2">{cItem.checklist.notes}</div>
                          )}
                        </div>
                        <div className="shrink-0">{renderStatusBadge(cItem.status)}</div>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-neutral-400">
                        <span>
                          {cItem.checklist?.end_time
                            ? `Selesai ${formatWibTime(cItem.checklist.end_time)}`
                            : cItem.checklist?.start_time
                            ? `Mulai ${formatWibTime(cItem.checklist.start_time)}`
                            : '—'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {cItem.checklist?.image_before_file && (
                            <button
                              type="button"
                              onClick={() => openInspection(cItem)}
                              className="px-2 py-0.5 rounded border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold text-[10px] cursor-pointer"
                            >
                              Before
                            </button>
                          )}
                          {cItem.checklist?.image_after_file && (
                            <button
                              type="button"
                              onClick={() => openInspection(cItem)}
                              className="px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-[10px] cursor-pointer"
                            >
                              After
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCleanerDayModal(null)
                              openInspection(cItem)
                            }}
                            className="px-2.5 py-1 rounded border text-[11px] font-sans font-semibold cursor-pointer"
                            style={{ borderColor, color: textPrimary }}
                          >
                            {cItem.status === 'pending_review' ? 'Tinjau' : 'Detail'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                {/* Desktop Table: Custom Areas */}
                <div className="hidden md:block overflow-x-auto max-h-[35vh]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b font-mono text-[11px] uppercase tracking-wider" style={{ borderColor, background: isDark ? '#141416' : '#F4F4F3', color: textSecondary }}>
                        <th className="py-2.5 px-3">NAMA AREA</th>
                        <th className="py-2.5 px-3">STATUS</th>
                        <th className="py-2.5 px-3">JAM SELESAI</th>
                        <th className="py-2.5 px-3">BUKTI FOTO</th>
                        <th className="py-2.5 px-3 text-right">AKSI</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor }}>
                      {cleanerDayModal.day.customAreas.map(cItem => (
                        <tr key={cItem.key} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold" style={{ color: textPrimary }}>{cItem.room_name}</div>
                            {cItem.checklist?.notes && (
                              <div className="text-[11px] text-neutral-400 mt-0.5 line-clamp-1">{cItem.checklist.notes}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {renderStatusBadge(cItem.status)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-neutral-400">
                            {cItem.checklist?.end_time
                              ? formatWibTime(cItem.checklist.end_time)
                              : cItem.checklist?.start_time
                              ? formatWibTime(cItem.checklist.start_time)
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5 font-mono text-[10px]">
                              {cItem.checklist?.image_before_file && (
                                <button
                                  type="button"
                                  onClick={() => openInspection(cItem)}
                                  className="px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold hover:opacity-80 cursor-pointer"
                                >
                                  Before
                                </button>
                              )}
                              {cItem.checklist?.image_after_file && (
                                <button
                                  type="button"
                                  onClick={() => openInspection(cItem)}
                                  className="px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold hover:opacity-80 cursor-pointer"
                                >
                                  After
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setCleanerDayModal(null)
                                openInspection(cItem)
                              }}
                              className="px-2.5 py-1 rounded border text-[11px] font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                              style={{ borderColor, color: textPrimary }}
                            >
                              {cItem.status === 'pending_review' ? 'Tinjau' : 'Detail'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Modal footer buttons */}
            <div className="flex items-center justify-end pt-2 border-t" style={{ borderColor }}>
              <button
                type="button"
                onClick={() => setCleanerDayModal(null)}
                className="px-4 py-1.5 rounded bg-neutral-800 hover:bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 text-xs font-semibold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── MODAL: KELOLA PENUGASAN PETUGAS RUANGAN (ROOM PIC) ── */}
      <Modal
        isOpen={manageAssignmentsModalOpen}
        onClose={() => setManageAssignmentsModalOpen(false)}
        title="Atur & Kelola Penugasan Petugas Ruangan"
        size="lg"
      >
        <div className="space-y-4 text-xs">
          {/* Header Description & Search Filter Toolbar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-3 border-b" style={{ borderColor }}>
            <div className="relative flex-1">
              <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 text-xs" />
              <input
                type="text"
                value={assignmentSearch}
                onChange={(e) => setAssignmentSearch(e.target.value)}
                placeholder="Cari nama ruangan atau nama cleaner..."
                className="w-full pl-8 pr-3 py-1.5 rounded border text-xs outline-none font-mono"
                style={{ background: cardBg, borderColor, color: textPrimary }}
              />
            </div>

            <select
              value={assignmentCleanerFilter}
              onChange={(e) => setAssignmentCleanerFilter(e.target.value)}
              className="px-3 py-1.5 rounded border text-xs font-mono font-semibold cursor-pointer focus:outline-none"
              style={{ background: cardBg, borderColor, color: textPrimary }}
            >
              <option value="all">Semua Cleaner ({cleaners.length})</option>
              {cleaners.map(c => (
                <option key={c.user_id} value={String(c.user_id)}>
                  Khusus: {c.full_name} ({(assignmentsMap[String(c.user_id)] || []).length} Ruangan)
                </option>
              ))}
              <option value="unassigned">Belum Ada Petugas ({unassignedRooms.length})</option>
            </select>
          </div>

          <div className="flex items-center justify-between text-neutral-500 font-mono text-[11px] flex-wrap gap-2">
            <span>Menampilkan <strong>{filteredAssignmentRooms.length}</strong> dari <strong>{rooms.length}</strong> ruangan terdaftar</span>
            <span className="italic text-neutral-400">Klik &quot;Ubah Petugas&quot; untuk mencentang/menghapus cleaner</span>
          </div>

          {/* Rooms Table / Mobile Cards */}
          <div className="border rounded-lg overflow-hidden" style={{ borderColor }}>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y max-h-[52vh] overflow-y-auto" style={{ borderColor }}>
              {filteredAssignmentRooms.length === 0 ? (
                <div className="py-8 px-4 text-center text-neutral-400 italic">
                  Tidak ada ruangan yang cocok dengan filter atau kata kunci.
                </div>
              ) : (
                filteredAssignmentRooms.map(rm => {
                  const assignedCleaners = roomCleanersMap[rm.room_id] || []
                  return (
                    <div key={rm.room_id} className="p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-xs" style={{ color: textPrimary }}>
                            {rm.room_name}
                          </div>
                          <div className="font-mono text-[10px] text-neutral-400">
                            ID #{rm.room_id} {rm.qr_code_token ? `• ${rm.qr_code_token}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openEditRoomCleaners(rm)}
                          className="px-2.5 py-1 rounded text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer bg-neutral-800 text-white hover:bg-neutral-900 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 shrink-0"
                        >
                          <FontAwesomeIcon icon={faUsersCog} className="text-[10px]" />
                          <span>Ubah</span>
                        </button>
                      </div>
                      <div>
                        {assignedCleaners.length === 0 ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60">
                            Belum Ada Petugas
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {assignedCleaners.map(c => (
                              <span
                                key={c.user_id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900/60"
                              >
                                <FontAwesomeIcon icon={faUserCheck} className="text-[9px]" />
                                {c.full_name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto max-h-[55vh]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b font-mono text-[11px] uppercase tracking-wider" style={{ borderColor, background: isDark ? '#141416' : '#F4F4F3', color: textSecondary }}>
                    <th className="py-2.5 px-3">NAMA RUANGAN</th>
                    <th className="py-2.5 px-3">PETUGAS CLEANER BERTUGAS</th>
                    <th className="py-2.5 px-3 text-right">AKSI</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor }}>
                  {filteredAssignmentRooms.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-neutral-400 italic">
                        Tidak ada ruangan yang cocok dengan filter atau kata kunci.
                      </td>
                    </tr>
                  ) : (
                    filteredAssignmentRooms.map(rm => {
                      const assignedCleaners = roomCleanersMap[rm.room_id] || []
                      return (
                        <tr key={rm.room_id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold" style={{ color: textPrimary }}>
                              {rm.room_name}
                            </div>
                            <div className="font-mono text-[10px] text-neutral-400">
                              ID #{rm.room_id} {rm.qr_code_token ? `• Token: ${rm.qr_code_token}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            {assignedCleaners.length === 0 ? (
                              <span className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60">
                                Belum Ada Petugas
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {assignedCleaners.map(c => (
                                  <span
                                    key={c.user_id}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900/60"
                                  >
                                    <FontAwesomeIcon icon={faUserCheck} className="text-[9px]" />
                                    {c.full_name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => openEditRoomCleaners(rm)}
                              className="px-2.5 py-1 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer bg-neutral-800 text-white hover:bg-neutral-900 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
                            >
                              <FontAwesomeIcon icon={faUsersCog} className="text-[10px]" />
                              <span>Ubah Petugas</span>
                            </button>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Modal Footer */}
          <div className="flex items-center justify-end pt-3 border-t" style={{ borderColor }}>
            <button
              type="button"
              onClick={() => setManageAssignmentsModalOpen(false)}
              className="px-4 py-1.5 rounded bg-neutral-800 hover:bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 text-xs font-semibold transition cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>

    </div>
  )
}
