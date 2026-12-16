/**
 * Pure helper utilities for the Toddle-style Weekly Calendar planner
 * inside `/data/topic-new`. Kept framework-free so helpers can be
 * thoroughly unit-tested in Node without DOM or Supabase dependencies.
 */

/**
 * Parse `"HH:MM - HH:MM"` or PostgreSQL timerange strings like
 * `["08:15:00","09:00:00")` into normalized minutes and display label.
 */
export function parseTimeRange(rawTime) {
  if (!rawTime) {
    return { startMin: 99999, endMin: 99999, startStr: '', endStr: '', formatted: '' }
  }
  const str = String(rawTime).trim()
  const matches = Array.from(str.matchAll(/(?:^|[^\d-])(\d{1,2}):(\d{2})(?::\d{2})?/g))
  if (matches.length >= 2) {
    const h1 = Number(matches[0][1])
    const m1 = Number(matches[0][2])
    const h2 = Number(matches[1][1])
    const m2 = Number(matches[1][2])
    const startStr = `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`
    const endStr = `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`
    return {
      startMin: h1 * 60 + m1,
      endMin: h2 * 60 + m2,
      startStr,
      endStr,
      formatted: `${startStr} – ${endStr}`,
    }
  }
  if (matches.length === 1) {
    const h1 = Number(matches[0][1])
    const m1 = Number(matches[0][2])
    const startStr = `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`
    return {
      startMin: h1 * 60 + m1,
      endMin: h1 * 60 + m1,
      startStr,
      endStr: '',
      formatted: startStr,
    }
  }
  return { startMin: 99999, endMin: 99999, startStr: '', endStr: '', formatted: str }
}

/**
 * Sort one day's slots chronologically and merge consecutive teaching periods
 * belonging to the same `(detail_kelas_id, kelas_id, subject_id)`.
 * - Directly touching blocks (gap <= 5 min) collapse into a single span (`08:15 – 09:45`).
 * - Blocks split only by a short Break / Lunch (gap <= maxBreakGapMinutes, default 45 min)
 *   merge into a single card displaying comma-separated spans (`11:45 – 12:30, 13:00 – 13:45`).
 */
export function mergeConsecutiveSlots(slots = [], { maxBreakGapMinutes = 45 } = {}) {
  const enriched = (Array.isArray(slots) ? slots : []).map((slot, idx) => {
    const parsed = parseTimeRange(slot?.timetable_time)
    const timeSegments =
      Array.isArray(slot?.timeSegments) && slot.timeSegments.length > 0
        ? slot.timeSegments.map(seg => ({ ...seg }))
        : parsed.startStr
          ? [{ startMin: parsed.startMin, endMin: parsed.endMin, startStr: parsed.startStr, endStr: parsed.endStr }]
          : []
    return {
      ...slot,
      _origIdx: idx,
      startMin: parsed.startMin,
      endMin: parsed.endMin,
      startStr: parsed.startStr,
      endStr: parsed.endStr,
      timeSegments,
      formattedTime: parsed.formatted,
      slotCount: slot?.slotCount || 1,
      timetableIds: slot?.timetableIds || (slot?.timetable_id != null ? [slot.timetable_id] : []),
    }
  })

  enriched.sort((a, b) => {
    if (a.startMin !== b.startMin) return a.startMin - b.startMin
    if (a.endMin !== b.endMin) return a.endMin - b.endMin
    return String(a.subject_name || a.custom_label || '').localeCompare(
      String(b.subject_name || b.custom_label || '')
    )
  })

  const merged = []
  for (const item of enriched) {
    const prev = merged[merged.length - 1]
    const bothTeaching =
      prev &&
      !prev.isCustom &&
      !item.isCustom &&
      !prev.custom_label &&
      !item.custom_label &&
      prev.timetable_detail_kelas_id != null &&
      item.timetable_detail_kelas_id != null

    const sameLesson =
      bothTeaching &&
      Number(prev.timetable_detail_kelas_id) === Number(item.timetable_detail_kelas_id) &&
      Number(prev.kelas_id || 0) === Number(item.kelas_id || 0) &&
      Number(prev.subject_id || 0) === Number(item.subject_id || 0)

    const gap =
      sameLesson &&
      Number.isFinite(prev.endMin) &&
      Number.isFinite(item.startMin) &&
      prev.endMin < 99999 &&
      item.startMin < 99999
        ? item.startMin - prev.endMin
        : Infinity

    if (gap <= maxBreakGapMinutes) {
      const nextEndMin = Math.max(prev.endMin, item.endMin)
      const nextEndStr = item.endMin >= prev.endMin && item.endStr ? item.endStr : prev.endStr
      if (gap <= 5 && prev.timeSegments.length > 0) {
        const lastSeg = prev.timeSegments[prev.timeSegments.length - 1]
        lastSeg.endMin = Math.max(lastSeg.endMin, item.endMin)
        lastSeg.endStr = item.endMin >= lastSeg.endMin && item.endStr ? item.endStr : (nextEndStr || lastSeg.endStr)
      } else if (item.timeSegments.length > 0) {
        prev.timeSegments.push(...item.timeSegments.map(seg => ({ ...seg })))
      }
      prev.endMin = nextEndMin
      prev.endStr = nextEndStr
      if (prev.timeSegments.length > 0) {
        prev.formattedTime = prev.timeSegments
          .map(seg => (seg.endStr ? `${seg.startStr} – ${seg.endStr}` : seg.startStr))
          .join(', ')
      } else if (prev.startStr && nextEndStr) {
        prev.formattedTime = `${prev.startStr} – ${nextEndStr}`
      }
      prev.slotCount = (prev.slotCount || 1) + (item.slotCount || 1)
      prev.timetableIds = [...(prev.timetableIds || []), ...(item.timetableIds || [])]
    } else {
      merged.push(item)
    }
  }

  return merged
}

