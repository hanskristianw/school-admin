/**
 * PDF / Document generation utilities for Topic New page.
 * 
 * Extracted from page.jsx to reduce file size.
 * All functions are pure — they receive dependencies (supabase, jsPDF, etc.) as parameters.
 */

import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { supabase } from '@/lib/supabase'
import JSZip from 'jszip'
import { isHtmlContent, isHtmlEmpty, htmlToPlainText } from './instructionDocxHelper'
import { resolveStrandsForCriteria } from './mypStrandsHelper'
import { fetchAllRows } from '@/lib/utils'
import {
  fetchMypHealthColumnConfig,
  getMypPdfPhysicalSpec,
  getMypPdfGrowthSpec,
  normalizeMypHealthConfig,
} from '@/lib/healthReportConfig'
import {
  fetchMergedSubjectsForClass,
  applyMergedSubjectsToReportRows,
  applyMergedSubjectsToSemester1Rows,
  compareMypReportRows,
} from '@/lib/mypMergedSubjects'

// ─── Pure Helpers ────────────────────────────────────────────────────────────

let cachedNormalFontBase64 = null;
let cachedBoldFontBase64 = null;
const optimizedPdfImageCache = new Map();

const detectPdfImgFmt = (dataUri) => {
  if (!dataUri || typeof dataUri !== 'string') return 'PNG';
  return (dataUri.includes('image/jpeg') || dataUri.includes('image/jpg')) ? 'JPEG' : 'PNG';
};

/**
 * Fetch and cache an image URL, downscaling oversized PNG/JPEG assets on an offscreen canvas
 * so jsPDF embeds crisp print-resolution images without multi-megabyte raw bitmaps.
 */
const loadOptimizedPdfImage = async (url, { maxDim = 480 } = {}) => {
  if (!url) return null;
  const cacheKey = `${url}::${maxDim}`;
  if (optimizedPdfImageCache.has(cacheKey)) {
    return optimizedPdfImageCache.get(cacheKey);
  }

  const promise = (async () => {
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const blob = await resp.blob();

      if (typeof document !== 'undefined' && maxDim > 0) {
        const objUrl = URL.createObjectURL(blob);
        try {
          const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = objUrl;
          });
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (w > 0 && h > 0) {
            const scale = Math.min(1, maxDim / Math.max(w, h));
            const targetW = Math.max(1, Math.round(w * scale));
            const targetH = Math.max(1, Math.round(h * scale));
            // Always re-encode PNG assets > 20 KB or exceeding maxDim to strip bloat metadata
            if (scale < 1 || blob.size > 20 * 1024) {
              const canvas = document.createElement('canvas');
              canvas.width = targetW;
              canvas.height = targetH;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(img, 0, 0, targetW, targetH);
                return canvas.toDataURL('image/png');
              }
            }
          }
        } catch {
          // Fall back to FileReader below
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      }

      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  })();

  optimizedPdfImageCache.set(cacheKey, promise);
  const result = await promise;
  if (!result) optimizedPdfImageCache.delete(cacheKey);
  return result;
};

/**
 * Loads Arial TTF fonts (normal & bold) into jsPDF instance for full Unicode, math symbol, and superscript support.
 */
export const loadUnicodeFont = async (pdf) => {
  try {
    if (!cachedNormalFontBase64 || !cachedBoldFontBase64) {
      const [resNormal, resBold] = await Promise.all([
        fetch('/fonts/Arial.ttf'),
        fetch('/fonts/Arial-Bold.ttf')
      ]);

      if (!resNormal.ok || !resBold.ok) return false;

      const [bufNormal, bufBold] = await Promise.all([
        resNormal.arrayBuffer(),
        resBold.arrayBuffer()
      ]);

      const fontToBase64 = (arrayBuffer) => {
        let binary = '';
        const bytes = new Uint8Array(arrayBuffer);
        const len = bytes.byteLength;
        for (let i = 0; i < len; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
      };

      cachedNormalFontBase64 = fontToBase64(bufNormal);
      cachedBoldFontBase64 = fontToBase64(bufBold);
    }

    pdf.addFileToVFS('Arial.ttf', cachedNormalFontBase64);
    pdf.addFont('Arial.ttf', 'Arial', 'normal');

    pdf.addFileToVFS('Arial-Bold.ttf', cachedBoldFontBase64);
    pdf.addFont('Arial-Bold.ttf', 'Arial', 'bold');

    pdf.setFont('Arial', 'normal');
    return true;
  } catch (e) {
    console.warn('Could not load Arial font, falling back to Helvetica:', e);
    return false;
  }
};

/**
 * Sanitizes text content for jsPDF while preserving full Unicode math symbols,
 * superscript letters/digits (aᵐ ÷ aⁿ = aᵐ⁻ⁿ), subscripts, and Latin extensions.
 */
export const cleanPdfText = (str) => {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/[→➔➜➤]/g, '->')
    .replace(/←/g, '<-')
    .replace(/↔/g, '<->')
    .replace(/[—–‒―]/g, ' - ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[•▪●◦]/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\u0009\u000A\u000D\u0020-\u007E\u00A1-\u024F\u02B0-\u02FF\u1D00-\u1D7F\u2070-\u209F\u2200-\u22FF\u2100-\u214F]/g, '');
};

/**
 * Resolve Semester 1 (Jul–Dec) or Semester 2 (Jan–Jun) YYYY-MM-DD date range from an academic year record or string.
 */
export const getSemesterDateRange = (yearInfo, semester) => {
  let startYear = null;
  if (yearInfo && typeof yearInfo === 'object') {
    if (yearInfo.start_date) {
      const parsed = Number(String(yearInfo.start_date).slice(0, 4));
      if (!Number.isNaN(parsed) && parsed > 1900) startYear = parsed;
    }
    if (!startYear && yearInfo.year_name) {
      const m = String(yearInfo.year_name).match(/(\d{4})/);
      if (m) startYear = Number(m[1]);
    }
  } else if (yearInfo) {
    const m = String(yearInfo).match(/(\d{4})/);
    if (m) startYear = Number(m[1]);
  }
  if (!startYear || Number.isNaN(startYear)) return null;

  if (String(semester) === '1') {
    return { startDate: `${startYear}-07-01`, endDate: `${startYear}-12-31` };
  }
  if (String(semester) === '2') {
    return { startDate: `${startYear + 1}-01-01`, endDate: `${startYear + 1}-06-30` };
  }
  return null;
};

/**
 * Aggregate kelas_attendance rows into the 5 report attendance counters.
 * Rules: terlambat counts in both late & present; pulang_cepat counts in present; ijin counts ONLY in excused (NOT present).
 */
export const computeAttendanceBadgesFromRows = (rows, resignDate = null) => {
  const counts = { absent: 0, present: 0, late: 0, sick: 0, excused: 0, totalRows: 0 };
  if (!Array.isArray(rows) || rows.length === 0) return counts;

  for (const r of rows) {
    if (!r) continue;
    if (resignDate && r.tanggal && String(r.tanggal) > String(resignDate)) continue;
    counts.totalRows++;
    switch (r.status) {
      case 'hadir':
        counts.present++;
        break;
      case 'terlambat':
        counts.late++;
        counts.present++;
        break;
      case 'ijin':
        counts.excused++;
        break;
      case 'pulang_cepat':
        counts.present++;
        break;
      case 'tidak_hadir':
        counts.absent++;
        break;
      case 'sakit':
        counts.sick++;
        break;
      default:
        break;
    }
  }
  return counts;
};

/**
 * Fetch all kelas_attendance rows for a class/semester using chunked pagination (>1,000 rows safe),
 * grouped in a Map keyed by detail_siswa_id.
 */
export const fetchSemesterAttendanceByStudent = async ({ kelasId, yearInfo, semester, detailSiswaId = null }) => {
  const byStudent = new Map();
  if (!kelasId) return byStudent;

  const range = getSemesterDateRange(yearInfo, semester);
  const rows = await fetchAllRows((from, to) => {
    let query = supabase
      .from('kelas_attendance')
      .select('id, detail_siswa_id, tanggal, status')
      .eq('kelas_id', parseInt(kelasId));
    if (detailSiswaId !== null && detailSiswaId !== undefined) {
      query = query.eq('detail_siswa_id', parseInt(detailSiswaId));
    }
    if (range) {
      query = query.gte('tanggal', range.startDate).lte('tanggal', range.endDate);
    }
    return query.order('id', { ascending: true }).range(from, to);
  });

  for (const row of (rows || [])) {
    if (!row.detail_siswa_id) continue;
    if (!byStudent.has(row.detail_siswa_id)) {
      byStudent.set(row.detail_siswa_id, []);
    }
    byStudent.get(row.detail_siswa_id).push(row);
  }
  return byStudent;
};

export const openAssessmentHtml = async (payload) => {
  const res = await fetch('/api/assessment-html', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload) });
  if (!res.ok) {
    let message = '';
    try {
      const err = await res.json();
      message = err?.message || err?.error || '';
    } catch {
      message = await res.text().catch(() => '');
    }
    throw new Error(message || `HTTP ${res.status}`);
  }
  const html = await res.text();
  const blob = new Blob([html], { type: 'text/html' });
  const url = window.URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => window.URL.revokeObjectURL(url), 1000);
};

