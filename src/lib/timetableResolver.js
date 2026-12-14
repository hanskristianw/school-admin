import { fetchAllRows } from '@/lib/utils';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Format a Date (or ISO YYYY-MM-DD string) as local `YYYY-MM-DD` without UTC shift.
 */
export function toLocalISODate(dateInput) {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    return dateInput.trim();
  }
  const d = dateInput instanceof Date ? new Date(dateInput.getTime()) : new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseLocalDate(dateInput) {
  if (dateInput instanceof Date) {
    return new Date(dateInput.getFullYear(), dateInput.getMonth(), dateInput.getDate());
  }
  const iso = toLocalISODate(dateInput);
  if (!iso) return null;
  const [y, m, day] = iso.split('-').map(Number);
  return new Date(y, m - 1, day);
}

/**
 * Return local `YYYY-MM-DD` for the Monday of the week containing `dateOrIso`.
 */
export function getMondayOfDate(dateOrIso) {
  const d = parseLocalDate(dateOrIso || new Date());
  if (!d) return '';
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toLocalISODate(d);
}

/**
 * Return local `YYYY-MM-DD` for the Friday (`monday + 4 days`) of a Monday ISO string.
 */
export function getFridayOfMonday(mondayIso) {
  const d = parseLocalDate(mondayIso);
  if (!d) return '';
  d.setDate(d.getDate() + 4);
  return toLocalISODate(d);
}

/**
 * Return English weekday name ('Sunday'..'Saturday') for a date/ISO string using local calendar day.
 */
export function getWeekdayName(dateOrIso) {
  const d = parseLocalDate(dateOrIso);
  if (!d) return '';
  return WEEKDAY_NAMES[d.getDay()] || '';
}

/**
 * Generate all academic weeks (Monday..Friday) spanning `[startDate, endDate]`.
 * Falls back to 52 weeks from July 1 of the parsed year name (or current year) if bounds are missing.
 */
export function generateAcademicYearWeeks(startDate, endDate, fallbackYearName = '') {
  let start = parseLocalDate(startDate);
  let end = parseLocalDate(endDate);

  if (!start || !end) {
    const m = String(fallbackYearName || '').match(/(\d{4})/);
    const startYear = m ? parseInt(m[1], 10) : new Date().getFullYear();
    start = new Date(startYear, 6, 1); // July 1
    end = new Date(startYear + 1, 5, 30); // June 30
  }

  let cur = parseLocalDate(getMondayOfDate(start));
  const weeks = [];
  let idx = 1;

  while (cur && cur <= end && idx <= 70) {
    const weekStart = toLocalISODate(cur);
    const fri = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 4);
    const weekEnd = toLocalISODate(fri);
    const monthKey = weekStart.slice(0, 7);
    const monthLabel = cur.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const startLabel = cur.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    const endLabel = fri.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

    weeks.push({
      weekIndex: idx,
      weekStart,
      weekEnd,
      monthKey,
      monthLabel,
      rangeLabel: `${startLabel} – ${endLabel}`,
    });

    cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 7);
    idx += 1;
  }

  return weeks;
}

/**
 * Build repeating week assignment records across `[startWeek, endWeek]` cycling `presetSequence`.
 */
export function buildPatternAssignments({ weeks = [], startWeek, endWeek, presetSequence = [], note = '' }) {
  const validSeq = (presetSequence || []).map(Number).filter(n => Number.isFinite(n) && n > 0);
  if (validSeq.length === 0 || !startWeek || !endWeek) return [];

  const targetWeeks = (weeks || []).filter(w => w.weekStart >= startWeek && w.weekStart <= endWeek);
  return targetWeeks.map((w, idx) => ({
    week_start_date: w.weekStart,
    preset_id: validSeq[idx % validSeq.length],
    note: note ? String(note).trim() : null,
  }));
}

/**
 * Detect missing migration table / PostgREST schema cache error for timetable preset tables.
 */