/**
 * Check whether a session has zero meaningful data.
 */
export function isSessionEmpty(session) {
  if (!session) return true
  return !(
    Boolean(session.week_date) ||
    Boolean(String(session.week_objectives || '').trim()) ||
    Boolean(String(session.week_activities || '').trim()) ||
    Boolean(String(session.week_resources || '').trim()) ||
    Boolean(String(session.week_reflection || '').trim())
  )
}

/**
 * Unpack a single `topic_weekly_plan` row (flat columns or JSON array in `week_objectives`)
 * into normalized session items with `_sessionIndex`.
 */
export function unpackWeeklyPlanRow(row) {
  if (!row) return []
  const rawObj = row.week_objectives
  if (typeof rawObj === 'string' && rawObj.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(rawObj)
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((item, idx) => ({
          _sessionIndex: idx,
          week_date:
            item?.week_date !== undefined && item?.week_date !== null
              ? String(item.week_date)
              : idx === 0
                ? String(row.week_date || '')
                : '',
          week_objectives: String(item?.week_objectives || ''),
          week_activities: String(item?.week_activities || ''),
          week_resources: String(item?.week_resources || ''),
          week_reflection: String(item?.week_reflection || ''),
        }))
      }
    } catch {
      // Fall through to flat row
    }
  }

  return [
    {
      _sessionIndex: 0,
      week_date: String(row.week_date || ''),
      week_objectives: String(row.week_objectives || ''),
      week_activities: String(row.week_activities || ''),
      week_resources: String(row.week_resources || ''),
      week_reflection: String(row.week_reflection || ''),
    },
  ]
}

/**
 * Pack 0, 1, or N sessions of a single `(topic_id, week_number)` back into
 * the exact `topic_weekly_plan` column format used by Weekly Plan & PDF generators.
 */
export function packWeeklyPlanSessions({ topicId, weekNumber, sessions = [], existingRowId = null }) {
  const nonEmpty = (Array.isArray(sessions) ? sessions : []).filter(s => !isSessionEmpty(s))
  const nowIso = new Date().toISOString()
  // NOTE: Never include `id` here even when existingRowId is known — mixing rows with and without `id`
  // in a single PostgREST batch upsert causes PGRST102 / Postgres 23502 (null id violates NOT NULL).
  // `onConflict: 'topic_id,week_number'` matches existing rows cleanly without `id`.
  void existingRowId
  const base = {
    topic_id: Number(topicId),
    week_number: Number(weekNumber),
    updated_at: nowIso,
  }

  if (nonEmpty.length === 0) {
    return {
      ...base,
      week_date: null,
      week_objectives: null,
      week_activities: null,
      week_resources: null,
      week_reflection: null,
    }
  }

  if (nonEmpty.length === 1) {
    const s = nonEmpty[0]
    return {
      ...base,
      week_date: s.week_date ? String(s.week_date) : null,
      week_objectives: s.week_objectives || null,
      week_activities: s.week_activities || null,
      week_resources: s.week_resources || null,
      week_reflection: s.week_reflection || null,
    }
  }

  const normalizedList = nonEmpty.map(s => ({
    week_date: s.week_date || '',
    week_objectives: s.week_objectives || '',
    week_activities: s.week_activities || '',
    week_resources: s.week_resources || '',
    week_reflection: s.week_reflection || '',
  }))
  const firstWithDate = normalizedList.find(s => Boolean(s.week_date))

  return {
    ...base,
    week_date: firstWithDate ? firstWithDate.week_date : null,
    week_objectives: JSON.stringify(normalizedList),
    week_activities: normalizedList[0]?.week_activities || null,
    week_resources: normalizedList[0]?.week_resources || null,
    week_reflection: normalizedList[0]?.week_reflection || null,
  }
}

