/**
 * Shared MYP Health Report Column Configuration helpers.
 * Single source of truth across /data/health_report, MYP PDF export, and MYP HTML Preview.
 */

export const MYP_PHYSICAL_COLUMN_DEFS = [
  { key: 'eye', label: 'EYE', fullLabel: 'Eye', pdfShort: 'EYE', pdfFull: 'EYE', width: undefined },
  { key: 'ear', label: 'EAR', fullLabel: 'Ear', pdfShort: 'EAR', pdfFull: 'EAR', width: undefined },
  { key: 'dental', label: 'DENTAL', fullLabel: 'Dental', pdfShort: 'DENT', pdfFull: 'DENTAL', width: undefined },
  { key: 'blood_pressure', label: 'BLOOD PRESSURE', fullLabel: 'Blood Pressure', pdfShort: 'BP', pdfFull: 'BLOOD PRESSURE', width: '95px' },
  { key: 'gda', label: 'RBG', fullLabel: 'RBG (Blood Glucose)', pdfShort: 'RBG', pdfFull: 'RBG', width: '65px' },
  { key: 'hb', label: 'HB', fullLabel: 'HB (Hemoglobin)', pdfShort: 'HB', pdfFull: 'HB', width: '65px' },
  { key: 'color_blindness', label: 'COLOR VISION', fullLabel: 'Color Vision', pdfShort: 'CV', pdfFull: 'COLOR VISION', width: undefined },
  { key: 'nails', label: 'NAILS', fullLabel: 'Nails', pdfShort: 'NAIL', pdfFull: 'NAILS', width: undefined },
  { key: 'hair', label: 'HAIR', fullLabel: 'Hair', pdfShort: 'HAIR', pdfFull: 'HAIR', width: undefined },
]

export const MYP_GROWTH_COLUMN_DEFS = [
  { key: 'height', label: 'HEIGHT (cm)', fullLabel: 'Height (cm)', type: 'number', width: '105px' },
  { key: 'weight', label: 'WEIGHT (kg)', fullLabel: 'Weight (kg)', type: 'number', width: '105px' },
  { key: 'head_circumference', label: 'HC (cm)', fullLabel: 'Head Circumference (cm)', type: 'number', width: '90px' },
]

const PHYSICAL_KEY_ORDER = MYP_PHYSICAL_COLUMN_DEFS.map(d => d.key)
const PHYSICAL_DEF_MAP = Object.fromEntries(MYP_PHYSICAL_COLUMN_DEFS.map(d => [d.key, d]))

const GROWTH_KEY_ORDER = MYP_GROWTH_COLUMN_DEFS.map(d => d.key)
const GROWTH_DEF_MAP = Object.fromEntries(MYP_GROWTH_COLUMN_DEFS.map(d => [d.key, d]))

export const DEFAULT_MYP_HEALTH_CONFIG = {
  physical_columns: [...PHYSICAL_KEY_ORDER],
  growth_columns: ['height', 'weight'],
  show_immunization: true,
  show_health_record: true,
  isDefault: true,
}

/**
 * Normalize a raw health_report_column_config row (or null) into canonical config shape.
 */
export function normalizeMypHealthConfig(row) {
  if (!row) {
    return {
      physical_columns: [...DEFAULT_MYP_HEALTH_CONFIG.physical_columns],
      growth_columns: [...DEFAULT_MYP_HEALTH_CONFIG.growth_columns],
      show_immunization: true,
      show_health_record: true,
      isDefault: true,
    }
  }

  const rawPhys = Array.isArray(row.physical_columns)
    ? row.physical_columns
    : DEFAULT_MYP_HEALTH_CONFIG.physical_columns
  const physSet = new Set(rawPhys.map(k => String(k)))
  const physical_columns = PHYSICAL_KEY_ORDER.filter(k => physSet.has(k))

  const rawGrowth = Array.isArray(row.growth_columns)
    ? row.growth_columns
    : DEFAULT_MYP_HEALTH_CONFIG.growth_columns
  const growthSet = new Set(rawGrowth.map(k => String(k)))
  const growth_columns = GROWTH_KEY_ORDER.filter(k => growthSet.has(k))

  return {
    physical_columns,
    growth_columns,
    show_immunization: row.show_immunization !== false,
    show_health_record: row.show_health_record !== false,
    isDefault: Boolean(row.isDefault),
  }
}

/**
 * Build form table columns for MYP Clinical & Physical Check in /data/health_report.
 */