export const downloadAssessmentDocx = async (payload, fileName) => {
  const res = await fetch('/api/assessment-docx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload) });
  if (!res.ok) {
    let message = '';
    try {
      const err = await res.json();
      message = err?.message || err?.error || '';
    } catch {
      message = await res.text().catch(() => '');
    }
    throw new Error(message || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
};

export const buildAssessmentCriteriaForPdf = ({
  selectedCriteriaIds,
  criteriaList,
  strandsData,
  rubricsData,
  tscMap }) => {
  const romanOrder = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
  const getRomanIndex = (label) => {
    const idx = romanOrder.indexOf((label || '').toLowerCase());
    return idx >= 0 ? idx : 999;
  };

  const criteriaById = new Map((criteriaList || []).map(c => [c.criterion_id, c]));
  const result = [];

  for (const criterionId of selectedCriteriaIds || []) {
    const criterion = criteriaById.get(criterionId);
    const criterionCode = criterion?.code || '';

    const criterionStrands = (strandsData || []).filter(s => s.criterion_id === criterionId);
    if (criterionStrands.length === 0) continue;

    const strandById = new Map(criterionStrands.map(s => [s.strand_id, s]));
    const criterionRubrics = (rubricsData || []).filter(r => strandById.has(r.strand_id));
    if (criterionRubrics.length === 0) continue;

    const bandGroups = {};
    for (const rubric of criterionRubrics) {
      const bandKey = `${rubric.max_score}-${rubric.min_score}`;
      if (!bandGroups[bandKey]) {
        bandGroups[bandKey] = {
          bandLabel: rubric.band_label || bandKey,
          maxScore: rubric.max_score,
          minScore: rubric.min_score,
          subjectItems: [] };
      }
      const strand = strandById.get(rubric.strand_id);
      if (!strand) continue;
      bandGroups[bandKey].subjectItems.push({
        label: strand.label || '',
        text: rubric.description || '' });
    }

    const bands = Object.values(bandGroups)
      .sort((a, b) => (b.maxScore || 0) - (a.maxScore || 0))
      .map(band => {
        const subjectItems = (band.subjectItems || []).slice().sort((a, b) => {
          return getRomanIndex(a.label) - getRomanIndex(b.label);
        });
        const tscItems = subjectItems
          .map(item => {
            const tscKey = `${criterionId}_${band.bandLabel}_${item.label}`;
            const tsc = (tscMap || {})?.[tscKey] || (criterionCode ? (tscMap || {})?.[`${criterionCode}_general_${item.label}`] : '') || '';
            return tsc ? { label: item.label, text: tsc } : null;
          })
          .filter(Boolean);

        return {
          bandLabel: band.bandLabel,
          subjectItems,
          tscItems };
      });

    if (bands.length > 0) {
      result.push({
        code: criterionCode,
        bands });
    }
  }

  return result;
};

// ─── Weekly Planner & Learning Process Formatting ───────────────────────────

export const formatDateDisplay = (dateStr) => {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return dateStr;
};

export const formatWeeklyPlansToLearningProcess = (rows) => {
  if (!rows || rows.length === 0) return '';

  const unpacked = [];
  (rows || []).forEach(row => {
    if (row.week_objectives && String(row.week_objectives).trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(row.week_objectives);
        if (Array.isArray(parsed) && parsed.length > 0) {
          parsed.forEach((item, idx) => {
            unpacked.push({
              id: row.id,
              topic_id: row.topic_id,
              week_number: row.week_number,
              _sessionIndex: idx,
              week_date: item.week_date !== undefined ? item.week_date : (idx === 0 ? (row.week_date || '') : ''),
              week_objectives: item.week_objectives || '',
              week_activities: item.week_activities || '',
              week_resources: item.week_resources || '',
              week_reflection: item.week_reflection || '',
            });
          });
          return;
        }
      } catch (e) {}
    }
    unpacked.push(row);
  });

  const plansByWeek = {};
  unpacked.forEach(plan => {
    const wNum = plan.week_number || 1;
    if (!plansByWeek[wNum]) plansByWeek[wNum] = [];
    plansByWeek[wNum].push(plan);
  });

  const sortedWeekNumbers = Object.keys(plansByWeek).map(Number).sort((a, b) => a - b);
  let globalMeetingNumber = 1;

  const resultBlocks = [];

  sortedWeekNumbers.forEach(wNum => {
    const sessions = plansByWeek[wNum];
    const sessionBlocks = [];

    sessions.forEach(sess => {
      const hasObj = sess.week_objectives && String(sess.week_objectives).trim();
      const hasAct = sess.week_activities && String(sess.week_activities).trim();
      
      // Skip session if completely blank
      if (!hasObj && !hasAct) return;

      const dateStr = sess.week_date ? ` (${formatDateDisplay(sess.week_date)})` : '';
      let headerLine;
      if (sessions.length > 1) {
        headerLine = `Meeting ${globalMeetingNumber++}${dateStr}`;
      } else {
        headerLine = `Week ${wNum}${dateStr}`;
        globalMeetingNumber++;
      }

      const lines = [];
      if (hasObj) {
        let objText = String(sess.week_objectives).trim();
        if (objText.startsWith('{') || objText.startsWith('[')) {
          try {
            const obj = JSON.parse(objText);
            if (Array.isArray(obj)) objText = obj.map(o => o.week_objectives || o.week_activities || '').filter(Boolean).join('\n');
            else if (typeof obj === 'object') objText = obj.week_objectives || obj.week_activities || '';
          } catch (e) {}
        }
        lines.push(`  • Objectives: ${objText}`);
      }
      if (hasAct) {
        let actText = String(sess.week_activities).trim();
        if (actText.startsWith('{') || actText.startsWith('[')) {
          try {
            const obj = JSON.parse(actText);
            if (Array.isArray(obj)) actText = obj.map(o => o.week_activities || '').filter(Boolean).join('\n');
            else if (typeof obj === 'object') actText = obj.week_activities || '';
          } catch (e) {}
        }
        lines.push(`  • Activities: ${actText}`);
      }

      sessionBlocks.push(`${headerLine}\n${lines.join('\n')}`);
    });

    if (sessionBlocks.length > 0) {
      if (sessions.length > 1) {
        resultBlocks.push(`Week ${wNum}\n${sessionBlocks.join('\n\n')}`);
      } else {
        resultBlocks.push(sessionBlocks.join('\n\n'));
      }
    }
  });

  return resultBlocks.join('\n\n');
};

export const formatWeeklyPlansToDuringReflection = (rows) => {
  if (!rows || rows.length === 0) return '';

  const unpacked = [];
  (rows || []).forEach(row => {
    if (row.week_objectives && String(row.week_objectives).trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(row.week_objectives);
        if (Array.isArray(parsed) && parsed.length > 0) {
          parsed.forEach((item, idx) => {
            unpacked.push({
              id: row.id,
              topic_id: row.topic_id,
              week_number: row.week_number,
              _sessionIndex: idx,
              week_date: item.week_date !== undefined ? item.week_date : (idx === 0 ? (row.week_date || '') : ''),
              week_reflection: item.week_reflection || item.week_reflections || '',
            });
          });
          return;
        }
      } catch (e) {}
    }
    unpacked.push(row);
  });

  const plansByWeek = {};
  unpacked.forEach(plan => {
    const wNum = plan.week_number || 1;
    if (!plansByWeek[wNum]) plansByWeek[wNum] = [];
    plansByWeek[wNum].push(plan);
  });

  const sortedWNums = Object.keys(plansByWeek).map(Number).sort((a, b) => a - b);
  let refMeetingNum = 1;
  const resultBlocks = [];

  sortedWNums.forEach(wNum => {
    const sessions = plansByWeek[wNum];
    const meetingBlocks = [];

    sessions.forEach(sess => {
      const mNum = refMeetingNum++;
      const refStr = (sess.week_reflection || sess.week_reflections || '').trim();
      if (refStr) {
        const dateStr = sess.week_date ? ` (${formatDateDisplay(sess.week_date)})` : '';
        meetingBlocks.push(`Meeting ${mNum}${dateStr}\n${refStr}`);
      }
    });

    if (meetingBlocks.length > 0) {
      if (sessions.length > 1) {
        resultBlocks.push(`Week ${wNum}\n${meetingBlocks.join('\n\n')}`);
      } else {
        resultBlocks.push(meetingBlocks.join('\n\n'));
      }
    }
  });

  return resultBlocks.join('\n\n');
};

// ─── Unit Planner PDF ────────────────────────────────────────────────────────

/**
 * Generate MYP Unit Planner PDF.
 * @param {Object} topic - The topic object
 * @param {Object} deps - { currentUserId, onSuccess, onError }
 */
export const generateUnitPlannerPDF = async (topic, { currentUserId, onSuccess, onError }) => {
  try {
    // Load complete topic data
    const { data: topicData, error: topicErr } = await supabase
      .from("topic")
      .select("*")
      .eq("topic_id", topic.topic_id)
      .single();
    
    if (topicErr) throw new Error(topicErr.message);

    // Load associated assessment record (if any) with criteria
    const { data: assessmentData } = await supabase
      .from("assessment")
      .select("assessment_id, assessment_nama, assessment_keterangan, assessment_instructions, assessment_task_specific_description, assessment_criteria(criterion_id)")
      .eq("assessment_topic_id", topic.topic_id)
      .maybeSingle();

    // Load subject & teacher data (Priority: detail_kelas.teacher_user_id -> subject.subject_user_id -> currentUserId)
    let subject = null;
    let teacher = null;
    if (topicData.topic_subject_id) {
      const { data: subjectData, error: subjectErr } = await supabase
        .from("subject")
        .select("subject_name, subject_user_id")
        .eq("subject_id", topicData.topic_subject_id)
        .single();
      
      if (!subjectErr && subjectData) {
        subject = subjectData;
      }

      // Priority 1: Query detail_kelas for teacher_user_id (Real Teacher teaching this specific class & subject)
      if (topicData.topic_kelas_id) {
        const { data: dkData } = await supabase
          .from("detail_kelas")
          .select("teacher_user_id")
          .eq("detail_kelas_subject_id", topicData.topic_subject_id)
          .eq("detail_kelas_kelas_id", topicData.topic_kelas_id)
          .maybeSingle();

        if (dkData?.teacher_user_id) {
          const { data: realTeacher } = await supabase
            .from("users")
            .select("user_nama_depan, user_nama_belakang")
            .eq("user_id", dkData.teacher_user_id)
            .maybeSingle();

          if (realTeacher) {
            teacher = {
              name: `${realTeacher.user_nama_depan || ''} ${realTeacher.user_nama_belakang || ''}`.trim()
            };
          }
        }
      }

      // Priority 2 (Fallback): If no teacher assigned in detail_kelas, use subject_user_id (Subject Coordinator)
      if (!teacher && subjectData?.subject_user_id) {
        const { data: coordTeacher } = await supabase
          .from("users")
          .select("user_nama_depan, user_nama_belakang")
          .eq("user_id", subjectData.subject_user_id)
          .maybeSingle();
        
        if (coordTeacher) {
          teacher = {
            name: `${coordTeacher.user_nama_depan || ''} ${coordTeacher.user_nama_belakang || ''}`.trim()
          };
        }
      }
    }

    // Priority 3 (Fallback): if teacher still null, try to get current user name
    if (!teacher && currentUserId) {
      const { data: currentUser, error: userErr } = await supabase
        .from("users")
        .select("user_nama_depan, user_nama_belakang")
        .eq("user_id", currentUserId)
        .maybeSingle();
      
      if (!userErr && currentUser) {
        teacher = {
          name: `${currentUser.user_nama_depan || ''} ${currentUser.user_nama_belakang || ''}`.trim()
        };
      }
    }

    // Load kelas data
    let kelas = null;
    if (topicData.topic_kelas_id) {
      const { data: kelasData, error: kelasErr } = await supabase
        .from("kelas")
        .select("kelas_nama")
        .eq("kelas_id", topicData.topic_kelas_id)
        .single();
      
      if (!kelasErr && kelasData) {
        kelas = kelasData;
      }
    }

    // Load weekly planner data
    const { data: weeklyPlans, error: weeklyErr } = await supabase
      .from("topic_weekly_plan")
      .select("*")
      .eq("topic_id", topic.topic_id)
      .order("week_number", { ascending: true })
      .order("id", { ascending: true });

    // Generate PDF
    const pdf = new jsPDF('landscape', 'mm', 'a4');
    const hasUnicodeFont = await loadUnicodeFont(pdf);
    const activeFont = hasUnicodeFont ? 'Arial' : 'helvetica';

    const pageWidth = pdf.internal.pageSize.getWidth();
    const margin = 14;
    let yPos = 10;

    // Calculate total hours
    const duration = parseFloat(topicData.topic_duration) || 0;
    const hoursPerWeek = parseFloat(topicData.topic_hours_per_week) || 0;
    const totalHours = duration * hoursPerWeek;

    const availableWidth = pageWidth - (margin * 2);

    // Helper for rendering empty field notices in bold red font
    const formatEmptyField = (val, _stepNum, colSpan = 1, forceBold = false) => {
      const hasVal = val && String(val).trim() !== '' && String(val).trim() !== 'N/A';
      if (hasVal) {
        const text = cleanPdfText(val);
        const styles = forceBold ? { fontStyle: 'bold' } : {};
        return colSpan > 1 ? { content: text, colSpan, styles } : (forceBold ? { content: text, styles } : text);
      }
      const cellObj = {
        content: 'Not filled yet',
        styles: { fontStyle: 'bold', textColor: [220, 38, 38] }
      };
      if (colSpan > 1) cellObj.colSpan = colSpan;
      return cellObj;
    };

    // Header Table  
    autoTable(pdf, {
      startY: yPos,
      margin: { left: margin, right: margin },
      head: [],
      body: [
        [
          { content: 'Teacher(s)', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          formatEmptyField(teacher?.name, 1),
          { content: 'Subject groups', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          formatEmptyField(subject?.subject_name, 1, 3),
        ],
        [
          { content: 'Unit title', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          formatEmptyField(topicData.topic_nama, 1, 1, true),
          { content: 'MYP year', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          formatEmptyField(topicData.topic_year, 1),
          { content: 'Unit duration', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          formatEmptyField(totalHours > 0 ? totalHours.toString() : topicData.topic_duration, 1),
        ],
      ],
      theme: 'grid',
      styles: { font: activeFont, fontSize: 9.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.25, textColor: [0, 0, 0] },
      columnStyles: {
        0: { cellWidth: availableWidth * 0.15 },
        1: { cellWidth: availableWidth * 0.40 },
        2: { cellWidth: availableWidth * 0.15 },
        3: { cellWidth: availableWidth * 0.12 },
        4: { cellWidth: availableWidth * 0.11 },
        5: { cellWidth: availableWidth * 0.07 }
      } });

    // Inquiry section
    yPos = pdf.lastAutoTable.finalY + 8;
    pdf.setFontSize(10.5);
    pdf.setFont(activeFont, 'normal');
    const inquiryTitle = 'Inquiry: The "Inquiry" section of the MYP unit planner identifies the purpose of the unit to ensure its alignment with MYP philosophy and requirements';
    const inquiryTitleLines = pdf.splitTextToSize(inquiryTitle, availableWidth);
    pdf.text(inquiryTitleLines, margin, yPos);
    yPos += (inquiryTitleLines.length * 4.5) + 3;

    const gcVal = (topicData.topic_global_context || '').trim();
    const gcExpl = (topicData.topic_gc_exploration || '').trim();
    const gcConn = (topicData.topic_connections_global_context || '').trim();

    let gcParts = [];
    if (gcVal) gcParts.push(gcVal);
    if (gcExpl) gcParts.push(`Possible exploration: ${gcExpl}`);
    if (gcConn) gcParts.push(`Connections with the Global Context:\n${gcConn}`);

    const gcText = gcParts.join('\n\n');

    autoTable(pdf, {
      startY: yPos,
      margin: { left: margin, right: margin },
      head: [],
      body: [
        [
          { content: 'Key concept', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          { content: 'Related concept(s)', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          { content: 'Global context (and exploration)', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
        ],
        [
          formatEmptyField(topicData.topic_key_concept, 3),
          formatEmptyField(topicData.topic_related_concept, 3),
          formatEmptyField(gcText, 3),
        ],
        [
          { content: 'Statement of inquiry', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }, colSpan: 3 },
        ],
        [
          formatEmptyField(topicData.topic_statement, 4, 3),
        ],
        [
          { content: 'Inquiry questions', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }, colSpan: 3 },
        ],
        [
          formatEmptyField(topicData.topic_inquiry_question, 2, 3),
        ],
      ],
      theme: 'grid',
      styles: { font: activeFont, fontSize: 9.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.2, valign: 'top', textColor: [0, 0, 0] },
      columnStyles: {
        0: { cellWidth: availableWidth * 0.30 },
        1: { cellWidth: availableWidth * 0.31 },
        2: { cellWidth: availableWidth * 0.39 } } });

    // Add new page for remaining sections
    pdf.addPage();
    yPos = 10;

    // MYP Objectives & Summative Assessment section
    // 1. Dynamic MYP Objectives from Criteria & Strands
    let assessedCriterionIds = [];
    if (assessmentData?.assessment_criteria && Array.isArray(assessmentData.assessment_criteria)) {
      assessedCriterionIds = assessmentData.assessment_criteria.map(ac => ac.criterion_id).filter(Boolean);
    }

    let criteriaList = [];
    if (assessedCriterionIds.length > 0) {
      const { data: cData } = await supabase
        .from("criteria")
        .select("criterion_id, code, name")
        .in("criterion_id", assessedCriterionIds)
        .order("code", { ascending: true });
      if (cData) criteriaList = cData;
    } else if (topicData.topic_subject_id) {
      const { data: cData } = await supabase
        .from("criteria")
        .select("criterion_id, code, name")
        .eq("subject_id", topicData.topic_subject_id)
        .order("code", { ascending: true });
      if (cData) criteriaList = cData;
    }

    let dynamicMYPObjectives = '';
    if (criteriaList.length > 0) {
      const cIds = criteriaList.map(c => c.criterion_id);
      const { data: strandsData } = await supabase
        .from("strands")
        .select("strand_id, criterion_id, year_level, label, content")
        .in("criterion_id", cIds);

      const topicYearNum = Number(topicData.topic_year) || 3;
      const strandList = strandsData || [];

      const blocks = [];
      for (const criterion of criteriaList) {
        const matchedStrands = resolveStrandsForCriteria(strandList, [criterion.criterion_id], topicYearNum);

        if (matchedStrands.length > 0) {
          let blockStr = `${criterion.code} - ${criterion.name}\n`;
          blockStr += matchedStrands.map(s => `${s.label || ''} ${s.content}`.trim()).join('\n');
          blocks.push(blockStr);
        } else {
          blocks.push(`${criterion.code} - ${criterion.name}`);
        }
      }

      if (blocks.length > 0) {
        dynamicMYPObjectives = blocks.join('\n\n');
      }
    }

    const finalMYPObjectives = dynamicMYPObjectives.trim() || topicData.topic_myp_objectives || topicData.topic_objectives || '';

    // 2. Summative Assessment instructions fallback
    let summativeText = topicData.topic_summative_assessment || '';
    if (!summativeText.trim() && assessmentData) {
      const parts = [];
      if (assessmentData.assessment_nama) parts.push(`Task: ${assessmentData.assessment_nama}`);
      if (assessmentData.assessment_instructions) parts.push(htmlToPlainText(assessmentData.assessment_instructions));
      if (assessmentData.assessment_keterangan) parts.push(assessmentData.assessment_keterangan);
      if (assessmentData.assessment_task_specific_description) parts.push(assessmentData.assessment_task_specific_description);
      summativeText = parts.join('\n\n');
    }

    // 3. Connections with Global Context text (Step 3)
    let connGcText = (topicData.topic_connections_global_context || '').trim();
    if (connGcText) {
      connGcText = connGcText.replace(/^Connections with the Global Context:\s*/i, '').trim();
    }
    const connGcCellContent = connGcText 
      ? `Connections with the Global Context:\n\n${connGcText}` 
      : 'Connections with the Global Context:\n\nNot filled yet';

    autoTable(pdf, {
      startY: yPos,
      margin: { left: margin, right: margin },
      head: [],
      body: [
        [
          { content: 'MYP objectives', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          { content: 'Summative assessment', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }, colSpan: 2 },
        ],
        [
          formatEmptyField(finalMYPObjectives, 7),
          formatEmptyField(summativeText, 7),
          connGcCellContent,
        ],
      ],
      didDrawCell: function(data) {
        if (data.section === 'body' && data.row.index === 1 && data.column.index === 0 && dynamicMYPObjectives.trim()) {
          const cell = data.cell;
          const docPdf = data.doc;
          
          docPdf.setFillColor(255, 255, 255);
          docPdf.rect(cell.x + 0.2, cell.y + 0.2, cell.width - 0.4, cell.height - 0.4, 'F');
          
          const blocks = dynamicMYPObjectives.trim().split('\n\n');
          let curY = cell.y + 4.5;
          
          blocks.forEach(block => {
            const lines = block.split('\n');
            const header = lines[0]; // e.g. A - Listening
            const strands = lines.slice(1);
            
            docPdf.setFont(activeFont, 'bold');
            docPdf.setFontSize(9.5);
            docPdf.setTextColor(0, 0, 0);
            docPdf.text(cleanPdfText(header), cell.x + 3, curY);
            curY += 4.5;
            
            docPdf.setFont(activeFont, 'normal');
            strands.forEach(s => {
              const sWrapped = docPdf.splitTextToSize(cleanPdfText(s), cell.width - 6);
              docPdf.text(sWrapped, cell.x + 3, curY);
              curY += (sWrapped.length * 4);
            });
            
            curY += 2;
          });
        }

        if (data.section === 'body' && data.row.index === 1 && data.column.index === 2) {
          const cell = data.cell;
          const docPdf = data.doc;
          
          // White-out interior padding area
          docPdf.setFillColor(255, 255, 255);
          docPdf.rect(cell.x + 0.2, cell.y + 0.2, cell.width - 0.4, cell.height - 0.4, 'F');
          
          let currentY = cell.y + 4.5;
          
          // Draw bold title: "Connections with the Global Context:"
          docPdf.setFont(activeFont, 'bold');
          docPdf.setFontSize(9.5);
          docPdf.setTextColor(0, 0, 0);
          docPdf.text('Connections with the Global Context:', cell.x + 3, currentY);
          currentY += 6;

          // Draw normal body text or bold red notice
          if (connGcText.trim()) {
            docPdf.setFont(activeFont, 'normal');
            docPdf.setFontSize(9.5);
            docPdf.setTextColor(0, 0, 0);
            const lines = docPdf.splitTextToSize(cleanPdfText(connGcText), cell.width - 6);
            docPdf.text(lines, cell.x + 3, currentY);
          } else {
            docPdf.setFont(activeFont, 'bold');
            docPdf.setFontSize(9.5);
            docPdf.setTextColor(220, 38, 38);
            docPdf.text('Not filled yet', cell.x + 3, currentY);
          }
        }
      },
      theme: 'grid',
      styles: { font: activeFont, fontSize: 9.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.25, valign: 'top', textColor: [0, 0, 0] },
      columnStyles: {
        0: { cellWidth: availableWidth * 0.30 },
        1: { cellWidth: availableWidth * 0.35 },
        2: { cellWidth: availableWidth * 0.35 } } });
    yPos = pdf.lastAutoTable.finalY + 5;

    // ATL section
    autoTable(pdf, {
      startY: yPos,
      margin: { left: margin, right: margin },
      head: [],
      body: [
        [{ content: 'Approaches to learning (ATL)', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }}],
        [formatEmptyField(topicData.topic_atl, 5)],
      ],
      theme: 'grid',
      styles: { font: activeFont, fontSize: 9.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.2, valign: 'top', textColor: [0, 0, 0] } });
    yPos = pdf.lastAutoTable.finalY + 5;

    // Unpack JSON stringified weekly plans for Learning process & Reflections
    const unpackedWeeklyPlans = [];
    (weeklyPlans || []).forEach(row => {
      if (row.week_objectives && String(row.week_objectives).trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(row.week_objectives);
          if (Array.isArray(parsed) && parsed.length > 0) {
            parsed.forEach((item, idx) => {
              unpackedWeeklyPlans.push({
                id: row.id,
                topic_id: row.topic_id,
                week_number: row.week_number,
                _sessionIndex: idx,
                week_date: item.week_date !== undefined ? item.week_date : (idx === 0 ? (row.week_date || '') : ''),
                week_objectives: item.week_objectives || '',
                week_activities: item.week_activities || '',
                week_resources: item.week_resources || '',
                week_reflection: item.week_reflection || '',
              });
            });
            return;
          }
        } catch (e) {}
      }
      unpackedWeeklyPlans.push(row);
    });

    const plansByWeek = {};
    if (unpackedWeeklyPlans && unpackedWeeklyPlans.length > 0) {
      unpackedWeeklyPlans.forEach(plan => {
        const wNum = plan.week_number || 1;
        if (!plansByWeek[wNum]) plansByWeek[wNum] = [];
        plansByWeek[wNum].push(plan);
      });
    }

    // Content & Learning process: prioritize live Weekly Planner rows, fallback to legacy topic_learning_process only if no weekly plan rows exist
    const weeklyLearningProcess = formatWeeklyPlansToLearningProcess(weeklyPlans);
    let learningProcessContent = (weeklyPlans && weeklyPlans.length > 0)
      ? weeklyLearningProcess
      : (topicData.topic_learning_process?.trim() || '');
    const learningProcessCell = learningProcessContent.trim()
      ? cleanPdfText(learningProcessContent.trim())
      : formatEmptyField(null, 6);

    const formativeCell = topicData.topic_formative_assessment?.trim()
      ? cleanPdfText(topicData.topic_formative_assessment.trim())
      : formatEmptyField(null, 3);

    const diffCell = topicData.topic_differentiation?.trim()
      ? cleanPdfText(topicData.topic_differentiation.trim())
      : formatEmptyField(null, 3);

    const contentCell = formatEmptyField(topicData.topic_content, 6);

    autoTable(pdf, {
      startY: yPos,
      margin: { left: margin, right: margin },
      head: [],
      body: [
        [
          { content: 'Content', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          { content: 'Learning process', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
        ],
        [
          contentCell,
          learningProcessCell,
        ],
        [
          { content: '', styles: { cellPadding: 0 } },
          { content: 'Formative Assessment', styles: { fontStyle: 'bold', fillColor: [242, 242, 242] } },
        ],
        [
          { content: '', styles: { cellPadding: 0 } },
          formativeCell,
        ],
        [
          { content: '', styles: { cellPadding: 0 } },
          { content: 'Differentiation', styles: { fontStyle: 'bold', fillColor: [242, 242, 242] } },
        ],
        [
          { content: '', styles: { cellPadding: 0 } },
          diffCell,
        ],
      ],
      theme: 'grid',
      styles: { font: activeFont, fontSize: 9.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.2, valign: 'top', textColor: [0, 0, 0] },
      columnStyles: {
        0: { cellWidth: availableWidth * 0.33 },
        1: { cellWidth: availableWidth * 0.67 } },
      didDrawCell: (data) => {
        // In Column 0, seamlessly merge rows below row 1 by erasing internal horizontal dividing lines
        if (data.column.index === 0 && data.section === 'body') {
          const cell = data.cell;
          if (data.row.index >= 2) {
            const isTopEdge = Math.abs(cell.y - data.table.settings.startY) < 0.5 ||
                              Math.abs(cell.y - (data.table.settings.margin?.top || 14.11)) < 0.5;
            if (!isTopEdge) {
              pdf.setFillColor(255, 255, 255);
              pdf.rect(cell.x + 0.2, cell.y - 0.2, cell.width - 0.4, 0.4, 'F');
            }
          }
        }
      }
    });

    yPos = pdf.lastAutoTable.finalY + 5;

    // Resources section
    autoTable(pdf, {
      startY: yPos,
      margin: { left: margin, right: margin },
      head: [],
      body: [
        [{ content: 'Resources', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }}],
        [formatEmptyField(topicData.topic_resources, 5)],
      ],
      theme: 'grid',
      styles: { font: activeFont, fontSize: 9.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.2, valign: 'top', textColor: [0, 0, 0] } });
    yPos = pdf.lastAutoTable.finalY + 5;

    // Reflection section
    pdf.setFontSize(11);
    pdf.setFont(activeFont, 'normal');
    pdf.text('Reflection: Considering the planning, process and impact of the inquiry', margin, yPos);
    yPos += 6;

    // Collect reflections from weekly plans grouped by week & meeting (matching Learning process format)
    let weeklyReflectionsText = '';
    if (plansByWeek && Object.keys(plansByWeek).length > 0) {
      const sortedWNums = Object.keys(plansByWeek).map(Number).sort((a, b) => a - b);
      let refMeetingNum = 1;
      const weekBlocks = [];

      sortedWNums.forEach(wNum => {
        const sessions = plansByWeek[wNum];
        const meetingBlocks = [];

        sessions.forEach(sess => {
          const mNum = refMeetingNum++;
          const refStr = (sess.week_reflection || sess.week_reflection_during || '').trim();
          if (refStr) {
            const dateStr = sess.week_date ? ` (${formatDateDisplay(sess.week_date)})` : '';
            meetingBlocks.push(`Meeting ${mNum}${dateStr}\n${refStr}`);
          }
        });

        if (meetingBlocks.length > 0) {
          weekBlocks.push(`Week ${wNum}\n${meetingBlocks.join('\n\n')}`);
        }
      });

      weeklyReflectionsText = weekBlocks.join('\n\n');
    } else if (unpackedWeeklyPlans && unpackedWeeklyPlans.length > 0) {
      const refBlocks = [];
      unpackedWeeklyPlans.forEach((plan, idx) => {
        const refStr = (plan.week_reflection || plan.week_reflection_during || '').trim();
        if (refStr) {
          const dateStr = plan.week_date ? ` (${formatDateDisplay(plan.week_date)})` : '';
          refBlocks.push(`Week ${plan.week_number || (idx + 1)}\nMeeting ${idx + 1}${dateStr}\n${refStr}`);
        }
      });
      weeklyReflectionsText = refBlocks.join('\n\n');
    }

    const duringTeachingContent = (plansByWeek && Object.keys(plansByWeek).length > 0 && weeklyReflectionsText.trim())
      ? weeklyReflectionsText
      : (topicData.topic_weekly_reflections || topicData.topic_reflection_during || weeklyReflectionsText || '');

    const initialRefPage = pdf.getNumberOfPages();

    autoTable(pdf, {
      startY: yPos,
      margin: { left: margin, right: margin },
      head: [],
      body: [
        [
          { content: 'Prior to teaching the unit', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          { content: 'During teaching', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
          { content: 'After teaching the unit', styles: { fontStyle: 'bold', fillColor: [232, 232, 232] }},
        ],
        [
          formatEmptyField(topicData.topic_reflection_prior, 9),
          formatEmptyField(duringTeachingContent, 'Weekly Plan'),
          formatEmptyField(topicData.topic_reflection_after, 10),
        ],
      ],
      theme: 'grid',
      styles: { font: activeFont, fontSize: 9.5, cellPadding: 3, lineColor: [0, 0, 0], lineWidth: 0.2, valign: 'top', textColor: [0, 0, 0] },
      columnStyles: {
        0: { cellWidth: availableWidth * 0.33 },
        1: { cellWidth: availableWidth * 0.33 },
        2: { cellWidth: availableWidth * 0.34 }
      }
    });

    const totalPagesAfterRef = pdf.getNumberOfPages();
    const refFinalY = pdf.lastAutoTable.finalY;

    if (totalPagesAfterRef > initialRefPage) {
      for (let p = initialRefPage + 1; p <= totalPagesAfterRef; p++) {
        pdf.setPage(p);
        const pageTopY = margin;
        const pageBottomY = (p === totalPagesAfterRef) ? refFinalY : (pdf.internal.pageSize.getHeight() - margin);
        const boxHeight = pageBottomY - pageTopY;

        // Erase any internal lines inside Column 0 & Column 2 on page p
        pdf.setFillColor(255, 255, 255);
        pdf.rect(margin + 0.1, pageTopY + 0.1, availableWidth * 0.33 - 0.2, boxHeight - 0.2, 'F');
        pdf.rect(margin + availableWidth * 0.66 + 0.1, pageTopY + 0.1, availableWidth * 0.34 - 0.2, boxHeight - 0.2, 'F');

        // Draw clean outer borders for Column 0, 1, 2 on page p
        pdf.setLineWidth(0.2);
        pdf.setDrawColor(0, 0, 0);
        pdf.rect(margin, pageTopY, availableWidth * 0.33, boxHeight);
        pdf.rect(margin + availableWidth * 0.33, pageTopY, availableWidth * 0.33, boxHeight);
        pdf.rect(margin + availableWidth * 0.66, pageTopY, availableWidth * 0.34, boxHeight);
      }
    }
    yPos = pdf.lastAutoTable.finalY + 5;

    // Save PDF
    const fileName = `unit-planner-${topicData.topic_nama?.replace(/[^a-z0-9]/gi, '-') || 'topic'}.pdf`;
    pdf.save(fileName);
    
    if (onSuccess) onSuccess();
  } catch (error) {
    console.error('Error generating PDF:', error);
    if (onError) onError(error);
    else alert(`Failed to generate PDF: ${error.message}`);
  }
};

// ─── Assessment PDF (from wizard modal) ──────────────────────────────────────

/**
 * Render criteria rubrics into a jsPDF document.
 * Shared by both wizard-based and card-based PDF generators.
 */
const renderCriteriaRubricsToPdf = (pdf, { selectedCriteriaIds, criteriaList, strandsData, rubricsData, tscMap, margin, availableWidth, startY }) => {
  let yPos = startY;

  pdf.setFontSize(11);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(0, 0, 0);
  pdf.text('SUBJECT CRITERIA AND TASK-SPECIFIC CLARIFICATION', margin, yPos);
  yPos += 6;

  const romanOrder = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
  const getRomanIndex = (label) => {
    const idx = romanOrder.indexOf(label.toLowerCase());
    return idx >= 0 ? idx : 999;
  };

  for (const criterionId of selectedCriteriaIds) {
    const criterion = (criteriaList || []).find(c => c.criterion_id === criterionId);
    if (!criterion) continue;

    const criterionStrands = strandsData.filter(s => s.criterion_id === criterionId);
    if (criterionStrands.length === 0) continue;

    const pageHeight = pdf.internal.pageSize.getHeight();
    if (yPos > pageHeight - 40) {
      pdf.addPage();
      yPos = 25;
    }

    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(0, 0, 0);
    pdf.text(`Criteria ${criterion.code}`, margin, yPos);
    yPos += 6;

    const criterionRubrics = (rubricsData || []).filter(r => 
      criterionStrands.some(s => s.strand_id === r.strand_id)
    );

    const bandGroups = {};
    criterionRubrics.forEach(rubric => {
      const bandKey = `${rubric.max_score}-${rubric.min_score}`;
      if (!bandGroups[bandKey]) {
        bandGroups[bandKey] = {
          band_label: rubric.band_label || bandKey,
          max_score: rubric.max_score,
          min_score: rubric.min_score,
          rubricsData: []
        };
      }
      const strand = criterionStrands.find(s => s.strand_id === rubric.strand_id);
      if (strand) {
        bandGroups[bandKey].rubricsData.push({
          label: strand.label || '',
          description: rubric.description || ''
        });
      }
    });

    const sortedBands = Object.values(bandGroups).sort((a, b) => b.max_score - a.max_score);
    sortedBands.forEach(band => {
      band.rubricsData.sort((a, b) => getRomanIndex(a.label) - getRomanIndex(b.label));
    });

    if (sortedBands.length > 0) {
      const tableHead = [['', 'SUBJECT CRITERIA', 'TASK-SPECIFIC CLARIFICATION']];

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      const colWidth = (availableWidth - 12) / 2;
      const innerWidth = colWidth - 4;
      const spaceWidth = Math.max(0.1, pdf.getTextWidth(' '));
      const labelColWidth = pdf.getTextWidth('viii. ');
      
      const buildHangingContent = (pairs) => {
        if (!pairs || pairs.length === 0) return '';
        const lines = ['The student:'];
        for (const p of pairs) {
          const cleanText = (p?.text ?? '').toString().trim();
          if (!cleanText) continue;
          const cleanLabel = (p?.label ?? '').toString().trim();
          const labelToken = cleanLabel ? `${cleanLabel}.` : '';
          const maxDescWidth = Math.max(12, innerWidth - labelColWidth);
          const wrapped = pdf.splitTextToSize(cleanText, maxDescWidth);
          if (!wrapped || wrapped.length === 0) continue;

          const labelWidth = labelToken ? pdf.getTextWidth(labelToken) : 0;
          const padWidth = labelToken ? Math.max(0, labelColWidth - labelWidth) : 0;
          const padSpacesCount = labelToken ? Math.max(1, Math.ceil(padWidth / spaceWidth)) : 0;
          const prefix = labelToken ? `${labelToken}${' '.repeat(padSpacesCount)}` : '';
          const indentSpacesCount = Math.max(0, Math.ceil(labelColWidth / spaceWidth));
          const indent = indentSpacesCount > 0 ? ' '.repeat(indentSpacesCount) : '';

          lines.push(`${prefix}${wrapped[0]}`.trimEnd());
          for (let i = 1; i < wrapped.length; i++) {
            lines.push(`${indent}${wrapped[i]}`.trimEnd());
          }
        }
        return lines.length > 1 ? lines.join('\n') : '';
      };
      
      const tableBody = sortedBands.map(band => {
        const subjectPairs = (band.rubricsData || []).map(r => ({
          label: r.label,
          text: r.description }));
        const subjectContent = buildHangingContent(subjectPairs);
        
        const tscPairs = (band.rubricsData || []).map(r => {
          const tscKey = `${criterionId}_${band.band_label}_${r.label}`;
          const tsc = (tscMap || {})?.[tscKey] || (criterion.code ? (tscMap || {})?.[`${criterion.code}_general_${r.label}`] : '') || '';
          return tsc ? { label: r.label, text: tsc } : null;
        }).filter(Boolean);
        const tscContent = tscPairs.length > 0 ? buildHangingContent(tscPairs) : '';
        
        return [band.band_label, subjectContent, tscContent];
      });

      autoTable(pdf, {
        startY: yPos,
        margin: { left: margin, right: margin },
        head: tableHead,
        body: tableBody,
        theme: 'grid',
        styles: { 
          fontSize: 8, 
          cellPadding: 2, 
          valign: 'top', 
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.2 },
        headStyles: {
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          halign: 'center' },
        columnStyles: {
          0: { cellWidth: 12, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: (availableWidth - 12) / 2 },
          2: { cellWidth: (availableWidth - 12) / 2 } } });
      yPos = pdf.lastAutoTable.finalY + 8;
    }
  }

  return yPos;
};

/**
 * Render assessment header + task overview into a jsPDF document.
 * Shared by wizard-based and card-based PDF generators.
 */
const renderAssessmentHeaderToPdf = (pdf, { assessmentName, subjectName, kelasName, teacherName, unitNumber, selectedCriteriaNames, proficiencyLevel, topicData, assessmentData, margin, availableWidth }) => {
  const pageWidth = pdf.internal.pageSize.getWidth();
  let yPos = 15;

  // Header
  pdf.setFontSize(14);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(0, 0, 0);
  pdf.text('ASSESSMENT', margin, yPos);
  yPos += 8;

  // Info section
  pdf.setFontSize(9);
  const leftCol = margin;
  const midCol = margin + 90;
  const lineHeight = 6;
  
  pdf.setFont('helvetica', 'bold');
  pdf.text('Name', leftCol, yPos);
  pdf.setFont('helvetica', 'normal');
  pdf.text('', leftCol + 25, yPos);
  
  pdf.setFont('helvetica', 'bold');
  pdf.text('Subject', midCol, yPos);
  pdf.setFont('helvetica', 'normal');
  pdf.text(subjectName, midCol + 25, yPos);
  yPos += lineHeight;
  
  pdf.setFont('helvetica', 'bold');
  pdf.text('Class', leftCol, yPos);
  pdf.setFont('helvetica', 'normal');
  pdf.text(kelasName, leftCol + 25, yPos);
  
  pdf.setFont('helvetica', 'bold');
  pdf.text('Unit', midCol, yPos);
  pdf.setFont('helvetica', 'normal');
  pdf.text(unitNumber, midCol + 25, yPos);
  yPos += lineHeight;
  
  pdf.setFont('helvetica', 'bold');
  pdf.text('Day/Date', leftCol, yPos);
  pdf.setFont('helvetica', 'normal');
  pdf.text('', leftCol + 25, yPos);
  
  pdf.setFont('helvetica', 'bold');
  pdf.text('Teacher', midCol, yPos);
  pdf.setFont('helvetica', 'normal');
  pdf.text(teacherName, midCol + 25, yPos);
  
  // Logo and RESULT box
  const resultBoxX = pageWidth - margin - 30;
  const logoY = yPos - 20;
  const resultBoxWidth = 30;
  const resultBoxHeight = 18;
  const borderRadius = 3;
  
  try {
    const logoImg = new Image();
    logoImg.src = '/images/login-logo.png';
    pdf.addImage(logoImg, 'PNG', resultBoxX + 2, logoY, resultBoxWidth - 4, 15);
  } catch (e) {
    console.warn('Could not load logo image:', e);
  }
  
  const resultBoxY = logoY + 17;
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(resultBoxX, resultBoxY, resultBoxWidth, resultBoxHeight, borderRadius, borderRadius, 'S');
  
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(0, 0, 0);
  pdf.text('RESULT', resultBoxX + resultBoxWidth/2, resultBoxY + resultBoxHeight + 5, { align: 'center' });
  
  yPos += 25;

  // Assessment Title
  pdf.setFontSize(14);
  pdf.setFont('helvetica', 'bold');
  pdf.text(assessmentName.toUpperCase(), pageWidth / 2, yPos, { align: 'center' });
  yPos += 12;

  // TASK OVERVIEW
  pdf.setFontSize(10);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(0, 0, 0);
  pdf.text('TASK OVERVIEW', margin, yPos + 3);
  yPos += 8;

  const taskOverviewData = [
    ['Criterion', selectedCriteriaNames || 'N/A'],
    ['Proficiency Level', proficiencyLevel],
    ['Key Concept', topicData.topic_key_concept || 'N/A'],
    ['Related Concepts', topicData.topic_related_concept || 'N/A'],
    ['Conceptual Understanding', assessmentData.assessment_conceptual_understanding || assessmentData.conceptual_understanding || 'N/A'],
    ['Global Context Exploration', (topicData.topic_global_context || 'N/A') + (topicData.topic_gc_exploration ? ' — Explorations: ' + topicData.topic_gc_exploration : '')],
    ['Statement of Inquiry', topicData.topic_statement || 'N/A'],
    ['Task Specific Description', assessmentData.assessment_task_specific_description || assessmentData.task_specific_description || 'N/A'],
  ];

  autoTable(pdf, {
    startY: yPos,
    margin: { left: margin, right: margin },
    head: [],
    body: taskOverviewData.map(row => [
      { content: row[0], styles: { fontStyle: 'bold', cellWidth: 50 }},
      { content: `: ${row[1]}`, styles: { cellWidth: availableWidth - 50 }},
    ]),
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 4, lineColor: [200, 200, 200], lineWidth: 0.1, valign: 'top', textColor: [0, 0, 0] },
    columnStyles: {
      0: { cellWidth: 50 },
      1: { cellWidth: availableWidth - 50 } } });
  
  return pdf.lastAutoTable.finalY + 8;
};

/**
 * Render instructions page into a jsPDF document.
 */
const renderInstructionsToPdf = (pdf, { instructions, margin }) => {
  let yPos = 25;

  pdf.setFontSize(11);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(0, 0, 0);
  pdf.text('INSTRUCTIONS:', margin, yPos);
  yPos += 8;

  const instructionText = instructions || '';
  if (!instructionText.trim() || isHtmlEmpty(instructionText)) return yPos;

  const isHtml = isHtmlContent(instructionText);
  const instructionItems = [];

  if (isHtml && typeof window !== 'undefined' && typeof window.DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(instructionText, 'text/html');

      const processNode = (node) => {
        if (node.nodeType === 1) { // ELEMENT_NODE
          const tag = node.tagName.toLowerCase();
          if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
            const text = node.textContent?.trim();
            if (text) {
              instructionItems.push({
                prefix: '',
                text: text,
                isBold: true,
                isHeading: true,
              });
            }
          } else if (tag === 'ul') {
            const lis = node.querySelectorAll(':scope > li');
            lis.forEach((li) => {
              const text = li.textContent?.trim();
              if (text) {
                const indentAttr = parseInt(li.getAttribute?.('data-indent'), 10) || 0;
                const marginMatch = (li.style?.marginLeft || '').match(/(\d+)px/);
                const indentLevel = indentAttr || (marginMatch ? Math.round(parseInt(marginMatch[1], 10) / 24) : 0);

                instructionItems.push({
                  prefix: '•',
                  text: text,
                  isBold: false,
                  isHeading: false,
                  indent: indentLevel,
                });
              }
            });
          } else if (tag === 'ol') {
            const startVal = parseInt(node.getAttribute('start'), 10) || 1;
            const lis = node.querySelectorAll(':scope > li');
            lis.forEach((li, idx) => {
              const text = li.textContent?.trim();
              if (text) {
                const indentAttr = parseInt(li.getAttribute?.('data-indent'), 10) || 0;
                const marginMatch = (li.style?.marginLeft || '').match(/(\d+)px/);
                const indentLevel = indentAttr || (marginMatch ? Math.round(parseInt(marginMatch[1], 10) / 24) : 0);

                instructionItems.push({
                  prefix: `${startVal + idx}.`,
                  text: text,
                  isBold: false,
                  isHeading: false,
                  indent: indentLevel,
                });
              }
            });
          } else if (tag === 'table') {
            const tableHead = [];
            const tableBody = [];
            node.querySelectorAll('tr').forEach((tr) => {
              const ths = tr.querySelectorAll('th');
              if (ths.length > 0) {
                const headerRow = [];
                ths.forEach(th => headerRow.push(th.textContent?.trim() || ''));
                tableHead.push(headerRow);
              } else {
                const tds = tr.querySelectorAll('td');
                const dataRow = [];
                tds.forEach(td => dataRow.push(td.textContent?.trim() || ''));
                if (dataRow.length > 0) tableBody.push(dataRow);
              }
            });
            if (tableHead.length > 0 || tableBody.length > 0) {
              instructionItems.push({
                isTable: true,
                head: tableHead,
                body: tableBody,
              });
            }
          } else if (tag === 'p' || tag === 'div') {
            const text = node.textContent?.trim();
            if (text) {
              const hasStrongOnly = node.children.length === 1 && 
                (node.children[0].tagName === 'STRONG' || node.children[0].tagName === 'B');

              const indentAttr = parseInt(node.getAttribute?.('data-indent'), 10) || 0;
              const marginMatch = (node.style?.marginLeft || '').match(/(\d+)px/);
              const indentLevel = indentAttr || (marginMatch ? Math.round(parseInt(marginMatch[1], 10) / 24) : 0);

              const numMatch = text.match(/^(\d+[.)])\s*(.*)$/);
              if (numMatch) {
                instructionItems.push({
                  prefix: numMatch[1],
                  text: numMatch[2],
                  isBold: hasStrongOnly,
                  isHeading: false,
                  indent: indentLevel,
                });
              } else if (text.startsWith('•') || text.startsWith('-')) {
                instructionItems.push({
                  prefix: '•',
                  text: text.replace(/^[•\-]\s*/, ''),
                  isBold: hasStrongOnly,
                  isHeading: false,
                  indent: indentLevel,
                });
              } else {
                instructionItems.push({
                  prefix: '',
                  text: text,
                  isBold: hasStrongOnly,
                  isHeading: false,
                  indent: indentLevel,
                });
              }
            }
          } else {
            node.childNodes.forEach(processNode);
          }
        }
      };

      doc.body.childNodes.forEach(processNode);
    } catch (err) {
      console.warn('Could not parse HTML instructions for PDF, using fallback:', err);
    }
  }

  // Fallback for legacy plain text or if parsing produced no items
  if (instructionItems.length === 0) {
    const plainText = isHtml ? htmlToPlainText(instructionText) : instructionText;
    const regex = /(\d+\.\s*)/g;
    const parts = plainText.split(regex).filter(p => p.trim());

    for (let i = 0; i < parts.length; i++) {
      if (/^\d+\.\s*$/.test(parts[i]) && parts[i + 1]) {
        instructionItems.push({ prefix: parts[i].trim(), text: parts[i + 1].trim(), isBold: false, isHeading: false });
        i++;
      } else if (!/^\d+\.\s*$/.test(parts[i])) {
        instructionItems.push({ prefix: '', text: parts[i].trim(), isBold: false, isHeading: false });
      }
    }
  }

  let currentY = yPos;
  let textItemsBuffer = [];

  const flushTextBuffer = () => {
    if (textItemsBuffer.length === 0) return;
    autoTable(pdf, {
      startY: currentY,
      margin: { left: margin, right: margin },
      head: [],
      body: textItemsBuffer.map(item => [
        { 
          content: item.prefix || '', 
          styles: { 
            fontStyle: 'bold', 
            cellWidth: 8,
            fontSize: item.isHeading ? 10 : 9,
            cellPadding: { 
              top: item.isHeading ? 4 : 2, 
              bottom: 2, 
              left: 1 + (item.prefix ? (item.indent ? item.indent * 4 : 0) : 0), 
              right: 1 
            },
          }
        },
        { 
          content: item.text, 
          styles: { 
            fontStyle: item.isBold || item.isHeading ? 'bold' : 'normal',
            fontSize: item.isHeading ? 10 : 9,
            cellWidth: 'auto',
            cellPadding: { 
              top: item.isHeading ? 4 : 2, 
              bottom: 2, 
              left: 1 + (!item.prefix ? (item.indent ? item.indent * 4 : 0) : 0), 
              right: 1 
            },
          }
        },
      ]),
      theme: 'plain',
      styles: { 
        fontSize: 9, 
        cellPadding: { top: 2, bottom: 2, left: 1, right: 1 }, 
        valign: 'top', 
        textColor: [0, 0, 0],
        lineWidth: 0 
      },
      columnStyles: {
        0: { cellWidth: 8 },
        1: { cellWidth: 'auto' } 
      } 
    });
    currentY = pdf.lastAutoTable.finalY + 4;
    textItemsBuffer = [];
  };

  for (const item of instructionItems) {
    if (item.isTable) {
      flushTextBuffer();
      autoTable(pdf, {
        startY: currentY,
        margin: { left: margin, right: margin },
        head: item.head,
        body: item.body,
        theme: 'grid',
        styles: {
          fontSize: 8.5,
          cellPadding: 3,
          textColor: [0, 0, 0],
          lineColor: [200, 200, 200],
          lineWidth: 0.5,
        },
        headStyles: {
          fillColor: [240, 240, 240],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
        },
      });
      currentY = pdf.lastAutoTable.finalY + 6;
    } else {
      textItemsBuffer.push(item);
    }
  }
  flushTextBuffer();

  return currentY + 4;
};

/**
 * Add page numbers to all pages
 */
const addPageNumbers = (pdf, margin) => {
  const totalPages = pdf.internal.getNumberOfPages();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);
    pdf.setFontSize(9);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(128, 128, 128);
    pdf.text(`${i}`, pageWidth - margin, pageHeight - 10, { align: 'right' });
  }
};

/**
 * Fetch teacher name from user ID.
 */
const fetchTeacherName = async (userId) => {
  if (!userId) return 'N/A';
  const { data, error } = await supabase
    .from("users")
    .select("user_nama_depan, user_nama_belakang")
    .eq("user_id", userId)
    .single();
  if (error || !data) return 'N/A';
  return `${data.user_nama_depan || ''} ${data.user_nama_belakang || ''}`.trim() || 'N/A';
};

/**
 * Resolve teacher name for a topic according to Unit Planner rules:
 * Priority 1: detail_kelas.teacher_user_id (Real Teacher teaching this specific class & subject)
 * Priority 2: subject.subject_user_id (Subject Coordinator / Default Teacher)
 * Priority 3 (Fallback): currentUserId (if no teacher assigned in detail_kelas or subject)
 */
export const resolveTeacherNameForTopic = async (topic, currentUserId = null) => {
  if (!topic) {
    if (currentUserId) return await fetchTeacherName(currentUserId);
    return 'N/A';
  }

  let subjectId = topic.topic_subject_id;
  let kelasId = topic.topic_kelas_id;

  if ((!subjectId || !kelasId) && topic.topic_id) {
    try {
      const { data: tData } = await supabase
        .from('topic')
        .select('topic_subject_id, topic_kelas_id')
        .eq('topic_id', topic.topic_id)
        .maybeSingle();
      if (tData) {
        subjectId = subjectId || tData.topic_subject_id;
        kelasId = kelasId || tData.topic_kelas_id;
      }
    } catch (err) {
      console.warn('Could not fetch topic subject/kelas for teacher lookup:', err);
    }
  }

  try {
    let resolved = '';

    // Priority 1: detail_kelas (Specific teacher for this class & subject)
    if (subjectId && kelasId) {
      const { data: dkData } = await supabase
        .from('detail_kelas')
        .select('teacher_user_id, users:teacher_user_id(user_nama_depan, user_nama_belakang)')
        .eq('detail_kelas_subject_id', subjectId)
        .eq('detail_kelas_kelas_id', kelasId)
        .maybeSingle();

      if (dkData?.users) {
        resolved = `${dkData.users.user_nama_depan || ''} ${dkData.users.user_nama_belakang || ''}`.trim();
      } else if (dkData?.teacher_user_id) {
        resolved = await fetchTeacherName(dkData.teacher_user_id);
      }
    }

    // Priority 2: subject.subject_user_id (Subject Coordinator / Default Teacher)
    if (!resolved || resolved === 'N/A') {
      if (subjectId) {
        const { data: subjData } = await supabase
          .from('subject')
          .select('subject_user_id, users:subject_user_id(user_nama_depan, user_nama_belakang)')
          .eq('subject_id', subjectId)
          .maybeSingle();

        if (subjData?.users) {
          resolved = `${subjData.users.user_nama_depan || ''} ${subjData.users.user_nama_belakang || ''}`.trim();
        } else if (subjData?.subject_user_id) {
          resolved = await fetchTeacherName(subjData.subject_user_id);
        }
      }
    }

    if (resolved && resolved !== 'N/A') {
      return resolved;
    }

    // Priority 3 (Fallback): currentUserId
    if (currentUserId) {
      const fallbackName = await fetchTeacherName(currentUserId);
      if (fallbackName && fallbackName !== 'N/A') return fallbackName;
    }
  } catch (err) {
    console.error('Error resolving teacher name for topic:', err);
  }

  return 'N/A';
};

/**
 * Fetch strands+rubrics for selected criteria and year level.
 */
const fetchStrandsAndRubrics = async (selectedCriteriaIds, yearLevel) => {
  if (!selectedCriteriaIds || selectedCriteriaIds.length === 0) {
    return { strandsData: [], rubricsData: [] };
  }

  const { data: rawStrandsData } = await supabase
    .from('strands')
    .select('*')
    .in('criterion_id', selectedCriteriaIds)
    .order('label');

  const strandsData = resolveStrandsForCriteria(rawStrandsData || [], selectedCriteriaIds, yearLevel);
  const strandIds = strandsData.map(s => s.strand_id);
  let rubricsData = [];
  if (strandIds.length > 0) {
    const { data } = await supabase
      .from('rubrics')
      .select('*')
      .in('strand_id', strandIds)
      .order('max_score', { ascending: false });
    rubricsData = data || [];
  }

  return { strandsData, rubricsData };
};

// ─── Assessment PDF from Wizard ──────────────────────────────────────────────

/**
 * Generate Assessment PDF from the wizard modal.
 * @param {Object} deps - { selectedTopic, wizardAssessment, wizardCriteria, subjectMap, kelasNameMap, currentUserId, onSuccess, onError }
 */
export const generateAssessmentPDFFromWizard = async ({ selectedTopic, wizardAssessment, wizardCriteria, subjectMap, kelasNameMap, currentUserId, teacherName: providedTeacherName, onSuccess, onError }) => {
  try {
    const topicData = selectedTopic;
    if (!topicData || !wizardAssessment.assessment_nama) {
      alert('Please complete assessment name first');
      return;
    }

    const subjectName = subjectMap.get(topicData.topic_subject_id) || 'N/A';
    const kelasName = kelasNameMap.get(topicData.topic_kelas_id) || 'N/A';
    const teacherName = (providedTeacherName && providedTeacherName !== '–' && providedTeacherName !== 'N/A')
      ? providedTeacherName
      : await resolveTeacherNameForTopic(topicData, currentUserId);

    const selectedCriteriaNames = wizardCriteria
      .filter(c => wizardAssessment.selected_criteria.includes(c.criterion_id))
      .map(c => c.code)
      .join('/');

    const proficiencyLevel = topicData.topic_year ? `Phase ${topicData.topic_year}` : 'N/A';

    // Try server-side HTML->PDF first
    try {
      const selectedCriteriaIds = wizardAssessment.selected_criteria || [];
      const yearLevel = topicData.topic_year || 1;
      const { strandsData, rubricsData } = await fetchStrandsAndRubrics(selectedCriteriaIds, yearLevel);

      const criteriaSections = buildAssessmentCriteriaForPdf({
        selectedCriteriaIds,
        criteriaList: wizardCriteria || [],
        strandsData,
        rubricsData,
        tscMap: wizardAssessment.assessment_tsc || {} });

      const unitName = topicData.topic_urutan
        ? `Unit ${topicData.topic_urutan}`
        : (topicData.topic_nama || 'N/A');

      const payload = {
        meta: {
          subjectName,
          kelasName,
          unitName,
          assessmentTitle: wizardAssessment.assessment_nama || '',
          teacherName,
          criteriaCodes: selectedCriteriaNames,
          proficiencyLevel,
          keyConcept: topicData.topic_key_concept || 'N/A',
          relatedConcepts: topicData.topic_related_concept || 'N/A',
          conceptualUnderstanding: wizardAssessment.assessment_conceptual_understanding || 'N/A',
          globalContext: topicData.topic_global_context || 'N/A',
          gcExploration: topicData.topic_gc_exploration || '',
          statementOfInquiry: topicData.topic_statement || 'N/A',
          taskSpecificDescription: wizardAssessment.assessment_task_specific_description || 'N/A',
          instructions: wizardAssessment.assessment_instructions || '' },
        criteria: criteriaSections };

      await openAssessmentHtml(payload);
      if (onSuccess) onSuccess();
      return;
    } catch (serverErr) {
      console.warn('Server-side assessment PDF failed, falling back to jsPDF:', serverErr);
    }

    // Fallback: jsPDF
    const pdf = new jsPDF('portrait', 'mm', 'a4');
    const pageWidth = pdf.internal.pageSize.getWidth();
    const margin = 14;
    const availableWidth = pageWidth - (margin * 2);
    const unitNumber = topicData.topic_urutan ? topicData.topic_urutan.toString() : '-';

    let yPos = renderAssessmentHeaderToPdf(pdf, {
      assessmentName: wizardAssessment.assessment_nama,
      subjectName, kelasName, teacherName, unitNumber,
      selectedCriteriaNames, proficiencyLevel,
      topicData,
      assessmentData: wizardAssessment,
      margin, availableWidth
    });

    // Instructions on page 2
    if (wizardAssessment.assessment_instructions) {
      pdf.addPage();
      yPos = renderInstructionsToPdf(pdf, { instructions: wizardAssessment.assessment_instructions, margin });
    }

    // Criteria rubrics
    const selectedCriteriaIds = wizardAssessment.selected_criteria || [];
    if (selectedCriteriaIds.length > 0) {
      const { strandsData, rubricsData } = await fetchStrandsAndRubrics(selectedCriteriaIds, topicData.topic_year || 1);
      if (strandsData.length > 0) {
        yPos = renderCriteriaRubricsToPdf(pdf, {
          selectedCriteriaIds,
          criteriaList: wizardCriteria,
          strandsData, rubricsData,
          tscMap: wizardAssessment.assessment_tsc || {},
          margin, availableWidth, startY: yPos
        });
      }
    }

    addPageNumbers(pdf, margin);

    const fileName = `assessment-${wizardAssessment.assessment_nama?.replace(/[^a-z0-9]/gi, '-') || 'assessment'}.pdf`;
    pdf.save(fileName);
    
    if (onSuccess) onSuccess();
  } catch (error) {
    console.error('Error generating Assessment PDF:', error);
    if (onError) onError(error);
    else alert(`Failed to generate Assessment PDF: ${error.message}`);
  }
};

// ─── Assessment Word from Wizard ─────────────────────────────────────────────

/**
 * Export Assessment to Word from the wizard modal.
 * @param {Object} deps - { selectedTopic, wizardAssessment, wizardCriteria, subjectMap, kelasNameMap, currentUserId, onSuccess, onError }
 */
export const exportAssessmentWordFromWizard = async ({ selectedTopic, wizardAssessment, wizardCriteria, subjectMap, kelasNameMap, currentUserId, teacherName: providedTeacherName, onSuccess, onError }) => {
  try {
    const topicData = selectedTopic;
    if (!topicData || !wizardAssessment.assessment_nama) {
      alert('Please complete assessment name first');
      return;
    }

    const subjectName = subjectMap.get(topicData.topic_subject_id) || 'N/A';
    const kelasName = kelasNameMap.get(topicData.topic_kelas_id) || 'N/A';
    const teacherName = (providedTeacherName && providedTeacherName !== '–' && providedTeacherName !== 'N/A')
      ? providedTeacherName
      : await resolveTeacherNameForTopic(topicData, currentUserId);

    const selectedCriteriaNames = wizardCriteria
      .filter(c => wizardAssessment.selected_criteria.includes(c.criterion_id))
      .map(c => c.code)
      .join('/');

    const proficiencyLevel = topicData.topic_year ? `Phase ${topicData.topic_year}` : 'N/A';

    const selectedCriteriaIds = wizardAssessment.selected_criteria || [];
    const yearLevel = topicData.topic_year || 1;
    const { strandsData, rubricsData } = await fetchStrandsAndRubrics(selectedCriteriaIds, yearLevel);

    const criteriaSections = buildAssessmentCriteriaForPdf({
      selectedCriteriaIds,
      criteriaList: wizardCriteria || [],
      strandsData,
      rubricsData,
      tscMap: wizardAssessment.assessment_tsc || {} });

    const unitName = topicData.topic_urutan
      ? `Unit ${topicData.topic_urutan}`
      : (topicData.topic_nama || 'N/A');

    const payload = {
      meta: {
        subjectName, kelasName, unitName,
        assessmentTitle: wizardAssessment.assessment_nama || '',
        teacherName,
        criteriaCodes: selectedCriteriaNames,
        proficiencyLevel,
        keyConcept: topicData.topic_key_concept || 'N/A',
        relatedConcepts: topicData.topic_related_concept || 'N/A',
        conceptualUnderstanding: wizardAssessment.assessment_conceptual_understanding || 'N/A',
        globalContext: topicData.topic_global_context || 'N/A',
        gcExploration: topicData.topic_gc_exploration || '',
        statementOfInquiry: topicData.topic_statement || 'N/A',
        taskSpecificDescription: wizardAssessment.assessment_task_specific_description || 'N/A',
        instructions: wizardAssessment.assessment_instructions || '' },
      criteria: criteriaSections };

    const fileName = `assessment-${wizardAssessment.assessment_nama?.replace(/[^a-z0-9]/gi, '-') || 'assessment'}.docx`;
    await downloadAssessmentDocx(payload, fileName);

    if (onSuccess) onSuccess();
  } catch (error) {
    console.error('Error exporting Assessment to Word:', error);
    if (onError) onError(error);
    else alert(`Failed to export Assessment to Word: ${error.message}`);
  }
};

// ─── Assessment PDF from Card ────────────────────────────────────────────────

/**
 * Generate Assessment PDF from a topic card (fetches data from database).
 * @param {Object} topic - The topic object
 * @param {Object} deps - { subjectMap, kelasNameMap, currentUserId, onSuccess, onError }
 */
export const generateAssessmentPDFFromCard = async (topic, { subjectMap, kelasNameMap, currentUserId, teacherName: providedTeacherName, onSuccess, onError }) => {
  try {
    // Fetch assessment data
    const { data: assessmentData, error: assessmentErr } = await supabase
      .from('assessment')
      .select(`
        assessment_id,
        assessment_nama,
        assessment_keterangan,
        assessment_semester,
        assessment_conceptual_understanding,
        assessment_task_specific_description,
        assessment_instructions,
        assessment_tsc,
        assessment_criteria (criterion_id)
      `)
      .eq('assessment_topic_id', topic.topic_id)
      .single();
    
    if (assessmentErr || !assessmentData) {
      alert('No assessment found for this unit. Please create an assessment first.');
      return;
    }

    const subjectName = subjectMap.get(topic.topic_subject_id) || 'N/A';
    const kelasName = kelasNameMap.get(topic.topic_kelas_id) || 'N/A';
    const teacherName = (providedTeacherName && providedTeacherName !== '–' && providedTeacherName !== 'N/A')
      ? providedTeacherName
      : await resolveTeacherNameForTopic(topic, currentUserId);

    // Get criteria
    const { data: criteriaData } = await supabase
      .from('criteria')
      .select('criterion_id, code, name')
      .eq('subject_id', topic.topic_subject_id)
      .order('code');
    
    const criteriaIds = assessmentData.assessment_criteria?.map(ac => ac.criterion_id) || [];
    const selectedCriteriaNames = (criteriaData || [])
      .filter(c => criteriaIds.includes(c.criterion_id))
      .map(c => c.code)
      .join('/');

    const proficiencyLevel = topic.topic_year ? `Phase ${topic.topic_year}` : 'N/A';

    // Try server-side HTML->PDF first
    try {
      const { strandsData, rubricsData } = await fetchStrandsAndRubrics(criteriaIds, topic.topic_year || 1);

      const criteriaSections = buildAssessmentCriteriaForPdf({
        selectedCriteriaIds: criteriaIds,
        criteriaList: criteriaData || [],
        strandsData,
        rubricsData,
        tscMap: assessmentData.assessment_tsc || {} });

      const unitName = topic.topic_urutan
        ? `Unit ${topic.topic_urutan}`
        : (topic.topic_nama || 'N/A');

      const payload = {
        meta: {
          subjectName, kelasName, unitName,
          assessmentTitle: assessmentData.assessment_nama || '',
          teacherName,
          criteriaCodes: selectedCriteriaNames,
          proficiencyLevel,
          keyConcept: topic.topic_key_concept || 'N/A',
          relatedConcepts: topic.topic_related_concept || 'N/A',
          conceptualUnderstanding: assessmentData.assessment_conceptual_understanding || 'N/A',
          globalContext: topic.topic_global_context || 'N/A',
          gcExploration: topic.topic_gc_exploration || '',
          statementOfInquiry: topic.topic_statement || 'N/A',
          taskSpecificDescription: assessmentData.assessment_task_specific_description || 'N/A',
          instructions: assessmentData.assessment_instructions || '' },
        criteria: criteriaSections };

      await openAssessmentHtml(payload);
      if (onSuccess) onSuccess();
      return;
    } catch (serverErr) {
      console.warn('Server-side assessment PDF failed, falling back to jsPDF:', serverErr);
    }

    // Fallback: jsPDF
    const pdf = new jsPDF('portrait', 'mm', 'a4');
    const pageWidth = pdf.internal.pageSize.getWidth();
    const margin = 20;
    const availableWidth = pageWidth - (margin * 2);
    const unitNumber = topic.topic_urutan ? topic.topic_urutan.toString() : '-';

    let yPos = renderAssessmentHeaderToPdf(pdf, {
      assessmentName: assessmentData.assessment_nama,
      subjectName, kelasName, teacherName, unitNumber,
      selectedCriteriaNames, proficiencyLevel,
      topicData: topic,
      assessmentData,
      margin, availableWidth
    });

    // Instructions on page 2
    if (assessmentData.assessment_instructions) {
      pdf.addPage();
      yPos = renderInstructionsToPdf(pdf, { instructions: assessmentData.assessment_instructions, margin });
    }

    // Criteria rubrics
    if (criteriaIds.length > 0) {
      const { data: criteriaDetails } = await supabase
        .from('criteria')
        .select('criterion_id, code, name')
        .in('criterion_id', criteriaIds);

      const { strandsData, rubricsData } = await fetchStrandsAndRubrics(criteriaIds, topic.topic_year || 1);

      if (strandsData.length > 0) {
        yPos = renderCriteriaRubricsToPdf(pdf, {
          selectedCriteriaIds: criteriaIds,
          criteriaList: criteriaDetails || [],
          strandsData, rubricsData,
          tscMap: assessmentData.assessment_tsc || {},
          margin, availableWidth, startY: yPos
        });
      }
    }

    addPageNumbers(pdf, margin);

    const fileName = `assessment-${assessmentData.assessment_nama?.replace(/[^a-z0-9]/gi, '-') || 'assessment'}.pdf`;
    pdf.save(fileName);
    
    if (onSuccess) onSuccess();
  } catch (error) {
    console.error('Error generating Assessment PDF:', error);
    if (onError) onError(error);
    else alert(`Failed to generate Assessment PDF: ${error.message}`);
  }
};

// ─── Assessment Word from Card ───────────────────────────────────────────────

/**
 * Export assessment to Word from a topic card.
 * @param {Object} topic - The topic object
 * @param {Object} deps - { subjectMap, kelasNameMap, currentUserId, onSuccess, onError }
 */
export const exportAssessmentWordFromCard = async (topic, { subjectMap, kelasNameMap, currentUserId, teacherName: providedTeacherName, onSuccess, onError }) => {
  try {
    const { data: assessmentData, error: assessmentErr } = await supabase
      .from('assessment')
      .select(`
        assessment_id,
        assessment_nama,
        assessment_keterangan,
        assessment_semester,
        assessment_conceptual_understanding,
        assessment_task_specific_description,
        assessment_instructions,
        assessment_tsc,
        assessment_criteria (criterion_id)
      `)
      .eq('assessment_topic_id', topic.topic_id)
      .single();
    
    if (assessmentErr || !assessmentData) {
      alert('No assessment found for this unit. Please create an assessment first.');
      return;
    }

    const subjectName = subjectMap.get(topic.topic_subject_id) || 'N/A';
    const kelasName = kelasNameMap.get(topic.topic_kelas_id) || 'N/A';
    const teacherName = (providedTeacherName && providedTeacherName !== '–' && providedTeacherName !== 'N/A')
      ? providedTeacherName
      : await resolveTeacherNameForTopic(topic, currentUserId);

    const { data: criteriaData } = await supabase
      .from('criteria')
      .select('criterion_id, code, name')
      .eq('subject_id', topic.topic_subject_id)
      .order('code');
    
    const criteriaIds = assessmentData.assessment_criteria?.map(ac => ac.criterion_id) || [];
    const selectedCriteriaNames = (criteriaData || [])
      .filter(c => criteriaIds.includes(c.criterion_id))
      .map(c => c.code)
      .join('/');

    const proficiencyLevel = topic.topic_year ? `Phase ${topic.topic_year}` : 'N/A';

    const { strandsData, rubricsData } = await fetchStrandsAndRubrics(criteriaIds, topic.topic_year || 1);

    const criteriaStructure = buildAssessmentCriteriaForPdf({
      selectedCriteriaIds: criteriaIds,
      criteriaList: criteriaData || [],
      strandsData,
      rubricsData,
      tscMap: assessmentData.assessment_tsc || {}
    });

    const payload = {
      meta: {
        subjectName, kelasName,
        unitName: topic.topic_urutan ? topic.topic_urutan.toString() : '-',
        assessmentTitle: assessmentData.assessment_nama || '',
        teacherName,
        criteriaCodes: selectedCriteriaNames,
        proficiencyLevel,
        keyConcept: topic.topic_key_concept || '',
        relatedConcepts: topic.topic_related_concept || '',
        conceptualUnderstanding: assessmentData.assessment_conceptual_understanding || topic.topic_conceptual_understanding || '',
        globalContext: topic.topic_global_context || '',
        gcExploration: topic.topic_gc_exploration || '',
        statementOfInquiry: topic.topic_statement || '',
        taskSpecificDescription: assessmentData.assessment_task_specific_description || '',
        instructions: assessmentData.assessment_instructions || '' },
      criteria: criteriaStructure };

    const fileName = `${assessmentData.assessment_nama.replace(/[^a-zA-Z0-9]/g, '_')}.docx`;
    await downloadAssessmentDocx(payload, fileName);

    if (onSuccess) onSuccess();
  } catch (error) {
    console.error('Error exporting Word:', error);
    if (onError) onError(error);
    else alert('Failed to export Word document. Check console for details.');
  }
};

// ─── Student Report HTML ─────────────────────────────────────────────────────

/**
 * Generate student progress report as a printable HTML window.
 * @param {Object} deps - { reportFilters, reportStudents, reportKelasOptions, reportYears, setLoadingReport, onError }
 */

// ─── Build Single Student Report PDF ────────────────────────────────────────

/**
 * Build a single student report as a PDF.
 * Returns a Blob of the generated PDF.
 * Extracted from generateStudentReportHTML to enable both single and batch generation.
 */
const buildStudentReportPDF = async ({
  studentName, studentFirstName, studentDOB,
  kelasName, semester, semesterLabel, yearName,
  homeroomTeacherName, homeroomSignatureUrl,
  unitPrincipalName, unitPrincipalTitle, unitGreeting, unitReportDate,
  unitSignaturePrincipalUrl, unitStampUrl,
  logoBase64, reportRows, iconCache, iconBySubjectId,
  criteriaNameCache, descriptorCache, mentorComment,
  semester1Rows, healthData, nurseName, nurseSignatureUrl,
  includeCpPage = true
}) => {
// async: needed for fetching signature images inside progression page
const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
const pw = doc.internal.pageSize.getWidth();   // 210
const ph = doc.internal.pageSize.getHeight();   // 297
const ml = 18, mr = 18, mt = 16, mb = 24;
const cw = pw - ml - mr; // content width

// Helper: fetch and cache downscaled signature/stamp images across single & batch ZIP generation
const fetchImgBase64 = (url) => loadOptimizedPdfImage(url, { maxDim: 360 });


const preparedDate = unitReportDate
  ? new Date(unitReportDate + 'T00:00:00').toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })
  : new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });

// ── Helper: draw footer once per page ──
const footerDrawnPages = new Set();
const drawFooter = () => {
  const pageNum = doc.internal.getCurrentPageInfo?.().pageNumber;
  if (pageNum) {
    if (footerDrawnPages.has(pageNum)) return;
    footerDrawnPages.add(pageNum);
  }
  const fy = ph - 12;
  doc.setDrawColor(209, 213, 219);
  doc.setLineWidth(0.3);
  doc.line(ml, fy - 3, pw - mr, fy - 3);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(31, 41, 55);
  doc.text(studentName, ml, fy);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(156, 163, 175);
  doc.text('Chung Chung Christian School - Middle School Report', ml, fy + 4);
};

// ── Helper: draw letter avatar circle ──
const drawLetterAvatar = (x, y, letter) => {
  doc.setFillColor(219, 234, 254);
  doc.circle(x + 4, y + 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 64, 175);
  doc.text(letter, x + 4, y + 5.5, { align: 'center' });
};

// ══════════════════════════════════════════════
// PAGE 1: COVER
// ══════════════════════════════════════════════
let y = mt;

// Logo + title side by side (resize by height only, preserve aspect ratio)
let logoW = 0;
if (logoBase64) {
  try {
    const logoH = 26;
    const imgProps = doc.getImageProperties(logoBase64);
    logoW = (imgProps.width / imgProps.height) * logoH;
    doc.addImage(logoBase64, detectPdfImgFmt(logoBase64), ml, y, logoW, logoH, 'ccs_logo', 'FAST');
  } catch (e) { logoW = 0; }
}
const txStart = ml + (logoW > 0 ? logoW + 6 : 0);
doc.setFont('helvetica', 'bold');
doc.setFontSize(18);
doc.setTextColor(30, 58, 95);
doc.text('Middle School Report', txStart, y + 10);
doc.setFont('helvetica', 'normal');
doc.setFontSize(11);
doc.setTextColor(55, 65, 81);
doc.text('Chung Chung Christian School', txStart, y + 17);
doc.setFontSize(9);
doc.setTextColor(156, 163, 175);
doc.text(`Prepared on ${preparedDate}`, txStart, y + 23);

// Divider removed — no line after header

// Student name
y += 40;
doc.setFont('helvetica', 'bold');
doc.setFontSize(20);
doc.setTextColor(17, 24, 39);
doc.text(studentName, ml, y);

// Info row: Grade | Date of Birth | Homeroom Teacher
y += 12;
doc.setFont('helvetica', 'bold');
doc.setFontSize(9);
doc.setTextColor(130, 150, 171);
doc.text('Grade', ml, y);
doc.text('Date of Birth', ml + 48, y);
doc.text('Homeroom Teacher', ml + 110, y);
y += 5;
doc.setFont('helvetica', 'normal');
doc.setFontSize(9.5);
doc.setTextColor(31, 41, 55);
doc.text(kelasName, ml, y);
doc.text(studentDOB, ml + 48, y);
doc.text(homeroomTeacherName, ml + 110, y);

// Dear Parents letter
y += 16;
doc.setFont('helvetica', 'normal');
doc.setFontSize(9.5);
doc.setTextColor(17, 24, 39);
const lineH = 5.2; // line height for greeting text

// Helper: render one paragraph justified (last line or short lines = left-aligned)
const drawJustifiedParagraph = (text, addGapAfter = true) => {
  const lines = doc.splitTextToSize(text, cw);
  lines.forEach((line, idx) => {
    const isLast = idx === lines.length - 1;
    const words = line.trimEnd().split(' ');
    const lineW = doc.getTextWidth(line.trimEnd());
    const isShort = lineW < cw * 0.75; // don't justify lines shorter than 75% of width
    if (isLast || words.length <= 1 || isShort) {
      doc.text(line, ml, y);
    } else {
      const textOnlyW = doc.getTextWidth(words.join(''));
      const spaceW = (cw - textOnlyW) / (words.length - 1);
      let xPos = ml;
      words.forEach((word) => {
        doc.text(word, xPos, y);
        xPos += doc.getTextWidth(word) + spaceW;
      });
    }
    y += lineH;
  });
  if (addGapAfter) y += 3;
};

const defaultParagraphs = [
  `Dear Parents,`,
  `This report is designed to share meaningful feedback about your child's learning journey during ${semesterLabel}. It reflects their engagement, growth, and progress across all subject areas, guided by the principles of the IB Middle Years Programme.`,
  'We encourage you to review the report together with your child and discuss areas of strength and opportunities for growth. Please do not hesitate to contact us should you have any questions or wish to arrange a conference.',
  "Thank you for your continued partnership in your child's education."
];