/**
 * Determine whether clicking a calendar slot on `targetDateIso` maps to an existing
 * saved session (edit mode) or should suggest the best Unit + Week for a new entry.
 */
export function suggestDefaultUnitAndWeek({
  matchingTopics = [],
  allPlansByTopicId = new Map(),
  targetDateIso = '',
  weekMondayIso = '',
  weekFridayIso = '',
}) {
  if (!Array.isArray(matchingTopics) || matchingTopics.length === 0) {
    return { mode: 'none', topicId: '', weekNumber: 1, sessionIndex: null, existingRow: null, session: null }
  }

  const sortedTopics = [...matchingTopics].sort(
    (a, b) => (a.topic_urutan || 0) - (b.topic_urutan || 0) || (a.topic_nama || '').localeCompare(b.topic_nama || '')
  )

  // 1. Exact date match across any unit of this class+subject -> open in Edit mode
  if (targetDateIso) {
    for (const topic of sortedTopics) {
      const rows = allPlansByTopicId.get(topic.topic_id) || []
      for (const row of rows) {
        const sessions = unpackWeeklyPlanRow(row)
        const matched = sessions.find(s => s.week_date === targetDateIso && !isSessionEmpty(s))
        if (matched) {
          return {
            mode: 'edit',
            topicId: topic.topic_id,
            weekNumber: Number(row.week_number) || 1,
            sessionIndex: matched._sessionIndex,
            existingRow: row,
            session: matched,
          }
        }
      }
    }
  }

  // 2. Otherwise pick the best Unit for a new lesson entry on `targetDateIso`
  let chosenTopic = null

  // Priority 2a: Unit that already has any session in this exact calendar week [Mon..Fri]
  if (weekMondayIso && weekFridayIso) {
    for (const topic of sortedTopics) {
      const rows = allPlansByTopicId.get(topic.topic_id) || []
      const hasThisWeek = rows.some(row =>
        unpackWeeklyPlanRow(row).some(
          s => !isSessionEmpty(s) && s.week_date && s.week_date >= weekMondayIso && s.week_date <= weekFridayIso
        )
      )
      if (hasThisWeek) {
        chosenTopic = topic
        break
      }
    }
  }

  // Priority 2b: Unit with latest filled session date <= targetDateIso (or latest overall / not-yet-full unit)
  if (!chosenTopic) {
    let bestScore = ''
    for (const topic of sortedTopics) {
      const rows = allPlansByTopicId.get(topic.topic_id) || []
      for (const row of rows) {
        for (const s of unpackWeeklyPlanRow(row)) {
          if (isSessionEmpty(s)) continue
          const d = s.week_date || ''
          if (d && (!targetDateIso || d <= targetDateIso) && d > bestScore) {
            bestScore = d
            chosenTopic = topic
          }
        }
      }
    }
  }

  // Priority 2c: First unit in sequence
  if (!chosenTopic) {
    chosenTopic = sortedTopics[0]
  }

  const chosenRows = allPlansByTopicId.get(chosenTopic.topic_id) || []
  const duration = Math.max(1, Number(chosenTopic.topic_duration) || 5)

  // Determine Week Number for `chosenTopic`:
  // If `chosenTopic` already has a session in `[weekMondayIso, weekFridayIso]`, group with that same week!
  let suggestedWeek = null
  if (weekMondayIso && weekFridayIso) {
    const sameWeekRow = chosenRows.find(row =>
      unpackWeeklyPlanRow(row).some(
        s => !isSessionEmpty(s) && s.week_date && s.week_date >= weekMondayIso && s.week_date <= weekFridayIso
      )
    )
    if (sameWeekRow) {
      suggestedWeek = Number(sameWeekRow.week_number)
    }
  }

  let willExtendDuration = false
  if (!suggestedWeek) {
    let maxFilledWeek = 0
    for (const row of chosenRows) {
      const wn = Number(row.week_number) || 0
      const hasFilled = unpackWeeklyPlanRow(row).some(s => !isSessionEmpty(s))
      if (hasFilled && wn > maxFilledWeek) {
        maxFilledWeek = wn
      }
    }
    if (maxFilledWeek >= duration) {
      suggestedWeek = maxFilledWeek + 1
      willExtendDuration = true
    } else {
      suggestedWeek = maxFilledWeek > 0 ? maxFilledWeek + 1 : 1
    }
  }

  const existingRow = chosenRows.find(r => Number(r.week_number) === suggestedWeek) || null

  return {
    mode: 'new',
    topicId: chosenTopic.topic_id,
    weekNumber: suggestedWeek,
    willExtendDuration,
    sessionIndex: null,
    existingRow,
    session: null,
  }
}

