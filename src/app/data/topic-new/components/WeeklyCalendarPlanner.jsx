'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/utils'
import {
  resolveTimetableForWeek,
  getMondayOfDate,
  getFridayOfMonday,
  toLocalISODate,
} from '@/lib/timetableResolver'
import { fetchEffectiveExceptionsForRange } from '@/lib/holidayResolver'
import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChevronLeft,
  faChevronRight,
  faPen,
  faCheck,
  faSpinner,
  faSave,
  faTrash,
  faCalendarDay,
  faClock,
  faBookOpen,
  faExclamationTriangle,
  faArrowRight,
  faChalkboardTeacher,
  faBan,
} from '@fortawesome/free-solid-svg-icons'
import {
  mergeConsecutiveSlots,
  unpackWeeklyPlanRow,
  isSessionEmpty,
  suggestDefaultUnitAndWeek,
  reconcileTopicWeeklyPlans,
} from '../lib/weeklyCalendarHelpers'

const DAY_META = [
  { dayName: 'Monday', short: 'Mon', offset: 0 },
  { dayName: 'Tuesday', short: 'Tue', offset: 1 },
  { dayName: 'Wednesday', short: 'Wed', offset: 2 },
  { dayName: 'Thursday', short: 'Thu', offset: 3 },
  { dayName: 'Friday', short: 'Fri', offset: 4 },
]

function addDaysLocal(isoDate, deltaDays) {
  if (!isoDate) return ''
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(y, m - 1, d + deltaDays)
  return toLocalISODate(dt)
}

function formatDayHeader(isoDate) {
  if (!isoDate) return { dayNum: '', monthShort: '' }
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return {
    dayNum: String(dt.getDate()).padStart(2, '0'),
    monthShort: dt.toLocaleDateString('en-US', { month: 'short' }),
  }
}

function formatWeekRangeTitle(mondayIso, fridayIso) {
  if (!mondayIso || !fridayIso) return ''
  const [y1, m1, d1] = mondayIso.split('-').map(Number)
  const [y2, m2, d2] = fridayIso.split('-').map(Number)
  const dt1 = new Date(y1, m1 - 1, d1)
  const dt2 = new Date(y2, m2 - 1, d2)
  const sameMonth = m1 === m2 && y1 === y2
  if (sameMonth) {
    const monMonth = dt1.toLocaleDateString('en-US', { month: 'short' })
    return `${monMonth} ${dt1.getDate()} – ${dt2.getDate()}, ${y2}`
  }
  const s1 = dt1.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const s2 = dt2.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return `${s1} – ${s2}`
}