// Use custom greeting from unit if available, otherwise default paragraphs
if (unitGreeting) {
  const greetingText = unitGreeting.replace(/\{semester\}/g, semesterLabel);
  drawJustifiedParagraph(greetingText);
} else {
  for (const p of defaultParagraphs) {
    drawJustifiedParagraph(p);
  }
}

// Kind regards + signature image + school stamp
y += 4;
doc.text('Kind regards,', ml, y);
y += 4;

// Draw principal signature image and optional school stamp (overlapping slightly to the right)
const sigTopY = y;
let sigWP1 = 0;
let sigHP1 = 0;
if (unitSignaturePrincipalUrl) {
  try {
    const sigBase64P1 = await fetchImgBase64(unitSignaturePrincipalUrl);
    if (sigBase64P1) {
      const sigPropsP1 = doc.getImageProperties(sigBase64P1);
      sigHP1 = 14;
      sigWP1 = (sigPropsP1.width / sigPropsP1.height) * sigHP1;
      doc.addImage(sigBase64P1, detectPdfImgFmt(sigBase64P1), ml, sigTopY, sigWP1, sigHP1, 'sig_principal', 'FAST');
    }
  } catch {}
}

let stampDrawnH = 0;
if (unitStampUrl) {
  try {
    const stampBase64P1 = await fetchImgBase64(unitStampUrl);
    if (stampBase64P1) {
      const stampPropsP1 = doc.getImageProperties(stampBase64P1);
      const stampHP1 = 18;
      const stampWP1 = (stampPropsP1.width / stampPropsP1.height) * stampHP1;
      const stampXP1 = sigWP1 > 0 ? ml + Math.max(14, sigWP1 * 0.55) : ml;
      const stampYP1 = Math.max(mt, sigTopY - 2);
      doc.addImage(stampBase64P1, detectPdfImgFmt(stampBase64P1), stampXP1, stampYP1, stampWP1, stampHP1, 'school_stamp', 'FAST');
      stampDrawnH = Math.max(0, stampYP1 + stampHP1 - sigTopY);
    }
  } catch {}
}

if (sigHP1 > 0 || stampDrawnH > 0) {
  y = sigTopY + Math.max(sigHP1, stampDrawnH) + 3;
} else {
  y += 14;
}

if (unitPrincipalName) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(17, 24, 39);
  doc.text(unitPrincipalName, ml, y);
  y += 5;
}
if (unitPrincipalTitle) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(107, 114, 128);
  doc.text(unitPrincipalTitle, ml, y);
}

// No footer on cover page

// ══════════════════════════════════════════════
// PAGE 2+: GRADES TABLE
// ══════════════════════════════════════════════
doc.addPage();

doc.setFont('helvetica', 'bold');
doc.setFontSize(14);
doc.setTextColor(17, 24, 39);
doc.text(`Summary of ${semesterLabel} Student Progress`, ml, mt + 6);

// ── Comment measurement & dynamic summary pagination helpers ──
const COMMENT_LINE_H = 5;
const MAX_COMMENT_LINES_PER_CELL = 38;
const SUMMARY_HEADER_EST_H = 18;
const SUMMARY_COMMENT_PAD_L = 2;
const SUMMARY_COMMENT_PAD_R = 4;
const SUMMARY_COMMENT_MAX_W = cw - SUMMARY_COMMENT_PAD_L - SUMMARY_COMMENT_PAD_R;
const MAX_SUMMARY_BODY_H = Math.min(224, ph - (mt + 12) - 16 - mb);

const measureCommentChunks = (text, maxW) => {
  if (!text) return [];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const lines = doc.splitTextToSize(String(text), maxW);
  const chunks = [];
  for (let i = 0; i < lines.length; i += MAX_COMMENT_LINES_PER_CELL) {
    const slice = lines.slice(i, i + MAX_COMMENT_LINES_PER_CELL);
    chunks.push({
      lines: slice,
      minCellHeight: Math.max(13, slice.length * COMMENT_LINE_H + 8.5),
    });
  }
  return chunks;
};

const chunkSubjectsForSummary = (rows) => {
  const chunks = [];
  let cur = [];
  let curH = 0;
  for (const row of rows) {
    const cChunks = row.comment
      ? measureCommentChunks(row.comment, SUMMARY_COMMENT_MAX_W)
      : [];
    const estH =
      SUMMARY_HEADER_EST_H +
      cChunks.reduce((sum, c) => sum + c.minCellHeight, 0);
    if (
      cur.length >= SUBJECTS_PER_PAGE ||
      (cur.length > 0 && curH + estH > MAX_SUMMARY_BODY_H)
    ) {
      chunks.push(cur);
      cur = [];
      curH = 0;
    }
    cur.push(row);
    curH += estH;
  }
  if (cur.length > 0) chunks.push(cur);
  return chunks;
};

// Build table body helper — one row per subject, optional comment row(s) (colSpan 6)
const buildTableData = (rows, indexOffset) => {
  const body = [];
  const meta = [];
  rows.forEach((row, i) => {
    const si = indexOffset + i;
    const cellText = row.subject_name + '\n' + row.teacher_name;
    body.push([
      { content: cellText, styles: { minCellHeight: 16 } },
      row.grades.A !== null ? String(row.grades.A) : '-',
      row.grades.B !== null ? String(row.grades.B) : '-',
      row.grades.C !== null ? String(row.grades.C) : '-',
      row.grades.D !== null ? String(row.grades.D) : '-',
      row.semester_overview !== null ? String(row.semester_overview) : '-'
    ]);
    meta.push({ isComment: false, subjectIndex: si });
    if (row.comment) {
      const chunks = measureCommentChunks(row.comment, SUMMARY_COMMENT_MAX_W);
      chunks.forEach((chunk) => {
        body.push([{
          content: '',
          colSpan: 6,
          styles: {
            fontSize: 9,
            fontStyle: 'normal',
            cellPadding: { top: 4, right: 4, bottom: 4, left: 2 },
            minCellHeight: chunk.minCellHeight,
          }
        }]);
        meta.push({ isComment: true, subjectIndex: si, lines: chunk.lines });
      });
    }
  });
  return { body, meta };
};

// Build non-core table body — 2 columns only: subject name + final grade + optional comment
const buildNonCoreTableData = (rows, indexOffset) => {
  const body = [];
  const meta = [];
  rows.forEach((row, i) => {
    const si = indexOffset + i;
    body.push([
      { content: row.subject_name + '\n' + row.teacher_name, styles: { minCellHeight: 16 } },
      row.semester_overview !== null ? String(row.semester_overview) : '-'
    ]);
    meta.push({ isComment: false, subjectIndex: si });
    if (row.comment) {
      const chunks = measureCommentChunks(row.comment, SUMMARY_COMMENT_MAX_W);
      chunks.forEach((chunk) => {
        body.push([{
          content: '',
          colSpan: 2,
          styles: {
            fontSize: 9,
            fontStyle: 'normal',
            cellPadding: { top: 4, right: 4, bottom: 4, left: 2 },
            minCellHeight: chunk.minCellHeight,
          }
        }]);
        meta.push({ isComment: true, subjectIndex: si, lines: chunk.lines });
      });
    }
  });
  return { body, meta };
};

const nonCoreTableOptions = (body, rowMeta, startY) => ({
  startY,
  head: [['', `${semesterLabel}\nProgress Overview`]],
  body,
  theme: 'plain',
  styles: {
    fontSize: 9,
    cellPadding: { top: 5, right: 2, bottom: 5, left: 2 },
    lineColor: [209, 213, 219],
    lineWidth: 0.3,
    textColor: [31, 41, 55],
    overflow: 'linebreak'
  },
  headStyles: {
    fillColor: [255, 255, 255],
    textColor: [107, 114, 128],
    fontStyle: 'bold',
    fontSize: 8,
    halign: 'center',
    valign: 'middle',
    cellPadding: { top: 4, right: 2, bottom: 4, left: 2 }
  },
  columnStyles: {
    0: { cellWidth: 'auto', cellPadding: { top: 5, right: 3, bottom: 5, left: 14 }, textColor: [255, 255, 255] },
    1: { cellWidth: 22, halign: 'center', fontStyle: 'normal', textColor: [17, 24, 39], valign: 'middle' }
  },
  tableLineColor: [209, 213, 219],
  tableLineWidth: 0.3,
  margin: { left: ml, right: mr, top: mt, bottom: mb },
  rowPageBreak: 'avoid',
  didDrawCell: (data) => {
    if (data.cell.section !== 'body') return;
    const meta = rowMeta[data.row.index];
    if (!meta) return;
    const row = allRows[meta.subjectIndex];
    if (meta.isComment) {
      if (data.column.index !== 0) return;
      const cx = data.cell.x;
      const cy = data.cell.y;
      const padL = 2;
      const maxW = data.cell.width - padL - 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(55, 65, 81);
      const lines = meta.lines || doc.splitTextToSize(row.comment, maxW);
      const lineHeight = COMMENT_LINE_H;
      const blockSpan = (lines.length - 1) * lineHeight;
      let textY = cy + Math.max(6.5, (data.cell.height - blockSpan) / 2 + 1.0);
      lines.forEach(line => { doc.text(line, cx + padL, textY); textY += lineHeight; });
    } else {
      if (data.column.index !== 0) return;
      const cx = data.cell.x;
      const cy = data.cell.y;
      const iconB64 = iconBySubjectId?.[row.subject_id] ?? iconCache[meta.subjectIndex];
      if (iconB64) {
        try { doc.addImage(iconB64, detectPdfImgFmt(iconB64), cx + 2, cy + 4, 8, 8, `subj_icon_${row.subject_id}`, 'FAST'); } catch (e) {}
      } else {
        drawLetterAvatar(cx + 2, cy + 4, row.subject_name.charAt(0).toUpperCase());
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(30, 58, 95);
      doc.text(row.subject_name, cx + 14, cy + 7);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(107, 114, 128);
      doc.text(row.teacher_name, cx + 14, cy + 12);
    }
  },
  didDrawPage: () => { drawFooter(); }
});

const coreRows = reportRows.filter(r => r.core_subject && !r.is_community_project);
const nonCoreRows = reportRows.filter(r => !r.core_subject && !r.is_community_project);
const cpRows = reportRows.filter(r => r.is_community_project);
// Flatten: core first, then non-core (already sorted) — then chunk by page
const allRows = [...coreRows, ...nonCoreRows];
const SUBJECTS_PER_PAGE = 5;
const coreChunks = chunkSubjectsForSummary(coreRows);
const nonCoreChunks = chunkSubjectsForSummary(nonCoreRows);

// Shared autoTable options factory
const tableOptions = (body, rowMeta, startY) => ({
  startY,
  head: [['', 'A', 'B', 'C', 'D', `${semesterLabel}\nProgress\nOverview`]],
  body,
  theme: 'plain',
  styles: {
    fontSize: 9,
    cellPadding: { top: 5, right: 2, bottom: 5, left: 2 },
    lineColor: [209, 213, 219],
    lineWidth: 0.3,
    textColor: [31, 41, 55],
    overflow: 'linebreak'
  },
  headStyles: {
    fillColor: [255, 255, 255],
    textColor: [107, 114, 128],
    fontStyle: 'bold',
    fontSize: 8,
    halign: 'center',
    valign: 'middle',
    cellPadding: { top: 4, right: 2, bottom: 4, left: 2 }
  },
  columnStyles: {
    0: { cellWidth: 'auto', cellPadding: { top: 5, right: 3, bottom: 5, left: 14 }, textColor: [255, 255, 255] },
    1: { cellWidth: 12, halign: 'center', fontStyle: 'normal', valign: 'middle', textColor: [17, 24, 39] },
    2: { cellWidth: 12, halign: 'center', fontStyle: 'normal', valign: 'middle', textColor: [17, 24, 39] },
    3: { cellWidth: 12, halign: 'center', fontStyle: 'normal', valign: 'middle', textColor: [17, 24, 39] },
    4: { cellWidth: 12, halign: 'center', fontStyle: 'normal', valign: 'middle', textColor: [17, 24, 39] },
    5: { cellWidth: 20, halign: 'center', fontStyle: 'normal', textColor: [17, 24, 39], valign: 'middle' }
  },
  tableLineColor: [209, 213, 219],
  tableLineWidth: 0.3,
  margin: { left: ml, right: mr, top: mt, bottom: mb },
  rowPageBreak: 'avoid',
  didDrawCell: (data) => {
    if (data.cell.section !== 'body') return;
    const meta = rowMeta[data.row.index];
    if (!meta) return;

    if (!meta.isComment) {
      if (data.column.index !== 0) return;
      const row = allRows[meta.subjectIndex];
      const cx = data.cell.x;
      const cy = data.cell.y;
      const iconX = cx + 2;
      const iconY = cy + 4;
      const iconB64 = iconBySubjectId?.[row.subject_id] ?? iconCache[meta.subjectIndex];
      if (iconB64) {
        try { doc.addImage(iconB64, detectPdfImgFmt(iconB64), iconX, iconY, 8, 8, `subj_icon_${row.subject_id}`, 'FAST'); } catch (e) {}
      } else {
        drawLetterAvatar(iconX, iconY, row.subject_name.charAt(0).toUpperCase());
      }
      const textX = cx + 14;
      let textY = cy + 7;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(30, 58, 95);
      doc.text(row.subject_name, textX, textY);
      textY += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(107, 114, 128);
      doc.text(row.teacher_name, textX, textY);
    } else {
      if (data.column.index !== 0) return;
      const row = allRows[meta.subjectIndex];
      const cx = data.cell.x;
      const cy = data.cell.y;
      const padL = 2;
      const padR = 4;
      const maxW = data.cell.width - padL - padR;
      const textX = cx + padL;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(55, 65, 81);
      const lines = meta.lines || doc.splitTextToSize(row.comment, maxW);
      const lineHeight = COMMENT_LINE_H;
      const blockSpan = (lines.length - 1) * lineHeight;
      let textY = cy + Math.max(6.5, (data.cell.height - blockSpan) / 2 + 1.0);
      lines.forEach((line, idx) => {
        const isLast = idx === lines.length - 1;
        const words = line.trim().split(/\s+/).filter(Boolean);
        const isShort = doc.getTextWidth(line.trimEnd()) < maxW * 0.75;
        if (isLast || words.length <= 1 || isShort) {
          doc.text(line, textX, textY);
        } else {
          const textOnlyW = words.reduce((s, w) => s + doc.getTextWidth(w), 0);
          const spaceW = (maxW - textOnlyW) / (words.length - 1);
          let xPos = textX;
          words.forEach((word) => {
            doc.text(word, xPos, textY);
            xPos += doc.getTextWidth(word) + spaceW;
          });
        }
        textY += lineHeight;
      });
    }
  },
  didDrawPage: () => { drawFooter(); }
});

// Render core subjects (dynamic chunking up to 5 per page based on comment height)
let coreOffset = 0;
for (let ci = 0; ci < coreChunks.length; ci++) {
  if (ci > 0) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(17, 24, 39);
    doc.text(`Summary of ${semesterLabel} Student Progress`, ml, mt + 6);
  }
  const { body: chunkBody, meta: chunkMeta } = buildTableData(coreChunks[ci], coreOffset);
  autoTable(doc, tableOptions(chunkBody, chunkMeta, mt + 12));
  coreOffset += coreChunks[ci].length;
}

// Render non-core subjects (dynamic chunking up to 5 per page, same 6-column format as core)
let nonCoreOffset = coreRows.length;
for (let ci = 0; ci < nonCoreChunks.length; ci++) {
  doc.addPage();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(17, 24, 39);
  doc.text(`Summary of ${semesterLabel} Student Progress`, ml, mt + 6);
  const { body: chunkBody, meta: chunkMeta } = buildTableData(nonCoreChunks[ci], nonCoreOffset);
  autoTable(doc, tableOptions(chunkBody, chunkMeta, mt + 12));
  nonCoreOffset += nonCoreChunks[ci].length;
}

// ── Attendance + Mentor Comment section ──────────────────────────────────
const hasAttendanceOrComment =
  mentorComment.absent > 0 || mentorComment.present > 0 ||
  mentorComment.late > 0 || mentorComment.sick > 0 ||
  mentorComment.excused > 0 || mentorComment.comment_text;

if (hasAttendanceOrComment) {
  const baseY = doc.lastAutoTable ? doc.lastAutoTable.finalY : mt;
  const maxBaselineY = ph - mb;
  const singlePageBudget = maxBaselineY - (mt + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const commentLines = mentorComment.comment_text
    ? doc.splitTextToSize(mentorComment.comment_text, cw)
    : [];

  const NORMAL_CFG = { topGap: 12, afterAttTitle: 7, afterBadges: 13, afterMentorHeader: 6, lineH: 4.5 };
  const COMPACT_CFG = { topGap: 7.5, afterAttTitle: 5.5, afterBadges: 10.5, afterMentorHeader: 5, lineH: 4.1 };

  const calcBlockSpan = (cfg) => (
    commentLines.length > 0
      ? cfg.afterAttTitle + cfg.afterBadges + cfg.afterMentorHeader + (commentLines.length - 1) * cfg.lineH
      : cfg.afterAttTitle + 7
  );

  let cfg = NORMAL_CFG;
  let sectionY = baseY + NORMAL_CFG.topGap;

  if (baseY + NORMAL_CFG.topGap + calcBlockSpan(NORMAL_CFG) <= maxBaselineY) {
    // Case 1: Fits comfortably with normal spacing
    cfg = NORMAL_CFG;
    sectionY = baseY + NORMAL_CFG.topGap;
  } else if (baseY + COMPACT_CFG.topGap + calcBlockSpan(COMPACT_CFG) <= maxBaselineY) {
    // Case 2: Minor 1-2 line overflow — tighten vertical spacing slightly to avoid orphan line
    cfg = COMPACT_CFG;
    sectionY = baseY + COMPACT_CFG.topGap;
  } else if (calcBlockSpan(NORMAL_CFG) <= singlePageBudget) {
    // Case 3: Move entire Attendance + Mentor Comments block intact onto a fresh page
    doc.addPage();
    drawFooter();
    cfg = NORMAL_CFG;
    sectionY = mt + 8;
  } else {
    // Case 4: Multi-page comment exceeding one full page — ensure at least header + 2 lines fit before breaking
    cfg = NORMAL_CFG;
    const minStartBaseline =
      baseY + NORMAL_CFG.topGap + NORMAL_CFG.afterAttTitle + NORMAL_CFG.afterBadges + NORMAL_CFG.afterMentorHeader + 2 * NORMAL_CFG.lineH;
    if (minStartBaseline > maxBaselineY) {
      doc.addPage();
      drawFooter();
      sectionY = mt + 8;
    } else {
      sectionY = baseY + NORMAL_CFG.topGap;
    }
  }

  // Section: Attendance
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 24, 39);
  doc.text('Attendance', ml, sectionY);
  sectionY += cfg.afterAttTitle;

  const badges = [
    { label: 'Absent',  value: mentorComment.absent,  bg: [239, 68, 68],   fg: [255, 255, 255] },
    { label: 'Present', value: mentorComment.present, bg: [34, 197, 94],   fg: [255, 255, 255] },
    { label: 'Late',    value: mentorComment.late,    bg: [249, 115, 22],  fg: [255, 255, 255] },
    { label: 'Sick',    value: mentorComment.sick,    bg: [107, 114, 128], fg: [255, 255, 255] },
    { label: 'Excused', value: mentorComment.excused, bg: [59, 130, 246],  fg: [255, 255, 255] },
  ];

  let bx = ml;
  doc.setFontSize(8);
  for (const badge of badges) {
    const txt = `${badge.value} ${badge.label}`;
    const tw = doc.getTextWidth(txt);
    const ph2 = 2.5, pv = 0.8;
    const bw = tw + ph2 * 2;
    const bh = 5 + pv * 2;
    const r = 1.2;
    doc.setFillColor(...badge.bg);
    doc.roundedRect(bx, sectionY, bw, bh, r, r, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...badge.fg);
    doc.text(txt, bx + ph2, sectionY + pv + 3.8);
    bx += bw + 3;
  }
  sectionY += cfg.afterBadges;

  // Section: Mentor Comment
  if (commentLines.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 24, 39);
    const nameLabel = `${homeroomTeacherName} `;
    doc.text(nameLabel, ml, sectionY);
    const nameLabelW = doc.getTextWidth(nameLabel);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(107, 114, 128);
    doc.text('\u2014 Grade Mentor Comments', ml + nameLabelW, sectionY);
    sectionY += cfg.afterMentorHeader;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(31, 41, 55);
    commentLines.forEach((line, idx) => {
      if (sectionY > ph - mb) {
        doc.addPage();
        drawFooter();
        sectionY = mt + 8;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(31, 41, 55);
      }
      const isLast = idx === commentLines.length - 1;
      const words = line.trim().split(/\s+/).filter(Boolean);
      const isShort = doc.getTextWidth(line.trimEnd()) < cw * 0.75;
      if (isLast || words.length <= 1 || isShort) {
        doc.text(line, ml, sectionY);
      } else {
        const textOnlyW = words.reduce((s, w) => s + doc.getTextWidth(w), 0);
        const spaceW = (cw - textOnlyW) / (words.length - 1);
        let xPos = ml;
        words.forEach((word) => {
          doc.text(word, xPos, sectionY);
          xPos += doc.getTextWidth(word) + spaceW;
        });
      }
      sectionY += cfg.lineH;
    });
  }
}

// ── Per-subject detail pages (core subjects) ────────────────────────────
const gradeToBandMin = (g) => g <= 2 ? 1 : g <= 4 ? 3 : g <= 6 ? 5 : 7;

for (const row of coreRows) {
  doc.addPage();
  const y = mt + 6;

  const subIconB64 = iconBySubjectId[row.subject_id];
  const mypYr = semester === '1' ? (row.myp_year_s1 || 1) : (row.myp_year_s2 || 1);
  const dKey = row.subject_group_id ? `${row.subject_group_id}_${mypYr}_${parseInt(semester)}` : null;
  const descriptors = dKey ? (descriptorCache[dKey] || null) : null;
  const crNames = criteriaNameCache[row.subject_id] || {};

  // Build ONE unified table: subject row + cd header row + criterion rows + comment row
  // Meta array maps body row index → rendering instructions
  const body = [];
  const meta = [];

  // Row 0: subject name / teacher + grades
  body.push([
    { content: row.subject_name + '\n' + row.teacher_name, styles: { textColor: [255, 255, 255] } },
    row.grades.A !== null ? String(row.grades.A) : '-',
    row.grades.B !== null ? String(row.grades.B) : '-',
    row.grades.C !== null ? String(row.grades.C) : '-',
    row.grades.D !== null ? String(row.grades.D) : '-',
    row.semester_overview !== null ? String(row.semester_overview) : '-'
  ]);
  meta.push({ type: 'subject' });

  // Row 1: "Criterion Descriptors" label spanning all 6 cols
  body.push([{ content: 'Criterion Descriptors', colSpan: 6, styles: { textColor: [255, 255, 255], cellPadding: { top: 5, right: 2, bottom: 1, left: 2 } } }]);
  meta.push({ type: 'cd_header' });

  // Rows 2+: one row per criterion
  const _criterionMaxW = pw - ml - mr - 10;
  for (const cr of ['A', 'B', 'C', 'D']) {
    const gradeVal = row.grades[cr];
    if (gradeVal === null) continue;
    const crLabel = crNames[cr] ? `${cr}: ${crNames[cr]}` : `Criterion ${cr}`;
    const bMin = descriptors ? gradeToBandMin(gradeVal) : null;
    const descText = (descriptors && bMin) ? (descriptors[cr]?.[bMin] || '').replace(/\bstudent\b/gi, studentFirstName) : '';
    // Pre-compute lines so autoTable sizes the cell to exactly what we'll draw
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const descLines = descText ? doc.splitTextToSize(descText, _criterionMaxW) : [];
    const contentStr = crLabel + (descLines.length ? '\n' + descLines.join('\n') : '');
    // minCellHeight ensures enough vertical space regardless of autoTable's internal line-height calculation
    // Formula: 5 (label row) + descLines * 5 (desc rows) + 9 (padding + baseline offset)
    const minCellHeight = 11 + descLines.length * 5;
    body.push([{ content: contentStr, colSpan: 6, styles: { textColor: [255, 255, 255], cellPadding: { top: 4, right: 2, bottom: 6, left: 2 }, minCellHeight } }]);
    meta.push({ type: 'criterion', label: crLabel, desc: descText });
  }

  // Last row: teacher comment (chunked with explicit height matching 5mm/line rendering)
  if (row.comment) {
    const cChunks = measureCommentChunks(row.comment, cw - 4);
    cChunks.forEach((c) => {
      body.push([{
        content: '',
        colSpan: 6,
        styles: {
          textColor: [255, 255, 255],
          cellPadding: { top: 4, right: 2, bottom: 4, left: 2 },
          minCellHeight: c.minCellHeight,
        }
      }]);
      meta.push({ type: 'comment', text: row.comment, lines: c.lines });
    });
  }

  autoTable(doc, {
    startY: y,
    head: [['', 'A', 'B', 'C', 'D', `${semesterLabel}\nProgress\nOverview`]],
    body,
    theme: 'plain',
    styles: {
      fontSize: 9,
      cellPadding: { top: 5, right: 2, bottom: 5, left: 2 },
      lineColor: [209, 213, 219],
      lineWidth: 0.3,
      overflow: 'linebreak',
      textColor: [255, 255, 255],
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [107, 114, 128],
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 'auto', cellPadding: { top: 5, right: 3, bottom: 5, left: 14 } },
      1: { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] },
      2: { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] },
      3: { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] },
      4: { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] },
      5: { cellWidth: 22, halign: 'center', fontStyle: 'bold', textColor: [31, 41, 55], valign: 'top' }
    },
    tableLineColor: [209, 213, 219],
    tableLineWidth: 0.3,
    margin: { left: ml, right: mr, top: mt, bottom: mb },
    rowPageBreak: 'avoid',
    didDrawCell: (data) => {
      if (data.cell.section !== 'body') return;
      const m = meta[data.row.index];
      if (!m) return;

      if (m.type === 'subject') {
        // Only col 0 needs custom drawing; grade cols rendered via columnStyles textColor override
        if (data.column.index !== 0) return;
        const cx = data.cell.x;
        const cy = data.cell.y;
        if (subIconB64) {
          try { doc.addImage(subIconB64, detectPdfImgFmt(subIconB64), cx + 2, cy + 4, 8, 8, `subj_icon_${row.subject_id}`, 'FAST'); } catch (_e) {}
        } else {
          drawLetterAvatar(cx + 2, cy + 4, row.subject_name.charAt(0).toUpperCase());
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(30, 58, 95);
        doc.text(row.subject_name, cx + 14, cy + 8);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(107, 114, 128);
        doc.text(row.teacher_name, cx + 14, cy + 14);

      } else if (m.type === 'cd_header') {
        if (data.column.index !== 0) return;
        const cx = data.cell.x + 2;
        const cy = data.cell.y + data.cell.height / 2 + 1;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(107, 114, 128);
        doc.text('Criterion Descriptors', cx, cy);

      } else if (m.type === 'criterion') {
        if (data.column.index !== 0) return;
        const cx = data.cell.x + 2;
        const cy = data.cell.y;
        const maxW = data.cell.width - 10;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(17, 24, 39);
        doc.text(m.label, cx, cy + 5);
        if (m.desc) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(17, 24, 39);
          const dLines = doc.splitTextToSize(m.desc, maxW);
          let ty = cy + 11;
          dLines.forEach(dl => { doc.text(dl, cx, ty); ty += 5; });
        }

      } else if (m.type === 'comment') {
        if (data.column.index !== 0) return;
        const cx = data.cell.x + 2;
        const cy = data.cell.y;
        // maxW must match autoTable internal wrap (cellPadding left:2, right:2 -> width-4)
        const maxW = data.cell.width - 4;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(17, 24, 39);
        const cLines = m.lines || doc.splitTextToSize(m.text, maxW);
        const lineH = COMMENT_LINE_H;
        const blockH = (cLines.length - 1) * lineH;
        let ty = cy + Math.max(6.5, (data.cell.height - blockH) / 2 + 1.0);
        cLines.forEach(cl => { doc.text(cl, cx, ty); ty += lineH; });
      }
    },
    didDrawPage: () => { drawFooter(); },
  });

  // Separate boundaries table below (with proper columns)
  autoTable(doc, {
    startY: doc.lastAutoTable.finalY,
    head: [['', '1', '2', '3', '4', '5', '6', '7']],
    body: [[
      'Boundaries',
      ...(() => {
        if (row.custom_grade_boundaries && row.custom_grade_boundaries.length === 6) {
          const cb = row.custom_grade_boundaries;
          return [
            `0–${cb[0]}`,
            `${cb[0]+1}–${cb[1]}`,
            `${cb[1]+1}–${cb[2]}`,
            `${cb[2]+1}–${cb[3]}`,
            `${cb[3]+1}–${cb[4]}`,
            `${cb[4]+1}–${cb[5]}`,
            `${cb[5]+1}+`
          ];
        }
        return ['0–5', '6–9', '10–14', '15–18', '19–23', '24–27', '28–32'];
      })()
    ]],
    theme: 'plain',
    styles: {
      fontSize: 8,
      cellPadding: { top: 2, right: 2, bottom: 2, left: 3 },
      lineColor: [209, 213, 219],
      lineWidth: 0.3,
      halign: 'center',
      textColor: [55, 65, 81],
    },
    headStyles: {
      fontStyle: 'normal',
      textColor: [107, 114, 128],
      fontSize: 8,
      halign: 'center',
    },
    columnStyles: {
      0: { fontStyle: 'bold', textColor: [107, 114, 128], halign: 'left' },
    },
    tableLineColor: [209, 213, 219],
    tableLineWidth: 0.3,
    margin: { left: ml, right: mr, top: mt, bottom: mb },
    rowPageBreak: 'avoid',
    didDrawPage: () => { drawFooter(); },
  });
}