/**
 * Produce the upserted `topic_weekly_plan` row payload when saving from the Calendar Modal.
 * Preserves sibling sessions in the same `(topic_id, week_number)` and cleanly replaces
 * empty placeholder sessions.
 */
export function applyCalendarModalSave({
  existingRow = null,
  targetDateIso = '',
  editSessionIndex = null,
  formValues = {},
  topicId,
  weekNumber,
}) {
  const existingSessions = existingRow ? unpackWeeklyPlanRow(existingRow) : []
  const newEntry = {
    week_date: targetDateIso ? String(targetDateIso) : '',
    week_objectives: String(formValues.week_objectives || ''),
    week_activities: String(formValues.week_activities || ''),
    week_resources: String(formValues.week_resources || ''),
    week_reflection: String(formValues.week_reflection || ''),
  }

  let nextSessions
  if (
    editSessionIndex !== null &&
    editSessionIndex !== undefined &&
    editSessionIndex >= 0 &&
    editSessionIndex < existingSessions.length
  ) {
    nextSessions = existingSessions.map((s, idx) => (idx === editSessionIndex ? newEntry : s))
  } else {
    const nonEmpty = existingSessions.filter(s => !isSessionEmpty(s))
    nextSessions = [...nonEmpty, newEntry]
  }

  return packWeeklyPlanSessions({
    topicId,
    weekNumber,
    sessions: nextSessions,
    existingRowId: existingRow?.id || null,
  })
}

/**
 * Produce the upserted `topic_weekly_plan` row payload when deleting a single session
 * from the Calendar Modal.
 */
export function applyCalendarModalDelete({
  existingRow = null,
  editSessionIndex = null,
  topicId,
  weekNumber,
}) {
  if (!existingRow) return null
  const existingSessions = unpackWeeklyPlanRow(existingRow)
  const remaining =
    editSessionIndex !== null && editSessionIndex !== undefined
      ? existingSessions.filter((_, idx) => idx !== editSessionIndex)
      : []

  return packWeeklyPlanSessions({
    topicId,
    weekNumber,
    sessions: remaining,
    existingRowId: existingRow?.id || null,
  })
}

/**
 * Pure local Monday (`YYYY-MM-DD`) calculation without UTC shift.
 */
