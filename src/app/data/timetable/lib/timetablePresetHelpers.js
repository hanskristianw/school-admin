const BASE_DATE = '2000-01-01';

/**
 * Parse a PostgreSQL tsrange string (e.g. '["2000-01-01 08:15:00","2000-01-01 09:35:00")')
 * into `{ start, end }`.
 */
export function parseTimeRange(pgRange) {
  if (!pgRange) return { start: '', end: '' };
  const m = String(pgRange).match(/^[\[(](.*),(.*)[)\]]$/);
  if (!m) return { start: '', end: '' };
  const clean = (raw) => {
    let v = raw.trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(v)) v += ':00';
    return v;
  };
  return { start: clean(m[1]), end: clean(m[2]) };
}

/**
 * Extract `HH:MM` from a timestamp string like `'2000-01-01 08:15:00'`.
 */
export function extractHMFromTimestamp(ts) {
  if (!ts) return '';
  const parts = String(ts).split(' ');
  if (parts.length < 2) return '';
  return parts[1].slice(0, 5);
}

/**
 * Normalize a PostgreSQL tsrange string to canonical `'HH:MM-HH:MM'` for stable comparisons.
 */
export function normalizeTimeRange(pgRange) {
  const { start, end } = parseTimeRange(pgRange);
  return `${extractHMFromTimestamp(start)}-${extractHMFromTimestamp(end)}`;
}

/**
 * Resolve canonical PostgreSQL tsrange insert format `[2000-01-01 HH:MM,2000-01-01 HH:MM)`.
 */
export function ensureCanonicalPgRange(pgRange) {
  const { start, end } = parseTimeRange(pgRange);
  const s = extractHMFromTimestamp(start);
  const e = extractHMFromTimestamp(end);
  if (s && e) return `[${BASE_DATE} ${s},${BASE_DATE} ${e})`;
  return pgRange;
}

/**
 * Resolve `{ kelasId, yearId }` from a `timetable` row or serialized slot using `dkMap` and `kelasMap`.
 */
export function resolveRowKelasAndYear(row, dkMap, kelasMap) {
  if (!row) return { kelasId: null, yearId: null };
  if (row.timetable_detail_kelas_id != null) {
    const dk = dkMap?.get(Number(row.timetable_detail_kelas_id)) || dkMap?.get(row.timetable_detail_kelas_id);
    if (dk) {
      return {
        kelasId: dk.detail_kelas_kelas_id ?? null,
        yearId: dk.kelas_year_id ?? kelasMap?.get(dk.detail_kelas_kelas_id)?.kelas_year_id ?? null,
      };
    }
    return { kelasId: null, yearId: null };
  }
  if (row.kelas_id != null) {
    const k = kelasMap?.get(Number(row.kelas_id)) || kelasMap?.get(row.kelas_id);
    return {
      kelasId: row.kelas_id,
      yearId: k ? (k.kelas_year_id ?? null) : null,
    };
  }
  return { kelasId: null, yearId: null };
}

/**
 * Extract all `timetable` rows belonging to a specific `yearId` (all classes at once).
 */
export function extractYearTimetableRows(rows = [], yearId, dkMap, kelasMap) {
  if (!yearId) return [];
  const targetYear = String(yearId);
  return (rows || []).filter((r) => {
    const { kelasId, yearId: rowYearId } = resolveRowKelasAndYear(r, dkMap, kelasMap);
    return kelasId != null && rowYearId != null && String(rowYearId) === targetYear;
  });
}

/**
 * Serialize `timetable` rows into a clean snapshot array for JSONB storage / re-insertion.
 */
export function serializeTimetableSlots(yearRows = []) {
  return (yearRows || []).map((row) => {
    const isSubject = row.timetable_detail_kelas_id != null;
    const customLabel = !isSubject && row.custom_label ? String(row.custom_label).trim() : null;
    return {
      timetable_detail_kelas_id: isSubject ? Number(row.timetable_detail_kelas_id) : null,
      kelas_id: isSubject ? null : (row.kelas_id != null ? Number(row.kelas_id) : null),
      timetable_day: String(row.timetable_day || ''),
      timetable_time: ensureCanonicalPgRange(row.timetable_time),
      custom_label: customLabel,
      custom_color: customLabel ? (row.custom_color || 'F3E8FF') : null,
    };
  });
}

/**
 * Compute a deterministic order-independent fingerprint string for a list of slots/rows
 * so we can detect whether a saved preset matches the live schedule or has been modified.
 */