// ── Per-subject detail pages (non-core subjects) ───────────────────────
for (const row of nonCoreRows) {
  doc.addPage();
  const y = mt + 6;

  const subIconB64 = iconBySubjectId[row.subject_id];
  const mypYr = semester === '1' ? (row.myp_year_s1 || 1) : (row.myp_year_s2 || 1);
  const dKey = row.subject_group_id ? `${row.subject_group_id}_${mypYr}_${parseInt(semester)}` : null;
  const descriptors = dKey ? (descriptorCache[dKey] || null) : null;
  const crNames = criteriaNameCache[row.subject_id] || {};

  // Only include criteria that have a grade value
  const activeCriteria = ['A', 'B', 'C', 'D'].filter(cr => row.grades[cr] !== null);
  const totalCols = 1 + activeCriteria.length + 1; // name col + active criteria + overview

  const body = [];
  const meta = [];

  // Subject header row
  body.push([
    { content: row.subject_name + '\n' + row.teacher_name, styles: { textColor: [255, 255, 255] } },
    ...activeCriteria.map(cr => String(row.grades[cr])),
    row.semester_overview !== null ? String(row.semester_overview) : '-'
  ]);
  meta.push({ type: 'subject' });

  // Criterion Descriptors header
  body.push([{ content: 'Criterion Descriptors', colSpan: totalCols, styles: { textColor: [255, 255, 255], cellPadding: { top: 5, right: 2, bottom: 1, left: 2 } } }]);
  meta.push({ type: 'cd_header' });

  const _ncCriterionMaxW = pw - ml - mr - 10;
  for (const cr of activeCriteria) {
    const gradeVal = row.grades[cr];
    const crLabel = crNames[cr] ? `${cr}: ${crNames[cr]}` : `Criterion ${cr}`;
    const bMin = descriptors ? gradeToBandMin(gradeVal) : null;
    const descText = (descriptors && bMin) ? (descriptors[cr]?.[bMin] || '').replace(/\bstudent\b/gi, studentFirstName) : '';
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const descLines = descText ? doc.splitTextToSize(descText, _ncCriterionMaxW) : [];
    const contentStr = crLabel + (descLines.length ? '\n' + descLines.join('\n') : '');
    const minCellHeight = 11 + descLines.length * 5;
    body.push([{ content: contentStr, colSpan: totalCols, styles: { textColor: [255, 255, 255], cellPadding: { top: 4, right: 2, bottom: 6, left: 2 }, minCellHeight } }]);
    meta.push({ type: 'criterion', label: crLabel, desc: descText });
  }

  if (row.comment) {
    const cChunks = measureCommentChunks(row.comment, cw - 4);
    cChunks.forEach((c) => {
      body.push([{
        content: '',
        colSpan: totalCols,
        styles: {
          textColor: [255, 255, 255],
          cellPadding: { top: 4, right: 2, bottom: 4, left: 2 },
          minCellHeight: c.minCellHeight,
        }
      }]);
      meta.push({ type: 'comment', text: row.comment, lines: c.lines });
    });
  }

  // Build dynamic column styles based on active criteria count
  const ncColStyles = {
    0: { cellWidth: 'auto', cellPadding: { top: 5, right: 3, bottom: 5, left: 14 } },
  };
  activeCriteria.forEach((_, i) => {
    ncColStyles[i + 1] = { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] };
  });
  ncColStyles[activeCriteria.length + 1] = { cellWidth: 22, halign: 'center', fontStyle: 'bold', textColor: [31, 41, 55], valign: 'top' };

  autoTable(doc, {
    startY: y,
    head: [['', ...activeCriteria, `${semesterLabel}\nProgress\nOverview`]],
    body,
    theme: 'plain',
    styles: {
      fontSize: 9,
      cellPadding: { top: 5, right: 2, bottom: 5, left: 2 },
      lineColor: [209, 213, 219],
      lineWidth: 0.3,
      overflow: 'linebreak',
      textColor: [255, 255, 255],
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [107, 114, 128],
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'center',
    },
    columnStyles: ncColStyles,
    tableLineColor: [209, 213, 219],
    tableLineWidth: 0.3,
    margin: { left: ml, right: mr, top: mt, bottom: mb },
    rowPageBreak: 'avoid',
    didDrawCell: (data) => {
      if (data.cell.section !== 'body') return;
      const m = meta[data.row.index];
      if (!m) return;

      if (m.type === 'subject') {
        if (data.column.index !== 0) return;
        const cx = data.cell.x;
        const cy = data.cell.y;
        if (subIconB64) {
          try { doc.addImage(subIconB64, detectPdfImgFmt(subIconB64), cx + 2, cy + 4, 8, 8, `subj_icon_${row.subject_id}`, 'FAST'); } catch (_e) {}
        } else {
          drawLetterAvatar(cx + 2, cy + 4, row.subject_name.charAt(0).toUpperCase());
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(30, 58, 95);
        doc.text(row.subject_name, cx + 14, cy + 8);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(107, 114, 128);
        doc.text(row.teacher_name, cx + 14, cy + 14);

      } else if (m.type === 'cd_header') {
        if (data.column.index !== 0) return;
        const cx = data.cell.x + 2;
        const cy = data.cell.y + data.cell.height / 2 + 1;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(107, 114, 128);
        doc.text('Criterion Descriptors', cx, cy);

      } else if (m.type === 'criterion') {
        if (data.column.index !== 0) return;
        const cx = data.cell.x + 2;
        const cy = data.cell.y;
        const maxW = data.cell.width - 10;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(17, 24, 39);
        doc.text(m.label, cx, cy + 5);
        if (m.desc) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(17, 24, 39);
          const dLines = doc.splitTextToSize(m.desc, maxW);
          let ty = cy + 11;
          dLines.forEach(dl => { doc.text(dl, cx, ty); ty += 5; });
        }

      } else if (m.type === 'comment') {
        if (data.column.index !== 0) return;
        const cx = data.cell.x + 2;
        const cy = data.cell.y;
        // maxW must match autoTable internal wrap (cellPadding left:2, right:2 -> width-4)
        const maxW = data.cell.width - 4;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(17, 24, 39);
        const cLines = m.lines || doc.splitTextToSize(m.text, maxW);
        const lineH = COMMENT_LINE_H;
        const blockH = (cLines.length - 1) * lineH;
        let ty = cy + Math.max(6.5, (data.cell.height - blockH) / 2 + 1.0);
        cLines.forEach(cl => { doc.text(cl, cx, ty); ty += lineH; });
      }
    },
    didDrawPage: () => { drawFooter(); },
  });
  // No boundaries table for non-core subjects
}

// ── Achievement Level Descriptors (last page) ─────────────────────────
doc.addPage();

doc.setFont('helvetica', 'bold');
doc.setFontSize(16);
doc.setTextColor(17, 24, 39);
doc.text('Achievement Level Descriptors', ml, mt + 6);

doc.setFont('helvetica', 'bold');
doc.setFontSize(10);
doc.setTextColor(55, 65, 81);
doc.text('Final Grade', ml, mt + 16);

const aldRows = [
  ['7:', 'A+', 'Produces high-quality, frequently innovative work. Communicates comprehensive, nuanced understanding of concepts and contexts. Consistently demonstrates sophisticated critical and creative thinking. Frequently transfers knowledge and skills with independence and expertise in a variety of complex classroom and real-world situations.'],
  ['6:', 'A',  'Produces high-quality, occasionally innovative work. Communicates extensive understanding of concepts and contexts. Demonstrates critical and creative thinking, frequently with sophistication. Uses knowledge and skills in familiar and unfamiliar classroom and real-world situations, often with independence.'],
  ['5:', 'B+', 'Produces generally high-quality work. Communicates secure understanding of concepts and contexts. Demonstrates critical and creative thinking, sometimes with sophistication. Uses knowledge and skills in familiar classroom and real-world situations and, with support, some unfamiliar real-world situations.'],
  ['4:', 'B',  'Produces good-quality work. Communicates basic understanding of most concepts and contexts with few misunderstandings and minor gaps. Often demonstrates basic critical and creative thinking. Uses knowledge and skills with some flexibility in familiar classroom situations, but requires support in unfamiliar situations.'],
  ['3:', 'C+', 'Produces work of an acceptable quality. Communicates basic understanding of many concepts and contexts, with occasionally significant misunderstandings or gaps. Begins to demonstrate some basic critical and creative thinking. Is often inflexible in the use of knowledge and skills, requiring support even in familiar classroom situations.'],
  ['2:', 'C',  'Produces work of limited quality. Expresses misunderstandings or significant gaps in understanding for many concepts and contexts. Infrequently demonstrates critical or creative thinking. Generally inflexible in the use of knowledge and skills, infrequently applying knowledge and skills.'],
  ['1:', 'D',  'Produces work of very limited quality. Conveys many significant misunderstandings or lacks understanding of most concepts and contexts. Very rarely demonstrates critical or creative thinking. Very inflexible, rarely using knowledge or skills.'],
  ['N/A', 'F', 'Not Yet Assessed.'],
];

autoTable(doc, {
  startY: mt + 20,
  head: [['Final Grade', 'Local Grade', 'Descriptor']],
  body: aldRows,
  theme: 'plain',
  styles: {
    fontSize: 9,
    cellPadding: { top: 4, right: 4, bottom: 4, left: 4 },
    lineColor: [209, 213, 219],
    lineWidth: 0.3,
    textColor: [31, 41, 55],
    overflow: 'linebreak',
  },
  headStyles: {
    fillColor: [255, 255, 255],
    textColor: [107, 114, 128],
    fontStyle: 'bold',
    fontSize: 8,
    cellPadding: { top: 3, right: 4, bottom: 3, left: 4 },
  },
  columnStyles: {
    0: { cellWidth: 22, halign: 'center', fontStyle: 'bold', valign: 'middle' },
    1: { cellWidth: 24, halign: 'center', valign: 'middle' },
    2: { cellWidth: 'auto', valign: 'middle' },
  },
  tableLineColor: [209, 213, 219],
  tableLineWidth: 0.3,
  margin: { left: ml, right: mr, top: mt, bottom: mb },
  rowPageBreak: 'avoid',
  didDrawPage: () => { drawFooter(); },
});

// ══════════════════════════════════════════════
// PROGRESSION REPORT PAGE (Semester 2 only)
// ══════════════════════════════════════════════
if (semester === '2') {
  doc.addPage();

  // ── Watermark: logo behind content ──
  if (logoBase64) {
    try {
      const wmH = 80;
      const imgProps = doc.getImageProperties(logoBase64);
      const wmW = (imgProps.width / imgProps.height) * wmH;
      // Save state, set opacity, draw centered
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity: 0.07 }));
      doc.addImage(logoBase64, detectPdfImgFmt(logoBase64), (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH, 'ccs_logo', 'FAST');
      doc.restoreGraphicsState();
    } catch (e) { /* skip watermark on error */ }
  }

  // ── Header: Logo + Title (same style as cover) ──
  let py = mt;
  let pLogoW = 0;
  if (logoBase64) {
    try {
      const logoH = 26;
      const imgProps = doc.getImageProperties(logoBase64);
      pLogoW = (imgProps.width / imgProps.height) * logoH;
      doc.addImage(logoBase64, detectPdfImgFmt(logoBase64), ml, py, pLogoW, logoH, 'ccs_logo', 'FAST');
    } catch (e) { pLogoW = 0; }
  }
  const ptxStart = ml + (pLogoW > 0 ? pLogoW + 6 : 0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(55, 65, 81);
  doc.text('Middle School Report', ptxStart, py + 8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(17, 24, 39);
  doc.text('Chung Chung Christian School', ptxStart, py + 17);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(156, 163, 175);
  doc.text(`Prepared on ${preparedDate}`, ptxStart, py + 24);

  // ── Student Info ──
  py += 34;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(17, 24, 39);
  doc.text(studentName, ml, py);

  py += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text('Grade', ml, py);
  doc.text('Year Program', ml + 45, py);
  py += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(31, 41, 55);
  doc.text(kelasName, ml, py);
  doc.text(yearName || '', ml + 45, py);

  // ── Progression Table ──
  py += 4;

  // ── DIKNAS conversion lookup table (core subjects, 4 criteria, boundary 4–32) ──
  const CORE_DIKNAS = {
    4: 60,  5: 61,  6: 63,  7: 64,  8: 66,  9: 67,
    10: 69, 11: 70, 12: 71, 13: 73, 14: 74,
    15: 76, 16: 77, 17: 79, 18: 80, 19: 81,
    20: 83, 21: 84, 22: 86, 23: 87,
    24: 89, 25: 90, 26: 91, 27: 93,
    28: 94, 29: 96, 30: 97, 31: 99, 32: 100
  };

  // ── DIKNAS conversion lookup table (core subjects, 3 criteria, boundary 3–24) ──
  const CORE_DIKNAS_3 = {
     3: 60,  4: 62,
     5: 64,  6: 66,  7: 68,
     8: 70,  9: 71, 10: 73, 11: 75,
    12: 77, 13: 79, 14: 81,
    15: 83, 16: 85, 17: 87,
    18: 89, 19: 90, 20: 92,
    21: 94, 22: 96, 23: 98, 24: 100
  };

  // -- DIKNAS conversion lookup table (core subjects, 2 criteria, boundary 2-16) --
  const CORE_DIKNAS_2 = {
     2: 60,
     3: 63,  4: 66,
     5: 69,  6: 71,  7: 74,
     8: 77,  9: 80,
    10: 83, 11: 86,
    12: 89, 13: 91,
    14: 94,
    15: 97, 16: 100
  };

  // Helper: get DIKNAS score for core subjects.
  // Routes to the appropriate lookup table based on numCriteria (2, 3, or 4). Applies to all subjects.
  const getDiknas = (isCore, criteriaTotal, numCriteria) => {
    if (criteriaTotal === null || criteriaTotal === undefined) return '';
    if (numCriteria === 2) {
      const clamped = Math.min(16, Math.max(2, Math.round(criteriaTotal)));
      return CORE_DIKNAS_2[clamped] !== undefined ? String(CORE_DIKNAS_2[clamped]) : '';
    }
    if (numCriteria === 3) {
      const clamped = Math.min(24, Math.max(3, Math.round(criteriaTotal)));
      return CORE_DIKNAS_3[clamped] !== undefined ? String(CORE_DIKNAS_3[clamped]) : '';
    }
    // Default: 4-criteria path — normalize to [4, 32]
    const n = (numCriteria && numCriteria > 0) ? numCriteria : 4;
    const normalized = Math.min(32, Math.max(4, Math.round(criteriaTotal * 4 / n)));
    return CORE_DIKNAS[normalized] !== undefined ? String(CORE_DIKNAS[normalized]) : '';
  };

  // ── Inverted DIKNAS lookup tables ──────────────────────────────────────
  // Given an averaged DIKNAS value, snap UP to the nearest valid table entry
  // and read off the corresponding IB grade. One table per numCriteria variant.
  const DIKNAS_TO_IB_4 = [
    { d: 60, ib: 1 }, { d: 61, ib: 1 },
    { d: 63, ib: 2 }, { d: 64, ib: 2 }, { d: 66, ib: 2 }, { d: 67, ib: 2 },
    { d: 69, ib: 3 }, { d: 70, ib: 3 }, { d: 71, ib: 3 }, { d: 73, ib: 3 }, { d: 74, ib: 3 },
    { d: 76, ib: 4 }, { d: 77, ib: 4 }, { d: 79, ib: 4 }, { d: 80, ib: 4 },
    { d: 81, ib: 5 }, { d: 83, ib: 5 }, { d: 84, ib: 5 }, { d: 86, ib: 5 }, { d: 87, ib: 5 },
    { d: 89, ib: 6 }, { d: 90, ib: 6 }, { d: 91, ib: 6 }, { d: 93, ib: 6 },
    { d: 94, ib: 7 }, { d: 96, ib: 7 }, { d: 97, ib: 7 }, { d: 99, ib: 7 }, { d: 100, ib: 7 },
  ];
  const DIKNAS_TO_IB_3 = [
    { d: 60, ib: 1 }, { d: 62, ib: 1 },
    { d: 64, ib: 2 }, { d: 66, ib: 2 }, { d: 68, ib: 2 },
    { d: 70, ib: 3 }, { d: 71, ib: 3 }, { d: 73, ib: 3 }, { d: 75, ib: 3 },
    { d: 77, ib: 4 }, { d: 79, ib: 4 }, { d: 81, ib: 4 },
    { d: 83, ib: 5 }, { d: 85, ib: 5 }, { d: 87, ib: 5 },
    { d: 89, ib: 6 }, { d: 90, ib: 6 }, { d: 92, ib: 6 },
    { d: 94, ib: 7 }, { d: 96, ib: 7 }, { d: 98, ib: 7 }, { d: 100, ib: 7 },
  ];
  const DIKNAS_TO_IB_2 = [
    { d: 60, ib: 1 }, { d: 63, ib: 1 },
    { d: 66, ib: 2 }, { d: 69, ib: 2 },
    { d: 71, ib: 3 }, { d: 74, ib: 3 },
    { d: 77, ib: 4 }, { d: 80, ib: 4 },
    { d: 83, ib: 5 }, { d: 86, ib: 5 }, { d: 89, ib: 5 },
    { d: 91, ib: 6 }, { d: 94, ib: 6 },
    { d: 97, ib: 7 }, { d: 100, ib: 7 },
  ];

  // snapDiknas: round averaged DIKNAS → find first valid entry >= rounded value.
  // If the value is below the table minimum, return the minimum entry.
  // If above the table maximum, return the maximum entry.
  const snapDiknas = (rounded, numCriteria) => {
    const tbl = numCriteria === 3 ? DIKNAS_TO_IB_3
              : numCriteria === 2 ? DIKNAS_TO_IB_2
              : DIKNAS_TO_IB_4;
    return tbl.find(e => e.d >= rounded) || tbl[tbl.length - 1];
  };
  // Build s1 lookup map: subject_id → { semester_overview, criteriaTotal, numCriteria, core_subject }
  const s1Map = {};
  if (semester1Rows && semester1Rows.length > 0) {
    semester1Rows.forEach(r => {
      s1Map[r.subject_id] = {
        semester_overview: r.semester_overview,
        criteriaTotal:     r.criteriaTotal  ?? null,
        numCriteria:       r.numCriteria    ?? 4,
        core_subject:      r.core_subject   ?? false,
      };
    });
  }

  // Build unified subject list for conversion table:
  // - Start with current-semester rows (excluding CP)
  // - Add any S1-only rows: subjects in semester1Rows that have no entry in current semester
  const s2ProgRows = reportRows.filter(r => !r.is_community_project);
  const s2SubjectIds = new Set(s2ProgRows.map(r => r.subject_id));
  const s1OnlyRows = (semester1Rows || [])
    .filter(r => !r.is_community_project && !s2SubjectIds.has(r.subject_id))
    .map(r => ({
      ...r,
      semester_overview: null, // no S2 score
      grades: {},              // no S2 grades
    }));

  // Merge and sort by the same order as the main report pages:
  // core subjects first, then non-core; within each group sort by print_order then subject_id
  const allProgRows = [...s2ProgRows, ...s1OnlyRows].sort(compareMypReportRows);



  const progBody = allProgRows.map((row, idx) => {
    // ── S1 data ────────────────────────────────────────────────────────────
    const s1Entry         = s1Map[row.subject_id];
    const s1Score         = s1Entry?.semester_overview != null ? String(s1Entry.semester_overview) : '-';
    const s1NumCriteria   = s1Entry?.numCriteria ?? 0;
    const s1HasConversion = (s1NumCriteria === 4 || s1NumCriteria === 3 || s1NumCriteria === 2);
    const s1Diknas        = s1HasConversion ? getDiknas(true, s1Entry?.criteriaTotal ?? null, s1NumCriteria) : '';

    // ── S2 data ────────────────────────────────────────────────────────────
    const s2Score         = row.semester_overview != null ? String(row.semester_overview) : '-';
    const s2Grades        = row.grades || {};
    const s2Vals          = [s2Grades.A, s2Grades.B, s2Grades.C, s2Grades.D].filter(g => g !== null && g !== undefined);
    const s2Total         = s2Vals.length > 0 ? s2Vals.reduce((a, b) => a + b, 0) : null;
    const s2HasConversion = (s2Vals.length === 4 || s2Vals.length === 3 || s2Vals.length === 2);
    const s2Diknas        = s2HasConversion ? getDiknas(true, s2Total, s2Vals.length) : '';

    // ── Final Grade: average(S1 DIKNAS, S2 DIKNAS) → snap to valid table entry ──
    // 1. Compute raw average (use single semester value if only one exists)
    const s1DiknasNum = s1Diknas !== '' ? parseFloat(s1Diknas) : null;
    const s2DiknasNum = s2Diknas !== '' ? parseFloat(s2Diknas) : null;
    let rawAvg = null;
    if      (s1DiknasNum !== null && s2DiknasNum !== null) rawAvg = (s1DiknasNum + s2DiknasNum) / 2;
    else if (s1DiknasNum !== null)                         rawAvg = s1DiknasNum;
    else if (s2DiknasNum !== null)                         rawAvg = s2DiknasNum;

    let finalScore  = '';
    let finalDiknas = '';
    if (rawAvg !== null) {
      // 2. Round (0.5 rounds up via Math.round)
      const rounded = Math.round(rawAvg);
      // 3. Determine numCriteria: prefer S2 (more recent), fall back to S1
      const nc = s2HasConversion ? s2Vals.length : s1HasConversion ? s1NumCriteria : 4;
      // 4. Snap upward to nearest valid DIKNAS entry → also gives Final IB
      const snapped = snapDiknas(rounded, nc);
      finalDiknas = String(snapped.d);
      finalScore  = String(snapped.ib);
    }

    return [
      String(idx + 1),
      row.subject_name,
      s1Score,    s1Diknas,    // S1 IB | S1 Conversion
      s2Score,    s2Diknas,    // S2 IB | S2 Conversion
      finalScore, finalDiknas, // Final IB (from snap) | Final Conversion
    ];
  });





  // Column widths: must sum to cw (210 - 18 - 18 = 174mm)
  // No | Subjects | S1IB | S1Conv | S2IB | S2Conv | FinalIB | FinalConv
  //  8 |    44    |  16  |   24   |  16  |   24   |   18    |   24      = 174
  autoTable(doc, {
    startY: py,
    head: [[
      { content: 'No',          rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Subjects',    rowSpan: 2, styles: { valign: 'middle' } },
      { content: 'Semester 1\nProgression', colSpan: 2, styles: { halign: 'center' } },
      { content: 'Semester 2\nProgression', colSpan: 2, styles: { halign: 'center' } },
      { content: 'Final Grade', colSpan: 2, styles: { halign: 'center' } },
    ], [
      { content: 'IB\nScores',    styles: { halign: 'center' } },
      { content: 'Conversion',    styles: { halign: 'center' } },
      { content: 'IB\nScores',    styles: { halign: 'center' } },
      { content: 'Conversion',    styles: { halign: 'center' } },
      { content: 'IB\nScores',    styles: { halign: 'center' } },
      { content: 'Conversion',    styles: { halign: 'center' } },
    ]],
    body: progBody,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: { top: 2.5, right: 2, bottom: 2.5, left: 2 },
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],   // plain white, no alternating
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
      valign: 'middle',
      cellPadding: { top: 2, right: 1.5, bottom: 2, left: 1.5 },
    },
    columnStyles: {
      0: { cellWidth: 8,  halign: 'center' },
      1: { cellWidth: 44 },
      2: { cellWidth: 16, halign: 'center' },
      3: { cellWidth: 24, halign: 'center' },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 24, halign: 'center' },
      6: { cellWidth: 18, halign: 'center' },
      7: { cellWidth: 24, halign: 'center' },
    },
    margin: { left: ml, right: mr },
  });

  let afterTableY = doc.lastAutoTable.finalY + 10;

  // ── Academic Status ──
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(17, 24, 39);
  doc.text('Academic Status', ml, afterTableY);
  afterTableY += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(31, 41, 55);
  const statusText = `After the evaluation of academic performance, attendance, and behavior for the academic year ${yearName || ''}, it is hereby confirmed that:`;
  const statusLines = doc.splitTextToSize(statusText, cw);
  statusLines.forEach(line => {
    doc.text(line, ml, afterTableY);
    afterTableY += 4;
  });
  afterTableY += 3;

  // Helper: draw checkbox + optional manual checkmark tick (V shape with lines)
  const drawCheckbox = (x, y, checked) => {
    doc.setDrawColor(0);
    doc.setLineWidth(0.3);
    const sz = 3.5;
    doc.rect(x, y - sz + 0.5, sz, sz);
    if (checked) {
      // Draw a V-shaped tick manually inside the box
      doc.setLineWidth(0.5);
      doc.setDrawColor(0, 0, 0);
      const tx = x + 0.5, ty = y - sz + 0.5;
      doc.line(tx + 0.4, ty + sz * 0.55, tx + sz * 0.38, ty + sz * 0.85);
      doc.line(tx + sz * 0.38, ty + sz * 0.85, tx + sz - 0.3, ty + sz * 0.15);
      doc.setLineWidth(0.3);
    }
  };

  // Checkbox 1: Promoted (checked ✓)
  drawCheckbox(ml, afterTableY, true);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(31, 41, 55);
  const cb1Text = 'The student has met the required standards and is eligible to be promoted to the next grade level';
  const cb1Lines = doc.splitTextToSize(cb1Text, cw - 6);
  cb1Lines.forEach((line, i) => { doc.text(line, ml + 5, afterTableY + (i * 4)); });
  afterTableY += cb1Lines.length * 4 + 2;

  // Checkbox 2: Conditional promotion (unchecked)
  drawCheckbox(ml, afterTableY, false);
  const cb2Text = 'The student is recommended for conditional promotion with required academic support';
  const cb2Lines = doc.splitTextToSize(cb2Text, cw - 6);
  cb2Lines.forEach((line, i) => { doc.text(line, ml + 5, afterTableY + (i * 4)); });
  afterTableY += cb2Lines.length * 4 + 14;

  // Signature Section -- bottom-anchored so labels never overlap footer
  const sigH   = 20;  // mm - height of signature image
  const stampH = 20;  // mm - height of stamp image
  const labelY    = ph - mb;              // role labels: 'Grade Mentor', 'HS Principal'
  const boldNameY = labelY - 6;           // bold name / dots row
  const sigYAbs   = boldNameY - sigH - 5; // top edge of signature images
  const dateY     = sigYAbs - 4;          // 'Surabaya, ...' date line (closer to signatures)

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text(`Surabaya, ${preparedDate}`, pw / 2, dateY, { align: 'center' });

  const colW = cw / 3;
  const col1X = ml + colW / 2;
  const col2X = ml + colW + colW / 2;
  const col3X = ml + colW * 2 + colW / 2;

  // 1. Draw principal signature
  if (unitSignaturePrincipalUrl) {
    try {
      const sigBase64 = await fetchImgBase64(unitSignaturePrincipalUrl);
      if (sigBase64) {
        const sigProps = doc.getImageProperties(sigBase64);
        const sigW = (sigProps.width / sigProps.height) * sigH;
        doc.addImage(sigBase64, detectPdfImgFmt(sigBase64), col3X - sigW / 2, sigYAbs, sigW, sigH, 'sig_principal', 'FAST');
      }
    } catch (e) { /* skip */ }
  }

  // 2. Draw stamp ON TOP -- same Y as signature, shifted right
  if (unitStampUrl) {
    try {
      const stampBase64 = await fetchImgBase64(unitStampUrl);
      if (stampBase64) {
        const stampProps = doc.getImageProperties(stampBase64);
        const stampW = (stampProps.width / stampProps.height) * stampH;
        const stampX = col3X - stampW / 2 + 10;
        doc.addImage(stampBase64, detectPdfImgFmt(stampBase64), stampX, sigYAbs, stampW, stampH, 'school_stamp', 'FAST');
      }
    } catch (e) { /* skip */ }
  }

  // Draw homeroom teacher signature at col2
  if (homeroomSignatureUrl) {
    try {
      const htSigBase64 = await fetchImgBase64(homeroomSignatureUrl);
      if (htSigBase64) {
        const htSigProps = doc.getImageProperties(htSigBase64);
        const htSigW = (htSigProps.width / htSigProps.height) * sigH;
        doc.addImage(htSigBase64, detectPdfImgFmt(htSigBase64), col2X - htSigW / 2, sigYAbs, htSigW, sigH, 'sig_homeroom', 'FAST');
      }
    } catch (e) { /* skip */ }
  }

  // Bold names row
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('....................', col1X, boldNameY, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.text(homeroomTeacherName, col2X, boldNameY, { align: 'center' });
  doc.text(unitPrincipalName || '', col3X, boldNameY, { align: 'center' });

  // Role labels row
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('Parent', col1X, labelY, { align: 'center' });
  doc.text('Grade Mentor', col2X, labelY, { align: 'center' });
  doc.text(unitPrincipalTitle || 'Principal', col3X, labelY, { align: 'center' });

  drawFooter();
}