export function getMondayIso(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return ''
  const parts = isoDate.slice(0, 10).split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ''
  const dt = new Date(parts[0], parts[1] - 1, parts[2])
  if (isNaN(dt.getTime())) return ''
  const dow = dt.getDay()
  const diff = dow === 0 ? -6 : 1 - dow
  dt.setDate(dt.getDate() + diff)
  const yyyy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/**
 * Reconcile all `topic_weekly_plan` rows for a single unit after a Weekly Calendar
 * upsert or delete mutation. Groups dated sessions by Monday–Friday calendar week,
 * assigns sequential `week_number = 1..N` chronologically, reuses each week number's
 * existing row `id`, and identifies any trailing obsolete rows to delete.
 */
export function reconcileTopicWeeklyPlans({ topicId, existingRows = [], mutation }) {
  const rowIdByWeekNumber = new Map()
  const allSessions = []

  ;(Array.isArray(existingRows) ? existingRows : []).forEach(row => {
    if (!row) return
    const wn = Number(row.week_number)
    if (Number.isFinite(wn) && wn > 0 && row.id) {
      rowIdByWeekNumber.set(wn, row.id)
    }
    const unpacked = unpackWeeklyPlanRow(row)
    unpacked.forEach(s => {
      allSessions.push({
        weekNumber: wn,
        sessionIndex: s._sessionIndex,
        week_date: s.week_date || '',
        week_objectives: s.week_objectives || '',
        week_activities: s.week_activities || '',
        week_resources: s.week_resources || '',
        week_reflection: s.week_reflection || '',
      })
    })
  })

  if (mutation?.type === 'upsert') {
    const newEntry = {
      weekNumber: 0,
      sessionIndex: 0,
      week_date: mutation.targetDateIso ? String(mutation.targetDateIso) : '',
      week_objectives: String(mutation.formValues?.week_objectives || ''),
      week_activities: String(mutation.formValues?.week_activities || ''),
      week_resources: String(mutation.formValues?.week_resources || ''),
      week_reflection: String(mutation.formValues?.week_reflection || ''),
    }

    let replaced = false
    if (mutation.editOrigin) {
      const originWn = Number(mutation.editOrigin.weekNumber)
      const originIdx = Number(mutation.editOrigin.sessionIndex)
      for (let i = 0; i < allSessions.length; i++) {
        if (allSessions[i].weekNumber === originWn && allSessions[i].sessionIndex === originIdx) {
          allSessions[i] = newEntry
          replaced = true
          break
        }
      }
    } else if (newEntry.week_date) {
      for (let i = 0; i < allSessions.length; i++) {
        if (allSessions[i].week_date === newEntry.week_date) {
          allSessions[i] = newEntry
          replaced = true
          break
        }
      }
    }

    if (!replaced) {
      allSessions.push(newEntry)
    }
  } else if (mutation?.type === 'delete' && mutation.editOrigin) {
    const originWn = Number(mutation.editOrigin.weekNumber)
    const originIdx = Number(mutation.editOrigin.sessionIndex)
    for (let i = allSessions.length - 1; i >= 0; i--) {
      if (allSessions[i].weekNumber === originWn && allSessions[i].sessionIndex === originIdx) {
        allSessions.splice(i, 1)
        break
      }
    }
  }

  const nonEmpty = allSessions.filter(s => !isSessionEmpty(s))

  const dated = []
  const undatedByWeek = new Map()
  nonEmpty.forEach(s => {
    const mon = getMondayIso(s.week_date)
    if (mon) {
      dated.push({ ...s, _monday: mon })
    } else {
      const key = Number.isFinite(s.weekNumber) && s.weekNumber > 0 ? s.weekNumber : 9999
      if (!undatedByWeek.has(key)) undatedByWeek.set(key, [])
      undatedByWeek.get(key).push(s)
    }
  })

  dated.sort((a, b) => {
    if (a.week_date !== b.week_date) return a.week_date.localeCompare(b.week_date)
    if (a.weekNumber !== b.weekNumber) return a.weekNumber - b.weekNumber
    return a.sessionIndex - b.sessionIndex
  })

  const datedGroupsMap = new Map()
  dated.forEach(s => {
    if (!datedGroupsMap.has(s._monday)) datedGroupsMap.set(s._monday, [])
    datedGroupsMap.get(s._monday).push(s)
  })

  const sortedDatedBuckets = Array.from(datedGroupsMap.entries())
    .sort(([mA], [mB]) => mA.localeCompare(mB))
    .map(([, list]) => list)

  const sortedUndatedBuckets = Array.from(undatedByWeek.entries())
    .sort(([wA], [wB]) => wA - wB)
    .map(([, list]) => list)

  const finalWeekBuckets = [...sortedDatedBuckets, ...sortedUndatedBuckets]
  const usedRowIds = new Set()
  const rowsToUpsert = finalWeekBuckets.map((sessions, idx) => {
    const wn = idx + 1
    const existingRowId = rowIdByWeekNumber.get(wn) || null
    if (existingRowId) usedRowIds.add(existingRowId)
    return packWeeklyPlanSessions({
      topicId,
      weekNumber: wn,
      sessions,
      existingRowId,
    })
  })

  const staleRowIdsToDelete = []
  rowIdByWeekNumber.forEach((rowId) => {
    if (rowId && !usedRowIds.has(rowId)) {
      staleRowIdsToDelete.push(rowId)
    }
  })

  return {
    rowsToUpsert,
    staleRowIdsToDelete,
    newWeekCount: finalWeekBuckets.length,
  }
}