function formatFullDateDisplay(isoDate) {
  if (!isoDate) return ''
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export default function WeeklyCalendarPlanner({
  yearOptions = [],
  allKelasRaw = [],
  topics = [],
  currentUserId = null,
  isAdmin = false,
  initialYearId = '',
  theme,
  isDark,
  t,
  onPlanSaved,
  onGoToOverview,
}) {
  const todayIso = useMemo(() => toLocalISODate(new Date()), [])

  // Selected Academic Year
  const [calYearId, setCalYearId] = useState(() => {
    if (initialYearId) return String(initialYearId)
    return ''
  })

  // Auto-resolve default year once yearOptions load
  useEffect(() => {
    if (yearOptions.length === 0) return
    if (calYearId && yearOptions.some(y => String(y.year_id) === String(calYearId))) return
    const currentYr = yearOptions.find(y => {
      if (!y.start_date || !y.end_date) return false
      return todayIso >= y.start_date && todayIso <= y.end_date
    })
    setCalYearId(String(currentYr ? currentYr.year_id : yearOptions[0].year_id))
  }, [yearOptions, calYearId, todayIso])

  // Active calendar Monday -> Friday
  const [weekMondayIso, setWeekMondayIso] = useState(() => getMondayOfDate(new Date()))
  const weekFridayIso = useMemo(() => getFridayOfMonday(weekMondayIso), [weekMondayIso])

  // Mobile day selector (0..4 => Mon..Fri)
  const [mobileDayIdx, setMobileDayIdx] = useState(() => {
    const dow = new Date().getDay()
    if (dow >= 1 && dow <= 5) return dow - 1
    return 0
  })

  // Year metadata (detail_kelas + subject + optional admin teacher directory)
  const [metaLoading, setMetaLoading] = useState(false)
  const [yearDkList, setYearDkList] = useState([])
  const [subjMap, setSubjMap] = useState(new Map())
  const [teacherOptions, setTeacherOptions] = useState([]) // Admin-only list of { user_id, name }
  const [selectedTeacherId, setSelectedTeacherId] = useState(() =>
    currentUserId ? String(currentUserId) : ''
  )

  // Week timetable + exceptions + weekly plans cache
  const [weekLoading, setWeekLoading] = useState(false)
  const [resolvedPresetInfo, setResolvedPresetInfo] = useState({ source: 'live', presetName: '' })
  const [rawSlots, setRawSlots] = useState([])
  const [holidayExceptions, setHolidayExceptions] = useState([])
  const [plansByTopicId, setPlansByTopicId] = useState(new Map())

  // Notification banner
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' })

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [modalContext, setModalContext] = useState(null)
  const [modalForm, setModalForm] = useState({
    topicId: '',
    week_date: '',
    week_objectives: '',
    week_activities: '',
    week_resources: '',
    week_reflection: '',
  })
  const [modalSaving, setModalSaving] = useState(false)
  const [modalConfirmDelete, setModalConfirmDelete] = useState(false)

  const showToast = useCallback((message, type = 'success') => {
    setToast({ show: true, message, type })
    setTimeout(() => {
      setToast(prev => (prev.message === message ? { show: false, message: '', type: 'success' } : prev))
    }, 3200)
  }, [])

  const kelasMap = useMemo(() => {
    const map = new Map()
    ;(allKelasRaw || []).forEach(k => map.set(Number(k.kelas_id), k))
    return map
  }, [allKelasRaw])

  // Load detail_kelas + subject metadata (+ teachers directory if Admin) for selected academic year
  useEffect(() => {
    if (!calYearId) {
      setYearDkList([])
      setTeacherOptions([])
      return
    }

    let cancelled = false
    const loadMeta = async () => {
      setMetaLoading(true)
      try {
        const allYearKelasIds = (allKelasRaw || [])
          .filter(k => String(k.kelas_year_id) === String(calYearId))
          .map(k => Number(k.kelas_id))
          .filter(Number.isFinite)

        const [{ data: subjData, error: subjErr }, dkRows] = await Promise.all([
          supabase.from('subject').select('subject_id, subject_name, subject_code, subject_user_id'),
          allYearKelasIds.length > 0
            ? fetchAllRows((from, to) =>
                supabase
                  .from('detail_kelas')
                  .select('detail_kelas_id, detail_kelas_subject_id, detail_kelas_kelas_id, teacher_user_id')
                  .in('detail_kelas_kelas_id', allYearKelasIds)
                  .order('detail_kelas_id', { ascending: true })
                  .range(from, to)
              )
            : Promise.resolve([]),
        ])

        if (subjErr) throw subjErr
        if (cancelled) return

        const sMap = new Map()
        ;(subjData || []).forEach(s => sMap.set(Number(s.subject_id), s))
        setSubjMap(sMap)
        setYearDkList(dkRows || [])

        if (isAdmin) {
          const teacherIds = Array.from(
            new Set(
              (dkRows || [])
                .map(d => {
                  if (d.teacher_user_id) return Number(d.teacher_user_id)
                  const subj = sMap.get(Number(d.detail_kelas_subject_id))
                  return subj?.subject_user_id ? Number(subj.subject_user_id) : null
                })
                .filter(id => Number.isFinite(id) && id > 0)
            )
          )

          if (teacherIds.length > 0) {
            const { data: userRows } = await supabase
              .from('users')
              .select('user_id, user_nama_depan, user_nama_belakang')
              .in('user_id', teacherIds)

            if (cancelled) return
            const list = (userRows || [])
              .map(u => ({
                user_id: Number(u.user_id),
                name: `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim() || `Teacher #${u.user_id}`,
              }))
              .sort((a, b) => a.name.localeCompare(b.name))
            setTeacherOptions(list)

            // Keep current user selected if they teach in this year, otherwise default to first teacher
            const curUid = currentUserId ? Number(currentUserId) : null
            const curUserTeaches = curUid && list.some(tObj => tObj.user_id === curUid)
            setSelectedTeacherId(prev => {
              if (prev && list.some(tObj => String(tObj.user_id) === String(prev))) return prev
              if (curUserTeaches) return String(curUid)
              return list[0] ? String(list[0].user_id) : ''
            })
          } else {
            setTeacherOptions([])
            setSelectedTeacherId(currentUserId ? String(currentUserId) : '')
          }
        }
      } catch (err) {
        console.error('Error loading Weekly Calendar metadata:', err)
      } finally {
        if (!cancelled) setMetaLoading(false)
      }
    }

    loadMeta()
    return () => {
      cancelled = true
    }
  }, [calYearId, allKelasRaw, isAdmin, currentUserId])

  // Active teacher ID: teachers strictly see only their own lessons; admins default to self or chosen teacher
  const activeTeacherId = useMemo(() => {
    if (isAdmin && selectedTeacherId) return Number(selectedTeacherId)
    return currentUserId ? Number(currentUserId) : null
  }, [isAdmin, selectedTeacherId, currentUserId])

  // All detail_kelas rows across ALL grades taught by activeTeacherId in the selected year
  const activeTeacherDkList = useMemo(() => {
    if (!activeTeacherId || yearDkList.length === 0) return []
    return yearDkList.filter(d => {
      if (d.teacher_user_id) return Number(d.teacher_user_id) === activeTeacherId
      const subj = subjMap.get(Number(d.detail_kelas_subject_id))
      return subj && Number(subj.subject_user_id) === activeTeacherId
    })
  }, [activeTeacherId, yearDkList, subjMap])

  const activeTeacherDkIds = useMemo(
    () => activeTeacherDkList.map(d => Number(d.detail_kelas_id)),
    [activeTeacherDkList]
  )

  const dkById = useMemo(() => {
    const map = new Map()
    yearDkList.forEach(d => map.set(Number(d.detail_kelas_id), d))
    return map
  }, [yearDkList])

  // Load resolved timetable (filtered strictly to activeTeacherDkIds across all grades) + holidays + plans
  const refreshWeekAndPlans = useCallback(async () => {
    if (!calYearId || !weekMondayIso || !weekFridayIso) return
    if (activeTeacherDkIds.length === 0) {
      setRawSlots([])
      setHolidayExceptions([])
      setPlansByTopicId(new Map())
      setResolvedPresetInfo({ source: 'live', presetName: '' })
      setWeekLoading(false)
      return
    }

    setWeekLoading(true)
    try {
      const activeDkSet = new Set(activeTeacherDkIds)
      const taughtPairs = new Set(
        activeTeacherDkList.map(d => `${Number(d.detail_kelas_kelas_id)}:${Number(d.detail_kelas_subject_id)}`)
      )
      const relevantTopicIds = (topics || [])
        .filter(tp => taughtPairs.has(`${Number(tp.topic_kelas_id)}:${Number(tp.topic_subject_id)}`))
        .map(tp => Number(tp.topic_id))
        .filter(Number.isFinite)

      const fetchPlansPromise = (async () => {
        const nextMap = new Map()
        for (let i = 0; i < relevantTopicIds.length; i += 150) {
          const chunk = relevantTopicIds.slice(i, i + 150)
          const chunkRows = await fetchAllRows((from, to) =>
            supabase
              .from('topic_weekly_plan')
              .select('id, topic_id, week_number, week_date, week_objectives, week_activities, week_resources, week_reflection, updated_at')
              .in('topic_id', chunk)
              .order('week_number', { ascending: true })
              .range(from, to)
          )
          ;(chunkRows || []).forEach(r => {
            const tid = Number(r.topic_id)
            if (!nextMap.has(tid)) nextMap.set(tid, [])
            nextMap.get(tid).push(r)
          })
        }
        return nextMap
      })()

      const [ttRes, exList, loadedPlansMap] = await Promise.all([
        resolveTimetableForWeek(supabase, {
          yearId: Number(calYearId),
          weekDate: weekMondayIso,
          kelasId: null,
          detailKelasIds: Array.from(activeDkSet),
        }),
        fetchEffectiveExceptionsForRange(supabase, {
          startDate: weekMondayIso,
          endDate: weekFridayIso,
          includeEvents: false,
        }),
        fetchPlansPromise,
      ])

      setRawSlots(ttRes?.slots || [])
      setResolvedPresetInfo({
        source: ttRes?.source || 'live',
        presetName: ttRes?.presetName || '',
      })
      setHolidayExceptions(exList || [])
      setPlansByTopicId(loadedPlansMap)
    } catch (err) {
      console.error('Error loading Weekly Calendar data:', err)
    } finally {
      setWeekLoading(false)
    }
  }, [calYearId, weekMondayIso, weekFridayIso, activeTeacherDkIds, activeTeacherDkList, topics])

  useEffect(() => {
    if (metaLoading) return
    refreshWeekAndPlans()
  }, [metaLoading, refreshWeekAndPlans])

  // Build Mon..Fri columns containing ONLY the active teacher's taught lessons across all grades
  const weekColumns = useMemo(() => {
    const activeDkSet = new Set(activeTeacherDkIds)

    return DAY_META.map(meta => {
      const dateStr = addDaysLocal(weekMondayIso, meta.offset)
      const header = formatDayHeader(dateStr)

      const dayHolidays = (holidayExceptions || []).filter(ex => ex.exception_date === dateStr)
      const wholeDayHoliday = dayHolidays.find(ex => ex.affects_all_kelas)

      const dayRaw = (rawSlots || []).filter(s => s.timetable_day === meta.dayName)
      const normalized = []

      dayRaw.forEach(s => {
        if (s.custom_label || s.timetable_detail_kelas_id == null) return
        const dk = dkById.get(Number(s.timetable_detail_kelas_id))
        if (!dk || !activeDkSet.has(Number(dk.detail_kelas_id))) return

        const subjId = Number(dk.detail_kelas_subject_id)
        const subj = subjMap.get(subjId)
        const kls = kelasMap.get(Number(dk.detail_kelas_kelas_id))

        normalized.push({
          ...s,
          isCustom: false,
          kelas_id: Number(dk.detail_kelas_kelas_id),
          kelas_nama: kls?.kelas_nama || '',
          subject_id: subjId,
          subject_name: subj?.subject_name || 'Subject',
          subject_code: subj?.subject_code || '',
        })
      })

      const mergedCards = mergeConsecutiveSlots(normalized).map(card => {
        const classHoliday = dayHolidays.find(
          ex =>
            ex.affects_all_kelas ||
            (Array.isArray(ex.affected_kelas_ids) && ex.affected_kelas_ids.map(Number).includes(Number(card.kelas_id)))
        )

        const matchingTopics = (topics || []).filter(
          tp =>
            Number(tp.topic_kelas_id) === Number(card.kelas_id) &&
            Number(tp.topic_subject_id) === Number(card.subject_id)
        )

        let matchedSession = null
        let matchedTopic = null
        let matchedWeekNumber = null

        const sortedMatching = [...matchingTopics].sort(
          (a, b) => (a.topic_urutan || 0) - (b.topic_urutan || 0)
        )
        for (const tp of sortedMatching) {
          const rows = plansByTopicId.get(Number(tp.topic_id)) || []
          for (const row of rows) {
            const sessions = unpackWeeklyPlanRow(row)
            const found = sessions.find(sess => sess.week_date === dateStr && !isSessionEmpty(sess))
            if (found) {
              matchedSession = found
              matchedTopic = tp
              matchedWeekNumber = Number(row.week_number)
              break
            }
          }
          if (matchedSession) break
        }

        const isReady = Boolean(matchedSession && String(matchedSession.week_objectives || '').trim())
        const isPartial = Boolean(matchedSession && !isReady)

        return {
          ...card,
          classHolidayLabel: classHoliday?.exception_label || (classHoliday ? 'Holiday' : ''),
          matchingTopicsCount: matchingTopics.length,
          planStatus: isReady ? 'ready' : isPartial ? 'partial' : 'unplanned',
          matchedSession,
          matchedTopic,
          matchedWeekNumber,
        }
      })

      return {
        ...meta,
        dateStr,
        dayNum: header.dayNum,
        monthShort: header.monthShort,
        isToday: dateStr === todayIso,
        wholeDayHolidayLabel: wholeDayHoliday?.exception_label || (wholeDayHoliday ? 'School Holiday' : ''),
        cards: mergedCards,
      }
    })
  }, [
    activeTeacherDkIds,
    weekMondayIso,
    holidayExceptions,
    rawSlots,
    dkById,
    subjMap,
    kelasMap,
    topics,
    plansByTopicId,
    todayIso,
  ])

  // Weekly progress summary across all of this teacher's scheduled lessons
  const weekProgress = useMemo(() => {
    let total = 0
    let planned = 0
    weekColumns.forEach(col => {
      col.cards.forEach(card => {
        if (card.classHolidayLabel) return
        total += 1
        if (card.planStatus === 'ready' || card.planStatus === 'partial') planned += 1
      })
    })
    return { total, planned }
  }, [weekColumns])

  // Open pop-up modal when clicking any lesson card
  const handleCardClick = (card, dateStr) => {
    if (!card) return
    if (card.classHolidayLabel && !card.matchedSession) return
    const matchingTopics = (topics || [])
      .filter(
        tp =>
          Number(tp.topic_kelas_id) === Number(card.kelas_id) &&
          Number(tp.topic_subject_id) === Number(card.subject_id)
      )
      .sort((a, b) => (a.topic_urutan || 0) - (b.topic_urutan || 0))

    const suggestion = suggestDefaultUnitAndWeek({
      matchingTopics,
      allPlansByTopicId: plansByTopicId,
      targetDateIso: dateStr,
      weekMondayIso,
      weekFridayIso,
    })

    setModalConfirmDelete(false)
    setModalContext({
      card,
      dateStr,
      matchingTopics,
      initialEdit:
        suggestion.mode === 'edit'
          ? {
              topicId: suggestion.topicId,
              weekNumber: suggestion.weekNumber,
              sessionIndex: suggestion.sessionIndex,
              existingRow: suggestion.existingRow,
            }
          : null,
    })

    if (suggestion.mode === 'edit' && suggestion.session) {
      setModalForm({
        topicId: String(suggestion.topicId),
        week_date: suggestion.session.week_date || dateStr,
        week_objectives: suggestion.session.week_objectives || '',
        week_activities: suggestion.session.week_activities || '',
        week_resources: suggestion.session.week_resources || '',
        week_reflection: suggestion.session.week_reflection || '',
      })
    } else {
      setModalForm({
        topicId: '',
        week_date: dateStr,
        week_objectives: '',
        week_activities: '',
        week_resources: '',
        week_reflection: '',
      })
    }

    setModalOpen(true)
  }

  const handleModalUnitChange = (newTopicIdStr) => {
    setModalForm(prev => ({ ...prev, topicId: newTopicIdStr }))
  }

  const handleModalSave = async (e) => {
    e?.preventDefault()
    if (!modalForm.topicId) return
    if (modalContext?.card?.classHolidayLabel) {
      showToast('Cannot save lesson plan on a school holiday.', 'error')
      return
    }

    const targetTopicId = Number(modalForm.topicId)
    const initialEdit = modalContext?.initialEdit
    const movedFromUnit = Boolean(initialEdit && Number(initialEdit.topicId) !== targetTopicId)
    const modalTopicObj = (modalContext?.matchingTopics || []).find(tp => Number(tp.topic_id) === targetTopicId)
    const currentDuration = Number(modalTopicObj?.topic_duration) || 0

    setModalSaving(true)
    try {
      const { data: targetRows, error: fetchTargetErr } = await supabase
        .from('topic_weekly_plan')
        .select('*')
        .eq('topic_id', targetTopicId)
        .order('week_number', { ascending: true })

      if (fetchTargetErr) throw fetchTargetErr

      const { rowsToUpsert, staleRowIdsToDelete, newWeekCount } = reconcileTopicWeeklyPlans({
        topicId: targetTopicId,
        existingRows: targetRows || [],
        mutation: {
          type: 'upsert',
          targetDateIso: modalForm.week_date || modalContext?.dateStr || '',
          editOrigin:
            !movedFromUnit && initialEdit
              ? { weekNumber: initialEdit.weekNumber, sessionIndex: initialEdit.sessionIndex }
              : null,
          formValues: {
            week_objectives: modalForm.week_objectives,
            week_activities: modalForm.week_activities,
            week_resources: modalForm.week_resources,
            week_reflection: modalForm.week_reflection,
          },
        },
      })

      if (rowsToUpsert.length > 0) {
        const { error: upsertErr } = await supabase
          .from('topic_weekly_plan')
          .upsert(rowsToUpsert, { onConflict: 'topic_id,week_number' })
        if (upsertErr) throw upsertErr
      }

      if (staleRowIdsToDelete.length > 0) {
        const { error: delErr } = await supabase
          .from('topic_weekly_plan')
          .delete()
          .in('id', staleRowIdsToDelete)
        if (delErr) throw delErr
      }

      const shouldUpdateDuration = newWeekCount > currentDuration
      if (shouldUpdateDuration) {
        const { error: durErr } = await supabase
          .from('topic')
          .update({ topic_duration: newWeekCount })
          .eq('topic_id', targetTopicId)
        if (durErr) throw durErr
      }

      if (movedFromUnit && initialEdit) {
        const oldTopicId = Number(initialEdit.topicId)
        const { data: oldRows } = await supabase
          .from('topic_weekly_plan')
          .select('*')
          .eq('topic_id', oldTopicId)
          .order('week_number', { ascending: true })

        if (oldRows && oldRows.length > 0) {
          const oldReconciled = reconcileTopicWeeklyPlans({
            topicId: oldTopicId,
            existingRows: oldRows,
            mutation: {
              type: 'delete',
              editOrigin: { weekNumber: initialEdit.weekNumber, sessionIndex: initialEdit.sessionIndex },
            },
          })
          if (oldReconciled.rowsToUpsert.length > 0) {
            const { error: oldUpsertErr } = await supabase
              .from('topic_weekly_plan')
              .upsert(oldReconciled.rowsToUpsert, { onConflict: 'topic_id,week_number' })
            if (oldUpsertErr) throw oldUpsertErr
          }
          if (oldReconciled.staleRowIdsToDelete.length > 0) {
            const { error: oldDelErr } = await supabase
              .from('topic_weekly_plan')
              .delete()
              .in('id', oldReconciled.staleRowIdsToDelete)
            if (oldDelErr) throw oldDelErr
          }
          const oldDurationVal = oldReconciled.newWeekCount > 0 ? oldReconciled.newWeekCount : null
          const { error: oldDurErr } = await supabase
            .from('topic')
            .update({ topic_duration: oldDurationVal })
            .eq('topic_id', oldTopicId)
          if (oldDurErr) throw oldDurErr
          onPlanSaved?.(oldTopicId, { updatedDuration: oldDurationVal })
        }
      }

      await refreshWeekAndPlans()
      onPlanSaved?.(targetTopicId, shouldUpdateDuration ? { updatedDuration: newWeekCount } : undefined)
      setModalOpen(false)
      showToast(
        `Saved ${modalContext?.card?.subject_name || 'lesson'} (${modalContext?.card?.kelas_nama || ''}) for ${formatFullDateDisplay(
          modalForm.week_date || modalContext?.dateStr
        )}.`,
        'success'
      )
    } catch (err) {
      console.error('Error saving lesson plan from calendar:', err)
      showToast('Failed to save lesson plan: ' + (err.message || 'Unknown error'), 'error')
    } finally {
      setModalSaving(false)
    }
  }

  const handleModalDelete = async () => {
    const initialEdit = modalContext?.initialEdit
    if (!initialEdit) return

    setModalSaving(true)
    try {
      const oldTopicId = Number(initialEdit.topicId)
      const { data: existingRows, error: fetchErr } = await supabase
        .from('topic_weekly_plan')
        .select('*')
        .eq('topic_id', oldTopicId)
        .order('week_number', { ascending: true })

      if (fetchErr) throw fetchErr
      let nextDurationAfterDelete = null
      if (existingRows && existingRows.length > 0) {
        const { rowsToUpsert, staleRowIdsToDelete, newWeekCount } = reconcileTopicWeeklyPlans({
          topicId: oldTopicId,
          existingRows,
          mutation: {
            type: 'delete',
            editOrigin: { weekNumber: initialEdit.weekNumber, sessionIndex: initialEdit.sessionIndex },
          },
        })
        nextDurationAfterDelete = newWeekCount > 0 ? newWeekCount : null
        if (rowsToUpsert.length > 0) {
          const { error: upsertErr } = await supabase
            .from('topic_weekly_plan')
            .upsert(rowsToUpsert, { onConflict: 'topic_id,week_number' })
          if (upsertErr) throw upsertErr
        }
        if (staleRowIdsToDelete.length > 0) {
          const { error: delErr } = await supabase
            .from('topic_weekly_plan')
            .delete()
            .in('id', staleRowIdsToDelete)
          if (delErr) throw delErr
        }
        const { error: durErr } = await supabase
          .from('topic')
          .update({ topic_duration: nextDurationAfterDelete })
          .eq('topic_id', oldTopicId)
        if (durErr) throw durErr
      }

      await refreshWeekAndPlans()
      onPlanSaved?.(oldTopicId, { updatedDuration: nextDurationAfterDelete })
      setModalOpen(false)
      showToast('Lesson plan removed from calendar slot.', 'success')
    } catch (err) {
      console.error('Error deleting lesson plan from calendar:', err)
      showToast('Failed to delete lesson plan: ' + (err.message || 'Unknown error'), 'error')
    } finally {
      setModalSaving(false)
      setModalConfirmDelete(false)
    }
  }

  const isLoading = metaLoading || weekLoading

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Academic Year (+ Admin Teacher Switcher) + Week Navigator + Progress */}
      <div
        className="p-3 sm:p-3.5 rounded-lg border flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        style={{ background: theme.cardBg, borderColor: theme.border }}
      >
        {/* Left: Academic Year (+ Admin-only Teacher Selector) */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={calYearId}
            onChange={(e) => setCalYearId(e.target.value)}
            className="px-2.5 py-2 sm:py-1.5 text-xs rounded border outline-none cursor-pointer"
            style={{ background: theme.inputBg || theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
            aria-label="Academic Year"
          >
            {yearOptions.map(y => (
              <option key={y.year_id} value={y.year_id}>{y.year_name}</option>
            ))}
          </select>

          {isAdmin && teacherOptions.length > 0 && (
            <div className="flex items-center gap-1.5">
              <FontAwesomeIcon icon={faChalkboardTeacher} className="text-xs opacity-60" style={{ color: theme.textSecondary }} />
              <select
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="px-2.5 py-2 sm:py-1.5 text-xs font-medium rounded border outline-none cursor-pointer max-w-[220px]"
                style={{ background: theme.inputBg || theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                aria-label="Teacher Schedule"
              >
                {teacherOptions.map(tr => (
                  <option key={tr.user_id} value={tr.user_id}>
                    {currentUserId && Number(tr.user_id) === Number(currentUserId)
                      ? `${tr.name} (You)`
                      : tr.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Center: Week Navigator (< Dec 14 – 18, 2026 > + Today) */}
        <div className="flex items-center justify-between sm:justify-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setWeekMondayIso(prev => addDaysLocal(prev, -7))}
              title="Previous Week"
              aria-label="Previous Week"
              className="w-8 h-8 sm:w-7 sm:h-7 rounded border flex items-center justify-center cursor-pointer transition-colors"
              style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={faChevronLeft} className="text-[11px]" />
            </button>

            <div
              className="px-3 py-1.5 sm:py-1 rounded border text-xs font-semibold tracking-tight whitespace-nowrap flex items-center gap-1.5"
              style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={faCalendarDay} className="text-[10px] opacity-60" />
              <span>{formatWeekRangeTitle(weekMondayIso, weekFridayIso)}</span>
            </div>

            <button
              type="button"
              onClick={() => setWeekMondayIso(prev => addDaysLocal(prev, 7))}
              title="Next Week"
              aria-label="Next Week"
              className="w-8 h-8 sm:w-7 sm:h-7 rounded border flex items-center justify-center cursor-pointer transition-colors"
              style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={faChevronRight} className="text-[11px]" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setWeekMondayIso(getMondayOfDate(new Date()))
              const dow = new Date().getDay()
              if (dow >= 1 && dow <= 5) setMobileDayIdx(dow - 1)
            }}
            className="px-2.5 py-1.5 sm:py-1 rounded border text-[11px] font-semibold cursor-pointer transition-colors"
            style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
          >
            Today
          </button>
        </div>

        {/* Right: Active Timetable Preset + Planned Counter */}
        <div className="flex items-center justify-between lg:justify-end gap-2">
          {resolvedPresetInfo.presetName && (
            <span
              className="text-[10.5px] font-medium px-2 py-0.5 rounded border truncate max-w-[180px]"
              style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
              title={`Active Timetable Preset: ${resolvedPresetInfo.presetName}`}
            >
              Preset: <strong style={{ color: theme.textPrimary }}>{resolvedPresetInfo.presetName}</strong>
            </span>
          )}
          <span
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full border whitespace-nowrap"
            style={{
              background: weekProgress.total > 0 && weekProgress.planned === weekProgress.total ? theme.greenBg : theme.subtleBg,
              borderColor: theme.border,
              color: weekProgress.total > 0 && weekProgress.planned === weekProgress.total ? theme.greenText : theme.textSecondary,
            }}
          >
            {weekProgress.planned} / {weekProgress.total} Planned
          </span>
        </div>
      </div>

      {/* Toast Notification */}
      {toast.show && (
        <div
          className="p-2.5 text-xs rounded-md border flex items-center gap-2"
          style={{
            background: toast.type === 'success' ? theme.greenBg : theme.redBg,
            borderColor: theme.border,
            color: toast.type === 'success' ? theme.greenText : theme.redText,
          }}
        >
          <FontAwesomeIcon icon={toast.type === 'success' ? faCheck : faExclamationTriangle} className="text-[11px]" />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Empty State if teacher has no taught classes in this year */}
      {!isLoading && activeTeacherDkIds.length === 0 ? (
        <div
          className="p-12 text-center border border-dashed rounded-lg space-y-2"
          style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}
        >
          <FontAwesomeIcon icon={faChalkboardTeacher} className="text-2xl opacity-35" />
          <p className="text-xs font-semibold" style={{ color: theme.textPrimary }}>
            No teaching classes assigned for this academic year.
          </p>
          <p className="text-[11px]">
            Your scheduled subjects across all grades will appear here once assigned in Subject / Class setup.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Day Tabs (<lg) */}
          <div className="grid grid-cols-5 gap-1.5 lg:hidden">
            {weekColumns.map((col, idx) => {
              const isSelected = idx === mobileDayIdx
              return (
                <button
                  key={col.dateStr}
                  type="button"
                  onClick={() => setMobileDayIdx(idx)}
                  className="py-2 px-1 rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer"
                  style={{
                    background: isSelected ? theme.textPrimary : theme.cardBg,
                    color: isSelected ? theme.cardBg : theme.textPrimary,
                    borderColor: isSelected ? theme.textPrimary : (col.isToday ? theme.blueText : theme.border),
                  }}
                >
                  <span className="text-[10px] opacity-75">{col.short}</span>
                  <span className="text-xs font-bold">{col.dayNum}</span>
                  <span className="text-[9px] opacity-70">{col.cards.length} ls</span>
                </button>
              )
            })}
          </div>

          {/* Main 5-Day Weekly Calendar Grid */}
          {isLoading ? (
            <div
              className="p-12 text-center border rounded-lg"
              style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}
            >
              <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-2" />
              <p className="text-xs uppercase tracking-wider">Loading your teaching schedule...</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
              {weekColumns.map((col, idx) => {
                const hiddenOnMobile = idx !== mobileDayIdx ? 'hidden lg:flex' : 'flex'
                return (
                  <div
                    key={col.dateStr}
                    className={`${hiddenOnMobile} flex-col rounded-xl border overflow-hidden min-h-[280px] lg:min-h-[420px]`}
                    style={{
                      background: isDark ? '#18181B' : '#F8F8FA',
                      borderColor: col.isToday ? (isDark ? '#60A5FA' : '#3B82F6') : theme.border,
                    }}
                  >
                    {/* Column Day Header */}
                    <div
                      className="px-3 py-2.5 border-b flex items-center justify-between"
                      style={{
                        background: col.isToday
                          ? (isDark ? 'rgba(59, 130, 246, 0.14)' : '#EFF6FF')
                          : theme.cardBg,
                        borderColor: theme.border,
                      }}
                    >
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className="text-sm font-bold"
                          style={{ color: col.isToday ? (isDark ? '#93C5FD' : '#1D4ED8') : theme.textPrimary }}
                        >
                          {col.dayNum}
                        </span>
                        <span className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
                          {col.monthShort} | {col.short}
                        </span>
                      </div>
                      {col.isToday && (
                        <span
                          className="text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded"
                          style={{
                            background: isDark ? '#1E3A8A' : '#DBEAFE',
                            color: isDark ? '#BFDBFE' : '#1E40AF',
                          }}
                        >
                          Today
                        </span>
                      )}
                    </div>

                    {/* Holiday Banner */}
                    {col.wholeDayHolidayLabel && (
                      <div className="mx-2 mt-2 px-2.5 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[10.5px] font-semibold text-amber-800 dark:text-amber-200">
                        Holiday: {col.wholeDayHolidayLabel}
                      </div>
                    )}

                    {/* Day Lesson Cards */}
                    <div className="p-2 space-y-2 flex-1">
                      {col.cards.length === 0 ? (
                        <div
                          className="h-full min-h-[140px] flex items-center justify-center text-center px-3 text-[11px]"
                          style={{ color: theme.textSecondary }}
                        >
                          No classes today
                        </div>
                      ) : (
                        col.cards.map((card, cIdx) => {
                          const isReady = card.planStatus === 'ready'
                          const isPartial = card.planStatus === 'partial'
                          const isHoliday = Boolean(card.classHolidayLabel || col.wholeDayHolidayLabel)
                          const isHolidayLocked = isHoliday && !card.matchedSession
                          const accentColor = isHoliday
                            ? '#D97706'
                            : isReady
                              ? '#10B981'
                              : isPartial
                                ? '#F59E0B'
                                : '#6366F1'

                          const goalPreview = card.matchedSession?.week_objectives
                            ? String(card.matchedSession.week_objectives).trim()
                            : ''

                          return (
                            <button
                              key={`lesson_${card.timetable_id || card.timetable_detail_kelas_id}_${cIdx}`}
                              type="button"
                              disabled={isHolidayLocked}
                              onClick={() => handleCardClick(card, col.dateStr)}
                              className={`w-full text-left rounded-lg border p-2.5 transition-all border-l-4 group ${
                                isHolidayLocked
                                  ? 'cursor-not-allowed'
                                  : 'cursor-pointer hover:shadow-sm active:scale-[0.99]'
                              }`}
                              style={{
                                background: theme.cardBg,
                                borderColor: theme.border,
                                borderLeftColor: accentColor,
                                opacity: isHolidayLocked ? 0.62 : isHoliday ? 0.85 : 1,
                              }}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div
                                    className="text-xs font-bold leading-snug line-clamp-1"
                                    style={{ color: theme.textPrimary }}
                                    title={`${card.subject_name} · ${card.kelas_nama}`}
                                  >
                                    {card.subject_name}
                                  </div>
                                  {card.kelas_nama && (
                                    <div className="text-[10.5px] font-medium mt-0.5" style={{ color: theme.textSecondary }}>
                                      {card.kelas_nama}
                                    </div>
                                  )}
                                </div>

                                <span
                                  className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 border transition-colors opacity-80 group-hover:opacity-100"
                                  style={{
                                    background: isHolidayLocked
                                      ? (isDark ? 'rgba(217, 119, 6, 0.16)' : '#FEF3C7')
                                      : isReady
                                        ? (isDark ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5')
                                        : isPartial
                                          ? (isDark ? 'rgba(245, 158, 11, 0.16)' : '#FFFBEB')
                                          : theme.subtleBg,
                                    borderColor: isHolidayLocked
                                      ? (isDark ? 'rgba(217, 119, 6, 0.35)' : '#FDE68A')
                                      : isReady
                                        ? (isDark ? 'rgba(16, 185, 129, 0.35)' : '#A7F3D0')
                                        : isPartial
                                          ? (isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A')
                                          : theme.border,
                                    color: isHolidayLocked
                                      ? (isDark ? '#FBBF24' : '#B45309')
                                      : isReady
                                        ? (isDark ? '#6EE7B7' : '#059669')
                                        : isPartial
                                          ? (isDark ? '#FCD34D' : '#D97706')
                                          : theme.textSecondary,
                                  }}
                                  title={
                                    isHolidayLocked
                                      ? 'School holiday — locked'
                                      : isReady || isPartial
                                        ? 'Edit Lesson Plan'
                                        : 'Add Lesson Plan'
                                  }
                                >
                                  <FontAwesomeIcon icon={isHolidayLocked ? faBan : faPen} className="text-[10px]" />
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 mt-1.5 text-[10.5px]" style={{ color: theme.textSecondary }}>
                                <FontAwesomeIcon icon={faClock} className="text-[9px] opacity-70" />
                                <span>{card.formattedTime || 'Scheduled'}</span>
                              </div>

                              {card.classHolidayLabel ? (
                                <div className="mt-1.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400 truncate">
                                  Holiday: {card.classHolidayLabel} · {card.matchedSession ? 'Click to remove' : 'Locked'}
                                </div>
                              ) : goalPreview ? (
                                <p
                                  className="mt-1.5 pt-1.5 border-t text-[11px] leading-snug line-clamp-2"
                                  style={{ borderColor: theme.border, color: theme.textSecondary }}
                                >
                                  {goalPreview}
                                </p>
                              ) : null}
                            </button>
                          )
                        })
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* Lesson Plan Entry Modal */}
      <Modal
        isOpen={modalOpen && Boolean(modalContext)}
        onClose={() => {
          if (!modalSaving) {
            setModalOpen(false)
            setModalConfirmDelete(false)
          }
        }}
        title={
          modalContext?.card
            ? `${modalContext.card.subject_name} · ${modalContext.card.kelas_nama}`
            : 'Lesson Plan'
        }
        size="md"
      >
        {modalContext && (
          <div className="space-y-4">
            <div
              className="p-3 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{ background: theme.subtleBg, borderColor: theme.border }}
            >
              <div className="flex items-center gap-2 font-medium" style={{ color: theme.textPrimary }}>
                <FontAwesomeIcon icon={faCalendarDay} className="text-[11px] opacity-70" />
                <span>{formatFullDateDisplay(modalContext.dateStr)}</span>
                {modalContext.card?.formattedTime && (
                  <>
                    <span className="opacity-40">·</span>
                    <span style={{ color: theme.textSecondary }}>{modalContext.card.formattedTime}</span>
                  </>
                )}
              </div>
              {modalContext.initialEdit ? (
                <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  Editing Planned Lesson
                </span>
              ) : (
                <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  New Lesson Plan
                </span>
              )}
            </div>

            {modalContext.card?.classHolidayLabel && (
              <div className="p-2.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <FontAwesomeIcon icon={faExclamationTriangle} className="shrink-0" />
                <span>Note: This date is marked as a school holiday ({modalContext.card.classHolidayLabel}).</span>
              </div>
            )}

            {modalContext.matchingTopics.length === 0 ? (
              <div className="p-6 text-center rounded-lg border border-dashed space-y-3" style={{ borderColor: theme.border }}>
                <FontAwesomeIcon icon={faBookOpen} className="text-2xl opacity-40" style={{ color: theme.textSecondary }} />
                <div>
                  <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                    No Unit Found for {modalContext.card.subject_name} ({modalContext.card.kelas_nama})
                  </p>
                  <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>
                    Please create a Unit in Planning Overview first before recording weekly lessons.
                  </p>
                </div>
                {onGoToOverview && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalOpen(false)
                      onGoToOverview()
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer"
                    style={{ background: theme.textPrimary, color: theme.cardBg }}
                  >
                    <span>Go to Planning Overview</span>
                    <FontAwesomeIcon icon={faArrowRight} className="text-[10px]" />
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={handleModalSave} className="space-y-3.5">
                <div>
                  <label className="text-[10px] uppercase font-bold block mb-1" style={{ color: theme.textSecondary }}>
                    Unit
                  </label>
                  <select
                    value={modalForm.topicId}
                    onChange={(e) => handleModalUnitChange(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg || theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                  >
                    <option value="">-- Select Unit --</option>
                    {modalContext.matchingTopics.map(tp => (
                      <option key={tp.topic_id} value={tp.topic_id}>
                        Unit {tp.topic_urutan || '–'} — {tp.topic_nama}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold block mb-1" style={{ color: theme.textSecondary }}>
                    {t?.('topicNew.weeklyPlanTab.objectives') || 'LEARNING GOAL'}
                  </label>
                  <textarea
                    value={modalForm.week_objectives}
                    onChange={(e) => setModalForm(prev => ({ ...prev, week_objectives: e.target.value }))}
                    placeholder={t?.('topicNew.weeklyPlanTab.objectivesPlaceholder') || 'Enter weekly learning goals...'}
                    rows={3}
                    className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y min-h-[76px] leading-relaxed"
                    style={{ background: theme.inputBg || theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold block mb-1" style={{ color: theme.textSecondary }}>
                    {t?.('topicNew.weeklyPlanTab.activities') || 'ACTIVITIES / LEARNING PROCESS'}
                  </label>
                  <textarea
                    value={modalForm.week_activities}
                    onChange={(e) => setModalForm(prev => ({ ...prev, week_activities: e.target.value }))}
                    placeholder={
                      t?.('topicNew.weeklyPlanTab.activitiesPlaceholder') ||
                      'Enter learning activities, inquiries, teaching methodologies...'
                    }
                    rows={3}
                    className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y min-h-[76px] leading-relaxed"
                    style={{ background: theme.inputBg || theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold block mb-1" style={{ color: theme.textSecondary }}>
                    {t?.('topicNew.weeklyPlanTab.resources') || 'RESOURCES NEEDED'}
                  </label>
                  <textarea
                    value={modalForm.week_resources}
                    onChange={(e) => setModalForm(prev => ({ ...prev, week_resources: e.target.value }))}
                    placeholder={t?.('topicNew.weeklyPlanTab.resourcesPlaceholder') || 'Materials, worksheets, links...'}
                    rows={2}
                    className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y"
                    style={{ background: theme.inputBg || theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold block mb-1" style={{ color: theme.textSecondary }}>
                    {t?.('topicNew.weeklyPlanTab.reflection') || 'REFLECTION'}
                  </label>
                  <textarea
                    value={modalForm.week_reflection}
                    onChange={(e) => setModalForm(prev => ({ ...prev, week_reflection: e.target.value }))}
                    placeholder={t?.('topicNew.weeklyPlanTab.reflectionPlaceholder') || 'Notes or reflection after class...'}
                    rows={2}
                    className="w-full p-2.5 text-xs font-sans rounded border outline-none resize-y"
                    style={{ background: theme.inputBg || theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                </div>

                <div className="pt-3 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: theme.border }}>
                  <div>
                    {modalContext.initialEdit && (
                      modalConfirmDelete ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleModalDelete}
                            disabled={modalSaving}
                            className="px-3 py-1.5 text-xs font-bold rounded bg-red-600 hover:bg-red-700 text-white cursor-pointer disabled:opacity-50"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setModalConfirmDelete(false)}
                            disabled={modalSaving}
                            className="px-2.5 py-1.5 text-xs font-medium rounded border cursor-pointer"
                            style={{ borderColor: theme.border, color: theme.textSecondary }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setModalConfirmDelete(true)}
                          disabled={modalSaving}
                          className="px-3 py-1.5 text-xs font-bold rounded border cursor-pointer flex items-center gap-1.5 disabled:opacity-40"
                          style={{ background: theme.redBg, borderColor: theme.border, color: theme.redText }}
                        >
                          <FontAwesomeIcon icon={faTrash} className="text-[10px]" />
                          <span>Delete</span>
                        </button>
                      )
                    )}
                  </div>

                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      disabled={modalSaving}
                      className="px-3.5 py-1.5 text-xs font-semibold rounded border cursor-pointer"
                      style={{ borderColor: theme.border, color: theme.textSecondary, background: theme.subtleBg }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={modalSaving || !modalForm.topicId}
                      className="px-4 py-1.5 text-xs font-semibold rounded border cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{ background: theme.textPrimary, color: theme.cardBg, borderColor: theme.textPrimary }}
                    >
                      {modalSaving ? (
                        <>
                          <FontAwesomeIcon icon={faSpinner} spin className="text-[11px]" />
                          <span>Saving...</span>
                        </>
                      ) : (
                        <>
                          <FontAwesomeIcon icon={faSave} className="text-[11px]" />
                          <span>Save Plan</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