// ── COMMUNITY PROJECT PAGES ───────────────────────────────────────────────
if (includeCpPage && cpRows.length > 0) {
  for (const row of cpRows) {
    doc.addPage();

    // ── Watermark
    if (logoBase64) {
      try {
        const wmH = 80; const wmProps = doc.getImageProperties(logoBase64);
        const wmW = (wmProps.width / wmProps.height) * wmH;
        doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.07 }));
        doc.addImage(logoBase64, detectPdfImgFmt(logoBase64), (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH, 'ccs_logo', 'FAST');
        doc.restoreGraphicsState();
      } catch (e) {}
    }

    // ── Header: logo + title + school name + divider
    let cpY = mt;
    if (logoBase64) {
      try {
        const logoH = 26; const imgP = doc.getImageProperties(logoBase64);
        const logoW = (imgP.width / imgP.height) * logoH;
        doc.addImage(logoBase64, detectPdfImgFmt(logoBase64), ml, cpY, logoW, logoH, 'ccs_logo', 'FAST');
      } catch (e) {}
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(17, 24, 39);
    doc.text('COMMUNITY PROJECT', pw / 2, cpY + 12, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(107, 114, 128);
    doc.text('Chung Chung Christian School', pw / 2, cpY + 19, { align: 'center' });
    cpY += 30;
    doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.4);
    doc.line(ml, cpY, pw - mr, cpY); cpY += 4;

    // ── Name + Topic info table (single row, Class row removed)
    autoTable(doc, {
      startY: cpY,
      body: [
        [
          { content: 'Name:' },
          { content: studentName.toUpperCase() },
          { content: row.cp_topic ? 'Topic:' : '' },
          { content: row.cp_topic || '' },
        ],
      ],
      theme: 'plain',
      styles: { fontSize: 9, cellPadding: { top: 2, right: 3, bottom: 2, left: 3 }, textColor: [31, 41, 55] },
      columnStyles: {
        0: { cellWidth: 20, fontStyle: 'bold', textColor: [107, 114, 128], cellPadding: { top: 2, right: 3, bottom: 2, left: 0 } },
        1: { cellWidth: 'auto' },
        2: { cellWidth: 20, fontStyle: 'bold', textColor: [107, 114, 128] },
        3: { cellWidth: 'auto' },
      },
      margin: { left: ml, right: mr },
    });
    cpY = doc.lastAutoTable.finalY + 2;

    // ── Subject grades + criterion descriptors table
    const subIconB64 = iconBySubjectId[row.subject_id];
    const mypYr = semester === '1' ? (row.myp_year_s1 || 1) : (row.myp_year_s2 || 1);
    const dKey = row.subject_group_id ? `${row.subject_group_id}_${mypYr}_${parseInt(semester)}` : null;
    const descriptors = dKey ? (descriptorCache[dKey] || null) : null;
    const crNames = criteriaNameCache[row.subject_id] || {};
    const body = []; const meta = [];
    body.push([
      { content: row.subject_name + '\n' + row.teacher_name, styles: { textColor: [255, 255, 255] } },
      row.grades.A !== null ? String(row.grades.A) : '-',
      row.grades.B !== null ? String(row.grades.B) : '-',
      row.grades.C !== null ? String(row.grades.C) : '-',
      row.grades.D !== null ? String(row.grades.D) : '-',
      row.semester_overview !== null ? String(row.semester_overview) : '-'
    ]);
    meta.push({ type: 'subject' });
    body.push([{ content: 'Criterion Descriptors', colSpan: 6, styles: { textColor: [255, 255, 255], cellPadding: { top: 5, right: 2, bottom: 1, left: 2 } } }]);
    meta.push({ type: 'cd_header' });
    const _cpCrW = pw - ml - mr - 6; // must match maxW in didDrawCell (cell.width - 6)
    for (const cr of ['A', 'B', 'C', 'D']) {
      const gradeVal = row.grades[cr]; if (gradeVal === null) continue;
      const crLabel = crNames[cr] ? `${cr}: ${crNames[cr]}` : `Criterion ${cr}`;
      const bMin = descriptors ? gradeToBandMin(gradeVal) : null;
      const descText = (descriptors && bMin) ? (descriptors[cr]?.[bMin] || '').replace(/\bstudent\b/gi, studentFirstName) : '';
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      const descLines = descText ? doc.splitTextToSize(descText, _cpCrW) : [];
      const contentStr = crLabel + (descLines.length ? '\n' + descLines.join('\n') : '');
      // Dynamic bottom space: tighter for shorter descriptors
      const dynBottom   = descLines.length >= 4 ? 5 : 3;
      const minCellHeight = 6 + descLines.length * 5 + dynBottom;
      body.push([{ content: contentStr, colSpan: 6, styles: { textColor: [255, 255, 255], cellPadding: { top: 4, right: 2, bottom: 2, left: 2 }, minCellHeight } }]);
      meta.push({ type: 'criterion', label: crLabel, desc: descText });
    }
    // Justify helper: spread words to fill maxW (last line stays left-aligned)
    const justifyLine = (doc, line, x, y, maxW) => {
      const words = line.split(' ').filter(w => w.length > 0);
      if (words.length <= 1) { doc.text(line, x, y); return; }
      const textW = words.reduce((s, w) => s + doc.getTextWidth(w), 0);
      const gap   = (maxW - textW) / (words.length - 1);
      let curX = x;
      words.forEach(w => { doc.text(w, curX, y); curX += doc.getTextWidth(w) + gap; });
    };
    autoTable(doc, {
      startY: cpY,
      head: [['', 'A', 'B', 'C', 'D', `${semesterLabel}\nProgress\nOverview`]],
      body, theme: 'plain',
      styles: { fontSize: 9, cellPadding: { top: 5, right: 2, bottom: 5, left: 2 }, lineColor: [209, 213, 219], lineWidth: 0.3, overflow: 'linebreak', textColor: [255, 255, 255] },
      headStyles: { fillColor: [255, 255, 255], textColor: [107, 114, 128], fontStyle: 'bold', fontSize: 8, halign: 'center' },
      columnStyles: {
        0: { cellWidth: 'auto', cellPadding: { top: 5, right: 3, bottom: 5, left: 14 } },
        1: { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] },
        2: { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] },
        3: { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] },
        4: { cellWidth: 14, halign: 'center', fontStyle: 'bold', valign: 'top', textColor: [31, 41, 55] },
        5: { cellWidth: 22, halign: 'center', fontStyle: 'bold', textColor: [31, 41, 55], valign: 'top' }
      },
      tableLineColor: [209, 213, 219], tableLineWidth: 0.3,
      margin: { left: ml, right: mr, top: mt, bottom: mb },
      rowPageBreak: 'avoid',
      didDrawCell: (data) => {
        if (data.cell.section !== 'body') return;
        const m = meta[data.row.index]; if (!m) return;
        if (m.type === 'subject') {
          if (data.column.index !== 0) return;
          const cx = data.cell.x; const cy = data.cell.y;
          if (subIconB64) { try { doc.addImage(subIconB64, detectPdfImgFmt(subIconB64), cx + 2, cy + 4, 8, 8, `subj_icon_${row.subject_id}`, 'FAST'); } catch (_e) {} }
          else { drawLetterAvatar(cx + 2, cy + 4, row.subject_name.charAt(0).toUpperCase()); }
          doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(30, 58, 95);
          doc.text(row.subject_name, cx + 14, cy + 8);
          doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(107, 114, 128);
          doc.text(row.teacher_name, cx + 14, cy + 14);
        } else if (m.type === 'cd_header') {
          if (data.column.index !== 0) return;
          const cx = data.cell.x + 2; const cy = data.cell.y + data.cell.height / 2 + 1;
          doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(107, 114, 128);
          doc.text('Criterion Descriptors', cx, cy);
        } else if (m.type === 'criterion') {
          if (data.column.index !== 0) return;
          const lx   = data.cell.x + 3; // left x — matches teacher comment left padding
          const cy   = data.cell.y;
          const maxW = data.cell.width - 6;
          // Criterion label — bold, left-aligned
          doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(17, 24, 39);
          doc.text(m.label, lx, cy + 5);
          if (m.desc) {
            doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(17, 24, 39);
            const dLines = doc.splitTextToSize(m.desc, maxW);
            // Justify all lines except the last (last line stays left-aligned)
            let ty = cy + 11;
            dLines.forEach((dl, i) => {
              if (i < dLines.length - 1) justifyLine(doc, dl, lx, ty, maxW);
              else                        doc.text(dl, lx, ty);
              ty += 5;
            });
          }
        } else if (m.type === 'comment') {
          if (data.column.index !== 0) return;
          const cx = data.cell.x + 2; const cy = data.cell.y; const maxW = data.cell.width - 4;
          doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(17, 24, 39);
          const cLines = doc.splitTextToSize(m.text, maxW);
          const lineH = 5; const blockH = (cLines.length - 1) * lineH;
          let ty = cy + Math.max(5, (data.cell.height - blockH) / 2);
          cLines.forEach(cl => { doc.text(cl, cx, ty); ty += lineH; });
        }
      },
      didDrawPage: () => { drawFooter(); },
    });
    // Comment — separate block with same 5 mm line height as criterion descriptors
    if (row.comment) {
      const _cmtMaxW = pw - ml - mr - 6; // match didDrawCell maxW
      const cpCommentChunks = measureCommentChunks(row.comment, _cmtMaxW);
      autoTable(doc, {
        startY: doc.lastAutoTable.finalY,
        body: cpCommentChunks.map((chunk) => [{
          content: '',
          styles: {
            fontSize: 9,
            cellPadding: { top: 4, right: 3, bottom: 4, left: 3 },
            minCellHeight: chunk.minCellHeight,
          }
        }]),
        theme: 'plain',
        styles: { overflow: 'linebreak', lineColor: [209, 213, 219], lineWidth: 0.3 },
        tableLineColor: [209, 213, 219], tableLineWidth: 0.3,
        margin: { left: ml, right: mr, top: mt, bottom: mb },
        rowPageBreak: 'avoid',
        didDrawCell: (data) => {
          if (data.column.index !== 0) return;
          const chunk = cpCommentChunks[data.row.index];
          if (!chunk) return;
          const cx   = data.cell.x + 3;
          const maxW = data.cell.width - 6;
          doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(31, 41, 55);
          const cLines = chunk.lines;
          const blockH = (cLines.length - 1) * COMMENT_LINE_H;
          // Justify all lines except the last — matches criterion descriptor style
          let ty = data.cell.y + Math.max(6.5, (data.cell.height - blockH) / 2 + 1.0);
          cLines.forEach((cl, i) => {
            const isShort = doc.getTextWidth(cl.trimEnd()) < maxW * 0.75;
            if (i < cLines.length - 1 && !isShort) justifyLine(doc, cl, cx, ty, maxW);
            else                                    doc.text(cl, cx, ty);
            ty += COMMENT_LINE_H;
          });
        },
        didDrawPage: () => { drawFooter(); },
      });
    }
    // Boundaries table
    const cpNumCr = ['A','B','C','D'].filter(c => row.grades[c] !== null).length;
    const cpScale = cpNumCr / 4;
    const cpBounds = (row.custom_grade_boundaries?.length === 6)
      ? row.custom_grade_boundaries
      : [5,9,14,18,23,27].map(v => Math.round(v * cpScale));
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY,
      head: [['', '1', '2', '3', '4', '5', '6', '7']],
      body: [['Boundaries',
        `0\u2013${cpBounds[0]}`, `${cpBounds[0]+1}\u2013${cpBounds[1]}`,
        `${cpBounds[1]+1}\u2013${cpBounds[2]}`, `${cpBounds[2]+1}\u2013${cpBounds[3]}`,
        `${cpBounds[3]+1}\u2013${cpBounds[4]}`, `${cpBounds[4]+1}\u2013${cpBounds[5]}`,
        `${cpBounds[5]+1}\u2013${cpNumCr * 8}`
      ]],
      theme: 'plain',
      styles: { fontSize: 8, cellPadding: { top: 3, right: 2, bottom: 3, left: 2 }, lineColor: [209, 213, 219], lineWidth: 0.3, textColor: [31, 41, 55] },
      headStyles: { fillColor: [255, 255, 255], textColor: [107, 114, 128], fontStyle: 'normal', fontSize: 8, halign: 'center', cellPadding: { top: 2, right: 2, bottom: 2, left: 2 } },
      columnStyles: { 0: { fontStyle: 'bold', textColor: [107, 114, 128], halign: 'left' } },
      tableLineColor: [209, 213, 219], tableLineWidth: 0.3,
      margin: { left: ml, right: mr, top: mt, bottom: mb },
      rowPageBreak: 'avoid',
      didDrawPage: () => { drawFooter(); },
    });
    // footer drawn by boundaries table's didDrawPage
  }
}