export function getMypPhysicalFormColumns(config) {
  const cfg = normalizeMypHealthConfig(config)
  if (cfg.physical_columns.length === 0) return []
  const compact = cfg.physical_columns.length >= 7
  return [
    { key: 'month', label: 'MONTH', type: 'select', width: '65px' },
    ...cfg.physical_columns.map(key => {
      const def = PHYSICAL_DEF_MAP[key]
      return {
        key: def.key,
        label: compact ? def.pdfShort : def.label,
        width: def.width,
      }
    }),
  ]
}

/**
 * Build form table columns for MYP Growth & Development in /data/health_report.
 */
export function getMypGrowthFormColumns(config) {
  const cfg = normalizeMypHealthConfig(config)
  if (cfg.growth_columns.length === 0) return []
  return [
    { key: 'month', label: 'MONTH', type: 'select', width: '75px' },
    ...cfg.growth_columns.map(key => {
      const def = GROWTH_DEF_MAP[key]
      return {
        key: def.key,
        label: def.label,
        type: def.type,
        width: def.width,
      }
    }),
  ]
}

/**
 * Build adaptive PDF table spec for MYP Clinical & Physical Check.
 */
export function getMypPdfPhysicalSpec(config) {
  const cfg = normalizeMypHealthConfig(config)
  const keys = cfg.physical_columns
  if (keys.length === 0) {
    return { isEmpty: true }
  }

  let monthHeader = 'MTH'
  let useFull = false
  let fontSize = 6
  let headFontSize = 5.5
  let cellPadding = 1.5

  if (keys.length <= 5) {
    monthHeader = 'MONTH'
    useFull = true
    fontSize = 7
    headFontSize = 6.5
    cellPadding = 2
  } else if (keys.length <= 7) {
    monthHeader = 'MTH'
    useFull = true
    fontSize = 6.5
    headFontSize = 6
    cellPadding = 1.7
  }

  const head = [[monthHeader, ...keys.map(k => (useFull ? PHYSICAL_DEF_MAP[k].pdfFull : PHYSICAL_DEF_MAP[k].pdfShort))]]
  const mapRow = (r) => [r.month || '', ...keys.map(k => r[k] || '')]
  const emptyRow = ['', ...keys.map(() => '')]

  return {
    isEmpty: false,
    head,
    mapRow,
    emptyRow,
    fontSize,
    headFontSize,
    cellPadding,
  }
}

/**
 * Build adaptive PDF table spec for MYP Growth & Development.
 */
export function getMypPdfGrowthSpec(config) {
  const cfg = normalizeMypHealthConfig(config)
  const keys = cfg.growth_columns
  if (keys.length === 0) {
    return { isEmpty: true }
  }

  const head = [['MONTH', ...keys.map(k => GROWTH_DEF_MAP[k].label)]]
  const mapRow = (r) => [
    r.month || '',
    ...keys.map(k => {
      if (k === 'head_circumference') {
        const val = r.head_circumference != null ? r.head_circumference : r.hc
        return val != null ? String(val) : ''
      }
      return r[k] != null ? String(r[k]) : ''
    }),
  ]
  const emptyRow = ['', ...keys.map(() => '')]

  return { isEmpty: false, head, mapRow, emptyRow }
}

/**
 * Resolve SMP vs SMA grouping label for an MYP class.
 */
export function resolveMypClassLevel(kelasObj) {
  if (!kelasObj) return 'SMP'
  if (kelasObj.stamp_level === 'SMA') return 'SMA'
  if (kelasObj.stamp_level === 'SMP') return 'SMP'
  if (/\b1[012]\b/.test(String(kelasObj.kelas_nama || ''))) return 'SMA'
  return 'SMP'
}

/**
 * Fetch MYP Health Report column configuration for one (yearId, kelasId, semester).
 * Falls back cleanly to DEFAULT_MYP_HEALTH_CONFIG if unconfigured or table not migrated yet.
 */
export async function fetchMypHealthColumnConfig(supabaseClient, { yearId, kelasId, semester }) {
  if (!supabaseClient || !yearId || !kelasId || !semester) {
    return normalizeMypHealthConfig(null)
  }

  try {
    const { data, error } = await supabaseClient
      .from('health_report_column_config')
      .select('physical_columns, growth_columns, show_immunization, show_health_record')
      .eq('year_id', Number(yearId))
      .eq('kelas_id', Number(kelasId))
      .eq('semester', Number(semester))
      .maybeSingle()

    if (error) {
      if (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        String(error.message || '').includes('health_report_column_config')
      ) {
        return normalizeMypHealthConfig(null)
      }
      console.warn('Warning fetching health_report_column_config:', error.message)
      return normalizeMypHealthConfig(null)
    }

    return normalizeMypHealthConfig(data)
  } catch (err) {
    console.warn('Fallback to default MYP health config:', err?.message || err)
    return normalizeMypHealthConfig(null)
  }
}
