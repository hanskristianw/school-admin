import { clsx } from "clsx";
import { twMerge } from "tailwind-merge"

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

// Browser-side SHA-256 helper (returns hex string)
export async function sha256(message) {
  const enc = new TextEncoder();
  const data = enc.encode(message);
  const hash = await crypto.subtle.digest('SHA-256', data);
  const bytes = Array.from(new Uint8Array(hash));
  return bytes.map(b => b.toString(16).padStart(2, '0')).join('');
}

// Simple currency formatter (IDR locale by default)
export function formatCurrency(amount, locale = 'id-ID', currency = 'IDR') {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(amount || 0));
  } catch {
    return String(amount ?? 0)
  }
}

export function toNumber(value, fallback = 0) {
  const n = Number(String(value || '').replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : fallback
}

/**
 * Fetch all rows from a Supabase/PostgREST query using chunked `.range()` pagination
 * to bypass PostgREST's 1,000-row hard cap per HTTP request.
 */
export async function fetchAllRows(queryFn, chunkSize = 1000) {
  let allRows = []
  let from = 0
  let hasMore = true
  while (hasMore) {
    const { data, error } = await queryFn(from, from + chunkSize - 1)
    if (error) throw error
    if (!data || data.length === 0) break
    allRows = allRows.concat(data)
    if (data.length < chunkSize) {
      hasMore = false
    } else {
      from += chunkSize
    }
  }
  return allRows
}

export const PYP_NOT_GRADED = 'Not Graded'

export const PYP_RATING_SCORES = {
  Beginning: 1,
  Developing: 2,
  Achieving: 3,
  Exceeding: 4,
}

export const PYP_SCORE_TO_RATING = {
  1: 'Beginning',
  2: 'Developing',
  3: 'Achieving',
  4: 'Exceeding',
}

export function isPypScoredRating(rating) {
  return Boolean(rating && PYP_RATING_SCORES[rating])
}

export function isPypResolvedRating(rating) {
  return Boolean(rating && (PYP_RATING_SCORES[rating] || rating === PYP_NOT_GRADED))
}

/**
 * Compute average PYP strand rating across multiple units in a semester.
 * Ignores 'N/A', 'Not Graded', and empty values and rounds half-up on the 1..4 scale.
 * Returns 'Not Graded' if all entries are ungraded with at least one explicit 'Not Graded'.
 */
export function computeAverageStrandRating(ratings = []) {
  const scores = []
  let hasNotGraded = false
  for (const r of ratings) {
    if (r === PYP_NOT_GRADED) {
      hasNotGraded = true
      continue
    }
    const score = PYP_RATING_SCORES[r]
    if (score) scores.push(score)
  }
  if (scores.length === 0) {
    return {
      rating: hasNotGraded ? PYP_NOT_GRADED : 'N/A',
      averageScore: null,
      count: 0,
      isNotGraded: hasNotGraded,
    }
  }
  const sum = scores.reduce((acc, s) => acc + s, 0)
  const avg = sum / scores.length
  const rounded = Math.min(4, Math.max(1, Math.round(avg)))
  return {
    rating: PYP_SCORE_TO_RATING[rounded],
    averageScore: Number(avg.toFixed(2)),
    count: scores.length,
    isNotGraded: false,
  }
}

/**
 * Resolves the effective PYP Unit Overall Rating from saved DB row + linked ATL ratings.
 * Automatically computes from ATL ratings using 1..4 Math.round average unless a teacher
 * explicitly overrode it (or pre-migration saved rating differs from autoRating).
 */
export function resolveEffectiveUnitRating({ savedUnitRow = null, atlRatings = [] } = {}) {
  const { rating: autoRating, averageScore, count: atlCount } = computeAverageStrandRating(atlRatings)
  const savedRating = savedUnitRow?.rating
  const hasValidSaved = Boolean(savedRating && savedRating !== 'N/A')

  if (savedUnitRow?.is_manual_override === true && hasValidSaved) {
    return {
      rating: savedRating,
      autoRating,
      averageScore,
      atlCount,
      isManualOverride: true,
      overrideByName: savedUnitRow.override_by_name || null,
      updatedAt: savedUnitRow.updated_at || null,
    }
  }

  // Pre-migration fallback: if DB doesn't have is_manual_override column yet and a saved rating differs from auto
  if (savedUnitRow && savedUnitRow.is_manual_override === undefined && hasValidSaved && savedRating !== autoRating) {
    return {
      rating: savedRating,
      autoRating,
      averageScore,
      atlCount,
      isManualOverride: true,
      overrideByName: savedUnitRow.override_by_name || null,
      updatedAt: savedUnitRow.updated_at || null,
    }
  }

  return {
    rating: autoRating,
    autoRating,
    averageScore,
    atlCount,
    isManualOverride: false,
    overrideByName: null,
    updatedAt: savedUnitRow?.updated_at || null,
  }
}

/**
 * Resolves the effective PYP Semester Final Subject Strand Rating from any saved override row
 * + per-unit strand ratings across the semester.
 * Automatically averages per-unit ratings on the 1..4 scale unless a teacher explicitly overrode it.
 */
export function resolveEffectiveStrandFinalRating({ savedFinalRow = null, unitRatings = [] } = {}) {
  const { rating: autoRating, averageScore, count, isNotGraded } = computeAverageStrandRating(unitRatings)
  const savedRating = savedFinalRow?.rating
  const hasValidSaved = Boolean(savedRating && savedRating !== 'N/A')

  if (savedFinalRow?.is_manual_override === true && hasValidSaved) {
    return {
      rating: savedRating,
      autoRating,
      averageScore,
      count,
      isNotGraded: savedRating === PYP_NOT_GRADED,
      isManualOverride: true,
      overrideByName: savedFinalRow.override_by_name || null,
      updatedAt: savedFinalRow.updated_at || null,
    }
  }

  return {
    rating: autoRating,
    autoRating,
    averageScore,
    count,
    isNotGraded,
    isManualOverride: false,
    overrideByName: null,
    updatedAt: savedFinalRow?.updated_at || null,
  }
}