// ── HEALTH REPORT CARD PAGE ───────────────────────────────────────────────
if (healthData) {
  doc.addPage();
  const isMypReport = healthData.reportType === 'MYP';
  const mypHealthCfg = isMypReport ? normalizeMypHealthConfig(healthData.columnConfig) : null;

  if (logoBase64) {
    try {
      const wmH = 80;
      const wmProps = doc.getImageProperties(logoBase64);
      const wmW = (wmProps.width / wmProps.height) * wmH;
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity: 0.07 }));
      doc.addImage(logoBase64, detectPdfImgFmt(logoBase64), (pw - wmW) / 2, (ph - wmH) / 2, wmW, wmH, 'ccs_logo', 'FAST');
      doc.restoreGraphicsState();
    } catch (e) {}
  }

  let hy = mt;

  let hLogoW = 0;
  if (logoBase64) {
    try {
      const logoH = 26;
      const imgP = doc.getImageProperties(logoBase64);
      hLogoW = (imgP.width / imgP.height) * logoH;
      doc.addImage(logoBase64, detectPdfImgFmt(logoBase64), ml, hy, hLogoW, logoH, 'ccs_logo', 'FAST');
    } catch (e) {}
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(17, 24, 39);
  doc.text((isMypReport ? 'MYP ' : 'PYP ') + 'HEALTH REPORT CARD', pw / 2, hy + 12, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text('Chung Chung Christian School', pw / 2, hy + 19, { align: 'center' });
  hy += 30;
  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.4);
  doc.line(ml, hy, pw - mr, hy);
  hy += 4;

  autoTable(doc, {
    startY: hy,
    body: [
      ['Name:', studentName.toUpperCase()],
      ['DOB:', studentDOB],
      ['Class:', kelasName + ' - ' + yearName + ' ' + semesterLabel],
      ['Allergy:', healthData.allergy || '-'],
    ],
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: { top: 2, right: 3, bottom: 2, left: 3 }, lineColor: [209, 213, 219], lineWidth: 0.3, textColor: [31, 41, 55] },
    columnStyles: { 0: { cellWidth: 28, fontStyle: 'bold', textColor: [107, 114, 128] }, 1: { cellWidth: 'auto' } },
    margin: { left: ml, right: mr },
  });
  hy = doc.lastAutoTable.finalY + 5;

  const hHalfW = (cw - 4) / 2;
  const H_BLUE = [37, 99, 235];
  const H_HEAD_BG = [219, 234, 254];
  const H_HEAD_TX = [30, 64, 175];

  const drawHdr = (x, y, w, label) => {
    doc.setFillColor(...H_BLUE);
    doc.rect(x, y, w, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text(label, x + w / 2, y + 4.8, { align: 'center' });
  };

  drawHdr(ml, hy, hHalfW, isMypReport ? 'CLINICAL & PHYSICAL CHECK' : 'PHYSICAL CHECK');
  drawHdr(ml + hHalfW + 4, hy, hHalfW, 'GROWTH DEVELOPMENT');
  hy += 7;

  if (isMypReport) {
    const pcSpec = getMypPdfPhysicalSpec(mypHealthCfg);
    if (pcSpec.isEmpty) {
      autoTable(doc, {
        startY: hy,
        head: [['STATUS']],
        body: [['No physical examination']],
        theme: 'grid',
        styles: { fontSize: 7, cellPadding: 2, textColor: [107, 114, 128], fontStyle: 'italic', halign: 'center', lineColor: [209, 213, 219], lineWidth: 0.3 },
        headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5 },
        tableWidth: hHalfW,
        margin: { left: ml, right: pw - ml - hHalfW },
      });
    } else {
      autoTable(doc, {
        startY: hy,
        head: pcSpec.head,
        body: healthData.physicalChecks.length > 0 ? healthData.physicalChecks.map(pcSpec.mapRow) : [pcSpec.emptyRow],
        theme: 'grid',
        styles: { fontSize: pcSpec.fontSize, cellPadding: pcSpec.cellPadding, textColor: [31,41,55], lineColor: [209,213,219], lineWidth: 0.3 },
        headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: pcSpec.headFontSize },
        tableWidth: hHalfW,
        margin: { left: ml, right: pw - ml - hHalfW },
      });
    }
  } else {
    // PYP Health Report (Nursery: Sem 1 = Ear, Hair, Nails, Dental; Sem 2 = None. Non-Nursery: Sem 1 = Eye, Ear, Dental, BLOOD PRESSURE; Sem 2 = Ear)
    const isSemester2 = semesterLabel?.includes('2') || String(healthData?.semester) === '2' || String(semester) === '2';
    const isNursery = Boolean(healthData?.isNursery || healthData?.is_nursery);
    let pcHead, pcRows, pcColStyles;

    if (isNursery) {
      if (isSemester2) {
        pcHead = [['STATUS']];
        pcRows = [['No physical examination in Semester 2']];
        pcColStyles = { 0: { halign: 'center', textColor: [107, 114, 128], fontStyle: 'italic' } };
      } else {
        pcHead = [['MONTH', 'EAR', 'HAIR', 'NAILS', 'DENTAL']];
        pcRows = healthData.physicalChecks.length > 0 ? healthData.physicalChecks.map(r => [
          r.month || '',
          r.ear || '',
          r.hair || '',
          r.nails || '',
          r.dental || ''
        ]) : [['', '', '', '', '']];
        pcColStyles = { 0: { halign: 'center' }, 1: { halign: 'center' }, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'center' } };
      }
    } else {
      pcHead = isSemester2 ? [['MONTH', 'EAR']] : [['MONTH', 'EYE', 'EAR', 'DENTAL', 'BLOOD PRESSURE']];
      pcRows = healthData.physicalChecks.length > 0 ? healthData.physicalChecks.map(r => (
        isSemester2
          ? [r.month || '', r.ear || '']
          : [r.month || '', r.eye || '', r.ear || '', r.dental || '', r.blood_pressure || '']
      )) : [isSemester2 ? ['', ''] : ['','','','','']];
      pcColStyles = isSemester2
        ? { 0: { cellWidth: 24, halign: 'center' }, 1: { halign: 'center' } }
        : { 0: { halign: 'center' }, 1: { halign: 'center' }, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'center' } };
    }

    autoTable(doc, {
      startY: hy,
      head: pcHead,
      body: pcRows,
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 2, textColor: [31,41,55], lineColor: [209,213,219], lineWidth: 0.3 },
      headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5 },
      columnStyles: pcColStyles,
      tableWidth: hHalfW,
      margin: { left: ml, right: pw - ml - hHalfW },
    });
  }
  const hPcY = doc.lastAutoTable.finalY;

  const isNurseryClass = Boolean(healthData?.isNursery || healthData?.is_nursery);
  if (isMypReport) {
    const gdSpec = getMypPdfGrowthSpec(mypHealthCfg);
    if (gdSpec.isEmpty) {
      autoTable(doc, {
        startY: hy,
        head: [['STATUS']],
        body: [['No growth measurement']],
        theme: 'grid',
        styles: { fontSize: 7, cellPadding: 2, textColor: [107, 114, 128], fontStyle: 'italic', halign: 'center', lineColor: [209, 213, 219], lineWidth: 0.3 },
        headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5 },
        tableWidth: hHalfW,
        margin: { left: ml + hHalfW + 4, right: mr },
      });
    } else {
      autoTable(doc, {
        startY: hy,
        head: gdSpec.head,
        body: healthData.growthRecords.length > 0 ? healthData.growthRecords.map(gdSpec.mapRow) : [gdSpec.emptyRow],
        theme: 'grid',
        styles: { fontSize: 7, cellPadding: 2, textColor: [31,41,55], lineColor: [209,213,219], lineWidth: 0.3 },
        headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5 },
        tableWidth: hHalfW,
        margin: { left: ml + hHalfW + 4, right: mr },
      });
    }
  } else {
    autoTable(doc, {
      startY: hy,
      head: isNurseryClass
        ? [['MONTH', 'WEIGHT (kg)', 'HEIGHT (cm)', 'HC (cm)']]
        : [['MONTH', 'WEIGHT (kg)', 'HEIGHT (cm)']],
      body: healthData.growthRecords.length > 0 ? healthData.growthRecords.map(r => (
        isNurseryClass
          ? [r.month || '', r.weight != null ? String(r.weight) : '', r.height != null ? String(r.height) : '', r.head_circumference != null ? String(r.head_circumference) : (r.hc != null ? String(r.hc) : '')]
          : [r.month || '', r.weight != null ? String(r.weight) : '', r.height != null ? String(r.height) : '']
      )) : [isNurseryClass ? ['','','',''] : ['','','']],
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 2, textColor: [31,41,55], lineColor: [209,213,219], lineWidth: 0.3 },
      headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 6.5 },
      columnStyles: isNurseryClass
        ? { 0: { halign: 'center' }, 1: { halign: 'center' }, 2: { halign: 'center' }, 3: { halign: 'center' } }
        : {},
      tableWidth: hHalfW,
      margin: { left: ml + hHalfW + 4, right: mr },
    });
  }
  hy = Math.max(hPcY, doc.lastAutoTable.finalY) + 5;

  if (!isMypReport || mypHealthCfg.show_immunization !== false) {
    drawHdr(ml, hy, cw, 'IMMUNIZATION');
    hy += 7;
    autoTable(doc, {
      startY: hy,
      head: [['TYPE', 'DATE']],
      body: healthData.immunizations.length > 0 ? healthData.immunizations.map(r => [r.type||'', r.date ? new Date(r.date).toLocaleDateString('en-GB') : '']) : [['','']],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, textColor: [31,41,55], lineColor: [209,213,219], lineWidth: 0.3 },
      headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 7 },
      columnStyles: { 0: { cellWidth: cw * 0.65 }, 1: { cellWidth: cw * 0.35 } },
      margin: { left: ml, right: mr },
    });
    hy = doc.lastAutoTable.finalY + 5;
  }

  if (!isMypReport || mypHealthCfg.show_health_record !== false) {
    drawHdr(ml, hy, cw, 'HEALTH RECORD');
    hy += 7;
    autoTable(doc, {
      startY: hy,
      head: [['MONTH', 'DATE', 'CHRONOLOGY', 'TREATMENT']],
      body: healthData.healthRecords.length > 0 ? healthData.healthRecords.map(r => [r.month||'', r.date_day!=null?r.date_day:'', r.chronology||'', r.treatment||'']) : [['','','','']],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, textColor: [31,41,55], lineColor: [209,213,219], lineWidth: 0.3, overflow: 'linebreak' },
      headStyles: { fillColor: H_HEAD_BG, textColor: H_HEAD_TX, fontStyle: 'bold', fontSize: 7 },
      columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 14 }, 2: { cellWidth: 'auto' }, 3: { cellWidth: 44 } },
      margin: { left: ml, right: mr },
    });
    hy = doc.lastAutoTable.finalY + 5;
  }

  // ── Notes (left) + Signature (right) side by side ──────────────────────
  const hRepDate = unitReportDate
    ? new Date(unitReportDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  const notesColW = cw * 0.57;
  const sigColW   = cw * 0.38;
  const sigColX   = ml + cw - sigColW;
  const hSigCX    = sigColX + sigColW / 2;

  // Estimate section height based on notes content
  const notesTextW = notesColW - 10;
  const notesLines = healthData.notes
    ? doc.splitTextToSize(healthData.notes.toUpperCase(), notesTextW)
    : [];
  const sectionH = Math.max(notesLines.length * 5 + 16, 55);

  // LEFT: Notes header + box
  if (healthData.notes) {
    drawHdr(ml, hy, notesColW, 'NOTES');
    const nbY = hy + 7;
    doc.setFillColor(249, 250, 251);
    const nbH = sectionH - 7;
    doc.rect(ml, nbY, notesColW, nbH, 'F');
    doc.setDrawColor(209, 213, 219);
    doc.setLineWidth(0.3);
    doc.rect(ml, nbY, notesColW, nbH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(31, 41, 55);
    let ny = nbY + 5;
    notesLines.forEach(line => { doc.text(line, ml + 5, ny); ny += 5; });
  }

  // RIGHT: Date + signature + stamp + name
  const sigStartY = hy;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text('Surabaya, ' + hRepDate, hSigCX, sigStartY + 5, { align: 'center' });

  const sigImgY = sigStartY + 10;
  if (nurseSignatureUrl) {
    try {
      const nSigB64 = await fetchImgBase64(nurseSignatureUrl);
      if (nSigB64) {
        const nsH = 18;
        const nsProp = doc.getImageProperties(nSigB64);
        const nsW = (nsProp.width / nsProp.height) * nsH;
        doc.addImage(nSigB64, detectPdfImgFmt(nSigB64), hSigCX - nsW / 2, sigImgY, nsW, nsH, 'sig_nurse', 'FAST');
      }
    } catch (e) {}
  }
  if (unitStampUrl) {
    try {
      const stB64 = await fetchImgBase64(unitStampUrl);
      if (stB64) {
        const stH = 20;
        const stProp = doc.getImageProperties(stB64);
        const stW = (stProp.width / stProp.height) * stH;
        doc.addImage(stB64, detectPdfImgFmt(stB64), hSigCX - stW / 2 + 8, sigImgY, stW, stH, 'school_stamp', 'FAST');
      }
    } catch (e) {}
  }

  // Place name just below the stamp (sigImgY + stamp height 20 + 4mm gap)
  const nameY = sigImgY + 20 + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text(nurseName || '....................', hSigCX, nameY, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('(School Nurse)', hSigCX, nameY + 5, { align: 'center' });

  hy += sectionH + 4;

  drawFooter();
}
  const pdfBlob = doc.output('blob');
  return pdfBlob;
};

// Resolve effective MYP stamp URL: explicit class stamp_level ('SMP'|'SMA') takes priority;
// otherwise Grade 10-12 defaults to SMA (uses stamp_url_sma only, never falls back to SMP stamp).
const resolveMypStampUrl = ({ kelasName = '', stampLevel = null, stampUrlSmp = null, stampUrlSma = null }) => {
  const normalized = String(stampLevel || '').trim().toUpperCase();
  const effectiveLevel = (normalized === 'SMA' || normalized === 'SMP')
    ? normalized
    : (/\b(grade|kelas|g)\s*(10|11|12)\b/i.test(String(kelasName || '')) ? 'SMA' : 'SMP');
  return effectiveLevel === 'SMA' ? (stampUrlSma || null) : (stampUrlSmp || null);
};

export const fetchStudentReportData = async ({
  reportFilters,
  reportStudents,
  reportKelasOptions,
  reportYears,
  includeCpPage = true
}) => {
  if (!reportFilters?.kelas || !reportFilters?.student) {
    throw new Error('Silakan pilih kelas dan siswa terlebih dahulu');
  }

  const studentId = parseInt(reportFilters.student);
  const kelasId = parseInt(reportFilters.kelas);

  const student = reportStudents.find(s => s.detail_siswa_id === studentId);
  const studentName = student?.nama || 'Unknown';
  const studentFirstName = studentName.split(' ')[0] || studentName;
  const kelasName = reportKelasOptions.find(k => k.kelas_id === kelasId)?.kelas_nama || '';
  const yearName = reportYears.find(y => y.year_id === parseInt(reportFilters.year))?.year_name || '';
  const semester = reportFilters.semester || '1';
  const semesterLabel = semester === '1' ? 'Semester 1' : 'Semester 2';

  // Fetch kelas info for homeroom teacher + unit + stamp_level (with pre-migration fallback)
  let kelasData = null;
  {
    const { data, error } = await supabase
      .from('kelas')
      .select('kelas_user_id, kelas_unit_id, kelas_nama, stamp_level')
      .eq('kelas_id', kelasId)
      .single();
    if (error && (error.code === '42703' || String(error.message || '').includes('stamp_level'))) {
      const { data: fb } = await supabase
        .from('kelas')
        .select('kelas_user_id, kelas_unit_id, kelas_nama')
        .eq('kelas_id', kelasId)
        .single();
      kelasData = fb;
    } else {
      kelasData = data;
    }
  }

  let homeroomTeacherName = '-';
  let homeroomSignatureUrl = null;
  if (kelasData?.kelas_user_id) {
    const { data: htData } = await supabase
      .from('users')
      .select('user_nama_depan, user_nama_belakang, signature_url')
      .eq('user_id', kelasData.kelas_user_id)
      .single();
    if (htData) {
      homeroomTeacherName = `${htData.user_nama_depan} ${htData.user_nama_belakang}`.trim();
      homeroomSignatureUrl = htData.signature_url || null;
    }
  }

  // Fetch report settings (principal name/title/greeting/date/stamps) per unit + year
  let unitPrincipalName = '';
  let unitPrincipalTitle = '';
  let unitGreeting = null;
  let unitReportDate = null;
  let unitSignaturePrincipalUrl = null;
  let unitStampUrl = null;
  if (kelasData?.kelas_unit_id && reportFilters.year) {
    let rsData = null;
    const { data, error } = await supabase
      .from('report_settings')
      .select('principal_name, principal_title, report_greeting_s1, report_greeting_s2, report_date_s1, report_date_s2, signature_principal_url, stamp_url, stamp_url_sma')
      .eq('unit_id', kelasData.kelas_unit_id)
      .eq('year_id', parseInt(reportFilters.year))
      .single();
    if (error && (error.code === '42703' || String(error.message || '').includes('stamp_url_sma'))) {
      const { data: fb } = await supabase
        .from('report_settings')
        .select('principal_name, principal_title, report_greeting_s1, report_greeting_s2, report_date_s1, report_date_s2, signature_principal_url, stamp_url')
        .eq('unit_id', kelasData.kelas_unit_id)
        .eq('year_id', parseInt(reportFilters.year))
        .single();
      rsData = fb;
    } else {
      rsData = data;
    }
    if (rsData) {
      if (rsData.principal_name) unitPrincipalName = rsData.principal_name;
      if (rsData.principal_title) unitPrincipalTitle = rsData.principal_title;
      const greetingKeyS = semester === '2' ? 'report_greeting_s2' : 'report_greeting_s1';
      unitGreeting = rsData[greetingKeyS] || rsData.report_greeting_s1 || null;
      unitSignaturePrincipalUrl = rsData.signature_principal_url || null;
      unitStampUrl = resolveMypStampUrl({
        kelasName: kelasData?.kelas_nama || kelasName,
        stampLevel: kelasData?.stamp_level,
        stampUrlSmp: rsData.stamp_url,
        stampUrlSma: rsData.stamp_url_sma,
      });
      const rawDate = semester === '1' ? rsData.report_date_s1 : rsData.report_date_s2;
      if (rawDate) unitReportDate = rawDate;
    }
  }

  // Fetch detail_kelas with subject info + icon
  const { data: detailKelasData, error: dkError } = await supabase
    .from('detail_kelas')
    .select(`
      detail_kelas_id,
      detail_kelas_subject_id,
      teacher_user_id,
      myp_year_s1,
      myp_year_s2,
      subject:detail_kelas_subject_id (
        subject_id,
        subject_name,
        subject_user_id,
        subject_icon,
        core_subject,
        print_order,
        include_in_print,
        subject_group_id,
        custom_grade_boundaries,
        is_community_project
      )
    `)
    .eq('detail_kelas_kelas_id', kelasId);

  if (dkError) throw dkError;

  // Get student's user_id for subject_comment lookup
  const { data: detailSiswaData } = await supabase
    .from('detail_siswa')
    .select('detail_siswa_user_id')
    .eq('detail_siswa_id', studentId)
    .single();
  const studentUserId = detailSiswaData?.detail_siswa_user_id;

  // Fetch mentor comment (attendance + comment text)
  let mentorComment = { absent: 0, present: 0, late: 0, sick: 0, excused: 0, comment_text: '' };
  if (studentUserId) {
    const { data: mentorData } = await supabase
      .from('mentor_comment')
      .select('absent, present, late, sick, excused, comment_text')
      .eq('kelas_id', kelasId)
      .eq('student_user_id', studentUserId)
      .eq('semester', parseInt(semester))
      .single();
    if (mentorData) {
      mentorComment = {
        absent: mentorData.absent ?? 0,
        present: mentorData.present ?? 0,
        late: mentorData.late ?? 0,
        sick: mentorData.sick ?? 0,
        excused: mentorData.excused ?? 0,
        comment_text: mentorData.comment_text || ''
      };
    }
  }

  // Fetch student DOB + resign_date and daily homeroom attendance in parallel
  let studentDOB = '-';
  let studentResignDate = null;
  const yearObj = reportYears.find(y => y.year_id === parseInt(reportFilters.year)) || yearName;
  const [studentUserRes, semesterAttMap] = await Promise.all([
    studentUserId
      ? supabase
          .from('users')
          .select('user_tanggal_lahir, resign_date')
          .eq('user_id', studentUserId)
          .single()
      : Promise.resolve({ data: null }),
    fetchSemesterAttendanceByStudent({
      kelasId,
      yearInfo: yearObj,
      semester,
      detailSiswaId: studentId
    })
  ]);
  const studentUserData = studentUserRes?.data;
  if (studentUserData) {
    if (studentUserData.user_tanggal_lahir) {
      studentDOB = new Date(studentUserData.user_tanggal_lahir).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    }
    studentResignDate = studentUserData.resign_date || null;
  }

  const autoAtt = computeAttendanceBadgesFromRows(semesterAttMap.get(studentId) || [], studentResignDate);
  if (autoAtt.totalRows > 0) {
    mentorComment = {
      ...mentorComment,
      absent: autoAtt.absent,
      present: autoAtt.present,
      late: autoAtt.late,
      sick: autoAtt.sick,
      excused: autoAtt.excused,
    };
  }

  // Fetch health report data
  let healthData = null;
  if (studentUserId && reportFilters.year) {
    const { data: hrCard } = await supabase
      .from('health_report_card')
      .select('*')
      .eq('student_user_id', studentUserId)
      .eq('year_id', parseInt(reportFilters.year))
      .eq('semester', parseInt(semester))
      .maybeSingle();
    if (hrCard) {
      const hrReportType = hrCard.report_type || 'MYP';
      const [pc, gd, imm, hr, colCfg] = await Promise.all([
        supabase.from('health_physical_check').select('*').eq('health_report_id', hrCard.id).order('id'),
        supabase.from('health_growth_development').select('*').eq('health_report_id', hrCard.id).order('id'),
        supabase.from('health_immunization').select('*').eq('health_report_id', hrCard.id).order('id'),
        supabase.from('health_record').select('*').eq('health_report_id', hrCard.id).order('id'),
        hrReportType === 'MYP'
          ? fetchMypHealthColumnConfig(supabase, {
              yearId: reportFilters.year,
              kelasId: hrCard.kelas_id || reportFilters.kelas,
              semester,
            })
          : Promise.resolve(null),
      ]);
      healthData = {
        allergy: hrCard.allergy || '',
        notes: hrCard.notes || '',
        reportType: hrReportType,
        physicalChecks: pc.data || [],
        growthRecords: gd.data || [],
        immunizations: imm.data || [],
        healthRecords: hr.data || [],
        columnConfig: colCfg,
      };
    }
  }

  // Fetch nurse
  let nurseName = '';
  let nurseSignatureUrl = null;
  {
    const { data: nurseRoles } = await supabase.from('role').select('role_id').eq('is_nurse', true);
    if (nurseRoles && nurseRoles.length > 0) {
      const nurseRoleIds = nurseRoles.map(r => r.role_id);
      const { data: nurseUser } = await supabase
        .from('users').select('user_nama_depan, user_nama_belakang, signature_url')
        .in('user_role_id', nurseRoleIds).limit(1).single();
      if (nurseUser) {
        nurseName = (nurseUser.user_nama_depan + ' ' + nurseUser.user_nama_belakang).trim();
        nurseSignatureUrl = nurseUser.signature_url || null;
      }
    }
  }

  // Load downscaled logo once (reused across all PDF pages via alias)
  const logoBase64 = (await loadOptimizedPdfImage('/images/login-logo.png', { maxDim: 480 })) || '';

  const mergedConfigs = await fetchMergedSubjectsForClass(supabase, kelasId);
  const sourceMetaBySubjectId = new Map();
  const commentBySubjectId = new Map();
  let reportRows = [];

  for (const dk of detailKelasData || []) {
    if (!dk.subject) continue;
    if (dk.subject.include_in_print === false) continue;

    // Fetch real teaching teacher name (Priority: detail_kelas.teacher_user_id -> subject.subject_user_id)
    let teacherName = '-';
    const targetUserId = dk.teacher_user_id || dk.subject?.subject_user_id;
    if (targetUserId) {
      const { data: teacherData } = await supabase
        .from('users')
        .select('user_nama_depan, user_nama_belakang')
        .eq('user_id', targetUserId)
        .maybeSingle();
      if (teacherData) {
        teacherName = `${teacherData.user_nama_depan || ''} ${teacherData.user_nama_belakang || ''}`.trim();
      }
    }
    sourceMetaBySubjectId.set(Number(dk.subject.subject_id), {
      teacher_name: teacherName,
      subject_icon: dk.subject.subject_icon || null,
    });

    const isCpSubject = dk.subject.is_community_project === true;
    const semestersToQuery = isCpSubject ? [0] : [parseInt(semester)];
    const { data: assessmentsData, error: aError } = await supabase
      .from('assessment')
      .select('assessment_id')
      .eq('assessment_detail_kelas_id', dk.detail_kelas_id)
      .in('assessment_status', [0, 1, 3])
      .in('assessment_semester', semestersToQuery);

    if (aError) continue;

    const assessmentIds = (assessmentsData || []).map(a => a.assessment_id);

    let grades = { A: null, B: null, C: null, D: null };
    let semesterOverview = null;

    if (assessmentIds.length > 0) {
      const { data: gradesData, error: gError } = await supabase
        .from('assessment_grades')
        .select('criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade, final_grade, cp_topic')
        .eq('detail_siswa_id', studentId)
        .in('assessment_id', assessmentIds);

      if (!gError && gradesData && gradesData.length > 0) {
        const allA = gradesData.map(g => g.criterion_a_grade).filter(g => g !== null);
        const allB = gradesData.map(g => g.criterion_b_grade).filter(g => g !== null);
        const allC = gradesData.map(g => g.criterion_c_grade).filter(g => g !== null);
        const allD = gradesData.map(g => g.criterion_d_grade).filter(g => g !== null);

        grades.A = allA.length > 0 ? Math.round(allA.reduce((a, b) => a + b, 0) / allA.length) : null;
        grades.B = allB.length > 0 ? Math.round(allB.reduce((a, b) => a + b, 0) / allB.length) : null;
        grades.C = allC.length > 0 ? Math.round(allC.reduce((a, b) => a + b, 0) / allC.length) : null;
        grades.D = allD.length > 0 ? Math.round(allD.reduce((a, b) => a + b, 0) / allD.length) : null;

        const criteriaValues = [grades.A, grades.B, grades.C, grades.D].filter(g => g !== null);
        if (criteriaValues.length > 0) {
          const total = criteriaValues.reduce((a, b) => a + b, 0);
          const customBounds = dk.subject.custom_grade_boundaries;
          const scale = criteriaValues.length / 4;
          const b = (customBounds && customBounds.length === 6)
            ? customBounds
            : [5, 9, 14, 18, 23, 27].map(v => Math.round(v * scale));
          if (total <= b[0]) semesterOverview = 1;
          else if (total <= b[1]) semesterOverview = 2;
          else if (total <= b[2]) semesterOverview = 3;
          else if (total <= b[3]) semesterOverview = 4;
          else if (total <= b[4]) semesterOverview = 5;
          else if (total <= b[5]) semesterOverview = 6;
          else semesterOverview = 7;
        }
      }
    }

    const cpTopic = isCpSubject && assessmentIds.length > 0
      ? (await supabase
          .from('assessment_grades')
          .select('cp_topic')
          .eq('detail_siswa_id', studentId)
          .in('assessment_id', assessmentIds)
          .not('cp_topic', 'is', null)
          .limit(1)
          .maybeSingle()
        ).data?.cp_topic || ''
      : '';

    let comment = '';
    if (studentUserId) {
      const commentSemester = isCpSubject ? 0 : parseInt(semester);
      const { data: commentData } = await supabase
        .from('subject_comment')
        .select('comment_text')
        .eq('subject_id', dk.subject.subject_id)
        .eq('kelas_id', kelasId)
        .eq('student_user_id', studentUserId)
        .eq('semester', commentSemester)
        .single();
      comment = commentData?.comment_text || '';
    }
    commentBySubjectId.set(Number(dk.subject.subject_id), comment);

    const hasGrades = grades.A !== null || grades.B !== null || grades.C !== null || grades.D !== null || semesterOverview !== null;
    if (!hasGrades) continue;

    reportRows.push({
      subject_id: dk.subject.subject_id,
      subject_name: dk.subject.subject_name,
      subject_icon: dk.subject.subject_icon || null,
      core_subject: dk.subject.core_subject || false,
      is_community_project: dk.subject.is_community_project || false,
      print_order: dk.subject.print_order ?? 0,
      teacher_name: teacherName,
      grades,
      semester_overview: semesterOverview,
      comment,
      subject_group_id: dk.subject.subject_group_id || null,
      myp_year_s1: dk.myp_year_s1 || 1,
      myp_year_s2: dk.myp_year_s2 || 1,
      custom_grade_boundaries: dk.subject.custom_grade_boundaries || null,
      cp_topic: cpTopic || ''
    });
  }

  reportRows = applyMergedSubjectsToReportRows({
    reportRows,
    mergedConfigs,
    commentBySubjectId,
    sourceMetaBySubjectId,
  });

  if (reportRows.length === 0) {
    throw new Error('Tidak ada data report untuk siswa ini');
  }

  const iconCache = {};
  const iconBySubjectId = {};
  for (let i = 0; i < reportRows.length; i++) {
    if (reportRows[i].subject_icon) {
      const b64 = await loadOptimizedPdfImage(reportRows[i].subject_icon, { maxDim: 128 });
      iconCache[i] = b64;
      iconBySubjectId[reportRows[i].subject_id] = b64;
    }
  }

  const criteriaNameCache = {};
  const descriptorCache = {};
  for (const row of reportRows) {
    if (!criteriaNameCache[row.subject_id]) {
      const criteriaSubjectId = row.criteria_source_subject_id || row.subject_id;
      const { data: crData } = await supabase
        .from('criteria')
        .select('code, name')
        .eq('subject_id', criteriaSubjectId)
        .order('code');
      criteriaNameCache[row.subject_id] = {};
      (crData || []).forEach(c => { criteriaNameCache[row.subject_id][c.code] = c.name; });
    }
    if (row.subject_group_id) {
      const mypYr = semester === '1' ? (row.myp_year_s1 || 1) : (row.myp_year_s2 || 1);
      const semInt = parseInt(semester);
      const dKey = `${row.subject_group_id}_${mypYr}_${semInt}`;
      if (!descriptorCache[dKey]) {
        const { data: dData } = await supabase
          .from('criterion_descriptors')
          .select('criterion, band_min, descriptor, semester, myp_year')
          .eq('subject_group_id', row.subject_group_id)
          .in('myp_year', [0, mypYr])
          .in('semester', [0, semInt]);
        const byBand = {};
        const applyRows = (rows) => {
          const shared = rows.filter(d => d.semester === 0);
          const specific = rows.filter(d => d.semester === semInt);
          [...shared, ...specific].forEach(d => {
            if (!byBand[d.criterion]) byBand[d.criterion] = {};
            if (d.descriptor) byBand[d.criterion][d.band_min] = d.descriptor;
          });
        };
        applyRows((dData || []).filter(d => d.myp_year === 0));
        applyRows((dData || []).filter(d => d.myp_year === mypYr));
        descriptorCache[dKey] = byBand;
      }
    }
  }

  let semester1Rows = [];
  if (semester === '2') {
    for (const dk of detailKelasData || []) {
      if (!dk.subject) continue;
      if (dk.subject.include_in_print === false) continue;

      const { data: s1Assessments } = await supabase
        .from('assessment')
        .select('assessment_id')
        .eq('assessment_detail_kelas_id', dk.detail_kelas_id)
        .in('assessment_status', [0, 1, 3])
        .eq('assessment_semester', 1);

      let s1Grades = { A: null, B: null, C: null, D: null };
      let s1Overview = null;
      const s1Ids = (s1Assessments || []).map(a => a.assessment_id);
      if (s1Ids.length > 0) {
        const { data: s1GradesData } = await supabase
          .from('assessment_grades')
          .select('criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade')
          .eq('detail_siswa_id', studentId)
          .in('assessment_id', s1Ids);
        if (s1GradesData && s1GradesData.length > 0) {
          const allA = s1GradesData.map(g => g.criterion_a_grade).filter(g => g !== null);
          const allB = s1GradesData.map(g => g.criterion_b_grade).filter(g => g !== null);
          const allC = s1GradesData.map(g => g.criterion_c_grade).filter(g => g !== null);
          const allD = s1GradesData.map(g => g.criterion_d_grade).filter(g => g !== null);
          s1Grades.A = allA.length > 0 ? Math.round(allA.reduce((a, b) => a + b, 0) / allA.length) : null;
          s1Grades.B = allB.length > 0 ? Math.round(allB.reduce((a, b) => a + b, 0) / allB.length) : null;
          s1Grades.C = allC.length > 0 ? Math.round(allC.reduce((a, b) => a + b, 0) / allC.length) : null;
          s1Grades.D = allD.length > 0 ? Math.round(allD.reduce((a, b) => a + b, 0) / allD.length) : null;
          const vals = [s1Grades.A, s1Grades.B, s1Grades.C, s1Grades.D].filter(g => g !== null);
          if (vals.length > 0) {
            const total = vals.reduce((a, b) => a + b, 0);
            const scale = vals.length / 4;
            const customBounds = dk.subject.custom_grade_boundaries;
            const b = (customBounds && customBounds.length === 6)
              ? customBounds
              : [5, 9, 14, 18, 23, 27].map(v => Math.round(v * scale));
            if (total <= b[0]) s1Overview = 1;
            else if (total <= b[1]) s1Overview = 2;
            else if (total <= b[2]) s1Overview = 3;
            else if (total <= b[3]) s1Overview = 4;
            else if (total <= b[4]) s1Overview = 5;
            else if (total <= b[5]) s1Overview = 6;
            else s1Overview = 7;
          }
        }
      }
      if (s1Grades.A !== null || s1Grades.B !== null || s1Grades.C !== null || s1Grades.D !== null || s1Overview !== null) {
        const s1Vals = [s1Grades.A, s1Grades.B, s1Grades.C, s1Grades.D].filter(g => g !== null);
        semester1Rows.push({
          subject_id: dk.subject.subject_id,
          subject_name: dk.subject.subject_name,
          core_subject: dk.subject.core_subject || false,
          print_order: dk.subject.print_order ?? 0,
          grades: s1Grades,
          semester_overview: s1Overview,
          criteriaTotal: s1Vals.length > 0 ? s1Vals.reduce((a, b) => a + b, 0) : null,
          numCriteria: s1Vals.length,
          custom_grade_boundaries: dk.subject.custom_grade_boundaries || null,
        });
      }
    }
    semester1Rows = applyMergedSubjectsToSemester1Rows({ semester1Rows, mergedConfigs });
  }

  return {
    studentName,
    studentFirstName,
    studentDOB,
    kelasName,
    semester,
    semesterLabel,
    yearName,
    homeroomTeacherName,
    homeroomSignatureUrl,
    unitPrincipalName,
    unitPrincipalTitle,
    unitGreeting,
    unitReportDate,
    unitSignaturePrincipalUrl,
    unitStampUrl,
    logoBase64,
    reportRows,
    iconCache,
    iconBySubjectId,
    criteriaNameCache,
    descriptorCache,
    mentorComment,
    semester1Rows,
    healthData,
    nurseName,
    nurseSignatureUrl,
    includeCpPage
  };
};

export const downloadStudentReportPDF = async (reportData) => {
  const pdfBlob = await buildStudentReportPDF(reportData);
  const safeStudent = (reportData.studentName || 'Student').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeKelas = (reportData.kelasName || 'Class').replace(/[^a-zA-Z0-9_-]/g, '_');
  const pdfUrl = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = pdfUrl;
  a.download = `Report_${safeStudent}_${safeKelas}_Sem${reportData.semester}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(pdfUrl), 1000);
};

export const generateStudentReportHTML = async ({ reportFilters, reportStudents, reportKelasOptions, reportYears, setLoadingReport, includeCpPage = true, onError }) => {
  if (!reportFilters.kelas || !reportFilters.student) {
    alert('Silakan pilih kelas dan siswa terlebih dahulu');
    return;
  }

  try {
    setLoadingReport(true);
    const reportData = await fetchStudentReportData({
      reportFilters,
      reportStudents,
      reportKelasOptions,
      reportYears,
      includeCpPage
    });
    const pdfBlob = await buildStudentReportPDF(reportData);
    const pdfUrl = URL.createObjectURL(pdfBlob);
    window.open(pdfUrl, '_blank');
  } catch (err) {
    if (onError) onError(err);
    else alert(err?.message || 'Gagal menghasilkan report');
  } finally {
    setLoadingReport(false);
  }
};


// ─── Batch Class Report ZIP ──────────────────────────────────────────────────

/**
 * Generate student report PDFs for ALL students in a class and package as ZIP.
 * Uses batch queries to minimize Supabase calls (~30 total for 30 students).
 * @param {Object} deps
 */
export const generateClassReportZIP = async ({
  reportFilters, reportStudents, reportKelasOptions, reportYears,
  subjects, setLoadingReport, includeCpPage = true, onProgress, onError
}) => {
  if (!reportFilters.kelas) {
    alert('Silakan pilih kelas terlebih dahulu');
    return;
  }

  try {
    setLoadingReport(true);
    const kelasId = parseInt(reportFilters.kelas);
    const semester = reportFilters.semester || '1';
    const semesterLabel = semester === '1' ? 'Semester 1' : 'Semester 2';
    const semesterInt = parseInt(semester);
    const kelasName = reportKelasOptions.find(k => k.kelas_id === kelasId)?.kelas_nama || '';
    const yearName = reportYears.find(y => y.year_id === parseInt(reportFilters.year))?.year_name || '';
    const targetStudents = (reportStudents || []).filter(s => !s.is_withdrawn);

    onProgress?.(0, targetStudents.length, 'Fetching shared data...');

    // ── PHASE 1: Fetch SHARED data (same for all students) ──────────────

    let kelasData = null;
    {
      const { data, error } = await supabase
        .from('kelas')
        .select('kelas_user_id, kelas_unit_id, kelas_nama, stamp_level')
        .eq('kelas_id', kelasId)
        .single();
      if (error && (error.code === '42703' || String(error.message || '').includes('stamp_level'))) {
        const { data: fb } = await supabase
          .from('kelas')
          .select('kelas_user_id, kelas_unit_id, kelas_nama')
          .eq('kelas_id', kelasId)
          .single();
        kelasData = fb;
      } else {
        kelasData = data;
      }
    }

    let homeroomTeacherName = '-';
    let homeroomSignatureUrl = null;
    if (kelasData?.kelas_user_id) {
      const { data: htData } = await supabase
        .from('users')
        .select('user_nama_depan, user_nama_belakang, signature_url')
        .eq('user_id', kelasData.kelas_user_id)
        .single();
      if (htData) {
        homeroomTeacherName = `${htData.user_nama_depan} ${htData.user_nama_belakang}`.trim();
        homeroomSignatureUrl = htData.signature_url || null;
      }
    }

    let unitPrincipalName = '', unitPrincipalTitle = '', unitGreeting = null, unitReportDate = null;
    let unitSignaturePrincipalUrl = null, unitStampUrl = null;
    if (kelasData?.kelas_unit_id && reportFilters.year) {
      let rsData = null;
      const { data, error } = await supabase
        .from('report_settings')
        .select('principal_name, principal_title, report_greeting_s1, report_greeting_s2, report_date_s1, report_date_s2, signature_principal_url, stamp_url, stamp_url_sma')
        .eq('unit_id', kelasData.kelas_unit_id)
        .eq('year_id', parseInt(reportFilters.year))
        .single();
      if (error && (error.code === '42703' || String(error.message || '').includes('stamp_url_sma'))) {
        const { data: fb } = await supabase
          .from('report_settings')
          .select('principal_name, principal_title, report_greeting_s1, report_greeting_s2, report_date_s1, report_date_s2, signature_principal_url, stamp_url')
          .eq('unit_id', kelasData.kelas_unit_id)
          .eq('year_id', parseInt(reportFilters.year))
          .single();
        rsData = fb;
      } else {
        rsData = data;
      }
      if (rsData) {
        unitPrincipalName = rsData.principal_name || '';
        unitPrincipalTitle = rsData.principal_title || '';
        const greetingKey = semester === '2' ? 'report_greeting_s2' : 'report_greeting_s1';
        unitGreeting = rsData[greetingKey] || rsData.report_greeting_s1 || null;
        unitReportDate = (semester === '1' ? rsData.report_date_s1 : rsData.report_date_s2) || null;
        unitSignaturePrincipalUrl = rsData.signature_principal_url || null;
        unitStampUrl = resolveMypStampUrl({
          kelasName: kelasData?.kelas_nama || kelasName,
          stampLevel: kelasData?.stamp_level,
          stampUrlSmp: rsData.stamp_url,
          stampUrlSma: rsData.stamp_url_sma,
        });
      }
    }

    const { data: detailKelasData, error: dkError } = await supabase
      .from('detail_kelas')
      .select(`
        detail_kelas_id,
        detail_kelas_subject_id,
        teacher_user_id,
        myp_year_s1,
        myp_year_s2,
        subject:detail_kelas_subject_id (
          subject_id, subject_name, subject_user_id, subject_icon,
          core_subject, print_order, include_in_print, subject_group_id, custom_grade_boundaries, is_community_project
        )
      `)
      .eq('detail_kelas_kelas_id', kelasId);
    if (dkError) throw dkError;

    const printableSubjects = (detailKelasData || []).filter(dk => dk.subject && dk.subject.include_in_print !== false);
    const mergedConfigs = await fetchMergedSubjectsForClass(supabase, kelasId);

    // Fetch all teacher names in batch (Priority: detail_kelas.teacher_user_id -> subject.subject_user_id)
    const teacherUserIds = [...new Set(printableSubjects.map(dk => dk.teacher_user_id || dk.subject.subject_user_id).filter(Boolean))];
    const teacherMap = new Map();
    if (teacherUserIds.length > 0) {
      const { data: teachersData } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang')
        .in('user_id', teacherUserIds);
      (teachersData || []).forEach(t => {
        teacherMap.set(t.user_id, `${t.user_nama_depan} ${t.user_nama_belakang}`.trim());
      });
    }

    // Fetch all assessments for all subjects in batch
    // CP subjects use semester=0 (annual); include both the current semester and 0
    const detailKelasIds = printableSubjects.map(dk => dk.detail_kelas_id);
    const semestersToFetch = semesterInt === 2 ? [semesterInt, 0] : [semesterInt];
    let allAssessments = [];
    if (detailKelasIds.length > 0) {
      const { data: assData, error: assErr } = await supabase
        .from('assessment')
        .select('assessment_id, assessment_detail_kelas_id')
        .in('assessment_detail_kelas_id', detailKelasIds)
        .in('assessment_status', [0, 1, 3])
        .in('assessment_semester', semestersToFetch);
      if (assErr) throw assErr;
      allAssessments = assData || [];
    }
    const allAssessmentIds = allAssessments.map(a => a.assessment_id);

    // Fetch ALL grades for ALL students in batch using chunked pagination (>1,000 rows safe)
    let allGradesData = [];
    if (allAssessmentIds.length > 0) {
      for (let i = 0; i < allAssessmentIds.length; i += 150) {
        const idChunk = allAssessmentIds.slice(i, i + 150);
        const rows = await fetchAllRows((from, to) =>
          supabase
            .from('assessment_grades')
            .select('grade_id, assessment_id, detail_siswa_id, criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade, final_grade, cp_topic')
            .in('assessment_id', idChunk)
            .order('grade_id', { ascending: true })
            .range(from, to)
        );
        allGradesData = allGradesData.concat(rows);
      }
    }

    // Fetch ALL subject comments for this class+semester in batch (1 query!)
    // Include semester=0 for CP subjects (annual comments) when generating S2
    const allStudentUserIds = reportStudents.map(s => s.user_id).filter(Boolean);
    let allCommentsData = [];
    if (allStudentUserIds.length > 0) {
      const commentSemesters = semesterInt === 2 ? [semesterInt, 0] : [semesterInt];
      const { data } = await supabase
        .from('subject_comment')
        .select('subject_id, student_user_id, comment_text, semester')
        .eq('kelas_id', kelasId)
        .in('semester', commentSemesters)
        .in('student_user_id', allStudentUserIds);
      allCommentsData = data || [];
    }

    // Fetch ALL mentor comments in batch (1 query!)
    let allMentorData = [];
    if (allStudentUserIds.length > 0) {
      const { data } = await supabase
        .from('mentor_comment')
        .select('student_user_id, absent, present, late, sick, excused, comment_text')
        .eq('kelas_id', kelasId)
        .eq('semester', semesterInt)
        .in('student_user_id', allStudentUserIds);
      allMentorData = data || [];
    }

    // Fetch ALL student DOBs & resign_dates in batch + chunked homeroom daily attendance
    let allDobData = [];
    if (allStudentUserIds.length > 0) {
      const { data } = await supabase
        .from('users')
        .select('user_id, user_tanggal_lahir, resign_date')
        .in('user_id', allStudentUserIds);
      allDobData = data || [];
    }
    const zipYearObj = reportYears.find(y => y.year_id === parseInt(reportFilters.year)) || yearName;
    const attendanceByDetailSiswa = await fetchSemesterAttendanceByStudent({
      kelasId,
      yearInfo: zipYearObj,
      semester
    });

    // Build lookup maps
    const mentorMap = new Map();
    (allMentorData || []).forEach(m => { mentorMap.set(m.student_user_id, m); });
    const dobMap = new Map();
    const resignDateMap = new Map();
    (allDobData || []).forEach(d => {
      dobMap.set(d.user_id, d.user_tanggal_lahir);
      resignDateMap.set(d.user_id, d.resign_date || null);
    });
    const commentMap = new Map();
    // Sort: semester=0 first, then semester-specific overrides (so CP comments don't get overridden)
    const sortedComments = [...(allCommentsData || [])].sort((a, b) => a.semester - b.semester);
    sortedComments.forEach(c => { commentMap.set(`${c.subject_id}_${c.student_user_id}`, c.comment_text); });

    const gradesLookup = new Map();
    allGradesData.forEach(g => {
      if (!gradesLookup.has(g.detail_siswa_id)) gradesLookup.set(g.detail_siswa_id, []);
      gradesLookup.get(g.detail_siswa_id).push(g);
    });

    const assessmentsByDK = new Map();
    (allAssessments || []).forEach(a => {
      if (!assessmentsByDK.has(a.assessment_detail_kelas_id)) assessmentsByDK.set(a.assessment_detail_kelas_id, []);
      assessmentsByDK.get(a.assessment_detail_kelas_id).push(a.assessment_id);
    });

    // For Semester 2 ZIP exports, batch-fetch Semester 1 assessments & grades once for the Progression table
    const s1AssessmentsByDK = new Map();
    const s1GradesLookup = new Map();
    if (semester === '2' && detailKelasIds.length > 0) {
      const { data: s1AllAssessments, error: s1AssErr } = await supabase
        .from('assessment')
        .select('assessment_id, assessment_detail_kelas_id')
        .in('assessment_detail_kelas_id', detailKelasIds)
        .in('assessment_status', [0, 1, 3])
        .eq('assessment_semester', 1);
      if (s1AssErr) throw s1AssErr;

      (s1AllAssessments || []).forEach(a => {
        if (!s1AssessmentsByDK.has(a.assessment_detail_kelas_id)) s1AssessmentsByDK.set(a.assessment_detail_kelas_id, []);
        s1AssessmentsByDK.get(a.assessment_detail_kelas_id).push(a.assessment_id);
      });

      const s1AllAssessmentIds = (s1AllAssessments || []).map(a => a.assessment_id);
      if (s1AllAssessmentIds.length > 0) {
        for (let i = 0; i < s1AllAssessmentIds.length; i += 150) {
          const idChunk = s1AllAssessmentIds.slice(i, i + 150);
          const s1Rows = await fetchAllRows((from, to) =>
            supabase
              .from('assessment_grades')
              .select('grade_id, assessment_id, detail_siswa_id, criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade')
              .in('assessment_id', idChunk)
              .order('grade_id', { ascending: true })
              .range(from, to)
          );
          (s1Rows || []).forEach(g => {
            if (!s1GradesLookup.has(g.detail_siswa_id)) s1GradesLookup.set(g.detail_siswa_id, []);
            s1GradesLookup.get(g.detail_siswa_id).push(g);
          });
        }
      }
    }

    // Preload shared resources: logo + subject icons + criteria + descriptors + MYP health column config
    const batchMypHealthConfig = await fetchMypHealthColumnConfig(supabase, {
      yearId: reportFilters.year,
      kelasId: reportFilters.kelas,
      semester: semesterInt,
    });

    const logoBase64 = (await loadOptimizedPdfImage('/images/login-logo.png', { maxDim: 480 })) || '';

    const criteriaNameCache = {};
    for (const dk of printableSubjects) {
      const sid = dk.subject.subject_id;
      if (!criteriaNameCache[sid]) {
        const { data: crData } = await supabase
          .from('criteria').select('code, name').eq('subject_id', sid).order('code');
        criteriaNameCache[sid] = {};
        (crData || []).forEach(c => { criteriaNameCache[sid][c.code] = c.name; });
      }
    }

    const descriptorCache = {};
    for (const dk of printableSubjects) {
      if (dk.subject.subject_group_id) {
        const mypYr = semester === '1' ? (dk.myp_year_s1 || 1) : (dk.myp_year_s2 || 1);
        const dKey = `${dk.subject.subject_group_id}_${mypYr}_${semesterInt}`;
        if (!descriptorCache[dKey]) {
          // Fetch: myp_year=0 (Universal/CP) + year-specific; semester=0 (shared) + semester-specific
          const { data: dData } = await supabase
            .from('criterion_descriptors')
            .select('criterion, band_min, descriptor, semester, myp_year')
            .eq('subject_group_id', dk.subject.subject_group_id)
            .in('myp_year', [0, mypYr])   // 0 = universal (e.g. Community Project)
            .in('semester', [0, semesterInt]);
          const byBand = {};
          const applyRows = (rows) => {
            const shared = rows.filter(d => d.semester === 0);
            const specific = rows.filter(d => d.semester === semesterInt);
            [...shared, ...specific].forEach(d => {
              if (!byBand[d.criterion]) byBand[d.criterion] = {};
              if (d.descriptor) byBand[d.criterion][d.band_min] = d.descriptor;
            });
          };
          applyRows((dData || []).filter(d => d.myp_year === 0));           // universal base
          applyRows((dData || []).filter(d => d.myp_year === mypYr));       // year-specific overrides
          descriptorCache[dKey] = byBand;
        }
      }
    }

    const sourceMetaBySubjectId = new Map();
    for (const dk of printableSubjects) {
      const tUid = dk.teacher_user_id || dk.subject.subject_user_id;
      sourceMetaBySubjectId.set(Number(dk.subject.subject_id), {
        teacher_name: (tUid && teacherMap.get(tUid)) || '-',
        subject_icon: dk.subject.subject_icon || null,
      });
    }

    const iconBySubjectId = {};
    for (const dk of printableSubjects) {
      if (dk.subject.subject_icon && !iconBySubjectId[dk.subject.subject_id]) {
        const b64 = await loadOptimizedPdfImage(dk.subject.subject_icon, { maxDim: 128 });
        if (b64) iconBySubjectId[dk.subject.subject_id] = b64;
      }
    }

    // Preload criteria names, icons, and descriptors for merged report subject keys (`merged_<id>`)
    for (const cfg of mergedConfigs) {
      const mergedKey = `merged_${cfg.id}`;
      const sourceIds = (cfg.source_subject_ids || []).map(Number).filter(Number.isFinite);
      const criteriaSrcId = Number(cfg.comment_source_subject_id) || sourceIds[0];
      if (criteriaSrcId && criteriaNameCache[criteriaSrcId]) {
        criteriaNameCache[mergedKey] = criteriaNameCache[criteriaSrcId];
      } else if (criteriaSrcId) {
        const { data: crData } = await supabase
          .from('criteria').select('code, name').eq('subject_id', criteriaSrcId).order('code');
        criteriaNameCache[mergedKey] = {};
        (crData || []).forEach(c => { criteriaNameCache[mergedKey][c.code] = c.name; });
      }

      if (cfg.icon_url) {
        const b64 = await loadOptimizedPdfImage(cfg.icon_url, { maxDim: 128 });
        if (b64) iconBySubjectId[mergedKey] = b64;
      }
      if (!iconBySubjectId[mergedKey]) {
        const fallbackSid = sourceIds.find(sid => Boolean(iconBySubjectId[sid]));
        if (fallbackSid) iconBySubjectId[mergedKey] = iconBySubjectId[fallbackSid];
      }

      if (cfg.subject_group_id) {
        const refDk = printableSubjects.find(dk => sourceIds.includes(Number(dk.subject.subject_id)));
        const mypYr = semester === '1' ? (refDk?.myp_year_s1 || 1) : (refDk?.myp_year_s2 || 1);
        const dKey = `${cfg.subject_group_id}_${mypYr}_${semesterInt}`;
        if (!descriptorCache[dKey]) {
          const { data: dData } = await supabase
            .from('criterion_descriptors')
            .select('criterion, band_min, descriptor, semester, myp_year')
            .eq('subject_group_id', cfg.subject_group_id)
            .in('myp_year', [0, mypYr])
            .in('semester', [0, semesterInt]);
          const byBand = {};
          const applyRows = (rows) => {
            const shared = rows.filter(d => d.semester === 0);
            const specific = rows.filter(d => d.semester === semesterInt);
            [...shared, ...specific].forEach(d => {
              if (!byBand[d.criterion]) byBand[d.criterion] = {};
              if (d.descriptor) byBand[d.criterion][d.band_min] = d.descriptor;
            });
          };
          applyRows((dData || []).filter(d => d.myp_year === 0));
          applyRows((dData || []).filter(d => d.myp_year === mypYr));
          descriptorCache[dKey] = byBand;
        }
      }
    }

    // Fetch nurse (once for all students)
    let batchNurseName = '';
    let batchNurseSignatureUrl = null;
    {
      const { data: nurseRoles } = await supabase.from('role').select('role_id').eq('is_nurse', true);
      if (nurseRoles && nurseRoles.length > 0) {
        const nurseRoleIds = nurseRoles.map(r => r.role_id);
        const { data: nurseUser } = await supabase
          .from('users').select('user_nama_depan, user_nama_belakang, signature_url')
          .in('user_role_id', nurseRoleIds).limit(1).single();
        if (nurseUser) {
          batchNurseName = (nurseUser.user_nama_depan + ' ' + nurseUser.user_nama_belakang).trim();
          batchNurseSignatureUrl = nurseUser.signature_url || null;
        }
      }
    }

    // ── PHASE 2: Generate PDF per student ───────────────────────────────

    const zip = new JSZip();
    const usedZipNames = new Set();
    let generated = 0;

    for (const student of targetStudents) {
      const studentName = student.nama || 'Unknown';
      const studentFirstName = studentName.split(' ')[0] || studentName;
      const studentUserId = student.user_id;
      const studentId = student.detail_siswa_id;

      onProgress?.(generated + 1, targetStudents.length, studentName);

      let reportRows = [];
      for (const dk of printableSubjects) {
        const teacherName = teacherMap.get(dk.teacher_user_id || dk.subject.subject_user_id) || '-';
        const dkAssessmentIds = assessmentsByDK.get(dk.detail_kelas_id) || [];

        let grades = { A: null, B: null, C: null, D: null };
        let semesterOverview = null;

        if (dkAssessmentIds.length > 0) {
          const studentGrades = (gradesLookup.get(studentId) || [])
            .filter(g => dkAssessmentIds.includes(g.assessment_id));
          if (studentGrades.length > 0) {
            const allA = studentGrades.map(g => g.criterion_a_grade).filter(g => g !== null);
            const allB = studentGrades.map(g => g.criterion_b_grade).filter(g => g !== null);
            const allC = studentGrades.map(g => g.criterion_c_grade).filter(g => g !== null);
            const allD = studentGrades.map(g => g.criterion_d_grade).filter(g => g !== null);
            grades.A = allA.length > 0 ? Math.round(allA.reduce((a, b) => a + b, 0) / allA.length) : null;
            grades.B = allB.length > 0 ? Math.round(allB.reduce((a, b) => a + b, 0) / allB.length) : null;
            grades.C = allC.length > 0 ? Math.round(allC.reduce((a, b) => a + b, 0) / allC.length) : null;
            grades.D = allD.length > 0 ? Math.round(allD.reduce((a, b) => a + b, 0) / allD.length) : null;
            const criteriaValues = [grades.A, grades.B, grades.C, grades.D].filter(g => g !== null);
            if (criteriaValues.length > 0) {
              const total = criteriaValues.reduce((a, b) => a + b, 0);
              const customBounds = dk.subject.custom_grade_boundaries;
              const scale = criteriaValues.length / 4;
              const b = (customBounds && customBounds.length === 6)
                ? customBounds
                : [5, 9, 14, 18, 23, 27].map(v => Math.round(v * scale));
              if (total <= b[0]) semesterOverview = 1;
              else if (total <= b[1]) semesterOverview = 2;
              else if (total <= b[2]) semesterOverview = 3;
              else if (total <= b[3]) semesterOverview = 4;
              else if (total <= b[4]) semesterOverview = 5;
              else if (total <= b[5]) semesterOverview = 6;
              else semesterOverview = 7;
            }
          }
        }

        const comment = commentMap.get(`${dk.subject.subject_id}_${studentUserId}`) || '';
        // cp_topic: per-student topic stored in assessment_grades (CP subjects only)
        const isCp = dk.subject.is_community_project === true;
        const studentGradesForDk = (gradesLookup.get(studentId) || []).filter(g => dkAssessmentIds.includes(g.assessment_id));
        const cpTopic = isCp ? (studentGradesForDk.find(g => g.cp_topic)?.cp_topic || '') : '';

        const hasGrades = grades.A !== null || grades.B !== null || grades.C !== null || grades.D !== null || semesterOverview !== null;
        if (!hasGrades) continue;

        reportRows.push({
          subject_id: dk.subject.subject_id,
          subject_name: dk.subject.subject_name,
          subject_icon: dk.subject.subject_icon || null,
          core_subject: dk.subject.core_subject || false,
          is_community_project: dk.subject.is_community_project || false,
          print_order: dk.subject.print_order ?? 0,
          teacher_name: teacherName,
          grades,
          semester_overview: semesterOverview,
          comment,
          subject_group_id: dk.subject.subject_group_id || null,
          myp_year_s1: dk.myp_year_s1 || 1,
          myp_year_s2: dk.myp_year_s2 || 1,
          custom_grade_boundaries: dk.subject.custom_grade_boundaries || null,
          cp_topic: cpTopic
        });
      }

      const studentCommentBySubjectId = new Map();
      for (const dk of printableSubjects) {
        const sid = Number(dk.subject.subject_id);
        studentCommentBySubjectId.set(sid, commentMap.get(`${sid}_${studentUserId}`) || '');
      }
      reportRows = applyMergedSubjectsToReportRows({
        reportRows,
        mergedConfigs,
        commentBySubjectId: studentCommentBySubjectId,
        sourceMetaBySubjectId,
      });

      if (reportRows.length === 0) { generated++; continue; }

      const iconCache = {};
      reportRows.forEach((row, i) => {
        if (iconBySubjectId[row.subject_id]) iconCache[i] = iconBySubjectId[row.subject_id];
      });

      const mentorData = mentorMap.get(studentUserId);
      const autoAtt = computeAttendanceBadgesFromRows(
        attendanceByDetailSiswa.get(student.detail_siswa_id) || [],
        resignDateMap.get(studentUserId) || null
      );
      const useAutoAtt = autoAtt.totalRows > 0;
      const mentorComment = {
        absent: useAutoAtt ? autoAtt.absent : (mentorData?.absent ?? 0),
        present: useAutoAtt ? autoAtt.present : (mentorData?.present ?? 0),
        late: useAutoAtt ? autoAtt.late : (mentorData?.late ?? 0),
        sick: useAutoAtt ? autoAtt.sick : (mentorData?.sick ?? 0),
        excused: useAutoAtt ? autoAtt.excused : (mentorData?.excused ?? 0),
        comment_text: mentorData?.comment_text || ''
      };

      const rawDob = dobMap.get(studentUserId);
      const studentDOB = rawDob
        ? new Date(rawDob).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
        : '-';
      // Fetch health report card per student
      let healthData = null;
      if (studentUserId && reportFilters.year) {
        const { data: hrCard } = await supabase
          .from('health_report_card').select('*')
          .eq('student_user_id', studentUserId)
          .eq('year_id', parseInt(reportFilters.year))
          .eq('semester', semesterInt).maybeSingle();
        if (hrCard) {
          const hrReportType = hrCard.report_type || 'MYP';
          const [pc, gd, imm, hr] = await Promise.all([
            supabase.from('health_physical_check').select('*').eq('health_report_id', hrCard.id).order('id'),
            supabase.from('health_growth_development').select('*').eq('health_report_id', hrCard.id).order('id'),
            supabase.from('health_immunization').select('*').eq('health_report_id', hrCard.id).order('id'),
            supabase.from('health_record').select('*').eq('health_report_id', hrCard.id).order('id'),
          ]);
          healthData = {
            allergy: hrCard.allergy || '',
            notes: hrCard.notes || '',
            reportType: hrReportType,
            physicalChecks: pc.data || [],
            growthRecords: gd.data || [],
            immunizations: imm.data || [],
            healthRecords: hr.data || [],
            columnConfig: hrReportType === 'MYP' ? batchMypHealthConfig : null,
          };
        }
      }

      // ─── Semester 1 grades for Progression page from pre-fetched batch (Semester 2 only) ──
      let semester1Rows = [];
      if (semester === '2') {
        const studentS1GradesAll = s1GradesLookup.get(studentId) || [];
        for (const dk of printableSubjects) {
          const s1Ids = s1AssessmentsByDK.get(dk.detail_kelas_id) || [];
          let s1Grades = { A: null, B: null, C: null, D: null };
          let s1Overview = null;
          if (s1Ids.length > 0 && studentS1GradesAll.length > 0) {
            const s1GradesData = studentS1GradesAll.filter(g => s1Ids.includes(g.assessment_id));
            if (s1GradesData.length > 0) {
              const allA = s1GradesData.map(g => g.criterion_a_grade).filter(g => g !== null);
              const allB = s1GradesData.map(g => g.criterion_b_grade).filter(g => g !== null);
              const allC = s1GradesData.map(g => g.criterion_c_grade).filter(g => g !== null);
              const allD = s1GradesData.map(g => g.criterion_d_grade).filter(g => g !== null);
              s1Grades.A = allA.length > 0 ? Math.round(allA.reduce((a, b) => a + b, 0) / allA.length) : null;
              s1Grades.B = allB.length > 0 ? Math.round(allB.reduce((a, b) => a + b, 0) / allB.length) : null;
              s1Grades.C = allC.length > 0 ? Math.round(allC.reduce((a, b) => a + b, 0) / allC.length) : null;
              s1Grades.D = allD.length > 0 ? Math.round(allD.reduce((a, b) => a + b, 0) / allD.length) : null;
              const vals = [s1Grades.A, s1Grades.B, s1Grades.C, s1Grades.D].filter(g => g !== null);
              if (vals.length > 0) {
                const total = vals.reduce((a, b) => a + b, 0);
                const scale = vals.length / 4;
                const customBounds = dk.subject.custom_grade_boundaries;
                const bnd = (customBounds && customBounds.length === 6)
                  ? customBounds
                  : [5, 9, 14, 18, 23, 27].map(v => Math.round(v * scale));
                if (total <= bnd[0]) s1Overview = 1;
                else if (total <= bnd[1]) s1Overview = 2;
                else if (total <= bnd[2]) s1Overview = 3;
                else if (total <= bnd[3]) s1Overview = 4;
                else if (total <= bnd[4]) s1Overview = 5;
                else if (total <= bnd[5]) s1Overview = 6;
                else s1Overview = 7;
              }
            }
          }
          if (s1Grades.A !== null || s1Grades.B !== null || s1Grades.C !== null || s1Grades.D !== null || s1Overview !== null) {
            const s1Vals = [s1Grades.A, s1Grades.B, s1Grades.C, s1Grades.D].filter(g => g !== null);
            semester1Rows.push({
              subject_id:     dk.subject.subject_id,
              subject_name:   dk.subject.subject_name,
              core_subject:   dk.subject.core_subject || false,
              print_order:    dk.subject.print_order ?? 0,
              grades:         s1Grades,
              semester_overview: s1Overview,
              criteriaTotal:  s1Vals.length > 0 ? s1Vals.reduce((a, b) => a + b, 0) : null,
              numCriteria:    s1Vals.length,
              custom_grade_boundaries: dk.subject.custom_grade_boundaries || null,
            });
          }
        }
        semester1Rows = applyMergedSubjectsToSemester1Rows({ semester1Rows, mergedConfigs });
      }

      const pdfBlob = await buildStudentReportPDF({
        studentName, studentFirstName, studentDOB,
        kelasName, semester, semesterLabel, yearName,
        homeroomTeacherName, homeroomSignatureUrl,
        unitPrincipalName, unitPrincipalTitle, unitGreeting, unitReportDate,
        unitSignaturePrincipalUrl, unitStampUrl,
        logoBase64, reportRows, iconCache, iconBySubjectId,
        criteriaNameCache, descriptorCache, mentorComment,
        semester1Rows, healthData, nurseName: batchNurseName, nurseSignatureUrl: batchNurseSignatureUrl,
        includeCpPage
      });

      const baseSafeName = studentName.replace(/[^a-zA-Z0-9\s\-]/g, '').trim() || `Student_${student.detail_siswa_id}`;
      let safeName = baseSafeName;
      let dupIndex = 2;
      while (usedZipNames.has(safeName.toLowerCase())) {
        safeName = `${baseSafeName} (${dupIndex++})`;
      }
      usedZipNames.add(safeName.toLowerCase());
      zip.file(`${safeName}.pdf`, pdfBlob);
      generated++;
    }

    if (generated === 0) {
      alert('Tidak ada data report untuk kelas ini');
      return;
    }

    onProgress?.(targetStudents.length, targetStudents.length, 'Creating ZIP...');

    const zipBlob = await zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Report-${kelasName}-${semesterLabel}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

  } catch (err) {
    console.error('Error generating class report ZIP:', err);
    if (onError) onError(err);
    else alert('Gagal menghasilkan report kelas: ' + err.message);
  } finally {
    setLoadingReport(false);
  }
};


// ─── Class Recap PDF ─────────────────────────────────────────────────────────

/**
 * Generate class recap PDF.
 * @param {Object} deps - { kelasId, semester, subjectId, assessmentKelasOptions, subjects, setLoadingClassRecap, onError }
 */
export const generateClassRecapPDFReport = async ({ kelasId, semester, subjectId, assessmentKelasOptions, subjects, setLoadingClassRecap, onError }) => {
  if (!kelasId) {
    alert('Silakan pilih kelas terlebih dahulu');
    return;
  }
  
  if (!subjectId) {
    alert('Silakan pilih mata pelajaran terlebih dahulu');
    return;
  }
  
  try {
    setLoadingClassRecap(true);
    
    const parsedKelasId = parseInt(kelasId);
    const parsedSubjectId = parseInt(subjectId);
    const semesterFilter = semester ? parseInt(semester) : null;
    
    const kelasInfo = assessmentKelasOptions.find(k => k.kelas_id === parsedKelasId);
    const kelasName = kelasInfo?.kelas_nama || 'Unknown Class';
    const subjectInfo = subjects.find(s => s.subject_id === parsedSubjectId);
    const subjectName = subjectInfo?.subject_name || 'Unknown Subject';
    
    // Get all students in this class
    const { data: detailSiswaData, error: dsError } = await supabase
      .from('detail_siswa')
      .select('detail_siswa_id, detail_siswa_user_id')
      .eq('detail_siswa_kelas_id', parsedKelasId);
    
    if (dsError) throw dsError;
    
    const userIds = [...new Set(detailSiswaData.map(ds => ds.detail_siswa_user_id))];
    
    let userMap = new Map();
    if (userIds.length > 0) {
      const { data: usersData, error: usersError } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang, is_active, resign_date')
        .in('user_id', userIds);
      
      if (!usersError && usersData) {
        usersData.forEach(u => {
          userMap.set(u.user_id, {
            nama: `${u.user_nama_depan} ${u.user_nama_belakang}`.trim(),
            is_active: u.is_active !== false,
            resign_date: u.resign_date || null
          });
        });
      }
    }
    
    const allStudents = detailSiswaData.map(ds => {
      const u = userMap.get(ds.detail_siswa_user_id);
      return {
        detail_siswa_id: ds.detail_siswa_id,
        user_id: ds.detail_siswa_user_id,
        nama: u?.nama || 'Unknown',
        is_active: u?.is_active ?? true,
        resign_date: u?.resign_date || null
      };
    }).sort((a, b) => a.nama.localeCompare(b.nama));
    
    // Get detail_kelas
    const { data: detailKelasData, error: dkError } = await supabase
      .from('detail_kelas')
      .select('detail_kelas_id')
      .eq('detail_kelas_kelas_id', parsedKelasId)
      .eq('detail_kelas_subject_id', parsedSubjectId);
    
    if (dkError) throw dkError;
    
    const detailKelasIds = detailKelasData.map(dk => dk.detail_kelas_id);
    
    if (detailKelasIds.length === 0) {
      alert('Tidak ada data mata pelajaran untuk kelas ini.');
      return;
    }
    
    // Get approved assessments
    let assessmentQuery = supabase
      .from('assessment')
      .select('assessment_id, assessment_nama, assessment_tanggal, assessment_semester')
      .in('assessment_detail_kelas_id', detailKelasIds)
      .eq('assessment_status', 1)
      .order('assessment_tanggal', { ascending: true });
    
    if (semesterFilter) {
      assessmentQuery = assessmentQuery.eq('assessment_semester', semesterFilter);
    }
    
    const { data: assessmentsData, error: aError } = await assessmentQuery;
    
    if (aError) throw aError;
    
    if (!assessmentsData || assessmentsData.length === 0) {
      alert(`Tidak ada assessment yang sudah disetujui untuk ${subjectName} di kelas ini${semesterFilter ? ` pada semester ${semesterFilter}` : ''}.`);
      return;
    }
    
    const assessmentIds = assessmentsData.map(a => a.assessment_id);
    
    // Get all grades (chunked pagination > 1,000 rows safe)
    let gradesData = [];
    for (let i = 0; i < assessmentIds.length; i += 150) {
      const idChunk = assessmentIds.slice(i, i + 150);
      const rows = await fetchAllRows((from, to) =>
        supabase
          .from('assessment_grades')
          .select('grade_id, assessment_id, detail_siswa_id, criterion_a_grade, criterion_b_grade, criterion_c_grade, criterion_d_grade')
          .in('assessment_id', idChunk)
          .order('grade_id', { ascending: true })
          .range(from, to)
      );
      gradesData = gradesData.concat(rows);
    }
    
    const gradesMap = {};
    assessmentIds.forEach(aid => { gradesMap[aid] = {}; });
    const gradedStudentIds = new Set();
    
    if (gradesData) {
      gradesData.forEach(g => {
        gradesMap[g.assessment_id][g.detail_siswa_id] = {
          A: g.criterion_a_grade,
          B: g.criterion_b_grade,
          C: g.criterion_c_grade,
          D: g.criterion_d_grade
        };
        if ([g.criterion_a_grade, g.criterion_b_grade, g.criterion_c_grade, g.criterion_d_grade].some(v => v !== null && v !== undefined)) {
          gradedStudentIds.add(g.detail_siswa_id);
        }
      });
    }

    // Option 1: keep active students OR withdrawn students who have recorded grades in these assessments
    const students = allStudents.filter(s => s.is_active !== false || gradedStudentIds.has(s.detail_siswa_id));
    
    // Generate PDF
    const doc = new jsPDF('landscape', 'mm', 'a4');
    const pageWidth = doc.internal.pageSize.getWidth();
    
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(`Rekap Nilai: ${subjectName} - ${kelasName}`, 14, 15);
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`${semesterFilter ? `Semester ${semesterFilter} • ` : ''}Generated: ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, 14, 22);
    
    let yPosition = 30;
    
    assessmentsData.forEach((assessment, idx) => {
      if (yPosition > 170) { doc.addPage(); yPosition = 15; }
      
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text(`${idx + 1}. ${assessment.assessment_nama}`, 14, yPosition);
      
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      const dateStr = new Date(assessment.assessment_tanggal).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      doc.text(`${dateStr}${assessment.assessment_semester ? ` • Semester ${assessment.assessment_semester}` : ''}`, 14, yPosition + 5);
      
      yPosition += 10;
      
      const tableData = students.map((student, sIdx) => {
        const grades = gradesMap[assessment.assessment_id]?.[student.detail_siswa_id] || {};
        return [
          sIdx + 1,
          student.nama,
          grades.A !== null && grades.A !== undefined ? grades.A : '-',
          grades.B !== null && grades.B !== undefined ? grades.B : '-',
          grades.C !== null && grades.C !== undefined ? grades.C : '-',
          grades.D !== null && grades.D !== undefined ? grades.D : '-',
          ''
        ];
      });
      
      autoTable(doc, {
        startY: yPosition,
        head: [['No', 'Nama Siswa', 'Crit. A', 'Crit. B', 'Crit. C', 'Crit. D', 'Final']],
        body: tableData,
        styles: { fontSize: 9, cellPadding: 2 },
        headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 10, halign: 'center' },
          1: { cellWidth: 'auto' },
          2: { cellWidth: 18, halign: 'center' },
          3: { cellWidth: 18, halign: 'center' },
          4: { cellWidth: 18, halign: 'center' },
          5: { cellWidth: 18, halign: 'center' },
          6: { cellWidth: 18, halign: 'center' }
        },
        alternateRowStyles: { fillColor: [245, 245, 245] },
        margin: { left: 14, right: 14 }
      });
      
      yPosition = doc.lastAutoTable.finalY + 10;
    });
    
    const fileName = `rekap-nilai-${subjectName.replace(/\s+/g, '-').toLowerCase()}-${kelasName.replace(/\s+/g, '-').toLowerCase()}${semesterFilter ? `-sem${semesterFilter}` : ''}.pdf`;
    doc.save(fileName);
    
  } catch (err) {
    console.error('Error generating class recap PDF:', err);
    if (onError) onError(err);
    else alert('Gagal membuat PDF rekap: ' + err.message);
  } finally {
    setLoadingClassRecap(false);
  }
};