export function isMissingTimetableWeekTableError(err) {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err.details || err.hint || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('timetable_week_assignment') ||
    msg.includes('timetable_preset') ||
    msg.includes('schema cache')
  );
}

/**
 * Filter timetable / preset slots by class, detail_kelas IDs, and/or weekday.
 */
export function filterSlots(slots = [], { kelasId = null, detailKelasIds = null, day = null } = {}) {
  const dkSet = Array.isArray(detailKelasIds)
    ? new Set(detailKelasIds.map(Number).filter(Number.isFinite))
    : (detailKelasIds instanceof Set ? detailKelasIds : null);
  const targetKelas = kelasId != null && kelasId !== '' ? Number(kelasId) : null;
  const targetDay = day ? String(day) : null;

  return (Array.isArray(slots) ? slots : []).filter((slot) => {
    if (!slot) return false;
    if (targetDay && slot.timetable_day !== targetDay) return false;

    if (dkSet === null && targetKelas === null) return true;

    const matchesDk = dkSet !== null && slot.timetable_detail_kelas_id != null && dkSet.has(Number(slot.timetable_detail_kelas_id));
    const matchesKelas = targetKelas !== null && slot.kelas_id != null && Number(slot.kelas_id) === targetKelas;
    return matchesDk || matchesKelas;
  });
}

async function fetchLiveTimetableSlots(supabaseClient, { kelasId = null, detailKelasIds = null, day = null } = {}) {
  const cleanDkIds = Array.isArray(detailKelasIds)
    ? Array.from(new Set(detailKelasIds.map(Number).filter(Number.isFinite)))
    : [];
  const targetKelas = kelasId != null && kelasId !== '' ? Number(kelasId) : null;

  const queries = [];
  if (cleanDkIds.length > 0) {
    queries.push(
      fetchAllRows((from, to) => {
        let q = supabaseClient
          .from('timetable')
          .select('timetable_id, timetable_detail_kelas_id, timetable_day, timetable_time, custom_label, kelas_id, custom_color')
          .in('timetable_detail_kelas_id', cleanDkIds)
          .order('timetable_id', { ascending: true })
          .range(from, to);
        if (day) q = q.eq('timetable_day', day);
        return q;
      })
    );
  }
  if (targetKelas !== null) {
    queries.push(
      fetchAllRows((from, to) => {
        let q = supabaseClient
          .from('timetable')
          .select('timetable_id, timetable_detail_kelas_id, timetable_day, timetable_time, custom_label, kelas_id, custom_color')
          .eq('kelas_id', targetKelas)
          .order('timetable_id', { ascending: true })
          .range(from, to);
        if (day) q = q.eq('timetable_day', day);
        return q;
      })
    );
  }
  if (queries.length === 0) {
    queries.push(
      fetchAllRows((from, to) => {
        let q = supabaseClient
          .from('timetable')
          .select('timetable_id, timetable_detail_kelas_id, timetable_day, timetable_time, custom_label, kelas_id, custom_color')
          .order('timetable_id', { ascending: true })
          .range(from, to);
        if (day) q = q.eq('timetable_day', day);
        return q;
      })
    );
  }

  const results = await Promise.all(queries);
  const byId = new Map();
  for (const list of results) {
    for (const row of (list || [])) {
      if (row && !byId.has(row.timetable_id)) byId.set(row.timetable_id, row);
    }
  }
  return Array.from(byId.values());
}

/**
 * Resolve effective timetable slots for a given week (checks `timetable_week_assignment` first,
 * falling back gracefully to the live `timetable` table when unmapped or migration not yet run).
 */
