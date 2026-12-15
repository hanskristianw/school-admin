'use client'

import { useState, useEffect, useRef, useCallback, useMemo, Fragment } from 'react'
import { flushSync } from 'react-dom'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import {
  resolveTimetableForWeek,
  resolveTimetableScheduleMapForYear,
  getSlotsForDateFromScheduleMap,
} from '@/lib/timetableResolver'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faSpinner, faPlus, faTimes, faClipboardList, faBook, faInfoCircle, faPaperPlane, faTrash, faPrint, faFileAlt, faFileWord, faFileExcel, faSave, faLightbulb, faCalendar, faCalendarCheck, faCheck, faTableCells, faTableList, faListUl, faMap, faClipboardCheck, faComments, faHouseUser, faChartBar, faWandMagicSparkles, faSliders, faEllipsisV, faClock, faEye, faSearch, faChevronDown, faChevronUp, faChevronLeft, faChevronRight } from '@fortawesome/free-solid-svg-icons'
import { useTheme } from '@/lib/theme'
import SlideOver from '@/components/ui/slide-over'
import Modal from '@/components/ui/modal'
import { useI18n } from '@/lib/i18n'
import {
  generateUnitPlannerPDF,
  generateAssessmentPDFFromWizard,
  exportAssessmentWordFromWizard,
  generateAssessmentPDFFromCard,
  exportAssessmentWordFromCard,
  generateStudentReportHTML,
  generateClassReportZIP,
  generateClassRecapPDFReport,
  formatWeeklyPlansToLearningProcess,
  formatWeeklyPlansToDuringReflection,
  fetchSemesterAttendanceByStudent,
  computeAttendanceBadgesFromRows,
} from './lib/pdfGenerators'
import useAiHelp from './lib/useAiHelp'
// NOTE: Wizard planner is DEPRECATED in favor of Toddle-style WYSIWYG (UnitPlannerDocumentEditor)
// import WizardStepContent from './components/WizardStepContent' // DEPRECATED
import UnitPlannerDocumentEditor from './components/UnitPlannerDocumentEditor'
import GoogleClassroomConnector from './components/GoogleClassroomConnector'
import CommunityProjectTab from './components/CommunityProjectTab'
import UnitGradeRecap from './components/UnitGradeRecap'
import MypReportPreviewModal from './components/MypReportPreviewModal'
import WeeklyCalendarPlanner from './components/WeeklyCalendarPlanner'
import { isHtmlEmpty } from './lib/instructionDocxHelper'
import { resolveStrandsForCriteria, deriveMypYearFromGradeAndUnit } from './lib/mypStrandsHelper'
import { fetchAllRows } from '@/lib/utils'
import 'driver.js/dist/driver.css'

export default function TopicNewPage() {
  const router = useRouter()
  const { t, lang } = useI18n()
  const aiScrollRef = useRef(null)
  const commentImportRef = useRef(null)
  const mentorImportRef = useRef(null)
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('topic_active_tab')
      if (saved && saved !== 'assignment') return saved
    }
    return 'planning'
  })
  const [activeSubMenu, setActiveSubMenu] = useState('overview')
  const [planningView, setPlanningView] = useState(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('planning_view') || 'card'
    return 'card'
  })
  const [assessmentView, setAssessmentView] = useState(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('assessment_view') || 'card'
    return 'card'
  })
  const [userRole, setUserRole] = useState(null)
  const [userIsCurriculum, setUserIsCurriculum] = useState(false)
  const [userIsAdmin, setUserIsAdmin] = useState(false)
  const [userIsPrincipal, setUserIsPrincipal] = useState(false)
  const [userIsCounselor, setUserIsCounselor] = useState(false)
  const [userIsPastoralCare, setUserIsPastoralCare] = useState(false)
  // isAdmin: full access when role name is 'admin', OR is_admin flag is true in DB, OR curriculum/principal flag
  const isAdmin = (userRole?.toLowerCase() === 'admin') || userIsAdmin || userIsCurriculum || userIsPrincipal
  // Helper for functions that receive role as param (before state is set)
  const isAdminLike = (r) => !!(r && r.toLowerCase() === 'admin') || userIsAdmin || userIsCurriculum || userIsPrincipal

  // Resolve current user ID & admin status reliably (state + localStorage fallback for initial mount)
  const resolveEffectiveAuth = () => {
    let effUserId = currentUserId ? Number(currentUserId) : null
    let effIsAdmin = Boolean(isAdmin)
    if (typeof window !== 'undefined') {
      try {
        const krId = localStorage.getItem('kr_id')
        const rawRole = localStorage.getItem('user_role')
        const rawData = localStorage.getItem('user_data')
        if (!effUserId && krId) {
          const parsedKr = parseInt(krId, 10)
          if (!Number.isNaN(parsedKr)) effUserId = parsedKr
        }
        if (rawRole && rawRole.toLowerCase() === 'admin') {
          effIsAdmin = true
        }
        if (rawData) {
          const parsed = JSON.parse(rawData)
          if (!effUserId) {
            const rawId = parsed.userID || parsed.user_id || parsed.userId || parsed.id
            if (rawId) effUserId = Number(rawId) || null
          }
          if (parsed.isAdmin || parsed.is_admin || parsed.isCurriculum || parsed.is_curriculum || parsed.isPrincipal || parsed.is_principal) {
            effIsAdmin = true
          }
        }
      } catch {}
    }
    return { userId: effUserId, isAdminUser: effIsAdmin }
  }

  const chunkArray = (arr, size = 150) => {
    const chunks = []
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size))
    }
    return chunks
  }

  
  // Data state
  const [topics, setTopics] = useState([])
  const [subjects, setSubjects] = useState([])
  const [allKelas, setAllKelas] = useState([]) // All available kelas (with kelas_year_id)
  const [allKelasRaw, setAllKelasRaw] = useState([]) // Full list, unfiltered by year
  const [allowedKelasRaw, setAllowedKelasRaw] = useState([]) // Kelas user is allowed to teach (filtered by detail_kelas)
  const [subjectsForSelectedKelas, setSubjectsForSelectedKelas] = useState([]) // Subjects available for the selected kelas
  const [yearOptions, setYearOptions] = useState([]) // All years for filter
  const [kelasLoading, setKelasLoading] = useState(false) // Loading state for kelas
  const [kelasNameMap, setKelasNameMap] = useState(new Map())
  const [loading, setLoading] = useState(true)
  
  // Filters (Planning Overview)
  const [filters, setFilters] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('planning_filters')
        if (saved) {
          const parsed = JSON.parse(saved)
          return { year: parsed.year || '', kelas: parsed.kelas || '', subject: parsed.subject || '', search: '' }
        }
      } catch (e) {}
    }
    return { year: '', kelas: '', subject: '', search: '' }
  })
  
  // Assessment state
  const [assessments, setAssessments] = useState([])
  const [loadingAssessments, setLoadingAssessments] = useState(false)
  const [assessmentFilters, setAssessmentFilters] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('assessment_filters')
        if (saved) {
          const parsed = JSON.parse(saved)
          return {
            year: parsed.year || '',
            subject: parsed.subject || '',
            kelas: parsed.kelas || '',
            status: parsed.status || '',
            search: '',
            noCriteria: false
          }
        }
      } catch (e) {}
    }
    return { subject: '', kelas: '', year: '', status: '', search: '', noCriteria: false }
  })
  const [assessmentKelasOptions, setAssessmentKelasOptions] = useState([]) // Kelas yang diajar guru untuk assessment filter
  
  // FAB (Floating Action Button) state
  const [fabOpen, setFabOpen] = useState(false)
  
  // Assessment Form state
  const [showAssessmentForm, setShowAssessmentForm] = useState(false)
  const [editingAssessment, setEditingAssessment] = useState(null) // For edit mode
  const [detailKelasOptions, setDetailKelasOptions] = useState([])
  const [assessmentFormData, setAssessmentFormData] = useState({
    assessment_nama: '',
    assessment_tanggal: '',
    assessment_keterangan: '',
    assessment_detail_kelas_id: '',
    assessment_topic_id: '',
    assessment_semester: '',
    selected_criteria: []
  })
  // Collapsible IB Guidance state for wizard steps
  const [showStepGuidance, setShowStepGuidance] = useState(false)
  const [assessmentFormErrors, setAssessmentFormErrors] = useState({})
  const [submittingAssessment, setSubmittingAssessment] = useState(false)
  const [topicsForAssessment, setTopicsForAssessment] = useState([])
  const [topicsLoadingAssessment, setTopicsLoadingAssessment] = useState(false)
  const [criteriaForAssessment, setCriteriaForAssessment] = useState([])
  const [currentUserId, setCurrentUserId] = useState(null)
  
  // Modal state
  const [selectedTopic, setSelectedTopic] = useState(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingField, setEditingField] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveNotification, setSaveNotification] = useState(false)
  const [isAddMode, setIsAddMode] = useState(false)
  
  // Topic Assessment state (for edit mode)
  const [topicAssessment, setTopicAssessment] = useState(null)
  const [topicAssessmentCriteria, setTopicAssessmentCriteria] = useState([])
  const [editingAssessmentInTopic, setEditingAssessmentInTopic] = useState(false)
  const [savingTopicAssessment, setSavingTopicAssessment] = useState(false)
  
  // IB Global Contexts
  const globalContexts = [
    'Identities and relationships',
    'Orientation in space and time',
    'Personal and cultural expression',
    'Scientific and technical innovation',
    'Globalization and sustainability',
    'Fairness and development'
  ]

  // IB MYP Global Context Possible Explorations (from IB MYP guide)
  const globalContextExplorations = {
    'Identities and relationships': [
      'Competition and cooperation',
      'Teams, affiliation and leadership',
      'Identity formation',
      'Self-esteem',
      'Status',
      'Roles and role models',
      'Personal efficacy and agency',
      'Attitudes',
      'Motivations',
      'Independence',
      'Happiness and the good life',
      'Physical, psychological and social development',
      'Transitions',
      'Health and well-being',
      'Lifestyle choices',
      'Human nature and human dignity',
      'Moral reasoning and ethical judgement',
      'Consciousness and mind'
    ],
    'Orientation in space and time': [
      'Civilizations and social histories',
      'Heritage',
      'Pilgrimage',
      'Displacement and exchange',
      'Epochs, eras, turning points and "big history"',
      'Scale, duration, frequency and variability',
      'Peoples, boundaries, exchange and interaction',
      'Natural and human landscapes and resources',
      'Evolution, constraints and adaptation',
      'Indigenous understanding'
    ],
    'Personal and cultural expression': [
      'Artistry, craft, creation, beauty',
      'Products, systems and institutions',
      'Social constructions of reality',
      'Philosophies and ways of life',
      'Belief systems, ritual and play',
      'Critical literacy',
      'Languages and linguistic systems',
      'Histories of ideas, fields and disciplines',
      'Analysis and argument',
      'Metacognition and abstract thinking',
      'Entrepreneurship, practice and competency'
    ],
    'Scientific and technical innovation': [
      'Systems, models, methods',
      'Products, processes and solutions',
      'Adaptation, ingenuity and progress',
      'Opportunity, risk, consequences and responsibility',
      'Modernization, industrialization and engineering',
      'Digital life, virtual environments and the Information Age',
      'The biological revolution',
      'Mathematical puzzles, principles and discoveries'
    ],
    'Globalization and sustainability': [
      'Markets, commodities and commercialization',
      'Human impact on the environment',
      'Commonality, diversity and interconnection',
      'Consumption, conservation, scarcity, natural resources and public goods',
      'Population and demography',
      'Urban planning',
      'Strategy and infrastructure',
      'Data-driven decision-making'
    ],
    'Fairness and development': [
      'Democracy, politics, government and civil society',
      'Inequality, difference and inclusion',
      'Human capability and development',
      'Social entrepreneurs',
      'Rights, law, civic responsibility and the public sphere',
      'Justice, peace and conflict',
      'Ecology and disparate impact',
      'Power and privilege',
      'Authority, security and freedom',
      'Imagining a hopeful future'
    ]
  }

  // IB MYP Key Concepts (16 concepts)
  const keyConcepts = [
    'Aesthetics',
    'Change',
    'Communication',
    'Communities',
    'Connections',
    'Creativity',
    'Culture',
    'Development',
    'Form',
    'Global interactions',
    'Identity',
    'Logic',
    'Perspective',
    'Relationships',
    'Systems',
    'Time, place and space'
  ]
  
  // IB Learner Profile (10 attributes)
  const learnerProfiles = [
    'Inquirers',
    'Knowledgeable',
    'Thinkers',
    'Communicators',
    'Principled',
    'Open-Minded',
    'Caring',
    'Risk-takers',
    'Balanced',
    'Reflective'
  ]
  
  const [selectedContexts, setSelectedContexts] = useState([])
  
  // Weekly Plan state
  const [selectedTopicForWeekly, setSelectedTopicForWeekly] = useState(null)
  const [weeklyPlans, setWeeklyPlans] = useState([]) // Array of { id, week_number, week_objectives, week_activities, week_resources }
  const [loadingWeeklyPlans, setLoadingWeeklyPlans] = useState(false)
  const [savingWeeklyPlans, setSavingWeeklyPlans] = useState(false)
  const [isWeeklyPlanDirty, setIsWeeklyPlanDirty] = useState(false)
  const [weeklyPlanNotification, setWeeklyPlanNotification] = useState({ show: false, message: '', type: 'success' })
  const [activeSessionByWeek, setActiveSessionByWeek] = useState({})
  const [activeWeekNumber, setActiveWeekNumber] = useState(1)
  const [showAllWeeks, setShowAllWeeks] = useState(false)
  const [expandedActivities, setExpandedActivities] = useState({})
  const [customDateModeByKey, setCustomDateModeByKey] = useState({})
  const [deleteSingleWeekModal, setDeleteSingleWeekModal] = useState(null)
  const [unsavedModalOpen, setUnsavedModalOpen] = useState(false)
  const [pendingAction, setPendingAction] = useState(null)

  // Timetable Schedule Info for Weekly Plan (Schedule Helper & Smart Warning)
  const [subjectTimetableInfo, setSubjectTimetableInfo] = useState({
    loading: false,
    routineDays: [],
    timeSlots: [],
    nextDates: [],
    scheduledDates: [],
    scheduledDateGroups: [],
    scheduledDateSet: new Set(),
    scheduleMap: null,
    holidayMap: new Map()
  })

  const parseTimeSlot = useCallback((rawTime) => {
    if (!rawTime) return { formatted: '', start: '' }
    if (/^\d{2}:\d{2}\s*-\s*\d{2}:\d{2}$/.test(rawTime)) {
      const start = rawTime.split('-')[0].trim()
      return { formatted: rawTime, start }
    }
    const m = rawTime.match(/(\d{2}:\d{2})(?::\d{2})?.*?,.*?(\d{2}:\d{2})(?::\d{2})?/)
    if (m) {
      return { formatted: `${m[1]} - ${m[2]}`, start: m[1] }
    }
    return { formatted: rawTime, start: rawTime }
  }, [])

  const formatDateDDMMYYYY = useCallback((isoDate) => {
    if (!isoDate) return ''
    const parts = isoDate.split('-')
    if (parts.length === 3) {
      const [yyyy, mm, dd] = parts
      return `${dd}/${mm}/${yyyy}`
    }
    return isoDate
  }, [])

  useEffect(() => {
    if (!selectedTopicForWeekly) {
      setSubjectTimetableInfo({
        loading: false,
        routineDays: [],
        timeSlots: [],
        nextDates: [],
        scheduledDates: [],
        scheduledDateGroups: [],
        scheduledDateSet: new Set(),
        scheduleMap: null,
        holidayMap: new Map()
      })
      setCustomDateModeByKey({})
      return
    }

    setCustomDateModeByKey({})

    const fetchTimetableInfo = async () => {
      setSubjectTimetableInfo(prev => ({ ...prev, loading: true }))
      try {
        const kelasId = selectedTopicForWeekly.topic_kelas_id
        const subjectId = selectedTopicForWeekly.topic_subject_id
        const topicYearId =
          selectedTopicForWeekly.topic_year ||
          allKelasRaw.find(k => String(k.kelas_id) === String(kelasId))?.kelas_year_id ||
          null

        const today = new Date()
        today.setHours(0, 0, 0, 0)
        const formatIsoLocal = (dt) => {
          const yyyy = dt.getFullYear()
          const mm = String(dt.getMonth() + 1).padStart(2, '0')
          const dd = String(dt.getDate()).padStart(2, '0')
          return `${yyyy}-${mm}-${dd}`
        }
        const parseIsoLocal = (iso) => {
          if (!iso || typeof iso !== 'string') return null
          const parts = iso.slice(0, 10).split('-').map(Number)
          if (parts.length !== 3 || parts.some(Number.isNaN)) return null
          return new Date(parts[0], parts[1] - 1, parts[2])
        }
        const todayIso = formatIsoLocal(today)

        // Resolve full Academic Year span [rangeStart, rangeEnd]
        const yearObj = (yearOptions || []).find(y => String(y.year_id) === String(topicYearId))
        let rangeStart = parseIsoLocal(yearObj?.start_date)
        let rangeEnd = parseIsoLocal(yearObj?.end_date)
        if ((!rangeStart || !rangeEnd) && yearObj?.year_name) {
          const ym = String(yearObj.year_name).match(/(\d{4})\s*[/\-]\s*(\d{4})/)
          if (ym) {
            rangeStart = new Date(Number(ym[1]), 6, 1) // July 1
            rangeEnd = new Date(Number(ym[2]), 5, 30) // June 30
          }
        }
        if (!rangeStart || !rangeEnd || rangeEnd < rangeStart) {
          rangeStart = new Date(today)
          rangeStart.setDate(today.getDate() - 180)
          rangeEnd = new Date(today)
          rangeEnd.setDate(today.getDate() + 180)
        }
        const rangeStartIso = formatIsoLocal(rangeStart)
        const rangeEndIso = formatIsoLocal(rangeEnd)

        const [{ data: dkData }, { data: exData }] = await Promise.all([
          supabase
            .from('detail_kelas')
            .select('detail_kelas_id')
            .eq('detail_kelas_kelas_id', kelasId)
            .eq('detail_kelas_subject_id', subjectId),
          supabase
            .from('timetable_exception')
            .select('exception_date, exception_label, exception_type, affects_all_kelas, affected_kelas_ids')
            .eq('exception_type', 'holiday')
            .gte('exception_date', rangeStartIso)
            .lte('exception_date', rangeEndIso),
        ])

        const holidayMap = new Map()
        ;(exData || []).forEach(ex => {
          const affectsClass =
            ex.affects_all_kelas ||
            (Array.isArray(ex.affected_kelas_ids) && ex.affected_kelas_ids.map(Number).includes(Number(kelasId)))
          if (affectsClass && ex.exception_date) {
            holidayMap.set(ex.exception_date, ex.exception_label || 'Holiday')
          }
        })

        const dkIds = (dkData || []).map(d => d.detail_kelas_id)
        const scheduleMap = dkIds.length > 0
          ? await resolveTimetableScheduleMapForYear(supabase, { yearId: topicYearId, detailKelasIds: dkIds })
          : { defaultSlots: [], weekMap: new Map() }

        const dayOrder = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        const allSeenDays = new Set()
        ;(scheduleMap.defaultSlots || []).forEach(r => { if (r.timetable_day) allSeenDays.add(r.timetable_day) })
        if (scheduleMap.weekMap) {
          scheduleMap.weekMap.forEach(entry => {
            ;(entry.slots || []).forEach(r => { if (r.timetable_day) allSeenDays.add(r.timetable_day) })
          })
        }
        const days = Array.from(allSeenDays).sort((a, b) => dayOrder.indexOf(a) - dayOrder.indexOf(b))

        // Build all valid scheduled teaching dates across the Academic Year (skipping holidays, honoring weekly rotation)
        const scheduledDates = []
        const groupMap = new Map()
        const cursor = new Date(rangeStart)
        for (let step = 0; step < 400 && cursor <= rangeEnd; step++) {
          const dateStr = formatIsoLocal(cursor)
          if (!holidayMap.has(dateStr)) {
            const resolvedForDate = getSlotsForDateFromScheduleMap(scheduleMap, dateStr)
            if (resolvedForDate.slots.length > 0) {
              const uniqueParsed = []
              resolvedForDate.slots.forEach(r => {
                const parsed = parseTimeSlot(r.timetable_time)
                if (parsed.formatted && !uniqueParsed.some(p => p.formatted === parsed.formatted)) {
                  uniqueParsed.push(parsed)
                }
              })
              uniqueParsed.sort((a, b) => a.start.localeCompare(b.start))
              const monthKey = dateStr.slice(0, 7)
              const monthLabel = cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
              const formatted = cursor.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
              const shortLabel = cursor.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
              const optionDateLabel = cursor.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
              const daySlots = uniqueParsed.map(t => t.formatted).join(', ')
              const optionLabel = `${optionDateLabel}${daySlots ? ` (${daySlots})` : ''}${resolvedForDate.presetName ? ` · ${resolvedForDate.presetName}` : ''}`

              const entry = {
                day: resolvedForDate.dayName,
                dateStr,
                monthKey,
                monthLabel,
                formatted,
                shortLabel,
                daySlots,
                optionLabel,
                presetName: resolvedForDate.presetName,
              }
              scheduledDates.push(entry)
              if (!groupMap.has(monthKey)) {
                groupMap.set(monthKey, { monthKey, monthLabel, dates: [] })
              }
              groupMap.get(monthKey).dates.push(entry)
            }
          }
          cursor.setDate(cursor.getDate() + 1)
        }

        const scheduledDateGroups = Array.from(groupMap.values())
        const scheduledDateSet = new Set(scheduledDates.map(item => item.dateStr))
        const nextDates = scheduledDates.filter(item => item.dateStr >= todayIso).slice(0, 6)

        setSubjectTimetableInfo({
          loading: false,
          routineDays: days,
          nextDates,
          scheduledDates,
          scheduledDateGroups,
          scheduledDateSet,
          scheduleMap,
          holidayMap
        })
      } catch (err) {
        console.error('Error fetching timetable info for weekly plan:', err)
        setSubjectTimetableInfo({
          loading: false,
          routineDays: [],
          timeSlots: [],
          nextDates: [],
          scheduledDates: [],
          scheduledDateGroups: [],
          scheduledDateSet: new Set(),
          scheduleMap: null,
          holidayMap: new Map()
        })
      }
    }

    fetchTimetableInfo()
  }, [selectedTopicForWeekly, parseTimeSlot, allKelasRaw, yearOptions])

  const getDayWarningForDate = (dateStr) => {
    if (!dateStr || subjectTimetableInfo.routineDays.length === 0) return null
    if (subjectTimetableInfo.holidayMap?.has(dateStr)) {
      return `School holiday: ${subjectTimetableInfo.holidayMap.get(dateStr)}.`
    }
    const dt = new Date(dateStr + 'T00:00:00Z')
    if (isNaN(dt.getTime())) return null
    const dayNamesEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const dayIdx = dt.getUTCDay()
    const dayEn = dayNamesEn[dayIdx]

    if (subjectTimetableInfo.scheduleMap) {
      const resolvedForDate = getSlotsForDateFromScheduleMap(subjectTimetableInfo.scheduleMap, dateStr)
      if (resolvedForDate.slots.length === 0) {
        return `No class scheduled for this subject on ${dayEn}${resolvedForDate.presetName ? ` (${resolvedForDate.presetName})` : ''}.`
      }
      return null
    }

    const isRoutineDay = subjectTimetableInfo.routineDays.includes(dayEn)
    if (!isRoutineDay) {
      return `No class scheduled for this subject on ${dayEn}.`
    }
    return null
  }

  // Topic Deletion State
  const [deleteTopicModalOpen, setDeleteTopicModalOpen] = useState(false)
  const [topicToDelete, setTopicToDelete] = useState(null)
  const [deleteTopicBlocked, setDeleteTopicBlocked] = useState(false)
  const [deleteTopicGradeCount, setDeleteTopicGradeCount] = useState(0)
  const [deleteTopicChecking, setDeleteTopicChecking] = useState(false)
  const [deleteTopicLoading, setDeleteTopicLoading] = useState(false)

  // Card Three-Dots Menu State
  const [activeCardMenuId, setActiveCardMenuId] = useState(null)

  useEffect(() => {
    const handleClickOutside = () => {
      setActiveCardMenuId(null)
    }
    if (activeCardMenuId !== null) {
      window.addEventListener('click', handleClickOutside)
    }
    return () => window.removeEventListener('click', handleClickOutside)
  }, [activeCardMenuId])

  const handleInitiateDeleteTopic = async (topic, e) => {
    if (e) e.stopPropagation()
    setTopicToDelete(topic)
    setDeleteTopicModalOpen(true)
    setDeleteTopicChecking(true)
    setDeleteTopicBlocked(false)
    setDeleteTopicGradeCount(0)

    try {
      // 1. Fetch all assessments connected to this topic
      const { data: topicAssessments, error: assError } = await supabase
        .from('assessment')
        .select('assessment_id')
        .eq('assessment_topic_id', topic.topic_id)

      if (assError) throw assError

      if (topicAssessments && topicAssessments.length > 0) {
        const assessmentIds = topicAssessments.map(a => a.assessment_id)
        const { count: gradeCount, error: gradeError } = await supabase
          .from('assessment_grades')
          .select('grade_id', { count: 'exact', head: true })
          .in('assessment_id', assessmentIds)

        if (gradeError) throw gradeError

        if (gradeCount && gradeCount > 0) {
          setDeleteTopicGradeCount(gradeCount)
          setDeleteTopicBlocked(true)
        }
      }
    } catch (err) {
      console.error('Error checking topic grades before deletion:', err)
      // Safety fail-safe: block deletion if checking encounters error
      setDeleteTopicBlocked(true)
    } finally {
      setDeleteTopicChecking(false)
    }
  }

  const handleConfirmDeleteTopic = async () => {
    if (!topicToDelete) return
    try {
      setDeleteTopicLoading(true)

      // 0. Strict Safety Guard: Re-verify that NO assessment_grades exist
      const { data: topicAssessments, error: assError } = await supabase
        .from('assessment')
        .select('assessment_id')
        .eq('assessment_topic_id', topicToDelete.topic_id)

      if (assError) throw assError

      if (topicAssessments && topicAssessments.length > 0) {
        const assessmentIds = topicAssessments.map(a => a.assessment_id)
        const { count: gradeCount, error: gradeError } = await supabase
          .from('assessment_grades')
          .select('grade_id', { count: 'exact', head: true })
          .in('assessment_id', assessmentIds)

        if (gradeError) throw gradeError

        if (gradeCount && gradeCount > 0) {
          alert(`Cannot delete unit! Found ${gradeCount} student grade record(s) already saved for assessments in this unit.`)
          setDeleteTopicGradeCount(gradeCount)
          setDeleteTopicBlocked(true)
          setDeleteTopicLoading(false)
          return
        }

        // Delete assessment_criteria
        await supabase
          .from('assessment_criteria')
          .delete()
          .in('assessment_id', assessmentIds)

        // Delete assessment
        await supabase
          .from('assessment')
          .delete()
          .in('assessment_id', assessmentIds)
      }

      // 2. Delete topic_weekly_plan
      await supabase
        .from('topic_weekly_plan')
        .delete()
        .eq('topic_id', topicToDelete.topic_id)

      // 3. Delete topic
      const { error: deleteTopicError } = await supabase
        .from('topic')
        .delete()
        .eq('topic_id', topicToDelete.topic_id)

      if (deleteTopicError) throw deleteTopicError

      // Update local state
      setTopics(prev => prev.filter(t => t.topic_id !== topicToDelete.topic_id))

      if (selectedTopicForWeekly?.topic_id === topicToDelete.topic_id) {
        setSelectedTopicForWeekly(null)
        setWeeklyPlans([])
        if (initialWeeklyPlansRef.current) initialWeeklyPlansRef.current = '[]'
        setIsWeeklyPlanDirty(false)
      }
      clearLastOpenedTopicIfMatches(topicToDelete.topic_id)

      setDeleteTopicModalOpen(false)
      setTopicToDelete(null)
    } catch (err) {
      console.error('Error deleting topic:', err)
      alert('Gagal menghapus unit: ' + (err.message || 'Terjadi kesalahan sistem.'))
    } finally {
      setDeleteTopicLoading(false)
    }
  }

  const initialWeeklyPlansRef = useRef(null)
  const hasAutoRestoredWeeklyTopicRef = useRef(false)
  const latestWeeklyLoadIdRef = useRef(0)

  const getLastWeeklyTopicStorageKey = () => {
    const { userId } = resolveEffectiveAuth()
    return userId ? `weekly_plan_last_topic_${userId}` : 'weekly_plan_last_topic_default'
  }

  const rememberLastOpenedTopic = (topicId) => {
    if (typeof window === 'undefined' || !topicId) return
    try {
      localStorage.setItem(getLastWeeklyTopicStorageKey(), String(topicId))
    } catch {}
  }

  const clearLastOpenedTopicIfMatches = (topicId) => {
    if (typeof window === 'undefined' || !topicId) return
    try {
      const key = getLastWeeklyTopicStorageKey()
      if (localStorage.getItem(key) === String(topicId)) {
        localStorage.removeItem(key)
      }
    } catch {}
  }

  const getNormalizedWeeklyPlansString = useCallback((plans) => {
    if (!Array.isArray(plans)) return '[]'
    return JSON.stringify(
      plans.map(p => ({
        w: p.week_number || 0,
        d: p.week_date || '',
        o: p.week_objectives || '',
        a: p.week_activities || '',
        r: p.week_resources || '',
        f: p.week_reflection || ''
      }))
    )
  }, [])

  // Automatically check if current weeklyPlans differ from initial baseline
  useEffect(() => {
    if (!selectedTopicForWeekly || initialWeeklyPlansRef.current === null) {
      setIsWeeklyPlanDirty(false)
      return
    }
    const currentStr = getNormalizedWeeklyPlansString(weeklyPlans)
    const isDifferent = currentStr !== initialWeeklyPlansRef.current
    setIsWeeklyPlanDirty(isDifferent)
  }, [weeklyPlans, selectedTopicForWeekly, getNormalizedWeeklyPlansString])

  const handleGuardedAction = (actionCallback) => {
    if (isWeeklyPlanDirty) {
      setPendingAction(() => actionCallback)
      setUnsavedModalOpen(true)
    } else {
      actionCallback()
    }
  }

  // Guard browser reload when weekly plan has unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (isWeeklyPlanDirty) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isWeeklyPlanDirty])
  // Weekly Plan cascade filter state (Year → Kelas → Subject → Topic)
  const [wpYear, setWpYear] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('weekly_plan_filters')
        if (saved) return JSON.parse(saved).year || ''
      } catch (e) {}
    }
    return ''
  })
  const [wpKelas, setWpKelas] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('weekly_plan_filters')
        if (saved) return JSON.parse(saved).kelas || ''
      } catch (e) {}
    }
    return ''
  })
  const [wpSubject, setWpSubject] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('weekly_plan_filters')
        if (saved) return JSON.parse(saved).subject || ''
      } catch (e) {}
    }
    return ''
  })

  // Weekly Overview DOCX Modal State
  const [woDocxModalOpen, setWoDocxModalOpen] = useState(false)
  const [woDocxYearId, setWoDocxYearId] = useState('')
  const [woDocxKelasId, setWoDocxKelasId] = useState('')
  const [woDocxMonth, setWoDocxMonth] = useState('')
  const [woDocxDate, setWoDocxDate] = useState('')
  const [woDocxLoading, setWoDocxLoading] = useState(false)
  const [woDocxError, setWoDocxError] = useState('')

  // Weekly Overview Preview Modal State
  const [woPreviewModalOpen, setWoPreviewModalOpen] = useState(false)
  const [woPreviewData, setWoPreviewData] = useState(null)
  const [woPreviewLoading, setWoPreviewLoading] = useState(false)

  const getWeeksForMonth = (year, monthIdx) => {
    const weeks = []
    let d = new Date(year, monthIdx, 1)
    const day = d.getDay()
    const diff = day === 0 ? -6 : 1 - day
    d.setDate(d.getDate() + diff)

    let weekNum = 1
    while (true) {
      const fri = new Date(d)
      fri.setDate(d.getDate() + 4)

      if (d.getMonth() !== monthIdx && fri.getMonth() !== monthIdx && d > new Date(year, monthIdx, 15)) {
        break
      }

      const yyyy = d.getFullYear()
      const mm = String(d.getMonth() + 1).padStart(2, '0')
      const dd = String(d.getDate()).padStart(2, '0')
      const mondayStr = `${yyyy}-${mm}-${dd}`

      const monFmt = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
      const friFmt = fri.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })

      weeks.push({
        weekNum: weekNum++,
        mondayDate: mondayStr,
        label: `Week ${weekNum - 1} (${monFmt} – ${friFmt})`,
      })

      d.setDate(d.getDate() + 7)
    }
    return weeks
  }

  const woDocxMonthOptions = useMemo(() => {
    let startYear = new Date().getFullYear()
    if (woDocxYearId) {
      const yr = yearOptions.find(y => String(y.year_id) === String(woDocxYearId))
      if (yr?.year_name) {
        const m = yr.year_name.match(/(\d{4})/)
        if (m) startYear = parseInt(m[1])
      }
    }
    const months = []
    for (let i = 0; i < 12; i++) {
      const d = new Date(startYear, 6 + i, 1) // Month 6 = July
      const val = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, '0')}`
      const label = d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
      months.push({ val, label, year: d.getFullYear(), monthIdx: d.getMonth() })
    }
    return months
  }, [woDocxYearId, yearOptions])

  const woDocxWeekOptions = useMemo(() => {
    if (!woDocxMonth) return []
    const [yStr, mStr] = woDocxMonth.split('-')
    return getWeeksForMonth(parseInt(yStr), parseInt(mStr))
  }, [woDocxMonth])

  useEffect(() => {
    if (woDocxModalOpen && yearOptions.length > 0 && !woDocxYearId) {
      const today = new Date()
      const current = yearOptions.find(y => {
        if (!y.start_date || !y.end_date) return false
        const s = new Date(y.start_date + 'T00:00:00')
        const e = new Date(y.end_date + 'T23:59:59')
        return s <= today && today <= e
      })
      setWoDocxYearId(String(current ? current.year_id : yearOptions[0].year_id))
    }
  }, [woDocxModalOpen, yearOptions, woDocxYearId])

  // Auto-select current Academic Year for Weekly Plan tab based on today's date in range [start_date, end_date]
  useEffect(() => {
    if (yearOptions.length > 0 && !wpYear) {
      const today = new Date()
      const current = yearOptions.find(y => {
        if (!y.start_date || !y.end_date) return false
        const s = new Date(y.start_date + 'T00:00:00')
        const e = new Date(y.end_date + 'T23:59:59')
        return s <= today && today <= e
      })
      setWpYear(String(current ? current.year_id : yearOptions[0].year_id))
    }
  }, [yearOptions, wpYear])

  useEffect(() => {
    if (woDocxModalOpen && allKelasRaw.length > 0) {
      const filtered = woDocxYearId
        ? allKelasRaw.filter(k => String(k.kelas_year_id) === String(woDocxYearId))
        : allKelasRaw

      const uid = parseInt(localStorage.getItem('kr_id') || '0')
      const myWaliKelas = filtered.find(k => k.kelas_user_id === uid)
      if (myWaliKelas) {
        setWoDocxKelasId(String(myWaliKelas.kelas_id))
      } else if (filtered.length > 0) {
        setWoDocxKelasId(String(filtered[0].kelas_id))
      } else {
        setWoDocxKelasId('')
      }
    }
  }, [woDocxModalOpen, woDocxYearId, allKelasRaw])

  useEffect(() => {
    if (woDocxModalOpen && woDocxMonthOptions.length > 0 && !woDocxMonth) {
      const now = new Date()
      const currentVal = `${now.getFullYear()}-${String(now.getMonth()).padStart(2, '0')}`
      const match = woDocxMonthOptions.find(m => m.val === currentVal)
      setWoDocxMonth(match ? match.val : woDocxMonthOptions[0].val)
    }
  }, [woDocxModalOpen, woDocxMonthOptions, woDocxMonth])

  useEffect(() => {
    if (woDocxWeekOptions.length > 0) {
      const exists = woDocxWeekOptions.some(w => w.mondayDate === woDocxDate)
      if (!exists) {
        setWoDocxDate(woDocxWeekOptions[0].mondayDate)
      }
    }
  }, [woDocxWeekOptions, woDocxDate])

  const fetchWeeklyOverviewData = async (kelasIdVal, dateStr, yearIdVal) => {
    const formatLocalDate = (dateObj) => {
      const yyyy = dateObj.getFullYear()
      const mm = String(dateObj.getMonth() + 1).padStart(2, '0')
      const dd = String(dateObj.getDate()).padStart(2, '0')
      return `${yyyy}-${mm}-${dd}`
    }

    const kelasId = parseInt(kelasIdVal)
    const d = new Date(dateStr + 'T00:00:00')
    const dayIdx = d.getDay()
    const diff = dayIdx === 0 ? -6 : 1 - dayIdx
    d.setDate(d.getDate() + diff)
    const monday = formatLocalDate(d)
    const fridayObj = new Date(d); fridayObj.setDate(d.getDate() + 4)
    const friday = formatLocalDate(fridayObj)

    const monD = d.toLocaleDateString('en-GB', { day: 'numeric' })
    const friD = fridayObj.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    const weekLabel = `${monD} - ${friD}`

    const targetKelas = allKelasRaw.find(k => k.kelas_id === kelasId)
    const kelasNama = targetKelas?.kelas_nama || 'Class'

    const [dkRes, subjRes, exRes, wpRes, draftRes, rsRes] = await Promise.all([
      supabase.from('detail_kelas').select('detail_kelas_id, detail_kelas_subject_id, detail_kelas_kelas_id').eq('detail_kelas_kelas_id', kelasId),
      supabase.from('subject').select('subject_id, subject_name'),
      supabase.from('timetable_exception').select('*').gte('exception_date', monday).lte('exception_date', friday),
      supabase.from('topic_weekly_plan').select('id, topic_id, week_number, week_date, week_objectives, week_activities, week_resources, topic:topic_id(topic_id, topic_kelas_id, topic_subject_id)').gte('week_date', monday).lte('week_date', friday),
      supabase.from('weekly_overview_draft').select('draft_data').eq('kelas_id', kelasId).eq('week_date', monday).maybeSingle(),
      supabase.from('report_settings').select('principal_name, principal_title, signature_principal_url, stamp_url, unit_id, year_id'),
    ])

    const dkData = dkRes.data || []
    const dkIds = new Set(dkData.map(d => d.detail_kelas_id))
    const dkMap = new Map(dkData.map(d => [d.detail_kelas_id, d]))
    const subjMap = new Map((subjRes.data || []).map(s => [s.subject_id, s.subject_name]))
    const resolvedTt = await resolveTimetableForWeek(supabase, {
      yearId: targetKelas?.kelas_year_id,
      weekDate: monday,
      kelasId,
      detailKelasIds: Array.from(dkIds),
    })
    const slots = resolvedTt.slots || []

    const parseRangeTime = (pgRange) => {
      if (!pgRange) return { start: '', end: '' }
      const m = pgRange.match(/^[\[(](.*),(.*)[)\]]$/)
      if (!m) return { start: '', end: '' }
      const clean = (raw) => raw.trim().replace(/^"|"$/g, '').slice(11, 16)
      return { start: clean(m[1]), end: clean(m[2]) }
    }

    const relevantEx = (exRes.data || []).filter(ex =>
      ex.affects_all_kelas || (ex.affected_kelas_ids && ex.affected_kelas_ids.includes(kelasId))
    )

    const relevantWP = (wpRes.data || []).filter(wp => wp.topic?.topic_kelas_id === kelasId)
    const wpByDateAndSubject = new Map()
    const wpBySubject = new Map()

    relevantWP.forEach(wp => {
      if (wp.topic?.topic_subject_id) {
        const subjId = wp.topic.topic_subject_id
        wpBySubject.set(subjId, wp)

        if (wp.week_objectives && wp.week_objectives.trim().startsWith('[')) {
          try {
            const sessionList = JSON.parse(wp.week_objectives)
            if (Array.isArray(sessionList)) {
              sessionList.forEach(s => {
                if (s.week_date) {
                  wpByDateAndSubject.set(`${s.week_date}|${subjId}`, {
                    ...wp,
                    week_date: s.week_date,
                    week_objectives: s.week_objectives,
                    week_activities: s.week_activities,
                    week_resources: s.week_resources,
                    week_reflection: s.week_reflection,
                  })
                }
              })
              return
            }
          } catch (e) {}
        }

        if (wp.week_date) {
          wpByDateAndSubject.set(`${wp.week_date}|${subjId}`, wp)
        }
      }
    })

    const timeToMin = (tStr) => {
      if (!tStr) return 0
      const parts = tStr.split(':')
      return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0)
    }

    const minToTime = (m) => {
      const hh = String(Math.floor(m / 60)).padStart(2, '0')
      const mm = String(m % 60).padStart(2, '0')
      return `${hh}:${mm}`
    }

    const parsedSlots = slots.map(r => {
      const { start, end } = parseRangeTime(r.timetable_time)
      return {
        ...r,
        startStr: start,
        endStr: end,
        minStart: timeToMin(start),
        minEnd: timeToMin(end),
      }
    }).filter(r => r.minStart < r.minEnd)

    const pointSet = new Set()
    parsedSlots.forEach(r => {
      pointSet.add(r.minStart)
      pointSet.add(r.minEnd)
    })
    const points = Array.from(pointSet).sort((a, b) => a - b)

    const timeSlots = []
    for (let i = 0; i < points.length - 1; i++) {
      const pStart = points[i]
      const pEnd = points[i + 1]
      const hasOverlap = parsedSlots.some(r => r.minStart < pEnd && r.minEnd > pStart)
      if (hasOverlap) {
        timeSlots.push(`${minToTime(pStart)}|${minToTime(pEnd)}`)
      }
    }

    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
    const cells = {}

    days.forEach((dayName, idx) => {
      const currD = new Date(d); currD.setDate(currD.getDate() + idx)
      const dateStr = formatLocalDate(currD)

      const holidayEx = relevantEx.find(ex => ex.exception_date === dateStr && ex.exception_type === 'holiday')
      if (holidayEx) {
        cells[`${dayName}|HOLIDAY`] = { type: 'holiday', label: holidayEx.exception_label }
      }
    })

    timeSlots.forEach((slotKey, slotIdx) => {
      const [slotStart, slotEnd] = slotKey.split('|')
      const slotMinStart = timeToMin(slotStart)
      const slotMinEnd = timeToMin(slotEnd)

      days.forEach((dayName, idx) => {
        const currD = new Date(d); currD.setDate(currD.getDate() + idx)
        const dateStr = formatLocalDate(currD)

        if (cells[`${dayName}|HOLIDAY`]) return

        const cellKey = `${dayName}|${slotKey}`

        const eventEx = relevantEx.find(ex =>
          ex.exception_date === dateStr && ex.exception_type === 'event' &&
          ex.start_time && ex.end_time &&
          (slotMinStart < timeToMin(ex.end_time.slice(0, 5)) && slotMinEnd > timeToMin(ex.start_time.slice(0, 5)))
        )

        if (eventEx) {
          cells[cellKey] = { type: 'event', label: eventEx.exception_label }
          return
        }

        const matching = parsedSlots.filter(r =>
          r.timetable_day === dayName &&
          r.minStart < slotMinEnd && r.minEnd > slotMinStart
        )

        if (matching.length === 0) {
          cells[cellKey] = { type: 'empty' }
          return
        }

        const earliestStart = Math.min(...matching.map(r => r.minStart))

        if (earliestStart < slotMinStart) {
          cells[cellKey] = { type: 'covered' }
          return
        }

        const latestEnd = Math.max(...matching.map(r => r.minEnd))
        let rowSpan = 0
        for (let k = slotIdx; k < timeSlots.length; k++) {
          const [kStart] = timeSlots[k].split('|')
          if (timeToMin(kStart) < latestEnd) {
            rowSpan++
          } else {
            break
          }
        }

        const items = matching.map(matchSlot => {
          if (matchSlot.custom_label) {
            return {
              subject: matchSlot.custom_label,
              customColor: matchSlot.custom_color || 'F3E8FF',
              objectives: '',
              activities: '',
              resources: '',
            }
          }
          const dk = dkMap.get(matchSlot.timetable_detail_kelas_id)
          const subjectId = dk?.detail_kelas_subject_id
          const subjectName = subjMap.get(subjectId) || '-'
          const dateMatchWp = subjectId ? wpByDateAndSubject.get(`${dateStr}|${subjectId}`) : null
          return {
            subject: subjectName,
            objectives: dateMatchWp?.week_objectives || '',
            activities: dateMatchWp?.week_activities || '',
            resources: dateMatchWp?.week_resources || '',
          }
        })

        cells[cellKey] = {
          type: 'normal',
          subject: items[0].subject,
          customColor: items[0].customColor || null,
          objectives: items[0].objectives,
          activities: items[0].activities,
          resources: items[0].resources,
          items,
          rowSpan: rowSpan > 1 ? rowSpan : 1,
        }
      })
    })

    const finalCells = draftRes.data ? draftRes.data.draft_data.cells : cells

    let totalLessons = 0
    let filledLessons = 0
    Object.values(finalCells || {}).forEach(c => {
      if (!c || c.type !== 'normal') return
      const items = Array.isArray(c.items) && c.items.length > 0 ? c.items : [c]
      items.forEach(item => {
        if (!item || item.customColor) return
        totalLessons += 1
        if (String(item.objectives || '').trim() || String(item.resources || '').trim()) {
          filledLessons += 1
        }
      })
    })

    const yearId = targetKelas?.kelas_year_id || (yearIdVal ? parseInt(yearIdVal) : null)
    const unitId = targetKelas?.kelas_unit_id || targetKelas?.unit_id

    let reportSettings = null
    const rsList = rsRes.data || []
    const matchedRs = rsList.find(r => (unitId ? r.unit_id === unitId : true) && (yearId ? r.year_id === yearId : true)) || rsList[0]
    if (matchedRs) {
      reportSettings = {
        principalName: matchedRs.principal_name,
        principalTitle: matchedRs.principal_title,
        signatureUrl: matchedRs.signature_principal_url,
        stampUrl: matchedRs.stamp_url,
      }
    }

    return {
      kelasNama,
      weekLabel,
      timeSlots,
      days,
      cells: finalCells,
      reportSettings,
      presetName: resolvedTt.presetName || null,
      slotCoverage: { total: totalLessons, filled: filledLessons },
    }
  }

  const handlePreviewWo = async () => {
    if (!woDocxKelasId || !woDocxDate) {
      setWoDocxError('Please select class and week date')
      return
    }
    setWoDocxLoading(true)
    setWoPreviewLoading(true)
    setWoDocxError('')
    try {
      const data = await fetchWeeklyOverviewData(woDocxKelasId, woDocxDate, woDocxYearId)
      setWoPreviewData(data)
      setWoPreviewModalOpen(true)
    } catch (err) {
      setWoDocxError(err.message || 'Failed to generate Preview')
    } finally {
      setWoDocxLoading(false)
      setWoPreviewLoading(false)
    }
  }

  const handleDownloadWoDocx = async () => {
    if (!woDocxKelasId || !woDocxDate) {
      setWoDocxError('Please select class and week date')
      return
    }
    setWoDocxLoading(true)
    setWoDocxError('')
    try {
      const data = await fetchWeeklyOverviewData(woDocxKelasId, woDocxDate, woDocxYearId)
      const res = await fetch('/api/weekly-overview-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.details || errJson.error || 'Failed to generate DOCX')
      }

      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `Weekly_Overview_${data.kelasNama.replace(/[^a-zA-Z0-9]/g, '_')}_${data.weekLabel.replace(/[^a-zA-Z0-9]/g, '_')}.docx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)

      setWoDocxModalOpen(false)
    } catch (err) {
      setWoDocxError(err.message || 'Failed to export DOCX')
    } finally {
      setWoDocxLoading(false)
    }
  }

  // Comment AI Help state
  const [commentAiModalOpen, setCommentAiModalOpen] = useState(false)
  const [commentAiTarget, setCommentAiTarget] = useState(null) // { user_id, nama }
  const [commentAiInput, setCommentAiInput] = useState({ star1: '', star2: '', wish: '' })
  const [commentAiLoading, setCommentAiLoading] = useState(false)
  const [commentAiResult, setCommentAiResult] = useState('')
  const [commentAiError, setCommentAiError] = useState('')
  const [commentAiContradiction, setCommentAiContradiction] = useState(null) // { reason: '...' }
  const [commentAiRefining, setCommentAiRefining] = useState(false)
  const [commentRefiningId, setCommentRefiningId] = useState(null) // user_id being refined inline
  // Refine modal state
  const [refineModalOpen, setRefineModalOpen] = useState(false)
  const [refineModalTarget, setRefineModalTarget] = useState(null) // { user_id, nama }
  const [refineOriginal, setRefineOriginal] = useState('')
  const [refineLoading, setRefineLoading] = useState(false)
  const [refineResult, setRefineResult] = useState(null) // null | { no_change: bool, reason: string, refined: string }
  const [refineError, setRefineError] = useState('')
  
  // Grading Modal state
  const [gradingModalOpen, setGradingModalOpen] = useState(false)
  const [gradingAssessment, setGradingAssessment] = useState(null)
  const [gradingStudents, setGradingStudents] = useState([])
  const [gradingData, setGradingData] = useState({}) // { [detail_siswa_id]: { grade_id, criterion_grades: { A: 0-8, B: 0-8, C: 0-8, D: 0-8 }, final_grade, comments } }
  const [expandedStudents, setExpandedStudents] = useState(new Set())
  const [loadingGrading, setLoadingGrading] = useState(false)
  const [savingGrades, setSavingGrades] = useState(false)
  
  // Report state
  const [reportFilters, setReportFilters] = useState({
    year: '',
    semester: '',
    kelas: '',
    student: ''
  })
  const [reportYears, setReportYears] = useState([])
  const [reportKelasOptions, setReportKelasOptions] = useState([])
  const [reportStudents, setReportStudents] = useState([])
  const [loadingReport, setLoadingReport] = useState(false)
  const [loadingReportStudents, setLoadingReportStudents] = useState(false)
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0, name: '' })
  const [reportMode, setReportMode] = useState('single') // 'single' or 'class'
  const [includeCpPage, setIncludeCpPage] = useState(true) // whether to include CP pages in PDF
  const [showReportPreviewModal, setShowReportPreviewModal] = useState(false)
  
  // Class Recap state (for assessment tab)
  const [recapSemesterFilter, setRecapSemesterFilter] = useState('')
  const [loadingClassRecap, setLoadingClassRecap] = useState(false)
  
  // Comment tab state
  const [commentYear, setCommentYear] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('comment_filters')
        if (saved) return JSON.parse(saved).year || ''
      } catch (e) {}
    }
    return ''
  })
  const [commentSubject, setCommentSubject] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('comment_filters')
        if (saved) return JSON.parse(saved).subject || ''
      } catch (e) {}
    }
    return ''
  })
  const [commentKelas, setCommentKelas] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('comment_filters')
        if (saved) return JSON.parse(saved).kelas || ''
      } catch (e) {}
    }
    return ''
  })
  const [commentKelasOptions, setCommentKelasOptions] = useState([])
  const [commentSemester, setCommentSemester] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('comment_filters')
        if (saved) return JSON.parse(saved).semester || ''
      } catch (e) {}
    }
    return ''
  })
  const [commentStudents, setCommentStudents] = useState([])
  const [commentStudentGrades, setCommentStudentGrades] = useState({}) // { [user_id]: [{name, A, B, C, D}] }
  const [loadingComments, setLoadingComments] = useState(false)
  const [loadingCommentKelas, setLoadingCommentKelas] = useState(false)
  const [savingCommentId, setSavingCommentId] = useState(null)

  // Mentor Comment tab state
  const [isWaliKelas, setIsWaliKelas] = useState(false)
  const [mentorKelasOptions, setMentorKelasOptions] = useState([])
  const [mentorYear, setMentorYear] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('mentor_filters')
        if (saved) return JSON.parse(saved).year || ''
      } catch (e) {}
    }
    return ''
  })
  const [mentorKelas, setMentorKelas] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('mentor_filters')
        if (saved) return JSON.parse(saved).kelas || ''
      } catch (e) {}
    }
    return ''
  })
  const [mentorSemester, setMentorSemester] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('mentor_filters')
        if (saved) return JSON.parse(saved).semester || ''
      } catch (e) {}
    }
    return ''
  })
  const [mentorStudents, setMentorStudents] = useState([])
  const [loadingMentorComments, setLoadingMentorComments] = useState(false)
  const [savingMentorCommentId, setSavingMentorCommentId] = useState(null)

  // Daily Attendance state (kelas_attendance table) - Always defaults to today
  const [attendanceDate, setAttendanceDate] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [attendanceRecords, setAttendanceRecords] = useState({}) // { [detail_siswa_id]: { status, keterangan, id } }
  const [loadingAttendance, setLoadingAttendance] = useState(false)
  const [savingAttendanceId, setSavingAttendanceId] = useState(null)
  const [downloadingAttendanceExcel, setDownloadingAttendanceExcel] = useState(false)
  const [attendanceStudents, setAttendanceStudents] = useState([]) // [{detail_siswa_id, nama}]
  const [attendanceStats, setAttendanceStats] = useState({}) // { [detail_siswa_id]: { total_masuk, total_hari, hadir, terlambat, sakit, ijin, tidak_hadir, persentase } }
  const [attendanceExpanded, setAttendanceExpanded] = useState(true)

  // Wizard/Stepper state for Add Mode
  const [currentStep, setCurrentStep] = useState(0)
  const [wizardYear, setWizardYear] = useState('') // Selected year in wizard step 0
  
  // Assessment data for wizard step 7 (after formative assessment)
  const [wizardAssessment, setWizardAssessment] = useState({
    assessment_nama: '',
    assessment_keterangan: '',
    assessment_semester: '',
    assessment_relationship: '',
    assessment_conceptual_understanding: '',
    assessment_task_specific_description: '',
    assessment_instructions: '',
    selected_criteria: [],
    assessment_tsc: {} // Task Specific Clarification: { "criterionId_bandLabel_strandLabel": "content" }
  })
  const [wizardCriteria, setWizardCriteria] = useState([]) // Criteria options loaded when subject is selected
  const [wizardStrands, setWizardStrands] = useState([]) // Strands for selected criteria and MYP year
  const [wizardRubrics, setWizardRubrics] = useState([]) // Rubrics for the strands
  const [loadingStrands, setLoadingStrands] = useState(false)
  
  // IB Unit Planner Steps with guidance
  const plannerSteps = [
    {
      id: 'basic',
      title: 'Basic Information',
      description: 'Start by defining the unit title and duration',
      fields: ['topic_nama', 'topic_subject_id', 'topic_kelas_id', 'topic_urutan', 'topic_duration', 'topic_hours_per_week'],
      guidance: 'Select the subject and class for this unit. In IB MYP, unit titles are typically framed as engaging questions that provoke inquiry and exploration (e.g., "How does energy shape our world?"). Assign a unit number and specify the duration (weeks and hours per week).'
    },
    {
      id: 'inquiry',
      title: 'Inquiry Question',
      description: 'Define the central question that drives student inquiry',
      fields: ['topic_inquiry_question'],
      guidance: 'The inquiry question should be open-ended, thought-provoking, and aligned with the Statement of Inquiry. It guides student exploration throughout the unit.'
    },
    {
      id: 'concepts',
      title: 'Key & Related Concepts',
      description: 'Identify the conceptual understanding for this unit',
      fields: ['topic_key_concept', 'topic_related_concept', 'topic_global_context', 'topic_gc_exploration', 'topic_connections_global_context'],
      guidance: 'Key Concepts are 16 broad, transferable ideas in IB MYP (select 1-3). Related Concepts are subject-specific and vary by discipline (enter as comma-separated). Global Context connects learning to real-world issues that transcend subject boundaries.'
    },
    {
      id: 'statement',
      title: 'Statement of Inquiry',
      description: 'Create the statement that synthesizes concepts and context',
      fields: ['topic_conceptual_understanding', 'topic_statement'],
      guidance: 'Conceptual Understanding describes what students will come to understand through this unit — the big ideas and deep conceptual learning. The Statement of Inquiry integrates Key Concept + Related Concept + Global Context into a clear statement that guides the entire unit.'
    },
    {
      id: 'attributes',
      title: 'Learner Profile & Service',
      description: 'Define IB learner attributes and service learning opportunities',
      fields: ['topic_learner_profile', 'topic_service_learning'],
      guidance: 'Select IB Learner Profile attributes (e.g., Inquirers, Thinkers, Communicators) students will develop. Identify opportunities for service learning and action.'
    },
    {
      id: 'formativeAssessment',
      title: 'Formative Assessment',
      description: 'Plan formative assessments to monitor student learning progress',
      fields: ['topic_formative_assessment'],
      guidance: 'Formative assessments are ongoing assessments used to monitor student learning and provide feedback. They help teachers adjust instruction and help students identify areas for improvement. Examples include exit tickets, quizzes, peer assessments, journal reflections, and class discussions.'
    },
    {
      id: 'assessment',
      title: 'Assessment',
      description: 'Define the assessment task for this unit',
      fields: ['assessment_nama', 'assessment_semester', 'selected_criteria'],
      guidance: 'Create an assessment task that allows students to demonstrate their understanding of the unit. Select the criteria that will be assessed. Assessment date can be set later.'
    },
    {
      id: 'relationship',
      title: 'Assessment Relationship',
      description: 'Explain the connection between assessment and inquiry',
      fields: ['assessment_relationship'],
      guidance: 'Describe how the summative assessment relates to and measures the Statement of Inquiry. This connection ensures that the assessment is aligned with the conceptual understanding of the unit.'
    },
    {
      id: 'tsc',
      title: 'Task Specific Clarification',
      description: 'Define what students should demonstrate at each level',
      fields: ['assessment_tsc'],
      guidance: 'Task Specific Clarification (TSC) helps students understand what is expected at each achievement level (7-8, 5-6, 3-4, 1-2, 0) for this specific assessment task. Fill in the clarifications for each strand to customize the rubric.'
    },
    {
      id: 'reflection',
      title: 'Unit Reflection',
      description: 'Prior and After teaching reflections',
      fields: ['topic_reflection_prior', 'topic_reflection_after'],
      guidance: 'Prior Reflection: Before you begin teaching, reflect on your expectations, potential challenges, and how you will engage students. After Reflection: After completing the unit, reflect on what worked well, what could be improved, and student outcomes.'
    }
  ]
  
  // Persist tab + filters across navigation / page refresh
  useEffect(() => {
    if (typeof window !== 'undefined') localStorage.setItem('topic_active_tab', activeTab)
  }, [activeTab])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('planning_filters', JSON.stringify({
        year: filters.year,
        kelas: filters.kelas,
        subject: filters.subject
      }))
    }
  }, [filters.year, filters.kelas, filters.subject])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('weekly_plan_filters', JSON.stringify({
        year: wpYear,
        kelas: wpKelas,
        subject: wpSubject
      }))
    }
  }, [wpYear, wpKelas, wpSubject])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('assessment_filters', JSON.stringify({
        year: assessmentFilters.year,
        subject: assessmentFilters.subject,
        kelas: assessmentFilters.kelas,
        status: assessmentFilters.status
      }))
    }
  }, [assessmentFilters.year, assessmentFilters.subject, assessmentFilters.kelas, assessmentFilters.status])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('mentor_filters', JSON.stringify({
        year: mentorYear,
        kelas: mentorKelas,
        semester: mentorSemester
      }))
    }
  }, [mentorYear, mentorKelas, mentorSemester])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('comment_filters', JSON.stringify({
        year: commentYear,
        subject: commentSubject,
        kelas: commentKelas,
        semester: commentSemester
      }))
    }
  }, [commentYear, commentSubject, commentKelas, commentSemester])

  // Fetch kelas where logged-in user is wali kelas (or all kelas for admin / counselor / principal / curriculum)
  // When mentorYear changes, reload kelas options filtered by that year
  // Uses /api/class/list (SERVICE_ROLE_KEY) to bypass RLS — anon client is blocked in production.
  useEffect(() => {
    if (!currentUserId && !userIsAdmin && !userIsCurriculum && !userIsPrincipal && !userIsCounselor && !userIsPastoralCare) return
    const fetchWaliKelas = async () => {
      try {
        const broadRole = isAdminLike(userRole) || userIsAdmin || userIsCurriculum || userIsPrincipal || userIsCounselor || userIsPastoralCare || (userRole && (userRole.toLowerCase().includes('admin') || userRole.toLowerCase().includes('counselor') || userRole.toLowerCase().includes('principal')))

        // For admin / counselor / principal / curriculum: show Mentor & Attendance tabs immediately
        if (broadRole) setIsWaliKelas(true)

        // 1. Check if user is assigned as wali kelas in ANY MYP class (unconstrained by single year for tab visibility)
        const userClassesParams = new URLSearchParams()
        if (!broadRole && currentUserId) userClassesParams.set('user_id', String(currentUserId))
        userClassesParams.set('is_myp', 'true')

        const resAll = await fetch(`/api/class/list?${userClassesParams}`)
        let allClasses = []
        if (resAll.ok) {
          const jsonAll = await resAll.json()
          allClasses = jsonAll.data || []
          if (broadRole || allClasses.length > 0) {
            setIsWaliKelas(true)
          } else {
            setIsWaliKelas(false)
          }

          // If mentorYear is not yet set, default to the year of their assigned class or active year
          if (!mentorYear && allClasses.length > 0) {
            const firstClassYear = allClasses[0].kelas_year_id
            if (firstClassYear) setMentorYear(String(firstClassYear))
          }
        }

        // 2. Fetch kelas options for the currently selected mentorYear (or all if none selected)
        const filterParams = new URLSearchParams()
        if (!broadRole && currentUserId) filterParams.set('user_id', String(currentUserId))
        if (mentorYear) filterParams.set('year_id', String(mentorYear))
        filterParams.set('is_myp', 'true')

        const res = await fetch(`/api/class/list?${filterParams}`)
        if (res.ok) {
          const json = await res.json()
          const data = (json.data || []).sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
          setMentorKelasOptions(data)

          // Auto-select if single class available or validate existing selection
          setMentorKelas(prev => {
            if (!prev) return (data.length === 1 ? String(data[0].kelas_id) : '')
            const found = data.some(k => String(k.kelas_id) === String(prev))
            return found ? prev : (data.length === 1 ? String(data[0].kelas_id) : '')
          })
        }
      } catch (err) {
        console.error('[fetchWaliKelas] Error:', err)
        if (isAdminLike(userRole) || userIsAdmin || userIsCurriculum || userIsPrincipal || userIsCounselor || userIsPastoralCare) {
          setIsWaliKelas(true)
        }
      }
    }
    fetchWaliKelas()
  }, [currentUserId, userRole, mentorYear, userIsAdmin, userIsCurriculum, userIsPrincipal, userIsCounselor, userIsPastoralCare])

  // Get current user ID
  useEffect(() => {
    const userData = localStorage.getItem('user_data')
    const kr_id = localStorage.getItem('kr_id')
    const role = localStorage.getItem('user_role')
    console.log('🔍 User data from localStorage:', userData)

    // Set current user ID and role
    const parsedKrId = kr_id ? parseInt(kr_id, 10) : null
    if (parsedKrId && !Number.isNaN(parsedKrId)) {
      setCurrentUserId(parsedKrId)
    }
    if (role) {
      setUserRole(role)
    }

    // Read isCurriculum / isPrincipal / isCounselor / isPastoralCare / isAdmin flags synchronously before calling fetch functions
    let isCurriculum = false
    let isAdminFlag = false
    let isPrincipalFlag = false
    let isCounselorFlag = false
    let isPastoralCareFlag = false
    if (userData) {
      try {
        const parsedCheck = JSON.parse(userData)
        // Full subject access: is_admin flag, curriculum, or principal
        isCurriculum = !!parsedCheck.isCurriculum || !!parsedCheck.is_curriculum
        isAdminFlag = !!parsedCheck.isAdmin || !!parsedCheck.is_admin
        isPrincipalFlag = !!parsedCheck.isPrincipal || !!parsedCheck.is_principal
        isCounselorFlag = !!parsedCheck.isCounselor || !!parsedCheck.is_counselor
        isPastoralCareFlag = !!parsedCheck.isPastoralCare || !!parsedCheck.is_pastoral_care
        setUserIsCurriculum(isCurriculum)
        setUserIsAdmin(isAdminFlag)
        setUserIsPrincipal(isPrincipalFlag)
        setUserIsCounselor(isCounselorFlag)
        setUserIsPastoralCare(isPastoralCareFlag)
      } catch (e) {}
    }

    if (userData) {
      try {
        const parsed = JSON.parse(userData)
        console.log('📋 Parsed user data:', parsed)
        // Try multiple possible keys for user ID
        const userId = parsed.userID || parsed.user_id || parsed.userId || parsed.id
        console.log('👤 User ID:', userId)
        if (userId) {
          if (!parsedKrId || Number.isNaN(parsedKrId)) {
            const parsedUserId = parseInt(userId, 10)
            if (!Number.isNaN(parsedUserId)) setCurrentUserId(parsedUserId)
          }
          fetchSubjects(userId, role, isCurriculum || isPrincipalFlag, isAdminFlag)
          fetchDetailKelasForAssessment(userId, role, isCurriculum || isPrincipalFlag, isAdminFlag)
          fetchAllKelas(userId, role, isCurriculum || isPrincipalFlag, isAdminFlag) // Fetch all kelas for filter dropdown
        } else {
          console.warn('⚠️ No user ID found')
          setLoading(false)
        }
      } catch (e) {
        console.error('❌ Error parsing user data:', e)
        setLoading(false)
      }
    } else {
      console.warn('⚠️ No user data in localStorage')
      setLoading(false)
    }
  }, [])

  // Fetch all kelas for filter dropdown AND compute allowedKelasRaw (user-filtered).
  // allowedKelasRaw contains only kelas where the logged-in user is a teacher:
  //   - teacher_user_id = userId (explicit override in detail_kelas), OR
  //   - teacher_user_id IS NULL and subject.subject_user_id = userId (default teacher)
  //   - Excluded: teacher_user_id != null and teacher_user_id != userId (another teacher replaced them)
  const fetchAllKelas = async (userId, role, isCurriculum = false, isAdminFlag = false) => {
    try {
      const isAdminUser = (role?.toLowerCase() === 'admin') || isAdminFlag || isCurriculum

      // 1. Fetch units to identify MYP unit_ids
      const { data: unitsData } = await supabase
        .from('unit')
        .select('unit_id, unit_name, is_myp')

      const mypUnitIds = new Set(
        (unitsData || [])
          .filter(u => u.is_myp === true || (u.unit_name && u.unit_name.toUpperCase().includes('MYP')))
          .map(u => u.unit_id)
      )

      // 2. Fetch raw kelas and strictly filter for MYP units only
      const { data: rawKelasData, error: kelasError } = await supabase
        .from('kelas')
        .select('kelas_id, kelas_nama, kelas_year_id, kelas_unit_id')
        .order('kelas_nama')
      if (kelasError) throw kelasError

      const kelasData = (rawKelasData || [])
        .filter(k => mypUnitIds.has(k.kelas_unit_id))
        .sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))

      const { data: yearData, error: yearError } = await supabase
        .from('year')
        .select('year_id, year_name, start_date, end_date')
        .order('year_name', { ascending: false })
      if (yearError) throw yearError

      // Compute allowedKelasRaw: kelas user is permitted to teach
      let allowed = []
      if (isAdminUser) {
        // Admin can create unit in any class
        allowed = kelasData || []
      } else if (userId) {
        // 1. Get all subjects owned by the user (global default teacher)
        const { data: ownedSubjects } = await supabase
          .from('subject')
          .select('subject_id')
          .eq('subject_user_id', userId)
        const ownedSubjectIds = new Set((ownedSubjects || []).map(s => s.subject_id))

        // 2. Get all detail_kelas rows (chunked pagination to avoid Supabase 1,000-row cap)
        const allDetailKelas = await fetchAllRows((from, to) =>
          supabase
            .from('detail_kelas')
            .select('detail_kelas_kelas_id, detail_kelas_subject_id, teacher_user_id')
            .order('detail_kelas_id', { ascending: true })
            .range(from, to)
        )

        const allowedKelasIds = new Set()
        for (const dk of (allDetailKelas || [])) {
          if (dk.teacher_user_id) {
            // Explicit override: only allowed if override is for this user
            if (dk.teacher_user_id === userId) {
              allowedKelasIds.add(dk.detail_kelas_kelas_id)
            }
          } else {
            // No override: allowed if user owns the subject globally
            if (ownedSubjectIds.has(dk.detail_kelas_subject_id)) {
              allowedKelasIds.add(dk.detail_kelas_kelas_id)
            }
          }
        }

        allowed = (kelasData || []).filter(k => allowedKelasIds.has(k.kelas_id))
        console.log('📚 Allowed kelas for wizard:', allowed.length, 'of', kelasData?.length)
      }

      setAllowedKelasRaw(allowed)
      setAllKelasRaw(kelasData || [])

      // Filter academic years: non-admin teachers ONLY see academic years where they teach
      const allowedYearIds = new Set(allowed.map(k => String(k.kelas_year_id)))
      const effectiveYears = isAdminUser
        ? (yearData || [])
        : (yearData || []).filter(y => allowedYearIds.has(String(y.year_id)))
      const finalYears = effectiveYears.length > 0 ? effectiveYears : (yearData || [])
      setYearOptions(finalYears)

      // Auto-select the year whose range contains today within finalYears
      const today = new Date()
      const current = finalYears.find(y => {
        if (!y.start_date || !y.end_date) return false
        const s = new Date(y.start_date + 'T00:00:00')
        const e = new Date(y.end_date + 'T23:59:59')
        return s <= today && today <= e
      })
      const defaultYearId = current ? String(current.year_id) : (finalYears.length > 0 ? String(finalYears[0].year_id) : '')

      // For the list/filter dropdown
      const kelasSource = isAdminUser ? (kelasData || []) : allowed
      let filteredForDropdown = defaultYearId
        ? kelasSource.filter(k => String(k.kelas_year_id) === defaultYearId)
        : kelasSource

      setAllKelas(filteredForDropdown)

      // Automatically sync active academic year across all tabs & wizard (reset stale kelas from prior year)
      if (defaultYearId) {
        const isKelasValidForYear = (kelasId, targetYear) => {
          if (!kelasId) return true
          return kelasSource.some(k => String(k.kelas_id) === String(kelasId) && String(k.kelas_year_id) === String(targetYear))
        }
        setFilters(prev => {
          const nextYear = (!prev.year || !finalYears.some(y => String(y.year_id) === String(prev.year))) ? defaultYearId : prev.year
          const keepKelas = String(nextYear) === String(prev.year) && isKelasValidForYear(prev.kelas, nextYear)
          return {
            ...prev,
            year: nextYear,
            kelas: keepKelas ? prev.kelas : ''
          }
        })
        setWpYear(prev => (!prev || !finalYears.some(y => String(y.year_id) === String(prev))) ? defaultYearId : prev)
        setMentorYear(prev => (!prev || !finalYears.some(y => String(y.year_id) === String(prev))) ? defaultYearId : prev)
        setCommentYear(prev => (!prev || !finalYears.some(y => String(y.year_id) === String(prev))) ? defaultYearId : prev)
        setWizardYear(prev => (!prev || !finalYears.some(y => String(y.year_id) === String(prev))) ? defaultYearId : prev)
        setAssessmentFilters(prev => {
          const nextYear = (!prev.year || !finalYears.some(y => String(y.year_id) === String(prev.year))) ? defaultYearId : prev.year
          const keepKelas = String(nextYear) === String(prev.year) && isKelasValidForYear(prev.kelas, nextYear)
          return {
            ...prev,
            year: nextYear,
            kelas: keepKelas ? prev.kelas : ''
          }
        })
        setReportFilters(prev => {
          const nextYear = (!prev.year || !finalYears.some(y => String(y.year_id) === String(prev.year))) ? defaultYearId : prev.year
          const keepKelas = String(nextYear) === String(prev.year) && isKelasValidForYear(prev.kelas, nextYear)
          return {
            ...prev,
            year: nextYear,
            kelas: keepKelas ? prev.kelas : ''
          }
        })
      }

      console.log('📚 All kelas loaded for filter:', kelasData)
    } catch (err) {
      console.error('❌ Error fetching all kelas:', err)
    }
  }

  // Fetch subjects that the current user teaches in the given kelas.
  // Rules (same as the allowed-kelas logic but per-subject per-class):
  //   - detail_kelas row for this kelas where teacher_user_id = userId (override), OR
  //   - detail_kelas row for this kelas where teacher_user_id IS NULL and subject.subject_user_id = userId
  const fetchSubjectsForKelas = async (kelasId) => {
    if (!kelasId) {
      setSubjectsForSelectedKelas([])
      return
    }
    try {
      const userData = localStorage.getItem('user_data')
      const role = localStorage.getItem('user_role')
      let userId = null
      let isAdminUser = false
      if (userData) {
        const parsed = JSON.parse(userData)
        userId = parsed.userID || parsed.user_id || parsed.userId || parsed.id
        const isCurr = !!parsed.isCurriculum || !!parsed.isPrincipal
        const isAdmF = !!parsed.isAdmin
        isAdminUser = (role?.toLowerCase() === 'admin') || isAdmF || isCurr
      }

      // Get all detail_kelas rows for this kelas
      const { data: detailRows, error: detailErr } = await supabase
        .from('detail_kelas')
        .select('detail_kelas_subject_id, teacher_user_id')
        .eq('detail_kelas_kelas_id', kelasId)
      if (detailErr) throw detailErr

      let allowedSubjectIds
      if (isAdminUser) {
        allowedSubjectIds = (detailRows || []).map(d => d.detail_kelas_subject_id)
        if (allowedSubjectIds.length === 0) {
          const { data: allSubjects } = await supabase
            .from('subject')
            .select('subject_id, subject_name')
            .order('subject_name')
          setSubjectsForSelectedKelas(allSubjects || [])
          return
        }
      } else {
        // Get subjects owned by user
        const { data: ownedSubjects } = await supabase
          .from('subject')
          .select('subject_id')
          .eq('subject_user_id', userId)
        const ownedSubjectIds = new Set((ownedSubjects || []).map(s => s.subject_id))

        allowedSubjectIds = (detailRows || [])
          .filter(d => {
            if (d.teacher_user_id) return d.teacher_user_id === userId
            return ownedSubjectIds.has(d.detail_kelas_subject_id)
          })
          .map(d => d.detail_kelas_subject_id)
      }

      if (allowedSubjectIds.length === 0) {
        setSubjectsForSelectedKelas([])
        return
      }

      const { data: subjectData, error: subjectErr } = await supabase
        .from('subject')
        .select('subject_id, subject_name')
        .in('subject_id', allowedSubjectIds)
        .order('subject_name')
      if (subjectErr) throw subjectErr

      setSubjectsForSelectedKelas(subjectData || [])
      console.log('📚 Subjects for kelas', kelasId, ':', subjectData?.length)
    } catch (err) {
      console.error('❌ Error fetching subjects for kelas:', err)
      setSubjectsForSelectedKelas([])
    }
  }

  // Fetch kelas for selected subject via detail_kelas mapping (respecting teacher_user_id override for non-admins)
  const fetchKelasForSubject = async (subjectId) => {
    if (!subjectId) {
      setAllKelas([])
      return
    }
    try {
      setKelasLoading(true)
      console.log('🔍 Fetching kelas for subject:', subjectId)

      const { userId: effUserId, isAdminUser: effIsAdmin } = resolveEffectiveAuth()
      
      // Find kelas via detail_kelas mapping
      const { data: dk, error: dkErr } = await supabase
        .from('detail_kelas')
        .select('detail_kelas_kelas_id, teacher_user_id')
        .eq('detail_kelas_subject_id', subjectId)
      
      if (dkErr) throw dkErr

      let filteredDk = dk || []
      if (!effIsAdmin && effUserId) {
        const { data: subjRow } = await supabase
          .from('subject')
          .select('subject_user_id')
          .eq('subject_id', subjectId)
          .maybeSingle()
        const subjectOwnerId = subjRow?.subject_user_id ? Number(subjRow.subject_user_id) : null
        filteredDk = filteredDk.filter(d => {
          if (d.teacher_user_id) return Number(d.teacher_user_id) === Number(effUserId)
          return subjectOwnerId === Number(effUserId)
        })
      }
      
      const kelasIds = Array.from(new Set(filteredDk.map(d => d.detail_kelas_kelas_id).filter(Boolean)))
      
      let kelasList = []
      if (kelasIds.length > 0) {
        const { data: kData, error: kErr } = await supabase
          .from('kelas')
          .select('kelas_id, kelas_nama')
          .in('kelas_id', kelasIds)
          .order('kelas_nama')
        
        if (kErr) throw kErr
        kelasList = kData || []
      }
      
      console.log('📚 Kelas loaded:', kelasList)
      setAllKelas(kelasList)
      
      // Also fetch criteria for this subject (for wizard step 7)
      fetchCriteriaForSubject(subjectId)
    } catch (err) {
      console.error('❌ Error fetching kelas:', err)
      setAllKelas([])
    } finally {
      setKelasLoading(false)
    }
  }
  
  // Fetch criteria for a subject (used in wizard step 7)
  const fetchCriteriaForSubject = async (subjectId) => {
    if (!subjectId) {
      setWizardCriteria([])
      return
    }
    try {
      const { data, error } = await supabase
        .from('criteria')
        .select('criterion_id, code, name')
        .eq('subject_id', subjectId)
        .order('code')
      
      if (error) throw error
      setWizardCriteria(data || [])
    } catch (err) {
      console.error('❌ Error fetching criteria:', err)
      setWizardCriteria([])
    }
  }

  // Fetch strands and rubrics for selected criteria (used in TSC step)
  const fetchStrandsForCriteria = useCallback(async (criteriaIds, mypYear) => {
    if (!criteriaIds || criteriaIds.length === 0 || !mypYear) {
      setWizardStrands([])
      setWizardRubrics([])
      return
    }
    
    setLoadingStrands(true)
    try {
      // Fetch candidate strands across available year levels and resolve the best MYP benchmark per criterion
      // (supports units stored with MYP Year 2 / 4 or subjects that only define Year 1 strands).
      const { data: rawStrandsData, error: strandsError } = await supabase
        .from('strands')
        .select('strand_id, criterion_id, year_level, label, content')
        .in('criterion_id', criteriaIds)
        .order('label')
      
      if (strandsError) throw strandsError

      const strandsData = resolveStrandsForCriteria(rawStrandsData || [], criteriaIds, mypYear)
      setWizardStrands(strandsData)
      
      // Fetch rubrics for these strands
      if (strandsData.length > 0) {
        const strandIds = strandsData.map(s => s.strand_id)
        const { data: rubricsData, error: rubricsError } = await supabase
          .from('rubrics')
          .select('rubric_id, strand_id, band_label, description, min_score, max_score')
          .in('strand_id', strandIds)
          .order('max_score', { ascending: false })
        
        if (rubricsError) throw rubricsError
        setWizardRubrics(rubricsData || [])
      } else {
        setWizardRubrics([])
      }
    } catch (err) {
      console.error('❌ Error fetching strands:', err)
      setWizardStrands([])
      setWizardRubrics([])
    } finally {
      setLoadingStrands(false)
    }
  }, [])

  // Fetch subjects for current user
  const fetchSubjects = async (userId, role, isCurriculum = false, isAdminFlag = false) => {
    try {
      console.log('🔍 Fetching subjects for user:', userId, 'role:', role, 'isCurriculum:', isCurriculum, 'isAdmin:', isAdminFlag)
      const isAdmin = (role?.toLowerCase() === 'admin') || isAdminFlag || isCurriculum

      let subjectIds = []

      if (!isAdmin) {
        // 1. Subjects where user is global owner
        const { data: ownedSubjects } = await supabase
          .from('subject')
          .select('subject_id')
          .eq('subject_user_id', userId)
        const ownedIds = (ownedSubjects || []).map(s => s.subject_id)

        // 2. Subjects assigned to this teacher via detail_kelas override
        const { data: overrideDetails } = await supabase
          .from('detail_kelas')
          .select('detail_kelas_subject_id')
          .eq('teacher_user_id', userId)
        const overrideIds = (overrideDetails || []).map(d => d.detail_kelas_subject_id)

        // Union of both
        subjectIds = [...new Set([...ownedIds, ...overrideIds])]
      }

      let query = supabase
        .from('subject')
        .select('subject_id, subject_name, subject_guide, custom_grade_boundaries')
      if (!isAdmin) {
        if (subjectIds.length === 0) {
          setSubjects([])
          setLoading(false)
          return
        }
        query = query.in('subject_id', subjectIds)
      }
      const { data, error } = await query.order('subject_name')
      
      console.log('📚 Subjects response:', { data, error })
      if (error) throw error
      setSubjects(data || [])
      
      // After getting subjects, fetch topics
      if (data && data.length > 0) {
        console.log('✅ Found subjects:', data.length)
        fetchTopics(data.map(s => s.subject_id))
      } else {
        console.warn('⚠️ No subjects found for user')
        setLoading(false)
      }
    } catch (err) {
      console.error('❌ Error fetching subjects:', err)
      setLoading(false)
    }
  }
  
  // Fetch topics for given subject IDs
  const fetchTopics = async (subjectIds) => {
    try {
      setLoading(true)
      console.log('🔍 Fetching topics for subjects:', subjectIds)
      
      // Fetch topics only for user's subjects
      let { data: topicsData, error: topicsError } = await supabase
        .from('topic')
        .select(`
          topic_id,
          topic_nama,
          topic_subject_id,
          topic_kelas_id,
          topic_year,
          topic_urutan,
          topic_duration,
          topic_hours_per_week,
          topic_planner,
          topic_inquiry_question,
          topic_global_context,
          topic_gc_exploration,
          topic_connections_global_context,
          topic_key_concept,
          topic_related_concept,
          topic_statement,
          topic_conceptual_understanding,
          topic_learner_profile,
          topic_service_learning,
          topic_atl,
          topic_content,
          topic_learning_process,
          topic_formative_assessment,
          topic_differentiation,
          topic_summative_assessment,
          topic_relationship_summative_assessment_statement_of_inquiry,
          topic_reflection_prior,
          topic_reflection_after,
          topic_status
        `)
        .in('topic_subject_id', subjectIds)
        .order('topic_nama')
      
      console.log('📖 Topics response:', { data: topicsData, error: topicsError })
      if (topicsError) throw topicsError
      
      // Fetch all kelas names
      const kelasIds = [...new Set(topicsData?.map(t => t.topic_kelas_id).filter(Boolean))]
      if (kelasIds.length > 0) {
        const { data: kelasData, error: kelasError } = await supabase
          .from('kelas')
          .select('kelas_id, kelas_nama')
          .in('kelas_id', kelasIds)
        
        if (!kelasError && kelasData) {
          const map = new Map()
          kelasData.forEach(k => map.set(k.kelas_id, k.kelas_nama))
          setKelasNameMap(map)
        }
      }
      
      console.log('✅ Setting topics:', topicsData?.length || 0)
      setTopics(topicsData || [])
    } catch (err) {
      console.error('❌ Error fetching topics:', err)
    } finally {
      setLoading(false)
    }
  }

  // Fetch assessments with related data (respecting detail_kelas.teacher_user_id override & chunked pagination > 1,000 rows)
  const fetchAssessments = async () => {
    try {
      setLoadingAssessments(true)
      console.log('🔍 Fetching assessments')
      
      const { userId: effUserId, isAdminUser: effIsAdmin } = resolveEffectiveAuth()

      // Get subject IDs that belong to current user
      const userSubjectIds = subjects.map(s => s.subject_id)
      
      if (userSubjectIds.length === 0) {
        console.log('⚠️ No subjects found for user')
        setAssessmentKelasOptions([])
        setAssessments([])
        setLoadingAssessments(false)
        return
      }
      
      // First, get detail_kelas rows belonging to user's candidate subjects (chunked to avoid 1,000-row limit)
      let detailKelasForUser = []
      for (const sChunk of chunkArray(userSubjectIds, 150)) {
        const rows = await fetchAllRows((from, to) =>
          supabase
            .from('detail_kelas')
            .select('detail_kelas_id, detail_kelas_kelas_id, detail_kelas_subject_id, teacher_user_id')
            .in('detail_kelas_subject_id', sChunk)
            .order('detail_kelas_id', { ascending: true })
            .range(from, to)
        )
        detailKelasForUser = detailKelasForUser.concat(rows)
      }

      // Apply teacher_user_id override rule for non-admins:
      // - If detail_kelas.teacher_user_id is set -> ONLY visible to that overridden teacher
      // - If detail_kelas.teacher_user_id is NULL -> ONLY visible to the global subject owner (subject_user_id)
      if (!effIsAdmin && effUserId) {
        const { data: ownedSubjects, error: ownedErr } = await supabase
          .from('subject')
          .select('subject_id')
          .eq('subject_user_id', effUserId)
        if (ownedErr) throw ownedErr
        const ownedSubjectIds = new Set((ownedSubjects || []).map(s => Number(s.subject_id)))

        detailKelasForUser = detailKelasForUser.filter(dk => {
          if (dk.teacher_user_id) return Number(dk.teacher_user_id) === Number(effUserId)
          return ownedSubjectIds.has(Number(dk.detail_kelas_subject_id))
        })
      }
      
      const userDetailKelasIds = detailKelasForUser.map(dk => dk.detail_kelas_id)
      const userKelasIds = [...new Set(detailKelasForUser.map(dk => dk.detail_kelas_kelas_id).filter(Boolean))]
      
      // Fetch kelas names for filter dropdown
      if (userKelasIds.length > 0) {
        const { data: kelasData, error: kelasError } = await supabase
          .from('kelas')
          .select('kelas_id, kelas_nama, kelas_unit_id, kelas_year_id')
          .in('kelas_id', userKelasIds)
          .order('kelas_nama')
        
        if (!kelasError && kelasData) {
          const { data: unitsData } = await supabase.from('unit').select('unit_id, unit_name, is_myp')
          const mypIds = new Set((unitsData || []).filter(u => u.is_myp || (u.unit_name && u.unit_name.toUpperCase().includes('MYP'))).map(u => u.unit_id))
          const filteredSorted = kelasData
            .filter(k => mypIds.has(k.kelas_unit_id))
            .sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
          setAssessmentKelasOptions(filteredSorted)
          setAssessmentFilters(prev =>
            prev.kelas && !filteredSorted.some(k => String(k.kelas_id) === String(prev.kelas))
              ? { ...prev, kelas: '' }
              : prev
          )
        }
      } else {
        setAssessmentKelasOptions([])
      }
      
      if (userDetailKelasIds.length === 0) {
        console.log('⚠️ No detail_kelas found for user subjects')
        setAssessments([])
        setLoadingAssessments(false)
        return
      }
      
      // Fetch assessments for allowed detail_kelas (chunked + paginated)
      let assessmentsData = []
      for (const dkChunk of chunkArray(userDetailKelasIds, 150)) {
        const rows = await fetchAllRows((from, to) =>
          supabase
            .from('assessment')
            .select(`
              assessment_id,
              assessment_nama,
              assessment_tanggal,
              assessment_keterangan,
              assessment_status,
              assessment_user_id,
              assessment_detail_kelas_id,
              assessment_topic_id,
              assessment_semester,
              assessment_tsc
            `)
            .in('assessment_detail_kelas_id', dkChunk)
            .order('assessment_id', { ascending: true })
            .range(from, to)
        )
        assessmentsData = assessmentsData.concat(rows)
      }
      assessmentsData.sort((a, b) => {
        const dA = a.assessment_tanggal ? new Date(a.assessment_tanggal).getTime() : 0
        const dB = b.assessment_tanggal ? new Date(b.assessment_tanggal).getTime() : 0
        return dB - dA
      })
      
      // Get unique detail_kelas_ids present on fetched assessments
      const detailKelasIdsSet = new Set(assessmentsData.map(a => a.assessment_detail_kelas_id).filter(Boolean))
      
      let detailKelasMap = new Map()
      let subjectMap = new Map()
      let kelasMap = new Map()
      
      if (detailKelasIdsSet.size > 0) {
        const detailKelasData = detailKelasForUser.filter(dk => detailKelasIdsSet.has(dk.detail_kelas_id))
        const subjectIds = [...new Set(detailKelasData.map(dk => dk.detail_kelas_subject_id).filter(Boolean))]
        const kelasIds = [...new Set(detailKelasData.map(dk => dk.detail_kelas_kelas_id).filter(Boolean))]
        
        // Fetch subjects (include subject_user_id as default fallback when detail_kelas.teacher_user_id is null)
        if (subjectIds.length > 0) {
          const { data: subjectsData, error: sError } = await supabase
            .from('subject')
            .select('subject_id, subject_name, subject_user_id')
            .in('subject_id', subjectIds)
          
          if (!sError && subjectsData) {
            subjectsData.forEach(s => subjectMap.set(s.subject_id, { name: s.subject_name, user_id: s.subject_user_id }))
          }
        }
        
        // Fetch kelas
        if (kelasIds.length > 0) {
          const { data: kelasData, error: kError } = await supabase
            .from('kelas')
            .select('kelas_id, kelas_nama, kelas_year_id')
            .in('kelas_id', kelasIds)
          
          if (!kError && kelasData) {
            kelasData.forEach(k => kelasMap.set(k.kelas_id, { nama: k.kelas_nama, year_id: k.kelas_year_id }))
          }
        }
        
        // Build detail_kelas map (including teacher_user_id override)
        detailKelasData.forEach(dk => {
          detailKelasMap.set(dk.detail_kelas_id, {
            subject_id: dk.detail_kelas_subject_id,
            kelas_id: dk.detail_kelas_kelas_id,
            teacher_user_id: dk.teacher_user_id || null
          })
        })
      }
      
      // Get unique user IDs — collect assessment creators, default subject owners, and class teacher overrides
      const assessmentUserIds = assessmentsData.map(a => a.assessment_user_id).filter(Boolean)
      const subjectUserIds = [...subjectMap.values()].map(v => v?.user_id).filter(Boolean)
      const overrideTeacherIds = [...detailKelasMap.values()].map(v => v?.teacher_user_id).filter(Boolean)
      const userIds = [...new Set([...assessmentUserIds, ...subjectUserIds, ...overrideTeacherIds])]
      let userMap = new Map()
      
      if (userIds.length > 0) {
        const { data: usersData, error: uError } = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang')
          .in('user_id', userIds)
        
        if (!uError && usersData) {
          usersData.forEach(u => {
            userMap.set(u.user_id, `${u.user_nama_depan} ${u.user_nama_belakang}`.trim())
          })
        }
      }
      
      // Get unique topic IDs
      const topicIds = [...new Set(assessmentsData.map(a => a.assessment_topic_id).filter(Boolean))]
      let topicMap = new Map()
      
      if (topicIds.length > 0) {
        for (const tChunk of chunkArray(topicIds, 150)) {
          const { data: topicsData, error: tError } = await supabase
            .from('topic')
            .select('topic_id, topic_nama, topic_urutan')
            .in('topic_id', tChunk)
          
          if (!tError && topicsData) {
            topicsData.forEach(t => {
              topicMap.set(t.topic_id, { nama: t.topic_nama, urutan: t.topic_urutan })
            })
          }
        }
      }
      
      // Fetch criteria for assessments from junction table (chunked + paginated)
      const assessmentIds = assessmentsData.map(a => a.assessment_id)
      let assessmentCriteriaMap = new Map() // assessment_id -> array of criteria
      
      if (assessmentIds.length > 0) {
        let junctionData = []
        for (const aChunk of chunkArray(assessmentIds, 150)) {
          const rows = await fetchAllRows((from, to) =>
            supabase
              .from('assessment_criteria')
              .select('assessment_id, criterion_id')
              .in('assessment_id', aChunk)
              .order('assessment_id', { ascending: true })
              .range(from, to)
          )
          junctionData = junctionData.concat(rows)
        }
        
        if (junctionData.length > 0) {
          // Group by assessment_id
          junctionData.forEach(j => {
            if (!assessmentCriteriaMap.has(j.assessment_id)) {
              assessmentCriteriaMap.set(j.assessment_id, [])
            }
            assessmentCriteriaMap.get(j.assessment_id).push(j.criterion_id)
          })
          
          // Fetch all unique criterion details
          const allCriterionIds = [...new Set(junctionData.map(j => j.criterion_id))]
          let criterionMap = new Map()
          
          if (allCriterionIds.length > 0) {
            const { data: criteriaData, error: cError } = await supabase
              .from('criteria')
              .select('criterion_id, code, name')
              .in('criterion_id', allCriterionIds)
            
            if (!cError && criteriaData) {
              criteriaData.forEach(c => {
                criterionMap.set(c.criterion_id, { code: c.code, name: c.name })
              })
            }
          }
          
          // Map criteria details to assessments
          assessmentCriteriaMap.forEach((criterionIds, assessmentId) => {
            const criteriaDetails = criterionIds.map(id => criterionMap.get(id)).filter(Boolean)
            assessmentCriteriaMap.set(assessmentId, criteriaDetails)
          })
        }
      }
      
      // Fetch graded student counts per assessment (chunked fetchAllRows to bypass Supabase 1,000-row hard cap)
      let gradedCountMap = new Map() // assessment_id -> count
      if (assessmentIds.length > 0) {
        for (const aChunk of chunkArray(assessmentIds, 150)) {
          const gradesCountData = await fetchAllRows((from, to) =>
            supabase
              .from('assessment_grades')
              .select('grade_id, assessment_id')
              .in('assessment_id', aChunk)
              .order('grade_id', { ascending: true })
              .range(from, to)
          )
          gradesCountData.forEach(g => {
            gradedCountMap.set(g.assessment_id, (gradedCountMap.get(g.assessment_id) || 0) + 1)
          })
        }
      }

      // Fetch total students per kelas (chunked fetchAllRows to bypass Supabase 1,000-row cap)
      const allKelasIds = [...kelasMap.keys()]
      let studentCountMap = new Map() // kelas_id -> count
      if (allKelasIds.length > 0) {
        for (const kChunk of chunkArray(allKelasIds, 150)) {
          const studentCountData = await fetchAllRows((from, to) =>
            supabase
              .from('detail_siswa')
              .select('detail_siswa_id, detail_siswa_kelas_id')
              .in('detail_siswa_kelas_id', kChunk)
              .order('detail_siswa_id', { ascending: true })
              .range(from, to)
          )
          studentCountData.forEach(ds => {
            studentCountMap.set(ds.detail_siswa_kelas_id, (studentCountMap.get(ds.detail_siswa_kelas_id) || 0) + 1)
          })
        }
      }

      // Merge all data (teacher resolution priority: detail_kelas.teacher_user_id -> subject.subject_user_id -> assessment.assessment_user_id)
      const enrichedAssessments = assessmentsData.map(a => {
        const detailKelas = detailKelasMap.get(a.assessment_detail_kelas_id) || {}
        const criteria = assessmentCriteriaMap.get(a.assessment_id) || []
        const topicData = topicMap.get(a.assessment_topic_id) || {}
        const effectiveTeacherId = detailKelas.teacher_user_id || subjectMap.get(detailKelas.subject_id)?.user_id || a.assessment_user_id || null
        return {
          ...a,
          subject_id: detailKelas.subject_id,
          subject_name: subjectMap.get(detailKelas.subject_id)?.name || 'N/A',
          kelas_id: detailKelas.kelas_id,
          kelas_nama: kelasMap.get(detailKelas.kelas_id)?.nama || '',
          kelas_year_id: kelasMap.get(detailKelas.kelas_id)?.year_id || null,
          teacher_user_id: detailKelas.teacher_user_id || null,
          effective_teacher_id: effectiveTeacherId,
          teacher_name: userMap.get(effectiveTeacherId) || userMap.get(a.assessment_user_id) || 'Unknown',
          topic_nama: topicData.nama || null,
          topic_urutan: topicData.urutan || 999,
          criteria: criteria, // Array of { code, name }
          graded_count: gradedCountMap.get(a.assessment_id) || 0,
          total_students: studentCountMap.get(detailKelas.kelas_id) || 0
        }
      })
      
      console.log('✅ Enriched assessments:', enrichedAssessments.length)
      setAssessments(enrichedAssessments)
    } catch (err) {
      console.error('❌ Error fetching assessments:', err)
    } finally {
      setLoadingAssessments(false)
    }
  }
  
  // Fetch detail_kelas for assessment form
  const fetchDetailKelasForAssessment = async (userId, role, isCurriculum = false, isAdminFlag = false) => {
    try {
      const isAdmin = (role?.toLowerCase() === 'admin') || isAdminFlag || isCurriculum

      let subjectIds = []
      let ownedIdSet = new Set()

      if (!isAdmin) {
        // 1. Subjects where user is global owner
        const { data: ownedSubjects } = await supabase
          .from('subject')
          .select('subject_id')
          .eq('subject_user_id', userId)
        const ownedIds = (ownedSubjects || []).map(s => s.subject_id)
        ownedIdSet = new Set(ownedIds.map(Number))

        // 2. detail_kelas where teacher is overridden to this user
        const { data: overrideDetails } = await supabase
          .from('detail_kelas')
          .select('detail_kelas_subject_id')
          .eq('teacher_user_id', userId)
        const overrideSubjectIds = (overrideDetails || []).map(d => d.detail_kelas_subject_id)

        subjectIds = [...new Set([...ownedIds, ...overrideSubjectIds])]
      }

      // Get subjects
      let subjectQuery = supabase
        .from('subject')
        .select('subject_id, subject_name')
      if (!isAdmin) {
        if (subjectIds.length === 0) {
          setDetailKelasOptions([])
          return
        }
        subjectQuery = subjectQuery.in('subject_id', subjectIds)
      }
      const { data: subjectsData, error: subjectsError } = await subjectQuery.order('subject_name')
      
      if (subjectsError) throw subjectsError
      if (!subjectsData || subjectsData.length === 0) {
        setDetailKelasOptions([])
        return
      }
      
      const allSubjectIds = subjectsData.map(s => s.subject_id)
      
      // Get detail_kelas — but for non-admin, only rows where:
      //   teacher_user_id = userId (override) OR (teacher_user_id IS NULL AND subject belongs to user)
      let detailQuery = supabase
        .from('detail_kelas')
        .select('detail_kelas_id, detail_kelas_subject_id, detail_kelas_kelas_id, teacher_user_id')
        .in('detail_kelas_subject_id', allSubjectIds)
      const { data: details, error: detailErr } = await detailQuery
      
      if (detailErr) throw detailErr
      if (!details || details.length === 0) {
        setDetailKelasOptions([])
        return
      }

      // For non-admin: filter to only rows where this teacher is responsible
      const filteredDetails = isAdmin ? details : details.filter(d => {
        if (d.teacher_user_id) return Number(d.teacher_user_id) === Number(userId)
        return ownedIdSet.has(Number(d.detail_kelas_subject_id))
      })

      if (filteredDetails.length === 0) {
        setDetailKelasOptions([])
        return
      }
      
      const kelasIds = Array.from(new Set(filteredDetails.map(d => d.detail_kelas_kelas_id)))
      
      // Get kelas names
      const { data: kelasData, error: kelasErr } = await supabase
        .from('kelas')
        .select('kelas_id, kelas_nama')
        .in('kelas_id', kelasIds)
      
      if (kelasErr) throw kelasErr
      
      const kelasMap = new Map((kelasData || []).map(k => [k.kelas_id, k.kelas_nama]))
      const subjectMap = new Map((subjectsData || []).map(s => [s.subject_id, s.subject_name]))
      
      const options = filteredDetails.map(d => ({
        detail_kelas_id: d.detail_kelas_id,
        subject_id: d.detail_kelas_subject_id,
        subject_name: subjectMap.get(d.detail_kelas_subject_id) || 'Unknown Subject',
        kelas_id: d.detail_kelas_kelas_id,
        kelas_nama: kelasMap.get(d.detail_kelas_kelas_id) || '-'
      }))
      
      options.sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '') || (a.subject_name || '').localeCompare(b.subject_name || ''))
      
      setDetailKelasOptions(options)
    } catch (err) {
      console.error('Error fetching detail_kelas:', err)
    }
  }
  
  // Notify vice principal
  const notifyVicePrincipal = async (assessmentId) => {
    if (!assessmentId) {
      return
    }

    try {
      const response = await fetch('/api/notifications/assessment-submitted', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ assessmentId })
      })

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}))
        console.warn('Assessment notification failed', payload?.error || response.status)
      }
    } catch (err) {
      console.warn('Assessment notification error', err)
    }
  }
  
  // Load topics for assessment form
  const loadTopicsForAssessmentForm = async (subjectId, kelasId) => {
    try {
      setTopicsLoadingAssessment(true)
      const { data, error } = await supabase
        .from('topic')
        .select('topic_id, topic_nama')
        .eq('topic_subject_id', subjectId)
        .eq('topic_kelas_id', kelasId)
        .order('topic_nama')
      
      if (error) throw error
      setTopicsForAssessment(data || [])
    } catch (e) {
      console.error('Failed loading topics:', e)
      setTopicsForAssessment([])
    } finally {
      setTopicsLoadingAssessment(false)
    }
  }
  
  // Load criteria for assessment form based on subject
  const loadCriteriaForAssessmentForm = async (subjectId) => {
    try {
      const { data, error } = await supabase
        .from('criteria')
        .select('criterion_id, code, name')
        .eq('subject_id', subjectId)
        .order('code')
      
      if (error) throw error
      setCriteriaForAssessment(data || [])
    } catch (e) {
      console.error('Failed loading criteria:', e)
      setCriteriaForAssessment([])
    }
  }
  
  // Weekly Plan Functions
  const [deletedWeeklyPlanIds, setDeletedWeeklyPlanIds] = useState([])

  const unpackWeeklyPlanRows = (rows) => {
    const unpacked = [];
    (rows || []).forEach(row => {
      if (row.week_objectives && row.week_objectives.trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(row.week_objectives)
          if (Array.isArray(parsed) && parsed.length > 0) {
            parsed.forEach((item, idx) => {
              unpacked.push({
                id: row.id,
                topic_id: row.topic_id,
                week_number: row.week_number,
                _sessionIndex: idx,
                _tempId: `sess_${row.id}_${idx}`,
                week_date: item.week_date !== undefined ? item.week_date : (idx === 0 ? (row.week_date || '') : ''),
                week_objectives: item.week_objectives || '',
                week_activities: item.week_activities || '',
                week_resources: item.week_resources || '',
                week_reflection: item.week_reflection || '',
              })
            })
            return
          }
        } catch (e) {}
      }
      unpacked.push(row)
    })
    return unpacked
  }

  const fetchWeeklyPlans = async (topicId) => {
    try {
      setLoadingWeeklyPlans(true)
      setDeletedWeeklyPlanIds([])
      const { data, error } = await supabase
        .from('topic_weekly_plan')
        .select('*')
        .eq('topic_id', topicId)
        .order('week_number')
      
      if (error) throw error
      const unpacked = unpackWeeklyPlanRows(data)
      setWeeklyPlans(unpacked)
      initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(unpacked)
      setIsWeeklyPlanDirty(false)
    } catch (err) {
      console.error('Error fetching weekly plans:', err)
      const { error: durResetErr } = await supabase
        .from('topic')
        .update({ topic_duration: null })
        .eq('topic_id', selectedTopicForWeekly.topic_id)
      if (durResetErr) throw durResetErr

      const resetTid = selectedTopicForWeekly.topic_id
      setTopics(prev => prev.map(tp => Number(tp.topic_id) === Number(resetTid) ? { ...tp, topic_duration: null } : tp))
      setSelectedTopicForWeekly(prev => prev && Number(prev.topic_id) === Number(resetTid) ? { ...prev, topic_duration: null } : prev)
      setSelectedTopic(prev => prev && Number(prev.topic_id) === Number(resetTid) ? { ...prev, topic_duration: null } : prev)

      const starter = [{
        _tempId: 'default_1',
        topic_id: resetTid,
        week_number: 1,
        week_date: '',
        week_objectives: '',
        week_activities: '',
        week_resources: '',
        week_reflection: ''
      }]
      setWeeklyPlans(starter)
      initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(starter)
      setActiveWeekNumber(1)
      setIsWeeklyPlanDirty(false)
    } finally {
      setLoadingWeeklyPlans(false)
    }
  }
  
  const handleWeeklyPlanChange = (targetPlan, field, value) => {
    setWeeklyPlans(prev => {
      const exists = prev.some(plan => {
        return (plan.id && targetPlan.id && plan._sessionIndex !== undefined)
          ? (plan.id === targetPlan.id && plan._sessionIndex === targetPlan._sessionIndex)
          : (plan.id ? plan.id === targetPlan.id : plan._tempId === targetPlan._tempId)
      })
      if (!exists) {
        return [...prev, { ...targetPlan, [field]: value }]
      }
      return prev.map(plan => {
        const isMatch = (plan.id && targetPlan.id && plan._sessionIndex !== undefined)
          ? (plan.id === targetPlan.id && plan._sessionIndex === targetPlan._sessionIndex)
          : (plan.id ? plan.id === targetPlan.id : plan._tempId === targetPlan._tempId)
        return isMatch ? { ...plan, [field]: value } : plan
      })
    })
    setIsWeeklyPlanDirty(true)
  }

  const handleAddSessionToWeek = (weekNumber) => {
    setWeeklyPlans(prev => {
      const existing = prev.filter(p => p.week_number === weekNumber)
      const newSession = {
        _tempId: `temp_${Date.now()}_${Math.random()}`,
        topic_id: selectedTopicForWeekly?.topic_id,
        week_number: weekNumber,
        week_date: '',
        week_objectives: '',
        week_activities: '',
        week_resources: '',
        week_reflection: '',
      }
      let nextPlans = [...prev]
      if (existing.length === 0) {
        nextPlans.push({
          _tempId: `default_${weekNumber}`,
          topic_id: selectedTopicForWeekly?.topic_id,
          week_number: weekNumber,
          week_date: '',
          week_objectives: '',
          week_activities: '',
          week_resources: '',
          week_reflection: '',
        })
      }
      nextPlans.push(newSession)
      const newIndex = nextPlans.filter(p => p.week_number === weekNumber).length - 1
      setActiveSessionByWeek(a => ({ ...a, [weekNumber]: newIndex }))
      return nextPlans
    })
    setIsWeeklyPlanDirty(true)
  }

  const handleRemoveSession = (planToRemove) => {
    const hasContent =
      Boolean(planToRemove?.week_date) ||
      Boolean(String(planToRemove?.week_objectives || '').trim()) ||
      Boolean(String(planToRemove?.week_activities || '').trim()) ||
      Boolean(String(planToRemove?.week_resources || '').trim()) ||
      Boolean(String(planToRemove?.week_reflection || '').trim())

    if (hasContent && typeof window !== 'undefined') {
      const ok = window.confirm('Remove this session and its content?')
      if (!ok) return
    }

    setWeeklyPlans(prev =>
      prev.filter(plan => {
        if (plan.id && planToRemove.id && plan._sessionIndex !== undefined) {
          return !(plan.id === planToRemove.id && plan._sessionIndex === planToRemove._sessionIndex)
        }
        return plan.id ? plan.id !== planToRemove.id : plan._tempId !== planToRemove._tempId
      })
    )
    setActiveSessionByWeek(prev => {
      const currentIdx = prev[planToRemove.week_number] || 0
      const remainingForWeek = weeklyPlans.filter(p => p.week_number === planToRemove.week_number && (
        planToRemove.id && p.id && planToRemove._sessionIndex !== undefined
          ? !(p.id === planToRemove.id && p._sessionIndex === planToRemove._sessionIndex)
          : (p.id ? p.id !== planToRemove.id : p._tempId !== planToRemove._tempId)
      ))
      const maxIdx = Math.max(0, remainingForWeek.length - 2)
      return {
        ...prev,
        [planToRemove.week_number]: Math.min(currentIdx, maxIdx)
      }
    })
    setIsWeeklyPlanDirty(true)
  }
  
  const saveWeeklyPlans = async () => {
    if (!selectedTopicForWeekly) return
    
    try {
      setSavingWeeklyPlans(true)

      const maxPlanWeek = weeklyPlans.reduce((mx, p) => Math.max(mx, Number(p.week_number) || 0), 0)
      const duration = Math.max(Number(selectedTopicForWeekly.topic_duration) || 0, maxPlanWeek, 1)
      const rowsToUpsert = []

      for (let w = 1; w <= duration; w++) {
        const weekSessions = weeklyPlans.filter(p => p.week_number === w)
        if (weekSessions.length === 0) continue

        if (weekSessions.length === 1) {
          const s = weekSessions[0]
          rowsToUpsert.push({
            id: s.id || undefined,
            topic_id: selectedTopicForWeekly.topic_id,
            week_number: w,
            week_date: s.week_date || null,
            week_objectives: s.week_objectives || null,
            week_activities: s.week_activities || null,
            week_resources: s.week_resources || null,
            week_reflection: s.week_reflection || null,
            updated_at: new Date().toISOString()
          })
        } else {
          const sessionList = weekSessions.map(s => ({
            week_date: s.week_date || '',
            week_objectives: s.week_objectives || '',
            week_activities: s.week_activities || '',
            week_resources: s.week_resources || '',
            week_reflection: s.week_reflection || '',
          }))
          const firstId = weekSessions.find(s => s.id)?.id
          const firstDate = weekSessions.find(s => s.week_date)?.week_date || null

          rowsToUpsert.push({
            id: firstId || undefined,
            topic_id: selectedTopicForWeekly.topic_id,
            week_number: w,
            week_date: firstDate,
            week_objectives: JSON.stringify(sessionList),
            week_activities: weekSessions[0]?.week_activities || null,
            week_resources: weekSessions[0]?.week_resources || null,
            week_reflection: weekSessions[0]?.week_reflection || null,
            updated_at: new Date().toISOString()
          })
        }
      }

      if (rowsToUpsert.length > 0) {
        const { error } = await supabase
          .from('topic_weekly_plan')
          .upsert(rowsToUpsert, { onConflict: 'topic_id,week_number' })

        if (error) throw error
      }

      const syncedDuration = maxPlanWeek > 0 ? Math.max(Number(selectedTopicForWeekly.topic_duration) || 0, maxPlanWeek) : null
      if (syncedDuration && syncedDuration !== Number(selectedTopicForWeekly.topic_duration || 0)) {
        const { error: durErr } = await supabase
          .from('topic')
          .update({ topic_duration: syncedDuration })
          .eq('topic_id', selectedTopicForWeekly.topic_id)
        if (!durErr) {
          const tid = selectedTopicForWeekly.topic_id
          setTopics(prev => prev.map(tp => Number(tp.topic_id) === Number(tid) ? { ...tp, topic_duration: syncedDuration } : tp))
          setSelectedTopicForWeekly(prev => prev && Number(prev.topic_id) === Number(tid) ? { ...prev, topic_duration: syncedDuration } : prev)
          setSelectedTopic(prev => prev && Number(prev.topic_id) === Number(tid) ? { ...prev, topic_duration: syncedDuration } : prev)
        }
      }
      
      initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(weeklyPlans)
      setIsWeeklyPlanDirty(false)
      setWeeklyPlanNotification({
        show: true,
        message: t('topicNew.weeklyPlanTab.savedSuccess'),
        type: 'success'
      })
      
      await fetchWeeklyPlans(selectedTopicForWeekly.topic_id)
      
      setTimeout(() => {
        setWeeklyPlanNotification({ show: false, message: '', type: 'success' })
      }, 3000)
    } catch (err) {
      console.error('Error saving weekly plans:', err)
      setWeeklyPlanNotification({
        show: true,
        message: t('topicNew.weeklyPlanTab.savedError'),
        type: 'error'
      })
    } finally {
      setSavingWeeklyPlans(false)
    }
  }

  const confirmDeleteSingleWeek = async () => {
    if (!selectedTopicForWeekly || !deleteSingleWeekModal) return

    const targetWeek = Number(deleteSingleWeekModal.weekNumber)
    const tid = selectedTopicForWeekly.topic_id
    const maxPlanWeek = weeklyPlans.reduce((mx, p) => Math.max(mx, Number(p.week_number) || 0), 0)
    const currentTotalWeeks = Math.max(Number(selectedTopicForWeekly.topic_duration) || 0, maxPlanWeek, 1)

    try {
      setSavingWeeklyPlans(true)

      if (currentTotalWeeks <= 1) {
        const { error: delErr } = await supabase
          .from('topic_weekly_plan')
          .delete()
          .eq('topic_id', tid)
        if (delErr) throw delErr

        const { error: durResetErr } = await supabase
          .from('topic')
          .update({ topic_duration: null })
          .eq('topic_id', tid)
        if (durResetErr) throw durResetErr

        setTopics(prev => prev.map(tp => Number(tp.topic_id) === Number(tid) ? { ...tp, topic_duration: null } : tp))
        setSelectedTopicForWeekly(prev => prev && Number(prev.topic_id) === Number(tid) ? { ...prev, topic_duration: null } : prev)
        setSelectedTopic(prev => prev && Number(prev.topic_id) === Number(tid) ? { ...prev, topic_duration: null } : prev)

        const starter = [{
          _tempId: 'default_1',
          topic_id: tid,
          week_number: 1,
          week_date: '',
          week_objectives: '',
          week_activities: '',
          week_resources: '',
          week_reflection: ''
        }]
        setWeeklyPlans(starter)
        initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(starter)
        setActiveWeekNumber(1)
        setActiveSessionByWeek({})
        setIsWeeklyPlanDirty(false)
        setDeleteSingleWeekModal(null)
        setWeeklyPlanNotification({
          show: true,
          message: 'Week 1 cleared successfully.',
          type: 'success'
        })
        setTimeout(() => {
          setWeeklyPlanNotification({ show: false, message: '', type: 'success' })
        }, 3000)
        return
      }

      const newTotalWeeks = currentTotalWeeks - 1
      const shiftedPlans = weeklyPlans
        .filter(p => Number(p.week_number) !== targetWeek)
        .map(p => {
          const wNum = Number(p.week_number) || 1
          return {
            ...p,
            week_number: wNum > targetWeek ? wNum - 1 : wNum
          }
        })

      const nowIso = new Date().toISOString()
      const rowsToUpsert = []
      const emptyWeekNumbers = []

      for (let w = 1; w <= newTotalWeeks; w++) {
        const weekSessions = shiftedPlans.filter(p => Number(p.week_number) === w)
        const isWeekBlank = weekSessions.length === 0 || weekSessions.every(s =>
          !s.week_date &&
          !String(s.week_objectives || '').trim() &&
          !String(s.week_activities || '').trim() &&
          !String(s.week_resources || '').trim() &&
          !String(s.week_reflection || '').trim()
        )
        if (isWeekBlank) {
          emptyWeekNumbers.push(w)
          continue
        }

        if (weekSessions.length === 1) {
          const s = weekSessions[0]
          rowsToUpsert.push({
            topic_id: tid,
            week_number: w,
            week_date: s.week_date || null,
            week_objectives: s.week_objectives || null,
            week_activities: s.week_activities || null,
            week_resources: s.week_resources || null,
            week_reflection: s.week_reflection || null,
            updated_at: nowIso
          })
        } else {
          const sessionList = weekSessions.map(s => ({
            week_date: s.week_date || '',
            week_objectives: s.week_objectives || '',
            week_activities: s.week_activities || '',
            week_resources: s.week_resources || '',
            week_reflection: s.week_reflection || '',
          }))
          const firstDate = weekSessions.find(s => s.week_date)?.week_date || null
          rowsToUpsert.push({
            topic_id: tid,
            week_number: w,
            week_date: firstDate,
            week_objectives: JSON.stringify(sessionList),
            week_activities: weekSessions[0]?.week_activities || null,
            week_resources: weekSessions[0]?.week_resources || null,
            week_reflection: weekSessions[0]?.week_reflection || null,
            updated_at: nowIso
          })
        }
      }

      if (rowsToUpsert.length > 0) {
        const { error: upsertErr } = await supabase
          .from('topic_weekly_plan')
          .upsert(rowsToUpsert, { onConflict: 'topic_id,week_number' })
        if (upsertErr) throw upsertErr
      }

      const { error: trimErr } = await supabase
        .from('topic_weekly_plan')
        .delete()
        .eq('topic_id', tid)
        .gt('week_number', newTotalWeeks)
      if (trimErr) throw trimErr

      if (emptyWeekNumbers.length > 0) {
        const { error: clearEmptyErr } = await supabase
          .from('topic_weekly_plan')
          .delete()
          .eq('topic_id', tid)
          .in('week_number', emptyWeekNumbers)
        if (clearEmptyErr) throw clearEmptyErr
      }

      const { error: durErr } = await supabase
        .from('topic')
        .update({ topic_duration: newTotalWeeks })
        .eq('topic_id', tid)
      if (durErr) throw durErr

      setTopics(prev => prev.map(tp => Number(tp.topic_id) === Number(tid) ? { ...tp, topic_duration: newTotalWeeks } : tp))
      setSelectedTopicForWeekly(prev => prev && Number(prev.topic_id) === Number(tid) ? { ...prev, topic_duration: newTotalWeeks } : prev)
      setSelectedTopic(prev => prev && Number(prev.topic_id) === Number(tid) ? { ...prev, topic_duration: newTotalWeeks } : prev)

      setActiveSessionByWeek(prev => {
        const next = {}
        Object.entries(prev || {}).forEach(([k, v]) => {
          const wNum = Number(k)
          if (wNum < targetWeek) next[wNum] = v
          else if (wNum > targetWeek) next[wNum - 1] = v
        })
        return next
      })
      setActiveWeekNumber(Math.min(targetWeek, newTotalWeeks))
      setDeleteSingleWeekModal(null)

      if (rowsToUpsert.length > 0) {
        await fetchWeeklyPlans(tid)
      } else {
        const starter = [{
          _tempId: 'default_1',
          topic_id: tid,
          week_number: 1,
          week_date: '',
          week_objectives: '',
          week_activities: '',
          week_resources: '',
          week_reflection: ''
        }]
        setWeeklyPlans(starter)
        initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(starter)
        setIsWeeklyPlanDirty(false)
      }

      const didShift = targetWeek < currentTotalWeeks
      setWeeklyPlanNotification({
        show: true,
        message: didShift
          ? `Week ${targetWeek} deleted. Remaining weeks renumbered to Week 1–${newTotalWeeks}.`
          : `Week ${targetWeek} deleted.`,
        type: 'success'
      })
      setTimeout(() => {
        setWeeklyPlanNotification({ show: false, message: '', type: 'success' })
      }, 3000)
    } catch (err) {
      console.error('Error deleting week:', err)
      setWeeklyPlanNotification({
        show: true,
        message: 'Failed to delete week. Please try again.',
        type: 'error'
      })
    } finally {
      setSavingWeeklyPlans(false)
    }
  }
  
  const getLastFilledWeekNumber = (plans, totalWeeks = 5) => {
    if (!Array.isArray(plans) || plans.length === 0) return 1
    let maxFilledWeek = 0
    for (const s of plans) {
      const wn = Number(s?.week_number)
      if (!wn || wn < 1 || wn > totalWeeks) continue
      const hasContent =
        Boolean(s?.week_date) ||
        Boolean(String(s?.week_objectives || '').trim()) ||
        Boolean(String(s?.week_activities || '').trim()) ||
        Boolean(String(s?.week_resources || '').trim()) ||
        Boolean(String(s?.week_reflection || '').trim())
      if (hasContent && wn > maxFilledWeek) {
        maxFilledWeek = wn
      }
    }
    return maxFilledWeek >= 1 ? maxFilledWeek : 1
  }

  const loadWeeklyPlanForTopic = async (topic) => {
    const loadId = ++latestWeeklyLoadIdRef.current
    setSelectedTopicForWeekly(topic || null)

    if (!topic) {
      const { error: durResetErr } = await supabase
        .from('topic')
        .update({ topic_duration: null })
        .eq('topic_id', selectedTopicForWeekly.topic_id)
      if (durResetErr) throw durResetErr

      const resetTid = selectedTopicForWeekly.topic_id
      setTopics(prev => prev.map(tp => Number(tp.topic_id) === Number(resetTid) ? { ...tp, topic_duration: null } : tp))
      setSelectedTopicForWeekly(prev => prev && Number(prev.topic_id) === Number(resetTid) ? { ...prev, topic_duration: null } : prev)
      setSelectedTopic(prev => prev && Number(prev.topic_id) === Number(resetTid) ? { ...prev, topic_duration: null } : prev)

      const starter = [{
        _tempId: 'default_1',
        topic_id: resetTid,
        week_number: 1,
        week_date: '',
        week_objectives: '',
        week_activities: '',
        week_resources: '',
        week_reflection: ''
      }]
      setWeeklyPlans(starter)
      initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(starter)
      setActiveWeekNumber(1)
      setIsWeeklyPlanDirty(false)
      setActiveWeekNumber(1)
      return
    }

    rememberLastOpenedTopic(topic.topic_id)

    try {
      setLoadingWeeklyPlans(true)

      const { data: existingPlans, error: fetchError } = await supabase
        .from('topic_weekly_plan')
        .select('*')
        .eq('topic_id', topic.topic_id)
        .order('week_number')

      if (fetchError) throw fetchError
      if (latestWeeklyLoadIdRef.current !== loadId) return

      if (!existingPlans || existingPlans.length === 0) {
        if (topic.topic_duration > 0) {
          const newPlans = []
          for (let i = 1; i <= topic.topic_duration; i++) {
            newPlans.push({
              topic_id: topic.topic_id,
              week_number: i,
              week_objectives: null,
              week_activities: null,
              week_resources: null
            })
          }

          const { data: insertedPlans, error: insertError } = await supabase
            .from('topic_weekly_plan')
            .insert(newPlans)
            .select()

          if (insertError) throw insertError
          if (latestWeeklyLoadIdRef.current !== loadId) return
          const unpacked = unpackWeeklyPlanRows(insertedPlans || newPlans)
          setWeeklyPlans(unpacked)
          initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(unpacked)
          setActiveWeekNumber(getLastFilledWeekNumber(unpacked, topic.topic_duration || 5))
        } else {
          const starter = [{
            _tempId: 'default_1',
            topic_id: topic.topic_id,
            week_number: 1,
            week_date: '',
            week_objectives: '',
            week_activities: '',
            week_resources: '',
            week_reflection: ''
          }]
          setWeeklyPlans(starter)
          initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(starter)
          setActiveWeekNumber(1)
        }
      } else {
        const unpacked = unpackWeeklyPlanRows(existingPlans)
        const maxLoadedWeek = unpacked.reduce((mx, p) => Math.max(mx, Number(p.week_number) || 0), 0)
        setWeeklyPlans(unpacked)
        initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(unpacked)
        setActiveWeekNumber(getLastFilledWeekNumber(unpacked, Math.max(Number(topic.topic_duration) || 0, maxLoadedWeek, 1)))
      }
      setIsWeeklyPlanDirty(false)
    } catch (err) {
      if (latestWeeklyLoadIdRef.current !== loadId) return
      console.error('Error handling weekly plan selection:', err)
      const { error: durResetErr } = await supabase
        .from('topic')
        .update({ topic_duration: null })
        .eq('topic_id', selectedTopicForWeekly.topic_id)
      if (durResetErr) throw durResetErr

      const resetTid = selectedTopicForWeekly.topic_id
      setTopics(prev => prev.map(tp => Number(tp.topic_id) === Number(resetTid) ? { ...tp, topic_duration: null } : tp))
      setSelectedTopicForWeekly(prev => prev && Number(prev.topic_id) === Number(resetTid) ? { ...prev, topic_duration: null } : prev)
      setSelectedTopic(prev => prev && Number(prev.topic_id) === Number(resetTid) ? { ...prev, topic_duration: null } : prev)

      const starter = [{
        _tempId: 'default_1',
        topic_id: resetTid,
        week_number: 1,
        week_date: '',
        week_objectives: '',
        week_activities: '',
        week_resources: '',
        week_reflection: ''
      }]
      setWeeklyPlans(starter)
      initialWeeklyPlansRef.current = getNormalizedWeeklyPlansString(starter)
      setActiveWeekNumber(1)
      setIsWeeklyPlanDirty(false)
      setWeeklyPlanNotification({
        show: true,
        message: 'Failed to load weekly plans',
        type: 'error'
      })
    } finally {
      if (latestWeeklyLoadIdRef.current === loadId) {
        setLoadingWeeklyPlans(false)
      }
    }
  }

  const handleTopicSelectionForWeekly = (topicId) => {
    handleGuardedAction(async () => {
      const topic = topics.find(t => t.topic_id === parseInt(topicId))
      await loadWeeklyPlanForTopic(topic || null)
    })
  }

  // On initial open of Weekly Plan sub-menu, auto-select the last opened unit
  // (saved per user in localStorage, falling back to most recently updated topic_weekly_plan)
  useEffect(() => {
    if (
      activeTab !== 'planning' ||
      activeSubMenu !== 'weekly-plan' ||
      hasAutoRestoredWeeklyTopicRef.current ||
      topics.length === 0 ||
      allKelasRaw.length === 0
    ) {
      return
    }
    hasAutoRestoredWeeklyTopicRef.current = true
    if (selectedTopicForWeekly) return

    const restoreLastOpenedUnit = async () => {
      let targetTopic = null

      if (typeof window !== 'undefined') {
        try {
          const savedId = localStorage.getItem(getLastWeeklyTopicStorageKey())
          if (savedId) {
            targetTopic = topics.find(t => String(t.topic_id) === String(savedId)) || null
          }
        } catch {}
      }

      if (!targetTopic) {
        let candidates = topics.filter(t => {
          const kObj = allKelasRaw.find(k => k.kelas_id === t.topic_kelas_id)
          const matchYear = !wpYear || String(kObj?.kelas_year_id) === String(wpYear)
          const matchKelas = !wpKelas || String(t.topic_kelas_id) === String(wpKelas)
          const matchSubject = !wpSubject || String(t.topic_subject_id) === String(wpSubject)
          return matchYear && matchKelas && matchSubject
        })
        if (candidates.length === 0 && wpYear) {
          candidates = topics.filter(t => {
            const kObj = allKelasRaw.find(k => k.kelas_id === t.topic_kelas_id)
            return String(kObj?.kelas_year_id) === String(wpYear)
          })
        }
        if (candidates.length === 0) candidates = [...topics]

        if (candidates.length > 0) {
          try {
            const candidateIds = candidates.map(t => t.topic_id).filter(Boolean)
            const chunks = chunkArray(candidateIds, 100)
            let latestRow = null
            for (const ch of chunks) {
              const { data: recentRows } = await supabase
                .from('topic_weekly_plan')
                .select('topic_id, updated_at')
                .in('topic_id', ch)
                .order('updated_at', { ascending: false })
                .limit(1)
              const row = recentRows?.[0]
              if (row && (!latestRow || new Date(row.updated_at) > new Date(latestRow.updated_at))) {
                latestRow = row
              }
            }
            if (latestRow?.topic_id) {
              targetTopic = candidates.find(t => t.topic_id === latestRow.topic_id) || null
            }
          } catch (err) {
            console.error('Error resolving most recently updated weekly plan unit:', err)
          }

          if (!targetTopic) {
            targetTopic = [...candidates].sort(
              (a, b) => (a.topic_urutan || 0) - (b.topic_urutan || 0) || (a.topic_nama || '').localeCompare(b.topic_nama || '')
            )[0] || null
          }
        }
      }

      if (!targetTopic) return

      const topicKelas = allKelasRaw.find(k => String(k.kelas_id) === String(targetTopic.topic_kelas_id))
      if (topicKelas?.kelas_year_id) setWpYear(String(topicKelas.kelas_year_id))
      if (targetTopic.topic_kelas_id) setWpKelas(String(targetTopic.topic_kelas_id))
      if (targetTopic.topic_subject_id) setWpSubject(String(targetTopic.topic_subject_id))

      await loadWeeklyPlanForTopic(targetTopic)
    }

    restoreLastOpenedUnit()
  }, [activeTab, activeSubMenu, topics, allKelasRaw, selectedTopicForWeekly, wpYear, wpKelas, wpSubject])
  
  // Helper functions for assessment form
  const getDaysDifference = (date1, date2) => {
    const diffTime = Math.abs(date2 - date1)
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
    return diffDays
  }
  
  const getMinimumDate = () => {
    const minDate = new Date()
    minDate.setDate(minDate.getDate() + 2)
    return minDate
  }
  
  // Validate assessment form
  const validateAssessmentForm = () => {
    const errors = {}
    
    if (!assessmentFormData.assessment_nama.trim()) {
      errors.assessment_nama = 'Assessment name is required'
    }
    
    if (!assessmentFormData.assessment_detail_kelas_id) {
      errors.assessment_detail_kelas_id = 'Subject/Class is required'
    }
    
    // Topic required
    if (assessmentFormData.assessment_detail_kelas_id && topicsForAssessment.length === 0) {
      errors.assessment_topic_id = 'No topics available for this subject/class'
    } else if (!assessmentFormData.assessment_topic_id) {
      errors.assessment_topic_id = 'Topic is required'
    }
    
    // Criteria required
    if (!assessmentFormData.selected_criteria || assessmentFormData.selected_criteria.length === 0) {
      errors.selected_criteria = 'At least one criterion is required'
    }
    
    setAssessmentFormErrors(errors)
    return Object.keys(errors).length === 0
  }
  
  // Handle assessment form input change
  const handleAssessmentInputChange = (e) => {
    const { name, value } = e.target
    setAssessmentFormData(prev => ({
      ...prev,
      [name]: value
    }))
    
    // Clear error
    if (assessmentFormErrors[name]) {
      setAssessmentFormErrors(prev => ({
        ...prev,
        [name]: ''
      }))
    }
    
    // Load topics and criteria when subject changes
    if (name === 'assessment_detail_kelas_id') {
      const selectedDetail = detailKelasOptions.find(o => o.detail_kelas_id.toString() === value)
      const subjId = selectedDetail?.subject_id
      const kelasId = selectedDetail?.kelas_id
      setAssessmentFormData(prev => ({ ...prev, assessment_topic_id: '', selected_criteria: [] }))
      if (subjId && kelasId) {
        loadTopicsForAssessmentForm(subjId, kelasId)
        loadCriteriaForAssessmentForm(subjId)
      } else {
        setTopicsForAssessment([])
        setCriteriaForAssessment([])
      }
    }
  }
  
  // Toggle criterion selection (checkbox)
  const toggleCriterionSelection = (criterionId) => {
    setAssessmentFormData(prev => {
      const currentSelected = prev.selected_criteria || []
      const isSelected = currentSelected.includes(criterionId)
      
      return {
        ...prev,
        selected_criteria: isSelected
          ? currentSelected.filter(id => id !== criterionId)
          : [...currentSelected, criterionId]
      }
    })
    
    // Clear error when user selects
    if (assessmentFormErrors.selected_criteria) {
      setAssessmentFormErrors(prev => ({
        ...prev,
        selected_criteria: ''
      }))
    }
  }
  
  // Open edit assessment modal
  const handleEditAssessment = async (assessment) => {
    setEditingAssessment(assessment)
    
    // Fetch selected criteria from junction table
    const { data: junctionData } = await supabase
      .from('assessment_criteria')
      .select('criterion_id')
      .eq('assessment_id', assessment.assessment_id)
    
    const selectedCriteriaIds = (junctionData || []).map(j => j.criterion_id)
    
    setAssessmentFormData({
      assessment_nama: assessment.assessment_nama || '',
      assessment_tanggal: assessment.assessment_tanggal || '',
      assessment_keterangan: assessment.assessment_keterangan || '',
      assessment_detail_kelas_id: assessment.assessment_detail_kelas_id?.toString() || '',
      assessment_topic_id: assessment.assessment_topic_id?.toString() || '',
      assessment_semester: assessment.assessment_semester?.toString() || '',
      selected_criteria: selectedCriteriaIds
    })
    
    // Load topics and criteria for the selected subject/class
    const selectedDetail = detailKelasOptions.find(o => o.detail_kelas_id === assessment.assessment_detail_kelas_id)
    if (selectedDetail) {
      loadTopicsForAssessmentForm(selectedDetail.subject_id, selectedDetail.kelas_id)
      loadCriteriaForAssessmentForm(selectedDetail.subject_id)
    }
    
    setShowAssessmentForm(true)
  }

  // Delete assessment
  const handleDeleteAssessment = async (assessmentId, assessmentName) => {
    if (!confirm(`Are you sure you want to delete "${assessmentName}"?`)) {
      return
    }

    try {
      const { error } = await supabase
        .from('assessment')
        .delete()
        .eq('assessment_id', assessmentId)
      
      if (error) throw error
      
      // Refresh assessments
      await fetchAssessments()
      
      alert('Assessment deleted successfully!')
    } catch (err) {
      console.error('Error deleting assessment:', err)
      alert('Failed to delete assessment: ' + err.message)
    }
  }
  
  // Submit assessment
  const handleAssessmentSubmit = async (e) => {
    e.preventDefault()
    
    if (!validateAssessmentForm()) {
      return
    }
    
    if (!currentUserId) {
      alert('User not authenticated')
      return
    }
    
    try {
      setSubmittingAssessment(true)
      
      // If editing, update the existing assessment
      if (editingAssessment) {
        const assessmentData = {
          assessment_nama: assessmentFormData.assessment_nama.trim(),
          assessment_tanggal: assessmentFormData.assessment_tanggal || null,
          assessment_keterangan: assessmentFormData.assessment_keterangan?.trim() || null,
          assessment_status: 1, // Auto-approved
          assessment_detail_kelas_id: parseInt(assessmentFormData.assessment_detail_kelas_id),
          assessment_topic_id: parseInt(assessmentFormData.assessment_topic_id),
          assessment_semester: assessmentFormData.assessment_semester ? parseInt(assessmentFormData.assessment_semester) : null
        }
        
        const { error } = await supabase
          .from('assessment')
          .update(assessmentData)
          .eq('assessment_id', editingAssessment.assessment_id)
        
        if (error) throw error
        
        // Update junction table: delete old entries and insert new ones
        const { error: deleteError } = await supabase
          .from('assessment_criteria')
          .delete()
          .eq('assessment_id', editingAssessment.assessment_id)
        
        if (deleteError) throw deleteError
        
        // Insert new criteria selections
        const junctionRecords = assessmentFormData.selected_criteria.map(criterionId => ({
          assessment_id: editingAssessment.assessment_id,
          criterion_id: criterionId
        }))
        
        if (junctionRecords.length > 0) {
          const { error: insertError } = await supabase
            .from('assessment_criteria')
            .insert(junctionRecords)
          
          if (insertError) throw insertError
        }
        
        // Refresh assessments
        await fetchAssessments()
        
        // Reset form and close modal
        setAssessmentFormData({
          assessment_nama: '',
          assessment_tanggal: '',
          assessment_keterangan: '',
          assessment_detail_kelas_id: '',
          assessment_topic_id: '',
          assessment_semester: '',
          selected_criteria: []
        })
        setAssessmentFormErrors({})
        setEditingAssessment(null)
        setShowAssessmentForm(false)
        setFabOpen(false)
        alert('Assessment updated successfully!')
      } else {
        // Check limit: max 2 assessments per detail_kelas per date
        const selectedDetailId = parseInt(assessmentFormData.assessment_detail_kelas_id)
        const selectedDateStr = assessmentFormData.assessment_tanggal
        const { count: existingCount, error: countErr } = await supabase
          .from('assessment')
          .select('assessment_id', { count: 'exact', head: true })
          .eq('assessment_detail_kelas_id', selectedDetailId)
          .eq('assessment_tanggal', selectedDateStr)
        
        if (countErr) throw countErr
        if ((existingCount || 0) >= 2) {
          alert('Maximum 2 assessments per class per day already reached. Please choose another date.')
          setSubmittingAssessment(false)
          return
        }
        
        // TEMP: bypass approval — status set to 1 (approved) directly
        // Determine status based on date difference: 2-6 days => waiting for principal approval (3)
        // const selectedDate = new Date(assessmentFormData.assessment_tanggal)
        // selectedDate.setHours(0, 0, 0, 0)
        // const today = new Date()
        // today.setHours(0, 0, 0, 0)
        // const diffDays = getDaysDifference(today, selectedDate)
        // const computedStatus = diffDays >= 2 && diffDays <= 6 ? 3 : 0
        
        const assessmentData = {
          assessment_nama: assessmentFormData.assessment_nama.trim(),
          assessment_tanggal: assessmentFormData.assessment_tanggal,
          assessment_keterangan: assessmentFormData.assessment_keterangan.trim() || null,
          assessment_status: 1, // TEMP: auto-approved, no approval flow needed
          assessment_user_id: currentUserId,
          assessment_detail_kelas_id: parseInt(assessmentFormData.assessment_detail_kelas_id),
          assessment_topic_id: parseInt(assessmentFormData.assessment_topic_id),
          assessment_semester: assessmentFormData.assessment_semester ? parseInt(assessmentFormData.assessment_semester) : null
        }
        
        const { data, error } = await supabase
          .from('assessment')
          .insert([assessmentData])
          .select()
        
        if (error) throw error
        
        // Insert into junction table for criteria
        const newAssessmentId = data[0].assessment_id
        const junctionRecords = assessmentFormData.selected_criteria.map(criterionId => ({
          assessment_id: newAssessmentId,
          criterion_id: criterionId
        }))
        
        if (junctionRecords.length > 0) {
          const { error: junctionError } = await supabase
            .from('assessment_criteria')
            .insert(junctionRecords)
          
          if (junctionError) throw junctionError
        }
        
        // TEMP: approval notifications disabled (bypass approval flow)
        // if (data && data[0]) {
        //   notifyVicePrincipal(data[0].assessment_id)
        // }
        
        // Refresh assessments
        await fetchAssessments()
        
        // Reset form
        setAssessmentFormData({
          assessment_nama: '',
          assessment_tanggal: '',
          assessment_keterangan: '',
          assessment_detail_kelas_id: '',
          assessment_topic_id: '',
          assessment_semester: '',
          selected_criteria: []
        })
        setAssessmentFormErrors({})
        setEditingAssessment(null)
        setShowAssessmentForm(false)
        setFabOpen(false)
      
        alert('Assessment submitted successfully!')
      }
      
    } catch (err) {
      console.error('Error submitting assessment:', err)
      alert('Failed to submit assessment: ' + err.message)
    } finally {
      setSubmittingAssessment(false)
    }
  }
  
  // Fetch assessments when tab changes OR when subjects finish loading while on assessment tab
  useEffect(() => {
    if (activeTab === 'assessment' && subjects.length > 0 && assessments.length === 0) {
      fetchAssessments()
    }
  }, [activeTab, subjects])
  
  // Fetch report data when tab changes to report
  useEffect(() => {
    if (activeTab === 'report') {
      if (reportYears.length === 0) {
        fetchReportYears()
      }
      if (reportFilters.year) {
        fetchReportKelasOptions(reportFilters.year)
      }
    }
  }, [activeTab, reportFilters.year])
  
  // Fetch years for report filter
  const fetchReportYears = async () => {
    try {
      const { data, error } = await supabase
        .from('year')
        .select('year_id, year_name, start_date, end_date')
        .order('year_name', { ascending: false })
      
      if (error) throw error
      setReportYears(data || [])
    } catch (err) {
      console.error('Error fetching years:', err)
    }
  }
  
  // Fetch kelas options for report
  const fetchReportKelasOptions = async (yearId) => {
    if (!yearId) {
      setReportKelasOptions([])
      return
    }
    
    try {
      const parsedYearId = parseInt(yearId, 10)

      // 1. Identify MYP unit IDs
      const { data: unitsData } = await supabase
        .from('unit')
        .select('unit_id, unit_name, is_myp')

      const mypIds = new Set(
        (unitsData || [])
          .filter(u => u.is_myp || (u.unit_name && u.unit_name.toUpperCase().includes('MYP')))
          .map(u => u.unit_id)
      )

      const isPrivileged = isAdmin || userIsAdmin || userIsCurriculum || userIsPrincipal || userIsCounselor || userIsPastoralCare || isAdminLike(userRole)

      // If privileged (Admin / Curriculum / Principal / Counselor / Pastoral Care), fetch all MYP classes for this year
      if (isPrivileged) {
        const { data: kelasData, error: kelasError } = await supabase
          .from('kelas')
          .select('kelas_id, kelas_nama, kelas_unit_id')
          .eq('kelas_year_id', parsedYearId)
          .order('kelas_nama')

        if (kelasError) throw kelasError

        const filteredSorted = (kelasData || [])
          .filter(k => mypIds.has(k.kelas_unit_id))
          .sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))

        setReportKelasOptions(filteredSorted)
        return
      }

      // 2. For regular teachers: check owned subjects (excluding overridden classes), detail_kelas overrides, or homeroom (kelas_user_id)
      const { userId: effUserId } = resolveEffectiveAuth()
      let assignedKelasIds = []

      if (effUserId) {
        const { data: ownedSubjects } = await supabase
          .from('subject')
          .select('subject_id')
          .eq('subject_user_id', effUserId)
        const ownedSubjectIds = (ownedSubjects || []).map(s => s.subject_id)

        if (ownedSubjectIds.length > 0) {
          const { data: detailKelasData } = await supabase
            .from('detail_kelas')
            .select('detail_kelas_kelas_id, teacher_user_id')
            .in('detail_kelas_subject_id', ownedSubjectIds)
          if (detailKelasData) {
            assignedKelasIds.push(
              ...detailKelasData
                .filter(dk => !dk.teacher_user_id || Number(dk.teacher_user_id) === Number(effUserId))
                .map(dk => dk.detail_kelas_kelas_id)
            )
          }
        }

        const { data: overrideData } = await supabase
          .from('detail_kelas')
          .select('detail_kelas_kelas_id')
          .eq('teacher_user_id', effUserId)
        if (overrideData) {
          assignedKelasIds.push(...overrideData.map(dk => dk.detail_kelas_kelas_id))
        }

        const { data: homeroomData } = await supabase
          .from('kelas')
          .select('kelas_id')
          .or(`kelas_user_id.eq.${effUserId},kelas_user_id_2.eq.${effUserId}`)
          .eq('kelas_year_id', parsedYearId)
        if (homeroomData) {
          assignedKelasIds.push(...homeroomData.map(k => k.kelas_id))
        }
      }

      const uniqueKelasIds = [...new Set(assignedKelasIds.filter(Boolean))]

      let kelasData = []
      if (uniqueKelasIds.length > 0) {
        const { data, error: kelasError } = await supabase
          .from('kelas')
          .select('kelas_id, kelas_nama, kelas_unit_id')
          .eq('kelas_year_id', parsedYearId)
          .in('kelas_id', uniqueKelasIds)
          .order('kelas_nama')
        if (kelasError) throw kelasError
        kelasData = data || []
      }

      let filteredSorted = kelasData
        .filter(k => mypIds.has(k.kelas_unit_id))
        .sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))

      // Fallback: Only if teacher truly has no assigned classes anywhere, show all MYP classes in that year
      if (uniqueKelasIds.length === 0) {
        const { data: fallbackKelas } = await supabase
          .from('kelas')
          .select('kelas_id, kelas_nama, kelas_unit_id')
          .eq('kelas_year_id', parsedYearId)
          .order('kelas_nama')
        filteredSorted = (fallbackKelas || [])
          .filter(k => mypIds.has(k.kelas_unit_id))
          .sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
      }

      setReportKelasOptions(filteredSorted)
    } catch (err) {
      console.error('Error fetching report kelas:', err)
      setReportKelasOptions([])
    }
  }
  
  const fetchKelasYearEndDate = async (kelasId) => {
    if (!kelasId) return null
    const { data: kRow } = await supabase
      .from('kelas')
      .select('kelas_year_id')
      .eq('kelas_id', kelasId)
      .maybeSingle()
    if (!kRow?.kelas_year_id) return null
    const { data: yRow } = await supabase
      .from('year')
      .select('end_date')
      .eq('year_id', kRow.kelas_year_id)
      .maybeSingle()
    return yRow?.end_date || null
  }

  const isStudentActiveForYear = (userRow, yearEndDate) => {
    if (!userRow || userRow.is_active !== false) return true
    if (yearEndDate && userRow.resign_date && String(userRow.resign_date) > String(yearEndDate)) {
      return true
    }
    return false
  }

  // Fetch students when kelas changes
  const fetchReportStudents = async (kelasId) => {
    if (!kelasId) {
      setReportStudents([])
      return
    }
    
    try {
      setLoadingReportStudents(true)
      
      // Fetch detail_siswa & class year end_date in parallel
      const [{ data: detailSiswaData, error: dsError }, yearEndDate] = await Promise.all([
        supabase
          .from('detail_siswa')
          .select('detail_siswa_id, detail_siswa_user_id')
          .eq('detail_siswa_kelas_id', kelasId),
        fetchKelasYearEndDate(kelasId)
      ])
      
      if (dsError) throw dsError
      
      const userIds = [...new Set(detailSiswaData.map(ds => ds.detail_siswa_user_id))]
      
      if (userIds.length > 0) {
        const { data: usersData, error: usersError } = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, is_active, resign_date')
          .in('user_id', userIds)
        
        if (!usersError && usersData) {
          const userMap = new Map()
          usersData.forEach(u => {
            userMap.set(u.user_id, {
              nama: `${u.user_nama_depan} ${u.user_nama_belakang}`.trim(),
              activeForYear: isStudentActiveForYear(u, yearEndDate),
              is_withdrawn: !isStudentActiveForYear(u, yearEndDate)
            })
          })
          
          const students = detailSiswaData
            .map(ds => {
              const info = userMap.get(ds.detail_siswa_user_id)
              return {
                detail_siswa_id: ds.detail_siswa_id,
                user_id: ds.detail_siswa_user_id,
                nama: info?.nama || 'Unknown',
                activeForYear: info ? info.activeForYear : true,
                is_withdrawn: info ? info.is_withdrawn : false
              }
            })
            .filter(s => s.activeForYear)
            .sort((a, b) => a.nama.localeCompare(b.nama))
          
          setReportStudents(students)
        }
      } else {
        setReportStudents([])
      }
    } catch (err) {
      console.error('Error fetching students:', err)
      setReportStudents([])
    } finally {
      setLoadingReportStudents(false)
    }
  }
  
  // Handle report filter change
  const handleReportFilterChange = (field, value) => {
    setReportFilters(prev => {
      const newFilters = { ...prev, [field]: value }
      
      // Reset dependent fields based on what changed
      if (field === 'year') {
        newFilters.kelas = ''
        newFilters.student = ''
        setReportStudents([])
        if (value) {
          fetchReportKelasOptions(parseInt(value))
        } else {
          setReportKelasOptions([])
        }
      }
      
      if (field === 'kelas') {
        newFilters.student = ''
        fetchReportStudents(value)
      }
      
      return newFilters
    })
  }
  
  // Generate and open report as printable HTML
  const generateReport = async () => {
    await generateStudentReportHTML({
      reportFilters,
      reportStudents,
      reportKelasOptions,
      reportYears,
      setLoadingReport,
      includeCpPage,
      onError: (err) => alert('Gagal menghasilkan report: ' + err.message)
    })
  }
  
  // Generate all student reports as ZIP
  const generateAllReports = async () => {
    setBatchProgress({ current: 0, total: reportStudents.length, name: '' })
    await generateClassReportZIP({
      reportFilters,
      reportStudents,
      reportKelasOptions,
      reportYears,
      subjects,
      setLoadingReport,
      includeCpPage,
      onProgress: (current, total, name) => setBatchProgress({ current, total, name }),
      onError: (err) => alert('Gagal menghasilkan report kelas: ' + err.message)
    })
    setBatchProgress({ current: 0, total: 0, name: '' })
  }
  
  // Fetch class recap data
  const generateClassRecapPDF = async (kelasId, semester, subjectId) => {
    await generateClassRecapPDFReport({
      kelasId,
      semester,
      subjectId,
      assessmentKelasOptions,
      subjects,
      setLoadingClassRecap,
      onError: (err) => alert('Gagal membuat PDF rekap: ' + err.message)
    })
  }
  
  // ==========================================
  // COMMENT TAB FUNCTIONS
  // ==========================================
  
  const handleCommentSubjectChange = async (subjectId) => {
    setCommentSubject(subjectId)
    setCommentKelas('')
    setCommentSemester('')
    setCommentKelasOptions([])
    setCommentStudents([])
    
    if (!subjectId) return
    
    try {
      setLoadingCommentKelas(true)
      const { userId: effUserId, isAdminUser: effIsAdmin } = resolveEffectiveAuth()
      // Get kelas linked to this subject via detail_kelas (respecting teacher_user_id override)
      const { data: detailKelasData, error: dkError } = await supabase
        .from('detail_kelas')
        .select('detail_kelas_kelas_id, teacher_user_id')
        .eq('detail_kelas_subject_id', subjectId)
      
      if (dkError) throw dkError
      if (!detailKelasData || detailKelasData.length === 0) {
        setCommentKelasOptions([])
        return
      }

      let filteredDk = detailKelasData
      if (!effIsAdmin && effUserId) {
        const { data: subjRow } = await supabase
          .from('subject')
          .select('subject_user_id')
          .eq('subject_id', subjectId)
          .maybeSingle()
        const subjectOwnerId = subjRow?.subject_user_id ? Number(subjRow.subject_user_id) : null
        filteredDk = detailKelasData.filter(d => {
          if (d.teacher_user_id) return Number(d.teacher_user_id) === Number(effUserId)
          return subjectOwnerId === Number(effUserId)
        })
      }

      const kelasIds = [...new Set(filteredDk.map(d => d.detail_kelas_kelas_id).filter(Boolean))]
      if (kelasIds.length === 0) {
        setCommentKelasOptions([])
        return
      }
      let kelasQuery = supabase
        .from('kelas')
        .select('kelas_id, kelas_nama, kelas_year_id, kelas_unit_id')
        .in('kelas_id', kelasIds)
        .order('kelas_nama')
      // Filter by selected year if one is chosen
      if (commentYear) kelasQuery = kelasQuery.eq('kelas_year_id', commentYear)
      const { data: kelasData, error: kError } = await kelasQuery
      
      if (kError) throw kError
      const { data: unitsData } = await supabase.from('unit').select('unit_id, unit_name, is_myp')
      const mypIds = new Set((unitsData || []).filter(u => u.is_myp || (u.unit_name && u.unit_name.toUpperCase().includes('MYP'))).map(u => u.unit_id))
      const filteredSorted = (kelasData || [])
        .filter(k => mypIds.has(k.kelas_unit_id))
        .sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
      setCommentKelasOptions(filteredSorted)
    } catch (err) {
      console.error('Error fetching comment kelas:', err)
    } finally {
      setLoadingCommentKelas(false)
    }
  }
  
  const handleCommentKelasChange = (kelasId) => {
    setCommentKelas(kelasId)
    if (commentSemester && commentSubject && kelasId) {
      fetchCommentStudents(commentSubject, kelasId, commentSemester)
    } else {
      setCommentStudents([])
    }
  }

  // When commentSubject and commentYear are restored from localStorage, populate commentKelasOptions
  useEffect(() => {
    if (commentSubject) {
      (async () => {
        try {
          setLoadingCommentKelas(true)
          const { userId: effUserId, isAdminUser: effIsAdmin } = resolveEffectiveAuth()
          const { data: detailKelasData } = await supabase
            .from('detail_kelas')
            .select('detail_kelas_kelas_id, teacher_user_id')
            .eq('detail_kelas_subject_id', commentSubject)
          if (!detailKelasData || detailKelasData.length === 0) {
            setCommentKelasOptions([])
            return
          }
          let filteredDk = detailKelasData
          if (!effIsAdmin && effUserId) {
            const { data: subjRow } = await supabase
              .from('subject')
              .select('subject_user_id')
              .eq('subject_id', commentSubject)
              .maybeSingle()
            const subjectOwnerId = subjRow?.subject_user_id ? Number(subjRow.subject_user_id) : null
            filteredDk = detailKelasData.filter(d => {
              if (d.teacher_user_id) return Number(d.teacher_user_id) === Number(effUserId)
              return subjectOwnerId === Number(effUserId)
            })
          }
          const kelasIds = [...new Set(filteredDk.map(d => d.detail_kelas_kelas_id).filter(Boolean))]
          if (kelasIds.length === 0) {
            setCommentKelasOptions([])
            return
          }
          let kelasQuery = supabase
            .from('kelas')
            .select('kelas_id, kelas_nama, kelas_year_id, kelas_unit_id')
            .in('kelas_id', kelasIds)
            .order('kelas_nama')
          if (commentYear) kelasQuery = kelasQuery.eq('kelas_year_id', commentYear)
          const { data: kelasData } = await kelasQuery
          const { data: unitsData } = await supabase.from('unit').select('unit_id, unit_name, is_myp')
          const mypIds = new Set((unitsData || []).filter(u => u.is_myp || (u.unit_name && u.unit_name.toUpperCase().includes('MYP'))).map(u => u.unit_id))
          const filteredSorted = (kelasData || [])
            .filter(k => mypIds.has(k.kelas_unit_id))
            .sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
          setCommentKelasOptions(filteredSorted)
        } catch (err) {
          console.error('Error auto-fetching comment kelas:', err)
        } finally {
          setLoadingCommentKelas(false)
        }
      })()
    }
  }, [commentSubject, commentYear])

  // When commentSubject, commentKelas, and commentSemester are restored, fetch students & comments
  useEffect(() => {
    if (activeTab === 'comment' && commentSubject && commentKelas && commentSemester) {
      fetchCommentStudents(commentSubject, commentKelas, commentSemester)
    }
  }, [activeTab, commentSubject, commentKelas, commentSemester])
  
  const fetchCommentStudents = async (subjectId, kelasId, semester) => {
    if (!subjectId || !kelasId || !semester) {
      setCommentStudents([])
      return
    }
    
    try {
      setLoadingComments(true)
      
      // 1. Get students in this kelas + academic year end_date
      const [{ data: detailSiswaData, error: dsError }, yearEndDate] = await Promise.all([
        supabase
          .from('detail_siswa')
          .select('detail_siswa_id, detail_siswa_user_id')
          .eq('detail_siswa_kelas_id', kelasId),
        fetchKelasYearEndDate(kelasId)
      ])
      
      if (dsError) throw dsError
      if (!detailSiswaData || detailSiswaData.length === 0) {
        setCommentStudents([])
        return
      }
      
      const userIds = [...new Set(detailSiswaData.map(ds => ds.detail_siswa_user_id))]
      
      // 2. Get user names + active status
      const { data: usersData, error: usersError } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang, is_active, resign_date')
        .in('user_id', userIds)
      
      if (usersError) throw usersError
      
      const userMap = new Map()
      ;(usersData || []).forEach(u => {
        userMap.set(u.user_id, {
          nama: `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim(),
          activeForYear: isStudentActiveForYear(u, yearEndDate)
        })
      })
      
      // 3. Get existing comments for this subject+kelas+semester
      const { data: commentsData, error: commentsError } = await supabase
        .from('subject_comment')
        .select('id, student_user_id, comment_text')
        .eq('subject_id', subjectId)
        .eq('kelas_id', kelasId)
        .eq('semester', parseInt(semester))
      
      if (commentsError) throw commentsError
      
      const commentMap = new Map()
      ;(commentsData || []).forEach(c => {
        commentMap.set(c.student_user_id, { id: c.id, text: c.comment_text || '' })
      })
      
      // 4. Build student list with comments (Option 1: keep active-for-year OR already has saved comment)
      const students = detailSiswaData
        .map(ds => {
          const existing = commentMap.get(ds.detail_siswa_user_id)
          const uInfo = userMap.get(ds.detail_siswa_user_id)
          return {
            detail_siswa_id: ds.detail_siswa_id,
            user_id: ds.detail_siswa_user_id,
            nama: uInfo?.nama || 'Unknown',
            comment_text: existing?.text || '',
            comment_id: existing?.id || null,
            saved: true,
            _keep: (uInfo ? uInfo.activeForYear : true) || Boolean(existing?.text?.trim())
          }
        })
        .filter(s => s._keep)
        .map(({ _keep, ...s }) => s)
        .sort((a, b) => a.nama.localeCompare(b.nama))
      
      setCommentStudents(students)

      // 5. Fetch assessment grades for this subject+kelas+semester
      const gradesByStudent = {}
      try {
        // Get detail_kelas_id for this subject+kelas combo
        const { data: dkData } = await supabase
          .from('detail_kelas')
          .select('detail_kelas_id')
          .eq('detail_kelas_subject_id', subjectId)
          .eq('detail_kelas_kelas_id', kelasId)
          .maybeSingle()

        if (dkData?.detail_kelas_id) {
          // Get all assessments for this detail_kelas + semester
          const { data: assessmentsData } = await supabase
            .from('assessment')
            .select('assessment_id, assessment_nama')
            .eq('assessment_detail_kelas_id', dkData.detail_kelas_id)
            .in('assessment_status', [0, 1, 3])
            .eq('assessment_semester', parseInt(semester))
            .order('assessment_tanggal')

          const aList = assessmentsData || []
          const aIds = aList.map(a => a.assessment_id)
          const aNameMap = new Map(aList.map(a => [a.assessment_id, a.assessment_nama]))

          if (aIds.length > 0) {
            // Fetch all grades for all students at once
            const dsIds = detailSiswaData.map(ds => ds.detail_siswa_id)
            const { data: gradesData } = await supabase
              .from('assessment_grades')
              .select('assessment_id, detail_siswa_id, criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade')
              .in('assessment_id', aIds)
              .in('detail_siswa_id', dsIds)

            // Build detail_siswa_id → user_id map
            const dsToUser = new Map(detailSiswaData.map(ds => [ds.detail_siswa_id, ds.detail_siswa_user_id]))

            ;(gradesData || []).forEach(g => {
              const userId = dsToUser.get(g.detail_siswa_id)
              if (!userId) return
              if (!gradesByStudent[userId]) gradesByStudent[userId] = []
              // Only add if at least one criterion has a value
              const hasAny = g.criterion_a_grade !== null || g.criterion_b_grade !== null ||
                             g.criterion_c_grade !== null || g.criterion_d_grade !== null
              if (hasAny) {
                gradesByStudent[userId].push({
                  name: aNameMap.get(g.assessment_id) || '-',
                  A: g.criterion_a_grade,
                  B: g.criterion_b_grade,
                  C: g.criterion_c_grade,
                  D: g.criterion_d_grade,
                })
              }
            })
          }
        }
      } catch (gradeErr) {
        console.warn('Could not fetch grades for comment tab:', gradeErr)
      }
      setCommentStudentGrades(gradesByStudent)
    } catch (err) {
      console.error('Error fetching comment students:', err)
      alert('Gagal memuat data siswa: ' + err.message)
    } finally {
      setLoadingComments(false)
    }
  }
  
  const handleCommentSemesterChange = (semester) => {
    setCommentSemester(semester)
    if (semester && commentSubject && commentKelas) {
      fetchCommentStudents(commentSubject, commentKelas, semester)
    } else {
      setCommentStudents([])
    }
  }
  
  const updateCommentText = (userId, text) => {
    setCommentStudents(prev => prev.map(s =>
      s.user_id === userId ? { ...s, comment_text: text, saved: false } : s
    ))
  }

  const downloadCommentTemplate = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'School Admin'
      const sheet = workbook.addWorksheet('Comments')

      sheet.columns = [
        { header: 'No', key: 'no', width: 6 },
        { header: 'Student Name', key: 'nama', width: 32 },
        { header: 'Comment (fill this)', key: 'comment', width: 65 },
        { header: 'user_id (do not edit)', key: 'user_id', width: 20 },
      ]

      // Style header row
      const headerRow = sheet.getRow(1)
      headerRow.eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
        cell.border = { bottom: { style: 'thin', color: { argb: 'FF1D4ED8' } } }
      })
      headerRow.height = 20

      // Add student rows
      commentStudents.forEach((s, i) => {
        const row = sheet.addRow({
          no: i + 1,
          nama: s.nama,
          comment: s.comment_text || '',
          user_id: s.user_id,
        })
        // Gray out non-editable cells
        ;['no', 'nama', 'user_id'].forEach(key => {
          row.getCell(key).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }
          row.getCell(key).font = { color: { argb: 'FF6B7280' } }
        })
        row.getCell('comment').alignment = { wrapText: true }
        row.height = 40
      })

      // Note at the bottom
      sheet.addRow([])
      const noteRow = sheet.addRow(['', '* Only edit the "Comment" column. Do not modify other columns.'])
      noteRow.getCell(2).font = { italic: true, color: { argb: 'FF9CA3AF' } }
      sheet.mergeCells(`B${noteRow.number}:D${noteRow.number}`)

      const subjectName = subjects.find(s => String(s.subject_id) === String(commentSubject))?.subject_name || 'subject'
      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `comment_template_${subjectName.replace(/\s+/g, '_')}_sem${commentSemester}.xlsx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      alert('Failed to generate template: ' + err.message)
    }
  }

  const handleCommentImport = async (file) => {
    if (!file) return
    try {
      const ExcelJS = (await import('exceljs')).default
      const workbook = new ExcelJS.Workbook()
      const arrayBuffer = await file.arrayBuffer()
      await workbook.xlsx.load(arrayBuffer)
      const sheet = workbook.getWorksheet(1)
      if (!sheet) throw new Error('No worksheet found in file')

      let updated = 0
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return // skip header
        const userId = row.getCell(4).value // column D: user_id
        const rawComment = row.getCell(3).value // column C: comment
        if (!userId) return
        const comment = rawComment != null ? String(rawComment) : ''
        const student = commentStudents.find(s => String(s.user_id) === String(userId))
        if (student) {
          updateCommentText(student.user_id, comment)
          updated++
        }
      })

      alert(`Import successful! ${updated} comment(s) loaded. Click "Save All" to save.`)
    } catch (err) {
      alert('Failed to import file: ' + err.message)
    } finally {
      // Reset file input so same file can be re-imported
      if (commentImportRef.current) commentImportRef.current.value = ''
    }
  }
  
  const saveComment = async (student) => {
    if (!commentSubject || !commentKelas || !commentSemester) return
    
    try {
      setSavingCommentId(student.user_id)
      
      const payload = {
        subject_id: parseInt(commentSubject),
        kelas_id: parseInt(commentKelas),
        student_user_id: student.user_id,
        semester: parseInt(commentSemester),
        comment_text: student.comment_text?.trim() || null,
        updated_at: new Date().toISOString()
      }
      
      if (student.comment_id) {
        const { error } = await supabase
          .from('subject_comment')
          .update({ comment_text: payload.comment_text, updated_at: payload.updated_at })
          .eq('id', student.comment_id)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('subject_comment')
          .insert([payload])
          .select('id')
        if (error) throw error
        setCommentStudents(prev => prev.map(s =>
          s.user_id === student.user_id ? { ...s, comment_id: data?.[0]?.id, saved: true } : s
        ))
        return
      }
      
      setCommentStudents(prev => prev.map(s =>
        s.user_id === student.user_id ? { ...s, saved: true } : s
      ))
    } catch (err) {
      console.error('Error saving comment:', err)
      alert('Gagal menyimpan komentar: ' + err.message)
    } finally {
      setSavingCommentId(null)
    }
  }
  
  const saveAllComments = async () => {
    const unsaved = commentStudents.filter(s => !s.saved)
    if (unsaved.length === 0) return
    
    for (const student of unsaved) {
      await saveComment(student)
    }
  }

  const startCommentTour = async () => {
    const { driver } = await import('driver.js')
    const tour = t('topicNew.mentorCommentTab.tour')
    const driverObj = driver({
      showProgress: true,
      nextBtnText: tour.nextBtn,
      prevBtnText: tour.prevBtn,
      doneBtnText: tour.doneBtn,
      steps: [
        {
          element: '#comment-filter-section',
          popover: {
            title: tour.step1Title,
            description: tour.step1Desc,
            side: 'bottom',
            align: 'start',
          },
        },
        {
          element: '#comment-subject-select',
          popover: {
            title: tour.step2Title,
            description: tour.step2Desc,
            side: 'bottom',
            align: 'start',
          },
        },
        {
          element: '#comment-kelas-select',
          popover: {
            title: tour.step3Title,
            description: tour.step3Desc,
            side: 'bottom',
            align: 'start',
          },
        },
        {
          element: '#comment-semester-row',
          popover: {
            title: tour.step4Title,
            description: tour.step4Desc,
            side: 'bottom',
            align: 'start',
          },
        },
        {
          popover: {
            title: tour.step5Title,
            description: tour.step5Desc,
          },
        },
        {
          popover: {
            title: tour.step6Title,
            description: tour.step6Desc,
          },
        },
        {
          popover: {
            title: tour.step7Title,
            description: tour.step7Desc,
          },
        },
        {
          popover: {
            title: tour.step8Title,
            description: tour.step8Desc,
          },
        },
        {
          popover: {
            title: tour.step9Title,
            description: tour.step9Desc,
          },
        },
      ],
    })
    driverObj.drive()
  }

  // MENTOR COMMENT TAB FUNCTIONS
  // ==========================================

  const fetchMentorStudents = async (kelasId, semester) => {
    if (!kelasId || !semester) {
      setMentorStudents([])
      return
    }
    try {
      setLoadingMentorComments(true)

      // 1. Get students in this kelas + academic year metadata (for Sem 1 Jul-Dec / Sem 2 Jan-Jun range)
      const selectedYearObj = (yearOptions || []).find(y => String(y.year_id) === String(mentorYear)) || null
      const [{ data: detailSiswaData, error: dsError }, resolvedYearObj] = await Promise.all([
        supabase
          .from('detail_siswa')
          .select('detail_siswa_id, detail_siswa_user_id')
          .eq('detail_siswa_kelas_id', kelasId),
        selectedYearObj
          ? Promise.resolve(selectedYearObj)
          : (async () => {
              const { data: kRow } = await supabase
                .from('kelas')
                .select('kelas_year_id')
                .eq('kelas_id', kelasId)
                .maybeSingle()
              if (!kRow?.kelas_year_id) return null
              const { data: yRow } = await supabase
                .from('year')
                .select('year_id, year_name, start_date, end_date')
                .eq('year_id', kRow.kelas_year_id)
                .maybeSingle()
              return yRow || null
            })()
      ])
      const yearEndDate = resolvedYearObj?.end_date || await fetchKelasYearEndDate(kelasId)

      if (dsError) throw dsError
      if (!detailSiswaData || detailSiswaData.length === 0) {
        setMentorStudents([])
        return
      }

      const userIds = [...new Set(detailSiswaData.map(ds => ds.detail_siswa_user_id))]

      // 2. Get user names + active status + existing mentor comments + daily homeroom attendance (chunked >1000 rows)
      const [usersRes, commentsRes, attMap] = await Promise.all([
        supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, is_active, resign_date')
          .in('user_id', userIds),
        supabase
          .from('mentor_comment')
          .select('id, student_user_id, comment_text, absent, present, late, sick, excused')
          .eq('kelas_id', kelasId)
          .eq('semester', parseInt(semester)),
        fetchSemesterAttendanceByStudent({
          kelasId,
          yearInfo: resolvedYearObj,
          semester
        })
      ])

      if (usersRes.error) throw usersRes.error
      if (commentsRes.error) throw commentsRes.error

      const userMap = new Map()
      ;(usersRes.data || []).forEach(u => {
        userMap.set(u.user_id, {
          nama: `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim(),
          resignDate: u.resign_date || null,
          activeForYear: isStudentActiveForYear(u, yearEndDate)
        })
      })

      const commentMap = new Map()
      ;(commentsRes.data || []).forEach(c => {
        commentMap.set(c.student_user_id, {
          id: c.id,
          text: c.comment_text || '',
          absent: c.absent ?? 0,
          present: c.present ?? 0,
          late: c.late ?? 0,
          sick: c.sick ?? 0,
          excused: c.excused ?? 0
        })
      })

      // 4. Build student list with comments + automatic daily attendance when available
      const students = detailSiswaData
        .map(ds => {
          const existing = commentMap.get(ds.detail_siswa_user_id)
          const uInfo = userMap.get(ds.detail_siswa_user_id)
          const autoAtt = computeAttendanceBadgesFromRows(
            attMap.get(ds.detail_siswa_id) || [],
            uInfo?.resignDate || null
          )
          const attendanceAuto = autoAtt.totalRows > 0
          return {
            detail_siswa_id: ds.detail_siswa_id,
            user_id: ds.detail_siswa_user_id,
            nama: uInfo?.nama || 'Unknown',
            comment_text: existing?.text || '',
            absent: attendanceAuto ? autoAtt.absent : (existing?.absent ?? 0),
            present: attendanceAuto ? autoAtt.present : (existing?.present ?? 0),
            late: attendanceAuto ? autoAtt.late : (existing?.late ?? 0),
            sick: attendanceAuto ? autoAtt.sick : (existing?.sick ?? 0),
            excused: attendanceAuto ? autoAtt.excused : (existing?.excused ?? 0),
            attendanceAuto,
            comment_id: existing?.id || null,
            saved: true,
            _keep: (uInfo ? uInfo.activeForYear : true) || Boolean(existing?.text?.trim())
          }
        })
        .filter(s => s._keep)
        .map(({ _keep, ...s }) => s)
        .sort((a, b) => a.nama.localeCompare(b.nama))

      setMentorStudents(students)
    } catch (err) {
      console.error('Error fetching mentor students:', err)
      alert('Gagal memuat data siswa: ' + err.message)
    } finally {
      setLoadingMentorComments(false)
    }
  }

  const handleMentorKelasChange = (kelasId) => {
    setMentorKelas(kelasId)
    if (mentorSemester && kelasId) {
      fetchMentorStudents(kelasId, mentorSemester)
    } else {
      setMentorStudents([])
    }
  }

  const handleMentorSemesterChange = (semester) => {
    setMentorSemester(semester)
    if (semester && mentorKelas) {
      fetchMentorStudents(mentorKelas, semester)
    } else {
      setMentorStudents([])
    }
  }

  const updateMentorCommentText = (userId, text) => {
    setMentorStudents(prev => prev.map(s =>
      s.user_id === userId ? { ...s, comment_text: text, saved: false } : s
    ))
  }

  // ─── DAILY ATTENDANCE FUNCTIONS (via API route — bypasses RLS) ───────────

  // Load students + attendance records together via single API call
  const fetchDailyAttendance = useCallback(async (kelasId, date) => {
    if (!kelasId || !date) {
      setAttendanceStudents([])
      setAttendanceRecords({})
      setAttendanceStats({})
      return
    }
    setLoadingAttendance(true)
    try {
      const res = await fetch(`/api/kelas-attendance?kelas_id=${kelasId}&tanggal=${date}`)
      if (!res.ok) throw new Error(await res.text())
      const { students, records, summary } = await res.json()
      setAttendanceStudents(students || [])
      setAttendanceRecords(records || {})
      setAttendanceStats(summary || {})
    } catch (err) {
      console.error('[attendance] fetchDailyAttendance error:', err)
    } finally {
      setLoadingAttendance(false)
    }
  }, [])

  // Keep fetchAttendanceStudents as alias (called on kelas change without date)
  const fetchAttendanceStudents = useCallback(async (kelasId) => {
    if (!kelasId) { setAttendanceStudents([]); setAttendanceRecords({}); setAttendanceStats({}); return }
    // Students are fetched together with records in fetchDailyAttendance
    // This is only called to pre-load student list when kelas changes
    setLoadingAttendance(true)
    try {
      const res = await fetch(`/api/kelas-attendance?kelas_id=${kelasId}&tanggal=${attendanceDate}`)
      if (!res.ok) throw new Error(await res.text())
      const { students, records, summary } = await res.json()
      setAttendanceStudents(students || [])
      setAttendanceRecords(records || {})
      setAttendanceStats(summary || {})
    } catch (err) {
      console.error('[attendance] fetchAttendanceStudents error:', err)
    } finally {
      setLoadingAttendance(false)
    }
  }, [attendanceDate])

  // Auto-fetch mentor comments when mentorKelas and mentorSemester are both set on mount/switch
  useEffect(() => {
    if (activeTab === 'mentor' && mentorKelas && mentorSemester) {
      fetchMentorStudents(mentorKelas, mentorSemester)
    }
  }, [activeTab, mentorKelas, mentorSemester])

  // Auto-fetch daily attendance when mentorKelas and attendanceDate are both set on mount/switch
  useEffect(() => {
    if ((activeTab === 'attendance' || activeTab === 'mentor') && mentorKelas && attendanceDate) {
      fetchDailyAttendance(mentorKelas, attendanceDate)
    }
  }, [activeTab, mentorKelas, attendanceDate, fetchDailyAttendance])

  // Upsert single student attendance via API route
  const saveSingleAttendance = useCallback(async (detailSiswaId, status, keterangan) => {
    if (!mentorKelas || !attendanceDate || !detailSiswaId) return
    setSavingAttendanceId(detailSiswaId)
    try {
      const existing = attendanceRecords[detailSiswaId]
      const res = await fetch('/api/kelas-attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kelas_id: parseInt(mentorKelas),
          detail_siswa_id: detailSiswaId,
          tanggal: attendanceDate,
          status,
          keterangan: keterangan || '',
          created_by: currentUserId || null,
          existing_id: existing?.id || null,
        }),
      })
      if (!res.ok) throw new Error(await res.text())
      const saved = await res.json()
      setAttendanceRecords(prev => ({
        ...prev,
        [detailSiswaId]: { id: saved.id, status: saved.status, keterangan: saved.keterangan || '' }
      }))
      if (saved.summary) {
        setAttendanceStats(saved.summary)
      }
    } catch (err) {
      console.error('[attendance] saveSingleAttendance error:', err)
    } finally {
      setSavingAttendanceId(null)
    }
  }, [mentorKelas, attendanceDate, attendanceRecords, currentUserId])

  // Mark all students as 'hadir' at once (via single batch API call)
  const markAllHadir = useCallback(async () => {
    if (!mentorKelas || !attendanceDate || attendanceStudents.length === 0) return
    setLoadingAttendance(true)
    try {
      const recordsToSave = attendanceStudents.map(s => ({
        detail_siswa_id: s.detail_siswa_id,
        status: 'hadir',
        keterangan: attendanceRecords[s.detail_siswa_id]?.keterangan || ''
      }))
      const res = await fetch('/api/kelas-attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kelas_id: parseInt(mentorKelas),
          tanggal: attendanceDate,
          records: recordsToSave,
          created_by: currentUserId || null,
        }),
      })
      if (!res.ok) throw new Error(await res.text())
      const savedResult = await res.json()
      const newRecords = { ...attendanceRecords }
      for (const item of (savedResult.saved || [])) {
        newRecords[item.detail_siswa_id] = { id: item.id, status: item.status, keterangan: item.keterangan || '' }
      }
      setAttendanceRecords(newRecords)
      if (savedResult.summary) {
        setAttendanceStats(savedResult.summary)
      }
    } catch (err) {
      console.error('[attendance] markAllHadir error:', err)
    } finally {
      setLoadingAttendance(false)
    }
  }, [mentorKelas, attendanceDate, attendanceStudents, attendanceRecords, currentUserId])

  // Clear all attendance for selected kelas + date
  const clearAttendance = useCallback(async () => {
    if (!mentorKelas || !attendanceDate) return
    const confirmMsg = t('topicNew.mentorCommentTab.dailyAttendance.confirmClear') || 'Clear all attendance records for this date?'
    if (!window.confirm(confirmMsg)) return
    setLoadingAttendance(true)
    try {
      const res = await fetch(`/api/kelas-attendance?kelas_id=${mentorKelas}&tanggal=${attendanceDate}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(await res.text())
      const delRes = await res.json()
      setAttendanceRecords({})
      if (delRes.summary) {
        setAttendanceStats(delRes.summary)
      }
    } catch (err) {
      console.error('[attendance] clearAttendance error:', err)
    } finally {
      setLoadingAttendance(false)
    }
  }, [mentorKelas, attendanceDate, t])

  // Download multi-tab monthly attendance report as Excel workbook
  const downloadDailyAttendanceExcel = useCallback(async () => {
    if (!mentorKelas) {
      alert(t('topicNew.mentorCommentTab.dailyAttendance.selectClassFirst') || 'Pilih kelas terlebih dahulu.')
      return
    }

    setDownloadingAttendanceExcel(true)
    try {
      const res = await fetch(`/api/kelas-attendance?kelas_id=${mentorKelas}&mode=export`)
      if (!res.ok) throw new Error(await res.text())
      const data = await res.json()

      const { kelas, students, records, dates, months } = data

      if (!students || students.length === 0) {
        alert(t('topicNew.mentorCommentTab.dailyAttendance.noStudents') || 'Tidak ada siswa di kelas ini.')
        return
      }

      if (!records || records.length === 0) {
        alert(t('topicNew.mentorCommentTab.dailyAttendance.noAttendanceRecords') || 'Belum ada data presensi yang tercatat untuk kelas ini.')
        return
      }

      const ExcelJS = (await import('exceljs')).default
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'School Admin'
      workbook.created = new Date()

      const MONTH_NAMES_ID = {
        '01': 'Januari', '02': 'Februari', '03': 'Maret', '04': 'April',
        '05': 'Mei', '06': 'Juni', '07': 'Juli', '08': 'Agustus',
        '09': 'September', '10': 'Oktober', '11': 'November', '12': 'Desember'
      }

      const STATUS_CONFIG = {
        hadir:        { code: 'H',  bg: 'FFDCFCE7', text: 'FF15803D' },
        terlambat:    { code: 'T',  bg: 'FFDBEAFE', text: 'FF1D4ED8' },
        pulang_cepat: { code: 'PC', bg: 'FFF3E8FF', text: 'FF7E22CE' },
        ijin:         { code: 'I',  bg: 'FFFEF3C7', text: 'FFB45309' },
        sakit:        { code: 'S',  bg: 'FFFFEDD5', text: 'FFC2410C' },
        tidak_hadir:  { code: 'A',  bg: 'FFFEE2E2', text: 'FFB91C1C' },
      }

      // Group records by student ID and date
      const recordsByStudentDate = {}
      const recordsByMonth = {}
      const allDatesSet = new Set(dates || [])

      for (const r of records) {
        if (!recordsByStudentDate[r.detail_siswa_id]) recordsByStudentDate[r.detail_siswa_id] = {}
        recordsByStudentDate[r.detail_siswa_id][r.tanggal] = r

        const m = r.tanggal.slice(0, 7)
        if (!recordsByMonth[m]) recordsByMonth[m] = new Set()
        recordsByMonth[m].add(r.tanggal)
      }

      const sortedMonths = Object.keys(recordsByMonth).sort()
      const kelasTitle = kelas?.kelas_nama || `Kelas ${mentorKelas}`

      // TAB 1: Ringkasan Kumulatif (Summary)
      const wsSummary = workbook.addWorksheet('Ringkasan', {
        views: [{ state: 'frozen', xSplit: 2, ySplit: 4, showGridLines: true }]
      })

      wsSummary.mergeCells(1, 1, 1, 8)
      const sumTitleCell = wsSummary.getCell(1, 1)
      sumTitleCell.value = `REKAPITULASI PRESENSI SISWA - ${kelasTitle.toUpperCase()}`
      sumTitleCell.font = { size: 13, bold: true, color: { argb: 'FF1E293B' } }

      wsSummary.mergeCells(2, 1, 2, 8)
      const sumSubCell = wsSummary.getCell(2, 1)
      sumSubCell.value = `Total Hari Efektif: ${allDatesSet.size} Hari  |  Jumlah Siswa: ${students.length}  |  Dicetak: ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`
      sumSubCell.font = { size: 9.5, italic: true, color: { argb: 'FF64748B' } }

      const sumHeaders = ['No', 'Nama Siswa', 'Hadir (H)', 'Terlambat (T)', 'Pulang Cepat (PC)', 'Izin (I)', 'Sakit (S)', 'Alfa (A)', 'Total Masuk', 'Hari Efektif', '% Kehadiran', 'Kategori']
      const sumHeaderRow = wsSummary.getRow(4)
      sumHeaderRow.values = sumHeaders
      sumHeaderRow.height = 24

      sumHeaders.forEach((h, idx) => {
        const cell = sumHeaderRow.getCell(idx + 1)
        cell.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } }
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx < 2 ? 'FF1E293B' : 'FF0F766E' } }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
        }
      })

      wsSummary.getColumn(1).width = 5
      wsSummary.getColumn(2).width = 30
      for (let c = 3; c <= 12; c++) {
        wsSummary.getColumn(c).width = c >= 9 ? 14 : 12
      }

      students.forEach((s, idx) => {
        let cH = 0, cT = 0, cPC = 0, cI = 0, cS = 0, cA = 0
        const studentRecs = recordsByStudentDate[s.detail_siswa_id] || {}
        const studentDates = s.resign_date
          ? Array.from(allDatesSet).filter(d => d <= s.resign_date)
          : Array.from(allDatesSet)
        const studentDays = studentDates.length

        for (const d of studentDates) {
          const st = studentRecs[d]?.status
          if (st === 'hadir') cH++
          else if (st === 'terlambat') cT++
          else if (st === 'pulang_cepat') cPC++
          else if (st === 'ijin') cI++
          else if (st === 'sakit') cS++
          else if (st === 'tidak_hadir') cA++
        }
        const masuk = cH + cT + cPC
        const pct = studentDays > 0 ? Math.round((masuk / studentDays) * 100) : 0
        let kat = pct === 100 ? 'Sempurna' : pct >= 90 ? 'Sangat Baik' : pct >= 80 ? 'Baik' : 'Perlu Perhatian'
        if (s.resign_date) {
          const [ry, rm, rd] = s.resign_date.split('-')
          kat = `Keluar (${rd}/${rm}/${ry})`
        }

        const row = wsSummary.getRow(5 + idx)
        row.height = 20
        row.values = [idx + 1, s.nama, cH, cT, cPC, cI, cS, cA, masuk, studentDays, pct + '%', kat]
        row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
        row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' }
        for (let c = 3; c <= 12; c++) {
          row.getCell(c).alignment = { horizontal: 'center', vertical: 'middle' }
        }
        const pctCell = row.getCell(11)
        if (s.resign_date) {
          pctCell.font = { italic: true, color: { argb: 'FF64748B' } }
          row.getCell(12).font = { bold: true, color: { argb: 'FFDC2626' } }
        } else if (pct < 80) {
          pctCell.font = { bold: true, color: { argb: 'FFDC2626' } }
        } else if (pct === 100) {
          pctCell.font = { bold: true, color: { argb: 'FF15803D' } }
        }

        for (let c = 1; c <= 12; c++) {
          const cell = row.getCell(c)
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
          }
        }
      })

      // TABS PER BULAN (Worksheet per Month)
      for (const m of sortedMonths) {
        const [yyyy, mm] = m.split('-')
        const monthLabel = `${MONTH_NAMES_ID[mm] || mm} ${yyyy}`
        const monthDates = Array.from(recordsByMonth[m]).sort()

        const ws = workbook.addWorksheet(monthLabel, {
          views: [{ state: 'frozen', xSplit: 2, ySplit: 4, showGridLines: true }]
        })

        // Title row
        ws.mergeCells(1, 1, 1, 6)
        const tCell = ws.getCell(1, 1)
        tCell.value = `PRESENSI SISWA - ${kelasTitle.toUpperCase()}`
        tCell.font = { size: 13, bold: true, color: { argb: 'FF1E293B' } }

        // Subtitle row
        ws.mergeCells(2, 1, 2, 6)
        const subCell = ws.getCell(2, 1)
        subCell.value = `Bulan: ${monthLabel}  |  Hari Efektif: ${monthDates.length} Hari  |  Kelas: ${kelasTitle}`
        subCell.font = { size: 9.5, italic: true, color: { argb: 'FF64748B' } }

        // Headers
        const headers = ['No', 'Nama Siswa']
        monthDates.forEach(d => {
          const parts = d.split('-')
          headers.push(`${parts[2]}/${parts[1]}`)
        })
        headers.push('H', 'T', 'PC', 'I', 'S', 'A', 'Masuk', '%')

        const headerRow = ws.getRow(4)
        headerRow.values = headers
        headerRow.height = 24

        headers.forEach((h, idx) => {
          const colNum = idx + 1
          const cell = headerRow.getCell(colNum)
          const isMetaCol = colNum <= 2
          const isSummaryCol = colNum > 2 + monthDates.length

          cell.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } }
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: isMetaCol ? 'FF1E293B' : isSummaryCol ? 'FF0F766E' : 'FF3B82F6' }
          }
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
          }
        })

        // Column widths
        ws.getColumn(1).width = 5
        ws.getColumn(2).width = 28
        monthDates.forEach((_, i) => {
          ws.getColumn(3 + i).width = 5.5
        })
        const summaryStartCol = 3 + monthDates.length
        for (let c = 0; c < 8; c++) {
          ws.getColumn(summaryStartCol + c).width = c >= 6 ? 8.5 : 5.5
        }

        const monthStart = `${m}-01`
        const monthStudents = students.filter(s => {
          if (s.resign_date && s.resign_date < monthStart) return false
          return true
        })

        // Student rows
        monthStudents.forEach((student, sIdx) => {
          const rowNum = 5 + sIdx
          const row = ws.getRow(rowNum)
          row.height = 20

          let cntH = 0, cntT = 0, cntPC = 0, cntI = 0, cntS = 0, cntA = 0

          row.getCell(1).value = sIdx + 1
          row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
          row.getCell(2).value = student.nama
          row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' }

          monthDates.forEach((d, dIdx) => {
            const colNum = 3 + dIdx
            const cell = row.getCell(colNum)
            cell.alignment = { horizontal: 'center', vertical: 'middle' }

            if (student.resign_date && d > student.resign_date) {
              cell.value = '-'
              cell.font = { size: 9, color: { argb: 'FFCBD5E1' } }
              return
            }

            const rec = recordsByStudentDate[student.detail_siswa_id]?.[d]
            if (rec) {
              const cfg = STATUS_CONFIG[rec.status] || { code: '?', bg: 'FFF1F5F9', text: 'FF64748B' }
              cell.value = cfg.code
              cell.font = { bold: true, size: 9, color: { argb: cfg.text } }
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cfg.bg } }

              if (rec.status === 'hadir') cntH++
              else if (rec.status === 'terlambat') cntT++
              else if (rec.status === 'pulang_cepat') cntPC++
              else if (rec.status === 'ijin') cntI++
              else if (rec.status === 'sakit') cntS++
              else if (rec.status === 'tidak_hadir') cntA++

              if (rec.keterangan && rec.keterangan.trim()) {
                cell.note = rec.keterangan.trim()
              }
            } else {
              cell.value = '-'
              cell.font = { size: 9, color: { argb: 'FFCBD5E1' } }
            }
          })

          const effectiveMonthDays = student.resign_date
            ? monthDates.filter(d => d <= student.resign_date).length
            : monthDates.length
          const totalMasuk = cntH + cntT + cntPC
          const pct = effectiveMonthDays > 0 ? Math.round((totalMasuk / effectiveMonthDays) * 100) : 0

          const summaryValues = [cntH, cntT, cntPC, cntI, cntS, cntA, totalMasuk, pct + '%']
          summaryValues.forEach((val, valIdx) => {
            const cell = row.getCell(summaryStartCol + valIdx)
            cell.value = val
            cell.alignment = { horizontal: 'center', vertical: 'middle' }
            cell.font = { bold: valIdx >= 6, size: 9, color: { argb: valIdx === 7 && pct < 80 ? 'FFDC2626' : 'FF1E293B' } }
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
          })

          for (let c = 1; c <= 2 + monthDates.length + 8; c++) {
            const cell = row.getCell(c)
            cell.border = {
              top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
            }
          }
        })

        // Legend row at the bottom
        const legendRowIdx = 5 + monthStudents.length + 2
        ws.mergeCells(legendRowIdx, 1, legendRowIdx, Math.min(12, 2 + monthDates.length + 8))
        const legendCell = ws.getCell(legendRowIdx, 1)
        legendCell.value = 'Keterangan:  H = Hadir  |  T = Terlambat  |  PC = Pulang Cepat  |  I = Izin  |  S = Sakit  |  A = Alfa  |  * Segitiga merah = Catatan'
        legendCell.font = { size: 9, italic: true, color: { argb: 'FF64748B' } }
      }

      // Download file in browser
      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const sanitizedKelas = kelasTitle.replace(/[^a-zA-Z0-9_-]/g, '_')
      const periodLabel = sortedMonths.length === 1 ? sortedMonths[0] : `${sortedMonths[0]}_sd_${sortedMonths[sortedMonths.length - 1]}`
      a.download = `Presensi_${sanitizedKelas}_${periodLabel}.xlsx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('[attendance] downloadDailyAttendanceExcel error:', err)
      alert('Gagal mendownload file Excel: ' + (err.message || err))
    } finally {
      setDownloadingAttendanceExcel(false)
    }
  }, [mentorKelas, t])


  // Fetch attendance students when kelas changes
  useEffect(() => {
    if (mentorKelas) {
      fetchAttendanceStudents(mentorKelas)
      fetchDailyAttendance(mentorKelas, attendanceDate)
    } else {
      setAttendanceStudents([])
      setAttendanceRecords({})
      setAttendanceStats({})
    }
  }, [mentorKelas, fetchAttendanceStudents, fetchDailyAttendance, attendanceDate])

  const updateMentorAttendance = (userId, field, value) => {
    const num = value === '' ? 0 : Math.max(0, parseInt(value) || 0)
    setMentorStudents(prev => prev.map(s =>
      s.user_id === userId ? { ...s, [field]: num, saved: false } : s
    ))
  }

  const saveMentorComment = async (student) => {
    if (!mentorKelas || !mentorSemester) return
    try {
      setSavingMentorCommentId(student.user_id)
      const payload = {
        kelas_id: parseInt(mentorKelas),
        student_user_id: student.user_id,
        semester: parseInt(mentorSemester),
        comment_text: student.comment_text?.trim() || null,
        absent: student.absent ?? 0,
        present: student.present ?? 0,
        late: student.late ?? 0,
        sick: student.sick ?? 0,
        excused: student.excused ?? 0,
        updated_at: new Date().toISOString()
      }
      if (student.comment_id) {
        const { error } = await supabase
          .from('mentor_comment')
          .update({
            comment_text: payload.comment_text,
            absent: payload.absent,
            present: payload.present,
            late: payload.late,
            sick: payload.sick,
            excused: payload.excused,
            updated_at: payload.updated_at
          })
          .eq('id', student.comment_id)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('mentor_comment')
          .insert([payload])
          .select('id')
        if (error) throw error
        setMentorStudents(prev => prev.map(s =>
          s.user_id === student.user_id ? { ...s, comment_id: data?.[0]?.id, saved: true } : s
        ))
        return
      }
      setMentorStudents(prev => prev.map(s =>
        s.user_id === student.user_id ? { ...s, saved: true } : s
      ))
    } catch (err) {
      console.error('Error saving mentor comment:', err)
      alert('Gagal menyimpan komentar: ' + err.message)
    } finally {
      setSavingMentorCommentId(null)
    }
  }

  const saveAllMentorComments = async () => {
    const unsaved = mentorStudents.filter(s => !s.saved)
    if (unsaved.length === 0) return
    for (const student of unsaved) {
      await saveMentorComment(student)
    }
  }

  const downloadMentorCommentTemplate = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'School Admin'
      const sheet = workbook.addWorksheet('Mentor Comments')

      sheet.columns = [
        { header: 'No', key: 'no', width: 6 },
        { header: 'Student Name', key: 'nama', width: 32 },
        { header: 'Comment (fill this)', key: 'comment', width: 55 },
        { header: 'Present', key: 'present', width: 10 },
        { header: 'Absent', key: 'absent', width: 10 },
        { header: 'Late', key: 'late', width: 10 },
        { header: 'Sick', key: 'sick', width: 10 },
        { header: 'Excused', key: 'excused', width: 10 },
        { header: 'user_id (do not edit)', key: 'user_id', width: 20 },
      ]

      // Style header row
      const headerRow = sheet.getRow(1)
      headerRow.eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
        cell.border = { bottom: { style: 'thin', color: { argb: 'FF1D4ED8' } } }
      })
      headerRow.height = 20

      // Add student rows
      mentorStudents.forEach((s, i) => {
        const row = sheet.addRow({
          no: i + 1,
          nama: s.nama,
          comment: s.comment_text || '',
          present: s.present ?? 0,
          absent: s.absent ?? 0,
          late: s.late ?? 0,
          sick: s.sick ?? 0,
          excused: s.excused ?? 0,
          user_id: s.user_id,
        })
        // Gray out non-editable cells
        ;['no', 'nama', 'user_id'].forEach(key => {
          row.getCell(key).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }
          row.getCell(key).font = { color: { argb: 'FF6B7280' } }
        })
        row.getCell('comment').alignment = { wrapText: true }
        row.height = 40
      })

      // Note at the bottom
      sheet.addRow([])
      const noteRow = sheet.addRow(['', '* Only edit Comment and attendance columns. Do not modify "No", "Student Name", or "user_id".'])
      noteRow.getCell(2).font = { italic: true, color: { argb: 'FF9CA3AF' } }
      sheet.mergeCells(`B${noteRow.number}:I${noteRow.number}`)

      const kelasName = mentorKelasOptions.find(k => String(k.kelas_id) === String(mentorKelas))?.kelas_nama || 'kelas'
      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `mentor_comment_${kelasName.replace(/\s+/g, '_')}_sem${mentorSemester}.xlsx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      alert('Failed to generate template: ' + err.message)
    }
  }

  const handleMentorCommentImport = async (file) => {
    if (!file) return
    try {
      const ExcelJS = (await import('exceljs')).default
      const workbook = new ExcelJS.Workbook()
      const arrayBuffer = await file.arrayBuffer()
      await workbook.xlsx.load(arrayBuffer)
      const sheet = workbook.getWorksheet(1)
      if (!sheet) throw new Error('No worksheet found in file')

      let updated = 0
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return // skip header
        const userId = row.getCell(9).value // column I: user_id
        if (!userId) return
        const comment = row.getCell(3).value != null ? String(row.getCell(3).value) : ''
        const present = Math.max(0, parseInt(row.getCell(4).value) || 0)
        const absent = Math.max(0, parseInt(row.getCell(5).value) || 0)
        const late = Math.max(0, parseInt(row.getCell(6).value) || 0)
        const sick = Math.max(0, parseInt(row.getCell(7).value) || 0)
        const excused = Math.max(0, parseInt(row.getCell(8).value) || 0)
        const student = mentorStudents.find(s => String(s.user_id) === String(userId))
        if (student) {
          setMentorStudents(prev => prev.map(s =>
            String(s.user_id) === String(userId)
              ? (s.attendanceAuto
                  ? { ...s, comment_text: comment, saved: false }
                  : { ...s, comment_text: comment, present, absent, late, sick, excused, saved: false })
              : s
          ))
          updated++
        }
      })

      alert(`Import successful! ${updated} record(s) loaded. Click "Save All" to save.`)
    } catch (err) {
      alert('Failed to import file: ' + err.message)
    } finally {
      if (mentorImportRef.current) mentorImportRef.current.value = ''
    }
  }

  // Auto-save function
  const handleSave = async (fieldName, value) => {
    if (!selectedTopic) return
    
    setSaving(true)
    try {
      // Convert topic_year to integer for database
      let saveValue = value
      if (fieldName === 'topic_year') {
        saveValue = value ? parseInt(value) : null
      }
      
      const { error } = await supabase
        .from('topic')
        .update({ [fieldName]: saveValue })
        .eq('topic_id', selectedTopic.topic_id)
      
      if (error) throw error
      
      // Update local state
      setSelectedTopic(prev => ({ ...prev, [fieldName]: saveValue }))
      setTopics(prev => prev.map(t => 
        t.topic_id === selectedTopic.topic_id 
          ? { ...t, [fieldName]: saveValue }
          : t
      ))
      
      console.log('✅ Saved:', fieldName)
      
      // Show save notification
      setSaveNotification(true)
      setTimeout(() => {
        setSaveNotification(false)
      }, 2000)
    } catch (err) {
      console.error('❌ Error saving:', err)
      alert('Failed to save changes: ' + err.message)
    } finally {
      setSaving(false)
      setEditingField(null)
    }
  }

  // Open grading modal
  const handleOpenGrading = async (assessment, e) => {
    e?.stopPropagation() // Prevent card click
    
    setGradingAssessment(assessment)
    setLoadingGrading(true)
    setGradingModalOpen(true)
    setExpandedStudents(new Set())
    
    try {
      console.log('🔍 Assessment data:', assessment)
      console.log('📋 Detail kelas ID:', assessment.assessment_detail_kelas_id)
      
      // Validate assessment has detail_kelas_id
      if (!assessment.assessment_detail_kelas_id) {
        throw new Error('Assessment does not have a class assigned (detail_kelas_id is missing)')
      }
      
      // 1. Fetch detail_kelas to get kelas_id
      const { data: detailKelas, error: dkError } = await supabase
        .from('detail_kelas')
        .select('detail_kelas_kelas_id')
        .eq('detail_kelas_id', assessment.assessment_detail_kelas_id)
        .single()
      
      console.log('🏫 Detail kelas result:', detailKelas, 'Error:', dkError)
      
      if (dkError) throw dkError
      
      if (!detailKelas || !detailKelas.detail_kelas_kelas_id) {
        throw new Error('Could not find class information for this assessment')
      }
      
      const kelasId = detailKelas.detail_kelas_kelas_id
      console.log('🎯 Using kelas_id:', kelasId)
      
      // Fetch detail_siswa records
      const { data: detailSiswaRecords, error: studentsError } = await supabase
        .from('detail_siswa')
        .select('detail_siswa_id, detail_siswa_user_id')
        .eq('detail_siswa_kelas_id', kelasId)
      
      console.log('👥 Students found:', detailSiswaRecords?.length, 'Error:', studentsError)
      
      if (studentsError) throw studentsError
      
      // Fetch user details + active status separately
      const userIds = [...new Set(detailSiswaRecords.map(ds => ds.detail_siswa_user_id))]
      const { data: usersData, error: usersError } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang, is_active, resign_date')
        .in('user_id', userIds)
      
      if (usersError) throw usersError
      
      // Create user map
      const userMap = new Map()
      usersData.forEach(u => {
        userMap.set(u.user_id, {
          nama: `${u.user_nama_depan} ${u.user_nama_belakang}`.trim(),
          is_active: u.is_active !== false,
          resign_date: u.resign_date || null
        })
      })
      
      // 2. Get criteria info
      if (!assessment.criteria || assessment.criteria.length === 0) {
        throw new Error('This assessment has no criteria assigned. Please add criteria first.')
      }
      
      console.log('📚 Assessment criteria:', assessment.criteria)
      
      // Update gradingAssessment with criteria
      setGradingAssessment(prev => ({
        ...prev,
        criteria: assessment.criteria
      }))
      
      // 3. Fetch existing grades before filtering students (Option 1: keep active OR already has grade)
      const { data: existingGrades, error: gradesError } = await supabase
        .from('assessment_grades')
        .select(`
          grade_id,
          detail_siswa_id,
          criterion_a_grade,
          criterion_b_grade,
          criterion_c_grade,
          criterion_d_grade,
          final_grade,
          comments
        `)
        .eq('assessment_id', assessment.assessment_id)
      
      if (gradesError) throw gradesError

      const gradedSiswaIds = new Set(
        (existingGrades || [])
          .filter(g => [g.criterion_a_grade, g.criterion_b_grade, g.criterion_c_grade, g.criterion_d_grade, g.final_grade].some(v => v !== null && v !== undefined))
          .map(g => g.detail_siswa_id)
      )

      const flatStudents = detailSiswaRecords
        .map(ds => {
          const u = userMap.get(ds.detail_siswa_user_id)
          return {
            detail_siswa_id: ds.detail_siswa_id,
            user_id: ds.detail_siswa_user_id,
            nama: u?.nama || 'Unknown Student',
            is_active: u?.is_active ?? true,
            resign_date: u?.resign_date || null
          }
        })
        .filter(s => s.is_active !== false || gradedSiswaIds.has(s.detail_siswa_id))
        .sort((a, b) => a.nama.localeCompare(b.nama))
      
      setGradingStudents(flatStudents)
      
      // Build simplified grading data structure
      const gradingMap = {}
      for (const student of flatStudents) {
        const existingGrade = existingGrades?.find(g => g.detail_siswa_id === student.detail_siswa_id)
        if (existingGrade) {
          gradingMap[student.detail_siswa_id] = {
            grade_id: existingGrade.grade_id,
            criterion_grades: {
              A: existingGrade.criterion_a_grade,
              B: existingGrade.criterion_b_grade,
              C: existingGrade.criterion_c_grade,
              D: existingGrade.criterion_d_grade
            },
            final_grade: existingGrade.final_grade,
            comments: existingGrade.comments || ''
          }
        } else {
          // Initialize empty
          gradingMap[student.detail_siswa_id] = {
            grade_id: null,
            criterion_grades: { A: null, B: null, C: null, D: null },
            final_grade: null,
            comments: ''
          }
        }
      }
      
      setGradingData(gradingMap)
      
    } catch (err) {
      console.error('Error loading grading data:', err)
      alert('Failed to load grading data: ' + err.message)
      setGradingModalOpen(false)
    } finally {
      setLoadingGrading(false)
    }
  }
  
  // Toggle student expansion
  const toggleStudentExpansion = (detailSiswaId) => {
    const newSet = new Set(expandedStudents)
    if (newSet.has(detailSiswaId)) {
      newSet.delete(detailSiswaId)
    } else {
      newSet.add(detailSiswaId)
    }
    setExpandedStudents(newSet)
  }
  
  // Update criterion grade directly
  const updateCriterionGrade = (detailSiswaId, criterionCode, grade) => {
    setGradingData(prev => ({
      ...prev,
      [detailSiswaId]: {
        ...prev[detailSiswaId],
        criterion_grades: {
          ...prev[detailSiswaId].criterion_grades,
          [criterionCode]: grade === '' ? null : parseInt(grade)
        }
      }
    }))
  }
  
  // Update student comment
  const updateStudentComment = (detailSiswaId, comment) => {
    setGradingData(prev => ({
      ...prev,
      [detailSiswaId]: {
        ...prev[detailSiswaId],
        comments: comment
      }
    }))
  }
  
  // Get grade color based on value
  const getGradeColor = (grade) => {
    if (grade === null || grade === undefined) return 'bg-gray-100 text-gray-500'
    if (grade >= 7) return 'bg-green-100 text-green-700'
    if (grade >= 5) return 'bg-blue-100 text-blue-700'
    if (grade >= 3) return 'bg-yellow-100 text-yellow-700'
    return 'bg-red-100 text-red-700'
  }
  
  // Save all grades (simplified - no strand grades)
  const handleSaveGrades = async () => {
    setSavingGrades(true)
    try {
      for (const student of gradingStudents) {
        const detailSiswaId = student.detail_siswa_id
        const studentData = gradingData[detailSiswaId]
        
        // Get criterion grades directly from state
        const criterionGrades = studentData.criterion_grades
        
        // Calculate final grade (sum of all criteria, then convert to 1-7)
        const total = Object.values(criterionGrades).reduce((sum, g) => sum + (g || 0), 0)
        
        // Use Supabase function to calculate final grade
        const { data: finalGradeData, error: finalError } = await supabase
          .rpc('calculate_final_grade', { total_score: total })
        
        if (finalError) throw finalError
        
        const finalGrade = finalGradeData
        
        // Upsert assessment_grades
        const gradeRecord = {
          assessment_id: gradingAssessment.assessment_id,
          detail_siswa_id: detailSiswaId,
          criterion_a_grade: criterionGrades['A'] ?? null,
          criterion_b_grade: criterionGrades['B'] ?? null,
          criterion_c_grade: criterionGrades['C'] ?? null,
          criterion_d_grade: criterionGrades['D'] ?? null,
          final_grade: finalGrade,
          comments: studentData.comments || null,
          created_by_user_id: studentData.grade_id ? undefined : currentUserId,
          updated_by_user_id: currentUserId
        }
        
        let gradeId = studentData.grade_id
        
        if (gradeId) {
          // Update existing
          const { error: updateError } = await supabase
            .from('assessment_grades')
            .update(gradeRecord)
            .eq('grade_id', gradeId)
          
          if (updateError) throw updateError
        } else {
          // Insert new
          const { data: insertData, error: insertError } = await supabase
            .from('assessment_grades')
            .insert([gradeRecord])
            .select()
          
          if (insertError) throw insertError
          gradeId = insertData[0].grade_id
        }
        
        // Update local state with new grade_id
        setGradingData(prev => ({
          ...prev,
          [detailSiswaId]: {
            ...prev[detailSiswaId],
            grade_id: gradeId
          }
        }))
      }
      
      alert('All grades saved successfully!')
      setGradingModalOpen(false)
      
    } catch (err) {
      console.error('Error saving grades:', err)
      alert('Failed to save grades: ' + err.message)
    } finally {
      setSavingGrades(false)
    }
  }

  // Start editing
  const startEdit = (fieldName, currentValue) => {
    if (fieldName === 'topic_global_context') {
      // Parse comma-separated contexts
      const contexts = currentValue ? currentValue.split(',').map(s => s.trim()).filter(Boolean) : []
      setSelectedContexts(contexts)
    }
    setEditingField(fieldName)
    setEditValue(currentValue || '')
  }

  // Cancel editing
  const cancelEdit = () => {
    setEditingField(null)
    setEditValue('')
    setSelectedContexts([])
  }
  
  // Toggle global context
  const toggleContext = (context) => {
    setSelectedContexts(prev => {
      if (prev.includes(context)) {
        return prev.filter(c => c !== context)
      } else {
        return [...prev, context]
      }
    })
  }
  
  // Save global contexts
  const saveGlobalContexts = async () => {
    const value = selectedContexts.join(', ')
    if (isAddMode) {
      handleAddTopic('topic_global_context', value)
      setEditingField(null)
    } else {
      await handleSave('topic_global_context', value)
    }
  }

  // Open add new topic modal
  const openAddModal = () => {
    setIsAddMode(true)
    setCurrentStep(0) // Start from first step
    const initYear = filters.year || (yearOptions && yearOptions.length > 0 ? String(yearOptions[0].year_id) : '')
    const sourceKelas = isAdmin ? (allKelasRaw || []) : (allowedKelasRaw || [])
    const classesForYear = initYear ? sourceKelas.filter(k => String(k.kelas_year_id) === String(initYear)) : sourceKelas

    // Validate that filters.kelas is actually permitted for this user/year
    const isKelasValid = filters.kelas && classesForYear.some(k => String(k.kelas_id) === String(filters.kelas))
    const initKelas = isKelasValid ? filters.kelas : ''
    const initSubject = isKelasValid ? (filters.subject || '') : ''

    setWizardYear(initYear)
    setAllKelas(classesForYear)

    let initialMypYear = ''
    if (initKelas) {
      fetchSubjectsForKelas(initKelas)
      const foundK = sourceKelas.find(k => String(k.kelas_id) === String(initKelas))
      initialMypYear = deriveMypYearFromGradeAndUnit(foundK?.kelas_nama || '', '')
    } else {
      setSubjectsForSelectedKelas([]) // Reset subject list
    }

    setSelectedTopic({
      topic_nama: '',
      topic_subject_id: initSubject,
      topic_kelas_id: initKelas,
      topic_year: initialMypYear,
      topic_urutan: '',
      topic_duration: '',
      topic_hours_per_week: '',
      topic_inquiry_question: '',
      topic_global_context: '',
      topic_gc_exploration: '',
      topic_connections_global_context: '',
      topic_key_concept: '',
      topic_related_concept: '',
      topic_statement: '',
      topic_conceptual_understanding: '',
      topic_learner_profile: '',
      topic_service_learning: '',
      topic_atl: '',
      topic_content: '',
      topic_resources: '',
      topic_learning_process: '',
      topic_formative_assessment: '',
      topic_differentiation: '',
      topic_summative_assessment: '',
      topic_relationship_summative_assessment_statement_of_inquiry: '',
      topic_reflection_prior: '',
      topic_weekly_reflections: '',
      topic_reflection_after: ''
    })
    // Reset wizard assessment data for new unit
    setWizardAssessment({
      assessment_nama: '',
      assessment_keterangan: '',
      assessment_semester: '',
      assessment_relationship: '',
      assessment_conceptual_understanding: '',
      assessment_task_specific_description: '',
      assessment_instructions: '',
      selected_criteria: []
    })
    setWizardCriteria([]) // Reset criteria options
    setModalOpen(true)
  }
  
  // AI Help – all state + functions live in useAiHelp hook
  const {
    aiInputModalOpen, setAiInputModalOpen,
    aiResultModalOpen, setAiResultModalOpen,
    aiUserInput, setAiUserInput,
    aiLoading,
    aiError, setAiError,
    aiItems,
    aiLang,
    aiHelpType, setAiHelpType,
    selectedInquiryQuestions,
    selectedKeyConcepts, setSelectedKeyConcepts,
    selectedRelatedConcepts, setSelectedRelatedConcepts,
    selectedGlobalContexts, setSelectedGlobalContexts,
    selectedStatements, setSelectedStatements,
    selectedLearnerProfiles, setSelectedLearnerProfiles,
    selectedServiceLearning, setSelectedServiceLearning,
    selectedResources, setSelectedResources,
    selectedAtlSkills, setSelectedAtlSkills,
    selectedConceptualUnderstanding, setSelectedConceptualUnderstanding,
    selectedAssessmentRelationship,
    selectedFormativeAssessment, setSelectedFormativeAssessment,
    resetAiState,
    openAiInputModal,
    requestAiHelp,
    requestAiHelpAtl,
    requestAiHelpTSC,
    insertAiSuggestion,
    toggleInquiryQuestion,
    toggleKeyConcept,
    toggleRelatedConcept,
    toggleGlobalContext,
    toggleConceptualUnderstanding,
    toggleStatement,
    toggleLearnerProfile,
    toggleServiceLearning,
    toggleFormativeAssessment,
    toggleResources,
    applySelectedConceptualUnderstanding,
    applySelectedStatements,
    applySelectedGlobalContexts,
    applySelectedKeyConcepts,
    applySelectedRelatedConcepts,
    applySelectedLearnerProfiles,
    applySelectedServiceLearning,
    applySelectedFormativeAssessment,
    applySelectedAtlSkills,
    applySelectedResources,
    applySelectedAssessmentRelationship,
    applySelectedInquiryQuestions,
  } = useAiHelp({
    selectedTopic, setSelectedTopic,
    wizardAssessment, setWizardAssessment,
    wizardCriteria, wizardStrands, wizardRubrics,
    subjects, kelasNameMap, learnerProfiles,
    aiScrollRef,
  })

  // Wizard navigation
  const goToStep = (stepIndex) => {
    setCurrentStep(stepIndex)
    
    // If going to TSC step, fetch strands
    if (plannerSteps[stepIndex]?.id === 'tsc') {
      if (wizardAssessment.selected_criteria.length > 0 && selectedTopic.topic_year) {
        fetchStrandsForCriteria(wizardAssessment.selected_criteria, selectedTopic.topic_year)
      }
    }
  }
  
  const goToNextStep = () => {
    if (currentStep < plannerSteps.length - 1) {
      goToStep(currentStep + 1)
    }
  }
  
  const goToPreviousStep = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1)
    }
  }
  
  // Check if current step is completed
  const isStepCompleted = (stepIndex) => {
    const step = plannerSteps[stepIndex]
    
    // Step 5 (Formative Assessment) - optional text field
    if (step.id === 'formativeAssessment') {
      return selectedTopic.topic_formative_assessment?.trim() !== ''
    }
    
    // Step 6 (Assessment) has different validation - uses wizardAssessment state
    if (step.id === 'assessment') {
      // Check required fields (date will be submitted later)
      if (!wizardAssessment.assessment_nama?.trim() ||
          !wizardAssessment.assessment_semester?.trim() ||
          !wizardAssessment.selected_criteria?.length ||
          !wizardAssessment.assessment_conceptual_understanding?.trim() ||
          !wizardAssessment.assessment_task_specific_description?.trim() ||
          !wizardAssessment.assessment_instructions?.trim() ||
          isHtmlEmpty(wizardAssessment.assessment_instructions)) {
        return false
      }
      
      return true
    }
    
    // Step 7 (Relationship) - uses wizardAssessment.assessment_relationship
    if (step.id === 'relationship') {
      return wizardAssessment.assessment_relationship?.trim() !== ''
    }
    
    // Step 8 (TSC) - check if all expected TSC fields are filled
    if (step.id === 'tsc') {
      // If no criteria selected or no strands, cannot be complete
      if (!wizardAssessment.selected_criteria?.length || wizardStrands.length === 0) {
        return false
      }
      
      // Check if all required TSC fields are filled
      const requiredTSCKeys = []
      const bandLevels = ['7-8', '5-6', '3-4', '1-2']
      
      wizardAssessment.selected_criteria.forEach(criterionId => {
        const criterionStrands = wizardStrands.filter(s => s.criterion_id === criterionId)
        criterionStrands.forEach(strand => {
          bandLevels.forEach(bandLabel => {
            const rubric = wizardRubrics.find(r => r.strand_id === strand.strand_id && r.band_label === bandLabel)
            if (rubric) {
              requiredTSCKeys.push(`${criterionId}_${bandLabel}_${strand.label}`)
            }
          })
        })
      })
      
      // If no TSC data at all, incomplete
      if (!wizardAssessment.assessment_tsc || Object.keys(wizardAssessment.assessment_tsc).length === 0) {
        return false
      }
      
      // All required TSC keys must have content
      const allFilled = requiredTSCKeys.every(key => {
        const value = wizardAssessment.assessment_tsc[key]
        return value && value.trim() !== ''
      })
      
      return allFilled
    }
    
    // Step 9 (Reflection) - at least prior reflection should be filled
    if (step.id === 'reflection') {
      return selectedTopic.topic_reflection_prior?.trim() !== ''
    }
    
    return step.fields.every(field => {
      const value = selectedTopic[field]
      return value && value.toString().trim() !== '' && value !== '0'
    })
  }
  
  // Get completion progress
  const getCompletionProgress = () => {
    const completedSteps = plannerSteps.filter((_, index) => isStepCompleted(index)).length
    return { completed: completedSteps, total: plannerSteps.length }
  }

  // Get list of missing required fields
  const getMissingFields = () => {
    const missing = []
    
    // Step 0: Basic Information
    if (!selectedTopic.topic_nama?.trim()) missing.push({ step: 1, field: 'Unit Title' })
    if (!selectedTopic.topic_subject_id) missing.push({ step: 1, field: 'Subject' })
    if (!selectedTopic.topic_kelas_id) missing.push({ step: 1, field: 'Class' })
    if (!selectedTopic.topic_urutan) missing.push({ step: 1, field: 'Unit Number' })
    if (!selectedTopic.topic_hours_per_week) missing.push({ step: 1, field: 'Hours per Week' })
    
    // Step 1: Inquiry Question
    if (!selectedTopic.topic_inquiry_question?.trim()) missing.push({ step: 2, field: 'Inquiry Question' })
    
    // Step 2: Key & Related Concepts
    if (!selectedTopic.topic_key_concept?.trim()) missing.push({ step: 3, field: 'Key Concept' })
    if (!selectedTopic.topic_related_concept?.trim()) missing.push({ step: 3, field: 'Related Concept' })
    if (!selectedTopic.topic_global_context?.trim()) missing.push({ step: 3, field: 'Global Context' })
    
    // Step 3: Statement of Inquiry
    if (!selectedTopic.topic_statement?.trim()) missing.push({ step: 4, field: 'Statement of Inquiry' })
    if (!selectedTopic.topic_conceptual_understanding?.trim()) missing.push({ step: 4, field: 'Conceptual Understanding' })
    
    // Step 4: Learner Profile & Service
    if (!selectedTopic.topic_learner_profile?.trim()) missing.push({ step: 5, field: 'Learner Profile' })
    if (!selectedTopic.topic_service_learning?.trim()) missing.push({ step: 5, field: 'Service Learning' })
    if (!selectedTopic.topic_atl?.trim()) missing.push({ step: 5, field: 'ATL Skills' })
    
    // Step 6: Assessment (summative)
    if (!wizardAssessment.selected_criteria?.length) missing.push({ step: 7, field: 'Criteria to Assess' })
    if (!wizardAssessment.assessment_nama?.trim()) missing.push({ step: 7, field: 'Assessment Name' })
    if (!wizardAssessment.assessment_semester?.trim()) missing.push({ step: 7, field: 'Semester' })
    if (!wizardAssessment.assessment_conceptual_understanding?.trim()) missing.push({ step: 7, field: 'Conceptual Understanding' })
    if (!wizardAssessment.assessment_task_specific_description?.trim()) missing.push({ step: 7, field: 'Task Specific Description' })
    if (!wizardAssessment.assessment_instructions?.trim() || isHtmlEmpty(wizardAssessment.assessment_instructions)) missing.push({ step: 7, field: 'Assessment Instructions' })
    
    // Step 7: Relationship
    if (!wizardAssessment.assessment_relationship?.trim()) missing.push({ step: 8, field: 'Relationship: Assessment & Statement of Inquiry' })
    
    return missing
  }

  // Save new topic
  const handleAddTopic = async (fieldName, value) => {
    if (!isAddMode) return handleSave(fieldName, value)
    
    // For add mode, just update the temporary topic state
    setSelectedTopic(prev => ({ ...prev, [fieldName]: value }))
  }

  // Final save for new topic
  const saveNewTopic = async (isDraft = false) => {
    if (!selectedTopic.topic_nama?.trim()) {
      alert('Please enter a Unit Title')
      return
    }
    if (!selectedTopic.topic_year) {
      alert('Please select MYP Year')
      return
    }
    if (!selectedTopic.topic_kelas_id) {
      alert('Please select Class before saving')
      return
    }
    if (!selectedTopic.topic_subject_id) {
      alert('Please select Subject before saving')
      return
    }
    
    if (!isDraft) {
      // Validate ATL field
      if (!selectedTopic.topic_atl?.trim()) {
        alert('Please fill in ATL Skills (Approaches to Learning)')
        return
      }
      
      // Validate assessment required fields (tanggal tidak wajib saat create)
      if (!wizardAssessment.assessment_nama || 
          !wizardAssessment.assessment_semester || wizardAssessment.selected_criteria.length === 0 ||
          !wizardAssessment.assessment_conceptual_understanding?.trim() ||
          !wizardAssessment.assessment_instructions?.trim() ||
          isHtmlEmpty(wizardAssessment.assessment_instructions)) {
        alert('Please complete all assessment fields including Conceptual Understanding and Instructions')
        return
      }
      
      // Validate assessment date only if provided
      if (wizardAssessment.assessment_tanggal) {
        const selectedDate = new Date(wizardAssessment.assessment_tanggal)
        const today = new Date()
        today.setHours(0, 0, 0, 0)
        selectedDate.setHours(0, 0, 0, 0)
        
        // Check if date is in the past
        if (selectedDate < today) {
          alert('Assessment date cannot be in the past. Please select a future date.')
          return
        }
        
        // Check if date is tomorrow (must be minimum 2 days ahead)
        const getDaysDiff = (date1, date2) => {
          const diffTime = Math.abs(date2 - date1)
          return Math.ceil(diffTime / (1000 * 60 * 60 * 24))
        }
        
        const daysDiff = getDaysDiff(today, selectedDate)
        if (daysDiff === 1) {
          alert('Assessment date cannot be tomorrow. Minimum 2 days ahead is required.')
          return
        }
      }
    }

    setSaving(true)
    try {
      const cleanInt = (val) => (val !== null && val !== undefined && val !== '' && !isNaN(val)) ? parseInt(val) : null

      // Prepare data with proper types
      const topicData = {
        ...selectedTopic,
        topic_status: isDraft ? 'draft' : 'published',
        topic_subject_id: cleanInt(selectedTopic.topic_subject_id),
        topic_kelas_id: cleanInt(selectedTopic.topic_kelas_id),
        topic_year: cleanInt(selectedTopic.topic_year),
        topic_urutan: cleanInt(selectedTopic.topic_urutan),
        topic_duration: cleanInt(selectedTopic.topic_duration),
        topic_hours_per_week: cleanInt(selectedTopic.topic_hours_per_week),
        topic_relationship_summative_assessment_statement_of_inquiry: wizardAssessment.assessment_relationship || null
      }
      delete topicData.topic_keterangan
      delete topicData.topic_learning_process
      delete topicData.topic_reflection_during
      delete topicData.topic_weekly_reflections
      
      let { data, error } = await supabase
        .from('topic')
        .insert([topicData])
        .select()
      
      if (error) throw error
      
      if (data && data[0]) {
        const newTopic = data[0]
        rememberLastOpenedTopic(newTopic.topic_id)
        
        // Create assessment if any assessment information or criteria are selected
        const hasAssessmentData = Boolean(
          wizardAssessment.assessment_nama?.trim() ||
          (wizardAssessment.selected_criteria && wizardAssessment.selected_criteria.length > 0) ||
          wizardAssessment.assessment_task_specific_description?.trim() ||
          wizardAssessment.assessment_instructions?.trim() ||
          wizardAssessment.assessment_conceptual_understanding?.trim() ||
          (wizardAssessment.assessment_tsc && Object.keys(wizardAssessment.assessment_tsc).length > 0)
        )

        if (topicData.topic_subject_id && topicData.topic_kelas_id && hasAssessmentData) {
          const { data: dkData } = await supabase
            .from('detail_kelas')
            .select('detail_kelas_id')
            .eq('detail_kelas_subject_id', topicData.topic_subject_id)
            .eq('detail_kelas_kelas_id', topicData.topic_kelas_id)
            .maybeSingle()
          
          const rawAssessmentName = wizardAssessment.assessment_nama?.trim() ||
            (newTopic.topic_urutan ? `Unit ${newTopic.topic_urutan} Summative Assessment` : '') ||
            newTopic.topic_nama?.trim() ||
            topicData.topic_nama?.trim() ||
            'Summative Assessment'
          const resolvedAssessmentName = rawAssessmentName.substring(0, 100)
          const finalUserId = currentUserId || 1
          
          const assessmentData = {
            assessment_nama: resolvedAssessmentName,
            assessment_tanggal: wizardAssessment.assessment_tanggal || null,
            assessment_keterangan: wizardAssessment.assessment_keterangan || null,
            assessment_conceptual_understanding: wizardAssessment.assessment_conceptual_understanding || null,
            assessment_task_specific_description: wizardAssessment.assessment_task_specific_description || null,
            assessment_instructions: wizardAssessment.assessment_instructions || null,
            assessment_tsc: wizardAssessment.assessment_tsc || {},
            assessment_detail_kelas_id: dkData?.detail_kelas_id || null,
            assessment_topic_id: newTopic.topic_id,
            assessment_semester: cleanInt(wizardAssessment.assessment_semester) || (cleanInt(newTopic.topic_urutan || topicData.topic_urutan) > 2 ? 2 : 1),
            assessment_status: 1,
            assessment_user_id: finalUserId
          }
          
          const { data: assessmentResult, error: assessmentError } = await supabase
            .from('assessment')
            .insert([assessmentData])
            .select()
          
          if (!assessmentError && assessmentResult && assessmentResult[0] && wizardAssessment.selected_criteria?.length > 0) {
            const assessmentId = assessmentResult[0].assessment_id
            const criteriaRecords = wizardAssessment.selected_criteria.map(criterionId => ({
              assessment_id: assessmentId,
              criterion_id: criterionId
            }))
            
            await supabase
              .from('assessment_criteria')
              .insert(criteriaRecords)
          }
        }
        
        // Refresh topics list from server to ensure consistency
        const subjectIds = subjects.map(s => s.subject_id)
        if (subjectIds.length > 0) {
          await fetchTopics(subjectIds)
        }
        
        // Reset wizard assessment state
        setWizardAssessment({
          assessment_nama: '',
          assessment_tanggal: '',
          assessment_keterangan: '',
          assessment_semester: '',
          assessment_relationship: '',
          assessment_conceptual_understanding: '',
          assessment_task_specific_description: '',
          assessment_instructions: '',
          selected_criteria: [],
          assessment_tsc: {}
        })
        setWizardStrands([])
        setWizardRubrics([])
        
        // Show success notification
        setSaveNotification(true)
        setTimeout(() => setSaveNotification(false), 2000)
        
        // Close modal
        setModalOpen(false)
        setIsAddMode(false)
      }
    } catch (err) {
      console.error('❌ Error saving new topic:', err)
      alert('Failed to create topic: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  // Update existing topic (edit mode)
  const updateExistingTopic = async (isDraft = false) => {
    console.log('🔍 [UPDATE START] Starting updateExistingTopic, isDraft:', isDraft)
    console.log('🔍 [TOPIC DATA] selectedTopic:', selectedTopic)
    console.log('🔍 [WIZARD ASSESSMENT] wizardAssessment:', wizardAssessment)
    
    if (!selectedTopic.topic_nama?.trim()) {
      alert('Please enter a Unit Title')
      return
    }
    if (!selectedTopic.topic_year) {
      alert('Please select MYP Year')
      return
    }
    if (!selectedTopic.topic_kelas_id) {
      alert('Please select Class before saving')
      return
    }
    if (!selectedTopic.topic_subject_id) {
      alert('Please select Subject before saving')
      return
    }

    setSaving(true)
    try {
      const cleanInt = (val) => (val !== null && val !== undefined && val !== '' && !isNaN(val)) ? parseInt(val) : null

      // Prepare data with proper types
      const topicData = {
        ...selectedTopic,
        topic_status: isDraft ? 'draft' : 'published',
        topic_subject_id: cleanInt(selectedTopic.topic_subject_id),
        topic_kelas_id: cleanInt(selectedTopic.topic_kelas_id),
        topic_year: cleanInt(selectedTopic.topic_year),
        topic_urutan: cleanInt(selectedTopic.topic_urutan),
        topic_duration: cleanInt(selectedTopic.topic_duration),
        topic_hours_per_week: cleanInt(selectedTopic.topic_hours_per_week),
        topic_relationship_summative_assessment_statement_of_inquiry: wizardAssessment.assessment_relationship || null
      }
      delete topicData.topic_keterangan
      delete topicData.topic_learning_process
      delete topicData.topic_reflection_during
      delete topicData.topic_weekly_reflections
      
      console.log('🔍 [TOPIC UPDATE] Updating topic with data:', topicData)
      
      let { error } = await supabase
        .from('topic')
        .update(topicData)
        .eq('topic_id', selectedTopic.topic_id)
      
      if (error) {
        console.error('❌ [TOPIC ERROR] Failed to update topic:', error)
        throw error
      }
      
      console.log('✅ [TOPIC SUCCESS] Topic updated successfully')
      
      // Update assessment including TSC
      console.log('🔍 [ASSESSMENT SEARCH] Looking for assessment with topic_id:', selectedTopic.topic_id)
      
      const { data: existingAssessment, error: assessmentSearchError } = await supabase
        .from('assessment')
        .select('assessment_id, assessment_nama')
        .eq('assessment_topic_id', selectedTopic.topic_id)
        .maybeSingle()
      
      if (assessmentSearchError) {
        console.warn('⚠️ [ASSESSMENT SEARCH WARN]:', assessmentSearchError.message)
      }
      
      const rawAssessmentName = wizardAssessment.assessment_nama?.trim() ||
        existingAssessment?.assessment_nama ||
        (selectedTopic.topic_urutan ? `Unit ${selectedTopic.topic_urutan} Summative Assessment` : '') ||
        selectedTopic.topic_nama?.trim() ||
        'Summative Assessment'
      const resolvedAssessmentName = rawAssessmentName.substring(0, 100)

      if (existingAssessment) {
        console.log('✅ [ASSESSMENT FOUND] assessment_id:', existingAssessment.assessment_id)
        console.log('🔍 [ASSESSMENT DATA] Will update with:', {
          assessment_nama: resolvedAssessmentName,
          assessment_semester: wizardAssessment.assessment_semester,
          assessment_relationship: wizardAssessment.assessment_relationship,
          assessment_conceptual_understanding: wizardAssessment.assessment_conceptual_understanding?.substring(0, 50) + '...',
          assessment_task_specific_description: wizardAssessment.assessment_task_specific_description?.substring(0, 50) + '...',
          assessment_instructions: wizardAssessment.assessment_instructions?.substring(0, 50) + '...',
          selected_criteria: wizardAssessment.selected_criteria,
          assessment_tsc: wizardAssessment.assessment_tsc
        })
        
        const assessmentUpdatePayload = {
          assessment_nama: resolvedAssessmentName,
          assessment_tanggal: wizardAssessment.assessment_tanggal || null,
          assessment_semester: wizardAssessment.assessment_semester ? parseInt(wizardAssessment.assessment_semester) : (cleanInt(selectedTopic.topic_urutan) > 2 ? 2 : 1),
          assessment_conceptual_understanding: wizardAssessment.assessment_conceptual_understanding || null,
          assessment_task_specific_description: wizardAssessment.assessment_task_specific_description || null,
          assessment_instructions: wizardAssessment.assessment_instructions || null,
          assessment_tsc: wizardAssessment.assessment_tsc || {}
        }
        
        console.log('🔍 [ASSESSMENT PAYLOAD] Full payload:', assessmentUpdatePayload)
        
        const { error: assessmentError } = await supabase
          .from('assessment')
          .update(assessmentUpdatePayload)
          .eq('assessment_id', existingAssessment.assessment_id)
        
        if (assessmentError) {
          console.error('❌ [ASSESSMENT UPDATE ERROR]:', assessmentError)
          console.error('❌ [ERROR DETAILS] Message:', assessmentError.message)
          console.error('❌ [ERROR DETAILS] Code:', assessmentError.code)
          console.error('❌ [ERROR DETAILS] Details:', assessmentError.details)
          throw assessmentError
        } else {
          console.log('✅ [ASSESSMENT SUCCESS] Assessment updated successfully')
        }
        
        // Update assessment_criteria junction table
        console.log('🔍 [CRITERIA UPDATE] Deleting old criteria for assessment_id:', existingAssessment.assessment_id)
        
        const { error: deleteCriteriaError } = await supabase
          .from('assessment_criteria')
          .delete()
          .eq('assessment_id', existingAssessment.assessment_id)
        
        if (deleteCriteriaError) {
          console.error('❌ [CRITERIA DELETE ERROR]:', deleteCriteriaError)
        } else {
          console.log('✅ [CRITERIA DELETE] Old criteria deleted')
        }
        
        // Then insert new criteria
        if (wizardAssessment.selected_criteria && wizardAssessment.selected_criteria.length > 0) {
          const criteriaRecords = wizardAssessment.selected_criteria.map(criterionId => ({
            assessment_id: existingAssessment.assessment_id,
            criterion_id: criterionId
          }))
          
          console.log('🔍 [CRITERIA INSERT] Inserting new criteria:', criteriaRecords)
          
          const { error: insertCriteriaError } = await supabase
            .from('assessment_criteria')
            .insert(criteriaRecords)
          
          if (insertCriteriaError) {
            console.error('❌ [CRITERIA INSERT ERROR]:', insertCriteriaError)
            console.error('❌ [ERROR DETAILS] Message:', insertCriteriaError.message)
            console.error('❌ [ERROR DETAILS] Code:', insertCriteriaError.code)
          } else {
            console.log('✅ [CRITERIA SUCCESS] Assessment criteria updated successfully')
          }
        } else {
          console.warn('⚠️ [CRITERIA EMPTY] No criteria selected to insert')
        }
      } else {
        // No assessment exists yet. Check if assessment should be created.
        const shouldCreateAssessment = selectedTopic.topic_subject_id && selectedTopic.topic_kelas_id && Boolean(
          wizardAssessment.assessment_nama?.trim() ||
          (wizardAssessment.selected_criteria && wizardAssessment.selected_criteria.length > 0) ||
          wizardAssessment.assessment_task_specific_description?.trim() ||
          wizardAssessment.assessment_instructions?.trim() ||
          wizardAssessment.assessment_conceptual_understanding?.trim() ||
          (wizardAssessment.assessment_tsc && Object.keys(wizardAssessment.assessment_tsc).length > 0)
        )

        if (shouldCreateAssessment) {
          console.log('🆕 [CREATE ASSESSMENT] No existing assessment, checking detail_kelas')
          
          const { data: dkData } = await supabase
            .from('detail_kelas')
            .select('detail_kelas_id')
            .eq('detail_kelas_subject_id', selectedTopic.topic_subject_id)
            .eq('detail_kelas_kelas_id', selectedTopic.topic_kelas_id)
            .maybeSingle()
          
          const finalUserId = currentUserId || selectedTopic.topic_user_id || 1

          // Create new assessment
          const assessmentInsertPayload = {
            assessment_nama: resolvedAssessmentName,
            assessment_tanggal: wizardAssessment.assessment_tanggal || null,
            assessment_keterangan: wizardAssessment.assessment_keterangan || null,
            assessment_conceptual_understanding: wizardAssessment.assessment_conceptual_understanding || null,
            assessment_task_specific_description: wizardAssessment.assessment_task_specific_description || null,
            assessment_instructions: wizardAssessment.assessment_instructions || null,
            assessment_tsc: wizardAssessment.assessment_tsc || {},
            assessment_detail_kelas_id: dkData?.detail_kelas_id || null,
            assessment_topic_id: selectedTopic.topic_id,
            assessment_semester: wizardAssessment.assessment_semester ? parseInt(wizardAssessment.assessment_semester) : (cleanInt(selectedTopic.topic_urutan) > 2 ? 2 : 1),
            assessment_status: 1, // Auto-approved
            assessment_user_id: finalUserId
          }
          
          console.log('🔍 [CREATE PAYLOAD] Assessment insert payload:', assessmentInsertPayload)
          
          const { data: newAssessment, error: createError } = await supabase
            .from('assessment')
            .insert([assessmentInsertPayload])
            .select()
          
          if (createError) {
            console.error('❌ [CREATE ERROR]:', createError)
            throw createError
          }
          
          console.log('✅ [ASSESSMENT CREATED] New assessment:', newAssessment)
          
          // Insert assessment_criteria
          if (newAssessment && newAssessment[0] && wizardAssessment.selected_criteria && wizardAssessment.selected_criteria.length > 0) {
            const criteriaRecords = wizardAssessment.selected_criteria.map(criterionId => ({
              assessment_id: newAssessment[0].assessment_id,
              criterion_id: criterionId
            }))
            
            console.log('🔍 [CRITERIA INSERT NEW] Inserting criteria for new assessment:', criteriaRecords)
            
            const { error: criteriaInsertError } = await supabase
              .from('assessment_criteria')
              .insert(criteriaRecords)
            
            if (criteriaInsertError) {
              console.error('❌ [CRITERIA INSERT ERROR]:', criteriaInsertError)
            } else {
              console.log('✅ [CRITERIA SUCCESS] Criteria inserted for new assessment')
            }
          }
        }
      }
      
      console.log('🔍 [REFRESH] Refreshing topics list')
      
      // Refresh topics list - get subject IDs from current subjects state
      const subjectIds = subjects.map(s => s.subject_id)
      if (subjectIds.length > 0) {
        await fetchTopics(subjectIds)
      }
      
      console.log('✅ [COMPLETE] Update completed successfully')
      
      setSaveNotification(true)
      setTimeout(() => setSaveNotification(false), 2000)
      
      // Close modal
      setModalOpen(false)
      setIsAddMode(false)
      setCurrentStep(0)
    } catch (err) {
      console.error('❌ [FATAL ERROR] Error updating topic:', err)
      console.error('❌ [ERROR STACK]:', err.stack)
      alert('Failed to update topic: ' + err.message)
    } finally {
      setSaving(false)
      console.log('🔍 [CLEANUP] Save state reset')
    }
  }

  // Fetch assessment for a topic (edit mode)
  const fetchTopicAssessment = async (topicId, subjectId) => {
    try {
      setTopicAssessment(null)
      setTopicAssessmentCriteria([])
      setEditingAssessmentInTopic(false)
      
      // Fetch criteria for this subject
      if (subjectId) {
        const { data: criteriaData } = await supabase
          .from('criteria')
          .select('criterion_id, code, name')
          .eq('subject_id', subjectId)
          .order('code')
        
        setWizardCriteria(criteriaData || [])
      }
      
      // Fetch assessment linked to this topic
      const { data: assessmentData, error } = await supabase
        .from('assessment')
        .select(`
          assessment_id,
          assessment_nama,
          assessment_tanggal,
          assessment_keterangan,
          assessment_semester,
          assessment_status,
          assessment_tsc,
          assessment_criteria (criterion_id)
        `)
        .eq('assessment_topic_id', topicId)
        .single()
      
      if (error && error.code !== 'PGRST116') {
        console.error('Error fetching topic assessment:', error)
        return
      }
      
      if (assessmentData) {
        setTopicAssessment({
          ...assessmentData,
          selected_criteria: assessmentData.assessment_criteria?.map(c => c.criterion_id) || [],
          assessment_tsc: assessmentData.assessment_tsc || {}
        })
        setTopicAssessmentCriteria(assessmentData.assessment_criteria?.map(c => c.criterion_id) || [])
        
        // Also sync to wizardAssessment for Step 8 TSC editing
        setWizardAssessment(prev => ({
          ...prev,
          assessment_nama: assessmentData.assessment_nama || '',
          assessment_tanggal: assessmentData.assessment_tanggal || '',
          assessment_keterangan: assessmentData.assessment_keterangan || '',
          assessment_semester: assessmentData.assessment_semester?.toString() || '',
          selected_criteria: assessmentData.assessment_criteria?.map(c => c.criterion_id) || [],
          assessment_tsc: assessmentData.assessment_tsc || {}
        }))
      } else {
        // No assessment yet, set up empty state for creating one
        setTopicAssessment({
          assessment_id: null,
          assessment_nama: '',
          assessment_tanggal: '',
          assessment_keterangan: '',
          assessment_semester: '',
          assessment_status: 1, // Auto-approved
          selected_criteria: []
        })
      }
    } catch (err) {
      console.error('Error fetching topic assessment:', err)
    }
  }

  // Generate PDF for a topic
  const handleGeneratePDF = async (topic, event) => {
    if (event) event.stopPropagation()
    await generateUnitPlannerPDF(topic, {
      currentUserId,
      onSuccess: () => { setSaveNotification(true); setTimeout(() => setSaveNotification(false), 2000) },
      onError: (err) => alert(`Failed to generate PDF: ${err.message}`)
    })
  }

  // Generate Assessment PDF from wizard
  const handleGenerateAssessmentPDF = async (teacherName = null) => {
    await generateAssessmentPDFFromWizard({
      selectedTopic,
      wizardAssessment,
      wizardCriteria,
      subjectMap,
      kelasNameMap,
      currentUserId,
      teacherName: typeof teacherName === 'string' ? teacherName : null,
      onSuccess: () => { setSaveNotification(true); setTimeout(() => setSaveNotification(false), 2000) },
      onError: (err) => alert(`Failed to generate Assessment PDF: ${err.message}`)
    })
  }

  // Export Assessment to Word from wizard
  const handleExportAssessmentWord = async (teacherName = null) => {
    await exportAssessmentWordFromWizard({
      selectedTopic,
      wizardAssessment,
      wizardCriteria,
      subjectMap,
      kelasNameMap,
      currentUserId,
      teacherName: typeof teacherName === 'string' ? teacherName : null,
      onSuccess: () => { setSaveNotification(true); setTimeout(() => setSaveNotification(false), 2000) },
      onError: (err) => alert(`Failed to export Assessment to Word: ${err.message}`)
    })
  }

  // Generate Assessment PDF from card
  const handleGenerateAssessmentPDFFromCard = async (topic, event) => {
    if (event) event.stopPropagation()
    await generateAssessmentPDFFromCard(topic, {
      subjectMap,
      kelasNameMap,
      currentUserId,
      onSuccess: () => { setSaveNotification(true); setTimeout(() => setSaveNotification(false), 2000) },
      onError: (err) => alert(`Failed to generate Assessment PDF: ${err.message}`)
    })
  }

  // Export Assessment to Word from card
  const handleExportAssessmentWordFromCard = async (topic, event) => {
    if (event) event.stopPropagation()
    await exportAssessmentWordFromCard(topic, {
      subjectMap,
      kelasNameMap,
      currentUserId,
      onSuccess: () => { setSaveNotification(true); setTimeout(() => setSaveNotification(false), 2000) },
      onError: (err) => alert(`Failed to export Word document: ${err.message}`)
    })
  }

  // Save/update assessment for topic (edit mode)
  const saveTopicAssessment = async () => {
    if (!topicAssessment) return
    
    // Validate
    if (!topicAssessment.assessment_nama?.trim()) {
      alert('Please enter assessment name')
      return
    }
    // Date is now optional - allow saving without date as draft
    if (!topicAssessment.assessment_semester) {
      alert('Please select semester')
      return
    }
    if (!topicAssessment.selected_criteria || topicAssessment.selected_criteria.length === 0) {
      alert('Please select at least one criteria')
      return
    }
    
    setSavingTopicAssessment(true)
    try {
      // Find detail_kelas_id
      const { data: dkData, error: dkError } = await supabase
        .from('detail_kelas')
        .select('detail_kelas_id')
        .eq('detail_kelas_subject_id', selectedTopic.topic_subject_id)
        .eq('detail_kelas_kelas_id', selectedTopic.topic_kelas_id)
        .single()
      
      if (dkError) throw new Error('Could not find class-subject mapping')
      
      // Fetch original data if updating (to detect date changes)
      let originalDate = null
      if (topicAssessment.assessment_id) {
        const { data: originalData } = await supabase
          .from('assessment')
          .select('assessment_tanggal')
          .eq('assessment_id', topicAssessment.assessment_id)
          .single()
        originalDate = originalData?.assessment_tanggal
      }
      
      // TEMP: bypass approval — always set status to 1 (approved) directly
      // Original status logic commented out below:
      // const hasDate = topicAssessment.assessment_tanggal && topicAssessment.assessment_tanggal.trim() !== ''
      // const wasApproved = topicAssessment.assessment_status === 1
      // const dateChanged = originalDate !== topicAssessment.assessment_tanggal
      // let newStatus
      // let shouldNotify = false
      // if (!hasDate) { newStatus = null }
      // else if (wasApproved && dateChanged) { newStatus = 0; shouldNotify = true }
      // else if ((topicAssessment.assessment_status === null || topicAssessment.assessment_status === undefined) && hasDate) { newStatus = 0; shouldNotify = true }
      // else if (hasDate && !originalDate) { newStatus = 0; shouldNotify = true }
      // else { newStatus = topicAssessment.assessment_status }
      const hasDate = topicAssessment.assessment_tanggal && topicAssessment.assessment_tanggal.trim() !== ''
      let newStatus = 1 // TEMP: auto-approved
      let shouldNotify = false
      
      const assessmentPayload = {
        assessment_nama: topicAssessment.assessment_nama,
        assessment_tanggal: topicAssessment.assessment_tanggal || null,
        assessment_keterangan: topicAssessment.assessment_keterangan || null,
        assessment_semester: parseInt(topicAssessment.assessment_semester),
        assessment_detail_kelas_id: dkData.detail_kelas_id,
        assessment_topic_id: selectedTopic.topic_id,
        assessment_status: newStatus,
        assessment_user_id: currentUserId,
        assessment_tsc: topicAssessment.assessment_tsc || {},
        assessment_conceptual_understanding: topicAssessment.assessment_conceptual_understanding || null,
        assessment_task_specific_description: topicAssessment.assessment_task_specific_description || null,
        assessment_instructions: topicAssessment.assessment_instructions || null
      }
      
      let assessmentId = topicAssessment.assessment_id
      
      if (assessmentId) {
        // Update existing
        const { error: updateError } = await supabase
          .from('assessment')
          .update(assessmentPayload)
          .eq('assessment_id', assessmentId)
        
        if (updateError) throw updateError
      } else {
        // Insert new
        const { data: insertData, error: insertError } = await supabase
          .from('assessment')
          .insert([assessmentPayload])
          .select()
        
        if (insertError) throw insertError
        assessmentId = insertData[0].assessment_id
      }
      
      // Update criteria junction
      // First delete existing
      await supabase
        .from('assessment_criteria')
        .delete()
        .eq('assessment_id', assessmentId)
      
      // Insert new criteria
      const criteriaRecords = topicAssessment.selected_criteria.map(criterionId => ({
        assessment_id: assessmentId,
        criterion_id: criterionId
      }))
      
      if (criteriaRecords.length > 0) {
        const { error: criteriaError } = await supabase
          .from('assessment_criteria')
          .insert(criteriaRecords)
        
        if (criteriaError) console.error('Error inserting criteria:', criteriaError)
      }
      
      // Update local state
      setTopicAssessment(prev => ({ ...prev, assessment_id: assessmentId, assessment_status: newStatus }))
      setEditingAssessmentInTopic(false)
      
      // TEMP: approval notifications disabled (bypass approval flow)
      // if (shouldNotify) {
      //   notifyVicePrincipal(assessmentId)
      // }
      
      // Show success
      setSaveNotification(true)
      setTimeout(() => setSaveNotification(false), 2000)
      
    } catch (err) {
      console.error('Error saving topic assessment:', err)
      alert('Failed to save assessment: ' + err.message)
    } finally {
      setSavingTopicAssessment(false)
    }
  }

  // Create subject map for display
  const subjectMap = new Map(subjects.map(s => [s.subject_id, s.subject_name]))
  
  // Helper function to extract grade from kelas name
  const gradeOf = (kelasId) => {
    if (!kelasId) return 9999
    const name = kelasNameMap.get(kelasId)
    if (!name || typeof name !== 'string') return 9999
    const m = name.match(/(\d{1,2})/)
    return m ? parseInt(m[1], 10) : 9999
  }
  
  // Deduplicated and strictly year-filtered kelas list for Planning Overview dropdown
  const overviewFilterKelasOptions = useMemo(() => {
    const source = isAdmin ? (allKelasRaw || []) : (allowedKelasRaw || [])
    const list = (source || []).filter(k => !filters.year || String(k.kelas_year_id) === String(filters.year))
    const seen = new Set()
    return list.filter(k => {
      if (seen.has(k.kelas_id)) return false
      seen.add(k.kelas_id)
      return true
    }).sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
  }, [isAdmin, allowedKelasRaw, allKelasRaw, filters.year])

  // Deduplicated and strictly year-filtered kelas list for Weekly Plan dropdown
  const wpFilterKelasOptions = useMemo(() => {
    const source = isAdmin ? (allKelasRaw || []) : (allowedKelasRaw || [])
    const list = (source || []).filter(k => !wpYear || String(k.kelas_year_id) === String(wpYear))
    const seen = new Set()
    return list.filter(k => {
      if (seen.has(k.kelas_id)) return false
      seen.add(k.kelas_id)
      return true
    }).sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
  }, [isAdmin, allowedKelasRaw, allKelasRaw, wpYear])

  // Deduplicated and strictly year-filtered kelas list for Wizard
  const wizardKelasOptions = useMemo(() => {
    const source = isAdmin ? (allKelasRaw || []) : (allowedKelasRaw || [])
    const list = wizardYear ? (source || []).filter(k => String(k.kelas_year_id) === String(wizardYear)) : (source || [])
    const seen = new Set()
    return list.filter(k => {
      if (seen.has(k.kelas_id)) return false
      seen.add(k.kelas_id)
      return true
    }).sort((a, b) => (a.kelas_nama || '').localeCompare(b.kelas_nama || '', undefined, { numeric: true, sensitivity: 'base' }))
  }, [isAdmin, allowedKelasRaw, allKelasRaw, wizardYear])

  // Filter and sort topics
  const kelasIdsForYear = filters.year
    ? new Set(allKelasRaw.filter(k => String(k.kelas_year_id) === String(filters.year)).map(k => k.kelas_id))
    : null

  const allowedKelasIdSet = useMemo(() => {
    if (isAdmin) return null
    return new Set((allowedKelasRaw || []).map(k => k.kelas_id))
  }, [isAdmin, allowedKelasRaw])

  const filteredTopics = topics
    .filter(topic => {
      const matchYear    = !kelasIdsForYear || kelasIdsForYear.has(topic.topic_kelas_id)
      const matchSubject = !filters.subject || topic.topic_subject_id === parseInt(filters.subject)
      const matchKelas   = !filters.kelas   || topic.topic_kelas_id   === parseInt(filters.kelas)
      const matchAllowed = !allowedKelasIdSet || !topic.topic_kelas_id || allowedKelasIdSet.has(topic.topic_kelas_id)
      const matchSearch  = !filters.search  ||
        topic.topic_nama?.toLowerCase().includes(filters.search.toLowerCase()) ||
        subjectMap.get(topic.topic_subject_id)?.toLowerCase().includes(filters.search.toLowerCase())
      return matchYear && matchSubject && matchKelas && matchAllowed && matchSearch
    })
    .sort((a, b) => {
      // First: sort by grade
      const gradeA = gradeOf(a.topic_kelas_id)
      const gradeB = gradeOf(b.topic_kelas_id)
      if (gradeA !== gradeB) return gradeA - gradeB
      
      // Second: sort by kelas name
      const nameA = kelasNameMap.get(a.topic_kelas_id) || ''
      const nameB = kelasNameMap.get(b.topic_kelas_id) || ''
      const nameCompare = nameA.localeCompare(nameB)
      if (nameCompare !== 0) return nameCompare
      
      // Third: sort by topic_urutan
      const urutanA = a.topic_urutan != null ? a.topic_urutan : 9999
      const urutanB = b.topic_urutan != null ? b.topic_urutan : 9999
      return urutanA - urutanB
    })

  // Group topics by class/grade for clear section dividers when All Classes is selected
  const groupedFilteredTopics = useMemo(() => {
    if (filters.kelas) {
      const kId = parseInt(filters.kelas)
      const kName = kelasNameMap.get(kId) || 'Selected Class'
      return [{
        kelasId: kId,
        kelasName: kName,
        topics: filteredTopics
      }]
    }

    const groupsMap = new Map()
    filteredTopics.forEach(topic => {
      const kId = topic.topic_kelas_id || 0
      if (!groupsMap.has(kId)) {
        const kName = kelasNameMap.get(topic.topic_kelas_id) || (topic.topic_year ? `MYP Year ${topic.topic_year}` : 'Unassigned Class')
        groupsMap.set(kId, {
          kelasId: kId,
          kelasName: kName,
          topics: []
        })
      }
      groupsMap.get(kId).topics.push(topic)
    })

    const groups = Array.from(groupsMap.values())
    groups.sort((a, b) => {
      const gradeA = gradeOf(a.kelasId)
      const gradeB = gradeOf(b.kelasId)
      if (gradeA !== gradeB) return gradeA - gradeB
      return a.kelasName.localeCompare(b.kelasName, undefined, { numeric: true, sensitivity: 'base' })
    })

    return groups
  }, [filteredTopics, filters.kelas, kelasNameMap])

  // Filter and sort assessments (same logic as topics)
  const filteredAssessments = assessments
    .filter(assessment => {
      const matchYear = !assessmentFilters.year || String(assessment.kelas_year_id) === String(assessmentFilters.year)
      const matchSubject = !assessmentFilters.subject || assessment.subject_id === parseInt(assessmentFilters.subject)
      const matchKelas = !assessmentFilters.kelas || assessment.kelas_id === parseInt(assessmentFilters.kelas)
      const matchStatus = !assessmentFilters.status || assessment.assessment_status.toString() === assessmentFilters.status
      const matchSearch = !assessmentFilters.search || 
        assessment.assessment_nama?.toLowerCase().includes(assessmentFilters.search.toLowerCase()) ||
        assessment.teacher_name?.toLowerCase().includes(assessmentFilters.search.toLowerCase())
      const matchNoCriteria = !assessmentFilters.noCriteria || !assessment.criteria || assessment.criteria.length === 0
      return matchYear && matchSubject && matchKelas && matchStatus && matchSearch && matchNoCriteria
    })
    .sort((a, b) => {
      // First: sort by grade (extract from kelas_nama)
      const gradeA = gradeOf(a.kelas_id)
      const gradeB = gradeOf(b.kelas_id)
      if (gradeA !== gradeB) return gradeA - gradeB
      
      // Second: sort by kelas name
      const nameA = a.kelas_nama || ''
      const nameB = b.kelas_nama || ''
      const nameCompare = nameA.localeCompare(nameB)
      if (nameCompare !== 0) return nameCompare
      
      // Third: sort by topic_urutan
      const urutanA = a.topic_urutan || 999
      const urutanB = b.topic_urutan || 999
      if (urutanA !== urutanB) return urutanA - urutanB
      
      // Fourth: sort by assessment date (most recent first)
      const dateA = new Date(a.assessment_tanggal || 0)
      const dateB = new Date(b.assessment_tanggal || 0)
      return dateB - dateA
    })

  // Status badge helper for assessments
  const getAssessmentStatusBadge = (status) => {
    switch (status) {
      case 0:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded font-mono text-[9px] font-bold uppercase bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
            Pending
          </span>
        )
      case 3:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded font-mono text-[9px] font-bold uppercase bg-[#E1F3FE] text-[#1F6C9F] border border-[#BDE3FC]">
            Principal Review
          </span>
        )
      case 1:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded font-mono text-[9px] font-bold uppercase bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
            Approved ✓
          </span>
        )
      case 2:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded font-mono text-[9px] font-bold uppercase bg-[#FDEBEC] text-[#D44C47] border border-[#F7C5C4]">
            Revision
          </span>
        )
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded font-mono text-[9px] font-bold uppercase" style={{ background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}>
            Draft
          </span>
        )
    }
  }

  const handleTopicOpen = async (topic) => {
    if (topic?.topic_id) {
      rememberLastOpenedTopic(topic.topic_id)
    }
    resetAiState()
    setWizardStrands([])
    setWizardRubrics([])
    if (topic.topic_subject_id) {
      fetchCriteriaForSubject(topic.topic_subject_id)
    }
    setSelectedTopic({
      ...topic,
      topic_atl: topic.topic_atl || '',
      topic_learning_process: topic.topic_learning_process || '',
      topic_weekly_reflections: ''
    })
    setModalOpen(true)
    setIsAddMode(false)
    setCurrentStep(0)
    // Derive academic year from the topic's kelas so the Tahun Ajaran dropdown
    // is pre-selected and the Kelas dropdown is enabled when editing.
    const kelasEntry = (allKelasRaw || []).find(k => String(k.kelas_id) === String(topic.topic_kelas_id))
    const derivedYear = kelasEntry?.kelas_year_id ? String(kelasEntry.kelas_year_id) : ''
    setWizardYear(derivedYear)
    // Use allowedKelasRaw for edit mode if non-admin, allKelasRaw if admin
    const sourceKelas = isAdmin ? (allKelasRaw || []) : (allowedKelasRaw || [])
    setAllKelas(derivedYear ? sourceKelas.filter(k => String(k.kelas_year_id) === derivedYear) : sourceKelas)
    // Load subjects allowed for the topic's specific kelas
    if (topic.topic_kelas_id) {
      fetchSubjectsForKelas(topic.topic_kelas_id)
    } else {
      setSubjectsForSelectedKelas([])
    }

    // Always derive Learning Process & Weekly Reflections live from topic_weekly_plan (with race-condition guard)
    if (topic.topic_id) {
      supabase
        .from('topic_weekly_plan')
        .select('*')
        .eq('topic_id', topic.topic_id)
        .order('week_number', { ascending: true })
        .order('id', { ascending: true })
        .then(({ data: wpData, error: wpErr }) => {
          if (!wpErr && wpData && wpData.length > 0) {
            const formattedLearning = formatWeeklyPlansToLearningProcess(wpData)
            const formattedReflections = formatWeeklyPlansToDuringReflection(wpData)
            const liveMaxWeek = wpData.reduce((mx, r) => Math.max(mx, Number(r.week_number) || 0), 0)
            setSelectedTopic(prev => {
              if (!prev || prev.topic_id !== topic.topic_id) return prev
              return {
                ...prev,
                topic_duration: liveMaxWeek > 0 ? liveMaxWeek : prev.topic_duration,
                topic_weekly_reflections: formattedReflections || '',
                topic_learning_process: formattedLearning || '',
              }
            })
          }
        })
        .catch(err => console.error('Error auto-populating from weekly plans:', err))
    }
    await fetchTopicAssessment(topic.topic_id, topic.topic_subject_id)
    const { data: assessmentData, error: assessmentLoadError } = await supabase
      .from('assessment')
      .select(`
        assessment_id,
        assessment_nama,
        assessment_tanggal,
        assessment_keterangan,
        assessment_semester,
        assessment_conceptual_understanding,
        assessment_task_specific_description,
        assessment_instructions,
        assessment_tsc,
        assessment_criteria (criterion_id)
      `)
      .eq('assessment_topic_id', topic.topic_id)
      .maybeSingle()
    if (assessmentLoadError) {
      console.error('❌ [FETCH ERROR] Error loading assessment:', assessmentLoadError)
    }
    if (assessmentData) {
      const criteriaIds = assessmentData.assessment_criteria?.map(ac => ac.criterion_id) || []
      setWizardAssessment({
        assessment_nama: assessmentData.assessment_nama || '',
        assessment_tanggal: assessmentData.assessment_tanggal || '',
        assessment_keterangan: assessmentData.assessment_keterangan || '',
        assessment_semester: assessmentData.assessment_semester?.toString() || '',
        assessment_relationship: topic.topic_relationship_summative_assessment_statement_of_inquiry || '',
        assessment_conceptual_understanding: assessmentData.assessment_conceptual_understanding || '',
        assessment_task_specific_description: assessmentData.assessment_task_specific_description || '',
        assessment_instructions: assessmentData.assessment_instructions || '',
        selected_criteria: criteriaIds,
        assessment_tsc: assessmentData.assessment_tsc || {}
      })
      if (criteriaIds.length > 0 && topic.topic_year) {
        fetchStrandsForCriteria(criteriaIds, topic.topic_year)
      }
    } else {
      setWizardAssessment({
        assessment_nama: '',
        assessment_keterangan: '',
        assessment_semester: '',
        assessment_relationship: topic.topic_relationship_summative_assessment_statement_of_inquiry || '',
        assessment_conceptual_understanding: '',
        assessment_task_specific_description: '',
        assessment_instructions: '',
        selected_criteria: [],
        assessment_tsc: {}
      })
    }
    if (topic.topic_subject_id) {
      const { data: criteriaData } = await supabase
        .from('criteria')
        .select('criterion_id, code, name')
        .eq('subject_id', topic.topic_subject_id)
        .order('code')
      setWizardCriteria(criteriaData || [])
    }
  }

  const { theme, isDark } = useTheme()

  const tabs = [
    { id: 'planning', label: t('topicNew.tabs.planning'), icon: faMap },
    { id: 'assessment', label: t('topicNew.tabs.assessment'), icon: faClipboardCheck },
    { id: 'comment', label: t('topicNew.tabs.comment'), icon: faComments },
    ...(isWaliKelas ? [{ id: 'mentor', label: t('topicNew.tabs.mentorComment'), icon: faHouseUser }] : []),
    ...(isWaliKelas ? [{ id: 'attendance', label: t('topicNew.tabs.dailyAttendance') || 'Daily Attendance', icon: faCalendarCheck }] : []),
    { id: 'community_project', label: 'Community Project', icon: faLightbulb },
    { id: 'report', label: t('topicNew.tabs.report'), icon: faChartBar }
  ]

  return (
    <div className="p-3 sm:p-6" style={{ background: theme.pageBg, minHeight: '100%' }}>
      {/* Header */}
      <div className="mb-4 sm:mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.015em' }}>{t('topicNew.title') || 'Unit Management'}</h1>
          <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>{t('topicNew.subtitle') || 'Manage your IB unit planner units'}</p>
        </div>
        <div className="w-full sm:w-auto">
          <button
            onClick={() => setWoDocxModalOpen(true)}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer whitespace-nowrap"
            style={{ background: theme.textPrimary, color: theme.cardBg }}
          >
            <FontAwesomeIcon icon={faFileWord} />
            Weekly Overview
          </button>
        </div>
      </div>

      {/* Tab Navigation (Minimalist Segmented Switcher — horizontal scroll on mobile) */}
      <div className="mb-4 sm:mb-6">
        <nav
          className="flex overflow-x-auto max-w-full sm:inline-flex sm:flex-wrap items-center gap-1 p-1 rounded-md border"
          aria-label="Tabs"
          style={{
            background: theme.cardBg,
            borderColor: theme.border
          }}
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleGuardedAction(() => setActiveTab(tab.id))}
                className={`inline-flex items-center gap-2 px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? ''
                    : 'hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100/80 dark:hover:bg-stone-800/60'
                }`}
                style={{
                  background: isActive ? theme.textPrimary : 'transparent',
                  color: isActive ? theme.cardBg : theme.textSecondary,
                  borderRadius: '4px'
                }}
              >
                <FontAwesomeIcon icon={tab.icon} className="text-xs" />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </nav>
      </div>

      {/* Tab Content */}
      <div style={{ background: theme.cardBg, border: `1px solid ${theme.border}`, borderRadius: '8px', overflow: 'hidden' }}>
        {/* ── PLANNING TAB (MINIMALIST-UI) ──────────────────────────────────────── */}
        {activeTab === 'planning' && (
          <div className="p-3.5 sm:p-6 space-y-4 sm:space-y-5">
            {/* Header */}
            <div className="pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3" style={{ borderColor: theme.border }}>
              <div>
                <p className="text-[11px] font-medium mb-1" style={{ color: theme.textSecondary }}>
                  MYP Portal · {activeSubMenu === 'overview' ? 'Planning Overview' : activeSubMenu === 'weekly-calendar' ? 'Weekly Calendar Schedule' : 'Weekly Teaching Plan'}
                </p>
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.015em' }}>
                  {activeSubMenu === 'overview'
                    ? (t('topicNew.subMenu.planningOverview') || 'Planning Overview')
                    : activeSubMenu === 'weekly-calendar'
                      ? (t('topicNew.subMenu.weeklyCalendar') || 'Weekly Calendar')
                      : (t('topicNew.subMenu.weeklyPlan') || 'Weekly Plan')}
                </h2>
                <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                  {activeSubMenu === 'overview'
                    ? 'Design and manage IB MYP unit planners, statements of inquiry, and criteria.'
                    : activeSubMenu === 'weekly-calendar'
                      ? 'Click any scheduled class on your weekly timetable to add or edit lesson plans.'
                      : 'Plan weekly objectives, teaching activities, and session resources per unit.'}
                </p>
              </div>

              {/* Segmented SubMenu Switcher */}
              <div className="flex items-center gap-1 p-1 rounded border w-full sm:w-auto self-start sm:self-auto overflow-x-auto" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '6px' }}>
                {[
                  { id: 'overview', label: t('topicNew.subMenu.overview') || 'Overview', icon: faClipboardList },
                  { id: 'weekly-plan', label: t('topicNew.subMenu.weeklyPlan') || 'Weekly Plan', icon: faCalendar },
                  { id: 'weekly-calendar', label: t('topicNew.subMenu.weeklyCalendar') || 'Weekly Calendar', icon: faCalendarCheck }
                ].map((item) => {
                  const isActive = activeSubMenu === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (activeSubMenu === 'weekly-plan' && item.id !== 'weekly-plan') {
                          handleGuardedAction(() => setActiveSubMenu(item.id))
                        } else {
                          setActiveSubMenu(item.id)
                        }
                      }}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 sm:py-1 text-xs font-semibold rounded transition-all cursor-pointer whitespace-nowrap"
                      style={{
                        background: isActive ? theme.textPrimary : 'transparent',
                        color: isActive ? theme.cardBg : theme.textSecondary,
                        borderRadius: '4px'
                      }}
                    >
                      <FontAwesomeIcon icon={item.icon} className="text-[11px]" />
                      <span>{item.label}</span>
                      {item.id === 'weekly-plan' && isWeeklyPlanDirty && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" title="Unsaved changes" />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* SubMenu 1: Overview */}
            {activeSubMenu === 'overview' && (
              <div className="space-y-4">
                {/* Bento Filter Card */}
                <div className="p-3.5 rounded border space-y-3" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {/* 1. Academic Year */}
                    <div>
                      <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                        1. {t('topicNew.filters.year') || 'Academic Year'}
                      </label>
                      <select
                        value={filters.year}
                        onChange={(e) => {
                          const yr = e.target.value
                          setFilters({ ...filters, year: yr, kelas: '', subject: '' })
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                        style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                      >
                        <option value="">{t('topicNew.weeklyPlanTab.allYears') || 'All Years'}</option>
                        {yearOptions.map(y => (
                          <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
                        ))}
                      </select>
                    </div>

                    {/* 2. Class */}
                    <div>
                      <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                        2. {t('topicNew.filters.class') || 'Class'}
                      </label>
                      <select
                        value={filters.kelas}
                        onChange={(e) => setFilters({ ...filters, kelas: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                        style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                      >
                        <option value="">{t('topicNew.filters.allClasses') || 'All Classes'}</option>
                        {overviewFilterKelasOptions.map(k => (
                          <option key={k.kelas_id} value={k.kelas_id}>
                            {k.kelas_nama}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* 3. Subject */}
                    <div>
                      <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                        3. {t('topicNew.filters.subject') || 'Subject'}
                      </label>
                      <select
                        value={filters.subject}
                        onChange={(e) => setFilters({ ...filters, subject: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                        style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                      >
                        <option value="">{t('topicNew.filters.allSubjects') || 'All Subjects'}</option>
                        {subjects.map(s => (
                          <option key={s.subject_id} value={s.subject_id}>
                            {s.subject_name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* 4. Search */}
                    <div>
                      <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                        4. {t('topicNew.filters.search') || 'Search'}
                      </label>
                      <input
                        type="text"
                        value={filters.search}
                        onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                        placeholder="Search unit name or topic..."
                        className="w-full px-2.5 py-1.5 text-xs rounded border outline-none"
                        style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                      />
                    </div>
                  </div>

                  {/* Sub-bar: Count & View Switcher */}
                  <div className="pt-2 border-t flex items-center justify-between gap-2" style={{ borderColor: theme.border }}>
                    <span className="text-[11px] font-bold" style={{ color: theme.textSecondary }}>
                      {filteredTopics.length} unit{filteredTopics.length !== 1 ? 's' : ''} found
                    </span>

                    <div className="flex items-center gap-1 p-0.5 rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, borderRadius: '6px' }}>
                      <button
                        type="button"
                        onClick={() => { setPlanningView('card'); localStorage.setItem('planning_view', 'card') }}
                        className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded transition-all cursor-pointer"
                        style={{
                          background: planningView === 'card' ? theme.cardBg : 'transparent',
                          color: planningView === 'card' ? theme.textPrimary : theme.textSecondary,
                          borderRadius: '4px',
                          border: planningView === 'card' ? `1px solid ${theme.border}` : '1px solid transparent'
                        }}
                        title="Card View"
                      >
                        <FontAwesomeIcon icon={faTableCells} className="text-[10px]" />
                        <span>Card</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setPlanningView('list'); localStorage.setItem('planning_view', 'list') }}
                        className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded transition-all cursor-pointer"
                        style={{
                          background: planningView === 'list' ? theme.cardBg : 'transparent',
                          color: planningView === 'list' ? theme.textPrimary : theme.textSecondary,
                          borderRadius: '4px',
                          border: planningView === 'list' ? `1px solid ${theme.border}` : '1px solid transparent'
                        }}
                        title="List View"
                      >
                        <FontAwesomeIcon icon={faListUl} className="text-[10px]" />
                        <span>List</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Content View */}
                {loading ? (
                  <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                    <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-2" />
                    <p className="text-xs uppercase tracking-wider">Loading units...</p>
                  </div>
                ) : planningView === 'card' ? (
                  /* ── CARD VIEW ──────────────────────────────────────────────────────── */
                  filteredTopics.length === 0 ? (
                    <div className="p-12 text-center border border-dashed rounded" style={{ borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                      <p className="text-xs uppercase tracking-wider">No units found matching the current filters.</p>
                    </div>
                  ) : (
                    <div className="space-y-8">
                      {groupedFilteredTopics.map((group) => (
                        <div key={group.kelasId} className="space-y-3">
                          {/* Class / Grade Section Header (shown when All Classes is selected) */}
                          {!filters.kelas && (
                            <div className="flex items-center gap-3 pt-2">
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <span className="px-2.5 py-1 text-xs font-bold rounded bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3] uppercase tracking-wide">
                                  {group.kelasName}
                                </span>
                                <span className="text-[11px] px-2 py-0.5 rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
                                  {group.topics.length} unit{group.topics.length !== 1 ? 's' : ''}
                                </span>
                              </div>
                              <div className="flex-1 border-t" style={{ borderColor: theme.border }} />
                            </div>
                          )}

                          {/* 3-Column Card Grid for this Grade */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {group.topics.map((topic) => {
                              const isDraft = topic.topic_status === 'draft' || topic.topic_status === 'Draft'
                              const kelasName = kelasNameMap.get(topic.topic_kelas_id) || ''
                              const durationVal = topic.topic_duration
                              const durationNum = parseInt(durationVal, 10)
                              const formattedDuration = !isNaN(durationNum) && durationNum > 0
                                ? `${durationNum} ${durationNum === 1 ? 'Wk' : 'Wks'}`
                                : (durationVal && durationVal !== '0' && durationVal !== 0 ? `${durationVal} Wks` : '–')

                              const secondarySnippet = topic.topic_statement || topic.topic_inquiry_question || topic.topic_key_concept || ''

                              return (
                                <div
                                  key={topic.topic_id}
                                  className="relative flex flex-col justify-between p-4 rounded border transition-all cursor-pointer hover:shadow-sm"
                                  style={{
                                    background: isDraft ? (isDark ? 'rgba(245, 158, 11, 0.15)' : '#FEF9C3') : theme.cardBg,
                                    borderColor: isDraft ? (isDark ? 'rgba(245, 158, 11, 0.5)' : '#FCD34D') : theme.border,
                                    borderWidth: isDraft ? '1.5px' : '1px',
                                    borderRadius: '8px'
                                  }}
                                  onClick={() => handleTopicOpen(topic)}
                                >
                                  <div className="flex flex-col flex-grow">
                                    {/* Top metadata row */}
                                    <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b" style={{ borderColor: isDraft ? (isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A') : theme.border }}>
                                      <div className="flex items-center gap-1.5 flex-wrap flex-1 pr-1">
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E1F3FE] text-[#1F6C9F] border border-[#BDE3FC]">
                                          UNIT {topic.topic_urutan || '–'}
                                        </span>

                                        {isDraft ? (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#FDE68A] text-[#78350F] border border-[#F59E0B]">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                                            Draft
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                                            Published ✓
                                          </span>
                                        )}

                                        {subjectMap.get(topic.topic_subject_id) && (
                                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border truncate max-w-[120px]" style={{ background: isDraft ? '#FEF08A' : theme.subtleBg, borderColor: isDraft ? '#FDE047' : theme.border, color: isDraft ? '#713F12' : theme.textPrimary }} title={subjectMap.get(topic.topic_subject_id)}>
                                            {subjectMap.get(topic.topic_subject_id)}
                                          </span>
                                        )}

                                        {kelasName && (
                                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                                            {kelasName}
                                          </span>
                                        )}
                                      </div>

                                      {/* Action Menu */}
                                      <div className="relative flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            setActiveCardMenuId(prev => (prev === topic.topic_id ? null : topic.topic_id))
                                          }}
                                          className="w-6 h-6 flex items-center justify-center rounded border transition-colors cursor-pointer"
                                          style={{ background: isDraft ? '#FEF08A' : theme.subtleBg, borderColor: isDraft ? '#FDE047' : theme.border, color: isDraft ? '#713F12' : theme.textSecondary, borderRadius: '4px' }}
                                          title="Actions"
                                        >
                                          <FontAwesomeIcon icon={faEllipsisV} className="text-[10px]" />
                                        </button>

                                        {activeCardMenuId === topic.topic_id && (
                                          <div
                                            className="absolute right-0 top-7 z-30 w-48 py-1 rounded border outline-none shadow-lg"
                                            style={{
                                              background: theme.cardBg,
                                              borderColor: theme.border,
                                              borderRadius: '6px'
                                            }}
                                          >
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                setActiveCardMenuId(null)
                                                handleGeneratePDF(topic, e)
                                              }}
                                              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
                                              style={{ color: theme.textPrimary }}
                                              onMouseEnter={e => e.currentTarget.style.background = theme.subtleBg}
                                              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                            >
                                              <FontAwesomeIcon icon={faPrint} className="text-[11px]" style={{ color: theme.blueText }} />
                                              <span>Unit Planner (PDF)</span>
                                            </button>

                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                setActiveCardMenuId(null)
                                                handleGenerateAssessmentPDFFromCard(topic, e)
                                              }}
                                              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
                                              style={{ color: theme.textPrimary }}
                                              onMouseEnter={e => e.currentTarget.style.background = theme.subtleBg}
                                              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                            >
                                              <FontAwesomeIcon icon={faFileAlt} className="text-[11px]" style={{ color: theme.textSecondary }} />
                                              <span>Assessment (PDF)</span>
                                            </button>

                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                setActiveCardMenuId(null)
                                                handleExportAssessmentWordFromCard(topic, e)
                                              }}
                                              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
                                              style={{ color: theme.textPrimary }}
                                              onMouseEnter={e => e.currentTarget.style.background = theme.subtleBg}
                                              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                            >
                                              <FontAwesomeIcon icon={faFileWord} className="text-[11px]" style={{ color: theme.blueText }} />
                                              <span>Assessment (Word)</span>
                                            </button>

                                            <div className="my-1 border-t" style={{ borderColor: theme.border }} />

                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                setActiveCardMenuId(null)
                                                handleInitiateDeleteTopic(topic, e)
                                              }}
                                              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer"
                                              style={{ color: theme.redText }}
                                              onMouseEnter={e => e.currentTarget.style.background = theme.subtleBg}
                                              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                            >
                                              <FontAwesomeIcon icon={faTrash} className="text-[11px]" />
                                              <span>Delete Unit</span>
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    {/* Title & snippet */}
                                    <div className="mb-3">
                                      <h3 className="text-sm font-bold tracking-tight mb-1" style={{ color: isDraft ? '#451A03' : theme.textPrimary, letterSpacing: '-0.01em' }}>
                                        {topic.topic_nama}
                                      </h3>
                                      {secondarySnippet && (
                                        <p className="text-xs line-clamp-2" style={{ color: isDraft ? '#78350F' : theme.textSecondary }}>
                                          {secondarySnippet}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  {/* Footer info */}
                                  <div className="pt-2.5 border-t flex items-center justify-between gap-2" style={{ borderColor: isDraft ? (isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A') : theme.border }}>
                                    <span className="text-[10px]" style={{ color: isDraft ? '#92400E' : theme.textSecondary }}>
                                      ⏱ {formattedDuration}
                                    </span>
                                    <span className="text-[10px] font-bold" style={{ color: isDraft ? '#B45309' : theme.blueText }}>
                                      {isDraft ? '[EDIT DRAFT →]' : '[OPEN PLANNER →]'}
                                    </span>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  /* ── LIST / TABLE VIEW ─────────────────────────────────────────────────── */
                  <div className="overflow-x-auto rounded border" style={{ borderColor: theme.border, background: theme.cardBg, borderRadius: '8px' }}>
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b text-[10px] uppercase" style={{ borderColor: theme.border, background: theme.subtleBg, color: theme.textSecondary }}>
                          <th className="px-3 py-2 text-center w-10">#</th>
                          <th className="px-3 py-2 text-left font-semibold">Unit Title</th>
                          <th className="px-3 py-2 text-center font-semibold">Status</th>
                          <th className="px-3 py-2 text-left font-semibold">Subject</th>
                          <th className="px-3 py-2 text-left font-semibold">Class</th>
                          <th className="px-3 py-2 text-center font-semibold">Duration</th>
                          <th className="px-3 py-2 text-left font-semibold">Inquiry / Statement</th>
                          <th className="px-3 py-2 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y" style={{ borderColor: theme.border }}>
                        {filteredTopics.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-xs uppercase" style={{ color: theme.textSecondary }}>
                              No units found.
                            </td>
                          </tr>
                        ) : (
                          groupedFilteredTopics.map((group) => (
                            <Fragment key={group.kelasId}>
                              {!filters.kelas && (
                                <tr style={{ background: theme.subtleBg }}>
                                  <td colSpan={8} className="px-3 py-1.5 text-[11px] font-bold border-y" style={{ borderColor: theme.border }}>
                                    <span className="text-[#346538] font-bold mr-2">[{group.kelasName}]</span>
                                    <span style={{ color: theme.textSecondary }}>— {group.topics.length} unit{group.topics.length !== 1 ? 's' : ''}</span>
                                  </td>
                                </tr>
                              )}
                              {group.topics.map((topic, idx) => {
                                const isDraft = topic.topic_status === 'draft' || topic.topic_status === 'Draft'
                                const kelasName = kelasNameMap.get(topic.topic_kelas_id) || ''
                                return (
                                  <tr
                                    key={topic.topic_id}
                                    className="transition-colors cursor-pointer"
                                    style={{ background: isDraft ? (isDark ? 'rgba(245, 158, 11, 0.08)' : '#FEFCE8') : 'transparent' }}
                                    onClick={() => handleTopicOpen(topic)}
                                    onMouseEnter={e => e.currentTarget.style.background = isDraft ? (isDark ? 'rgba(245, 158, 11, 0.15)' : '#FEF9C3') : theme.subtleBg}
                                    onMouseLeave={e => e.currentTarget.style.background = isDraft ? (isDark ? 'rgba(245, 158, 11, 0.08)' : '#FEFCE8') : 'transparent'}
                                  >
                                    <td className="px-3 py-2.5 text-center font-bold" style={{ color: isDraft ? '#B45309' : theme.textSecondary }}>
                                      {String(idx + 1).padStart(2, '0')}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <div className="font-bold flex items-center gap-1.5" style={{ color: isDraft ? '#78350F' : theme.textPrimary }}>
                                        {topic.topic_urutan && (
                                          <span className="text-[9px] px-1 py-0.2 rounded bg-[#E1F3FE] text-[#1F6C9F] border border-[#BDE3FC]">
                                            U{topic.topic_urutan}
                                          </span>
                                        )}
                                        {topic.topic_nama}
                                      </div>
                                    </td>
                                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                      {isDraft ? (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#FDE68A] text-[#78350F] border border-[#F59E0B]">
                                          <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                                          Draft
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                                          Published ✓
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-3 py-2.5 whitespace-nowrap">
                                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}>
                                        {subjectMap.get(topic.topic_subject_id) || 'N/A'}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2.5 whitespace-nowrap">
                                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                                        {kelasName || 'N/A'}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2.5 text-center text-[11px]" style={{ color: theme.textBody }}>
                                      {topic.topic_duration && topic.topic_duration !== '0' && topic.topic_duration !== 0
                                        ? `${topic.topic_duration}w`
                                        : '–'}
                                    </td>
                                    <td className="px-3 py-2.5 max-w-xs text-[11px]" style={{ color: theme.textSecondary }}>
                                      <p className="line-clamp-1">{topic.topic_statement || topic.topic_inquiry_question || '–'}</p>
                                    </td>
                                    <td className="px-3 py-2.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                      <div className="flex items-center justify-end gap-1">
                                        <button
                                          type="button"
                                          onClick={(e) => handleGeneratePDF(topic, e)}
                                          className="p-1 rounded border transition-colors cursor-pointer"
                                          style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.blueText, borderRadius: '4px' }}
                                          title="Unit Planner PDF"
                                        >
                                          <FontAwesomeIcon icon={faPrint} className="text-[11px]" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => handleGenerateAssessmentPDFFromCard(topic, e)}
                                          className="p-1 rounded border transition-colors cursor-pointer"
                                          style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '4px' }}
                                          title="Assessment PDF"
                                        >
                                          <FontAwesomeIcon icon={faFileAlt} className="text-[11px]" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => handleExportAssessmentWordFromCard(topic, e)}
                                          className="p-1 rounded border transition-colors cursor-pointer"
                                          style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.blueText, borderRadius: '4px' }}
                                          title="Assessment Word"
                                        >
                                          <FontAwesomeIcon icon={faFileWord} className="text-[11px]" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => handleInitiateDeleteTopic(topic, e)}
                                          className="p-1 rounded border transition-colors cursor-pointer"
                                          style={{ background: theme.redBg, borderColor: theme.border, color: theme.redText, borderRadius: '4px' }}
                                          title="Delete Unit"
                                        >
                                          <FontAwesomeIcon icon={faTrash} className="text-[11px]" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                )
                              })}
                            </Fragment>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* SubMenu 2: Weekly Plan */}
            {activeSubMenu === 'weekly-plan' && (
              <div className="space-y-4">
                {/* Cascade Filter Bento Card */}
                <div className="p-3.5 rounded border space-y-3" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {/* 1. Academic Year */}
                    <div>
                      <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                        1. {t('topicNew.weeklyPlanTab.filterYear') || 'Academic Year'}
                      </label>
                      <select
                        value={wpYear}
                        onChange={e => {
                          const val = e.target.value
                          handleGuardedAction(() => {
                            setWpYear(val)
                            setWpKelas('')
                            setWpSubject('')
                            setSelectedTopicForWeekly(null)
                            setWeeklyPlans([])
                            initialWeeklyPlansRef.current = null
                            setIsWeeklyPlanDirty(false)
                          })
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                        style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                      >
                        <option value="">{t('topicNew.weeklyPlanTab.allYears') || 'All Years'}</option>
                        {yearOptions.map(y => <option key={y.year_id} value={y.year_id}>{y.year_name}</option>)}
                      </select>
                    </div>

                    {/* 2. Class */}
                    <div>
                      <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                        2. {t('topicNew.weeklyPlanTab.filterClass') || 'Class'}
                      </label>
                      <select
                        value={wpKelas}
                        disabled={!wpYear}
                        onChange={e => {
                          const val = e.target.value
                          handleGuardedAction(() => {
                            setWpKelas(val)
                            setWpSubject('')
                            setSelectedTopicForWeekly(null)
                            setWeeklyPlans([])
                            initialWeeklyPlansRef.current = null
                            setIsWeeklyPlanDirty(false)
                          })
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                        style={{ background: !wpYear ? theme.subtleBg : theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px', opacity: !wpYear ? 0.6 : 1 }}
                      >
                        <option value="">{!wpYear ? (t('topicNew.weeklyPlanTab.selectYearFirst') || 'Select academic year first') : (t('topicNew.weeklyPlanTab.allClasses') || 'All Classes')}</option>
                        {wpFilterKelasOptions.map(k => (
                          <option key={k.kelas_id} value={k.kelas_id}>{k.kelas_nama}</option>
                        ))}
                      </select>
                    </div>

                    {/* 3. Subject */}
                    <div>
                      <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                        3. {t('topicNew.weeklyPlanTab.filterSubject') || 'Subject'}
                      </label>
                      <select
                        value={wpSubject}
                        onChange={e => {
                          const val = e.target.value
                          handleGuardedAction(() => {
                            setWpSubject(val)
                            setSelectedTopicForWeekly(null)
                            setWeeklyPlans([])
                            initialWeeklyPlansRef.current = null
                            setIsWeeklyPlanDirty(false)
                          })
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                        style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                      >
                        <option value="">{t('topicNew.weeklyPlanTab.allSubjects') || 'All Subjects'}</option>
                        {subjects.map(s => <option key={s.subject_id} value={s.subject_id}>{s.subject_name}</option>)}
                      </select>
                    </div>

                    {/* 4. Topic/Unit */}
                    <div>
                      <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                        4. {t('topicNew.weeklyPlanTab.filterUnit') || 'Unit'}
                      </label>
                      <select
                        value={selectedTopicForWeekly?.topic_id || ''}
                        onChange={e => handleTopicSelectionForWeekly(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                        style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                      >
                        <option value="">{t('topicNew.fields.chooseTopic') || 'Choose Unit'}</option>
                        {topics
                          .filter(t => {
                            const matchYear    = !wpYear    || (allKelasRaw.find(k => k.kelas_id === t.topic_kelas_id)?.kelas_year_id?.toString() === wpYear)
                            const matchKelas   = !wpKelas   || t.topic_kelas_id   === parseInt(wpKelas)
                            const matchSubject = !wpSubject || t.topic_subject_id === parseInt(wpSubject)
                            return matchYear && matchKelas && matchSubject
                          })
                          .sort((a, b) => (a.topic_urutan || 0) - (b.topic_urutan || 0) || (a.topic_nama || '').localeCompare(b.topic_nama || ''))
                          .map(topic => (
                            <option key={topic.topic_id} value={topic.topic_id}>
                              Unit {topic.topic_urutan} — {topic.topic_nama}
                            </option>
                          ))
                        }
                      </select>
                    </div>
                  </div>
                </div>

                {/* Weekly Plans Content */}
                {loadingWeeklyPlans ? (
                  <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                    <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-2" />
                    <p className="text-xs uppercase tracking-wider">Loading weekly plans...</p>
                  </div>
                ) : selectedTopicForWeekly && weeklyPlans.length > 0 ? (() => {
                  const maxPlanWeek = weeklyPlans.reduce((mx, p) => Math.max(mx, Number(p.week_number) || 0), 0)
                  const totalWeeks = Math.max(Number(selectedTopicForWeekly?.topic_duration) || 0, maxPlanWeek, 1)
                  const safeActiveWeek = Math.min(Math.max(1, activeWeekNumber), totalWeeks)
                  const weekNumbers = Array.from({ length: totalWeeks }, (_, i) => i + 1)

                  const weekStatusByNum = {}
                  let readyWeeksCount = 0
                  weekNumbers.forEach(num => {
                    const sess = weeklyPlans.filter(p => p.week_number === num)
                    const hasReady = sess.some(s => Boolean(s.week_date) && Boolean(String(s.week_objectives || '').trim()))
                    const hasAnyContent = sess.some(s =>
                      Boolean(s.week_date) ||
                      Boolean(String(s.week_objectives || '').trim()) ||
                      Boolean(String(s.week_activities || '').trim()) ||
                      Boolean(String(s.week_resources || '').trim()) ||
                      Boolean(String(s.week_reflection || '').trim())
                    )
                    if (hasReady) {
                      weekStatusByNum[num] = 'ready'
                      readyWeeksCount += 1
                    } else if (hasAnyContent) {
                      weekStatusByNum[num] = 'partial'
                    } else {
                      weekStatusByNum[num] = 'empty'
                    }
                  })

                  const visibleWeeks = showAllWeeks ? weekNumbers : [safeActiveWeek]

                  return (
                  <div className="space-y-4">
                    {/* Unit Info Bento Bar */}
                    <div className="p-3.5 rounded border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
                      <div>
                        <div className="flex items-center flex-wrap gap-2 mb-1">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E1F3FE] text-[#1F6C9F] border border-[#BDE3FC]">
                            UNIT {selectedTopicForWeekly.topic_urutan || '–'}
                          </span>
                          <h3 className="font-bold text-sm tracking-tight" style={{ color: theme.textPrimary }}>
                            {selectedTopicForWeekly.topic_nama}
                          </h3>
                          {isWeeklyPlanDirty && (
                            <span
                              className="text-[10px] font-semibold px-2 py-0.5 rounded-full border"
                              style={{
                                background: isDark ? '#2A2618' : '#FBF3DB',
                                borderColor: isDark ? 'rgba(196, 162, 74, 0.4)' : '#F5D67B',
                                color: isDark ? '#C4A24A' : '#956400',
                              }}
                            >
                              Unsaved changes
                            </span>
                          )}
                        </div>
                        <div className="text-xs flex items-center flex-wrap gap-2" style={{ color: theme.textSecondary }}>
                          <span>{selectedTopicForWeekly.topic_duration ? `${selectedTopicForWeekly.topic_duration} weeks` : 'Dynamic weeks'}</span>
                          <span>·</span>
                          <span>{selectedTopicForWeekly.topic_hours_per_week || '–'} hrs/week</span>
                          <span>·</span>
                          <span style={{ color: readyWeeksCount === totalWeeks ? theme.greenText : theme.textSecondary }}>
                            {readyWeeksCount}/{totalWeeks} ready
                          </span>
                        </div>
                      </div>

                      <div className="w-full sm:w-auto flex items-center self-start sm:self-auto">
                        <button
                          type="button"
                          onClick={saveWeeklyPlans}
                          disabled={savingWeeklyPlans}
                          className="w-full sm:w-auto px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer disabled:opacity-40 flex items-center justify-center"
                          style={{
                            background: theme.textPrimary,
                            color: theme.cardBg,
                            borderColor: theme.textPrimary,
                            borderRadius: '4px'
                          }}
                        >
                          {savingWeeklyPlans ? (
                            <><FontAwesomeIcon icon={faSpinner} spin className="mr-1.5" />{t('topicNew.weeklyPlanTab.saving') || 'Saving...'}</>
                          ) : (
                            <><FontAwesomeIcon icon={faSave} className="mr-1.5 text-[11px]" />{t('topicNew.weeklyPlanTab.save') || 'Save Weekly Plan'}</>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Week Pill Stepper Bar (with inline Prev/Next on left & right) */}
                    <div
                      className="p-2.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      style={{ background: theme.cardBg, borderColor: theme.border }}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        {totalWeeks > 1 && (
                          <button
                            type="button"
                            disabled={!showAllWeeks && safeActiveWeek <= 1}
                            onClick={() => {
                              setActiveWeekNumber(Math.max(1, safeActiveWeek - 1))
                              if (showAllWeeks) setShowAllWeeks(false)
                            }}
                            title="Previous Week"
                            aria-label="Previous Week"
                            className="w-8 h-8 sm:w-7 sm:h-7 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-default"
                            style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                          >
                            <FontAwesomeIcon icon={faChevronLeft} className="text-[11px]" />
                          </button>
                        )}

                        <div className="flex items-center gap-1.5 overflow-x-auto">
                          {weekNumbers.map(num => {
                            const status = weekStatusByNum[num]
                            const isSelected = !showAllWeeks && safeActiveWeek === num
                            const dotColor = status === 'ready'
                              ? '#22C55E'
                              : status === 'partial'
                                ? '#F59E0B'
                                : (isDark ? '#52525B' : '#D4D4D8')
                            const canDeleteWeek = totalWeeks > 1 || status !== 'empty'
                            const weekSessCount = Math.max(1, weeklyPlans.filter(p => p.week_number === num).length)
                            return (
                              <div
                                key={num}
                                className="inline-flex items-center rounded-md border transition-all shrink-0"
                                style={{
                                  background: isSelected ? theme.textPrimary : theme.subtleBg,
                                  color: isSelected ? theme.cardBg : theme.textPrimary,
                                  borderColor: isSelected ? theme.textPrimary : theme.border,
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveWeekNumber(num)
                                    if (showAllWeeks) setShowAllWeeks(false)
                                  }}
                                  className={canDeleteWeek ? 'pl-2.5 pr-1.5 py-2 sm:py-1.5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer' : 'px-2.5 py-2 sm:py-1.5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer'}
                                >
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: dotColor }}
                                    title={status === 'ready' ? 'Date & Learning Goal filled' : status === 'partial' ? 'Missing Date or Learning Goal' : 'Empty'}
                                  />
                                  <span>{t('topicNew.weeklyPlanTab.week') || 'Week'} {num}</span>
                                </button>
                                {canDeleteWeek && (
                                  <button
                                    type="button"
                                    disabled={savingWeeklyPlans}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setDeleteSingleWeekModal({
                                        weekNumber: num,
                                        totalWeeks,
                                        sessionCount: weekSessCount,
                                        willShiftCount: Math.max(0, totalWeeks - num)
                                      })
                                    }}
                                    title={`Delete Week ${num}`}
                                    aria-label={`Delete Week ${num}`}
                                    className={`w-5 h-5 mr-1 rounded flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 ${isSelected ? 'opacity-70 hover:opacity-100 hover:bg-white/20' : 'opacity-45 hover:opacity-100 hover:text-red-600 hover:bg-red-500/10'}`}
                                  >
                                    <FontAwesomeIcon icon={faTimes} className="text-[10px]" />
                                  </button>
                                )}
                              </div>
                            )
                          })}

                          <button
                            type="button"
                            onClick={() => {
                              const nextWeekNum = totalWeeks + 1
                              setWeeklyPlans(prev => [
                                ...prev,
                                {
                                  _tempId: `default_${nextWeekNum}`,
                                  topic_id: selectedTopicForWeekly?.topic_id,
                                  week_number: nextWeekNum,
                                  week_date: '',
                                  week_objectives: '',
                                  week_activities: '',
                                  week_resources: '',
                                  week_reflection: ''
                                }
                              ])
                              setActiveWeekNumber(nextWeekNum)
                              if (showAllWeeks) setShowAllWeeks(false)
                              setIsWeeklyPlanDirty(true)
                            }}
                            title={`Add Week ${totalWeeks + 1}`}
                            aria-label={`Add Week ${totalWeeks + 1}`}
                            className="w-8 h-8 sm:w-7 sm:h-7 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                            style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                          >
                            <FontAwesomeIcon icon={faPlus} className="text-[11px]" />
                          </button>
                        </div>

                        {totalWeeks > 1 && (
                          <button
                            type="button"
                            disabled={!showAllWeeks && safeActiveWeek >= totalWeeks}
                            onClick={() => {
                              setActiveWeekNumber(Math.min(totalWeeks, safeActiveWeek + 1))
                              if (showAllWeeks) setShowAllWeeks(false)
                            }}
                            title="Next Week"
                            aria-label="Next Week"
                            className="w-8 h-8 sm:w-7 sm:h-7 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-default"
                            style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                          >
                            <FontAwesomeIcon icon={faChevronRight} className="text-[11px]" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0 justify-between sm:justify-end">
                        <div className="hidden md:flex items-center gap-2 text-[10px]" style={{ color: theme.textSecondary }}>
                          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#22C55E]" />Ready</span>
                          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#F59E0B]" />Needs Date/Goal</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowAllWeeks(prev => !prev)}
                          className="w-full sm:w-auto justify-center px-2.5 py-2 sm:py-1.5 rounded-md text-[11px] font-semibold border cursor-pointer flex items-center gap-1.5"
                          style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                        >
                          <FontAwesomeIcon icon={showAllWeeks ? faChevronUp : faChevronDown} className="text-[10px]" />
                          <span>{showAllWeeks ? 'Focus 1 Week' : `Show All (${totalWeeks})`}</span>
                        </button>
                      </div>
                    </div>

                    {/* Notification */}
                    {weeklyPlanNotification.show && (
                      <div className="p-3 text-xs rounded border" style={{
                        background: weeklyPlanNotification.type === 'success' ? theme.greenBg : theme.redBg,
                        borderColor: theme.border,
                        color: weeklyPlanNotification.type === 'success' ? theme.greenText : theme.redText,
                        borderRadius: '6px'
                      }}>
                        {weeklyPlanNotification.message}
                      </div>
                    )}

                    {/* Weekly Plan Forms */}
                    <div className="space-y-6">
                      {visibleWeeks.map((weekNum) => {
                        const weekSessions = weeklyPlans.filter(p => p.week_number === weekNum)
                        const sessionsToRender = weekSessions.length > 0 ? weekSessions : [{
                          _tempId: `default_${weekNum}`,
                          topic_id: selectedTopicForWeekly?.topic_id,
                          week_number: weekNum,
                          week_date: '',
                          week_objectives: '',
                          week_activities: '',
                          week_resources: '',
                          week_reflection: ''
                        }]

                        const activeIdx = Math.min(activeSessionByWeek[weekNum] || 0, Math.max(0, sessionsToRender.length - 1))
                        const activePlan = sessionsToRender[activeIdx] || sessionsToRender[0]
                        const weekStatus = weekStatusByNum[weekNum]

                        return (
                          <div
                            key={weekNum}
                            className="border rounded-xl overflow-hidden shadow-xs transition-all"
                            style={{ background: theme.cardBg, borderColor: isDark ? '#2E2E33' : '#E2E2E6' }}
                          >
                            {/* Top Accent Strip (2px Minimalist Monochrome Rule) */}
                            <div className="h-[2px] w-full" style={{ background: theme.textPrimary }} />

                            {/* Week Header */}
                            <div
                              className="flex items-center justify-between px-3.5 sm:px-5 py-2.5 sm:py-3 border-b flex-wrap gap-2"
                              style={{ borderColor: theme.border, background: theme.subtleBg }}
                            >
                              <h4 className="text-sm font-bold tracking-tight" style={{ color: theme.textPrimary }}>
                                {t('topicNew.weeklyPlanTab.week') || 'Week'} {weekNum}
                              </h4>

                              <span
                                className="text-[11px] font-medium"
                                style={{
                                  color: weekStatus === 'ready' ? theme.greenText : weekStatus === 'partial' ? (isDark ? '#D4A843' : '#956400') : theme.textSecondary,
                                }}
                              >
                                {weekStatus === 'ready'
                                  ? 'Ready for Overview'
                                  : weekStatus === 'partial'
                                    ? 'Needs Date & Learning Goal'
                                    : 'Empty'}
                              </span>
                            </div>

                            {/* Google Chrome-style Session Tab Bar */}
                            <div
                              className="flex items-end gap-1 px-2.5 sm:px-4 pt-2 sm:pt-2.5 border-b overflow-x-auto select-none"
                              style={{
                                borderColor: theme.border,
                                background: isDark ? '#1C1C1F' : '#EBEBEF'
                              }}
                            >
                              {sessionsToRender.map((plan, sIdx) => {
                                const isActive = sIdx === activeIdx
                                const sessionLabel = sessionsToRender.length > 1 ? `Session ${sIdx + 1}` : 'Main Session'
                                return (
                                  <div
                                    key={plan._tempId || (plan.id ? `${plan.id}_${sIdx}` : sIdx)}
                                    onClick={() => setActiveSessionByWeek(prev => ({ ...prev, [weekNum]: sIdx }))}
                                    className={`group relative flex items-center gap-2 px-3 sm:px-4 py-2 text-xs cursor-pointer transition-all border-x shrink-0 ${
                                      isActive
                                        ? 'font-bold -mb-[1px] rounded-t-lg z-10 shadow-xs'
                                        : 'opacity-70 hover:opacity-100 hover:bg-stone-300/40 dark:hover:bg-stone-800/60 rounded-t-lg border-t'
                                    }`}
                                    style={{
                                      background: isActive ? theme.cardBg : 'transparent',
                                      borderColor: isActive ? theme.border : 'transparent',
                                      color: isActive ? theme.textPrimary : theme.textSecondary,
                                      borderBottomColor: isActive ? theme.cardBg : undefined,
                                      borderTop: isActive ? `2px solid ${theme.textPrimary}` : undefined,
                                    }}
                                  >
                                    {(plan.week_objectives || plan.week_activities || plan.week_date) && (
                                      <span
                                        className="w-1.5 h-1.5 rounded-full"
                                        style={{ background: isActive ? theme.textPrimary : (isDark ? '#71717A' : '#A1A1AA') }}
                                      />
                                    )}
                                    <span className="truncate max-w-[150px]">{sessionLabel}</span>
                                    {plan.week_date && (
                                      <span className="text-[10px] opacity-60 font-normal">
                                        ({plan.week_date.slice(5)})
                                      </span>
                                    )}
                                    {sessionsToRender.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleRemoveSession(plan)
                                        }}
                                        title="Remove Session"
                                        className="w-5 h-5 sm:w-4 sm:h-4 rounded-full flex items-center justify-center opacity-70 sm:opacity-40 hover:opacity-100 hover:bg-red-500 hover:text-white transition-all cursor-pointer ml-1"
                                      >
                                        <FontAwesomeIcon icon={faTimes} className="text-[9px]" />
                                      </button>
                                    )}
                                  </div>
                                )
                              })}

                              {/* Single Add Session Button */}
                              <button
                                type="button"
                                onClick={() => handleAddSessionToWeek(weekNum)}
                                title="Add New Session Tab"
                                className="flex items-center gap-1 px-2.5 h-7 mb-1 rounded-md hover:bg-stone-300/60 dark:hover:bg-stone-700 text-[11px] font-semibold text-stone-600 dark:text-stone-300 transition-colors cursor-pointer shrink-0"
                              >
                                <FontAwesomeIcon icon={faPlus} className="text-[10px]" />
                                <span>Add Session</span>
                              </button>
                            </div>

                            {/* Active Session Content Form */}
                            {activePlan && (
                              <div className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4" style={{ background: theme.cardBg }}>
                                {/* Session Header & Timetable Date Selector */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 pb-3 border-b" style={{ borderColor: theme.border }}>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.textPrimary }}>
                                      {sessionsToRender.length > 1 ? `Session ${activeIdx + 1} Details` : 'Main Session Details'}
                                    </span>
                                  </div>
                                  {(() => {
                                    const planKey = activePlan.id
                                      ? `${activePlan.id}_${activeIdx}`
                                      : (activePlan._tempId || `${weekNum}_${activeIdx}`)
                                    const hasScheduledDates = (subjectTimetableInfo.scheduledDates?.length || 0) > 0
                                    const isCustomDateMode = Boolean(customDateModeByKey[planKey])
                                    const hasOffScheduleSavedDate = Boolean(
                                      activePlan.week_date &&
                                      !subjectTimetableInfo.scheduledDateSet?.has(activePlan.week_date)
                                    )

                                    return (
                                      <div className="w-full sm:w-auto flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
                                        <label className="text-[10px] uppercase font-semibold shrink-0" style={{ color: theme.textSecondary }}>
                                          {t('topicNew.weeklyPlanTab.dateLabel') || 'DATE OF USE'}:
                                        </label>

                                        {hasScheduledDates && !isCustomDateMode ? (
                                          <select
                                            value={activePlan.week_date || ''}
                                            onChange={(e) => {
                                              const val = e.target.value
                                              if (val === '__CUSTOM__') {
                                                setCustomDateModeByKey(prev => ({ ...prev, [planKey]: true }))
                                              } else {
                                                handleWeeklyPlanChange(activePlan, 'week_date', val)
                                              }
                                            }}
                                            className="w-full sm:w-auto sm:min-w-[230px] sm:max-w-[360px] px-2.5 py-2 sm:py-1 text-xs rounded border outline-none cursor-pointer"
                                            style={{
                                              borderColor: theme.border,
                                              background: theme.inputBg || theme.subtleBg,
                                              color: theme.textPrimary,
                                              borderRadius: '6px'
                                            }}
                                          >
                                            <option value="">-- Select Scheduled Date --</option>
                                            {hasOffScheduleSavedDate && (
                                              <option value={activePlan.week_date}>
                                                {formatDateDDMMYYYY(activePlan.week_date)} (Off-Schedule / Custom)
                                              </option>
                                            )}
                                            {(subjectTimetableInfo.scheduledDateGroups || []).map(grp => (
                                              <optgroup key={grp.monthKey} label={grp.monthLabel}>
                                                {grp.dates.map(nd => (
                                                  <option key={nd.dateStr} value={nd.dateStr}>
                                                    {nd.optionLabel}
                                                  </option>
                                                ))}
                                              </optgroup>
                                            ))}
                                            <option value="__CUSTOM__">Other date (custom picker)...</option>
                                          </select>
                                        ) : (
                                          <div className="w-full sm:w-auto flex items-center gap-1.5">
                                            <input
                                              type="date"
                                              value={activePlan.week_date || ''}
                                              onChange={e => handleWeeklyPlanChange(activePlan, 'week_date', e.target.value)}
                                              className="flex-1 sm:flex-none min-w-0 px-2.5 py-2 sm:py-1 text-xs rounded border outline-none cursor-pointer"
                                              style={{
                                                borderColor: theme.border,
                                                background: theme.inputBg || theme.subtleBg,
                                                color: theme.textPrimary,
                                                borderRadius: '6px'
                                              }}
                                            />
                                            {hasScheduledDates && (
                                              <button
                                                type="button"
                                                onClick={() => setCustomDateModeByKey(prev => ({ ...prev, [planKey]: false }))}
                                                className="px-2.5 py-2 sm:py-1 text-[10.5px] font-semibold rounded border cursor-pointer transition-colors shrink-0"
                                                style={{
                                                  borderColor: theme.border,
                                                  background: theme.subtleBg,
                                                  color: theme.textSecondary
                                                }}
                                              >
                                                Scheduled dates
                                              </button>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    )
                                  })()}
                                </div>

                                {getDayWarningForDate(activePlan.week_date) && (
                                  <div className="text-[11px] p-2 rounded bg-[#FDEBEC] text-[#D44C47] border border-[#F7C5C4]">
                                    {getDayWarningForDate(activePlan.week_date)}
                                  </div>
                                )}

                                 {/* Learning Goal */}
                                 <div>
                                   <label className="text-[10px] uppercase font-bold block mb-1" style={{ color: theme.textSecondary }}>
                                     {t('topicNew.weeklyPlanTab.objectives') || 'LEARNING GOAL'}
                                   </label>
                                   <textarea
                                     value={activePlan.week_objectives || ''}
                                     onChange={(e) => handleWeeklyPlanChange(activePlan, 'week_objectives', e.target.value)}
                                     placeholder={t('topicNew.weeklyPlanTab.objectivesPlaceholder')}
                                     rows={3}
                                     className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y min-h-[70px] leading-relaxed"
                                     style={{ borderColor: theme.border, background: theme.inputBg || theme.subtleBg, color: theme.textPrimary, borderRadius: '4px' }}
                                   />
                                 </div>

                                 {/* Activities (Collapsible Dropdown Card to save space) */}
                                 {(() => {
                                   const planKey = activePlan.id 
                                     ? `${activePlan.id}_${activeIdx}` 
                                     : (activePlan._tempId || `${weekNum}_${activeIdx}`)
                                   const hasActivitiesContent = Boolean(activePlan.week_activities && String(activePlan.week_activities).trim())
                                   const isActivitiesOpen = expandedActivities[planKey] !== undefined
                                     ? Boolean(expandedActivities[planKey])
                                     : hasActivitiesContent

                                   return (
                                     <div className="border rounded-md overflow-hidden transition-all shadow-2xs" style={{ borderColor: theme.border }}>
                                       <button
                                         type="button"
                                         onClick={() => setExpandedActivities(prev => ({ ...prev, [planKey]: !isActivitiesOpen }))}
                                         className="w-full px-3 py-2 flex items-center justify-between text-left transition-colors cursor-pointer select-none"
                                         style={{ 
                                           background: isActivitiesOpen 
                                             ? (isDark ? '#27272A' : '#F4F4F5') 
                                             : (isDark ? '#1F1F23' : '#FAFAFA') 
                                         }}
                                       >
                                         <div className="flex items-center gap-2">
                                           <FontAwesomeIcon
                                             icon={isActivitiesOpen ? faChevronDown : faChevronRight}
                                             className="text-[10px]"
                                             style={{ color: theme.textSecondary }}
                                           />
                                           <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: theme.textPrimary }}>
                                             {t('topicNew.weeklyPlanTab.activities') || 'ACTIVITIES / LEARNING PROCESS'}
                                           </span>
                                         </div>
                                         <div className="flex items-center gap-2">
                                           {hasActivitiesContent ? (
                                             <span className="text-[10px] text-green-600 dark:text-green-400 flex items-center gap-1 font-semibold">
                                               <FontAwesomeIcon icon={faCheck} className="text-[9px]" />
                                               Filled
                                             </span>
                                           ) : (
                                             <span className="text-[10px] text-gray-400 italic">
                                               Click to add activities
                                             </span>
                                           )}
                                         </div>
                                       </button>

                                       {isActivitiesOpen && (
                                         <div className="p-3 border-t space-y-2" style={{ borderColor: theme.border, background: theme.cardBg }}>
                                           <div className="flex items-center justify-between">
                                             <span className="text-[10px] font-sans text-gray-500">
                                               Learning activities, inquiry tasks, & pedagogical strategies (printed in Unit Planner):
                                             </span>
                                             <span className="text-[10px]" style={{ color: theme.textSecondary }}>
                                               {(activePlan.week_activities || '').length} chars
                                             </span>
                                           </div>
                                           <textarea
                                             value={activePlan.week_activities || ''}
                                             onChange={(e) => handleWeeklyPlanChange(activePlan, 'week_activities', e.target.value)}
                                             placeholder={t('topicNew.weeklyPlanTab.activitiesPlaceholder') || "Enter learning activities, inquiries, teaching methodologies, etc."}
                                             rows={3}
                                             className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y min-h-[75px] leading-relaxed"
                                             style={{ borderColor: theme.border, background: theme.inputBg || theme.subtleBg, color: theme.textPrimary, borderRadius: '4px' }}
                                           />
                                         </div>
                                       )}
                                     </div>
                                   )
                                 })()}

                                {/* Resources */}
                                <div>
                                  <label className="text-[10px] uppercase font-bold block mb-1" style={{ color: theme.textSecondary }}>
                                    {t('topicNew.weeklyPlanTab.resources') || 'RESOURCES NEEDED'}
                                  </label>
                                  <textarea
                                    value={activePlan.week_resources || ''}
                                    onChange={(e) => handleWeeklyPlanChange(activePlan, 'week_resources', e.target.value)}
                                    placeholder={t('topicNew.weeklyPlanTab.resourcesPlaceholder')}
                                    rows={2}
                                    className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y"
                                    style={{ borderColor: theme.border, background: theme.inputBg || theme.subtleBg, color: theme.textPrimary, borderRadius: '4px' }}
                                  />
                                </div>

                                {/* Reflection */}
                                <div>
                                  <label className="text-[10px] uppercase font-bold block mb-1" style={{ color: theme.textSecondary }}>
                                    {t('topicNew.weeklyPlanTab.reflection') || 'REFLECTION'}
                                  </label>
                                  <textarea
                                    value={activePlan.week_reflection || ''}
                                    onChange={(e) => handleWeeklyPlanChange(activePlan, 'week_reflection', e.target.value)}
                                    placeholder={t('topicNew.weeklyPlanTab.reflectionPlaceholder')}
                                    rows={2}
                                    className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y"
                                    style={{ borderColor: theme.border, background: theme.inputBg || theme.subtleBg, color: theme.textPrimary, borderRadius: '4px' }}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                  )
                })() : selectedTopicForWeekly ? (
                  <div className="p-12 text-center border border-dashed rounded" style={{ borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                    <p className="text-xs uppercase tracking-wider">{t('topicNew.weeklyPlanTab.noData') || 'No weekly plan data yet'}</p>
                    <p className="text-[11px] mt-1 opacity-70">{t('topicNew.weeklyPlanTab.noDataHint') || 'Add sessions to start planning'}</p>
                  </div>
                ) : (
                  <div className="p-12 text-center border border-dashed rounded" style={{ borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                    <FontAwesomeIcon icon={faClipboardList} className="text-2xl mb-2 opacity-30" />
                    <p className="text-xs uppercase tracking-wider">{t('topicNew.weeklyPlanTab.selectTopic') || 'Select academic year, class, subject, and unit to start planning.'}</p>
                  </div>
                )}
              </div>
            )}

            {/* SubMenu 3: Weekly Calendar (Toddle-style Visual Schedule Planner) */}
            {activeSubMenu === 'weekly-calendar' && (
              <WeeklyCalendarPlanner
                yearOptions={yearOptions}
                allKelasRaw={allKelasRaw}
                topics={topics}
                currentUserId={resolveEffectiveAuth().userId}
                isAdmin={isAdmin}
                initialYearId={wpYear || filters.year}
                theme={theme}
                isDark={isDark}
                t={t}
                onPlanSaved={(savedTopicId, meta) => {
                  if (meta && 'updatedDuration' in meta) {
                    setTopics(prev =>
                      prev.map(tp =>
                        Number(tp.topic_id) === Number(savedTopicId)
                          ? { ...tp, topic_duration: meta.updatedDuration }
                          : tp
                      )
                    )
                    setSelectedTopicForWeekly(prev =>
                      prev && Number(prev.topic_id) === Number(savedTopicId)
                        ? { ...prev, topic_duration: meta.updatedDuration }
                        : prev
                    )
                    setSelectedTopic(prev =>
                      prev && Number(prev.topic_id) === Number(savedTopicId)
                        ? { ...prev, topic_duration: meta.updatedDuration }
                        : prev
                    )
                  }
                  if (selectedTopicForWeekly && Number(selectedTopicForWeekly.topic_id) === Number(savedTopicId)) {
                    fetchWeeklyPlans(savedTopicId)
                  }
                }}
                onGoToOverview={() => setActiveSubMenu('overview')}
              />
            )}
          </div>
        )}


        {/* ── ASSESSMENT MANAGEMENT TAB (MINIMALIST-UI) ──────────────────────────── */}
        {activeTab === 'assessment' && (
          <div className="p-6 space-y-5">
            {/* Header */}
            <div className="pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3" style={{ borderColor: theme.border }}>
              <div>
                <p className="text-[11px] font-medium mb-1" style={{ color: theme.textSecondary }}>
                  MYP Portal · Assessment Management
                </p>
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.015em' }}>
                  {t('topicNew.assessmentTab.title') || 'Assessment Management'}
                </h2>
                <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                  {t('topicNew.assessmentTab.subtitle') || 'Manage formative & summative assessments, assign IB criteria, and record student grades.'}
                </p>
              </div>

              {/* View Toggle */}
              <div className="flex items-center gap-1 p-1 rounded border self-start sm:self-auto" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '6px' }}>
                <button
                  type="button"
                  onClick={() => { setAssessmentView('card'); localStorage.setItem('assessment_view', 'card') }}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded transition-all cursor-pointer"
                  style={{
                    background: assessmentView === 'card' ? theme.textPrimary : 'transparent',
                    color: assessmentView === 'card' ? theme.cardBg : theme.textSecondary,
                    borderRadius: '4px'
                  }}
                  title="Card View"
                >
                  <FontAwesomeIcon icon={faTableCells} className="w-3 h-3" />
                  <span>Card</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setAssessmentView('list'); localStorage.setItem('assessment_view', 'list') }}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded transition-all cursor-pointer"
                  style={{
                    background: assessmentView === 'list' ? theme.textPrimary : 'transparent',
                    color: assessmentView === 'list' ? theme.cardBg : theme.textSecondary,
                    borderRadius: '4px'
                  }}
                  title="List View"
                >
                  <FontAwesomeIcon icon={faListUl} className="w-3 h-3" />
                  <span>List</span>
                </button>
              </div>
            </div>

            {/* Filter Bento Card */}
            <div className="p-3.5 rounded border space-y-3" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {/* 1. Academic Year */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    1. {t('topicNew.fields.academicYear') || 'Academic Year'}
                  </label>
                  <select
                    value={assessmentFilters.year}
                    onChange={(e) => setAssessmentFilters({ ...assessmentFilters, year: e.target.value, kelas: '' })}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  >
                    <option value="">All Years</option>
                    {yearOptions.map(y => (
                      <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
                    ))}
                  </select>
                </div>

                {/* 2. Subject */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    2. {t('topicNew.filters.subject') || 'Subject'}
                  </label>
                  <select
                    value={assessmentFilters.subject}
                    onChange={(e) => setAssessmentFilters({ ...assessmentFilters, subject: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  >
                    <option value="">{t('topicNew.filters.allSubjects') || 'All Subjects'}</option>
                    {subjects.map(s => (
                      <option key={s.subject_id} value={s.subject_id}>
                        {s.subject_name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3. Class */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    3. {t('topicNew.filters.class') || 'Class'}
                  </label>
                  <select
                    value={assessmentFilters.kelas}
                    onChange={(e) => setAssessmentFilters({ ...assessmentFilters, kelas: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  >
                    <option value="">{t('topicNew.filters.allClasses') || 'All Classes'}</option>
                    {(assessmentFilters.year
                      ? assessmentKelasOptions.filter(k => {
                          const match = allKelasRaw.find(ak => ak.kelas_id === k.kelas_id)
                          return match && String(match.kelas_year_id) === String(assessmentFilters.year)
                        })
                      : assessmentKelasOptions
                    ).map(k => (
                      <option key={k.kelas_id} value={k.kelas_id}>
                        {k.kelas_nama}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 4. Status */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    4. {t('topicNew.filters.status') || 'Status'}
                  </label>
                  <select
                    value={assessmentFilters.status}
                    onChange={(e) => setAssessmentFilters({ ...assessmentFilters, status: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  >
                    <option value="">{t('topicNew.filters.allStatus') || 'All Status'}</option>
                    <option value="0">{t('topicNew.filters.statusWaiting') || 'Pending'}</option>
                    <option value="3">{t('topicNew.filters.statusWaitingPrincipal') || 'Principal Review'}</option>
                    <option value="1">{t('topicNew.filters.statusApproved') || 'Approved'}</option>
                    <option value="2">{t('topicNew.filters.statusRejected') || 'Revision'}</option>
                  </select>
                </div>

                {/* 5. Search */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    5. {t('topicNew.filters.search') || 'Search'}
                  </label>
                  <input
                    type="text"
                    value={assessmentFilters.search}
                    onChange={(e) => setAssessmentFilters({ ...assessmentFilters, search: e.target.value })}
                    placeholder="Search assessment..."
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  />
                </div>
              </div>

              {/* Sub-filter & Counts */}
              <div className="pt-2 border-t flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2" style={{ borderColor: theme.border }}>
                <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: theme.textBody }}>
                  <input
                    type="checkbox"
                    checked={assessmentFilters.noCriteria}
                    onChange={(e) => setAssessmentFilters({ ...assessmentFilters, noCriteria: e.target.checked })}
                    className="w-3.5 h-3.5 rounded"
                  />
                  <span>Show only assessments without criteria</span>
                  {assessmentFilters.noCriteria && (
                    <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
                      {filteredAssessments.length} found
                    </span>
                  )}
                </label>

                <span className="text-[11px] font-bold" style={{ color: theme.textSecondary }}>
                  {filteredAssessments.length} assessment{filteredAssessments.length !== 1 ? 's' : ''} found
                </span>
              </div>
            </div>

            {/* Loading State */}
            {loadingAssessments ? (
              <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-2" />
                <p className="text-xs uppercase tracking-wider">Loading assessments...</p>
              </div>
            ) : assessmentView === 'card' ? (
              /* ── CARD VIEW ────────────────────────────────────────────────────────── */
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredAssessments.length === 0 && (
                  <div className="col-span-full p-12 text-center border border-dashed rounded" style={{ borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                    <p className="text-xs uppercase tracking-wider">No assessments found matching the current filters.</p>
                  </div>
                )}

                {filteredAssessments.map((assessment) => {
                  const kelasName = assessment.kelas_nama || ''
                  const gradeMatch = kelasName.match(/(\d{1,2})/)
                  const gradeNumber = gradeMatch ? gradeMatch[1] : ''

                  const hasCriteria = assessment.criteria && assessment.criteria.length > 0
                  const canEdit = Number(assessment.assessment_user_id) === Number(currentUserId) || Number(assessment.effective_teacher_id) === Number(currentUserId) || isAdmin
                  const isFullyGraded = assessment.total_students > 0 && assessment.graded_count === assessment.total_students

                  return (
                    <div
                      key={assessment.assessment_id}
                      className="relative overflow-hidden flex flex-col justify-between p-4 rounded border transition-all"
                      style={{
                        borderColor: theme.border,
                        borderRadius: '8px',
                        background: theme.cardBg
                      }}
                    >
                      {/* Grade Watermark */}
                      {gradeNumber && (
                        <div className="absolute top-0 right-0 font-black leading-none pointer-events-none select-none opacity-5" style={{ fontSize: '100px', color: theme.textPrimary, transform: 'translate(15%, -15%)' }}>
                          {gradeNumber}
                        </div>
                      )}

                      <div className="relative z-10 flex flex-col flex-grow">
                        {/* Header metadata row */}
                        <div className="flex items-start justify-between gap-2 mb-2 pb-2 border-b" style={{ borderColor: theme.border }}>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {assessment.topic_urutan && assessment.topic_urutan !== 999 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
                                UNIT {assessment.topic_urutan}
                              </span>
                            )}
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E1F3FE] text-[#1F6C9F] border border-[#BDE3FC]">
                              {assessment.subject_name || 'N/A'}
                            </span>
                            {assessment.kelas_nama && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                                {assessment.kelas_nama}
                              </span>
                            )}
                            {assessment.assessment_semester && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
                                S{assessment.assessment_semester}
                              </span>
                            )}
                          </div>
                          {getAssessmentStatusBadge(assessment.assessment_status)}
                        </div>

                        {/* Title */}
                        <h3 className="text-sm font-bold tracking-tight mb-2" style={{ color: theme.textPrimary, letterSpacing: '-0.01em' }}>
                          {assessment.assessment_nama}
                        </h3>

                        {/* Criteria tags */}
                        <div className="mb-3">
                          {hasCriteria ? (
                            <div className="flex flex-wrap gap-1">
                              {assessment.criteria.map(c => (
                                <span key={c.code} className="text-[10px] font-bold px-1.5 py-0.5 rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }} title={c.name}>
                                  {c.code}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
                              No Criteria Assigned
                            </span>
                          )}
                        </div>

                        {/* Details grid */}
                        <div className="space-y-1.5 text-xs mb-3" style={{ color: theme.textSecondary }}>
                          {assessment.topic_nama && (
                            <div className="text-[11px] truncate" title={assessment.topic_nama}>
                              <span className="font-semibold" style={{ color: theme.textPrimary }}>Topic:</span> {assessment.topic_nama}
                            </div>
                          )}

                          <div className="flex items-center justify-between text-[11px]">
                            <span className="flex items-center gap-1.5">
                              <FontAwesomeIcon icon={faCalendar} className="text-[10px]" />
                              {assessment.assessment_tanggal
                                ? new Date(assessment.assessment_tanggal).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
                                : 'No date (Draft)'}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <FontAwesomeIcon icon={faBook} className="text-[10px]" />
                              {assessment.teacher_name || '–'}
                            </span>
                          </div>

                          {/* Graded pill */}
                          <div className="pt-1 flex items-center justify-between">
                            <span className="text-[10px] uppercase">Grading Progress:</span>
                            <span
                              className={`px-2 py-0.5 text-[10px] font-bold rounded border ${
                                isFullyGraded
                                  ? 'bg-[#EDF3EC] text-[#346538] border-[#D5E6D3]'
                                  : assessment.graded_count > 0
                                  ? 'bg-[#FBF3DB] text-[#956400] border-[#F5E6B3]'
                                  : 'bg-transparent text-gray-500 border-gray-300'
                              }`}
                            >
                              {assessment.graded_count || 0}/{assessment.total_students || 0} Graded
                            </span>
                          </div>

                        </div>
                      </div>

                      {/* Action Footer */}
                      <div className="relative z-10 pt-3 border-t flex flex-col gap-2" style={{ borderColor: theme.border }}>
                        {/* Google Classroom Connection */}
                        <div onClick={(e) => e.stopPropagation()}>
                          <GoogleClassroomConnector
                            assessment={assessment}
                            onSuccess={fetchAssessments}
                            isReadOnly={!canEdit}
                          />
                        </div>
                        {hasCriteria && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              router.push(`/data/assessment_grading/${assessment.assessment_id}`)
                            }}
                            className="w-full py-1.5 px-3 text-xs font-semibold rounded border flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            style={{
                              background: theme.textPrimary,
                              color: theme.cardBg,
                              borderColor: theme.textPrimary,
                              borderRadius: '4px'
                            }}
                          >
                            <FontAwesomeIcon icon={faPaperPlane} className="text-[10px]" />
                            <span>{t('topicNew.buttons.inputGrades') || 'Input Grades'}</span>
                          </button>
                        )}


                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              /* ── LIST / TABLE VIEW ─────────────────────────────────────────────────── */
              <div className="overflow-x-auto rounded border" style={{ borderColor: theme.border, background: theme.cardBg, borderRadius: '8px' }}>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b text-[10px] uppercase" style={{ borderColor: theme.border, background: theme.subtleBg, color: theme.textSecondary }}>
                      <th className="px-3 py-2 text-center w-10">#</th>
                      <th className="px-3 py-2 text-left font-semibold">Assessment Title</th>
                      <th className="px-3 py-2 text-left font-semibold">Subject</th>
                      <th className="px-3 py-2 text-left font-semibold">Class</th>
                      <th className="px-3 py-2 text-left font-semibold">Criteria</th>
                      <th className="px-3 py-2 text-left font-semibold">Status</th>
                      <th className="px-3 py-2 text-left font-semibold">Date</th>
                      <th className="px-3 py-2 text-left font-semibold">Teacher</th>
                      <th className="px-3 py-2 text-center font-semibold">Graded</th>
                      <th className="px-3 py-2 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: theme.border }}>
                    {filteredAssessments.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-8 text-center text-xs uppercase" style={{ color: theme.textSecondary }}>
                          No assessments found.
                        </td>
                      </tr>
                    ) : (
                      filteredAssessments.map((assessment, idx) => {
                        const hasCriteria = assessment.criteria && assessment.criteria.length > 0
                        const canEdit = Number(assessment.assessment_user_id) === Number(currentUserId) || Number(assessment.effective_teacher_id) === Number(currentUserId) || isAdmin
                        const isFullyGraded = assessment.total_students > 0 && assessment.graded_count === assessment.total_students

                        return (
                          <tr
                            key={assessment.assessment_id}
                            className="transition-colors"
                            onMouseEnter={e => e.currentTarget.style.background = theme.subtleBg}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                          >
                            <td className="px-3 py-2.5 text-center font-bold" style={{ color: theme.textSecondary }}>
                              {String(idx + 1).padStart(2, '0')}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-bold flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
                                {assessment.topic_urutan && assessment.topic_urutan !== 999 && (
                                  <span className="text-[9px] px-1 py-0.2 rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
                                    U{assessment.topic_urutan}
                                  </span>
                                )}
                                {assessment.assessment_nama}
                              </div>
                              {assessment.topic_nama && (
                                <div className="text-[10px] mt-0.5 line-clamp-1" style={{ color: theme.textSecondary }}>
                                  {assessment.topic_nama}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#E1F3FE] text-[#1F6C9F] border border-[#BDE3FC]">
                                {assessment.subject_name || 'N/A'}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                                {assessment.kelas_nama || 'N/A'}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              {hasCriteria ? (
                                <div className="flex flex-wrap gap-1">
                                  {assessment.criteria.map(c => (
                                    <span key={c.code} className="px-1.5 py-0.5 text-[9px] font-bold rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}>
                                      {c.code}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
                                  None
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {getAssessmentStatusBadge(assessment.assessment_status)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-[11px]" style={{ color: theme.textBody }}>
                              {assessment.assessment_tanggal
                                ? new Date(assessment.assessment_tanggal).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
                                : <span className="italic opacity-60">Draft</span>}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-[11px]" style={{ color: theme.textBody }}>
                              {assessment.teacher_name || '–'}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-center">
                              <span
                                className={`px-2 py-0.5 text-[10px] font-bold rounded border ${
                                  isFullyGraded
                                    ? 'bg-[#EDF3EC] text-[#346538] border-[#D5E6D3]'
                                    : assessment.graded_count > 0
                                    ? 'bg-[#FBF3DB] text-[#956400] border-[#F5E6B3]'
                                    : 'bg-transparent text-gray-500 border-gray-300'
                                }`}
                              >
                                {assessment.graded_count || 0}/{assessment.total_students || 0}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              {hasCriteria && (
                                <button
                                  type="button"
                                  onClick={() => router.push(`/data/assessment_grading/${assessment.assessment_id}`)}
                                  className="px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer"
                                  style={{
                                    background: theme.textPrimary,
                                    color: theme.cardBg,
                                    borderColor: theme.textPrimary,
                                    borderRadius: '4px'
                                  }}
                                >
                                  {t('topicNew.buttons.inputGrades') || 'Input Grades'}
                                </button>
                              )}
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── SUBJECT COMMENT TAB (MINIMALIST-UI) ─────────────────────────────────── */}
        {activeTab === 'comment' && (
          <div className="p-6 space-y-5">
            {/* Header */}
            <div className="pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3" style={{ borderColor: theme.border }}>
              <div>
                <p className="text-[11px] font-medium mb-1" style={{ color: theme.textSecondary }}>
                  MYP Portal · Student Subject Comments
                </p>
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.015em' }}>
                  {t('topicNew.tabs.comment') || 'Student Subject Comments'}
                </h2>
                <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                  Write semester comments and review IB assessment criteria grades for each student per subject.
                </p>
              </div>

              <button
                type="button"
                onClick={startCommentTour}
                className="px-2.5 py-1.5 text-xs font-semibold rounded border flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto"
                style={{
                  background: isDark ? '#1A2F3D' : '#E1F3FE',
                  borderColor: isDark ? 'rgba(124, 184, 220, 0.3)' : '#BDE3FC',
                  color: isDark ? '#7CB8DC' : '#1F6C9F',
                  borderRadius: '4px'
                }}
              >
                <FontAwesomeIcon icon={faLightbulb} className="text-[11px]" />
                <span>{t('topicNew.mentorCommentTab.tourBtn') || 'How to use'}</span>
              </button>
            </div>

            {/* Filter Bento Card (4 steps) */}
            <div id="comment-filter-section" className="p-3.5 rounded border" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {/* 1. Tahun Ajaran */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    1. {t('topicNew.mentorCommentTab.yearLabel') || 'Academic Year'}
                  </label>
                  <select
                    value={commentYear}
                    onChange={(e) => {
                      setCommentYear(e.target.value)
                      // reset downstream
                      setCommentSubject('')
                      setCommentKelas('')
                      setCommentSemester('')
                      setCommentKelasOptions([])
                      setCommentStudents([])
                    }}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  >
                    <option value="">{t('topicNew.mentorCommentTab.selectYear') || 'Select Academic Year'}</option>
                    {yearOptions.map(y => (
                      <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
                    ))}
                  </select>
                </div>

                {/* 2. Subject */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    2. {t('topicNew.fields.subject') || 'Subject'}
                  </label>
                  <select
                    id="comment-subject-select"
                    value={commentSubject}
                    onChange={(e) => handleCommentSubjectChange(e.target.value)}
                    disabled={!commentYear}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px', opacity: !commentYear ? 0.5 : 1 }}
                  >
                    <option value="">{!commentYear ? (t('topicNew.mentorCommentTab.selectYearFirst') || 'Select academic year first') : t('topicNew.fields.selectSubject')}</option>
                    {subjects.map(s => (
                      <option key={s.subject_id} value={s.subject_id}>{s.subject_name}</option>
                    ))}
                  </select>
                </div>

                {/* 3. Kelas */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    3. {t('topicNew.filters.class') || 'Class'}
                  </label>
                  <select
                    id="comment-kelas-select"
                    value={commentKelas}
                    onChange={(e) => handleCommentKelasChange(e.target.value)}
                    disabled={!commentSubject || loadingCommentKelas}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px', opacity: (!commentSubject || loadingCommentKelas) ? 0.5 : 1 }}
                  >
                    <option value="">{loadingCommentKelas ? t('topicNew.fields.loading') : t('topicNew.fields.selectClass')}</option>
                    {commentKelasOptions.map(k => (
                      <option key={k.kelas_id} value={k.kelas_id}>{k.kelas_nama}</option>
                    ))}
                  </select>
                </div>

                {/* 4. Semester */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    4. {t('topicNew.mentorCommentTab.semesterLabel') || 'Semester'}
                  </label>
                  <div id="comment-semester-row" className="flex gap-2">
                    {[1, 2].map(sem => {
                      const isSelected = commentSemester === String(sem)
                      return (
                        <button
                          key={sem}
                          type="button"
                          disabled={!commentKelas}
                          onClick={() => handleCommentSemesterChange(String(sem))}
                          className="flex-1 py-1.5 px-3 text-xs font-semibold rounded border transition-all cursor-pointer disabled:opacity-40"
                          style={{
                            background: isSelected ? theme.textPrimary : theme.subtleBg,
                            color: isSelected ? theme.cardBg : theme.textSecondary,
                            borderColor: isSelected ? theme.textPrimary : theme.border,
                            borderRadius: '4px'
                          }}
                        >
                          Semester {sem}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Save All & Actions Toolbar */}
            {commentStudents.length > 0 && (
              <div className="p-3 rounded border flex flex-col sm:flex-row items-center justify-between gap-3" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                    {commentStudents.length} student{commentStudents.length !== 1 ? 's' : ''}
                  </span>
                  {commentStudents.filter(s => !s.saved).length > 0 ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
                      {commentStudents.filter(s => !s.saved).length} unsaved
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                      all saved ✓
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap justify-end w-full sm:w-auto">
                  <div className="ai-tooltip-wrap">
                    <button
                      type="button"
                      onClick={downloadCommentTemplate}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded border flex items-center gap-1.5 transition-colors cursor-pointer"
                      style={{ border: `1px solid ${theme.border}`, borderRadius: '4px', background: theme.subtleBg, color: theme.blueText }}
                    >
                      <FontAwesomeIcon icon={faFileAlt} className="text-[11px]" />
                      <span>Template</span>
                    </button>
                    <div className="ai-tooltip">{t('topicNew.mentorCommentTab.downloadTemplateTooltip')}</div>
                  </div>

                  <div className="ai-tooltip-wrap">
                    <button
                      type="button"
                      onClick={() => commentImportRef.current?.click()}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded border flex items-center gap-1.5 transition-colors cursor-pointer"
                      style={{ border: `1px solid ${theme.border}`, borderRadius: '4px', background: theme.subtleBg, color: theme.textPrimary }}
                    >
                      <FontAwesomeIcon icon={faPaperPlane} className="text-[11px]" />
                      <span>Import Excel</span>
                    </button>
                    <div className="ai-tooltip">{t('topicNew.mentorCommentTab.importExcelTooltip')}</div>
                  </div>
                  <input ref={commentImportRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) handleCommentImport(file) }} />

                  <button
                    type="button"
                    onClick={saveAllComments}
                    disabled={commentStudents.every(s => s.saved) || savingCommentId !== null}
                    className="px-3 py-1.5 text-xs font-semibold rounded transition-all cursor-pointer disabled:opacity-40"
                    style={{
                      background: theme.textPrimary,
                      color: theme.cardBg,
                      borderRadius: '4px'
                    }}
                  >
                    <FontAwesomeIcon icon={faSave} className="mr-1.5 text-[11px]" />
                    Save All
                  </button>
                </div>
              </div>
            )}

            {/* Loading */}
            {loadingComments && (
              <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-2" />
                <p className="text-xs">Loading students...</p>
              </div>
            )}

            {/* Empty / prompt states */}
            {!loadingComments && !commentSemester && (
              <div className="p-12 text-center border border-dashed rounded" style={{ borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                <FontAwesomeIcon icon={faComments} className="text-2xl mb-2 opacity-30" />
                <p className="text-xs uppercase tracking-wider">Select subject, class, and semester to start writing comments.</p>
              </div>
            )}

            {commentSemester && !loadingComments && commentStudents.length === 0 && (
              <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                <p className="text-xs uppercase tracking-wider">No students found in this class.</p>
              </div>
            )}

            {/* Student list */}
            {!loadingComments && commentStudents.length > 0 && (
              <div className="space-y-4">
                {commentStudents.map((student, idx) => {
                  const isUnsaved = !student.saved
                  return (
                    <div
                      key={student.user_id}
                      className="p-4 rounded border transition-all"
                      style={{
                        borderColor: isUnsaved ? (isDark ? 'rgba(245, 158, 11, 0.35)' : '#F5E6B3') : theme.border,
                        borderRadius: '8px',
                        background: isUnsaved ? (isDark ? 'rgba(42, 38, 24, 0.4)' : '#FFFEFA') : theme.cardBg
                      }}
                    >
                      <div className="flex items-center justify-between mb-3 pb-2.5 border-b flex-wrap gap-2" style={{ borderColor: theme.border }}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-bold" style={{ color: theme.textSecondary }}>
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <h3 className="font-bold text-sm tracking-tight" style={{ color: theme.textPrimary }}>
                            {student.nama}
                          </h3>
                          {isUnsaved ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
                              unsaved
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                              saved ✓
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {/* AI Help button with custom tooltip */}
                          <div className="ai-tooltip-wrap">
                            <button
                              type="button"
                              onClick={() => { setCommentAiTarget({ user_id: student.user_id, nama: student.nama }); setCommentAiInput({ star1: '', star2: '', wish: '' }); setCommentAiResult(''); setCommentAiError(''); setCommentAiContradiction(null); setCommentAiModalOpen(true) }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold uppercase rounded border transition-colors cursor-pointer"
                              style={{
                                background: isDark ? '#2D1B4E' : '#F3E8FF',
                                borderColor: isDark ? 'rgba(196, 130, 255, 0.3)' : '#E9D5FF',
                                color: isDark ? '#D8B4FE' : '#6B21A8',
                                borderRadius: '4px'
                              }}
                            >
                              <FontAwesomeIcon icon={faWandMagicSparkles} className="text-[10px]" />
                              <span>AI Help</span>
                            </button>
                            <div className="ai-tooltip">{t('topicNew.mentorCommentTab.aiHelpTooltip')}</div>
                          </div>

                          {/* Refine button with custom tooltip */}
                          <div className={`ai-tooltip-wrap ${!student.comment_text?.trim() ? 'opacity-40 pointer-events-none' : ''}`}>
                            <button
                              type="button"
                              disabled={!student.comment_text?.trim()}
                              onClick={() => {
                                setRefineModalTarget({ user_id: student.user_id, nama: student.nama })
                                setRefineOriginal(student.comment_text || '')
                                setRefineResult(null)
                                setRefineError('')
                                setRefineModalOpen(true)
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold uppercase rounded border transition-colors cursor-pointer"
                              style={{
                                background: isDark ? '#3D2514' : '#FFF7ED',
                                borderColor: isDark ? 'rgba(254, 154, 75, 0.3)' : '#FED7AA',
                                color: isDark ? '#FDBA74' : '#C2410C',
                                borderRadius: '4px'
                              }}
                            >
                              <FontAwesomeIcon icon={faSliders} className="text-[10px]" />
                              <span>Refine</span>
                            </button>
                            <div className="ai-tooltip">{t('topicNew.mentorCommentTab.refineTooltip')}</div>
                          </div>

                          <button
                            type="button"
                            onClick={() => saveComment(student)}
                            disabled={student.saved || savingCommentId === student.user_id}
                            className="px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer disabled:opacity-40"
                            style={{
                              background: isUnsaved ? theme.textPrimary : theme.subtleBg,
                              color: isUnsaved ? theme.cardBg : theme.textSecondary,
                              borderColor: isUnsaved ? theme.textPrimary : theme.border,
                              borderRadius: '4px'
                            }}
                          >
                            {savingCommentId === student.user_id ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </div>

                      {/* Grade Summary Bento Subcard */}
                      {commentStudentGrades[student.user_id]?.length > 0 ? (
                        <div className="mb-3.5 p-3 rounded border" style={{ borderRadius: '6px', border: `1px solid ${theme.border}`, background: theme.subtleBg }}>
                          <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b" style={{ borderColor: theme.border }}>
                            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: theme.blueText }}>
                              [ASSESSMENT CRITERIA GRADES — SEMESTER {commentSemester}]
                            </span>
                          </div>

                          <div className="overflow-x-auto">
                            <table className="text-xs w-full border-collapse">
                              <thead>
                                <tr className="text-[10px] uppercase" style={{ color: theme.textSecondary }}>
                                  <th className="text-left py-1 pr-3 font-semibold">Assessment Title</th>
                                  <th className="text-center py-1 px-2 font-semibold w-10">Crit A</th>
                                  <th className="text-center py-1 px-2 font-semibold w-10">Crit B</th>
                                  <th className="text-center py-1 px-2 font-semibold w-10">Crit C</th>
                                  <th className="text-center py-1 px-2 font-semibold w-10">Crit D</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y" style={{ borderColor: theme.border }}>
                                {commentStudentGrades[student.user_id].map((g, gi) => (
                                  <tr key={gi}>
                                    <td className="py-1.5 pr-3 max-w-[240px] truncate font-medium" style={{ color: theme.textPrimary }} title={g.name}>{g.name}</td>
                                    <td className="text-center py-1.5 px-2 font-semibold" style={{ color: g.A !== null ? theme.blueText : theme.textSecondary }}>{g.A ?? '–'}</td>
                                    <td className="text-center py-1.5 px-2 font-semibold" style={{ color: g.B !== null ? theme.blueText : theme.textSecondary }}>{g.B ?? '–'}</td>
                                    <td className="text-center py-1.5 px-2 font-semibold" style={{ color: g.C !== null ? theme.blueText : theme.textSecondary }}>{g.C ?? '–'}</td>
                                    <td className="text-center py-1.5 px-2 font-semibold" style={{ color: g.D !== null ? theme.blueText : theme.textSecondary }}>{g.D ?? '–'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : commentSemester && commentStudentGrades[student.user_id] !== undefined ? (
                        <div className="mb-3.5 px-3 py-2 text-[11px] rounded border" style={{ borderRadius: '6px', border:`1px solid ${theme.border}`, background: theme.subtleBg, color: theme.textSecondary }}>
                          No assessment grades recorded yet for this semester.
                        </div>
                      ) : null}

                      {/* Comment Textarea */}
                      <div className="relative">
                        <textarea
                          value={student.comment_text}
                          onChange={(e) => updateCommentText(student.user_id, e.target.value)}
                          rows={4}
                          maxLength={630}
                          placeholder="Write your subject comment for this student..."
                          className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y transition-colors"
                          style={{
                            borderColor: theme.border,
                            borderRadius: '4px',
                            background: theme.inputBg,
                            color: theme.textPrimary,
                            lineHeight: 1.5
                          }}
                        />
                        <div className="text-[10px] text-right mt-1" style={{ color: (student.comment_text || '').length > 630 ? '#dc2626' : theme.textSecondary }}>
                          {(student.comment_text || '').length}/630
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* ── MENTOR COMMENT TAB (MINIMALIST-UI) ─────────────────────────────────── */}
        {activeTab === 'mentor' && isWaliKelas && (
          <div className="p-6 space-y-5">
            {/* Header */}
            <div className="pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3" style={{ borderColor: theme.border }}>
              <div>
                <p className="text-[11px] font-medium mb-1" style={{ color: theme.textSecondary }}>
                  Homeroom · Mentor Comments
                </p>
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.015em' }}>
                  {t('topicNew.mentorCommentTab.title') || 'Homeroom Mentor Comments'}
                </h2>
                <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                  {t('topicNew.mentorCommentTab.subtitle') || 'Write semester homeroom comments and record attendance summary for each student in your class.'}
                </p>
              </div>
            </div>

            {/* Filter Bento Card */}
            <div className="p-3.5 rounded border" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {/* 1. Tahun Ajaran */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    1. {t('topicNew.mentorCommentTab.yearLabel') || 'Academic Year'}
                  </label>
                  <select
                    value={mentorYear}
                    onChange={(e) => {
                      setMentorYear(e.target.value)
                      setMentorKelas('')
                    }}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  >
                    <option value="">{t('topicNew.mentorCommentTab.selectYear') || 'Select Academic Year'}</option>
                    {yearOptions.map(y => (
                      <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
                    ))}
                  </select>
                </div>

                {/* 2. Kelas */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    2. {t('topicNew.mentorCommentTab.classLabel') || 'Class'}
                  </label>
                  <select
                    value={mentorKelas}
                    onChange={(e) => handleMentorKelasChange(e.target.value)}
                    disabled={!mentorYear}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px', opacity: !mentorYear ? 0.5 : 1 }}
                  >
                    <option value="">{!mentorYear ? (t('topicNew.mentorCommentTab.selectYearFirst') || 'Select academic year first') : t('topicNew.mentorCommentTab.selectClass')}</option>
                    {mentorKelasOptions.map(k => (
                      <option key={k.kelas_id} value={k.kelas_id}>{k.kelas_nama}</option>
                    ))}
                  </select>
                </div>

                {/* 3. Semester */}
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    3. {t('topicNew.mentorCommentTab.semesterLabel') || 'Semester'}
                  </label>
                  <div className="flex gap-2">
                    {[1, 2].map(sem => {
                      const isSelected = mentorSemester === String(sem)
                      return (
                        <button
                          key={sem}
                          type="button"
                          disabled={!mentorKelas}
                          onClick={() => handleMentorSemesterChange(String(sem))}
                          className="flex-1 py-1.5 px-3 text-xs font-semibold rounded border transition-all cursor-pointer disabled:opacity-40"
                          style={{
                            background: isSelected ? theme.textPrimary : theme.subtleBg,
                            color: isSelected ? theme.cardBg : theme.textSecondary,
                            borderColor: isSelected ? theme.textPrimary : theme.border,
                            borderRadius: '4px'
                          }}
                        >
                          Semester {sem}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Save All & Actions Toolbar */}
            {mentorStudents.length > 0 && (
              <div className="p-3 rounded border flex flex-col sm:flex-row items-center justify-between gap-3" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                    {mentorStudents.length} {mentorStudents.length !== 1 ? t('topicNew.mentorCommentTab.studentsPlural') : t('topicNew.mentorCommentTab.students')}
                  </span>
                  {mentorStudents.filter(s => !s.saved).length > 0 ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
                      {mentorStudents.filter(s => !s.saved).length} {t('topicNew.mentorCommentTab.unsaved')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                      all saved ✓
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap justify-end w-full sm:w-auto">
                  <div className="ai-tooltip-wrap">
                    <button
                      type="button"
                      onClick={downloadMentorCommentTemplate}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded border flex items-center gap-1.5 transition-colors cursor-pointer"
                      style={{ border: `1px solid ${theme.border}`, borderRadius: '4px', background: theme.subtleBg, color: theme.blueText }}
                    >
                      <FontAwesomeIcon icon={faFileAlt} className="text-[11px]" />
                      <span>Template</span>
                    </button>
                    <div className="ai-tooltip">{t('topicNew.mentorCommentTab.downloadTemplateTooltip')}</div>
                  </div>

                  <div className="ai-tooltip-wrap">
                    <button
                      type="button"
                      onClick={() => mentorImportRef.current?.click()}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded border flex items-center gap-1.5 transition-colors cursor-pointer"
                      style={{ border: `1px solid ${theme.border}`, borderRadius: '4px', background: theme.subtleBg, color: theme.textPrimary }}
                    >
                      <FontAwesomeIcon icon={faPaperPlane} className="text-[11px]" />
                      <span>Import Excel</span>
                    </button>
                    <div className="ai-tooltip">{t('topicNew.mentorCommentTab.importExcelTooltip')}</div>
                  </div>
                  <input ref={mentorImportRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) handleMentorCommentImport(file) }} />

                  <button
                    type="button"
                    onClick={saveAllMentorComments}
                    disabled={mentorStudents.every(s => s.saved) || savingMentorCommentId !== null}
                    className="px-3 py-1.5 text-xs font-semibold rounded transition-all cursor-pointer disabled:opacity-40"
                    style={{
                      background: theme.textPrimary,
                      color: theme.cardBg,
                      borderRadius: '4px'
                    }}
                  >
                    <FontAwesomeIcon icon={faSave} className="mr-1.5 text-[11px]" />
                    {t('topicNew.mentorCommentTab.saveAll')}
                  </button>
                </div>
              </div>
            )}

            {/* Loading */}
            {loadingMentorComments && (
              <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-2" />
                <p className="text-xs">{t('topicNew.mentorCommentTab.loading') || 'Loading students...'}</p>
              </div>
            )}

            {/* Empty / prompt states */}
            {!loadingMentorComments && !mentorSemester && (
              <div className="p-12 text-center border border-dashed rounded" style={{ borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                <FontAwesomeIcon icon={faHouseUser} className="text-2xl mb-2 opacity-30" />
                <p className="text-xs uppercase tracking-wider">{t('topicNew.mentorCommentTab.selectPrompt') || 'Select class and semester to start writing mentor comments.'}</p>
              </div>
            )}

            {mentorSemester && !loadingMentorComments && mentorStudents.length === 0 && (
              <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                <p className="text-xs uppercase tracking-wider">{t('topicNew.mentorCommentTab.noStudents') || 'No students found in this class.'}</p>
              </div>
            )}

            {/* Student list */}
            {!loadingMentorComments && mentorStudents.length > 0 && (
              <div className="space-y-4">
                {mentorStudents.map((student, idx) => {
                  const isUnsaved = !student.saved
                  return (
                    <div
                      key={student.user_id}
                      className="p-4 rounded border transition-all"
                      style={{
                        borderColor: isUnsaved ? (isDark ? 'rgba(245, 158, 11, 0.35)' : '#F5E6B3') : theme.border,
                        borderRadius: '8px',
                        background: isUnsaved ? (isDark ? 'rgba(42, 38, 24, 0.4)' : '#FFFEFA') : theme.cardBg
                      }}
                    >
                      <div className="flex items-center justify-between mb-3 pb-2.5 border-b" style={{ borderColor: theme.border }}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-bold" style={{ color: theme.textSecondary }}>
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <h3 className="font-bold text-sm tracking-tight" style={{ color: theme.textPrimary }}>
                            {student.nama}
                          </h3>
                          {isUnsaved ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#FBF3DB] text-[#956400] border border-[#F5E6B3]">
                              unsaved
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                              saved ✓
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => saveMentorComment(student)}
                          disabled={student.saved || savingMentorCommentId === student.user_id}
                          className="px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer disabled:opacity-40"
                          style={{
                            background: isUnsaved ? theme.textPrimary : theme.subtleBg,
                            color: isUnsaved ? theme.cardBg : theme.textSecondary,
                            borderColor: isUnsaved ? theme.textPrimary : theme.border,
                            borderRadius: '4px'
                          }}
                        >
                          {savingMentorCommentId === student.user_id ? t('topicNew.mentorCommentTab.saving') : t('topicNew.mentorCommentTab.save')}
                        </button>
                      </div>

                      {/* Attendance 5-column Roster Grid */}
                      {student.attendanceAuto && (
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] font-medium" style={{ color: theme.textSecondary }}>
                            Attendance Summary · Auto-calculated from Daily Attendance (Semester {mentorSemester})
                          </span>
                        </div>
                      )}
                      <div className="grid grid-cols-5 gap-2 mb-3.5">
                        {[
                          { field: 'present', label: t('topicNew.mentorCommentTab.present') || 'Present', bg: isDark ? 'rgba(34, 197, 94, 0.18)' : '#DCFCE7', text: isDark ? '#4ADE80' : '#15803D', border: isDark ? '#22C55E' : '#86EFAC' },
                          { field: 'absent',  label: t('topicNew.mentorCommentTab.absent')  || 'Absent',  bg: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEE2E2', text: isDark ? '#F87171' : '#DC2626', border: isDark ? 'rgba(248, 113, 113, 0.4)' : '#FCA5A5' },
                          { field: 'late',    label: t('topicNew.mentorCommentTab.late')    || 'Late',    bg: isDark ? 'rgba(59, 130, 246, 0.15)' : '#DBEAFE', text: isDark ? '#60A5FA' : '#2563EB', border: isDark ? 'rgba(96, 165, 250, 0.4)' : '#93C5FD' },
                          { field: 'sick',    label: t('topicNew.mentorCommentTab.sick')    || 'Sick',    bg: isDark ? 'rgba(234, 179, 8, 0.15)' : '#FEF3C7', text: isDark ? '#FACC15' : '#D97706', border: isDark ? 'rgba(250, 204, 21, 0.4)' : '#FCD34D' },
                          { field: 'excused', label: t('topicNew.mentorCommentTab.excused') || 'Excused', bg: isDark ? 'rgba(168, 85, 247, 0.15)' : '#F3E8FF', text: isDark ? '#C084FC' : '#9333EA', border: isDark ? 'rgba(192, 132, 252, 0.4)' : '#D8B4FE' }
                        ].map(({ field, label, bg, text, border }) => (
                          <div key={field} className="p-2 rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, borderRadius: '4px' }}>
                            <label className="block text-[9px] font-bold uppercase tracking-wider mb-1 truncate text-center" style={{ color: theme.textSecondary }}>
                              {label}
                            </label>
                            <input
                              type="number"
                              min="0"
                              readOnly={Boolean(student.attendanceAuto)}
                              value={student[field]}
                              onChange={(e) => {
                                if (!student.attendanceAuto) updateMentorAttendance(student.user_id, field, e.target.value)
                              }}
                              onFocus={(e) => { if (!student.attendanceAuto) e.target.select() }}
                              className={`w-full py-1 text-xs text-center font-bold outline-none rounded border ${student.attendanceAuto ? 'cursor-default opacity-80' : ''}`}
                              style={{ background: student.attendanceAuto ? theme.subtleBg : theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                            />
                          </div>
                        ))}
                      </div>

                      {/* Comment Box */}
                      <div className="relative">
                        <textarea
                          value={student.comment_text}
                          onChange={(e) => updateMentorCommentText(student.user_id, e.target.value)}
                          rows={4}
                          maxLength={1500}
                          placeholder={t('topicNew.mentorCommentTab.commentPlaceholder') || 'Write your mentor comment for this student...'}
                          className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y transition-colors"
                          style={{
                            borderColor: theme.border,
                            borderRadius: '4px',
                            background: theme.inputBg,
                            color: theme.textPrimary,
                            lineHeight: 1.5
                          }}
                        />
                        <div className="text-[10px] text-right mt-1" style={{ color: theme.textSecondary }}>
                          {(student.comment_text || '').length}/1500
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* ── DAILY ATTENDANCE TAB (MINIMALIST-UI) ─────────────────────────────────── */}
        {activeTab === 'attendance' && isWaliKelas && (
          <div className="p-6 space-y-5">
            {/* Header */}
            <div className="pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3" style={{ borderColor: theme.border }}>
              <div>
                <p className="text-[11px] font-medium mb-1" style={{ color: theme.textSecondary }}>
                  Homeroom · Daily Attendance
                </p>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.015em' }}>
                    {t('topicNew.tabs.dailyAttendance') || 'Daily Attendance Roster'}
                  </h2>
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium tracking-wide"
                    style={{ background: theme.blueBg, color: theme.blueText }}
                  >
                    {t('topicNew.mentorCommentTab.dailyAttendance.beta') || 'Beta'}
                  </span>
                </div>
                <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                  {t('topicNew.mentorCommentTab.dailyAttendance.subtitle') || 'Record daily student attendance for your class. Select academic year and class to begin.'}
                </p>
              </div>
            </div>

            {/* Filter Bento Toolbar */}
            <div className="p-3.5 rounded border" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    1. {t('topicNew.mentorCommentTab.dailyAttendance.yearLabel') || t('topicNew.mentorCommentTab.yearLabel') || 'Academic Year'}
                  </label>
                  <select
                    value={mentorYear}
                    onChange={(e) => {
                      setMentorYear(e.target.value)
                      setMentorKelas('')
                    }}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  >
                    <option value="">{t('topicNew.mentorCommentTab.dailyAttendance.selectYear') || t('topicNew.mentorCommentTab.selectYear') || 'Select Academic Year'}</option>
                    {yearOptions.map(y => (
                      <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] uppercase block mb-1" style={{ color: theme.textSecondary }}>
                    2. {t('topicNew.mentorCommentTab.classLabel') || 'Class'}
                  </label>
                  <select
                    value={mentorKelas}
                    onChange={(e) => handleMentorKelasChange(e.target.value)}
                    disabled={!mentorYear}
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px', opacity: !mentorYear ? 0.5 : 1 }}
                  >
                    <option value="">{!mentorYear ? (t('topicNew.mentorCommentTab.dailyAttendance.selectYearFirst') || t('topicNew.mentorCommentTab.selectYearFirst') || 'Select academic year first') : t('topicNew.mentorCommentTab.selectClass')}</option>
                    {mentorKelasOptions.map(k => (
                      <option key={k.kelas_id} value={k.kelas_id}>{k.kelas_nama}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {!mentorKelas ? (
              <div className="p-12 text-center border border-dashed rounded" style={{ borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                <FontAwesomeIcon icon={faCalendarCheck} className="text-2xl mb-2 opacity-30" />
                <p className="text-xs uppercase tracking-wider">{t('topicNew.mentorCommentTab.dailyAttendance.selectClassFirst') || 'Select a class to view attendance roster.'}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Date Navigation & Actions Toolbar */}
                <div className="p-3 rounded border flex flex-col md:flex-row items-center justify-between gap-3" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
                  {/* Date Controls */}
                  <div className="flex items-center gap-1.5 flex-wrap w-full md:w-auto">
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(attendanceDate); d.setDate(d.getDate() - 1)
                        setAttendanceDate(d.toLocaleDateString('en-CA'))
                      }}
                      className="px-2.5 py-1.5 text-xs rounded border transition-colors cursor-pointer"
                      style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                    >
                      {t('topicNew.mentorCommentTab.dailyAttendance.yesterday') || '← Yesterday'}
                    </button>

                    <input
                      type="date"
                      value={attendanceDate}
                      onChange={e => setAttendanceDate(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded border outline-none font-bold"
                      style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                    />

                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(attendanceDate); d.setDate(d.getDate() + 1)
                        setAttendanceDate(d.toLocaleDateString('en-CA'))
                      }}
                      className="px-2.5 py-1.5 text-xs rounded border transition-colors cursor-pointer"
                      style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                    >
                      {t('topicNew.mentorCommentTab.dailyAttendance.tomorrow') || 'Tomorrow →'}
                    </button>
                  </div>

                  {/* Summary Metric Chips & Quick Action Buttons */}
                  <div className="flex items-center gap-2 flex-wrap justify-end w-full md:w-auto">
                    <button
                      type="button"
                      onClick={downloadDailyAttendanceExcel}
                      disabled={downloadingAttendanceExcel || !mentorKelas}
                      className="px-3 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer disabled:opacity-40 flex items-center gap-1.5"
                      style={{
                        background: isDark ? 'rgba(34, 197, 94, 0.15)' : '#DCFCE7',
                        borderColor: isDark ? '#22C55E' : '#86EFAC',
                        color: isDark ? '#4ADE80' : '#15803D',
                        borderRadius: '4px'
                      }}
                      title="Download rekap presensi per bulan dalam format Excel (.xlsx)"
                    >
                      <FontAwesomeIcon icon={downloadingAttendanceExcel ? faSpinner : faFileExcel} spin={downloadingAttendanceExcel} className="text-[11px]" />
                      <span>{downloadingAttendanceExcel ? (t('topicNew.mentorCommentTab.dailyAttendance.downloadingExcel') || 'Mengunduh...') : (t('topicNew.mentorCommentTab.dailyAttendance.downloadExcel') || 'Download Excel')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={clearAttendance}
                      disabled={attendanceStudents.length === 0 || loadingAttendance || Object.keys(attendanceRecords).length === 0}
                      className="px-3 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer disabled:opacity-40"
                      style={{
                        background: theme.redBg,
                        borderColor: isDark ? 'rgba(220, 133, 133, 0.25)' : '#F8C9CC',
                        color: theme.redText,
                        borderRadius: '4px'
                      }}
                    >
                      {t('topicNew.mentorCommentTab.dailyAttendance.clearData') || 'Clear Date'}
                    </button>

                    <button
                      type="button"
                      onClick={markAllHadir}
                      disabled={attendanceStudents.length === 0 || loadingAttendance}
                      className="px-3 py-1.5 text-xs font-semibold rounded transition-all cursor-pointer disabled:opacity-40"
                      style={{
                        background: theme.textPrimary,
                        color: theme.cardBg,
                        borderRadius: '4px'
                      }}
                    >
                      {t('topicNew.mentorCommentTab.dailyAttendance.markAllPresent') || '✓ All Present'}
                    </button>
                  </div>
                </div>

                {/* Student Attendance Table */}
                {loadingAttendance ? (
                  <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                    <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-2" />
                    <p className="text-xs">{t('topicNew.mentorCommentTab.dailyAttendance.loading') || 'Loading attendance data...'}</p>
                  </div>
                ) : attendanceStudents.length === 0 ? (
                  <div className="p-12 text-center border rounded" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary, borderRadius: '8px' }}>
                    <p className="text-xs">{t('topicNew.mentorCommentTab.dailyAttendance.noStudents') || 'No students in this class.'}</p>
                  </div>
                ) : (
                  <div className="rounded border overflow-hidden" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[780px] text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b text-[10px] font-bold uppercase tracking-wider" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
                            <th className="py-3 px-3 w-10 text-center">{t('topicNew.mentorCommentTab.dailyAttendance.colNo') || '#'}</th>
                            <th className="py-3 px-4 min-w-[190px] max-w-[240px]">{t('topicNew.mentorCommentTab.dailyAttendance.colName') || 'STUDENT NAME'}</th>
                            <th className="py-3 px-4 min-w-[360px] text-center">{t('topicNew.mentorCommentTab.dailyAttendance.colStatus') || 'STATUS'}</th>
                            <th className="py-3 px-4 min-w-[270px]">
                            <div className="flex items-center justify-between gap-2">
                              <span>{t('topicNew.mentorCommentTab.dailyAttendance.colNote') || 'NOTE / DETAILS'}</span>
                              <span className="text-[9px] font-normal opacity-70 tracking-normal uppercase">
                                {t('topicNew.mentorCommentTab.dailyAttendance.colTotalAttendance') || 'TOTAL MASUK'}
                              </span>
                            </div>
                          </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y" style={{ borderColor: theme.border }}>
                          {attendanceStudents.map((student, idx) => {
                            const rec = attendanceRecords[student.detail_siswa_id]
                            const currentStatus = rec?.status || ''
                            const isSaving = savingAttendanceId === student.detail_siswa_id
                            const stats = attendanceStats[student.detail_siswa_id] || { total_masuk: 0, total_hari: 0, hadir: 0, terlambat: 0, sakit: 0, ijin: 0, tidak_hadir: 0, persentase: 0 }
                            const totalMasuk = stats.total_masuk || 0
                            const totalHari = stats.total_hari || 0
                            const isAlwaysPresent = totalHari > 0 && totalMasuk === totalHari
                            const statusOptions = [
                              { value: 'hadir',        label: t('topicNew.mentorCommentTab.dailyAttendance.statusHadir')        || 'Present',     bg: isDark ? 'rgba(34, 197, 94, 0.18)' : '#DCFCE7', color: isDark ? '#4ADE80' : '#15803D', border: isDark ? '#22C55E' : '#86EFAC' },
                              { value: 'tidak_hadir',  label: t('topicNew.mentorCommentTab.dailyAttendance.statusTidakHadir')  || 'Absent',      bg: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEE2E2', color: isDark ? '#F87171' : '#DC2626', border: isDark ? 'rgba(248, 113, 113, 0.4)' : '#FCA5A5' },
                              { value: 'ijin',         label: t('topicNew.mentorCommentTab.dailyAttendance.statusIjin')         || 'Excused',     bg: isDark ? 'rgba(234, 179, 8, 0.15)' : '#FEF3C7', color: isDark ? '#FACC15' : '#D97706', border: isDark ? 'rgba(250, 204, 21, 0.4)' : '#FCD34D' },
                              { value: 'sakit',        label: t('topicNew.mentorCommentTab.dailyAttendance.statusSakit')        || 'Sick',        bg: isDark ? 'rgba(249, 115, 22, 0.15)' : '#FFEDD5', color: isDark ? '#FB923C' : '#C2410C', border: isDark ? 'rgba(251, 146, 60, 0.4)' : '#FDBA74' },
                              { value: 'terlambat',    label: t('topicNew.mentorCommentTab.dailyAttendance.statusTerlambat')    || 'Late',        bg: isDark ? 'rgba(59, 130, 246, 0.15)' : '#DBEAFE', color: isDark ? '#60A5FA' : '#2563EB', border: isDark ? 'rgba(96, 165, 250, 0.4)' : '#93C5FD' },
                              { value: 'pulang_cepat', label: t('topicNew.mentorCommentTab.dailyAttendance.statusPulangCepat') || 'Early Leave',  bg: isDark ? 'rgba(168, 85, 247, 0.15)' : '#F3E8FF', color: isDark ? '#C084FC' : '#9333EA', border: isDark ? 'rgba(192, 132, 252, 0.4)' : '#D8B4FE' },
                            ]

                            return (
                              <tr
                                key={student.detail_siswa_id}
                                className="transition-colors"
                                style={{ background: 'transparent' }}
                                onMouseEnter={e => e.currentTarget.style.background = theme.subtleBg}
                                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                              >
                                <td className="py-2.5 px-3 text-[11px] text-center" style={{ color: theme.textSecondary }}>
                                  {String(idx + 1).padStart(2, '0')}
                                </td>
                                <td className="py-2.5 px-4 min-w-[190px] max-w-[240px]">
                                  <div className="font-semibold flex items-center gap-2 whitespace-nowrap overflow-hidden text-ellipsis" style={{ color: theme.textPrimary }} title={student.nama}>
                                    <span className="truncate">{student.nama}</span>
                                    {isSaving && <FontAwesomeIcon icon={faSpinner} spin className="text-[10px] shrink-0" style={{ color: theme.blueText }} />}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 min-w-[360px]">
                                  <div className="flex items-center gap-1 justify-center whitespace-nowrap flex-nowrap">
                                    {statusOptions.map(opt => {
                                      const isSelected = currentStatus === opt.value
                                      return (
                                        <button
                                          key={opt.value}
                                          type="button"
                                          disabled={isSaving}
                                          onClick={() => saveSingleAttendance(student.detail_siswa_id, opt.value, rec?.keterangan || '')}
                                          className="px-2 py-1 text-[9.5px] font-bold uppercase tracking-tight rounded shrink-0 transition-all cursor-pointer"
                                          style={{
                                            background: isSelected ? opt.bg : theme.subtleBg,
                                            color: isSelected ? opt.color : theme.textSecondary,
                                            border: `1px solid ${isSelected ? opt.border : theme.border}`,
                                            borderRadius: '4px',
                                            opacity: isSaving ? 0.6 : 1,
                                          }}
                                        >
                                          {opt.label}
                                        </button>
                                      )
                                    })}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 min-w-[270px]">
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={rec?.keterangan || ''}
                                      placeholder={t('topicNew.mentorCommentTab.dailyAttendance.notePlaceholder') || 'Optional note...'}
                                      onChange={e => setAttendanceRecords(prev => ({
                                        ...prev,
                                        [student.detail_siswa_id]: { ...(prev[student.detail_siswa_id] || {}), keterangan: e.target.value }
                                      }))}
                                      onBlur={e => {
                                        if (currentStatus) saveSingleAttendance(student.detail_siswa_id, currentStatus, e.target.value)
                                      }}
                                      className="flex-1 min-w-[110px] px-2.5 py-1 text-xs rounded border outline-none transition-colors"
                                      style={{ border: `1px solid ${theme.border}`, borderRadius: '4px', background: theme.inputBg, color: theme.textPrimary }}
                                    />
                                    {totalHari > 0 ? (
                                      <div
                                        className="shrink-0 px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 cursor-help border transition-all select-none"
                                        style={{
                                          background: isAlwaysPresent
                                            ? (isDark ? 'rgba(34, 197, 94, 0.18)' : '#DCFCE7')
                                            : (stats.persentase >= 80
                                                ? (isDark ? 'rgba(59, 130, 246, 0.15)' : '#DBEAFE')
                                                : (isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEE2E2')),
                                          color: isAlwaysPresent
                                            ? (isDark ? '#4ADE80' : '#15803D')
                                            : (stats.persentase >= 80
                                                ? (isDark ? '#60A5FA' : '#2563EB')
                                                : (isDark ? '#F87171' : '#DC2626')),
                                          borderColor: isAlwaysPresent
                                            ? (isDark ? '#22C55E' : '#86EFAC')
                                            : (stats.persentase >= 80
                                                ? (isDark ? 'rgba(96, 165, 250, 0.4)' : '#93C5FD')
                                                : (isDark ? 'rgba(248, 113, 113, 0.4)' : '#FCA5A5')),
                                          borderRadius: '4px',
                                        }}
                                        title={`Masuk: ${totalMasuk}/${totalHari} hari (${stats.persentase}%)${isAlwaysPresent ? ' • Selalu Masuk' : ''}\nRincian:\n• Hadir (Tepat Waktu): ${stats.hadir || 0}\n• Terlambat: ${stats.terlambat || 0}\n• Ijin: ${stats.ijin || 0}\n• Sakit: ${stats.sakit || 0}\n• Tidak Hadir (Alfa): ${stats.tidak_hadir || 0}`}
                                      >
                                        <span>{totalMasuk}/{totalHari} hari</span>
                                        {isAlwaysPresent ? (
                                          <span className="text-[9.5px] font-sans font-bold" title="Selalu masuk">✓</span>
                                        ) : (
                                          <span className="text-[9.5px] font-sans font-normal opacity-75">({stats.persentase}%)</span>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="shrink-0 text-[10px] opacity-40 px-1.5 py-0.5" style={{ color: theme.textSecondary }} title="Belum ada riwayat absensi">
                                        0/0 hari
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'community_project' && (
          <CommunityProjectTab
            currentUserId={currentUserId}
            isAdmin={isAdmin}
          />
        )}

        {activeTab === 'report' && (
          <div className="p-6 space-y-5">
            {/* Unified Minimalist Header + Mode Switcher */}
            <div className="pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3" style={{ borderColor: theme.border }}>
              <div>
                <p className="text-[11px] font-medium mb-1" style={{ color: theme.textSecondary }}>
                  MYP Portal · Reports
                </p>
                <h2 className="text-lg font-semibold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.015em' }}>
                  {t('topicNew.report.title')}
                </h2>
                <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                  {t('topicNew.report.subtitle')}
                </p>
              </div>

              {/* Segmented Mode Switcher */}
              <div
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-md border self-start sm:self-auto"
                style={{ background: theme.subtleBg, borderColor: theme.border }}
              >
                <button
                  type="button"
                  onClick={() => setReportMode('single')}
                  className="px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer"
                  style={{
                    background: reportMode === 'single' ? theme.textPrimary : 'transparent',
                    color: reportMode === 'single' ? theme.cardBg : theme.textSecondary
                  }}
                >
                  {t('topicNew.report.modeSingle')}
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode('class')}
                  className="px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer"
                  style={{
                    background: reportMode === 'class' ? theme.textPrimary : 'transparent',
                    color: reportMode === 'class' ? theme.cardBg : theme.textSecondary
                  }}
                >
                  {t('topicNew.report.modeClass')}
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode('unit_recap')}
                  className="px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer flex items-center gap-1.5"
                  style={{
                    background: reportMode === 'unit_recap' ? theme.textPrimary : 'transparent',
                    color: reportMode === 'unit_recap' ? theme.cardBg : theme.textSecondary
                  }}
                >
                  <FontAwesomeIcon icon={faTableList} className="text-[11px]" />
                  <span>Unit Grade Recap</span>
                </button>
              </div>
            </div>

            {reportMode === 'unit_recap' ? (
              <UnitGradeRecap
                theme={theme}
                isDark={isDark}
                reportYears={reportYears}
                reportFilters={reportFilters}
                handleReportFilterChange={handleReportFilterChange}
                reportKelasOptions={reportKelasOptions}
                supabase={supabase}
                isAdmin={isAdmin}
                currentUserId={currentUserId}
              />
            ) : (
              <>
                {/* Filters Card */}
                <div className="p-4 rounded-lg border" style={{ background: theme.cardBg, borderColor: theme.border }}>
                  <div className={`grid grid-cols-1 gap-4 ${reportMode === 'single' ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
                    {/* Year Filter */}
                    <div>
                      <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textSecondary }}>{t('topicNew.report.yearLabel')}</label>
                      <select
                        value={reportFilters.year}
                        onChange={(e) => handleReportFilterChange('year', e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md focus:outline-none"
                        style={{ border: `1px solid ${theme.border}`, background: theme.inputBg, color: theme.textPrimary }}
                      >
                        <option value="">{t('topicNew.report.selectYear')}</option>
                        {reportYears.map(year => (
                          <option key={year.year_id} value={year.year_id}>{year.year_name}</option>
                        ))}
                      </select>
                    </div>
                    
                    {/* Kelas Filter */}
                    <div>
                      <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textSecondary }}>{t('topicNew.report.classLabel')}</label>
                      <select
                        value={reportFilters.kelas}
                        onChange={(e) => handleReportFilterChange('kelas', e.target.value)}
                        disabled={!reportFilters.year}
                        className="w-full px-3 py-2 text-xs rounded-md focus:outline-none"
                        style={{ border: `1px solid ${theme.border}`, background: theme.inputBg, color: theme.textPrimary, opacity: !reportFilters.year ? 0.5 : 1 }}
                      >
                        <option value="">
                          {!reportFilters.year ? t('topicNew.report.selectYearFirst') : (reportKelasOptions.length === 0 ? t('topicNew.report.noClasses') : t('topicNew.report.selectClass'))}
                        </option>
                        {reportKelasOptions.map(kelas => (
                          <option key={kelas.kelas_id} value={kelas.kelas_id}>{kelas.kelas_nama}</option>
                        ))}
                      </select>
                    </div>
                    
                    {/* Semester Filter */}
                    <div>
                      <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textSecondary }}>{t('topicNew.report.semesterLabel')}</label>
                      <select
                        value={reportFilters.semester}
                        onChange={(e) => handleReportFilterChange('semester', e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md focus:outline-none"
                        style={{ border: `1px solid ${theme.border}`, background: theme.inputBg, color: theme.textPrimary }}
                      >
                        <option value="">{t('topicNew.report.selectSemester')}</option>
                        <option value="1">{t('topicNew.fields.semester1')}</option>
                        <option value="2">{t('topicNew.fields.semester2')}</option>
                      </select>
                    </div>
                    
                    {/* Student Filter */}
                    {reportMode === 'single' && (
                      <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textSecondary }}>{t('topicNew.report.studentLabel')}</label>
                        <select
                          value={reportFilters.student}
                          onChange={(e) => handleReportFilterChange('student', e.target.value)}
                          disabled={!reportFilters.kelas || loadingReportStudents}
                          className="w-full px-3 py-2 text-xs rounded-md focus:outline-none"
                          style={{ border: `1px solid ${theme.border}`, background: theme.inputBg, color: theme.textPrimary, opacity: (!reportFilters.kelas || loadingReportStudents) ? 0.5 : 1 }}
                        >
                          <option value="">
                            {loadingReportStudents ? t('topicNew.fields.loading') : !reportFilters.kelas ? t('topicNew.report.selectClassFirst') : t('topicNew.report.selectStudent')}
                          </option>
                          {reportStudents.map(student => (
                            <option key={student.detail_siswa_id} value={student.detail_siswa_id}>{student.nama}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Class mode info banner */}
                  {reportMode === 'class' && reportStudents.length > 0 && reportFilters.kelas && (
                    <div className="mt-3 px-3 py-2 text-xs rounded-md border" style={{ background: theme.greenBg, borderColor: theme.border, color: theme.greenText }}>
                      {t('topicNew.report.classInfoBanner', { count: reportStudents.length })}
                    </div>
                  )}

                  {/* Community Project page toggle */}
                  <div className="mt-4 flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="includeCpPage"
                      checked={includeCpPage}
                      onChange={e => setIncludeCpPage(e.target.checked)}
                      className="w-3.5 h-3.5 cursor-pointer rounded"
                      style={{ accentColor: theme.textPrimary }}
                    />
                    <label htmlFor="includeCpPage" className="text-xs cursor-pointer select-none" style={{ color: theme.textBody }}>
                      Include <strong>Community Project</strong> page
                    </label>
                  </div>
                  
                  <div className="mt-4 flex flex-col gap-3">
                    {/* Progress bar for batch generation */}
                    {loadingReport && batchProgress.total > 0 && (
                      <div className="p-3 rounded-md border" style={{ background: theme.subtleBg, borderColor: theme.border }}>
                        <div className="flex items-center justify-between text-xs mb-2">
                          <span className="font-medium tabular-nums" style={{ color: theme.textBody }}>
                            {t('topicNew.report.progressText', { current: batchProgress.current, total: batchProgress.total })}
                          </span>
                          <span className="truncate ml-2 max-w-[200px]" style={{ color: theme.textSecondary }}>
                            {batchProgress.name}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-sm" style={{ background: theme.border }}>
                          <div
                            className="h-1.5 rounded-sm transition-all duration-300"
                            style={{ width: `${(batchProgress.current / batchProgress.total) * 100}%`, background: theme.textPrimary }}
                          />
                        </div>
                      </div>
                    )}
                    <div className="flex justify-end">
                      {reportMode === 'class' ? (
                        <button
                          onClick={generateAllReports}
                          disabled={!reportFilters.kelas || !reportFilters.semester || reportStudents.length === 0 || loadingReport}
                          className="flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer"
                          style={{ background: theme.textPrimary, color: theme.cardBg, opacity: (!reportFilters.kelas || !reportFilters.semester || reportStudents.length === 0 || loadingReport) ? 0.45 : 1 }}
                        >
                          {loadingReport && batchProgress.total > 0 ? (
                            <><FontAwesomeIcon icon={faSpinner} spin />{t('topicNew.report.generating')}</>
                          ) : (
                            <><FontAwesomeIcon icon={faPrint} />{t('topicNew.report.downloadAllButton')}</>
                          )}
                        </button>
                      ) : (
                        <button
                          onClick={() => setShowReportPreviewModal(true)}
                          disabled={!reportFilters.kelas || !reportFilters.student || loadingReport}
                          className="flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer"
                          style={{ background: theme.textPrimary, color: theme.cardBg, opacity: (!reportFilters.kelas || !reportFilters.student || loadingReport) ? 0.45 : 1 }}
                        >
                          <FontAwesomeIcon icon={faEye} />{t('topicNew.report.previewButton')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                
                {/* Info Box */}
                <div className="p-4 rounded-lg border" style={{ background: theme.cardBgAlt, borderColor: theme.border }}>
                  <div className="flex items-start gap-2.5">
                    <FontAwesomeIcon icon={faInfoCircle} className="text-xs mt-0.5 shrink-0" style={{ color: theme.textSecondary }} />
                    <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>{t('topicNew.report.infoText')}</p>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Toddle-Style WYSIWYG IB Unit Planner Document Editor */}
      {modalOpen && selectedTopic && (
        <UnitPlannerDocumentEditor
          isOpen={modalOpen}
          onClose={() => {
            setModalOpen(false)
            setIsAddMode(false)
            setCurrentStep(0)
          }}
          isAddMode={isAddMode}
          selectedTopic={selectedTopic}
          setSelectedTopic={setSelectedTopic}
          wizardAssessment={wizardAssessment}
          setWizardAssessment={setWizardAssessment}
          topicAssessment={topicAssessment}
          wizardCriteria={wizardCriteria}
          wizardStrands={wizardStrands}
          wizardRubrics={wizardRubrics}
          loadingStrands={loadingStrands}
          subjects={subjects}
          allKelas={wizardKelasOptions}
          allKelasRaw={allowedKelasRaw}
          yearOptions={yearOptions}
          wizardYear={wizardYear}
          onWizardYearChange={(yr) => {
            setWizardYear(yr)
            setSelectedTopic(prev => ({ ...prev, topic_kelas_id: '', topic_subject_id: '' }))
            setSubjectsForSelectedKelas([])
            setWizardCriteria([])
            setWizardStrands([])
            setWizardRubrics([])
            setWizardAssessment(prev => ({ ...prev, selected_criteria: [], assessment_tsc: {} }))
          }}
          onKelasChange={(kelasId) => {
            setSelectedTopic(prev => ({ ...prev, topic_kelas_id: kelasId, topic_subject_id: '' }))
            setSubjectsForSelectedKelas([])
            setWizardCriteria([])
            setWizardStrands([])
            setWizardRubrics([])
            setWizardAssessment(prev => ({ ...prev, selected_criteria: [], assessment_tsc: {} }))
            if (kelasId) fetchSubjectsForKelas(kelasId)
          }}
          subjectsForSelectedKelas={subjectsForSelectedKelas}
          keyConcepts={keyConcepts}
          globalContexts={globalContexts}
          globalContextExplorations={globalContextExplorations}
          learnerProfiles={learnerProfiles}
          saving={saving}
          onSave={(isDraft) => isAddMode ? saveNewTopic(isDraft) : updateExistingTopic(isDraft)}
          onExportPDF={selectedTopic?.topic_id ? () => handleGeneratePDF(selectedTopic) : null}
          onExportAssessmentPDF={handleGenerateAssessmentPDF}
          aiLoading={aiLoading}
          openAiInputModal={openAiInputModal}
          requestAiHelp={requestAiHelp}
          requestAiHelpAtl={requestAiHelpAtl}
          requestAiHelpTSC={requestAiHelpTSC}
          fetchCriteriaForSubject={fetchCriteriaForSubject}
          fetchStrandsForCriteria={fetchStrandsForCriteria}
          t={t}
          isDark={isDark}
          theme={theme}
        />
      )}

      {/* Standalone AI Input Modal Dialog */}
      {aiInputModalOpen && !aiResultModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs" onClick={() => setAiInputModalOpen(false)}>
          <div className="bg-white dark:bg-stone-900 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
                    <div className="px-6 py-4 border-b border-gray-200 bg-purple-50 flex-shrink-0 rounded-t-2xl">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-semibold text-gray-900">
                          {aiHelpType === 'inquiryQuestion' ? 'AI Help for Inquiry Question' : t('topicNew.aiHelp.title')}
                        </h2>
                        <button
                          onClick={() => setAiInputModalOpen(false)}
                          className="inline-flex items-center justify-center rounded-md p-2 text-gray-500 hover:bg-gray-100"
                        >
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    </div>
                    <div className="px-6 py-4 space-y-4 flex-1 overflow-y-auto">
                      <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-2">
                          {aiHelpType === 'inquiryQuestion' 
                            ? 'What aspects or angles do you want the inquiry question to explore?' 
                            : t('topicNew.aiHelp.inputLabel')}
                        </label>
                        <textarea
                          value={aiUserInput}
                          onChange={(e) => {
                            setAiUserInput(e.target.value)
                            setAiError('')
                          }}
                          className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                          rows={6}
                          placeholder={aiHelpType === 'inquiryQuestion'
                            ? 'Example: Focus on environmental impact, sustainability, real-world applications...'
                            : t('topicNew.aiHelp.inputPlaceholder')}
                        />
                        <p className="text-xs text-gray-500 mt-1">
                          {aiHelpType === 'inquiryQuestion'
                            ? '💡 Describe the focus areas, themes, or perspectives you want students to explore through the inquiry question'
                            : t('topicNew.aiHelp.inputHint')}
                        </p>
                        {aiError && (
                          <p className="text-sm text-red-600 mt-2">{aiError}</p>
                        )}
                      </div>
                    </div>

                    <div className="px-6 py-4 border-t border-gray-200 flex-shrink-0 bg-gray-50 rounded-b-2xl flex items-center justify-between">
                      <button
                        onClick={() => setAiInputModalOpen(false)}
                        className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors"
                      >
                        {t('topicNew.buttons.cancel')}
                      </button>
                      <button
                        onClick={() => requestAiHelp(aiHelpType)}
                        className="px-4 py-2 text-white bg-purple-600 hover:bg-purple-700 rounded-xl transition-colors inline-flex items-center gap-2"
                      >
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M10 3.5a1.5 1.5 0 013 0V4a1 1 0 001 1h3a1 1 0 011 1v3a1 1 0 01-1 1h-.5a1.5 1.5 0 000 3h.5a1 1 0 011 1v3a1 1 0 01-1 1h-3a1 1 0 01-1-1v-.5a1.5 1.5 0 00-3 0v.5a1 1 0 01-1 1H6a1 1 0 01-1-1v-3a1 1 0 00-1-1h-.5a1.5 1.5 0 010-3H4a1 1 0 001-1V6a1 1 0 011-1h3a1 1 0 001-1v-.5z" />
                        </svg>
                        {t('topicNew.buttons.requestAiHelp')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
                
              {/* Standalone AI Result SlideOver Drawer */}
              {aiResultModalOpen && (
                <SlideOver
                  isOpen={true}
                  inline={false}
                  onClose={() => setAiResultModalOpen(false)}
                  title={aiHelpType === 'inquiryQuestion' ? 'AI Suggestions: Inquiry Questions' : aiHelpType === 'keyConcept' ? 'AI Suggestions: Key Concepts' : aiHelpType === 'relatedConcept' ? 'AI Suggestions: Related Concepts' : aiHelpType === 'globalContext' ? 'AI Suggestions: Global Context' : aiHelpType === 'conceptualUnderstanding' ? 'AI Suggestions: Conceptual Understanding' : aiHelpType === 'statement' ? 'AI Suggestions: Statement of Inquiry' : aiHelpType === 'learnerProfile' ? 'AI Suggestions: Learner Profile' : aiHelpType === 'serviceLearning' ? 'AI Suggestions: Service Learning' : aiHelpType === 'formativeAssessment' ? 'AI Suggestions: Formative Assessment' : aiHelpType === 'atl' ? 'AI Suggestions: ATL Skills' : aiHelpType === 'resources' ? 'AI Suggestions: Resources' : aiHelpType === 'assessmentName' ? 'AI Suggestions: Assessment Details' : aiHelpType === 'assessmentRelationship' ? 'AI Suggestions: Assessment Relationship' : 'AI Suggestions: Unit Title'}
                  size="lg"
                >
                    <div className="flex flex-col h-full">
                      <div 
                        ref={aiScrollRef} 
                        className="flex-1 overflow-y-auto p-4"
                        style={{ 
                          overflowAnchor: 'none', 
                          scrollBehavior: 'auto',
                          willChange: 'scroll-position'
                        }}
                      >
                        {aiLoading && (
                          <div className="flex flex-col items-center justify-center py-12 px-6">
                            <FontAwesomeIcon icon={faSpinner} className="text-purple-600 text-4xl mb-4 animate-spin" />
                            <p className="text-gray-800 font-semibold text-lg mb-2">{t('topicNew.aiHelp.loading')}</p>
                            <p className="text-gray-500 text-sm text-center max-w-md">
                              {t('topicNew.aiHelp.loadingMessage')}
                            </p>
                          </div>
                        )}

                        {!aiLoading && aiItems.length > 0 && (
                          <div className="space-y-4">
                            {aiItems.map((item) => {
                              // Remove bold formatting (**text**) from AI response
                              const cleanOption = (item.option || '').replace(/\*\*/g, '')
                              const cleanText = (item.text || '').replace(/\*\*/g, '')
                              const cleanReason = (item.reason || '').replace(/\*\*/g, '')
                              const cleanLink = (item.link || '').replace(/\*\*/g, '')
                              // Assessment details fields
                              const cleanConceptualUnderstanding = (item.conceptual_understanding || '').replace(/\*\*/g, '')
                              const cleanTaskDescription = (item.task_description || '').replace(/\*\*/g, '')
                              const cleanInstructions = (item.instructions || '').replace(/\*\*/g, '')
                              const titleToUse = cleanOption || cleanText || ''

                              return (
                                <div 
                                  key={item.index} 
                                  className={`border rounded-lg p-4 transition-colors ${
                                    (selectedInquiryQuestions.includes(item.index) && aiHelpType === 'inquiryQuestion') ||
                                    (selectedKeyConcepts.includes(item.index) && aiHelpType === 'keyConcept') ||
                                    (selectedRelatedConcepts.includes(item.index) && aiHelpType === 'relatedConcept') ||
                                    (selectedGlobalContexts.includes(item.index) && aiHelpType === 'globalContext') ||
                                    (selectedStatements.includes(item.index) && aiHelpType === 'statement') || (selectedConceptualUnderstanding.includes(item.index) && aiHelpType === 'conceptualUnderstanding') || (selectedLearnerProfiles.includes(item.index) && aiHelpType === 'learnerProfile') || (selectedServiceLearning.includes(item.index) && aiHelpType === 'serviceLearning') || (selectedFormativeAssessment.includes(item.index) && aiHelpType === 'formativeAssessment') || (selectedAtlSkills.includes(item.id) && aiHelpType === 'atl') || (selectedResources.includes(item.index) && aiHelpType === 'resources')
                                      ? 'border-purple-500 bg-purple-50'
                                      : 'border-gray-200 bg-white hover:border-purple-300'
                                  }`}
                                  onClick={(e) => {
                                    // Prevent any click on card from scrolling
                                    if (e.target.type !== 'checkbox') {
                                      e.preventDefault()
                                    }
                                  }}
                                >
                                  <div className="flex items-start justify-between mb-3">
                                    <div className="flex items-center gap-2">
                                      {(aiHelpType === 'inquiryQuestion' || aiHelpType === 'keyConcept' || aiHelpType === 'relatedConcept' || aiHelpType === 'globalContext' || aiHelpType === 'conceptualUnderstanding' || aiHelpType === 'statement' || aiHelpType === 'learnerProfile' || aiHelpType === 'serviceLearning' || aiHelpType === 'formativeAssessment' || aiHelpType === 'atl' || aiHelpType === 'resources') && (
                                        <input
                                          type="checkbox"
                                          id={`ai-item-${aiHelpType === 'atl' ? item.id : item.index}`}
                                          checked={aiHelpType === 'inquiryQuestion' 
                                            ? selectedInquiryQuestions.includes(item.index)
                                            : aiHelpType === 'keyConcept'
                                            ? selectedKeyConcepts.includes(item.index)
                                            : aiHelpType === 'relatedConcept'
                                            ? selectedRelatedConcepts.includes(item.index)
                                            : aiHelpType === 'globalContext'
                                            ? selectedGlobalContexts.includes(item.index)
                                            : aiHelpType === 'conceptualUnderstanding'
                                            ? selectedConceptualUnderstanding.includes(item.index)
                                            : aiHelpType === 'statement'
                                            ? selectedStatements.includes(item.index)
                                            : aiHelpType === 'learnerProfile'
                                            ? selectedLearnerProfiles.includes(item.index)
                                            : aiHelpType === 'serviceLearning'
                                            ? selectedServiceLearning.includes(item.index)
                                            : aiHelpType === 'formativeAssessment'
                                            ? selectedFormativeAssessment.includes(item.index)
                                            : aiHelpType === 'atl'
                                            ? selectedAtlSkills.includes(Number(item.id))
                                            : selectedResources.includes(item.index)}
                                          onMouseDown={(e) => {
                                            e.preventDefault()
                                            e.stopPropagation()
                                            if (aiHelpType === 'inquiryQuestion') {
                                              toggleInquiryQuestion(item.index)
                                            } else if (aiHelpType === 'keyConcept') {
                                              toggleKeyConcept(item.index)
                                            } else if (aiHelpType === 'relatedConcept') {
                                              toggleRelatedConcept(item.index)
                                            } else if (aiHelpType === 'globalContext') {
                                              toggleGlobalContext(item.index)
                                            } else if (aiHelpType === 'conceptualUnderstanding') {
                                              toggleConceptualUnderstanding(item.index)
                                            } else if (aiHelpType === 'statement') {
                                              toggleStatement(item.index)
                                            } else if (aiHelpType === 'learnerProfile') {
                                              toggleLearnerProfile(item.index)
                                            } else if (aiHelpType === 'serviceLearning') {
                                              toggleServiceLearning(item.index)
                                            } else if (aiHelpType === 'formativeAssessment') {
                                              toggleFormativeAssessment(item.index)
                                            } else if (aiHelpType === 'atl') {
                                              console.log('☑️ ATL Checkbox clicked - item:', item)
                                              console.log('☑️ Current selectedAtlSkills:', selectedAtlSkills)
                                              const itemId = Number(item.id) // Ensure number
                                              const isSelected = selectedAtlSkills.includes(itemId)
                                              console.log('☑️ Is selected:', isSelected, 'itemId:', itemId, 'type:', typeof itemId)
                                              if (isSelected) {
                                                setSelectedAtlSkills(prev => {
                                                  const updated = prev.filter(id => id !== itemId)
                                                  console.log('☑️ After uncheck:', updated)
                                                  return updated
                                                })
                                              } else {
                                                setSelectedAtlSkills(prev => {
                                                  const updated = [...prev, itemId]
                                                  console.log('☑️ After check:', updated)
                                                  return updated
                                                })
                                              }
                                            } else {
                                              toggleResources(item.index)
                                            }
                                          }}
                                          readOnly
                                          className="w-5 h-5 text-purple-600 border-gray-300 rounded focus:ring-0 focus:ring-offset-0 cursor-pointer"
                                        />
                                      )}
                                      <span className="bg-purple-100 text-purple-700 font-semibold text-sm px-2.5 py-1 rounded-full">
                                        {aiHelpType === 'atl' ? `ATL Skill ${item.index || aiItems.indexOf(item) + 1}` : t('topicNew.aiHelp.suggestion', { index: item.index })}
                                      </span>
                                      {item.category && (
                                        <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                                          item.category === 'Factual' ? 'bg-blue-100 text-blue-700' :
                                          item.category === 'Conceptual' ? 'bg-amber-100 text-amber-700' :
                                          'bg-rose-100 text-rose-700'
                                        }`}>
                                          {item.category}
                                        </span>
                                      )}
                                    </div>
                                    {aiHelpType !== 'inquiryQuestion' && aiHelpType !== 'keyConcept' && aiHelpType !== 'relatedConcept' && aiHelpType !== 'globalContext' && aiHelpType !== 'conceptualUnderstanding' && aiHelpType !== 'statement' && aiHelpType !== 'learnerProfile' && aiHelpType !== 'serviceLearning' && aiHelpType !== 'formativeAssessment' && aiHelpType !== 'atl' && aiHelpType !== 'resources' && (
                                      <button
                                        onClick={() => aiHelpType === 'assessmentName' ? insertAiSuggestion(item) : insertAiSuggestion(titleToUse)}
                                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-2 flex-shrink-0"
                                      >
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                        </svg>
                                        {t('topicNew.buttons.useThis')}
                                      </button>
                                    )}
                                  </div>
                                  
                                  {/* ATL Skills Display */}
                                  {aiHelpType === 'atl' && (
                                    <div className="space-y-3">
                                      <div className="flex items-center gap-2">
                                        <span className="px-2 py-1 text-xs font-medium bg-purple-100 text-purple-700 rounded">
                                          {item.skill_category}
                                        </span>
                                        <span className="text-xs text-gray-600">
                                          {item.strand} • {item.cluster}
                                        </span>
                                      </div>
                                      <div>
                                        <h4 className="text-sm font-semibold text-gray-700 mb-1">Descriptor:</h4>
                                        <p className="text-sm text-gray-800 leading-relaxed">{item.descriptor_text}</p>
                                      </div>
                                      {item.summary_sentence && (
                                        <div className="bg-gradient-to-r from-indigo-50 to-purple-50 border-l-4 border-indigo-400 p-3 rounded">
                                          <p className="text-sm text-gray-800 leading-relaxed italic">"{item.summary_sentence}"</p>
                                        </div>
                                      )}
                                      {item.reason && (
                                        <div className="bg-purple-50 border-l-3 border-purple-400 p-3 rounded">
                                          <h4 className="text-xs font-semibold text-purple-900 mb-1">💡 Why this ATL?</h4>
                                          <p className="text-xs text-purple-800 leading-relaxed">{item.reason}</p>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {/* Question or Title (option) */}
                                  {cleanOption && (
                                    <div className="mb-3">
                                      <h4 className="text-base font-bold text-gray-900 mb-1">
                                        {aiHelpType === 'inquiryQuestion' ? 'Question:' 
                                          : aiHelpType === 'keyConcept' ? 'Key Concept:'
                                          : aiHelpType === 'relatedConcept' ? 'Related Concept:'
                                          : aiHelpType === 'globalContext' ? 'Global Context:'
                                          : aiHelpType === 'conceptualUnderstanding' ? 'Conceptual Understanding:'
                                          : aiHelpType === 'statement' ? 'Statement of Inquiry:' 
                                          : aiHelpType === 'learnerProfile' ? 'Learner Profile Attribute:' 
                                          : aiHelpType === 'serviceLearning' ? 'Service Learning Opportunity:'
                                          : aiHelpType === 'formativeAssessment' ? 'Formative Assessment Strategy:'
                                          : aiHelpType === 'resources' ? 'Resource:' 
                                          : aiHelpType === 'assessmentName' ? 'Assessment Name:'
                                          : aiHelpType === 'assessmentRelationship' ? 'Relationship Explanation:'
                                          : t('topicNew.aiHelp.unitTitleLabel')}
                                      </h4>
                                      <p className="text-gray-800 leading-relaxed">{cleanOption}</p>
                                    </div>
                                  )}
                                  
                                  {/* Link (for resources) */}
                                  {cleanLink && aiHelpType === 'resources' && (
                                    <div className="mb-3">
                                      <h4 className="text-sm font-semibold text-gray-700 mb-1 flex items-center gap-1">
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                                        </svg>
                                        Link:
                                      </h4>
                                      <a 
                                        href={cleanLink} 
                                        target="_blank" 
                                        rel="noopener noreferrer"
                                        className="text-blue-600 hover:text-blue-800 hover:underline text-sm break-all"
                                      >
                                        {cleanLink}
                                      </a>
                                    </div>
                                  )}
                                  
                                  {/* Assessment Details Fields (for assessmentName) */}
                                  {aiHelpType === 'assessmentName' && (
                                    <>
                                      {cleanConceptualUnderstanding && (
                                        <div className="mb-3">
                                          <h4 className="text-sm font-semibold text-gray-700 mb-1 flex items-center gap-1">
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                                            </svg>
                                            Conceptual Understanding:
                                          </h4>
                                          <p className="text-gray-700 text-sm leading-relaxed bg-gray-50 p-2 rounded">{cleanConceptualUnderstanding}</p>
                                        </div>
                                      )}
                                      {cleanTaskDescription && (
                                        <div className="mb-3">
                                          <h4 className="text-sm font-semibold text-gray-700 mb-1 flex items-center gap-1">
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
                                            </svg>
                                            Task Specific Description:
                                          </h4>
                                          <p className="text-gray-700 text-sm leading-relaxed bg-gray-50 p-2 rounded">{cleanTaskDescription}</p>
                                        </div>
                                      )}
                                      {cleanInstructions && (
                                        <div className="mb-3">
                                          <h4 className="text-sm font-semibold text-gray-700 mb-1 flex items-center gap-1">
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                                            </svg>
                                            Assessment Instructions:
                                          </h4>
                                          <pre className="text-gray-700 text-sm leading-relaxed bg-gray-50 p-2 rounded whitespace-pre-wrap font-sans">{cleanInstructions}</pre>
                                        </div>
                                      )}
                                    </>
                                  )}
                                  
                                  {/* Description (text) */}
                                  {cleanText && (
                                    <div className="mb-3">
                                      <h4 className="text-sm font-semibold text-gray-700 mb-1">{t('topicNew.aiHelp.descriptionLabel')}</h4>
                                      <p className="text-gray-700 text-sm leading-relaxed">{cleanText}</p>
                                    </div>
                                  )}
                                  
                                  {/* Reason - skip for ATL as it has its own Why this ATL section */}
                                  {cleanReason && aiHelpType !== 'atl' && (
                                    <div className="bg-blue-50 border border-blue-200 rounded-md p-3">
                                      <h4 className="text-sm font-semibold text-blue-900 mb-1 flex items-center gap-1">
                                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                          <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                                        </svg>
                                        {t('topicNew.aiHelp.reasonLabel')}
                                      </h4>
                                      <p className="text-blue-800 text-sm leading-relaxed">{cleanReason}</p>
                                    </div>
                                  )}

                                  {/* Suggested Explorations for Global Context */}
                                  {aiHelpType === 'globalContext' && Array.isArray(item.explorations) && item.explorations.length > 0 && (
                                    <div className="mt-3 bg-cyan-50 border border-cyan-200 rounded-md p-3">
                                      <h4 className="text-sm font-semibold text-cyan-800 mb-2 flex items-center gap-1">
                                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-8.707l-3-3a1 1 0 00-1.414 0l-3 3a1 1 0 001.414 1.414L9 9.414V13a1 1 0 102 0V9.414l1.293 1.293a1 1 0 001.414-1.414z" clipRule="evenodd" />
                                        </svg>
                                        Suggested Explorations:
                                      </h4>
                                      <div className="flex flex-wrap gap-1.5">
                                        {item.explorations.map((exp, expIdx) => (
                                          <span key={expIdx} className="px-2 py-1 text-xs font-medium bg-cyan-600 text-white rounded-md">
                                            {exp}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}

                        {!aiLoading && !aiError && aiItems.length === 0 && (
                          <div className="text-center py-12 text-gray-500">
                            <p>Tidak ada saran yang dihasilkan</p>
                          </div>
                        )}
                      </div>

                      {(aiHelpType === 'inquiryQuestion' || aiHelpType === 'keyConcept' || aiHelpType === 'relatedConcept' || aiHelpType === 'globalContext' || aiHelpType === 'conceptualUnderstanding' || aiHelpType === 'statement' || aiHelpType === 'learnerProfile' || aiHelpType === 'serviceLearning' || aiHelpType === 'formativeAssessment' || aiHelpType === 'atl' || aiHelpType === 'resources') && aiItems.length > 0 && !aiLoading && (
                        <div className="border-t border-gray-200 bg-gray-50 p-4 flex-shrink-0">
                          {aiError && (
                            <div className="mb-3 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm flex items-start gap-2">
                              <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                              </svg>
                              <span>{aiError}</span>
                            </div>
                          )}
                          <div className="mb-3 text-sm">
                            <p className="font-semibold text-gray-700 mb-2">Selection Summary:</p>
                            {aiHelpType === 'inquiryQuestion' ? (
                              <>
                                <div className="flex flex-wrap gap-3">
                                  {(() => {
                                    const factualItems = aiItems.filter(i => i.category === 'Factual')
                                    const conceptualItems = aiItems.filter(i => i.category === 'Conceptual')
                                    const debatableItems = aiItems.filter(i => i.category === 'Debatable')
                                    
                                    const factualCount = factualItems.filter(i => selectedInquiryQuestions.includes(i.index)).length
                                    const conceptualCount = conceptualItems.filter(i => selectedInquiryQuestions.includes(i.index)).length
                                    const debatableCount = debatableItems.filter(i => selectedInquiryQuestions.includes(i.index)).length
                                    
                                    return (
                                      <>
                                        <span className={`px-3 py-1.5 rounded-lg border ${factualCount > 0 ? 'bg-blue-50 border-blue-300 text-blue-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                          🔵 Factual: {factualCount}/3
                                        </span>
                                        <span className={`px-3 py-1.5 rounded-lg border ${conceptualCount > 0 ? 'bg-amber-50 border-amber-300 text-amber-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                          🟡 Conceptual: {conceptualCount}/3
                                        </span>
                                        <span className={`px-3 py-1.5 rounded-lg border ${debatableCount > 0 ? 'bg-rose-50 border-rose-300 text-rose-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                          🔴 Debatable: {debatableCount}/3
                                        </span>
                                      </>
                                    )
                                  })()}
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select at least 1 question from each category
                                </p>
                              </>
                            ) : aiHelpType === 'keyConcept' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedKeyConcepts.length > 0 ? 'bg-purple-50 border-purple-300 text-purple-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedKeyConcepts.length} concept(s)
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select at least 1 key concept
                                </p>
                              </>
                            ) : aiHelpType === 'relatedConcept' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedRelatedConcepts.length > 0 ? 'bg-teal-50 border-teal-300 text-teal-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedRelatedConcepts.length} concept(s)
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select at least 1 related concept
                                </p>
                              </>
                            ) : aiHelpType === 'globalContext' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedGlobalContexts.length > 0 ? 'bg-cyan-50 border-cyan-300 text-cyan-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedGlobalContexts.length} context(s)
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select at least 1 global context
                                </p>
                              </>
                            ) : aiHelpType === 'conceptualUnderstanding' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedConceptualUnderstanding.length > 0 ? 'bg-teal-50 border-teal-300 text-teal-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedConceptualUnderstanding.length} understanding
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select 1 conceptual understanding
                                </p>
                              </>
                            ) : aiHelpType === 'statement' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedStatements.length > 0 ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedStatements.length} statement
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select 1 statement of inquiry
                                </p>
                              </>
                            ) : aiHelpType === 'learnerProfile' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedLearnerProfiles.length > 0 ? 'bg-green-50 border-green-300 text-green-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedLearnerProfiles.length} attribute(s)
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select at least 1 learner profile attribute
                                </p>
                              </>
                            ) : aiHelpType === 'atl' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedAtlSkills.length > 0 ? 'bg-purple-50 border-purple-300 text-purple-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedAtlSkills.length} ATL skill(s)
                                  </span>
                                </div>
                                <p className="text-xs text-purple-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select at least 1 ATL skill (3 recommended)
                                </p>
                              </>
                            ) : aiHelpType === 'resources' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedResources.length > 0 ? 'bg-amber-50 border-amber-300 text-amber-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedResources.length} resource(s)
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select one or more resources
                                </p>
                              </>
                            ) : aiHelpType === 'formativeAssessment' ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedFormativeAssessment.length > 0 ? 'bg-orange-50 border-orange-300 text-orange-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedFormativeAssessment.length} strategy
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select 1 formative assessment strategy
                                </p>
                              </>
                            ) : (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className={`px-3 py-1.5 rounded-lg border ${selectedServiceLearning.length > 0 ? 'bg-cyan-50 border-cyan-300 text-cyan-700 font-medium' : 'bg-gray-100 border-gray-300 text-gray-500'}`}>
                                    ✓ Selected: {selectedServiceLearning.length} option
                                  </span>
                                </div>
                                <p className="text-xs text-amber-600 mt-2 flex items-center gap-1">
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                  </svg>
                                  Select 1 service learning option
                                </p>
                              </>
                            )}
                          </div>
                          <div className="flex justify-end gap-3">
                            <button
                              onClick={() => setAiResultModalOpen(false)}
                              className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={aiHelpType === 'inquiryQuestion' ? applySelectedInquiryQuestions : aiHelpType === 'keyConcept' ? applySelectedKeyConcepts : aiHelpType === 'relatedConcept' ? applySelectedRelatedConcepts : aiHelpType === 'globalContext' ? applySelectedGlobalContexts : aiHelpType === 'conceptualUnderstanding' ? applySelectedConceptualUnderstanding : aiHelpType === 'statement' ? applySelectedStatements : aiHelpType === 'learnerProfile' ? applySelectedLearnerProfiles : aiHelpType === 'serviceLearning' ? applySelectedServiceLearning : aiHelpType === 'formativeAssessment' ? applySelectedFormativeAssessment : aiHelpType === 'atl' ? applySelectedAtlSkills : applySelectedResources}
                              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors inline-flex items-center gap-2"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                              {aiHelpType === 'inquiryQuestion' ? 'Apply Selected Questions' : aiHelpType === 'keyConcept' ? 'Apply Selected Concepts' : aiHelpType === 'relatedConcept' ? 'Apply Selected Concepts' : aiHelpType === 'globalContext' ? 'Apply Selected Contexts' : aiHelpType === 'conceptualUnderstanding' ? 'Apply Selected Understanding' : aiHelpType === 'statement' ? 'Apply Selected Statement' : aiHelpType === 'learnerProfile' ? 'Apply Selected Attributes' : aiHelpType === 'serviceLearning' ? 'Apply Selected Option' : aiHelpType === 'formativeAssessment' ? 'Apply Selected Strategy' : aiHelpType === 'atl' ? 'Apply Selected Skills' : aiHelpType === 'resources' ? 'Apply Selected Resources' : 'Apply Selected Option'}
                            </button>
                          </div>
                        </div>
                      )}

                      {aiHelpType === 'unitTitle' && (
                        <div className="mt-4 flex justify-end">
                          <button
                            onClick={() => setAiResultModalOpen(false)}
                            className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
                          >
                            Close
                          </button>
                        </div>
                      )}
                    </div>
                  </SlideOver>
                )}

      {/* Save Notification Toast */}
      {saveNotification && (
        <div 
          className="fixed top-4 right-4 z-[60] bg-green-500 text-white px-6 py-3 rounded-lg shadow-lg flex items-center gap-3"
          style={{
            animation: 'toastSlideIn 0.3s ease-out'
          }}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
          <span className="font-medium">Saved successfully!</span>
        </div>
      )}

      {/* AI Input & Result modals are now embedded beside the main modal (handled inside modalOpen block) */}

      {/* Floating Action Button (FAB) - Only Add Unit - Only shown in Planning -> Overview */}
      {activeTab === 'planning' && activeSubMenu === 'overview' && !modalOpen && (
        <>
          <div className="fixed bottom-8 right-8 z-40">
            {/* Secondary Buttons (shown when FAB is open) */}
            <div className={`absolute bottom-20 right-0 flex flex-col items-end gap-3 transition-all duration-300 ${fabOpen ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`}>
              {/* Add Unit Button */}
              <button
                onClick={() => {
                  openAddModal()
                  setFabOpen(false)
                }}
                className="group flex items-center gap-3 transition-all duration-200"
              >
                <span className="px-3 py-1.5 text-xs font-medium opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap" style={{ background: theme.cardBg, border: `1px solid ${theme.border}`, borderRadius: '20px', color: theme.textBody, boxShadow: '0 2px 6px rgba(0,0,0,0.08)' }}>
                  Add Unit
                </span>
                <div className="w-12 h-12 flex items-center justify-center" style={{ borderRadius: '50%', background: theme.textPrimary, color: theme.cardBg, boxShadow: '0 2px 8px rgba(0,0,0,0.2)' }}>
                  <FontAwesomeIcon icon={faBook} className="text-base" />
                </div>
              </button>
            </div>
            
            {/* Main FAB Button */}
            <button
              onClick={() => setFabOpen(!fabOpen)}
              className="w-14 h-14 flex items-center justify-center transition-all duration-300"
              style={{ borderRadius: '50%', background: theme.textPrimary, color: theme.cardBg, boxShadow: '0 4px 12px rgba(0,0,0,0.25)', transform: fabOpen ? 'rotate(45deg)' : 'rotate(0deg)' }}
            >
              <FontAwesomeIcon icon={faPlus} className="text-xl" />
            </button>
          </div>
          
          {/* Click outside to close FAB menu */}
          {fabOpen && (
            <div
              className="fixed inset-0 z-30"
              onClick={() => setFabOpen(false)}
            />
          )}
        </>
      )}

      {/* Assessment Form Modal */}
      <Modal
        isOpen={showAssessmentForm}
        onClose={() => {
          setShowAssessmentForm(false)
          setAssessmentFormData({
            assessment_nama: '',
            assessment_tanggal: '',
            assessment_keterangan: '',
            assessment_detail_kelas_id: '',
            assessment_topic_id: '',
            selected_criteria: []
          })
          setAssessmentFormErrors({})
          setTopicsForAssessment([])
          setCriteriaForAssessment([])
          setEditingAssessment(null)
        }}
        title={editingAssessment ? "Edit Assessment" : "Add New Assessment"}
      >
        {/* Approved Assessment Warning */}
        {editingAssessment && editingAssessment.assessment_status === 1 && (
          <div className="mb-4 p-4 bg-green-50 border-l-4 border-green-500 rounded-md">
            <div className="flex items-start">
              <div className="flex-shrink-0">
                <svg className="h-5 w-5 text-green-500" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                </svg>
              </div>
              <div className="ml-3">
                <h3 className="text-sm font-medium text-green-800">
                  Approved Assessment - Cannot Edit
                </h3>
                <p className="mt-1 text-sm text-green-700">
                  This assessment has been approved and cannot be edited. Contact an administrator if changes are required.
                </p>
              </div>
            </div>
          </div>
        )}
        
        {/* Edit Mode Sub-header */}
        {editingAssessment && editingAssessment.assessment_status !== 1 && (
          <div className="mb-4 pb-3 border-b border-gray-200">
            <p className="text-sm text-gray-600">
              Editing <span className="font-semibold text-gray-800">assessment date</span> only. 
              Use Planning tab for other changes.
            </p>
          </div>
        )}
        
        {/* Info Panel for New Assessment */}
        {!editingAssessment && (
          <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-md">
            <div className="flex items-start">
              <FontAwesomeIcon icon={faInfoCircle} className="text-blue-500 mt-0.5 mr-2" />
              <div className="text-sm text-blue-700">
                <p className="font-medium mb-1">Date Rules:</p>
                <ul className="text-xs space-y-1">
                  <li>• Minimum 2 days ahead from today</li>
                  <li>• Maximum 2 assessments per class per day</li>
                  <li>• Topic selection is required</li>
                </ul>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleAssessmentSubmit} className="space-y-6">
          {/* Summary Card - Read-Only Information (Edit Mode Only) */}
          {editingAssessment && (
            <div className="bg-gray-50 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 mb-3">
                <FontAwesomeIcon icon={faInfoCircle} className="text-gray-400" />
                <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Assessment Details</h3>
              </div>

              {/* Assessment Name */}
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  Assessment Name
                </label>
                <p className="text-base font-semibold text-gray-900">{assessmentFormData.assessment_nama}</p>
              </div>

              {/* Subject/Class & Semester - Grid 2 kolom */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    Subject / Class
                  </label>
                  <p className="text-sm text-gray-800">
                    {(() => {
                      const selected = detailKelasOptions.find(opt => opt.detail_kelas_id == assessmentFormData.assessment_detail_kelas_id)
                      return selected ? `${selected.subject_name} - ${selected.kelas_nama}` : '-'
                    })()}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    Semester
                  </label>
                  <p className="text-sm text-gray-800">
                    {assessmentFormData.assessment_semester == 1 ? 'Semester 1' : assessmentFormData.assessment_semester == 2 ? 'Semester 2' : '-'}
                  </p>
                </div>
              </div>

              {/* IB MYP Criteria */}
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-2">
                  IB MYP Criteria
                </label>
                <div className="flex flex-wrap gap-2">
                  {criteriaForAssessment
                    .filter(c => assessmentFormData.selected_criteria.includes(c.criterion_id))
                    .map(c => (
                      <span key={c.criterion_id} className="inline-flex items-center px-3 py-1.5 rounded-lg bg-purple-100 text-purple-800 border border-purple-200 text-sm">
                        <span className="font-bold mr-1.5">Criterion {c.code}:</span>
                        <span>{c.name}</span>
                      </span>
                    ))}
                </div>
              </div>

              {/* Topic */}
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  Topic / Unit
                </label>
                <p className="text-sm text-gray-800">
                  {(() => {
                    const selected = topicsForAssessment.find(tp => tp.topic_id == assessmentFormData.assessment_topic_id)
                    return selected ? selected.topic_nama : '-'
                  })()}
                </p>
              </div>

              {/* Note/Description */}
              {assessmentFormData.assessment_keterangan && (
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    Note / Description
                  </label>
                  <p className="text-sm text-gray-800 whitespace-pre-wrap">
                    {assessmentFormData.assessment_keterangan}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Form Fields for New Assessment (Only shown when NOT editing) */}
          {!editingAssessment && (
            <>
              {/* Assessment Name */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Assessment Name *
                </label>
                <input
                  name="assessment_nama"
                  type="text"
                  value={assessmentFormData.assessment_nama}
                  onChange={handleAssessmentInputChange}
                  placeholder="e.g., Chapter 3 Quiz, Midterm Exam"
                  className={`w-full px-4 py-2.5 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors ${
                    assessmentFormErrors.assessment_nama ? 'border-red-500' : 'border-gray-300'
                  }`}
                />
                {assessmentFormErrors.assessment_nama && (
                  <p className="text-red-500 text-sm mt-1">{assessmentFormErrors.assessment_nama}</p>
                )}
              </div>
            </>
          )}

          {/* Assessment Date - Editable (Highlighted untuk Edit Mode) */}
          <div className={editingAssessment ? 'bg-blue-50 border-2 border-blue-400 rounded-xl p-5 shadow-sm' : ''}>
            <label className={`block font-semibold mb-2 flex items-center gap-2 ${
              editingAssessment ? 'text-base text-blue-900' : 'text-sm text-gray-700'
            }`}>
              <FontAwesomeIcon icon={faCalendar} className={editingAssessment ? 'text-blue-600' : 'text-gray-400'} />
              Assessment Date *
              {editingAssessment && editingAssessment.assessment_status === 1 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700">
                  Approved - Locked
                </span>
              )}
            </label>
            <input
              name="assessment_tanggal"
              type="date"
              value={assessmentFormData.assessment_tanggal}
              onChange={handleAssessmentInputChange}
              min={getMinimumDate().toISOString().split('T')[0]}
              disabled={editingAssessment && editingAssessment.assessment_status === 1}
              className={`w-full px-4 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors ${
                editingAssessment ? 'py-3.5 text-lg font-medium' : 'py-2.5'
              } ${
                assessmentFormErrors.assessment_tanggal ? 'border-red-500' : editingAssessment ? 'border-blue-500' : 'border-gray-300'
              } ${editingAssessment && editingAssessment.assessment_status === 1 ? 'bg-gray-50 cursor-not-allowed' : 'bg-white'}`}
            />
            {assessmentFormErrors.assessment_tanggal && (
              <p className="text-red-500 text-sm mt-2">{assessmentFormErrors.assessment_tanggal}</p>
            )}
            {!(editingAssessment && editingAssessment.assessment_status === 1) && (
              <p className={`text-xs mt-2 ${
                editingAssessment ? 'text-blue-700 font-medium' : 'text-gray-500'
              }`}>
                <FontAwesomeIcon icon={faInfoCircle} className="mr-1" />
                {editingAssessment 
                  ? 'Leave empty to save as draft (no approval required)'
                  : `Minimum date: ${getMinimumDate().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })}`
                }
              </p>
            )}
          </div>

          {/* Subject/Class Selection */}
          {!editingAssessment && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Subject / Class *
            </label>
                <select
                  name="assessment_detail_kelas_id"
                  value={assessmentFormData.assessment_detail_kelas_id}
                  onChange={handleAssessmentInputChange}
                  className={`w-full px-4 py-2.5 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors ${
                    assessmentFormErrors.assessment_detail_kelas_id ? 'border-red-500' : 'border-gray-300'
                  }`}
                >
                  <option value="">Select Subject / Class</option>
                  {detailKelasOptions.map(opt => (
                    <option key={opt.detail_kelas_id} value={opt.detail_kelas_id}>
                      {opt.subject_name} - {opt.kelas_nama}
                    </option>
                  ))}
                </select>
                {assessmentFormErrors.assessment_detail_kelas_id && (
                  <p className="text-red-500 text-sm mt-1">{assessmentFormErrors.assessment_detail_kelas_id}</p>
                )}
          </div>
          )}

          {/* Semester Selection */}
          {!editingAssessment && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Semester
            </label>
              <select
                name="assessment_semester"
                value={assessmentFormData.assessment_semester}
                onChange={handleAssessmentInputChange}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors"
              >
                <option value="">Select Semester</option>
                <option value="1">Semester 1</option>
                <option value="2">Semester 2</option>
              </select>
          </div>
          )}

          {/* Criteria Selection (Multiple) */}
          {!editingAssessment && assessmentFormData.assessment_detail_kelas_id && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                IB MYP Criteria *
                <span className="text-xs text-gray-500 font-normal ml-1">(Select one or more)</span>
              </label>
                  {criteriaForAssessment.length === 0 ? (
                    <p className="text-sm text-red-500">No criteria available for this subject. Please add criteria in Subject Management first.</p>
                  ) : (
                    <div className={`space-y-2 p-4 border rounded-lg ${
                      assessmentFormErrors.selected_criteria ? 'border-red-500 bg-red-50' : 'border-gray-300 bg-white'
                    }`}>
                      {criteriaForAssessment.map(c => (
                        <label 
                          key={c.criterion_id}
                          className="flex items-start gap-3 p-3 rounded-lg border border-transparent hover:bg-blue-50 hover:border-blue-200 cursor-pointer transition-all"
                        >
                          <input
                            type="checkbox"
                            checked={assessmentFormData.selected_criteria.includes(c.criterion_id)}
                            onChange={() => toggleCriterionSelection(c.criterion_id)}
                            className="mt-1 w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                          />
                          <div className="flex-1">
                            <div className="font-semibold text-gray-800 text-sm">
                              Criterion {c.code}
                            </div>
                            <div className="text-sm text-gray-600 mt-0.5">
                              {c.name}
                            </div>
                          </div>
                        </label>
                      ))}
                    </div>
                  )}
                  {assessmentFormErrors.selected_criteria && (
                    <p className="text-red-500 text-sm mt-1">{assessmentFormErrors.selected_criteria}</p>
                  )}
            </div>
          )}

          {/* Topic Selection */}
          {!editingAssessment && assessmentFormData.assessment_detail_kelas_id && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Topic / Unit *
              </label>
                  <select
                    name="assessment_topic_id"
                    value={assessmentFormData.assessment_topic_id}
                    onChange={handleAssessmentInputChange}
                    disabled={topicsLoadingAssessment || topicsForAssessment.length === 0}
                    className={`w-full px-4 py-2.5 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors ${
                      assessmentFormErrors.assessment_topic_id ? 'border-red-500' : 'border-gray-300'
                    }`}
                  >
                    <option value="">
                      {topicsLoadingAssessment ? 'Loading topics...' : (topicsForAssessment.length === 0 ? 'No topics available' : 'Select Topic')}
                    </option>
                    {topicsForAssessment.map(tp => (
                      <option key={tp.topic_id} value={tp.topic_id}>{tp.topic_nama}</option>
                    ))}
                  </select>
                  {assessmentFormErrors.assessment_topic_id && (
                    <p className="text-red-500 text-sm mt-1">{assessmentFormErrors.assessment_topic_id}</p>
                  )}
                  {(!topicsLoadingAssessment && topicsForAssessment.length === 0 && assessmentFormData.assessment_detail_kelas_id) && (
                    <p className="text-xs text-red-500 mt-1">No topics available for this subject/class. Please create a unit first.</p>
                  )}
            </div>
          )}

          {/* Note/Description */}
          {!editingAssessment && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Note / Description
            </label>
              <textarea
                name="assessment_keterangan"
                value={assessmentFormData.assessment_keterangan}
                onChange={handleAssessmentInputChange}
                placeholder="Optional notes or description"
                rows={3}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors resize-none"
              />
          </div>
          )}

          {/* Action Buttons */}
          <div className="flex justify-end space-x-3 pt-6 mt-2 border-t border-gray-200">
            <button
              type="button"
              onClick={() => {
                setShowAssessmentForm(false)
                setAssessmentFormData({
                  assessment_nama: '',
                  assessment_tanggal: '',
                  assessment_keterangan: '',
                  assessment_detail_kelas_id: '',
                  assessment_topic_id: '',
                  selected_criteria: []
                })
                setAssessmentFormErrors({})
                setTopicsForAssessment([])
                setCriteriaForAssessment([])
                setEditingAssessment(null)
              }}
              disabled={submittingAssessment}
              className="px-6 py-2.5 bg-gray-500 hover:bg-gray-600 text-white rounded-lg transition-colors disabled:opacity-50 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingAssessment || detailKelasOptions.length === 0}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2 font-medium"
            >
              {submittingAssessment ? (
                <>
                  <FontAwesomeIcon icon={faSpinner} spin />
                  Submitting...
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faPaperPlane} />
                  Submit Assessment
                </>
              )}
            </button>
          </div>
        </form>
      </Modal>

      {/* Grading Modal */}
      <Modal
        isOpen={gradingModalOpen}
        onClose={() => {
          if (!savingGrades) {
            setGradingModalOpen(false)
            setGradingAssessment(null)
            setGradingStudents([])
            setGradingData({})
            setExpandedStudents(new Set())
          }
        }}
        title={
          <div>
            <h2 className="text-2xl font-bold text-gray-800 mb-1">Input Nilai - Grade Students</h2>
            {gradingAssessment && (
              <div className="text-sm text-gray-600">
                <p className="font-semibold">{gradingAssessment.assessment_nama}</p>
                <p>{gradingAssessment.kelas_nama} • {gradingAssessment.subject_name}</p>
                <div className="flex gap-2 mt-2">
                  {gradingAssessment.criteria?.map(c => (
                    <span key={c.code} className="bg-purple-100 text-purple-700 px-2 py-1 rounded text-xs font-bold">
                      {c.code}: {c.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        }
        maxWidth="max-w-6xl"
      >
        {loadingGrading ? (
          <div className="flex justify-center items-center py-12">
            <FontAwesomeIcon icon={faSpinner} spin className="text-4xl text-blue-500" />
          </div>
        ) : (
          <div className="max-h-[70vh] overflow-y-auto">
            {/* Info Banner */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
              <div className="flex gap-3">
                <FontAwesomeIcon icon={faInfoCircle} className="text-blue-500 mt-1" />
                <div className="text-sm text-blue-800 flex-1">
                  <p className="font-semibold mb-2">IB MYP Criterion Grading (0-8)</p>
                  <ul className="list-disc ml-5 space-y-1">
                    <li>Enter grade (0-8) for each criterion (A, B, C, D)</li>
                    <li>Final grade (1-7) is calculated from the sum of all criteria (0-32 total)</li>
                    <li>Click on a student to expand and enter grades</li>
                  </ul>
                </div>
              </div>
            </div>
            {/* Students List */}
            <div className="space-y-3">
              {gradingStudents.map((student, index) => {
                const isExpanded = expandedStudents.has(student.detail_siswa_id)
                const studentData = gradingData[student.detail_siswa_id]
                
                // Get criterion grades for display
                const criterionGrades = studentData?.criterion_grades || { A: null, B: null, C: null, D: null }
                const total = Object.values(criterionGrades).reduce((sum, g) => sum + (g || 0), 0)
                
                return (
                  <div key={student.detail_siswa_id} className="border border-gray-200 rounded-lg overflow-hidden">
                    {/* Student Header */}
                    <div
                      className="flex items-center justify-between p-4 bg-gray-50 cursor-pointer hover:bg-gray-100 transition-colors"
                      onClick={() => toggleStudentExpansion(student.detail_siswa_id)}
                    >
                      <div className="flex items-center gap-4 flex-1">
                        <div className="flex items-center justify-center w-8 h-8 bg-blue-500 text-white rounded-full font-bold text-sm">
                          {index + 1}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-semibold text-gray-800">{student.nama}</h3>
                            {student.is_active === false && (
                              <span
                                className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-red-50 text-red-700 border border-red-200"
                                title={student.resign_date ? `Siswa sudah tidak aktif sejak ${student.resign_date}` : 'Siswa sudah tidak aktif / keluar sekolah'}
                              >
                                Withdrawn
                              </span>
                            )}
                          </div>
                          <div className="flex gap-2 mt-1">
                            {['A', 'B', 'C', 'D'].map(code => (
                              <span key={code} className={`text-xs px-2 py-0.5 rounded font-bold ${getGradeColor(criterionGrades[code])}`}>
                                {code}: {criterionGrades[code] !== null ? criterionGrades[code] : '-'}
                              </span>
                            ))}
                            <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded font-bold">
                              Total: {total}/32
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="text-gray-400">
                        {isExpanded ? '▼' : '▶'}
                      </div>
                    </div>

                    {/* Student Grading Form - Simplified */}
                    {isExpanded && (
                      <div className="p-4 bg-white border-t border-gray-200">
                        {/* Criterion Grades Grid */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                          {gradingAssessment?.criteria.map(criterion => {
                            const currentGrade = criterionGrades[criterion.code]
                            
                            return (
                              <div key={criterion.criterion_id} className="bg-purple-50 border border-purple-200 rounded-lg p-4">
                                <div className="flex items-center justify-between mb-2">
                                  <h4 className="font-bold text-purple-800">
                                    Criterion {criterion.code}
                                  </h4>
                                  <span className={`px-2 py-0.5 rounded text-xs font-bold ${getGradeColor(currentGrade)}`}>
                                    {currentGrade !== null ? currentGrade : '-'}/8
                                  </span>
                                </div>
                                <p className="text-xs text-gray-600 mb-3">{criterion.name}</p>
                                <select
                                  value={currentGrade ?? ''}
                                  onChange={(e) => updateCriterionGrade(student.detail_siswa_id, criterion.code, e.target.value)}
                                  className="w-full px-3 py-2 text-lg font-bold text-center border border-purple-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
                                >
                                  <option value="">-</option>
                                  {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(g => (
                                    <option key={g} value={g}>{g}</option>
                                  ))}
                                </select>
                              </div>
                            )
                          })}
                        </div>

                        {/* Comments */}
                        <div className="pt-4 border-t border-gray-200">
                          <div className="flex items-center justify-between mb-2">
                            <label className="block text-sm font-medium text-gray-700">
                              Comments (Optional)
                            </label>
                            <span className="text-xs" style={{ color: (studentData?.comments?.length || 0) > 1500 ? '#dc2626' : '#9ca3af' }}>
                              {studentData?.comments?.length || 0}/1500
                            </span>
                          </div>
                          <textarea
                            value={studentData?.comments || ''}
                            onChange={(e) => updateStudentComment(student.detail_siswa_id, e.target.value)}
                            rows={2}
                            maxLength={1500}
                            placeholder="Add comments about this student's performance..."
                            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}

              {gradingStudents.length === 0 && (
                <div className="text-center py-12 text-gray-500">
                  No students found in this class.
                </div>
              )}
            </div>

            {/* Action Buttons */}
            {gradingStudents.length > 0 && (
              <div className="flex justify-end gap-3 mt-6 pt-6 border-t border-gray-200 sticky bottom-0 bg-white">
                <button
                  type="button"
                  onClick={() => {
                    if (!savingGrades) {
                      setGradingModalOpen(false)
                    }
                  }}
                  disabled={savingGrades}
                  className="px-6 py-2 bg-gray-500 hover:bg-gray-600 text-white rounded-md transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveGrades}
                  disabled={savingGrades}
                  className="px-6 py-2 bg-green-600 hover:bg-green-700 text-white rounded-md transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {savingGrades ? (
                    <>
                      <FontAwesomeIcon icon={faSpinner} spin />
                      Saving...
                    </>
                  ) : (
                    <>
                      💾 Save All Grades
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <style jsx>{`
        @keyframes modalSlideIn {
          from {
            opacity: 0;
            transform: translateY(-20px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        
        @keyframes toastSlideIn {
          from {
            opacity: 0;
            transform: translateX(100%);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
        
        .shadow-3xl {
          box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.35);
        }

        .ai-tooltip {
          position: absolute;
          bottom: calc(100% + 8px);
          left: 50%;
          transform: translateX(-50%);
          width: 200px;
          background: #1e1b4b;
          color: #e0e7ff;
          font-size: 11.5px;
          line-height: 1.45;
          text-align: center;
          border-radius: 8px;
          padding: 8px 12px;
          box-shadow: 0 8px 24px rgba(0,0,0,0.22);
          pointer-events: none;
          opacity: 0;
          transition: opacity 0.18s ease, transform 0.18s ease;
          transform: translateX(-50%) translateY(4px);
          z-index: 100;
        }
        .ai-tooltip::after {
          content: '';
          position: absolute;
          top: 100%;
          left: 50%;
          transform: translateX(-50%);
          border: 5px solid transparent;
          border-top-color: #1e1b4b;
        }
        .ai-tooltip-wrap:hover .ai-tooltip {
          opacity: 1;
          transform: translateX(-50%) translateY(0);
        }
        .ai-tooltip-wrap {
          position: relative;
          display: inline-flex;
        }
      `}</style>
      
      {/* Comment AI Help Modal */}
      <Modal
        isOpen={commentAiModalOpen}
        onClose={() => { if (!commentAiLoading) { setCommentAiModalOpen(false); setCommentAiResult(''); setCommentAiError(''); setCommentAiContradiction(null) } }}
        title={`AI Help — ${commentAiTarget?.nama || 'Student'}`}
        size="lg"
      >
        <div className="space-y-5">
          {!commentAiResult ? (
            <>
              <p className="text-sm text-gray-500">
                Provide brief notes below and AI will write a professional report card comment.
              </p>

              {/* Star 1 */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  ⭐ Star 1 — What did this student do well?
                </label>
                <textarea
                  value={commentAiInput.star1}
                  onChange={(e) => setCommentAiInput(prev => ({ ...prev, star1: e.target.value }))}
                  rows={2}
                  placeholder="e.g., Shows strong analytical thinking, always participates actively..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                />
              </div>

              {/* Star 2 */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  ⭐ Star 2 — Another strength of this student
                </label>
                <textarea
                  value={commentAiInput.star2}
                  onChange={(e) => setCommentAiInput(prev => ({ ...prev, star2: e.target.value }))}
                  rows={2}
                  placeholder="e.g., Demonstrates creativity and takes initiative in group work..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                />
              </div>

              {/* Wish */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  🌱 Wish — Area to improve
                </label>
                <textarea
                  value={commentAiInput.wish}
                  onChange={(e) => setCommentAiInput(prev => ({ ...prev, wish: e.target.value }))}
                  rows={2}
                  placeholder="e.g., Needs to improve time management during assessments..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  onClick={() => setCommentAiModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 text-sm"
                >
                  Cancel
                </button>
                <button
                  disabled={commentAiLoading || (!commentAiInput.star1.trim() && !commentAiInput.star2.trim() && !commentAiInput.wish.trim())}
                  onClick={async () => {
                    const subjectName = subjects.find(s => String(s.subject_id) === String(commentSubject))?.subject_name || ''
                    const prompt = `You are a professional IB MYP teacher writing report card comments.

INPUTS:
Student name: ${commentAiTarget?.nama || 'the student'}
Subject: ${subjectName || 'the subject'}
STAR 1 (strength): ${commentAiInput.star1 || '(not provided)'}
STAR 2 (strength): ${commentAiInput.star2 || '(not provided)'}
WISH (area to improve): ${commentAiInput.wish || '(not provided)'}

STEP 1 — CONTRADICTION CHECK:
A contradiction exists when the WISH describes the same skill or quality already listed as a STAR.
Examples:
- STAR: "good communication skills" → WISH: "to be a better communicator" → CONTRADICTION (same skill)
- STAR: "collaborates well in groups" → WISH: "learn to work in a team" → CONTRADICTION (same skill)
- STAR: "reads widely" → WISH: "to read more" → CONTRADICTION (same activity)

If a contradiction is found, return ONLY this JSON:
{"contradiction": true, "reason": "One sentence naming exactly which STAR and WISH overlap and why they contradict."}

STEP 2 — WRITE COMMENT (only if no contradiction):
Rules:
- 3–4 sentences, max 630 characters (strict)
- Use the student's first name
- State what the student actually does — no exaggeration, no inflation
- Avoid filler phrases like "shines brightly", "exceptional talent", "remarkable journey", "truly outstanding"
- Keep adjectives plain: use "consistent", "clear", "active" not "incredible", "extraordinary", "phenomenal"
- State the wish as a concrete, actionable next step
- Write for parents and students: clear, direct, no jargon
- Translate any non-English input but write the comment in English only
- No bullet points or headings

Return ONLY this JSON:
{"contradiction": false, "comment": "..."}`
                    console.log('[Comment AI] Prompt sent to Gemini:\n', prompt)
                    setCommentAiLoading(true)
                    setCommentAiError('')
                    setCommentAiContradiction(null)
                    // Yield to React so it can re-render and show the spinner before fetch starts
                    await new Promise(resolve => setTimeout(resolve, 30))
                    try {
                      const res = await fetch('/api/gemini', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ prompt })
                      })
                      const data = await res.json()
                      if (!res.ok || data.error) {
                        if (res.status === 503) throw new Error('Gemini API is temporarily unavailable. Please try again in a moment.')
                        throw new Error(data.error || 'AI request failed')
                      }
                      const raw = data.text?.trim() || ''
                      console.log('[Comment AI] Raw response:', raw)
                      // Parse JSON response
                      let parsed = null
                      try {
                        const jsonMatch = raw.match(/```json\s*([\s\S]*?)\s*```/) || raw.match(/```\s*([\s\S]*?)\s*```/) || raw.match(/\{[\s\S]*\}/)
                        parsed = JSON.parse(jsonMatch ? (jsonMatch[1] ?? jsonMatch[0]) : raw)
                      } catch {
                        // If JSON parse fails, treat entire response as the comment
                        parsed = { contradiction: false, comment: raw }
                      }
                      if (parsed.contradiction === true) {
                        setCommentAiContradiction({ reason: parsed.reason || 'The STAR and WISH inputs appear to overlap.' })
                      } else {
                        setCommentAiResult(parsed.comment || raw)
                      }
                    } catch (err) {
                      setCommentAiError(err.message)
                    } finally {
                      setCommentAiLoading(false)
                    }
                  }}
                  className="px-4 py-2 bg-purple-600 text-white rounded-md hover:bg-purple-700 disabled:bg-purple-300 disabled:cursor-not-allowed text-sm flex items-center gap-2"
                >
                  {commentAiLoading ? (
                    <><span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Generating...</>
                  ) : (
                    <><FontAwesomeIcon icon={faLightbulb} /> Generate Comment</>
                  )}
                </button>
              </div>
              {commentAiContradiction && (
                <div className="mt-3 p-3 rounded-md text-sm flex items-start gap-2" style={{ background: '#fef3c7', border: '1px solid #d97706', color: '#92400e' }}>
                  <span className="mt-0.5">⚠️</span>
                  <div>
                    <p className="font-medium">Contradiction detected between STAR and WISH</p>
                    <p className="text-xs mt-1">{commentAiContradiction.reason}</p>
                    <p className="text-xs mt-1" style={{ color: '#b45309' }}>Please revise your inputs so the WISH describes a genuine growth area, not something already listed as a strength.</p>
                  </div>
                </div>
              )}
              {commentAiError && (
                <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-700 flex items-start gap-2">
                  <span className="mt-0.5">⚠️</span>
                  <div>
                    <p className="font-medium">Failed to generate comment</p>
                    <p className="text-xs mt-1">{commentAiError}</p>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
                <div className="flex items-center gap-2 mb-3">
                  <FontAwesomeIcon icon={faLightbulb} className="text-purple-600" />
                  <span className="text-sm font-semibold text-purple-800">AI-Generated Comment</span>
                  <span className="ml-auto text-xs" style={{ color: commentAiResult.length > 630 ? '#dc2626' : '#a855f7' }}>
                    {commentAiResult.length}/630 chars
                  </span>
                </div>
                <textarea
                  value={commentAiResult}
                  onChange={(e) => setCommentAiResult(e.target.value)}
                  rows={6}
                  maxLength={630}
                  className="w-full px-3 py-2 border border-purple-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white resize-y"
                />
                {commentAiResult.length > 590 && (
                  <p className="text-xs mt-1" style={{ color: '#dc2626' }}>Approaching 630 character limit. Trim before inserting.</p>
                )}
                <p className="text-xs text-purple-500 mt-2">You can edit the comment above before inserting.</p>
              </div>

              <div className="flex justify-between gap-3 pt-1">
                <button
                  onClick={() => { setCommentAiResult(''); setCommentAiContradiction(null) }}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 text-sm flex items-center gap-2"
                >
                  ← Back
                </button>
                <div className="flex gap-2">
                  <button
                    disabled={commentAiRefining}
                    onClick={async () => {
                      const refinePrompt = `You are editing a report card comment. Rewrite the comment below following these rules:
- Keep it factual and specific — what the student actually does
- Remove all inflated adjectives ("exceptional", "outstanding", "brilliant", "phenomenal", "remarkable", "incredible", "amazing")
- Remove vague, unmeasurable trait words that cannot be observed or verified ("strong", "capable", "talented", "gifted", "natural", "smart", "intelligent") — replace them with the specific behaviour or action that shows that quality instead
- Remove flowery phrases ("shines brightly", "remarkable journey", "truly inspiring")
- Use plain, direct language that parents and students can easily understand
- Keep the same structure: two strengths + one growth area
- Stay under 630 characters
- Keep the student's first name
- Write in English only regardless of the original language
- Return ONLY the rewritten comment text, nothing else

Original comment:
${commentAiResult}`
                      console.log('[Comment AI] Refine prompt:', refinePrompt)
                      setCommentAiRefining(true)
                      try {
                        const res = await fetch('/api/gemini', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ prompt: refinePrompt })
                        })
                        const data = await res.json()
                        if (!res.ok || data.error) throw new Error(data.error || 'Refine failed')
                        const refined = data.text?.trim() || ''
                        console.log('[Comment AI] Refined result:', refined)
                        setCommentAiResult(refined.slice(0, 630))
                      } catch (err) {
                        setCommentAiError(err.message)
                      } finally {
                        setCommentAiRefining(false)
                      }
                    }}
                    className="px-4 py-2 text-sm rounded-md flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ background: '#f3e8ff', color: '#7e22ce', border: '1px solid #d8b4fe' }}
                  >
                    {commentAiRefining ? (
                      <><span className="inline-block w-4 h-4 border-2 border-purple-700 border-t-transparent rounded-full animate-spin" /> Refining...</>
                    ) : (
                      <><FontAwesomeIcon icon={faLightbulb} /> Refine</>  
                    )}
                  </button>
                  <button
                    onClick={() => { setCommentAiModalOpen(false); setCommentAiResult('') }}
                    className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={commentAiResult.length > 630}
                    onClick={() => {
                      if (commentAiTarget) {
                        updateCommentText(commentAiTarget.user_id, commentAiResult)
                      }
                      setCommentAiModalOpen(false)
                      setCommentAiResult('')
                    }}
                    className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-sm flex items-center gap-2"
                  >
                    <FontAwesomeIcon icon={faCheck} /> Insert to Comment
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* Comment Refine Modal */}
      <Modal
        isOpen={refineModalOpen}
        onClose={() => { if (!refineLoading) { setRefineModalOpen(false); setRefineResult(null); setRefineError('') } }}
        title={`Refine Comment — ${refineModalTarget?.nama || 'Student'}`}
        size="lg"
        containerStyle={{ background: theme.cardBg }}
        headerStyle={{ borderColor: theme.border }}
        titleStyle={{ color: theme.textPrimary }}
      >
        <div className="space-y-4">
          {/* Original comment */}
          <div>
            <p className="text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: theme.textSecondary }}>Komentar Asli</p>
            <div className="px-3 py-2.5 rounded-md text-sm whitespace-pre-wrap" style={{ background: theme.subtleBg, border: `1px solid ${theme.border}`, color: theme.textBody }}>
              {refineOriginal || '—'}
            </div>
            <p className="text-xs mt-1 text-right" style={{ color: theme.textSecondary }}>{refineOriginal.length}/630</p>
          </div>

          {/* Action */}
          {!refineResult && !refineLoading && (
            <div className="flex justify-end gap-3 pt-1">
              <button
                onClick={() => { setRefineModalOpen(false); setRefineResult(null); setRefineError('') }}
                className="px-4 py-2 text-sm rounded-md"
                style={{ border: `1px solid ${theme.border}`, background: theme.subtleBg, color: theme.textSecondary }}
              >
                Batal
              </button>
              <button
                onClick={async () => {
                  setRefineLoading(true)
                  setRefineError('')
                  const prompt = `You are reviewing a report card comment written by a teacher. Your job is to improve it.

Rules for a good comment:
- Factual and specific — describes what the student actually does
- No inflated adjectives: "exceptional", "outstanding", "brilliant", "phenomenal", "remarkable", "incredible", "amazing"
- No vague, unmeasurable trait words ("strong", "capable", "talented", "gifted", "natural", "smart", "intelligent") — replace with the specific observable behaviour that demonstrates that quality
- No flowery phrases: "shines brightly", "remarkable journey", "truly inspiring", "goes above and beyond"
- Plain, direct language that parents and students can easily understand
- Max 630 characters
- Write in English only regardless of the original language of the comment

If the comment already meets all the rules above, return:
{"no_change": true, "reason": "Brief explanation in English of why it is already good enough."}

If the comment needs improvement, rewrite it and return:
{"no_change": false, "reason": "Brief explanation in English of what was changed and why.", "refined": "The improved comment text in English, max 630 chars."}

Comment to review:
${refineOriginal}`
                  console.log('[Refine Modal] Prompt sent to Gemini:\n', prompt)
                  try {
                    const res = await fetch('/api/gemini', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ prompt })
                    })
                    const data = await res.json()
                    if (!res.ok || data.error) throw new Error(data.error || 'Refine failed')
                    const raw = data.text?.trim() || ''
                    console.log('[Refine Modal] Raw response:', raw)
                    let parsed = null
                    try {
                      const jsonMatch = raw.match(/```json\s*([\s\S]*?)\s*```/) || raw.match(/```\s*([\s\S]*?)\s*```/) || raw.match(/\{[\s\S]*\}/)
                      parsed = JSON.parse(jsonMatch ? (jsonMatch[1] ?? jsonMatch[0]) : raw)
                    } catch {
                      parsed = { no_change: false, reason: 'AI returned an unexpected response.', refined: raw.slice(0, 630) }
                    }
                    if (parsed.no_change) {
                      console.log('[Refine Modal] Result: no_change=true, reason:', parsed.reason)
                      setRefineResult({ no_change: true, reason: parsed.reason || 'Comment is already good.' })
                    } else {
                      const refinedText = (parsed.refined || raw).slice(0, 630)
                      console.log('[Refine Modal] Result: no_change=false, refined:', refinedText)
                      setRefineResult({ no_change: false, reason: parsed.reason || '', refined: refinedText })
                    }
                  } catch (err) {
                    setRefineError(err.message)
                  } finally {
                    setRefineLoading(false)
                  }
                }}
                className="px-4 py-2 text-sm rounded-md flex items-center gap-2"
                style={{ background: '#f3e8ff', color: '#7e22ce', border: '1px solid #d8b4fe' }}
              >
                <FontAwesomeIcon icon={faLightbulb} /> Analisa & Refine
              </button>
            </div>
          )}

          {/* Loading */}
          {refineLoading && (
            <div className="flex items-center justify-center gap-2 py-6" style={{ color: theme.textSecondary }}>
              <span className="inline-block w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
              <span className="text-sm">AI sedang menganalisa komentar...</span>
            </div>
          )}

          {/* Error */}
          {refineError && (
            <div className="p-3 rounded-md text-sm flex items-start gap-2" style={{ background: '#fef2f2', border: '1px solid #fca5a5', color: '#991b1b' }}>
              <span>⚠️</span>
              <span>{refineError}</span>
            </div>
          )}

          {/* Result */}
          {refineResult && (
            <div className="space-y-3">
              {refineResult.no_change ? (
                /* Already good */
                <div className="p-4 rounded-md flex items-start gap-3" style={{ background: '#f0fdf4', border: '1px solid #86efac' }}>
                  <span className="text-xl mt-0.5">✅</span>
                  <div>
                    <p className="text-sm font-semibold" style={{ color: '#15803d' }}>Komentar sudah cukup bagus, tidak ada yang perlu dirubah.</p>
                    <p className="text-xs mt-1" style={{ color: '#166534' }}>{refineResult.reason}</p>
                  </div>
                </div>
              ) : (
                /* Has changes */
                <>
                  {/* Reason */}
                  <div className="p-3 rounded-md flex items-start gap-2" style={{ background: '#fefce8', border: '1px solid #fde047', color: '#854d0e' }}>
                    <span>💡</span>
                    <div>
                      <p className="text-xs font-semibold mb-0.5">Alasan perubahan</p>
                      <p className="text-xs">{refineResult.reason}</p>
                    </div>
                  </div>
                  {/* New comment */}
                  <div>
                    <p className="text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: theme.textSecondary }}>Komentar Baru</p>
                    <div className="px-3 py-2.5 rounded-md text-sm whitespace-pre-wrap" style={{ background: '#f0fdf4', border: '1px solid #86efac', color: '#166534' }}>
                      {refineResult.refined}
                    </div>
                    <p className="text-xs mt-1 text-right" style={{ color: theme.textSecondary }}>{(refineResult.refined || '').length}/630</p>
                  </div>
                </>
              )}

              {/* Buttons */}
              <div className="flex justify-end gap-3 pt-1">
                <button
                  onClick={() => { setRefineResult(null); setRefineError('') }}
                  className="px-4 py-2 text-sm rounded-md"
                  style={{ border: `1px solid ${theme.border}`, background: theme.subtleBg, color: theme.textSecondary }}
                >
                  ← Coba Lagi
                </button>
                <button
                  onClick={() => { setRefineModalOpen(false); setRefineResult(null) }}
                  className="px-4 py-2 text-sm rounded-md"
                  style={{ border: `1px solid ${theme.border}`, background: theme.subtleBg, color: theme.textSecondary }}
                >
                  Tutup
                </button>
                {!refineResult.no_change && (
                  <button
                    onClick={() => {
                      if (refineModalTarget) updateCommentText(refineModalTarget.user_id, refineResult.refined)
                      setRefineModalOpen(false)
                      setRefineResult(null)
                    }}
                    className="px-4 py-2 text-sm rounded-md flex items-center gap-2"
                    style={{ background: '#16a34a', color: '#ffffff', border: 'none' }}
                  >
                    <FontAwesomeIcon icon={faCheck} /> Gunakan Komentar Baru
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Weekly Overview Export Modal */}
      <Modal
        isOpen={woDocxModalOpen}
        onClose={() => !woDocxLoading && setWoDocxModalOpen(false)}
        title="Export Weekly Overview"
      >
        <div className="space-y-4">
          <p className="text-xs text-gray-600">
            Generate and download Microsoft Word Weekly Overview for parents, compiling all subjects for the selected class and week.
          </p>

          {woDocxError && (
            <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-md">
              {woDocxError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              {t('topicNew.fields.academicYear') || 'Academic Year'}
            </label>
            <select
              value={woDocxYearId}
              onChange={e => {
                setWoDocxYearId(e.target.value)
              }}
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">{t('topicNew.weeklyPlanTab.allYears') || 'All Academic Years'}</option>
              {yearOptions.map(y => (
                <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              {t('topicNew.fields.class') || 'Class'} <span className="text-red-500">*</span>
            </label>
            <select
              value={woDocxKelasId}
              onChange={e => setWoDocxKelasId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Select Class</option>
              {allKelasRaw
                .filter(k => !woDocxYearId || String(k.kelas_year_id) === String(woDocxYearId))
                .sort((a, b) => a.kelas_nama.localeCompare(b.kelas_nama, 'id'))
                .map(k => {
                  const yr = yearOptions.find(y => String(y.year_id) === String(k.kelas_year_id))
                  const yearSuffix = !woDocxYearId && yr ? ` (${yr.year_name})` : ''
                  const isWali = k.kelas_user_id === parseInt(localStorage.getItem('kr_id') || '0')
                  return (
                    <option key={k.kelas_id} value={k.kelas_id}>
                      {k.kelas_nama}{yearSuffix} {isWali ? '(Homeroom)' : ''}
                    </option>
                  )
                })}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Month / Bulan <span className="text-red-500">*</span>
              </label>
              <select
                value={woDocxMonth}
                onChange={e => setWoDocxMonth(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {woDocxMonthOptions.map(m => (
                  <option key={m.val} value={m.val}>{m.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Week / Minggu <span className="text-red-500">*</span>
              </label>
              <select
                value={woDocxDate}
                onChange={e => setWoDocxDate(e.target.value)}
                disabled={woDocxWeekOptions.length === 0}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {woDocxWeekOptions.map(w => (
                  <option key={w.mondayDate} value={w.mondayDate}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-gray-100 dark:border-gray-700">
            <button
              onClick={() => setWoDocxModalOpen(false)}
              disabled={woDocxLoading}
              className="px-4 py-2 text-xs border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePreviewWo}
                disabled={woDocxLoading}
                className="px-4 py-2 text-xs bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 rounded-md disabled:opacity-50 flex items-center gap-1.5 font-semibold transition-all"
              >
                {woPreviewLoading ? (
                  <>
                    <FontAwesomeIcon icon={faSpinner} spin />
                    Loading Preview...
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faEye} />
                    Preview
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadWoDocx}
                disabled={woDocxLoading}
                className="px-4 py-2 text-xs bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 flex items-center gap-1.5 font-semibold transition-all shadow-sm"
              >
                {woDocxLoading && !woPreviewLoading ? (
                  <>
                    <FontAwesomeIcon icon={faSpinner} spin />
                    Downloading...
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faFileWord} />
                    Download
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Weekly Overview Live Preview Modal */}
      {woPreviewModalOpen && woPreviewData && (
        <Modal
          isOpen={woPreviewModalOpen}
          onClose={() => setWoPreviewModalOpen(false)}
          title={`Weekly Overview Preview — ${woPreviewData.kelasNama}`}
          size="xl"
        >
          <div className="space-y-4">
            {/* Modal Actions Bar */}
            <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex-wrap gap-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center flex-wrap gap-2">
                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[11px] font-bold">{woPreviewData.kelasNama}</span>
                <span>Week: <strong>{woPreviewData.weekLabel}</strong></span>
                <span className="px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium">
                  {woPreviewData.presetName ? `Preset: ${woPreviewData.presetName}` : 'Live Schedule'}
                </span>
                {woPreviewData.slotCoverage && (
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      woPreviewData.slotCoverage.total > 0 && woPreviewData.slotCoverage.filled === woPreviewData.slotCoverage.total
                        ? 'bg-emerald-100 text-emerald-800'
                        : woPreviewData.slotCoverage.filled > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {woPreviewData.slotCoverage.filled} / {woPreviewData.slotCoverage.total} lessons filled
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadWoDocx}
                  disabled={woDocxLoading}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 shadow-sm disabled:opacity-50 transition-all"
                >
                  <FontAwesomeIcon icon={faFileWord} />
                  Download
                </button>
              </div>
            </div>

            {/* Scrollable Preview Card */}
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-x-auto text-slate-800 dark:text-slate-100 max-h-[70vh] overflow-y-auto">
              {/* Document Header */}
              <div className="text-center mb-6 border-b pb-4 border-slate-200 dark:border-slate-800">
                <h2 className="text-xl font-bold tracking-wide text-slate-900 dark:text-white uppercase">WEEKLY OVERVIEW {woPreviewData.kelasNama}</h2>
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-400 mt-1">{woPreviewData.weekLabel}</p>
              </div>

              {/* Schedule Table */}
              <table className="w-full text-xs border-collapse border border-slate-300 dark:border-slate-700">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold border-b border-slate-300 dark:border-slate-700">
                    <th className="border border-slate-300 dark:border-slate-700 p-2.5 w-24 text-center">Time</th>
                    {woPreviewData.days.map(d => (
                      <th key={d} className="border border-slate-300 dark:border-slate-700 p-2.5 text-center min-w-[150px]">{d}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {woPreviewData.timeSlots.map((slotKey, slotIdx) => {
                    const [startT, endT] = slotKey.split('|')
                    return (
                      <tr key={slotKey} className="align-top">
                        <td className="border border-slate-300 dark:border-slate-700 p-2 font-mono text-[11px] text-center text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 font-medium whitespace-nowrap">
                          {startT}<br /><span className="text-[10px] text-slate-400">–</span><br />{endT}
                        </td>
                        {woPreviewData.days.map(dayName => {
                          // 1. Holiday cell (spans whole column height for this day)
                          const holidayCell = woPreviewData.cells[`${dayName}|HOLIDAY`]
                          if (holidayCell) {
                            if (slotIdx === 0) {
                              return (
                                <td
                                  key={dayName}
                                  rowSpan={woPreviewData.timeSlots.length}
                                  className="border border-slate-300 dark:border-slate-700 p-4 text-center align-middle font-bold text-sm"
                                  style={{ backgroundColor: '#5A3333', color: '#FFFFFF' }}
                                >
                                  <div className="text-sm font-bold tracking-wide uppercase text-red-100">
                                    [ {holidayCell.label || 'HOLIDAY'} ]
                                  </div>
                                  {holidayCell.note && (
                                    <div className="text-xs font-normal italic mt-1 text-red-200">{holidayCell.note}</div>
                                  )}
                                </td>
                              )
                            }
                            return null
                          }

                          // 2. Normal / Event / Covered cell for this slotKey
                          const cellKey = `${dayName}|${slotKey}`
                          const cell = woPreviewData.cells[cellKey]

                          if (cell && cell.type === 'covered') {
                            return null
                          }

                          if (!cell || cell.type === 'empty') {
                            return (
                              <td key={dayName} className="border border-slate-300 dark:border-slate-700 p-2 text-center text-slate-400 text-xs">
                                -
                              </td>
                            )
                          }

                          if (cell.type === 'event') {
                            return (
                              <td key={dayName} className="border border-slate-300 dark:border-slate-700 p-2.5 bg-amber-100 text-amber-900 text-xs font-semibold text-center align-middle">
                                📌 {cell.label}
                              </td>
                            )
                          }

                          const items = Array.isArray(cell.items) && cell.items.length > 0 ? cell.items : [cell]
                          const customColor = cell.customColor || items.find(i => i.customColor)?.customColor

                          let cellStyle = {}
                          let textClass = "text-slate-800 dark:text-slate-200"
                          let labelClass = "text-slate-500 dark:text-slate-400"
                          let borderClass = "border-slate-200 dark:border-slate-700"

                          if (customColor) {
                            const hex = customColor.replace('#', '')
                            cellStyle = { backgroundColor: `#${hex}` }

                            const r = parseInt(hex.substring(0, 2), 16) || 0
                            const g = parseInt(hex.substring(2, 4), 16) || 0
                            const b = parseInt(hex.substring(4, 6), 16) || 0
                            const brightness = (r * 299 + g * 587 + b * 114) / 1000
                            if (brightness < 140) {
                              textClass = "text-white"
                              labelClass = "text-slate-200"
                              borderClass = "border-white/20"
                            }
                          }

                          return (
                            <td
                              key={dayName}
                              rowSpan={cell.rowSpan && cell.rowSpan > 1 ? cell.rowSpan : undefined}
                              style={cellStyle}
                              className={`border border-slate-300 dark:border-slate-700 p-3 align-top ${!customColor ? 'bg-white dark:bg-slate-900' : ''}`}
                            >
                              <div className="space-y-3">
                                {items.map((item, idx) => (
                                  <div key={idx} className={idx > 0 ? `pt-2.5 border-t ${borderClass}` : ''}>
                                    <div className={`font-bold text-xs mb-1.5 ${textClass}`}>
                                      {item.subject}
                                    </div>

                                    {item.objectives && (
                                      <div className="mb-1.5">
                                        <div className={`text-[10px] font-semibold uppercase tracking-wide ${labelClass}`}>Learning Goals:</div>
                                        <div className={`text-xs leading-relaxed whitespace-pre-wrap ${textClass}`}>{item.objectives}</div>
                                      </div>
                                    )}

                                    {item.resources && (
                                      <div>
                                        <div className={`text-[10px] font-semibold uppercase tracking-wide ${labelClass}`}>Resource:</div>
                                        <div className={`text-xs leading-relaxed whitespace-pre-wrap ${textClass}`}>{item.resources}</div>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>

              {/* Principal Signature Section */}
              {woPreviewData.reportSettings && (
                <div className="mt-8 flex justify-end">
                  <div className="text-center min-w-[200px]">
                    <p className="text-xs text-slate-500 mb-2">Approved by,</p>
                    <div className="h-16 flex items-center justify-center relative my-1">
                      {woPreviewData.reportSettings.signatureUrl && (
                        <img
                          src={woPreviewData.reportSettings.signatureUrl}
                          alt="Signature"
                          className="h-14 object-contain max-w-[160px]"
                        />
                      )}
                      {woPreviewData.reportSettings.stampUrl && (
                        <img
                          src={woPreviewData.reportSettings.stampUrl}
                          alt="Stamp"
                          className="h-14 object-contain absolute opacity-85 pointer-events-none"
                          style={{ right: '10%' }}
                        />
                      )}
                    </div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white border-t border-slate-300 dark:border-slate-700 pt-1 mt-1">
                      {woPreviewData.reportSettings.principalName || 'Principal'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {woPreviewData.reportSettings.principalTitle || 'Principal'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Unsaved Weekly Plan Changes Confirmation Modal */}
      {unsavedModalOpen && (
        <Modal
          isOpen={unsavedModalOpen}
          onClose={() => {
            setUnsavedModalOpen(false)
            setPendingAction(null)
          }}
          title="⚠️ Unsaved Weekly Plan Changes"
          size="sm"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 font-bold text-base flex-shrink-0">
                ⚠️
              </div>
              <div>
                <h4 className="text-xs font-bold text-amber-800">
                  You have unsaved changes in your Weekly Plan
                </h4>
                <p className="text-xs text-gray-600 dark:text-gray-300 mt-1 leading-relaxed">
                  You are attempting to navigate away or change filters. Would you like to save your modifications before proceeding, or discard them?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100 dark:border-gray-700/60">
              <button
                type="button"
                onClick={() => {
                  setUnsavedModalOpen(false)
                  setPendingAction(null)
                }}
                className="px-3.5 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-md transition-colors"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsWeeklyPlanDirty(false)
                  setUnsavedModalOpen(false)
                  if (pendingAction) {
                    const act = pendingAction
                    setPendingAction(null)
                    act()
                  }
                }}
                className="px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-md transition-colors"
              >
                Discard Changes
              </button>

              <button
                type="button"
                onClick={async () => {
                  await saveWeeklyPlans()
                  setUnsavedModalOpen(false)
                  if (pendingAction) {
                    const act = pendingAction
                    setPendingAction(null)
                    act()
                  }
                }}
                disabled={savingWeeklyPlans}
                className="px-4 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-md transition-colors shadow-sm flex items-center gap-1.5"
              >
                {savingWeeklyPlans ? <FontAwesomeIcon icon={faSpinner} spin /> : <FontAwesomeIcon icon={faSave} />}
                Save & Proceed
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Unit / Topic Modal */}
      {deleteTopicModalOpen && (
        <Modal
          isOpen={deleteTopicModalOpen}
          onClose={() => {
            if (!deleteTopicLoading) {
              setDeleteTopicModalOpen(false)
              setTopicToDelete(null)
            }
          }}
          title={deleteTopicBlocked ? "⚠️ Cannot Delete Unit" : "🗑️ Confirm Unit Deletion"}
          size="sm"
        >
          <div className="space-y-4">
            {deleteTopicChecking ? (
              <div className="flex flex-col items-center justify-center py-6 gap-2">
                <FontAwesomeIcon icon={faSpinner} spin className="text-xl text-blue-600" />
                <p className="text-xs text-gray-500">Checking student grades on unit assessments...</p>
              </div>
            ) : deleteTopicBlocked ? (
              <>
                <div className="flex items-start gap-3 p-3.5 bg-amber-50 dark:bg-amber-950/40 rounded-lg border border-amber-200 dark:border-amber-800">
                  <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-900/60 flex items-center justify-center text-amber-600 dark:text-amber-400 font-bold text-base flex-shrink-0">
                    ⚠️
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-amber-900 dark:text-amber-300">
                      Deletion Blocked by System (Student Grades Found)
                    </h4>
                    <p className="text-xs text-amber-700 dark:text-amber-400 mt-1 leading-relaxed">
                      This unit <strong>cannot be deleted</strong> because <strong>{deleteTopicGradeCount} student grade record(s)</strong> have already been entered for assessment(s) in this unit.
                    </p>
                  </div>
                </div>
                <div className="p-3 bg-gray-50 dark:bg-gray-800/80 rounded-lg border border-gray-200 dark:border-gray-700 space-y-1 text-xs">
                  <div><span className="text-gray-500">Unit:</span> <span className="font-bold text-gray-900 dark:text-gray-100">Unit {topicToDelete?.topic_urutan || '-'} — {topicToDelete?.topic_nama}</span></div>
                  {topicToDelete?.topic_subject_id && <div><span className="text-gray-500">Subject:</span> <span className="font-medium text-gray-700 dark:text-gray-300">{subjectMap.get(topicToDelete.topic_subject_id)}</span></div>}
                  {topicToDelete?.topic_kelas_id && <div><span className="text-gray-500">Class:</span> <span className="font-medium text-gray-700 dark:text-gray-300">{kelasNameMap.get(topicToDelete.topic_kelas_id)}</span></div>}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                  In accordance with system security rules, deleting a unit with existing grades is strictly prohibited to protect the integrity of student report cards. If you truly need to delete this unit, please remove all student grade entries first via the <em>Assessment Grading</em> tab.
                </p>
                <div className="flex justify-end pt-2 border-t border-gray-100 dark:border-gray-700">
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteTopicModalOpen(false)
                      setTopicToDelete(null)
                    }}
                    className="px-4 py-2 text-xs font-semibold bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 rounded-md hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors"
                  >
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="p-3.5 bg-red-50 dark:bg-red-950/40 rounded-lg border border-red-200 dark:border-red-900/60">
                  <div className="flex items-center gap-2 text-red-900 dark:text-red-300 font-bold text-xs">
                    <span>⚠️</span>
                    <span>STRICT WARNING: Permanent Deletion</span>
                  </div>
                  <p className="text-xs text-red-700 dark:text-red-400 mt-1.5 leading-relaxed">
                    This unit does not have student grades yet. However, deleting this unit will <strong>permanently remove all associated data</strong>:
                  </p>
                  <ul className="mt-1.5 list-disc list-inside text-[11px] text-red-800 dark:text-red-300 space-y-0.5">
                    <li>IB Unit Planner document design & reflections</li>
                    <li>Associated assessments & criteria rubrics</li>
                    <li>Weekly learning plans & schedules (weekly plan)</li>
                  </ul>
                  <p className="text-[11px] text-red-600 dark:text-red-400 font-semibold mt-1.5">
                    This action is permanent and CANNOT BE UNDONE.
                  </p>
                </div>

                <div className="p-3 bg-gray-50 dark:bg-gray-800/80 rounded-lg border border-gray-200 dark:border-gray-700 space-y-1 text-xs">
                  <div><span className="text-gray-500">Unit:</span> <span className="font-bold text-gray-900 dark:text-gray-100">Unit {topicToDelete?.topic_urutan || '-'} — {topicToDelete?.topic_nama}</span></div>
                  {topicToDelete?.topic_subject_id && <div><span className="text-gray-500">Subject:</span> <span className="font-medium text-gray-700 dark:text-gray-300">{subjectMap.get(topicToDelete.topic_subject_id)}</span></div>}
                  {topicToDelete?.topic_kelas_id && <div><span className="text-gray-500">Class:</span> <span className="font-medium text-gray-700 dark:text-gray-300">{kelasNameMap.get(topicToDelete.topic_kelas_id)}</span></div>}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteTopicModalOpen(false)
                      setTopicToDelete(null)
                    }}
                    disabled={deleteTopicLoading}
                    className="px-4 py-2 text-xs font-semibold text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDeleteTopic}
                    disabled={deleteTopicLoading}
                    className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-md transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {deleteTopicLoading ? <FontAwesomeIcon icon={faSpinner} spin /> : <FontAwesomeIcon icon={faTrash} />}
                    Yes, Delete All Data for This Unit
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}

      {/* Delete Single Week Confirmation Modal */}
      {deleteSingleWeekModal && selectedTopicForWeekly && (
        <Modal
          isOpen={Boolean(deleteSingleWeekModal)}
          onClose={() => {
            if (!savingWeeklyPlans) setDeleteSingleWeekModal(null)
          }}
          title={`🗑️ Confirm Delete Week ${deleteSingleWeekModal.weekNumber}`}
          size="sm"
        >
          <div className="space-y-4">
            <div className="p-3.5 bg-red-50 dark:bg-red-950/40 rounded-lg border border-red-200 dark:border-red-900/60">
              <div className="flex items-center gap-2 text-red-900 dark:text-red-300 font-bold text-xs">
                <span>⚠️</span>
                <span>Permanent Deletion</span>
              </div>
              <p className="text-xs text-red-700 dark:text-red-400 mt-1.5 leading-relaxed">
                Are you sure you want to delete <strong>Week {deleteSingleWeekModal.weekNumber}</strong> ({deleteSingleWeekModal.sessionCount}{' '}
                {deleteSingleWeekModal.sessionCount === 1 ? 'session' : 'sessions'}) for &ldquo;{selectedTopicForWeekly.topic_nama}&rdquo;? This action cannot be undone.
              </p>
            </div>

            {deleteSingleWeekModal.willShiftCount > 0 ? (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                <strong>Auto-Renumber:</strong> Weeks {deleteSingleWeekModal.weekNumber + 1}–{deleteSingleWeekModal.totalWeeks} will automatically shift to{' '}
                Weeks {deleteSingleWeekModal.weekNumber}–{deleteSingleWeekModal.totalWeeks - 1} so Unit Planner PDF numbering stays sequential with no gaps.
              </div>
            ) : deleteSingleWeekModal.totalWeeks <= 1 ? (
              <div className="p-3 bg-gray-50 dark:bg-gray-800/80 rounded-lg border border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                Since Week 1 is the only week in this unit, deleting it will clear its content and reset it to an empty Week 1.
              </div>
            ) : null}

            <div className="p-3 bg-gray-50 dark:bg-gray-800/80 rounded-lg border border-gray-200 dark:border-gray-700 space-y-1 text-xs">
              <div>
                <span className="text-gray-500">Unit:</span>{' '}
                <span className="font-bold text-gray-900 dark:text-gray-100">
                  Unit {selectedTopicForWeekly.topic_urutan || '-'} — {selectedTopicForWeekly.topic_nama}
                </span>
              </div>
              <div>
                <span className="text-gray-500">Week to Delete:</span>{' '}
                <span className="font-semibold text-red-600 dark:text-red-400">Week {deleteSingleWeekModal.weekNumber}</span>
              </div>
              <div>
                <span className="text-gray-500">Resulting Duration:</span>{' '}
                <span className="font-medium text-gray-700 dark:text-gray-300">
                  {deleteSingleWeekModal.totalWeeks <= 1
                    ? 'Reset to empty Week 1'
                    : `${deleteSingleWeekModal.totalWeeks} weeks → ${deleteSingleWeekModal.totalWeeks - 1} ${deleteSingleWeekModal.totalWeeks - 1 === 1 ? 'week' : 'weeks'}`}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setDeleteSingleWeekModal(null)}
                disabled={savingWeeklyPlans}
                className="px-4 py-2 text-xs font-semibold text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteSingleWeek}
                disabled={savingWeeklyPlans}
                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-md transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {savingWeeklyPlans ? <FontAwesomeIcon icon={faSpinner} spin /> : <FontAwesomeIcon icon={faTrash} />}
                Yes, Delete Week {deleteSingleWeekModal.weekNumber}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* MYP Student Report Preview Modal */}
      <MypReportPreviewModal
        isOpen={showReportPreviewModal}
        onClose={() => setShowReportPreviewModal(false)}
        reportFilters={reportFilters}
        reportStudents={reportStudents}
        reportKelasOptions={reportKelasOptions}
        reportYears={reportYears}
        includeCpPage={includeCpPage}
        onSelectStudent={(studentId) => handleReportFilterChange('student', String(studentId))}
        theme={theme}
        isDark={isDark}
      />
    </div>
  )
}