export function computeScheduleFingerprint(slots = []) {
  if (!Array.isArray(slots) || slots.length === 0) return '';
  return slots
    .map((s) => {
      const dk = s.timetable_detail_kelas_id != null ? Number(s.timetable_detail_kelas_id) : '';
      const kl = s.timetable_detail_kelas_id == null && s.kelas_id != null ? Number(s.kelas_id) : '';
      const day = String(s.timetable_day || '').trim();
      const time = normalizeTimeRange(s.timetable_time);
      const label = dk === '' && s.custom_label ? String(s.custom_label).trim() : '';
      const color = label ? String(s.custom_color || 'F3E8FF').trim().toUpperCase() : '';
      return `${day}|${time}|dk:${dk}|k:${kl}|${label}|${color}`;
    })
    .sort()
    .join('\n');
}

/**
 * Validate preset slots against the target `yearId`'s current `detail_kelas` and `kelas` maps.
 * Returns `{ validSlots, skippedSlots }` to prevent FK errors when a class/subject was deleted.
 */
export function validatePresetSlotsForYear(slots = [], yearId, dkMap, kelasMap) {
  const validSlots = [];
  const skippedSlots = [];
  const targetYear = String(yearId || '');

  for (const rawSlot of (Array.isArray(slots) ? slots : [])) {
    if (!rawSlot || !rawSlot.timetable_day || !rawSlot.timetable_time) {
      skippedSlots.push({ slot: rawSlot, reason: 'Incomplete day or time range' });
      continue;
    }

    if (rawSlot.timetable_detail_kelas_id != null) {
      const dkId = Number(rawSlot.timetable_detail_kelas_id);
      const dk = dkMap?.get(dkId);
      const dkYear = dk ? (dk.kelas_year_id ?? kelasMap?.get(dk.detail_kelas_kelas_id)?.kelas_year_id) : null;
      if (!dk || String(dkYear) !== targetYear) {
        skippedSlots.push({
          slot: rawSlot,
          reason: `Class-subject mapping (#${dkId}) no longer exists in this academic year`,
        });
        continue;
      }
      validSlots.push({
        timetable_detail_kelas_id: dkId,
        kelas_id: null,
        timetable_day: String(rawSlot.timetable_day),
        timetable_time: ensureCanonicalPgRange(rawSlot.timetable_time),
        custom_label: null,
        custom_color: null,
      });
    } else if (rawSlot.kelas_id != null) {
      const kId = Number(rawSlot.kelas_id);
      const kObj = kelasMap?.get(kId);
      if (!kObj || String(kObj.kelas_year_id) !== targetYear) {
        skippedSlots.push({
          slot: rawSlot,
          reason: `Class (#${kId}) no longer exists in this academic year`,
        });
        continue;
      }
      validSlots.push({
        timetable_detail_kelas_id: null,
        kelas_id: kId,
        timetable_day: String(rawSlot.timetable_day),
        timetable_time: ensureCanonicalPgRange(rawSlot.timetable_time),
        custom_label: rawSlot.custom_label ? String(rawSlot.custom_label).trim() : null,
        custom_color: rawSlot.custom_label ? (rawSlot.custom_color || 'F3E8FF') : null,
      });
    } else {
      skippedSlots.push({ slot: rawSlot, reason: 'Missing class or subject reference' });
    }
  }

  return { validSlots, skippedSlots };
}

/**
 * Summarize slots/rows grouped by class (sorted naturally by `kelas_nama`).
 */
export function summarizeSlotsByClass(slots = [], dkMap, kelasMap) {
  const counts = new Map();
  let totalSlots = 0;

  for (const s of (Array.isArray(slots) ? slots : [])) {
    totalSlots += 1;
    const { kelasId } = resolveRowKelasAndYear(s, dkMap, kelasMap);
    const key = kelasId != null ? Number(kelasId) : 'unassigned';
    if (!counts.has(key)) {
      const kObj = kelasId != null ? kelasMap?.get(Number(kelasId)) : null;
      counts.set(key, {
        kelasId: kelasId != null ? Number(kelasId) : null,
        kelasNama: kObj?.kelas_nama || (kelasId != null ? `Class #${kelasId}` : 'Unassigned'),
        count: 0,
      });
    }
    counts.get(key).count += 1;
  }

  const byClass = Array.from(counts.values()).sort((a, b) =>
    (a.kelasNama || '').localeCompare(b.kelasNama || '', undefined, { numeric: true, sensitivity: 'base' })
  );

  return {
    totalSlots,
    classCount: byClass.filter((c) => c.kelasId != null).length,
    byClass,
  };
}

/**
 * Split an array into fixed-size chunks for batched database deletes/inserts.
 */
export function chunkArray(items = [], chunkSize = 200) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const size = Math.max(1, Number(chunkSize) || 200);
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}