export async function resolveTimetableForWeek(
  supabaseClient,
  { yearId = null, weekDate = null, kelasId = null, detailKelasIds = null, day = null } = {}
) {
  const weekStart = getMondayOfDate(weekDate || new Date());

  if (yearId && weekStart) {
    try {
      const { data, error } = await supabaseClient
        .from('timetable_week_assignment')
        .select('id, year_id, week_start_date, preset_id, note, preset:preset_id(preset_id, preset_name, slots)')
        .eq('year_id', Number(yearId))
        .eq('week_start_date', weekStart)
        .maybeSingle();

      if (error) {
        if (!isMissingTimetableWeekTableError(error)) {
          console.warn('[timetableResolver] week assignment query error:', error.message);
        }
      } else if (data?.preset && Array.isArray(data.preset.slots)) {
        const matched = filterSlots(data.preset.slots, { kelasId, detailKelasIds, day });
        return {
          slots: matched,
          source: 'preset',
          presetId: data.preset.preset_id,
          presetName: data.preset.preset_name,
          weekStart,
          note: data.note || '',
        };
      }
    } catch (err) {
      if (!isMissingTimetableWeekTableError(err)) {
        console.warn('[timetableResolver] resolveTimetableForWeek error:', err?.message);
      }
    }
  }

  const liveSlots = await fetchLiveTimetableSlots(supabaseClient, { kelasId, detailKelasIds, day });
  return {
    slots: filterSlots(liveSlots, { kelasId, detailKelasIds, day }),
    source: 'live',
    presetId: null,
    presetName: null,
    weekStart,
    note: '',
  };
}

/**
 * Preload a year's live `timetable` fallback slots plus all `timetable_week_assignment` entries
 * for a given `detailKelasIds` list (used by multi-week helpers such as Weekly Plan date suggestions).
 */
export async function resolveTimetableScheduleMapForYear(
  supabaseClient,
  { yearId = null, detailKelasIds = [], kelasId = null } = {}
) {
  const defaultSlots = await fetchLiveTimetableSlots(supabaseClient, { kelasId, detailKelasIds });
  const weekMap = new Map();

  if (yearId) {
    try {
      const assignments = await fetchAllRows((from, to) =>
        supabaseClient
          .from('timetable_week_assignment')
          .select('id, week_start_date, preset_id, note, preset:preset_id(preset_id, preset_name, slots)')
          .eq('year_id', Number(yearId))
          .order('week_start_date', { ascending: true })
          .range(from, to)
      );

      for (const row of (assignments || [])) {
        if (!row?.week_start_date || !row?.preset || !Array.isArray(row.preset.slots)) continue;
        weekMap.set(row.week_start_date, {
          presetId: row.preset.preset_id,
          presetName: row.preset.preset_name,
          note: row.note || '',
          slots: filterSlots(row.preset.slots, { kelasId, detailKelasIds }),
        });
      }
    } catch (err) {
      if (!isMissingTimetableWeekTableError(err)) {
        console.warn('[timetableResolver] resolveTimetableScheduleMapForYear error:', err?.message);
      }
    }
  }

  return { defaultSlots, weekMap };
}

/**
 * Look up the active slots for a specific calendar date from a preloaded `resolveTimetableScheduleMapForYear` map.
 */
export function getSlotsForDateFromScheduleMap(scheduleMap, dateStr) {
  const weekStart = getMondayOfDate(dateStr);
  const dayName = getWeekdayName(dateStr);
  if (!scheduleMap || !dayName) {
    return { slots: [], source: 'live', presetName: null, weekStart, dayName };
  }

  if (weekStart && scheduleMap.weekMap?.has(weekStart)) {
    const entry = scheduleMap.weekMap.get(weekStart);
    return {
      slots: (entry.slots || []).filter((s) => s.timetable_day === dayName),
      source: 'preset',
      presetName: entry.presetName || null,
      weekStart,
      dayName,
    };
  }

  return {
    slots: (scheduleMap.defaultSlots || []).filter((s) => s.timetable_day === dayName),
    source: 'live',
    presetName: null,
    weekStart,
    dayName,
  };
}
