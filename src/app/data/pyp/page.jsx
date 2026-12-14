'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { fetchAllRows, computeAverageStrandRating, resolveEffectiveUnitRating, resolveEffectiveStrandFinalRating, PYP_NOT_GRADED } from '@/lib/utils'
import { useTheme } from '@/lib/theme'
import { getUserData } from '@/lib/permissions'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Modal from '@/components/ui/modal'
import NotificationModal from '@/components/ui/notification-modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faPlus,
  faBookOpen,
  faBrain,
  faGraduationCap,
  faFileAlt,
  faSpinner,
  faClock,
  faLightbulb,
  faCheck,
  faLayerGroup,
  faUserGraduate,
  faQuoteLeft,
  faPrint,
  faCopy,
  faEdit,
  faTrash,
  faDatabase,
  faListCheck,
  faInbox,
  faChalkboardUser,
  faChevronRight,
  faChevronLeft,
  faSearch,
  faInfoCircle,
  faKey,
  faTable,
  faAward,
  faSave,
  faCheckCircle,
  faExclamationTriangle,
  faUpload,
  faImage,
  faTimes,
  faHouseUser,
  faSeedling,
  faFileExcel,
  faEye,
  faRotateLeft,
  faCalendarCheck
} from '@fortawesome/free-solid-svg-icons'
import { generatePypClassReportPDF, generateNurseryLearningProgressionPDF } from './lib/pypPdfGenerator'
import { generatePypConversionReportPDF } from './lib/pypConversionPdfGenerator'
import { exportPypConversionExcel } from './lib/pypConversionExcelExporter'
import { canUserAccessPypSubjectInClass, isHomeroomOfClass } from './lib/pypSubjectAccess'
import { fetchPypSemesterAttendanceByUserId, isPypAutoAttendanceEnabled } from './lib/pypAttendanceHelper'
import PypCompletenessRecap from './components/PypCompletenessRecap'
import PypReportPreviewModal from './components/PypReportPreviewModal'
import PypDailyAttendanceTab from './components/PypDailyAttendanceTab'

// PYP Transdisciplinary Themes (Standard IB PYP Framework)
const TRANSDISCIPLINARY_THEMES = [
  'Who We Are',
  'Where We Are in Place and Time',
  'How We Express Ourselves',
  'How The World Works',
  'How We Organize Ourselves',
  'Sharing the Planet'
]

// IB Learner Profile Attributes
const LEARNER_PROFILES = [
  'Inquirers', 'Knowledgeable', 'Thinkers', 'Communicators',
  'Principled', 'Open-Minded', 'Caring', 'Risk-Takers', 'Balanced', 'Reflective'
]

// Helper to determine if an image was explicitly uploaded to Supabase Storage or data URI
const isUploadedImage = (url) => {
  if (!url || typeof url !== 'string') return false
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:image/')
}

// PYP Subject Areas & Scope and Sequence Strands
const PYP_SUBJECT_AREAS = [
  {
    name: 'Language',
    code: 'LANG',
    strands: [
      { name: 'Oral Communication', desc: 'Listening and speaking' },
      { name: 'Written Communication — Reading', desc: 'Comprehension, interpretation, and literary appreciation' },
      { name: 'Written Communication — Writing', desc: 'Composition, mechanics, and creative expression' },
      { name: 'Visual Communication', desc: 'Viewing and presenting visual media' }
    ]
  },
  {
    name: 'Mathematics',
    code: 'MATH',
    strands: [
      { name: 'Data Handling', desc: 'Sorting, representing, and interpreting data' },
      { name: 'Measurement', desc: 'Estimating and measuring physical attributes' },
      { name: 'Shape and Space', desc: '2D/3D geometry and spatial awareness' },
      { name: 'Pattern and Function', desc: 'Algebraic thinking and number relationships' },
      { name: 'Number', desc: 'Counting, place value, operations, and mental math' }
    ]
  },
  {
    name: 'Science',
    code: 'SCI',
    strands: [
      { name: 'Living Things', desc: 'Biology, ecosystems, and human body' },
      { name: 'Earth and Space', desc: 'Geology, weather, astronomy, and environment' },
      { name: 'Materials and Matter', desc: 'Properties, states, and changes of matter' },
      { name: 'Forces and Energy', desc: 'Physics concepts, motion, light, sound, and electricity' }
    ]
  },
  {
    name: 'Social Studies',
    code: 'SOC-ST',
    strands: [
      { name: 'Human Systems & Economic Activities', desc: 'Governance, trade, and infrastructure' },
      { name: 'Social Organization & Culture', desc: 'Beliefs, traditions, and societal structures' },
      { name: 'Continuity & Change Through Time', desc: 'Historical perspectives and evolution' },
      { name: 'Human & Natural Environments', desc: 'Geography, resources, and sustainability' }
    ]
  },
  {
    name: 'Arts',
    code: 'ARTS',
    strands: [
      { name: 'Responding in Visual & Performing Arts', desc: 'Critique, reflection, and appreciation' },
      { name: 'Creating in Visual & Performing Arts', desc: 'Expression, technique, music, and drama' }
    ]
  },
  {
    name: 'PSPE (Personal, Social & Physical Ed.)',
    code: 'PSPE',
    strands: [
      { name: 'Identity', desc: 'Self-awareness, confidence, and personal growth' },
      { name: 'Active Living', desc: 'Physical health, fitness, and motor skill development' },
      { name: 'Interactions', desc: 'Teamwork, fair play, and community engagement' }
    ]
  }
]

// SQL Schema for PYP Strand Assessment Table
const SQL_ASSESSMENT_SCHEMA = `-- ==============================================================================
-- PYP STRAND ASSESSMENT / GRADING SCHEMA
-- Copy & Run in Supabase SQL Editor
-- ==============================================================================

-- 1. Ensure semester column exists in pyp_subject_strand (master strand applicability)
ALTER TABLE public.pyp_subject_strand 
ADD COLUMN IF NOT EXISTS semester VARCHAR(20) DEFAULT 'all';

-- 2. Create Strand Assessment Table connected to pyp_unit (unit_id FK + unit_number)
CREATE TABLE IF NOT EXISTS public.pyp_strand_assessment (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    year_id BIGINT NOT NULL REFERENCES public.year(year_id) ON DELETE CASCADE,
    kelas_id BIGINT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    subject_id BIGINT NOT NULL REFERENCES public.pyp_subject(id) ON DELETE CASCADE,
    strand_id BIGINT NOT NULL REFERENCES public.pyp_subject_strand(id) ON DELETE CASCADE,
    semester INTEGER NOT NULL DEFAULT 1, -- 1 = Semester 1, 2 = Semester 2
    unit_id BIGINT NOT NULL REFERENCES public.pyp_unit(id) ON DELETE CASCADE,
    unit_number INTEGER NOT NULL DEFAULT 1, -- 1..6 = Unit 1..Unit 6
    rating VARCHAR(50) NOT NULL DEFAULT 'N/A', -- 'N/A', 'Developing', 'Beginning', 'Achieving', 'Exceeding'
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    created_by BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
    CONSTRAINT uq_pyp_strand_eval UNIQUE (year_id, kelas_id, student_id, strand_id, semester, unit_id)
);

-- Migration for existing tables:
ALTER TABLE public.pyp_strand_assessment 
ADD COLUMN IF NOT EXISTS semester INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.pyp_strand_assessment 
ADD COLUMN IF NOT EXISTS unit_id BIGINT NOT NULL REFERENCES public.pyp_unit(id) ON DELETE CASCADE;

ALTER TABLE public.pyp_strand_assessment 
ADD COLUMN IF NOT EXISTS unit_number INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.pyp_strand_assessment 
DROP CONSTRAINT IF EXISTS uq_pyp_strand_eval;

ALTER TABLE public.pyp_strand_assessment 
ADD CONSTRAINT uq_pyp_strand_eval UNIQUE (year_id, kelas_id, student_id, strand_id, semester, unit_id);

DROP INDEX IF EXISTS idx_pyp_strand_assess_lookup;
CREATE INDEX IF NOT EXISTS idx_pyp_strand_assess_lookup ON public.pyp_strand_assessment (year_id, kelas_id, subject_id, semester, unit_id);
CREATE INDEX IF NOT EXISTS idx_pyp_strand_assess_unit ON public.pyp_strand_assessment (unit_id);
CREATE INDEX IF NOT EXISTS idx_pyp_strand_assess_student ON public.pyp_strand_assessment (student_id);

ALTER TABLE public.pyp_strand_assessment ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read access to pyp_strand_assessment" ON public.pyp_strand_assessment;
CREATE POLICY "Allow read access to pyp_strand_assessment" ON public.pyp_strand_assessment FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow full access to pyp_strand_assessment" ON public.pyp_strand_assessment;
CREATE POLICY "Allow full access to pyp_strand_assessment" ON public.pyp_strand_assessment FOR ALL USING (true) WITH CHECK (true);
`

const PYP_STRAND_FINAL_RATING_SQL = `
-- ==============================================================================
-- SQL SCHEMA: pyp_strand_final_rating
-- Stores explicit manual overrides for Semester Final Subject Strand Ratings
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.pyp_strand_final_rating (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  year_id BIGINT NOT NULL REFERENCES public.year(year_id) ON DELETE CASCADE,
  kelas_id BIGINT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  subject_id BIGINT NOT NULL REFERENCES public.pyp_subject(id) ON DELETE CASCADE,
  strand_id BIGINT NOT NULL REFERENCES public.pyp_subject_strand(id) ON DELETE CASCADE,
  semester SMALLINT NOT NULL DEFAULT 1,
  rating VARCHAR(50) NOT NULL DEFAULT 'N/A',
  is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
  override_by_name VARCHAR(255),
  auto_rating VARCHAR(50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by BIGINT,
  CONSTRAINT uq_pyp_strand_final_rating UNIQUE (year_id, kelas_id, student_id, strand_id, semester)
);

CREATE INDEX IF NOT EXISTS idx_pyp_strand_final_lookup ON public.pyp_strand_final_rating (year_id, kelas_id, semester, subject_id);
CREATE INDEX IF NOT EXISTS idx_pyp_strand_final_student ON public.pyp_strand_final_rating (student_id);

ALTER TABLE public.pyp_strand_final_rating ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read access to pyp_strand_final_rating" ON public.pyp_strand_final_rating;
CREATE POLICY "Allow read access to pyp_strand_final_rating" ON public.pyp_strand_final_rating FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow full access to pyp_strand_final_rating" ON public.pyp_strand_final_rating;
CREATE POLICY "Allow full access to pyp_strand_final_rating" ON public.pyp_strand_final_rating FOR ALL USING (true) WITH CHECK (true);
`

const PYP_UNIT_AND_ATL_ASSESS_SQL = `
-- ==============================================================================
-- SQL SCHEMA: pyp_unit_assessment & pyp_atl_assessment
-- Overall Unit Assessment & ATL Skills Assessment per Student
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.pyp_unit_assessment (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    unit_id BIGINT NOT NULL REFERENCES public.pyp_unit(id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    year_id BIGINT NOT NULL REFERENCES public.year(year_id) ON DELETE CASCADE,
    kelas_id BIGINT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
    semester SMALLINT NOT NULL DEFAULT 1,
    rating VARCHAR(50) NOT NULL DEFAULT 'N/A', -- 'N/A', 'Beginning', 'Developing', 'Achieving', 'Exceeding'
    notes TEXT,
    is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
    override_by_name VARCHAR(255),
    auto_rating VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by BIGINT,
    updated_at TIMESTAMPTZ,
    updated_by BIGINT,
    CONSTRAINT uq_pyp_unit_assessment UNIQUE (unit_id, student_id)
);

CREATE TABLE IF NOT EXISTS public.pyp_atl_assessment (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    unit_id BIGINT NOT NULL REFERENCES public.pyp_unit(id) ON DELETE CASCADE,
    atl_id BIGINT NOT NULL REFERENCES public.pyp_atls_list(id) ON DELETE CASCADE,
    student_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    year_id BIGINT NOT NULL REFERENCES public.year(year_id) ON DELETE CASCADE,
    kelas_id BIGINT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
    semester SMALLINT NOT NULL DEFAULT 1,
    rating VARCHAR(50) NOT NULL DEFAULT 'N/A', -- 'N/A', 'Beginning', 'Developing', 'Achieving', 'Exceeding'
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by BIGINT,
    updated_at TIMESTAMPTZ,
    updated_by BIGINT,
    CONSTRAINT uq_pyp_atl_assessment UNIQUE (unit_id, atl_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_pyp_unit_assess_unit_student ON public.pyp_unit_assessment(unit_id, student_id);
CREATE INDEX IF NOT EXISTS idx_pyp_unit_assess_kelas_sem ON public.pyp_unit_assessment(kelas_id, semester);
CREATE INDEX IF NOT EXISTS idx_pyp_atl_assess_unit_atl_student ON public.pyp_atl_assessment(unit_id, atl_id, student_id);
CREATE INDEX IF NOT EXISTS idx_pyp_atl_assess_kelas_sem ON public.pyp_atl_assessment(kelas_id, semester);

ALTER TABLE public.pyp_unit_assessment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pyp_atl_assessment ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all select pyp_unit_assessment" ON public.pyp_unit_assessment;
CREATE POLICY "Allow all select pyp_unit_assessment" ON public.pyp_unit_assessment FOR SELECT USING (true);
DROP POLICY IF EXISTS "Allow all insert pyp_unit_assessment" ON public.pyp_unit_assessment;
CREATE POLICY "Allow all insert pyp_unit_assessment" ON public.pyp_unit_assessment FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all update pyp_unit_assessment" ON public.pyp_unit_assessment;
CREATE POLICY "Allow all update pyp_unit_assessment" ON public.pyp_unit_assessment FOR UPDATE USING (true);
DROP POLICY IF EXISTS "Allow all delete pyp_unit_assessment" ON public.pyp_unit_assessment;
CREATE POLICY "Allow all delete pyp_unit_assessment" ON public.pyp_unit_assessment FOR DELETE USING (true);

DROP POLICY IF EXISTS "Allow all select pyp_atl_assessment" ON public.pyp_atl_assessment;
CREATE POLICY "Allow all select pyp_atl_assessment" ON public.pyp_atl_assessment FOR SELECT USING (true);
DROP POLICY IF EXISTS "Allow all insert pyp_atl_assessment" ON public.pyp_atl_assessment;
CREATE POLICY "Allow all insert pyp_atl_assessment" ON public.pyp_atl_assessment FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all update pyp_atl_assessment" ON public.pyp_atl_assessment;
CREATE POLICY "Allow all update pyp_atl_assessment" ON public.pyp_atl_assessment FOR UPDATE USING (true);
DROP POLICY IF EXISTS "Allow all delete pyp_atl_assessment" ON public.pyp_atl_assessment;
CREATE POLICY "Allow all delete pyp_atl_assessment" ON public.pyp_atl_assessment FOR DELETE USING (true);
`

const STRAND_RATING_OPTIONS = [
  { value: 'N/A', label: 'N/A' },
  { value: 'Beginning', label: 'Beginning' },
  { value: 'Developing', label: 'Developing' },
  { value: 'Achieving', label: 'Achieving' },
  { value: 'Exceeding', label: 'Exceeding' },
  { value: PYP_NOT_GRADED, label: 'Not Graded' }
]

const getRatingBadgeStyle = (rating, isDark) => {
  switch (rating) {
    case 'Exceeding':
      return {
        bg: isDark ? 'rgba(124, 58, 237, 0.18)' : '#F5F3FF',
        text: isDark ? '#DDD6FE' : '#6D28D9',
        border: isDark ? '#8B5CF6' : '#DDD6FE'
      }
    case 'Achieving':
      return {
        bg: isDark ? 'rgba(16, 185, 129, 0.18)' : '#ECFDF5',
        text: isDark ? '#A7F3D0' : '#047857',
        border: isDark ? '#10B981' : '#A7F3D0'
      }
    case 'Developing':
      return {
        bg: isDark ? 'rgba(59, 130, 246, 0.18)' : '#EFF6FF',
        text: isDark ? '#BFDBFE' : '#1D4ED8',
        border: isDark ? '#3B82F6' : '#BFDBFE'
      }
    case 'Beginning':
      return {
        bg: isDark ? 'rgba(245, 158, 11, 0.18)' : '#FFFBEB',
        text: isDark ? '#FDE68A' : '#B45309',
        border: isDark ? '#F59E0B' : '#FDE68A'
      }
    case 'Not Graded':
      return {
        bg: isDark ? 'rgba(148, 163, 184, 0.14)' : '#F1F5F9',
        text: isDark ? '#CBD5E1' : '#475569',
        border: isDark ? '#475569' : '#CBD5E1'
      }
    default:
      return {
        bg: isDark ? '#27272A' : '#F4F4F5',
        text: isDark ? '#A1A1AA' : '#71717A',
        border: isDark ? '#3F3F46' : '#E4E4E7'
      }
  }
}

export default function PypPage() {
  const { theme, isDark } = useTheme()

  // Main 5 Tabs: 'templates' | 'poi' | 'atl' | 'subjects' | 'comment'
  const [activeTab, setActiveTab] = useState('poi')

  // Sub-tabs inside Tab 1 (Master Templates): 'ci' | 'loi' | 'atls' | 'kc'
  const [masterSubTab, setMasterSubTab] = useState('ci')

  // Filter State (Academic Year & Selected PYP Class)
  const [selectedYear, setSelectedYear] = useState('')
  const [selectedYearId, setSelectedYearId] = useState('')
  const [selectedClassId, setSelectedClassId] = useState('')
  
  // PYP Report Print Modal States
  const [showPrintModal, setShowPrintModal] = useState(false)
  const [printModalSemester, setPrintModalSemester] = useState('1')
  const [printReportType, setPrintReportType] = useState('ib') // 'ib' | 'conversion'
  const [printScope, setPrintScope] = useState('class') // 'class' | 'single'
  const [printSingleStudentId, setPrintSingleStudentId] = useState('')
  const [printPaperSize, setPrintPaperSize] = useState('a4') // 'a4' | 'letter'
  const [printStudentsList, setPrintStudentsList] = useState([])
  const [loadingPrintStudents, setLoadingPrintStudents] = useState(false)
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false)
  const [exportingConversionExcel, setExportingConversionExcel] = useState(false)
  const [printBatchProgress, setPrintBatchProgress] = useState({ current: 0, total: 0, name: '' })
  const [showPrintDropdown, setShowPrintDropdown] = useState(false)
  const [showPypPreviewModal, setShowPypPreviewModal] = useState(false)
  const printDropdownRef = useRef(null)

  // -------------------------------------------------------------
  // NURSERY LEARNING PROGRESSION (DEVELOPMENTAL MILESTONES) STATES
  // -------------------------------------------------------------
  const [showNurseryMilestoneModal, setShowNurseryMilestoneModal] = useState(false)
  const [nurserySelectedStudentId, setNurserySelectedStudentId] = useState('')
  const [nurseryMilestoneAreas, setNurseryMilestoneAreas] = useState([])
  const [nurseryStudentScores, setNurseryStudentScores] = useState({}) // `${criteria_id}_${term}` -> score (0-3)
  const [nurseryStudentSuggestions, setNurseryStudentSuggestions] = useState({ 1: '', 2: '', 3: '', 4: '' })
  const [nurserySuggestionTerm, setNurserySuggestionTerm] = useState(1)
  const [nurseryExistingSuggestionTerms, setNurseryExistingSuggestionTerms] = useState([])
  const [nurserySuggestionMissingTermCol, setNurserySuggestionMissingTermCol] = useState(false)
  const [copiedNurseryTermSql, setCopiedNurseryTermSql] = useState(false)
  const [nurseryScoresLoading, setNurseryScoresLoading] = useState(false)
  const [nurseryScoresSaving, setNurseryScoresSaving] = useState(false)
  const [nurseryHasUnsavedChanges, setNurseryHasUnsavedChanges] = useState(false)
  const [showNurseryPrintModal, setShowNurseryPrintModal] = useState(false)
  const [nurseryPrintScope, setNurseryPrintScope] = useState('single') // 'single' | 'batch'
  const [nurseryPrintTerm, setNurseryPrintTerm] = useState(1) // 1 | 2 | 3 | 4
  const [nurseryPrintStartDate, setNurseryPrintStartDate] = useState(() => new Date().toISOString().split('T')[0])
  const [nurseryPrintEndDate, setNurseryPrintEndDate] = useState(() => new Date().toISOString().split('T')[0])
  const [nurseryPrintTeachers, setNurseryPrintTeachers] = useState('')
  const [nurseryIsPrinting, setNurseryIsPrinting] = useState(false)
  const [nurseryPrintProgress, setNurseryPrintProgress] = useState({ current: 0, total: 0, status: '' })

  // Close print dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (printDropdownRef.current && !printDropdownRef.current.contains(event.target)) {
        setShowPrintDropdown(false)
      }
    }
    if (showPrintDropdown) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('touchstart', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('touchstart', handleClickOutside)
    }
  }, [showPrintDropdown])

  // Handler to open print selection modal and fetch class students
  const handleOpenPrintModal = async (semester) => {
    if (!selectedClassId) {
      alert('Pilih kelas PYP terlebih dahulu.')
      return
    }
    setPrintModalSemester(semester)
    setPrintReportType('ib')
    setPrintScope('class')
    setPrintPaperSize('a4')
    setShowPrintModal(true)

    try {
      setLoadingPrintStudents(true)
      const { data: dsData, error: dsError } = await supabase
        .from('detail_siswa')
        .select('detail_siswa_id, detail_siswa_user_id')
        .eq('detail_siswa_kelas_id', Number(selectedClassId))

      if (!dsError && dsData && dsData.length > 0) {
        const uids = [...new Set(dsData.map(d => d.detail_siswa_user_id).filter(Boolean))]
        if (uids.length > 0) {
          const { data: usersData, error: uError } = await supabase
            .from('users')
            .select('user_id, user_nama_depan, user_nama_belakang, user_birth_date')
            .in('user_id', uids)

          if (!uError && usersData) {
            const userMap = new Map()
            usersData.forEach(u => userMap.set(u.user_id, u))

            const stds = dsData.map(ds => {
              const u = userMap.get(ds.detail_siswa_user_id)
              return {
                detail_siswa_id: ds.detail_siswa_id,
                user_id: ds.detail_siswa_user_id,
                user_nama_depan: u?.user_nama_depan || 'Unknown',
                user_nama_belakang: u?.user_nama_belakang || '',
                user_birth_date: u?.user_birth_date || null
              }
            }).sort((a, b) => (a.user_nama_depan || '').localeCompare(b.user_nama_depan || ''))

            setPrintStudentsList(stds)
            if (stds.length > 0) {
              setPrintSingleStudentId(stds[0].user_id.toString())
            }
          }
        } else {
          setPrintStudentsList([])
        }
      } else {
        setPrintStudentsList([])
      }
    } catch (err) {
      console.error('Error fetching students for print modal:', err)
    } finally {
      setLoadingPrintStudents(false)
    }
  }

  // Handler to execute PDF generation from modal settings
  const handleExecutePrintPdf = async () => {
    try {
      setIsGeneratingPdf(true)
      setPrintBatchProgress({ current: 0, total: 0, name: 'Starting...' })
      const commonOpts = {
        classId: selectedClassId,
        className: currentSelectedClassObj?.kelas_nama,
        yearId: selectedYearId,
        yearName: selectedYear,
        semester: printModalSemester,
        paperSize: printPaperSize,
        targetStudentId: printScope === 'single' ? printSingleStudentId : 'all',
        onProgress: (current, total, name) => setPrintBatchProgress({ current, total, name }),
        onLoading: (isLoading) => setIsGeneratingPdf(isLoading),
        onError: (err) => alert('Gagal menghasilkan report PDF: ' + (err?.message || err))
      }

      if (printReportType === 'conversion' && currentSelectedClassObj && !currentSelectedClassObj.is_nursery) {
        await generatePypConversionReportPDF(commonOpts)
      } else {
        await generatePypClassReportPDF(commonOpts)
      }
      setShowPrintModal(false)
    } catch (err) {
      console.error('Error generating PYP PDF:', err)
      alert('Gagal menghasilkan report PDF: ' + (err?.message || err))
    } finally {
      setIsGeneratingPdf(false)
      setPrintBatchProgress({ current: 0, total: 0, name: '' })
    }
  }

  const handleExportConversionExcel = async () => {
    if (!selectedClassId || !selectedYearId) {
      alert('Pilih Academic Year dan Class terlebih dahulu.')
      return
    }
    if (!currentSelectedClassObj || currentSelectedClassObj.is_nursery) {
      alert('Export Excel Conversion hanya tersedia untuk kelas SD.')
      return
    }
    await exportPypConversionExcel({
      classId: selectedClassId,
      className: currentSelectedClassObj.kelas_nama,
      yearId: selectedYearId,
      yearName: selectedYear,
      onLoading: (isLoading) => setExportingConversionExcel(isLoading),
      onError: (err) => alert('Gagal mengekspor Excel Conversion: ' + (err?.message || err))
    })
  }

  // Auth & Permissions States
  const [currentUser, setCurrentUser] = useState(null)
  const [userIsAdmin, setUserIsAdmin] = useState(false)
  const [userIsPrincipal, setUserIsPrincipal] = useState(false)
  const [userIsCurriculum, setUserIsCurriculum] = useState(false)
  const [allRawClasses, setAllRawClasses] = useState([])
  const [allPypClassesList, setAllPypClassesList] = useState([])
  const [masterPypSubjects, setMasterPypSubjects] = useState([])
  const [masterPypSubjectClasses, setMasterPypSubjectClasses] = useState([])
  const [authChecked, setAuthChecked] = useState(false)

  // Master Database Data States
  const [years, setYears] = useState([])
  const [units, setUnits] = useState([])
  const [subjects, setSubjects] = useState([])
  const [pypUnitsList, setPypUnitsList] = useState([]) // From dedicated `pyp_unit` table
  const [loading, setLoading] = useState(true)

  // Auth Initialization Effect
  useEffect(() => {
    async function initAuth() {
      try {
        const u = getUserData()
        if (u) {
          setCurrentUser(u)
          const uid = u.user_id || u.userID || u.id
          let adminFlag = Boolean(u.isAdmin || u.is_admin)
          let principalFlag = Boolean(u.isPrincipal || u.is_principal)
          let curriculumFlag = Boolean(u.isCurriculum || u.is_curriculum)

          let enrichedUser = u
          if (uid) {
            try {
              const { data: dbUser } = await supabase
                .from('users')
                .select('user_id, user_role_id, user_nama_depan, user_nama_belakang, role:user_role_id(role_id, role_name, is_admin, is_principal, is_curriculum)')
                .eq('user_id', Number(uid))
                .single()

              if (dbUser) {
                enrichedUser = {
                  ...u,
                  user_nama_depan: dbUser.user_nama_depan || u.user_nama_depan,
                  user_nama_belakang: dbUser.user_nama_belakang || u.user_nama_belakang,
                }
                setCurrentUser(enrichedUser)
              }

              if (dbUser?.role) {
                if (dbUser.role.is_admin) adminFlag = true
                if (dbUser.role.is_principal) principalFlag = true
                if (dbUser.role.is_curriculum) curriculumFlag = true
              }
            } catch (err) {
              console.warn('Error verifying user role from DB:', err)
            }
          }

          setUserIsAdmin(adminFlag)
          setUserIsPrincipal(principalFlag)
          setUserIsCurriculum(curriculumFlag)
        }
      } finally {
        setAuthChecked(true)
      }
    }
    initAuth()
  }, [])

  const isAdminOrPrincipal = userIsAdmin || userIsPrincipal || userIsCurriculum

  const currentUid = useMemo(() => {
    return currentUser?.user_id || currentUser?.userID || currentUser?.id || null
  }, [currentUser])

  const currentUserDisplayName = useMemo(() => {
    const first = currentUser?.user_nama_depan || currentUser?.firstName || ''
    const last = currentUser?.user_nama_belakang || currentUser?.lastName || ''
    const full = `${first} ${last}`.trim()
    return full || currentUser?.name || currentUser?.username || 'Teacher'
  }, [currentUser])

  // Check if user has EVER been a homeroom teacher in ANY academic year (homeroom 1 or 2)
  const isHomeroomEver = useMemo(() => {
    if (isAdminOrPrincipal) return true
    if (!currentUid) return false
    return allRawClasses.some(k => isHomeroomOfClass(k, currentUid))
  }, [allRawClasses, currentUid, isAdminOrPrincipal])

  // Pair map `${subject_id}_${kelas_id}` -> pyp_subject_class row (with optional teacher_user_id overrides)
  const subjectClassByPairMap = useMemo(() => {
    const map = new Map()
    for (const sc of masterPypSubjectClasses) {
      map.set(`${Number(sc.subject_id)}_${Number(sc.kelas_id)}`, sc)
    }
    return map
  }, [masterPypSubjectClasses])

  // Resolve active subjects for a given class that the current user is allowed to teach/assess
  const getAuthorizedSubjectsForClass = useMemo(() => {
    return (cls) => {
      if (!cls) return []
      const cid = Number(cls.kelas_id)
      const subjectIdsForClass = new Set(
        masterPypSubjectClasses
          .filter(sc => Number(sc.kelas_id) === cid)
          .map(sc => Number(sc.subject_id))
      )

      let candidates = []
      const linked = masterPypSubjects.filter(s => subjectIdsForClass.has(Number(s.id)))
      if (linked.length > 0) {
        if (selectedYearId) {
          const yearMatched = linked.filter(s => String(s.year_id) === String(selectedYearId))
          candidates = yearMatched.length > 0 ? yearMatched : linked
        } else {
          candidates = linked
        }
      } else if (subjectIdsForClass.size === 0) {
        // Fallback only when the class has zero rows in pyp_subject_class
        candidates = selectedYearId
          ? masterPypSubjects.filter(s => !s.year_id || String(s.year_id) === String(selectedYearId))
          : masterPypSubjects
      }

      if (isAdminOrPrincipal) return candidates

      return candidates.filter(subj =>
        canUserAccessPypSubjectInClass({
          userId: currentUid,
          isAdminOrPrincipal,
          subject: subj,
          subjectClassRow: subjectClassByPairMap.get(`${Number(subj.id)}_${cid}`) || null,
          cls
        })
      )
    }
  }, [masterPypSubjects, masterPypSubjectClasses, selectedYearId, isAdminOrPrincipal, currentUid, subjectClassByPairMap])

  // PYP Classes accessible to the current user (dynamic per activeTab: homeroom vs subject assignments)
  const pypClasses = useMemo(() => {
    let yearClasses = allPypClassesList
    if (selectedYearId) {
      const yearFiltered = allPypClassesList.filter(k => !k.kelas_year_id || String(k.kelas_year_id) === String(selectedYearId))
      if (yearFiltered.length > 0) {
        yearClasses = yearFiltered
      }
    }

    if (isAdminOrPrincipal) return yearClasses

    if (activeTab === 'subject') {
      return yearClasses.filter(k => getAuthorizedSubjectsForClass(k).length > 0)
    }

    return yearClasses.filter(k => isHomeroomOfClass(k, currentUid))
  }, [allPypClassesList, isAdminOrPrincipal, activeTab, currentUid, selectedYearId, getAuthorizedSubjectsForClass])

  // Keep selectedClassId pointing to a valid accessible class
  useEffect(() => {
    if (pypClasses.length > 0) {
      const exists = pypClasses.some(c => c.kelas_id.toString() === selectedClassId)
      if (!exists) {
        setSelectedClassId(pypClasses[0].kelas_id.toString())
      }
    } else {
      setSelectedClassId('')
    }
  }, [pypClasses, selectedClassId])

  // Access permissions
  const canAccessTemplates = isAdminOrPrincipal

  const canAccessClassAndHomeroom = useMemo(() => {
    return isAdminOrPrincipal || isHomeroomEver
  }, [isAdminOrPrincipal, isHomeroomEver])

  // Any authenticated user allowed past AccessGuard / Menu Management can open Tab Subject
  // (their visible classes & subjects inside Tab Subject are scoped dynamically by Homeroom / Specific Teacher assignment)
  const canAccessSubjects = authChecked && Boolean(currentUser)
  const canAccessRecap = canAccessClassAndHomeroom || canAccessSubjects

  // All PYP classes in the selected Academic Year visible inside Grade Completeness Recap
  const recapAccessibleClasses = useMemo(() => {
    let yearClasses = allPypClassesList
    if (selectedYearId) {
      const yearFiltered = allPypClassesList.filter(k => !k.kelas_year_id || String(k.kelas_year_id) === String(selectedYearId))
      if (yearFiltered.length > 0) yearClasses = yearFiltered
    }
    if (isAdminOrPrincipal) return yearClasses
    return yearClasses.filter(k => isHomeroomOfClass(k, currentUid) || getAuthorizedSubjectsForClass(k).length > 0)
  }, [allPypClassesList, selectedYearId, isAdminOrPrincipal, currentUid, getAuthorizedSubjectsForClass])

  const allowedTabs = useMemo(() => {
    const tabs = []
    if (canAccessTemplates) tabs.push('templates')
    if (canAccessClassAndHomeroom) tabs.push('poi')
    if (canAccessSubjects) tabs.push('subject')
    if (canAccessClassAndHomeroom) tabs.push('daily_attendance')
    if (canAccessClassAndHomeroom) tabs.push('homeroom_comment')
    if (canAccessRecap) tabs.push('recap')
    return tabs
  }, [canAccessTemplates, canAccessClassAndHomeroom, canAccessSubjects, canAccessRecap])

  // Automatically switch activeTab if current tab is not permitted
  useEffect(() => {
    if (!authChecked) return
    if (allowedTabs.length > 0 && !allowedTabs.includes(activeTab)) {
      if (allowedTabs.includes('poi')) {
        setActiveTab('poi')
      } else {
        setActiveTab(allowedTabs[0])
      }
    }
  }, [allowedTabs, activeTab, authChecked])

  // Master Lists Data States (pyp_ci_list, pyp_loi_list, pyp_atls_list, pyp_kc_list)
  const [ciList, setCiList] = useState([])
  const [loiList, setLoiList] = useState([])
  const [atlsList, setAtlsList] = useState([])
  const [kcList, setKcList] = useState([])
  const [loadingMaster, setLoadingMaster] = useState(false)

  // Pivot Relationships States (pyploiunit, pypkcunit, pypatlsunit)
  const [loiPivots, setLoiPivots] = useState([])
  const [kcPivots, setKcPivots] = useState([])
  const [atlPivots, setAtlPivots] = useState([])

  // Master List Modals & Form
  const [showMasterModal, setShowMasterModal] = useState(false)
  const [editingItem, setEditingItem] = useState(null)
  const [masterFormData, setMasterFormData] = useState({ name: '', key: '', question: '', definition: '', image_url: '' })
  const [uploadingAtlImage, setUploadingAtlImage] = useState(false)

  // Master Templates Search & Pagination States
  const [masterSearchQuery, setMasterSearchQuery] = useState('')
  const [masterPage, setMasterPage] = useState(1)
  const MASTER_ITEMS_PER_PAGE = 10

  const currentRawMasterList = useMemo(() => {
    if (masterSubTab === 'ci') return ciList
    if (masterSubTab === 'loi') return loiList
    if (masterSubTab === 'atls') return atlsList
    if (masterSubTab === 'kc') return kcList
    return []
  }, [masterSubTab, ciList, loiList, atlsList, kcList])

  const filteredMasterList = useMemo(() => {
    if (!masterSearchQuery.trim()) return currentRawMasterList
    const q = masterSearchQuery.toLowerCase().trim()
    return currentRawMasterList.filter(item => {
      const nameMatch = item.name && item.name.toLowerCase().includes(q)
      const keyMatch = item.key && item.key.toLowerCase().includes(q)
      const questionMatch = item.question && item.question.toLowerCase().includes(q)
      const defMatch = item.definition && item.definition.toLowerCase().includes(q)
      return nameMatch || keyMatch || questionMatch || defMatch
    })
  }, [currentRawMasterList, masterSearchQuery])

  const totalMasterPages = Math.max(Math.ceil(filteredMasterList.length / MASTER_ITEMS_PER_PAGE), 1)

  const paginatedMasterList = useMemo(() => {
    const start = (masterPage - 1) * MASTER_ITEMS_PER_PAGE
    return filteredMasterList.slice(start, start + MASTER_ITEMS_PER_PAGE)
  }, [filteredMasterList, masterPage])

  const handleMasterSubTabChange = (tabKey) => {
    setMasterSubTab(tabKey)
    setMasterSearchQuery('')
    setMasterPage(1)
  }

  // New PYP Class Unit Wizard Modal States
  const [showClassUnitModal, setShowClassUnitModal] = useState(false)
  const [wizardStep, setWizardStep] = useState(1) // Steps 1 to 4
  const [submittingUnit, setSubmittingUnit] = useState(false)
  const [notif, setNotif] = useState({ isOpen: false, title: '', message: '', type: 'success' })

  // Form State for New Unit of Inquiry in a Class
  const [unitFormData, setUnitFormData] = useState({
    title: '',
    centralIdea: '',
    theme: 'Who We Are',
    duration: '6',
    semester: '1'
  })
  const [selectedLoiIds, setSelectedLoiIds] = useState([])
  const [selectedKcIds, setSelectedKcIds] = useState([])
  const [selectedAtlIds, setSelectedAtlIds] = useState([])
  const [atlNotes, setAtlNotes] = useState({}) // { [atlId]: string }
  const [kcNotes, setKcNotes] = useState({}) // { [kcId]: string }
  const [showCiSuggestions, setShowCiSuggestions] = useState(false)
  const [selectedCiObj, setSelectedCiObj] = useState(null)
  const [searchCiQuery, setSearchCiQuery] = useState('')
  const [showLoiSuggestions, setShowLoiSuggestions] = useState(false)
  const [selectedLoiObjs, setSelectedLoiObjs] = useState([])
  const [searchLoiQuery, setSearchLoiQuery] = useState('')
  const [editingUnit, setEditingUnit] = useState(null)

  // Copy Unit Modal States
  const [showCopyModal, setShowCopyModal] = useState(false)
  const [copySourceYear, setCopySourceYear] = useState('')
  const [copySourceClassId, setCopySourceClassId] = useState('')
  const [copySourceUnitId, setCopySourceUnitId] = useState('')
  const [submittingCopy, setSubmittingCopy] = useState(false)

  // -------------------------------------------------------------
  // SUBJECT & STRAND ASSESSMENT TAB STATES (Tab 3: Subject)
  // -------------------------------------------------------------
  const [masterPypStrands, setMasterPypStrands] = useState([])
  const [masterPypStrandClasses, setMasterPypStrandClasses] = useState([])
  const [subjectTabSubjectId, setSubjectTabSubjectId] = useState('')
  const [classStudents, setClassStudents] = useState([])
  const [assessmentsMap, setAssessmentsMap] = useState({}) // { [`${studentId}_${strandId}_${unitId}`]: 'Beginning' | ... }
  const [finalStrandOverridesMap, setFinalStrandOverridesMap] = useState({}) // { [`${studentId}_${strandId}_${semester}`]: row }
  const [savingFinalAssessKey, setSavingFinalAssessKey] = useState(null)
  const [dbFinalAssessSetupNeeded, setDbFinalAssessSetupNeeded] = useState(false)
  const [copiedFinalAssessSql, setCopiedFinalAssessSql] = useState(false)
  const [savingAssessments, setSavingAssessments] = useState(false)
  const [dbAssessSetupNeeded, setDbAssessSetupNeeded] = useState(false)
  const [copiedAssessSql, setCopiedAssessSql] = useState(false)
  const [studentSearchQuery, setStudentSearchQuery] = useState('')
  const [activeGradingSemester, setActiveGradingSemester] = useState('1') // '1' | '2'
  const [activeGradingUnit, setActiveGradingUnit] = useState('') // String(pyp_unit.id) | 'avg' | ''
  const [scopeConfirmModal, setScopeConfirmModal] = useState({
    isOpen: false,
    strandId: null,
    strandName: '',
    currentScope: '',
    targetScope: '',
    saving: false
  })

  // -------------------------------------------------------------
  // HOMEROOM TEACHER COMMENTS & ATTENDANCE STATES (Tab 5)
  // -------------------------------------------------------------
  const [homeroomCommentsMap, setHomeroomCommentsMap] = useState({}) // { [studentId]: { comment_text, absent, present, late, excused, comment_id, saved } }
  const [loadingHomeroomComments, setLoadingHomeroomComments] = useState(false)
  const [savingHomeroomStudentId, setSavingHomeroomStudentId] = useState(null)
  const [savingAllHomeroomComments, setSavingAllHomeroomComments] = useState(false)

  // -------------------------------------------------------------
  // UNIT & ATL ASSESSMENT MODAL STATES (Tab 2: Class)
  // -------------------------------------------------------------
  const [showUnitAssessModal, setShowUnitAssessModal] = useState(false)
  const [activeAssessingUnit, setActiveAssessingUnit] = useState(null)
  const [unitAssessMap, setUnitAssessMap] = useState({}) // { [studentId]: { rating: 'Achieving', notes: '...' } }
  const [unitAtlAssessMap, setUnitAtlAssessMap] = useState({}) // { [`${studentId}_${atlId}`]: 'Achieving' }
  const [loadingUnitAssess, setLoadingUnitAssess] = useState(false)
  const [unitAssessSearch, setUnitAssessSearch] = useState('')
  const [dbUnitAssessSetupNeeded, setDbUnitAssessSetupNeeded] = useState(false)
  const [copiedUnitAssessSql, setCopiedUnitAssessSql] = useState(false)
  const [savingUnitAssessId, setSavingUnitAssessId] = useState(null)

  // Fetch Master PYP Subjects, Classes Junction, Strands, and Strict Per-Class Strand Mapping
  const fetchPypMasterCurriculum = async () => {
    try {
      const [subData, scData, strandData, stcData] = await Promise.all([
        fetchAllRows((from, to) =>
          supabase.from('pyp_subject').select('*').eq('is_active', true).order('order_index', { ascending: true }).order('name', { ascending: true }).order('id', { ascending: true }).range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('pyp_subject_class').select('*').order('id', { ascending: true }).range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('pyp_subject_strand').select('*').eq('is_active', true).order('order_index', { ascending: true }).order('name', { ascending: true }).order('id', { ascending: true }).range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('pyp_subject_strand_class').select('*').order('order_index', { ascending: true }).order('id', { ascending: true }).range(from, to)
        ).catch(() => [])
      ])
      setMasterPypSubjects(subData || [])
      setMasterPypSubjectClasses(scData || [])
      setMasterPypStrands(strandData || [])
      setMasterPypStrandClasses(stcData || [])
    } catch (err) {
      console.warn('PYP master subjects and strands fetch notice:', err)
    }
  }

  // Fetch Class Students from detail_siswa & users
  const fetchClassStudents = async (targetClassId) => {
    if (!targetClassId) {
      setClassStudents([])
      return
    }
    try {
      const { data: dsData, error: dsError } = await supabase
        .from('detail_siswa')
        .select('detail_siswa_id, detail_siswa_user_id')
        .eq('detail_siswa_kelas_id', Number(targetClassId))

      if (dsError) throw dsError

      if (dsData && dsData.length > 0) {
        const uids = [...new Set(dsData.map(d => d.detail_siswa_user_id).filter(Boolean))]
        if (uids.length > 0) {
          const { data: usersData, error: uError } = await supabase
            .from('users')
            .select('user_id, user_nama_depan, user_nama_belakang, user_birth_date, resign_date')
            .in('user_id', uids)

          if (!uError && usersData) {
            const userMap = new Map()
            usersData.forEach(u => userMap.set(u.user_id, u))

            const students = dsData.map(ds => {
              const u = userMap.get(ds.detail_siswa_user_id)
              return {
                detail_siswa_id: ds.detail_siswa_id,
                user_id: ds.detail_siswa_user_id,
                user_nama_depan: u?.user_nama_depan || 'Unknown',
                user_nama_belakang: u?.user_nama_belakang || '',
                user_birth_date: u?.user_birth_date || null,
                resign_date: u?.resign_date || null
              }
            }).sort((a, b) => (a.user_nama_depan || '').localeCompare(b.user_nama_depan || ''))

            setClassStudents(students)
          } else {
            setClassStudents([])
          }
        } else {
          setClassStudents([])
        }
      } else {
        setClassStudents([])
      }
    } catch (err) {
      console.error('Error fetching class students:', err)
      setClassStudents([])
    }
  }

  // -------------------------------------------------------------
  // NURSERY LEARNING PROGRESSION (DEVELOPMENTAL MILESTONES) HANDLERS
  // -------------------------------------------------------------
  const fetchNurseryStudentScores = async (classId, studentId) => {
    if (!classId || !studentId) {
      setNurseryStudentScores({})
      return
    }
    try {
      const { data: progressRows, error: pErr } = await supabase
        .from('nursery_student_progress')
        .select('criteria_id, term, score, notes')
        .eq('kelas_id', Number(classId))
        .eq('student_user_id', Number(studentId))

      if (pErr) throw new Error(pErr.message)

      const scoresMap = {}
      ;(progressRows || []).forEach(r => {
        scoresMap[`${r.criteria_id}_${r.term}`] = r.score
      })

      setNurseryStudentScores(scoresMap)

      // Fetch suggestions to move forward for this student (per Term 1-4)
      try {
        const { data: sgRows, error: sgErr } = await supabase
          .from('nursery_student_suggestion')
          .select('term, suggestion_text')
          .eq('kelas_id', Number(classId))
          .eq('student_user_id', Number(studentId))

        if (sgErr && (sgErr.code === '42703' || sgErr.message?.includes('term'))) {
          setNurserySuggestionMissingTermCol(true)
          const { data: legacySg, error: legacyErr } = await supabase
            .from('nursery_student_suggestion')
            .select('suggestion_text')
            .eq('kelas_id', Number(classId))
            .eq('student_user_id', Number(studentId))
            .maybeSingle()

          const legacyText = (!legacyErr && legacySg?.suggestion_text) ? legacySg.suggestion_text : ''
          setNurseryStudentSuggestions({ 1: legacyText, 2: '', 3: '', 4: '' })
          setNurseryExistingSuggestionTerms(legacySg ? [1] : [])
        } else {
          setNurserySuggestionMissingTermCol(false)
          const nextMap = { 1: '', 2: '', 3: '', 4: '' }
          const existingTerms = []
          if (!sgErr && Array.isArray(sgRows)) {
            sgRows.forEach(r => {
              const tNum = Number(r.term || 1)
              if (tNum >= 1 && tNum <= 4) {
                nextMap[tNum] = r.suggestion_text || ''
                if (!existingTerms.includes(tNum)) existingTerms.push(tNum)
              }
            })
          }
          setNurseryStudentSuggestions(nextMap)
          setNurseryExistingSuggestionTerms(existingTerms)
        }
      } catch (e) {
        setNurseryStudentSuggestions({ 1: '', 2: '', 3: '', 4: '' })
        setNurseryExistingSuggestionTerms([])
      }

      setNurseryHasUnsavedChanges(false)
    } catch (err) {
      console.error('Error fetching student scores and suggestions:', err)
    }
  }

  const handleOpenNurseryMilestoneModal = async () => {
    if (!currentSelectedClassObj) return
    setShowNurseryMilestoneModal(true)
    setNurseryScoresLoading(true)

    try {
      // 1. Fetch developmental areas and criteria for this class
      const { data: areas, error: aErr } = await supabase
        .from('class_development_areas')
        .select(`
          area_id,
          area_name,
          sort_order,
          criteria:class_development_criteria(
            criteria_id,
            criteria_text,
            criteria_translation,
            sort_order
          )
        `)
        .eq('kelas_id', currentSelectedClassObj.kelas_id)
        .order('sort_order', { ascending: true })
        .order('area_id', { ascending: true })

      if (aErr) throw new Error(aErr.message)

      const sortedAreas = (areas || []).map(a => ({
        ...a,
        criteria: (a.criteria || []).sort((c1, c2) => (c1.sort_order || 0) - (c2.sort_order || 0))
      }))
      setNurseryMilestoneAreas(sortedAreas)

      // 2. Select initial student from classStudents
      let activeStudentId = nurserySelectedStudentId
      if (!activeStudentId || !classStudents.some(s => s.user_id.toString() === activeStudentId.toString())) {
        if (classStudents.length > 0) {
          activeStudentId = classStudents[0].user_id.toString()
          setNurserySelectedStudentId(activeStudentId)
        }
      }

      // 3. Load student scores
      if (activeStudentId) {
        await fetchNurseryStudentScores(currentSelectedClassObj.kelas_id, activeStudentId)
      }
    } catch (err) {
      console.error('Error opening milestone modal:', err)
      setNotif({
        isOpen: true,
        type: 'error',
        title: 'Error Loading Milestones',
        message: err.message
      })
    } finally {
      setNurseryScoresLoading(false)
    }
  }

  const handleChangeNurseryStudent = async (newStudentId) => {
    if (nurseryHasUnsavedChanges) {
      if (!confirm('You have unsaved milestone scores. Do you want to discard them and switch student?')) {
        return
      }
    }
    setNurserySelectedStudentId(newStudentId)
    setNurseryScoresLoading(true)
    await fetchNurseryStudentScores(currentSelectedClassObj.kelas_id, newStudentId)
    setNurseryScoresLoading(false)
  }

  const handleToggleScore = (criteriaId, term, clickedBoxNumber) => {
    const getTermScore = (t) => nurseryStudentScores[`${criteriaId}_${t}`] || 0
    const currentScore = getTermScore(term)

    // Calculate minimum allowed score based on previous terms
    // (Next term cannot be lower than previous terms: Term T >= Term T-1)
    let minAllowed = 0
    for (let t = 1; t < term; t++) {
      const prevScore = getTermScore(t)
      if (prevScore > minAllowed) {
        minAllowed = prevScore
      }
    }

    let targetScore = clickedBoxNumber

    if (currentScore === clickedBoxNumber) {
      if (currentScore > minAllowed) {
        targetScore = minAllowed
      } else {
        setNotif({
          isOpen: true,
          type: 'warning',
          title: 'Score Progression Limit',
          message: `Term ${term} score cannot be less than Term ${term - 1} (minimum ${minAllowed}).`
        })
        return
      }
    } else if (clickedBoxNumber < minAllowed) {
      setNotif({
        isOpen: true,
        type: 'warning',
        title: 'Score Progression Limit',
        message: `Term ${term} score cannot be less than Term ${term - 1} (minimum ${minAllowed}).`
      })
      return
    }

    setNurseryStudentScores(prev => {
      const nextScores = { ...prev }
      nextScores[`${criteriaId}_${term}`] = targetScore

      // Auto-propagate to subsequent terms: "misal ketika term 1 sudah 3, maka term 2, 3, 4 otomatis 3"
      if (targetScore > 0) {
        for (let nextT = term + 1; nextT <= 4; nextT++) {
          const nextKey = `${criteriaId}_${nextT}`
          const currentNextScore = nextScores[nextKey] || 0
          if (currentNextScore < targetScore) {
            nextScores[nextKey] = targetScore
          }
        }
      }

      return nextScores
    })
    setNurseryHasUnsavedChanges(true)
  }

  const handleSaveNurseryScores = async () => {
    if (!currentSelectedClassObj || !nurserySelectedStudentId) return
    setNurseryScoresSaving(true)

    try {
      const rows = []
      nurseryMilestoneAreas.forEach(area => {
        (area.criteria || []).forEach(crit => {
          for (let term = 1; term <= 4; term++) {
            const score = nurseryStudentScores[`${crit.criteria_id}_${term}`] || 0
            rows.push({
              kelas_id: currentSelectedClassObj.kelas_id,
              student_user_id: Number(nurserySelectedStudentId),
              criteria_id: crit.criteria_id,
              term: term,
              score: score,
              updated_at: new Date().toISOString()
            })
          }
        })
      })

      if (rows.length > 0) {
        const { error: upsertErr } = await supabase
          .from('nursery_student_progress')
          .upsert(rows, { onConflict: 'student_user_id, criteria_id, term' })

        if (upsertErr) throw new Error(upsertErr.message)
      }

      // Save suggestions to move forward (per Term 1-4)
      if (nurserySuggestionMissingTermCol) {
        const hasHigherTermText = [2, 3, 4].some(t => (nurseryStudentSuggestions[t] || '').trim() !== '')
        if (hasHigherTermText) {
          throw new Error('Kolom "term" belum aktif di tabel nursery_student_suggestion. Harap jalankan migrasi SQL migrations/add-term-to-nursery-student-suggestion.sql di Supabase SQL Editor terlebih dahulu.')
        }
        const { error: legacySaveErr } = await supabase
          .from('nursery_student_suggestion')
          .upsert([
            {
              kelas_id: currentSelectedClassObj.kelas_id,
              student_user_id: Number(nurserySelectedStudentId),
              suggestion_text: nurseryStudentSuggestions[1] || '',
              updated_at: new Date().toISOString()
            }
          ], { onConflict: 'kelas_id, student_user_id' })
        if (legacySaveErr) throw new Error(legacySaveErr.message)
      } else {
        const nowISO = new Date().toISOString()
        const suggestionRows = [1, 2, 3, 4]
          .filter(t => (nurseryStudentSuggestions[t] || '').trim() !== '' || nurseryExistingSuggestionTerms.includes(t))
          .map(t => ({
            kelas_id: currentSelectedClassObj.kelas_id,
            student_user_id: Number(nurserySelectedStudentId),
            term: t,
            suggestion_text: nurseryStudentSuggestions[t] || '',
            updated_at: nowISO
          }))

        if (suggestionRows.length > 0) {
          const { error: sgSaveErr } = await supabase
            .from('nursery_student_suggestion')
            .upsert(suggestionRows, { onConflict: 'kelas_id, student_user_id, term' })

          if (sgSaveErr) {
            throw new Error(sgSaveErr.message || 'Error saving suggestion(s) to move forward')
          }

          setNurseryExistingSuggestionTerms(prev => {
            const merged = new Set(prev)
            suggestionRows.forEach(r => merged.add(r.term))
            return Array.from(merged)
          })
        }
      }

      setNurseryHasUnsavedChanges(false)
      setNotif({
        isOpen: true,
        type: 'success',
        title: 'Saved Successfully',
        message: 'Learning progression scores and suggestions saved successfully!'
      })
    } catch (err) {
      console.error('Error saving nursery scores:', err)
      setNotif({
        isOpen: true,
        type: 'error',
        title: 'Failed to Save Scores',
        message: err.message
      })
    } finally {
      setNurseryScoresSaving(false)
    }
  }

  const formatNurseryDatePreview = (startDate, endDate, term = null) => {
    const formatDateLong = (dateStr) => {
      if (!dateStr) return ''
      const parts = dateStr.split('-')
      if (parts.length === 3) {
        const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
        const day = parts[2]
        const mIdx = parseInt(parts[1], 10) - 1
        const year = parts[0]
        return `${day} ${months[mIdx] || ''} ${year}`
      }
      return dateStr
    }
    const s = formatDateLong(startDate)
    const e = formatDateLong(endDate)
    const rawDateRange = (s && e) ? `${s} - ${e}` : (s || e || '')
    const termLabel = term ? (String(term).toLowerCase().startsWith('term') ? term : `Term ${term}`) : ''
    if (termLabel && rawDateRange) return `${termLabel} (${rawDateRange})`
    if (termLabel) return termLabel
    if (rawDateRange) return `(${rawDateRange})`
    return ''
  }

  const handleOpenNurseryPrintModal = async () => {
    setNurseryPrintTerm(nurserySuggestionTerm)
    setShowNurseryPrintModal(true)
    if (!nurseryPrintTeachers && (currentSelectedClassObj?.kelas_user_id || currentSelectedClassObj?.kelas_user_id_2)) {
      try {
        const teacherIds = [currentSelectedClassObj.kelas_user_id, currentSelectedClassObj.kelas_user_id_2].filter(Boolean)
        const { data: uData } = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang')
          .in('user_id', teacherIds)
        if (uData && uData.length > 0) {
          const names = teacherIds
            .map(id => uData.find(u => u.user_id === id))
            .filter(Boolean)
            .map(u => `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim())
          setNurseryPrintTeachers(names.join(' & '))
        }
      } catch (err) {
        console.warn('Could not prefill homeroom teacher:', err)
      }
    }
  }

  const handleExecuteNurseryPrint = async () => {
    if (!currentSelectedClassObj) return
    setNurseryIsPrinting(true)
    setNurseryPrintProgress({ current: 0, total: 0, status: 'Preparing document...' })

    try {
      let targetStudents = []
      if (nurseryPrintScope === 'single') {
        const found = classStudents.find(s => s.user_id.toString() === nurserySelectedStudentId)
        if (found) {
          targetStudents = [found]
        } else if (classStudents.length > 0) {
          targetStudents = [classStudents[0]]
        }
      } else {
        targetStudents = classStudents
      }

      if (targetStudents.length === 0) {
        alert('No students found in this class to print.')
        setNurseryIsPrinting(false)
        return
      }

      // Yield to React to ensure modal spinner and progress bar render cleanly
      await new Promise(r => setTimeout(r, 50))

      await generateNurseryLearningProgressionPDF({
        classId: currentSelectedClassObj.kelas_id,
        className: currentSelectedClassObj.kelas_nama,
        studentsList: targetStudents,
        term: nurseryPrintTerm,
        startDate: nurseryPrintStartDate,
        endDate: nurseryPrintEndDate,
        homeroomTeachers: nurseryPrintTeachers,
        onProgress: (cur, tot, status) => {
          setNurseryPrintProgress({ current: cur, total: tot, status })
        },
        onError: (err) => {
          setNotif({
            isOpen: true,
            type: 'error',
            title: 'Print Error',
            message: err.message || 'Failed to generate PDF'
          })
        }
      })

      setShowNurseryPrintModal(false)
    } catch (err) {
      console.error('Print execution error:', err)
      setNotif({
        isOpen: true,
        type: 'error',
        title: 'Print Error',
        message: err.message || 'Failed to generate PDF'
      })
    } finally {
      setNurseryIsPrinting(false)
    }
  }

  const isMissingFinalStrandTableError = (err) => {
    if (!err) return false
    const code = String(err.code || '')
    const msg = String(err.message || err.details || err.hint || '').toLowerCase()
    return code === '42P01' || code === 'PGRST205' || msg.includes('pyp_strand_final_rating')
  }

  // Fetch Strand Assessments + Semester Final Override rows for current year, class, and subject (chunked >1000 safe)
  const fetchStrandAssessments = async (yearId, classId, subjectId) => {
    if (!yearId || !classId || !subjectId) {
      setAssessmentsMap({})
      setFinalStrandOverridesMap({})
      return
    }
    try {
      const [unitAssessRows, finalOverrideRows] = await Promise.all([
        fetchAllRows((from, to) =>
          supabase
            .from('pyp_strand_assessment')
            .select('*')
            .eq('year_id', Number(yearId))
            .eq('kelas_id', Number(classId))
            .eq('subject_id', Number(subjectId))
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase
            .from('pyp_strand_final_rating')
            .select('*')
            .eq('year_id', Number(yearId))
            .eq('kelas_id', Number(classId))
            .eq('subject_id', Number(subjectId))
            .order('id', { ascending: true })
            .range(from, to)
        ).catch((finalErr) => {
          if (isMissingFinalStrandTableError(finalErr)) {
            setDbFinalAssessSetupNeeded(true)
            return null
          }
          throw finalErr
        })
      ])

      setDbAssessSetupNeeded(false)
      const map = {}
      for (const row of unitAssessRows || []) {
        if (!row.unit_id) continue
        map[`${row.student_id}_${row.strand_id}_${row.unit_id}`] = row.rating || 'N/A'
      }
      setAssessmentsMap(map)

      if (finalOverrideRows !== null) {
        setDbFinalAssessSetupNeeded(false)
        const fMap = {}
        for (const row of finalOverrideRows) {
          fMap[`${row.student_id}_${row.strand_id}_${Number(row.semester || 1)}`] = row
        }
        setFinalStrandOverridesMap(fMap)
      } else {
        setFinalStrandOverridesMap({})
      }
    } catch (err) {
      if (err.code === '42P01' || err.message?.includes('does not exist') || err.message?.includes('relation "public.pyp_strand_assessment"') || err.code === '42703') {
        setDbAssessSetupNeeded(true)
        return
      }
      console.error('Error fetching strand assessments:', err)
    }
  }

  // Compute average rating across all configured Units for this class & semester
  const getStudentStrandAverage = (studentId, strandId) => {
    const unitRatings = []
    for (const u of availableUnitsForGrading) {
      const r = assessmentsMap[`${studentId}_${strandId}_${u.id}`]
      if (r && r !== 'N/A') unitRatings.push(r)
    }
    return computeAverageStrandRating(unitRatings)
  }

  // Resolve effective Semester Final Subject Strand Rating (auto average unless manually overridden)
  const getStudentStrandFinal = (studentId, strandId) => {
    const sem = Number(activeGradingSemester) || 1
    const unitRatings = []
    for (const u of availableUnitsForGrading) {
      const r = assessmentsMap[`${studentId}_${strandId}_${u.id}`]
      if (r && r !== 'N/A') unitRatings.push(r)
    }
    const savedFinalRow = finalStrandOverridesMap[`${studentId}_${strandId}_${sem}`] || null
    return resolveEffectiveStrandFinalRating({ savedFinalRow, unitRatings })
  }

  // Fetch Homeroom Comments & Attendance from mentor_comment (with automatic Semester 2+ sync from Daily Attendance)
  const fetchHomeroomComments = async (classId, semester, yearNameOverride = null) => {
    if (!classId) {
      setHomeroomCommentsMap({})
      return
    }
    try {
      setLoadingHomeroomComments(true)
      const semNum = Number(semester || activeGradingSemester || 1)
      const activeYearLabel = yearNameOverride ?? selectedYear

      const { data, error } = await supabase
        .from('mentor_comment')
        .select('*')
        .eq('kelas_id', Number(classId))
        .eq('semester', semNum)

      if (error) throw error

      const map = {}
      for (const row of (data || [])) {
        map[row.student_user_id] = {
          comment_id: row.id,
          comment_text: row.comment_text || '',
          absent: row.absent ?? 0,
          present: row.present ?? 0,
          late: row.late ?? 0,
          excused: row.excused ?? 0,
          attendanceAuto: false,
          saved: true
        }
      }

      if (isPypAutoAttendanceEnabled(activeYearLabel, semNum)) {
        const { enabled, byUserId } = await fetchPypSemesterAttendanceByUserId({
          kelasId: classId,
          yearName: activeYearLabel,
          semester: semNum
        })
        if (enabled && byUserId.size > 0) {
          for (const [uid, autoCounts] of byUserId.entries()) {
            if (autoCounts.totalRows > 0) {
              const existing = map[uid] || { comment_text: '', saved: true }
              map[uid] = {
                ...existing,
                absent: autoCounts.absent,
                present: autoCounts.present,
                late: autoCounts.late,
                excused: autoCounts.excused,
                attendanceAuto: true
              }
            }
          }
        }
      }

      setHomeroomCommentsMap(map)
    } catch (err) {
      console.error('Error fetching homeroom comments:', err)
    } finally {
      setLoadingHomeroomComments(false)
    }
  }

  // Fetch Master Data & Auto-select active Academic Year and PYP Classes (is_pyp === true)
  useEffect(() => {
    async function loadPypData() {
      setLoading(true)
      try {
        const [resYears, resUnits, resClasses, resSubjects, resPypUnitsData, resTopics] = await Promise.all([
          supabase.from('year').select('*').order('year_name', { ascending: false }),
          supabase.from('unit').select('*').eq('is_pyp', true).order('unit_name', { ascending: true }),
          supabase.from('kelas').select('*').order('kelas_nama', { ascending: true }),
          supabase.from('subject').select('*').order('subject_name', { ascending: true }),
          fetchAllRows((from, to) =>
            supabase.from('pyp_unit').select('*').or('is_deleted.eq.0,is_deleted.is.null').order('id', { ascending: true }).range(from, to)
          ),
          supabase.from('topic').select('*').order('topic_urutan', { ascending: true })
        ])
        const resPypUnits = { data: resPypUnitsData }

        // 1. Academic Years & Active Date Match
        if (resYears.data && resYears.data.length > 0) {
          setYears(resYears.data)

          const todayStr = new Date().toISOString().split('T')[0]
          
          const currentActiveYear = resYears.data.find(y => {
            if (!y.start_date || !y.end_date) return false
            return todayStr >= y.start_date && todayStr <= y.end_date
          })

          const targetYear = currentActiveYear || resYears.data[0]
          setSelectedYear(targetYear.year_name)
          setSelectedYearId(targetYear.year_id.toString())
        }

        // 2. Filter Classes strictly belonging to PYP Units (is_pyp === true)
        const rawClasses = resClasses.data || []
        setAllRawClasses(rawClasses)

        const pypUnitsListRaw = resUnits.data || []
        setUnits(pypUnitsListRaw)

        const pypUnitIdSet = new Set(pypUnitsListRaw.map(u => u.unit_id))
        const pypClassesList = rawClasses.filter(k => k.kelas_unit_id && pypUnitIdSet.has(k.kelas_unit_id))
        setAllPypClassesList(pypClassesList)

        if (resSubjects.data) setSubjects(resSubjects.data)

        // Combine dedicated `pyp_unit` items with fallback `topic` items
        let combinedPypUnits = []
        if (resPypUnits.data && resPypUnits.data.length > 0) {
          combinedPypUnits = resPypUnits.data.map(u => ({
            id: u.id,
            uniqueKey: `pyp-${u.id}`,
            title: u.title,
            centralIdea: u.central_idea,
            theme: u.theme,
            durationWeeks: u.duration_weeks,
            semester: u.semester || 1,
            kelasId: u.kelas_id,
            yearName: u.year_name,
            status: u.status || 'published',
            isDedicated: true
          }))
        }
        
        if (resTopics.data && resTopics.data.length > 0) {
          const topicPypUnits = resTopics.data.map(t => ({
            id: t.topic_id,
            uniqueKey: `topic-${t.topic_id}`,
            title: t.topic_nama,
            centralIdea: t.topic_statement,
            theme: t.topic_global_context,
            durationWeeks: t.topic_duration,
            kelasId: t.topic_kelas_id,
            yearName: t.topic_year,
            status: t.topic_status || 'published',
            isDedicated: false
          }))
          combinedPypUnits = [...combinedPypUnits, ...topicPypUnits]
        }

        setPypUnitsList(combinedPypUnits)
      } catch (err) {
        console.error('Error fetching PYP data:', err)
      } finally {
        setLoading(false)
      }
    }

    async function fetchMasterListsAndPivots() {
      setLoadingMaster(true)
      try {
        const [resCi, resLoi, resAtls, resKc, resLoiPivots, resKcPivots, atlPivotsData] = await Promise.all([
          supabase.from('pyp_ci_list').select('*').or('is_deleted.eq.0,is_deleted.is.null').order('name', { ascending: true }),
          supabase.from('pyp_loi_list').select('*').or('is_deleted.eq.0,is_deleted.is.null').order('id', { ascending: true }),
          supabase.from('pyp_atls_list').select('*').or('is_deleted.eq.0,is_deleted.is.null').order('id', { ascending: true }),
          supabase.from('pyp_kc_list').select('*').or('is_deleted.eq.0,is_deleted.is.null').order('id', { ascending: true }),
          supabase.from('pyploiunit').select('*').or('is_deleted.eq.0,is_deleted.is.null'),
          supabase.from('pypkcunit').select('*').or('is_deleted.eq.0,is_deleted.is.null'),
          fetchAllRows((from, to) =>
            supabase.from('pypatlsunit').select('*').or('is_deleted.eq.0,is_deleted.is.null').order('id', { ascending: true }).range(from, to)
          )
        ])

        if (resCi.data) setCiList(resCi.data)
        if (resLoi.data) setLoiList(resLoi.data)
        if (resAtls.data) setAtlsList(resAtls.data)
        if (resKc.data) setKcList(resKc.data)

        if (resLoiPivots.data) setLoiPivots(resLoiPivots.data)
        if (resKcPivots.data) setKcPivots(resKcPivots.data)
        if (atlPivotsData) setAtlPivots(atlPivotsData)
      } catch (err) {
        console.warn('PYP master lists or pivot tables notice:', err)
      } finally {
        setLoadingMaster(false)
      }
    }

    loadPypData()
    fetchMasterListsAndPivots()
    fetchPypMasterCurriculum()
  }, [])

  // Handle Academic Year selection change
  const handleYearChange = (yearName) => {
    setSelectedYear(yearName)
    const foundYear = years.find(y => y.year_name === yearName)
    if (foundYear) {
      setSelectedYearId(foundYear.year_id.toString())
    } else {
      setSelectedYearId('')
    }
  }

  // Filter PYP Units of Inquiry by Academic Year & Selected PYP Class
  const classTopics = useMemo(() => {
    return pypUnitsList.filter(t => {
      if (selectedYear && t.yearName && t.yearName !== selectedYear) return false
      if (selectedClassId && t.kelasId && t.kelasId.toString() !== selectedClassId) return false
      return true
    })
  }, [pypUnitsList, selectedYear, selectedClassId])

  // Get current active Class object
  const currentSelectedClassObj = useMemo(() => {
    return pypClasses.find(c => c.kelas_id.toString() === selectedClassId)
  }, [pypClasses, selectedClassId])

  // Real PYP Units from Tab Class (`pyp_unit`) matching selected Class, Year, and Active Grading Semester
  const availableUnitsForGrading = useMemo(() => {
    const semTarget = Number(activeGradingSemester) || 1
    return classTopics
      .filter(t => t.isDedicated && Number(t.semester || 1) === semTarget)
      .map((t, idx) => {
        const m = (t.title || '').match(/^Unit\s*(\d+)/i)
        const unitNumber = m ? parseInt(m[1], 10) : idx + 1
        return {
          ...t,
          unitNumber,
          shortLabel: `Unit ${unitNumber}`
        }
      })
      .sort((a, b) => a.unitNumber - b.unitNumber || Number(a.id) - Number(b.id))
  }, [classTopics, activeGradingSemester])

  const activeGradingUnitObj = useMemo(() => {
    if (!activeGradingUnit || activeGradingUnit === 'avg') return null
    return availableUnitsForGrading.find(u => String(u.id) === String(activeGradingUnit)) || null
  }, [availableUnitsForGrading, activeGradingUnit])

  // Keep activeGradingUnit aligned with real pyp_unit rows for the selected class & semester
  useEffect(() => {
    if (activeGradingUnit === 'avg') return
    if (availableUnitsForGrading.length === 0) {
      if (activeGradingUnit !== '') setActiveGradingUnit('')
      return
    }
    const stillValid = availableUnitsForGrading.some(u => String(u.id) === String(activeGradingUnit))
    if (!stillValid) {
      setActiveGradingUnit(String(availableUnitsForGrading[0].id))
    }
  }, [availableUnitsForGrading, activeGradingUnit])

  // -------------------------------------------------------------
  // SUBJECT TAB MEMOIZED SELECTORS & HANDLERS (Tab 3: Subject)
  // -------------------------------------------------------------
  
  // Available Subjects for selected Class in the current Academic Year (dynamically filtered by teacher role)
  const availableSubjectsForCurrentClass = useMemo(() => {
    if (!selectedClassId || !currentSelectedClassObj) {
      if (!isAdminOrPrincipal) return []
      if (!selectedYearId) return masterPypSubjects
      return masterPypSubjects.filter(s => !s.year_id || String(s.year_id) === String(selectedYearId))
    }
    return getAuthorizedSubjectsForClass(currentSelectedClassObj)
  }, [selectedClassId, currentSelectedClassObj, isAdminOrPrincipal, selectedYearId, masterPypSubjects, getAuthorizedSubjectsForClass])

  // Lookup map: `${strand_id}_${kelas_id}` -> pyp_subject_strand_class row (NO fallback)
  const strandClassByPairMap = useMemo(() => {
    const map = new Map()
    for (const row of masterPypStrandClasses) {
      map.set(`${row.strand_id}_${row.kelas_id}`, row)
    }
    return map
  }, [masterPypStrandClasses])

  // Strands strictly assigned to the selected class for the selected subject
  const classStrandsForSelectedSubject = useMemo(() => {
    if (!subjectTabSubjectId || !selectedClassId) return []
    const list = []
    for (const st of masterPypStrands) {
      if (String(st.subject_id) !== String(subjectTabSubjectId)) continue
      const mapping = strandClassByPairMap.get(`${st.id}_${selectedClassId}`)
      if (!mapping) continue // Strict per-class: NOT assigned to this class
      list.push({
        ...st,
        semester: mapping.semester || '1',
        classOrderIndex: mapping.order_index ?? st.order_index ?? 0
      })
    }
    return list.sort((a, b) => (a.classOrderIndex ?? 0) - (b.classOrderIndex ?? 0) || a.name.localeCompare(b.name))
  }, [masterPypStrands, strandClassByPairMap, subjectTabSubjectId, selectedClassId])

  // Strands for currently selected Subject & Class filtered by active grading semester
  const currentSubjectStrands = useMemo(() => {
    return classStrandsForSelectedSubject.filter(st => {
      const sem = String(st.semester || '1')
      return sem === 'all' || sem === String(activeGradingSemester)
    })
  }, [classStrandsForSelectedSubject, activeGradingSemester])

  // Total strand count assigned to current class + subject without semester filter
  const totalStrandsForSubject = classStrandsForSelectedSubject.length

  // Active Subject object
  const currentSelectedSubjectObj = useMemo(() => {
    return availableSubjectsForCurrentClass.find(s => String(s.id) === String(subjectTabSubjectId)) || null
  }, [availableSubjectsForCurrentClass, subjectTabSubjectId])

  // Filtered Students in class for search
  const filteredClassStudents = useMemo(() => {
    if (!studentSearchQuery.trim()) return classStudents
    const q = studentSearchQuery.toLowerCase()
    return classStudents.filter(s => 
      `${s.user_nama_depan || ''} ${s.user_nama_belakang || ''}`.toLowerCase().includes(q)
    )
  }, [classStudents, studentSearchQuery])

  // Auto-sync subjectTabSubjectId when available subjects list changes
  useEffect(() => {
    if (availableSubjectsForCurrentClass.length > 0) {
      const exists = availableSubjectsForCurrentClass.some(s => String(s.id) === String(subjectTabSubjectId))
      if (!exists) {
        setSubjectTabSubjectId(String(availableSubjectsForCurrentClass[0].id))
      }
    } else {
      setSubjectTabSubjectId('')
    }
  }, [availableSubjectsForCurrentClass, subjectTabSubjectId])

  // Auto-fetch class students when selectedClassId changes
  useEffect(() => {
    if (selectedClassId) {
      fetchClassStudents(selectedClassId)
    }
  }, [selectedClassId])

  // Auto-fetch assessments when year, class, or subject changes
  useEffect(() => {
    if (selectedYearId && selectedClassId && subjectTabSubjectId) {
      fetchStrandAssessments(selectedYearId, selectedClassId, subjectTabSubjectId)
    }
  }, [selectedYearId, selectedClassId, subjectTabSubjectId])

  // Auto-fetch homeroom comments & attendance when selectedClassId, activeGradingSemester, activeTab, or selectedYear changes
  useEffect(() => {
    if (selectedClassId && activeTab === 'homeroom_comment') {
      fetchHomeroomComments(selectedClassId, activeGradingSemester, selectedYear)
    }
  }, [selectedClassId, activeGradingSemester, activeTab, selectedYear])

  // Rating Change Handler (Per Unit linked to pyp_unit.id)
  const handleRatingChange = async (studentId, strandId, newRating) => {
    if (activeGradingUnit === 'avg' || !activeGradingUnitObj) return
    const sem = Number(activeGradingUnitObj.semester || activeGradingSemester) || 1
    const unitId = Number(activeGradingUnitObj.id)
    const unitNum = Number(activeGradingUnitObj.unitNumber) || 1
    const key = `${studentId}_${strandId}_${unitId}`
    setAssessmentsMap(old => ({
      ...old,
      [key]: newRating
    }))

    try {
      const payload = {
        year_id: Number(selectedYearId),
        kelas_id: Number(selectedClassId),
        student_id: Number(studentId),
        subject_id: Number(subjectTabSubjectId),
        strand_id: Number(strandId),
        semester: sem,
        unit_id: unitId,
        unit_number: unitNum,
        rating: newRating,
        updated_at: new Date().toISOString()
      }

      const { error } = await supabase
        .from('pyp_strand_assessment')
        .upsert(payload, { onConflict: 'year_id,kelas_id,student_id,strand_id,semester,unit_id' })

      if (error) {
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('relation "public.pyp_strand_assessment"')) {
          setDbAssessSetupNeeded(true)
          throw new Error('Table pyp_strand_assessment does not exist in Supabase.')
        }
        if (error.code === '42703' || error.code === '42P10' || error.message?.includes('semester') || error.message?.includes('unit_number') || error.message?.includes('unit_id')) {
          setDbAssessSetupNeeded(true)
          throw new Error('Column/constraint for "unit_id" & "unit_number" is not updated in pyp_strand_assessment. Please run the SQL schema migration in Supabase.')
        }
        throw error
      }
    } catch (err) {
      console.error('Error saving strand assessment:', err)
      setNotif({
        isOpen: true,
        title: 'Save Assessment Notice',
        message: err.message || 'Could not save assessment rating.',
        type: 'error'
      })
    }
  }

  // Batch set all students for a specific strand column in the active pyp_unit
  const handleBatchSetStrandRatings = async (strandId, targetRating) => {
    if (!classStudents || classStudents.length === 0 || activeGradingUnit === 'avg' || !activeGradingUnitObj) return
    const sem = Number(activeGradingUnitObj.semester || activeGradingSemester) || 1
    const unitId = Number(activeGradingUnitObj.id)
    const unitNum = Number(activeGradingUnitObj.unitNumber) || 1

    const newMap = { ...assessmentsMap }
    const upsertRows = []

    for (const std of classStudents) {
      const key = `${std.user_id}_${strandId}_${unitId}`
      newMap[key] = targetRating

      upsertRows.push({
        year_id: Number(selectedYearId),
        kelas_id: Number(selectedClassId),
        student_id: Number(std.user_id),
        subject_id: Number(subjectTabSubjectId),
        strand_id: Number(strandId),
        semester: sem,
        unit_id: unitId,
        unit_number: unitNum,
        rating: targetRating,
        updated_at: new Date().toISOString()
      })
    }

    setAssessmentsMap(newMap)

    try {
      setSavingAssessments(true)
      const { error } = await supabase
        .from('pyp_strand_assessment')
        .upsert(upsertRows, { onConflict: 'year_id,kelas_id,student_id,strand_id,semester,unit_id' })

      if (error) {
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('relation "public.pyp_strand_assessment"')) {
          setDbAssessSetupNeeded(true)
          throw new Error('Table pyp_strand_assessment does not exist in Supabase.')
        }
        if (error.code === '42703' || error.code === '42P10' || error.message?.includes('semester') || error.message?.includes('unit_number') || error.message?.includes('unit_id')) {
          setDbAssessSetupNeeded(true)
          throw new Error('Column/constraint for "unit_id" & "unit_number" is not updated in pyp_strand_assessment. Please run the SQL schema migration in Supabase.')
        }
        throw error
      }

      setNotif({
        isOpen: true,
        title: 'Batch Rating Applied',
        message: `All ${classStudents.length} students marked as "${targetRating}" for Semester ${sem} (${activeGradingUnitObj.shortLabel}).`,
        type: 'success'
      })
    } catch (err) {
      console.error('Error applying batch strand ratings:', err)
    } finally {
      setSavingAssessments(false)
    }
  }

  // Scope label helper
  const getScopeLabel = (scope) => {
    if (scope === '1') return 'Semester 1'
    if (scope === '2') return 'Semester 2'
    return 'Both Semesters (Full Academic Year)'
  }

  // Request Strand Semester Scope Change (Triggers Confirmation Modal)
  const handleRequestToggleStrandSemester = (strand, targetSemester) => {
    const currentScope = String(strand.semester || 'all')
    if (currentScope === targetSemester) return // Already set

    setScopeConfirmModal({
      isOpen: true,
      strandId: strand.id,
      strandName: strand.name,
      currentScope: currentScope,
      targetScope: targetSemester,
      saving: false
    })
  }

  // Confirm and Execute Per-Class Strand Semester Scope Change (NO fallback)
  const handleConfirmStrandSemesterChange = async () => {
    const { strandId, targetScope } = scopeConfirmModal
    if (!strandId || !targetScope || !selectedClassId) return

    setScopeConfirmModal(prev => ({ ...prev, saving: true }))
    const targetKid = Number(selectedClassId)

    // Optimistic local update for THIS class only
    setMasterPypStrandClasses(prev =>
      prev.map(m =>
        Number(m.strand_id) === Number(strandId) && Number(m.kelas_id) === targetKid
          ? { ...m, semester: targetScope }
          : m
      )
    )

    try {
      const { error } = await supabase
        .from('pyp_subject_strand_class')
        .update({ semester: targetScope, updated_at: new Date().toISOString() })
        .eq('strand_id', strandId)
        .eq('kelas_id', targetKid)

      if (error) {
        if (error.code === '42P01' || error.message?.includes('pyp_subject_strand_class')) {
          setNotif({
            isOpen: true,
            title: 'Database Setup Required',
            message: 'Table "pyp_subject_strand_class" does not exist yet. Please run the SQL migration in Supabase.',
            type: 'warning'
          })
          setScopeConfirmModal(prev => ({ ...prev, isOpen: false, saving: false }))
          return
        }
        throw error
      }

      setNotif({
        isOpen: true,
        title: 'Scope Updated',
        message: `Strand semester scope updated for ${currentSelectedClassObj?.kelas_nama || 'this class'}.`,
        type: 'success'
      })
      setScopeConfirmModal({
        isOpen: false,
        strandId: null,
        strandName: '',
        currentScope: '',
        targetScope: '',
        saving: false
      })
    } catch (err) {
      console.error('Error updating strand semester scope:', err)
      await fetchPypMasterCurriculum()
      setNotif({
        isOpen: true,
        title: 'Update Notice',
        message: err.message || 'Could not update strand semester scope.',
        type: 'error'
      })
      setScopeConfirmModal(prev => ({ ...prev, saving: false }))
    }
  }

  // Manual Override Handlers for Semester Final Subject Strand Rating
  const handleFinalStrandRatingChange = async (studentId, strandId, newRating) => {
    if (!selectedYearId || !selectedClassId || !subjectTabSubjectId) return
    const sem = Number(activeGradingSemester) || 1
    const key = `${studentId}_${strandId}_${sem}`
    const prevRow = finalStrandOverridesMap[key]
    setSavingFinalAssessKey(`${studentId}_${strandId}`)

    const autoResult = getStudentStrandAverage(studentId, strandId)
    const targetRating = newRating === 'N/A' ? autoResult.rating : newRating
    const isManual = targetRating !== 'N/A' && targetRating !== autoResult.rating
    const overrideByName = isManual ? currentUserDisplayName : null
    const nowIso = new Date().toISOString()

    const optimisticRow = {
      ...(prevRow || {}),
      year_id: Number(selectedYearId),
      kelas_id: Number(selectedClassId),
      student_id: Number(studentId),
      subject_id: Number(subjectTabSubjectId),
      strand_id: Number(strandId),
      semester: sem,
      rating: targetRating,
      is_manual_override: isManual,
      override_by_name: overrideByName,
      auto_rating: autoResult.rating,
      updated_by: currentUid ? Number(currentUid) : null,
      updated_at: nowIso
    }

    setFinalStrandOverridesMap(old => ({ ...old, [key]: optimisticRow }))

    try {
      const { error } = await supabase
        .from('pyp_strand_final_rating')
        .upsert(optimisticRow, { onConflict: 'year_id,kelas_id,student_id,strand_id,semester' })

      if (error) {
        if (isMissingFinalStrandTableError(error)) {
          setDbFinalAssessSetupNeeded(true)
          throw new Error('Tabel pyp_strand_final_rating belum dibuat di Supabase. Jalankan SQL schema terlebih dahulu.')
        }
        throw error
      }
      setDbFinalAssessSetupNeeded(false)
    } catch (err) {
      console.error('Error saving final strand override:', err)
      setFinalStrandOverridesMap(old => {
        const next = { ...old }
        if (prevRow) next[key] = prevRow
        else delete next[key]
        return next
      })
      setNotif({
        isOpen: true,
        title: 'Save Final Rating Notice',
        message: err.message || 'Could not save manual final rating.',
        type: 'error'
      })
    } finally {
      setTimeout(() => setSavingFinalAssessKey(null), 500)
    }
  }

  const handleResetFinalStrandRatingToAuto = async (studentId, strandId) => {
    if (!selectedYearId || !selectedClassId || !subjectTabSubjectId) return
    const sem = Number(activeGradingSemester) || 1
    const key = `${studentId}_${strandId}_${sem}`
    const prevRow = finalStrandOverridesMap[key]
    setSavingFinalAssessKey(`${studentId}_${strandId}`)

    const autoResult = getStudentStrandAverage(studentId, strandId)
    const nowIso = new Date().toISOString()

    const payload = {
      year_id: Number(selectedYearId),
      kelas_id: Number(selectedClassId),
      student_id: Number(studentId),
      subject_id: Number(subjectTabSubjectId),
      strand_id: Number(strandId),
      semester: sem,
      rating: autoResult.rating,
      is_manual_override: false,
      override_by_name: null,
      auto_rating: autoResult.rating,
      updated_by: currentUid ? Number(currentUid) : null,
      updated_at: nowIso
    }

    setFinalStrandOverridesMap(old => ({ ...old, [key]: { ...(prevRow || {}), ...payload } }))

    try {
      const { error } = await supabase
        .from('pyp_strand_final_rating')
        .upsert(payload, { onConflict: 'year_id,kelas_id,student_id,strand_id,semester' })
      if (error) {
        if (isMissingFinalStrandTableError(error)) {
          setDbFinalAssessSetupNeeded(true)
          throw new Error('Tabel pyp_strand_final_rating belum dibuat di Supabase.')
        }
        throw error
      }
    } catch (err) {
      console.error('Error resetting final strand override:', err)
      setFinalStrandOverridesMap(old => {
        const next = { ...old }
        if (prevRow) next[key] = prevRow
        else delete next[key]
        return next
      })
      setNotif({
        isOpen: true,
        title: 'Reset Final Rating Notice',
        message: err.message || 'Could not reset final strand rating.',
        type: 'error'
      })
    } finally {
      setTimeout(() => setSavingFinalAssessKey(null), 500)
    }
  }

  const handleResetAllFinalStrandOverrides = async () => {
    if (!selectedYearId || !selectedClassId || !subjectTabSubjectId) return
    const sem = Number(activeGradingSemester) || 1
    const nowIso = new Date().toISOString()
    const upsertRows = []
    const prevSnapshot = { ...finalStrandOverridesMap }
    const nextMap = { ...finalStrandOverridesMap }

    for (const std of classStudents) {
      for (const strand of currentSubjectStrands) {
        const resolved = getStudentStrandFinal(std.user_id, strand.id)
        if (!resolved.isManualOverride) continue
        const key = `${std.user_id}_${strand.id}_${sem}`
        const payload = {
          year_id: Number(selectedYearId),
          kelas_id: Number(selectedClassId),
          student_id: Number(std.user_id),
          subject_id: Number(subjectTabSubjectId),
          strand_id: Number(strand.id),
          semester: sem,
          rating: resolved.autoRating,
          is_manual_override: false,
          override_by_name: null,
          auto_rating: resolved.autoRating,
          updated_by: currentUid ? Number(currentUid) : null,
          updated_at: nowIso
        }
        nextMap[key] = { ...(nextMap[key] || {}), ...payload }
        upsertRows.push(payload)
      }
    }

    if (upsertRows.length === 0) return

    setFinalStrandOverridesMap(nextMap)
    try {
      setSavingAssessments(true)
      const { error } = await supabase
        .from('pyp_strand_final_rating')
        .upsert(upsertRows, { onConflict: 'year_id,kelas_id,student_id,strand_id,semester' })
      if (error) {
        if (isMissingFinalStrandTableError(error)) {
          setDbFinalAssessSetupNeeded(true)
          throw new Error('Tabel pyp_strand_final_rating belum dibuat di Supabase.')
        }
        throw error
      }
      setNotif({
        isOpen: true,
        title: 'Reset Selesai',
        message: `${upsertRows.length} nilai manual Semester ${sem} dikembalikan ke rata-rata otomatis.`,
        type: 'success'
      })
    } catch (err) {
      console.error('Error resetting all final strand overrides:', err)
      setFinalStrandOverridesMap(prevSnapshot)
      setNotif({
        isOpen: true,
        title: 'Reset Final Ratings Notice',
        message: err.message || 'Gagal mengembalikan nilai final ke otomatis.',
        type: 'error'
      })
    } finally {
      setSavingAssessments(false)
    }
  }

  // Copy Schema helper
  const handleCopyAssessSql = () => {
    navigator.clipboard.writeText(SQL_ASSESSMENT_SCHEMA)
    setCopiedAssessSql(true)
    setTimeout(() => setCopiedAssessSql(false), 3000)
    setNotif({
      isOpen: true,
      title: 'SQL Copied',
      message: 'Database schema for pyp_strand_assessment copied to clipboard!',
      type: 'success'
    })
  }

  const handleCopyFinalAssessSql = () => {
    navigator.clipboard.writeText(PYP_STRAND_FINAL_RATING_SQL)
    setCopiedFinalAssessSql(true)
    setTimeout(() => setCopiedFinalAssessSql(false), 3000)
    setNotif({
      isOpen: true,
      title: 'SQL Copied',
      message: 'Database schema for pyp_strand_final_rating copied to clipboard!',
      type: 'success'
    })
  }

  // -------------------------------------------------------------
  // HOMEROOM TEACHER COMMENT & ATTENDANCE HANDLERS (Tab 5)
  // -------------------------------------------------------------
  const handleHomeroomFieldChange = (studentId, field, value) => {
    setHomeroomCommentsMap(prev => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || { comment_text: '', absent: 0, present: 0, late: 0, excused: 0 }),
        [field]: value,
        saved: false
      }
    }))
  }

  const handleSaveHomeroomComment = async (studentId) => {
    if (!selectedClassId) return
    try {
      setSavingHomeroomStudentId(studentId)
      const current = homeroomCommentsMap[studentId] || { comment_text: '', absent: 0, present: 0, late: 0, excused: 0 }
      const sem = Number(activeGradingSemester) || 1

      const payload = {
        kelas_id: Number(selectedClassId),
        student_user_id: Number(studentId),
        semester: sem,
        comment_text: current.comment_text?.trim() || null,
        absent: Number(current.absent) || 0,
        present: Number(current.present) || 0,
        late: Number(current.late) || 0,
        excused: Number(current.excused) || 0,
        updated_at: new Date().toISOString()
      }

      if (current.comment_id) {
        const { error } = await supabase
          .from('mentor_comment')
          .update(payload)
          .eq('id', current.comment_id)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('mentor_comment')
          .insert([payload])
          .select('id')
        if (error) throw error

        if (data?.[0]?.id) {
          setHomeroomCommentsMap(prev => ({
            ...prev,
            [studentId]: {
              ...(prev[studentId] || payload),
              comment_id: data[0].id,
              saved: true
            }
          }))
          return
        }
      }

      setHomeroomCommentsMap(prev => ({
        ...prev,
        [studentId]: {
          ...(prev[studentId] || payload),
          saved: true
        }
      }))
    } catch (err) {
      console.error('Error saving homeroom comment:', err)
      setNotif({
        isOpen: true,
        title: 'Error Saving Homeroom Comment',
        message: err.message || 'Could not save homeroom comment.',
        type: 'error'
      })
    } finally {
      setSavingHomeroomStudentId(null)
    }
  }

  const handleSaveAllHomeroomComments = async () => {
    if (!selectedClassId || !classStudents || classStudents.length === 0) return
    try {
      setSavingAllHomeroomComments(true)
      for (const st of classStudents) {
        await handleSaveHomeroomComment(st.user_id)
      }
      setNotif({
        isOpen: true,
        title: 'Homeroom Comments Saved',
        message: `Successfully saved all homeroom comments & attendance for Semester ${activeGradingSemester}!`,
        type: 'success'
      })
    } catch (err) {
      console.error('Error batch saving homeroom comments:', err)
    } finally {
      setSavingAllHomeroomComments(false)
    }
  }

  // -------------------------------------------------------------
  // UNIT & ATL ASSESSMENT HANDLERS (Tab 2: Class)
  // -------------------------------------------------------------
  const handleCopyUnitAssessSql = () => {
    navigator.clipboard.writeText(PYP_UNIT_AND_ATL_ASSESS_SQL)
    setCopiedUnitAssessSql(true)
    setTimeout(() => setCopiedUnitAssessSql(false), 2500)
  }

  const getActiveUnitAtls = (unitObj = activeAssessingUnit) => {
    if (!unitObj) return []
    const linkedAtlRows = atlPivots.filter(
      p => p.unitId === unitObj.id && (p.is_deleted === 0 || p.is_deleted === null)
    )
    return linkedAtlRows.map(p => {
      const matched = atlsList.find(a => Number(a.id) === Number(p.atlId))
      return {
        id: Number(p.atlId),
        name: matched?.name || `ATL #${p.atlId}`,
        keterangan: p.keterangan || ''
      }
    })
  }

  const computeStudentUnitAutoRating = (studentId, atlMapOverride = unitAtlAssessMap, unitObj = activeAssessingUnit) => {
    const unitAtls = getActiveUnitAtls(unitObj)
    const atlRatings = unitAtls.map(a => atlMapOverride[`${studentId}_${a.id}`] || 'N/A')
    return computeAverageStrandRating(atlRatings)
  }

  const upsertUnitAssessmentRows = async (rows) => {
    if (!rows || rows.length === 0) return
    const { error } = await supabase
      .from('pyp_unit_assessment')
      .upsert(rows, { onConflict: 'unit_id,student_id' })

    if (error) {
      const msg = String(error.message || '')
      if (
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        msg.includes('is_manual_override') ||
        msg.includes('override_by_name') ||
        msg.includes('auto_rating')
      ) {
        // Graceful fallback before the migration SQL is run in Supabase
        const strippedRows = rows.map(({ is_manual_override, override_by_name, auto_rating, ...rest }) => rest)
        const retryRes = await supabase
          .from('pyp_unit_assessment')
          .upsert(strippedRows, { onConflict: 'unit_id,student_id' })
        if (retryRes.error) {
          if (retryRes.error.code === '42P01' || retryRes.error.message?.includes('does not exist')) {
            setDbUnitAssessSetupNeeded(true)
          }
          throw retryRes.error
        }
        return
      }
      if (error.code === '42P01' || msg.includes('does not exist')) {
        setDbUnitAssessSetupNeeded(true)
      }
      throw error
    }
  }

  const handleOpenUnitAssessment = async (unit) => {
    setActiveAssessingUnit(unit)
    setShowUnitAssessModal(true)
    setLoadingUnitAssess(true)
    setUnitAssessSearch('')
    setUnitAssessMap({})
    setUnitAtlAssessMap({})

    const classIdToUse = unit.kelas_id || selectedClassId
    if (classIdToUse) {
      await fetchClassStudents(classIdToUse)
    }

    try {
      const [unitRows, atlRows] = await Promise.all([
        fetchAllRows((from, to) =>
          supabase
            .from('pyp_unit_assessment')
            .select('*')
            .eq('unit_id', unit.id)
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase
            .from('pyp_atl_assessment')
            .select('*')
            .eq('unit_id', unit.id)
            .order('id', { ascending: true })
            .range(from, to)
        )
      ])

      const uMap = {}
      unitRows.forEach(row => {
        uMap[row.student_id] = {
          rating: row.rating || 'N/A',
          notes: row.notes || '',
          is_manual_override: row.is_manual_override,
          override_by_name: row.override_by_name || null,
          auto_rating: row.auto_rating || null,
          updated_by: row.updated_by || null,
          updated_at: row.updated_at || null
        }
      })
      setUnitAssessMap(uMap)

      const aMap = {}
      atlRows.forEach(row => {
        aMap[`${row.student_id}_${row.atl_id}`] = row.rating || 'N/A'
      })
      setUnitAtlAssessMap(aMap)
    } catch (err) {
      if (err?.code === '42P01' || err?.message?.includes('does not exist') || err?.message?.includes('pyp_unit_assessment') || err?.message?.includes('pyp_atl_assessment')) {
        setDbUnitAssessSetupNeeded(true)
      }
      console.warn('Error loading unit/ATL assessments:', err)
    } finally {
      setLoadingUnitAssess(false)
    }
  }

  const handleUnitRatingChange = async (studentId, newRating) => {
    if (!activeAssessingUnit) return
    setSavingUnitAssessId(`unit_${studentId}`)

    const autoResult = computeStudentUnitAutoRating(studentId)
    const targetRating = newRating === 'N/A' ? autoResult.rating : newRating
    const isManual = targetRating !== 'N/A' && targetRating !== autoResult.rating
    const overrideByName = isManual ? currentUserDisplayName : null
    const nowIso = new Date().toISOString()

    setUnitAssessMap(old => ({
      ...old,
      [studentId]: {
        ...(old[studentId] || {}),
        rating: targetRating,
        is_manual_override: isManual,
        override_by_name: overrideByName,
        auto_rating: autoResult.rating,
        updated_at: nowIso
      }
    }))

    try {
      const payload = {
        unit_id: activeAssessingUnit.id,
        student_id: Number(studentId),
        year_id: Number(activeAssessingUnit.year_id || selectedYearId || 1),
        kelas_id: Number(activeAssessingUnit.kelas_id || selectedClassId),
        semester: Number(activeAssessingUnit.semester || 1),
        rating: targetRating,
        notes: unitAssessMap[studentId]?.notes || '',
        is_manual_override: isManual,
        override_by_name: overrideByName,
        auto_rating: autoResult.rating,
        updated_by: currentUid ? Number(currentUid) : null,
        updated_at: nowIso
      }

      await upsertUnitAssessmentRows([payload])
    } catch (err) {
      console.error('Error saving unit assessment:', err)
    } finally {
      setTimeout(() => setSavingUnitAssessId(null), 600)
    }
  }

  const handleResetUnitRatingToAuto = async (studentId) => {
    if (!activeAssessingUnit) return
    setSavingUnitAssessId(`unit_${studentId}`)

    const autoResult = computeStudentUnitAutoRating(studentId)
    const nowIso = new Date().toISOString()

    setUnitAssessMap(old => ({
      ...old,
      [studentId]: {
        ...(old[studentId] || {}),
        rating: autoResult.rating,
        is_manual_override: false,
        override_by_name: null,
        auto_rating: autoResult.rating,
        updated_at: nowIso
      }
    }))

    try {
      const payload = {
        unit_id: activeAssessingUnit.id,
        student_id: Number(studentId),
        year_id: Number(activeAssessingUnit.year_id || selectedYearId || 1),
        kelas_id: Number(activeAssessingUnit.kelas_id || selectedClassId),
        semester: Number(activeAssessingUnit.semester || 1),
        rating: autoResult.rating,
        notes: unitAssessMap[studentId]?.notes || '',
        is_manual_override: false,
        override_by_name: null,
        auto_rating: autoResult.rating,
        updated_by: currentUid ? Number(currentUid) : null,
        updated_at: nowIso
      }

      await upsertUnitAssessmentRows([payload])
    } catch (err) {
      console.error('Error resetting unit assessment to auto:', err)
    } finally {
      setTimeout(() => setSavingUnitAssessId(null), 600)
    }
  }

  const handleUnitNotesChange = async (studentId, newNotes) => {
    if (!activeAssessingUnit) return
    setSavingUnitAssessId(`notes_${studentId}`)

    const activeUnitAtls = getActiveUnitAtls()
    const atlRatings = activeUnitAtls.map(a => unitAtlAssessMap[`${studentId}_${a.id}`] || 'N/A')
    const resolved = resolveEffectiveUnitRating({ savedUnitRow: unitAssessMap[studentId], atlRatings })
    const nowIso = new Date().toISOString()

    setUnitAssessMap(old => ({
      ...old,
      [studentId]: {
        ...(old[studentId] || {}),
        notes: newNotes,
        rating: resolved.rating,
        is_manual_override: resolved.isManualOverride,
        override_by_name: resolved.overrideByName,
        auto_rating: resolved.autoRating,
        updated_at: nowIso
      }
    }))

    try {
      const payload = {
        unit_id: activeAssessingUnit.id,
        student_id: Number(studentId),
        year_id: Number(activeAssessingUnit.year_id || selectedYearId || 1),
        kelas_id: Number(activeAssessingUnit.kelas_id || selectedClassId),
        semester: Number(activeAssessingUnit.semester || 1),
        rating: resolved.rating,
        notes: newNotes,
        is_manual_override: resolved.isManualOverride,
        override_by_name: resolved.overrideByName,
        auto_rating: resolved.autoRating,
        updated_by: currentUid ? Number(currentUid) : null,
        updated_at: nowIso
      }

      await upsertUnitAssessmentRows([payload])
    } catch (err) {
      console.error('Error saving unit notes:', err)
    } finally {
      setTimeout(() => setSavingUnitAssessId(null), 600)
    }
  }

  const handleUnitAtlRatingChange = async (studentId, atlId, newRating) => {
    if (!activeAssessingUnit) return
    const key = `${studentId}_${atlId}`
    setSavingUnitAssessId(`atl_${key}`)

    const activeUnitAtls = getActiveUnitAtls()
    const prevAtlRatings = activeUnitAtls.map(a => unitAtlAssessMap[`${studentId}_${a.id}`] || 'N/A')
    const prevResolved = resolveEffectiveUnitRating({
      savedUnitRow: unitAssessMap[studentId],
      atlRatings: prevAtlRatings
    })

    const nextAtlMap = {
      ...unitAtlAssessMap,
      [key]: newRating
    }
    setUnitAtlAssessMap(nextAtlMap)

    const nextAuto = computeStudentUnitAutoRating(studentId, nextAtlMap)
    const wasManual = prevResolved.isManualOverride
    const nextEffectiveRating = wasManual ? prevResolved.rating : nextAuto.rating
    const nowIso = new Date().toISOString()

    setUnitAssessMap(old => ({
      ...old,
      [studentId]: {
        ...(old[studentId] || {}),
        rating: nextEffectiveRating,
        is_manual_override: wasManual,
        override_by_name: wasManual ? (prevResolved.overrideByName || currentUserDisplayName) : null,
        auto_rating: nextAuto.rating,
        updated_at: nowIso
      }
    }))

    try {
      const atlPayload = {
        unit_id: activeAssessingUnit.id,
        atl_id: Number(atlId),
        student_id: Number(studentId),
        year_id: Number(activeAssessingUnit.year_id || selectedYearId || 1),
        kelas_id: Number(activeAssessingUnit.kelas_id || selectedClassId),
        semester: Number(activeAssessingUnit.semester || 1),
        rating: newRating,
        updated_at: nowIso
      }

      const { error: atlError } = await supabase
        .from('pyp_atl_assessment')
        .upsert(atlPayload, { onConflict: 'unit_id,atl_id,student_id' })

      if (atlError) {
        if (atlError.code === '42P01' || atlError.message?.includes('does not exist')) {
          setDbUnitAssessSetupNeeded(true)
        }
        throw atlError
      }

      const unitPayload = {
        unit_id: activeAssessingUnit.id,
        student_id: Number(studentId),
        year_id: Number(activeAssessingUnit.year_id || selectedYearId || 1),
        kelas_id: Number(activeAssessingUnit.kelas_id || selectedClassId),
        semester: Number(activeAssessingUnit.semester || 1),
        rating: nextEffectiveRating,
        notes: unitAssessMap[studentId]?.notes || '',
        is_manual_override: wasManual,
        override_by_name: wasManual ? (prevResolved.overrideByName || currentUserDisplayName) : null,
        auto_rating: nextAuto.rating,
        updated_by: currentUid ? Number(currentUid) : null,
        updated_at: nowIso
      }

      await upsertUnitAssessmentRows([unitPayload])
    } catch (err) {
      console.error('Error saving ATL / synced unit assessment:', err)
    } finally {
      setTimeout(() => setSavingUnitAssessId(null), 600)
    }
  }

  const handleBatchResetUnitToAuto = async () => {
    if (!activeAssessingUnit || !classStudents || classStudents.length === 0) return

    const nowIso = new Date().toISOString()
    const newMap = { ...unitAssessMap }
    const upsertRows = []

    for (const std of classStudents) {
      const autoResult = computeStudentUnitAutoRating(std.user_id)
      newMap[std.user_id] = {
        ...(newMap[std.user_id] || {}),
        rating: autoResult.rating,
        is_manual_override: false,
        override_by_name: null,
        auto_rating: autoResult.rating,
        updated_at: nowIso
      }
      upsertRows.push({
        unit_id: activeAssessingUnit.id,
        student_id: Number(std.user_id),
        year_id: Number(activeAssessingUnit.year_id || selectedYearId || 1),
        kelas_id: Number(activeAssessingUnit.kelas_id || selectedClassId),
        semester: Number(activeAssessingUnit.semester || 1),
        rating: autoResult.rating,
        notes: newMap[std.user_id]?.notes || '',
        is_manual_override: false,
        override_by_name: null,
        auto_rating: autoResult.rating,
        updated_by: currentUid ? Number(currentUid) : null,
        updated_at: nowIso
      })
    }
    setUnitAssessMap(newMap)

    try {
      await upsertUnitAssessmentRows(upsertRows)

      setNotif({
        isOpen: true,
        title: 'Unit Ratings Synced to Auto',
        message: `All ${classStudents.length} students' Unit Overall Ratings were recalculated from their ATL skills for Unit: ${activeAssessingUnit.title}.`,
        type: 'success'
      })
    } catch (err) {
      console.error('Error syncing unit ratings to auto:', err)
    }
  }

  const handleBatchSetAtlRating = async (atlId, atlName, targetRating) => {
    if (!activeAssessingUnit || !classStudents || classStudents.length === 0) return

    const nowIso = new Date().toISOString()
    const newAtlMap = { ...unitAtlAssessMap }
    const upsertAtlRows = []

    const newUnitMap = { ...unitAssessMap }
    const upsertUnitRows = []
    const activeUnitAtls = getActiveUnitAtls()

    for (const std of classStudents) {
      const key = `${std.user_id}_${atlId}`
      const prevAtlRatings = activeUnitAtls.map(a => newAtlMap[`${std.user_id}_${a.id}`] || 'N/A')
      const prevResolved = resolveEffectiveUnitRating({
        savedUnitRow: unitAssessMap[std.user_id],
        atlRatings: prevAtlRatings
      })

      newAtlMap[key] = targetRating
      upsertAtlRows.push({
        unit_id: activeAssessingUnit.id,
        atl_id: Number(atlId),
        student_id: Number(std.user_id),
        year_id: Number(activeAssessingUnit.year_id || selectedYearId || 1),
        kelas_id: Number(activeAssessingUnit.kelas_id || selectedClassId),
        semester: Number(activeAssessingUnit.semester || 1),
        rating: targetRating,
        updated_at: nowIso
      })

      const nextAuto = computeStudentUnitAutoRating(std.user_id, newAtlMap)
      const wasManual = prevResolved.isManualOverride
      const nextEffectiveRating = wasManual ? prevResolved.rating : nextAuto.rating

      newUnitMap[std.user_id] = {
        ...(newUnitMap[std.user_id] || {}),
        rating: nextEffectiveRating,
        is_manual_override: wasManual,
        override_by_name: wasManual ? (prevResolved.overrideByName || currentUserDisplayName) : null,
        auto_rating: nextAuto.rating,
        updated_at: nowIso
      }

      upsertUnitRows.push({
        unit_id: activeAssessingUnit.id,
        student_id: Number(std.user_id),
        year_id: Number(activeAssessingUnit.year_id || selectedYearId || 1),
        kelas_id: Number(activeAssessingUnit.kelas_id || selectedClassId),
        semester: Number(activeAssessingUnit.semester || 1),
        rating: nextEffectiveRating,
        notes: newUnitMap[std.user_id]?.notes || '',
        is_manual_override: wasManual,
        override_by_name: wasManual ? (prevResolved.overrideByName || currentUserDisplayName) : null,
        auto_rating: nextAuto.rating,
        updated_by: currentUid ? Number(currentUid) : null,
        updated_at: nowIso
      })
    }
    setUnitAtlAssessMap(newAtlMap)
    setUnitAssessMap(newUnitMap)

    try {
      const { error } = await supabase
        .from('pyp_atl_assessment')
        .upsert(upsertAtlRows, { onConflict: 'unit_id,atl_id,student_id' })
      if (error) throw error

      await upsertUnitAssessmentRows(upsertUnitRows)

      setNotif({
        isOpen: true,
        title: 'Batch ATL Rating Applied',
        message: `All ${classStudents.length} students set to "${targetRating}" for ATL: ${atlName} (Unit Overall Rating synced automatically).`,
        type: 'success'
      })
    } catch (err) {
      console.error('Error batch setting ATL rating:', err)
    }
  }

  // Central Idea Search Autocomplete Suggestions (Sorted A-Z strictly from Master DB)
  const filteredCiSuggestions = useMemo(() => {
    const query = (searchCiQuery || '').trim().toLowerCase()
    const sorted = [...ciList].sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    if (!query) return sorted
    return sorted.filter(ci => (ci.name || '').toLowerCase().includes(query))
  }, [ciList, searchCiQuery])

  // Lines of Inquiry Search Autocomplete Suggestions (Multi-Select, Sorted A-Z strictly from Master DB)
  const filteredLoiSuggestions = useMemo(() => {
    const query = (searchLoiQuery || '').trim().toLowerCase()
    const sorted = [...loiList].sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    if (!query) return sorted
    return sorted.filter(loi => (loi.name || '').toLowerCase().includes(query))
  }, [loiList, searchLoiQuery])

  // Filter available units for Copy Source Selection
  const sourceAvailableUnits = useMemo(() => {
    return pypUnitsList.filter(u => {
      const classMatch = u.kelasId?.toString() === copySourceClassId
      const yearMatch = copySourceYear ? u.yearName === copySourceYear : true
      return classMatch && yearMatch
    })
  }, [pypUnitsList, copySourceClassId, copySourceYear])

  // Open Copy Unit Modal
  const handleOpenCopyModal = () => {
    setCopySourceYear(selectedYear || (years[0]?.year_name || '2025/2026'))
    setCopySourceClassId(selectedClassId || (pypClasses[0]?.kelas_id?.toString() || ''))
    setCopySourceUnitId('')
    setShowCopyModal(true)
  }

  // Execute Unit Copy with all Pivot Relationships (LOIs, KCs, ATLs)
  const handleExecuteCopyUnit = async () => {
    if (!copySourceUnitId) {
      setNotif({
        isOpen: true,
        title: 'Select Unit',
        message: 'Please select a source unit to copy.',
        type: 'error'
      })
      return
    }

    const sourceUnit = pypUnitsList.find(u => u.id.toString() === copySourceUnitId)
    if (!sourceUnit) return

    setSubmittingCopy(true)
    try {
      let createdUnitId = null
      let isDedicated = false

      // 1. Insert new Unit into pyp_unit (or topic fallback) for target class & target year
      const pypUnitPayload = {
        title: sourceUnit.title,
        central_idea: sourceUnit.centralIdea,
        theme: sourceUnit.theme,
        duration_weeks: sourceUnit.durationWeeks || 6,
        semester: sourceUnit.semester || 1,
        kelas_id: selectedClassId ? parseInt(selectedClassId, 10) : null,
        year_name: selectedYear || '2025/2026',
        status: 'published'
      }

      const { data: newPypUnit } = await supabase.from('pyp_unit').insert([pypUnitPayload]).select()

      if (newPypUnit && newPypUnit[0]) {
        createdUnitId = newPypUnit[0].id
        isDedicated = true
      } else {
        const topicPayload = {
          topic_nama: sourceUnit.title,
          topic_statement: sourceUnit.centralIdea,
          topic_global_context: sourceUnit.theme,
          topic_duration: sourceUnit.durationWeeks || 6,
          topic_kelas_id: selectedClassId ? parseInt(selectedClassId, 10) : null,
          topic_year: selectedYear || '2025/2026',
          topic_status: 'published'
        }
        const { data: newTopicArr } = await supabase.from('topic').insert([topicPayload]).select()
        if (newTopicArr && newTopicArr[0]) {
          createdUnitId = newTopicArr[0].topic_id
        }
      }

      if (createdUnitId) {
        // 2. Copy LOI pivot relationships (pyploiunit)
        const sourceLois = loiPivots.filter(p => p.unitId === sourceUnit.id && (p.is_deleted === 0 || p.is_deleted === null))
        if (sourceLois.length > 0) {
          const loiInserts = sourceLois.map(p => ({
            "unitId": createdUnitId,
            "loiId": p.loiId,
            is_deleted: 0
          }))
          await supabase.from('pyploiunit').insert(loiInserts)
        }

        // 3. Copy Key Concept pivot relationships (pypkcunit)
        const sourceKcs = kcPivots.filter(p => p.unitId === sourceUnit.id && (p.is_deleted === 0 || p.is_deleted === null))
        if (sourceKcs.length > 0) {
          const kcInserts = sourceKcs.map(p => ({
            "unitId": createdUnitId,
            "kcId": p.kcId,
            keterangan: p.keterangan || '',
            is_deleted: 0
          }))
          await supabase.from('pypkcunit').insert(kcInserts)
        }

        // 4. Copy ATL Skills pivot relationships (pypatlsunit)
        const sourceAtls = atlPivots.filter(p => p.unitId === sourceUnit.id && (p.is_deleted === 0 || p.is_deleted === null))
        if (sourceAtls.length > 0) {
          const atlInserts = sourceAtls.map(p => ({
            "unitId": createdUnitId,
            "atlId": p.atlId,
            keterangan: p.keterangan || '',
            is_deleted: 0
          }))
          await supabase.from('pypatlsunit').insert(atlInserts)
        }

        const newDisplayUnit = {
          id: createdUnitId,
          uniqueKey: isDedicated ? `pyp-${createdUnitId}` : `topic-${createdUnitId}`,
          title: sourceUnit.title,
          centralIdea: sourceUnit.centralIdea,
          theme: sourceUnit.theme,
          durationWeeks: sourceUnit.durationWeeks || 6,
          semester: sourceUnit.semester || 1,
          kelasId: selectedClassId ? parseInt(selectedClassId, 10) : null,
          yearName: selectedYear || '2025/2026',
          status: 'published',
          isDedicated: isDedicated
        }

        setPypUnitsList(prev => [...prev, newDisplayUnit])
      }

      setShowCopyModal(false)
      setNotif({
        isOpen: true,
        title: 'Unit Copied',
        message: `Successfully copied "${sourceUnit.title}" to ${currentSelectedClassObj?.kelas_nama || 'Class'} (${selectedYear || '2025/2026'}). All LOIs, Key Concepts, and ATL Skills have been replicated.`,
        type: 'success'
      })
    } catch (err) {
      console.error('Error copying unit:', err)
      setNotif({
        isOpen: true,
        title: 'Copy Failed',
        message: err.message || 'An error occurred while copying the unit.',
        type: 'error'
      })
    } finally {
      setSubmittingCopy(false)
    }
  }

  // Open New Class Unit Creation Wizard Modal
  const handleOpenClassUnitModal = () => {
    setEditingUnit(null)
    setWizardStep(1)
    setUnitFormData({
      title: '',
      centralIdea: '',
      theme: 'Who We Are',
      duration: '6',
      semester: '1'
    })
    setSelectedLoiIds([])
    setSelectedLoiObjs([])
    setSearchLoiQuery('')
    setShowLoiSuggestions(false)
    setSelectedKcIds([])
    setKcNotes({})
    setSelectedAtlIds([])
    setAtlNotes({})
    setSelectedCiObj(null)
    setSearchCiQuery('')
    setShowCiSuggestions(false)
    setShowClassUnitModal(true)
  }

  // Open Unit Editing Wizard Modal
  const handleEditClassUnit = (t) => {
    setEditingUnit(t)
    setWizardStep(1)
    setUnitFormData({
      title: t.title || '',
      centralIdea: t.centralIdea || '',
      theme: t.theme || 'Who We Are',
      duration: t.durationWeeks ? t.durationWeeks.toString() : '6',
      semester: t.semester ? String(t.semester) : '1'
    })

    // Match Central Idea object from ciList
    const foundCi = ciList.find(ci => ci.name === t.centralIdea)
    setSelectedCiObj(foundCi || { id: null, name: t.centralIdea })
    setSearchCiQuery(t.centralIdea || '')
    setShowCiSuggestions(false)

    // Match Lines of Inquiry pivots
    const linkedLoiRows = loiPivots.filter(p => p.unitId === t.id && (p.is_deleted === 0 || p.is_deleted === null))
    const loiIds = linkedLoiRows.map(p => Number(p.loiId))
    const linkedLoiObjs = loiList.filter(loi => loiIds.includes(loi.id))
    setSelectedLoiIds(loiIds)
    setSelectedLoiObjs(linkedLoiObjs)
    setSearchLoiQuery('')
    setShowLoiSuggestions(false)

    // Match Key Concepts pivots & notes
    const linkedKcRows = kcPivots.filter(p => p.unitId === t.id && (p.is_deleted === 0 || p.is_deleted === null))
    const kcIds = linkedKcRows.map(p => Number(p.kcId))
    const kcNotesMap = {}
    linkedKcRows.forEach(p => {
      kcNotesMap[Number(p.kcId)] = p.keterangan || ''
    })
    setSelectedKcIds(kcIds)
    setKcNotes(kcNotesMap)

    // Match ATL Skills pivots
    const linkedAtlRows = atlPivots.filter(p => p.unitId === t.id && (p.is_deleted === 0 || p.is_deleted === null))
    const atlIds = linkedAtlRows.map(p => Number(p.atlId))
    const notesMap = {}
    linkedAtlRows.forEach(p => {
      notesMap[Number(p.atlId)] = p.keterangan || ''
    })
    setSelectedAtlIds(atlIds)
    setAtlNotes(notesMap)

    setShowClassUnitModal(true)
  }

  // Toggle Checkbox Helpers
  const toggleLoiSelection = (id) => {
    setSelectedLoiIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id])
  }

  const toggleKcSelection = (id) => {
    setSelectedKcIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id])
  }

  const toggleAtlSelection = (id) => {
    setSelectedAtlIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id])
  }

  // Save Complete Unit & Pivot Relationships to Database (Dedicated `pyp_unit` table first, with `topic` fallback)
  const handleSaveClassUnitWithPivots = async () => {
    if (!unitFormData.title.trim()) {
      setNotif({
        isOpen: true,
        title: 'Required Field Missing',
        message: 'Please provide a Unit Title.',
        type: 'error'
      })
      setWizardStep(1)
      return
    }

    if (!selectedCiObj) {
      setNotif({
        isOpen: true,
        title: 'Central Idea Required',
        message: 'Please select a Central Idea from the list.',
        type: 'error'
      })
      setWizardStep(1)
      return
    }

    if (selectedLoiIds.length === 0) {
      setNotif({
        isOpen: true,
        title: 'Lines of Inquiry Required',
        message: 'Please select at least 1 Line of Inquiry.',
        type: 'error'
      })
      setWizardStep(2)
      return
    }

    if (selectedKcIds.length === 0) {
      setNotif({
        isOpen: true,
        title: 'Key Concepts Required',
        message: 'Please select at least 1 Key Concept.',
        type: 'error'
      })
      setWizardStep(3)
      return
    }

    if (selectedAtlIds.length === 0) {
      setNotif({
        isOpen: true,
        title: 'ATL Skills Required',
        message: 'Please select at least 1 ATL Skill.',
        type: 'error'
      })
      setWizardStep(4)
      return
    }

    setSubmittingUnit(true)
    try {
      let unitIdToUse = null
      let isDedicated = false

      if (editingUnit) {
        unitIdToUse = editingUnit.id
        isDedicated = editingUnit.isDedicated

        if (isDedicated) {
          const pypUnitPayload = {
            title: unitFormData.title.trim(),
            central_idea: unitFormData.centralIdea.trim(),
            theme: unitFormData.theme,
            duration_weeks: parseInt(unitFormData.duration, 10) || 6,
            semester: parseInt(unitFormData.semester, 10) || 1,
            kelas_id: selectedClassId ? parseInt(selectedClassId, 10) : null,
            year_name: selectedYear || '2025/2026'
          }
          await supabase.from('pyp_unit').update(pypUnitPayload).eq('id', unitIdToUse)
        } else {
          const topicPayload = {
            topic_nama: unitFormData.title.trim(),
            topic_statement: unitFormData.centralIdea.trim(),
            topic_global_context: unitFormData.theme,
            topic_duration: parseInt(unitFormData.duration, 10) || 6,
            topic_kelas_id: selectedClassId ? parseInt(selectedClassId, 10) : null,
            topic_year: selectedYear || '2025/2026'
          }
          await supabase.from('topic').update(topicPayload).eq('topic_id', unitIdToUse)
        }

        // Clean old pivots for unitIdToUse before re-inserting updated ones
        await Promise.all([
          supabase.from('pyploiunit').delete().eq('unitId', unitIdToUse),
          supabase.from('pypkcunit').delete().eq('unitId', unitIdToUse),
          supabase.from('pypatlsunit').delete().eq('unitId', unitIdToUse)
        ])

        setLoiPivots(prev => prev.filter(p => p.unitId !== unitIdToUse))
        setKcPivots(prev => prev.filter(p => p.unitId !== unitIdToUse))
        setAtlPivots(prev => prev.filter(p => p.unitId !== unitIdToUse))
      } else {
        // Create new Unit
        const pypUnitPayload = {
          title: unitFormData.title.trim(),
          central_idea: unitFormData.centralIdea.trim(),
          theme: unitFormData.theme,
          duration_weeks: parseInt(unitFormData.duration, 10) || 6,
          semester: parseInt(unitFormData.semester, 10) || 1,
          kelas_id: selectedClassId ? parseInt(selectedClassId, 10) : null,
          year_name: selectedYear || '2025/2026',
          status: 'published'
        }

        const { data: newPypUnit } = await supabase.from('pyp_unit').insert([pypUnitPayload]).select()

        if (newPypUnit && newPypUnit[0]) {
          unitIdToUse = newPypUnit[0].id
          isDedicated = true
        } else {
          const topicPayload = {
            topic_nama: unitFormData.title.trim(),
            topic_statement: unitFormData.centralIdea.trim(),
            topic_global_context: unitFormData.theme,
            topic_duration: parseInt(unitFormData.duration, 10) || 6,
            topic_kelas_id: selectedClassId ? parseInt(selectedClassId, 10) : null,
            topic_year: selectedYear || '2025/2026',
            topic_status: 'published'
          }
          const { data: newTopicArr } = await supabase.from('topic').insert([topicPayload]).select()
          if (newTopicArr && newTopicArr[0]) {
            unitIdToUse = newTopicArr[0].topic_id
          }
        }
      }

      if (unitIdToUse) {
        // Save Selected Lines of Inquiry into pyploiunit
        if (selectedLoiIds.length > 0) {
          const loiInserts = selectedLoiIds.map(loiId => ({
            "unitId": Number(unitIdToUse),
            "loiId": Number(loiId),
            is_deleted: 0
          }))
          const { data: insertedLois, error: loiErr } = await supabase.from('pyploiunit').insert(loiInserts).select()
          if (loiErr) console.error('Error inserting pyploiunit:', loiErr)
          if (insertedLois) setLoiPivots(prev => [...prev, ...insertedLois])
        }

        // Save Selected Key Concepts into pypkcunit
        if (selectedKcIds.length > 0) {
          const kcInserts = selectedKcIds.map(kcId => ({
            "unitId": Number(unitIdToUse),
            "kcId": Number(kcId),
            is_deleted: 0
          }))
          const { data: insertedKcs, error: kcErr } = await supabase.from('pypkcunit').insert(kcInserts).select()
          if (kcErr) console.error('Error inserting pypkcunit:', kcErr)
          if (insertedKcs) setKcPivots(prev => [...prev, ...insertedKcs])
        }

        // Save Selected ATL Skills & Notes into pypatlsunit
        if (selectedAtlIds.length > 0) {
          const atlInserts = selectedAtlIds.map(atlId => ({
            "unitId": Number(unitIdToUse),
            "atlId": Number(atlId),
            keterangan: atlNotes[atlId] || '',
            is_deleted: 0
          }))
          const { data: insertedAtls, error: atlErr } = await supabase.from('pypatlsunit').insert(atlInserts).select()
          if (atlErr) console.error('Error inserting pypatlsunit:', atlErr)
          if (insertedAtls) setAtlPivots(prev => [...prev, ...insertedAtls])
        }

        const updatedDisplayUnit = {
          id: unitIdToUse,
          uniqueKey: isDedicated ? `pyp-${unitIdToUse}` : `topic-${unitIdToUse}`,
          title: unitFormData.title.trim(),
          centralIdea: unitFormData.centralIdea.trim(),
          theme: unitFormData.theme,
          durationWeeks: parseInt(unitFormData.duration, 10) || 6,
          semester: parseInt(unitFormData.semester, 10) || 1,
          kelasId: selectedClassId ? parseInt(selectedClassId, 10) : null,
          yearName: selectedYear || '2025/2026',
          status: 'published',
          isDedicated: isDedicated
        }

        if (editingUnit) {
          setPypUnitsList(prev => prev.map(u => u.id === unitIdToUse ? updatedDisplayUnit : u))
        } else {
          setPypUnitsList(prev => [...prev, updatedDisplayUnit])
        }
      }

      setShowClassUnitModal(false)
      setNotif({
        isOpen: true,
        title: editingUnit ? 'Unit Updated' : 'Unit Created',
        message: editingUnit ? `Unit "${unitFormData.title}" updated successfully.` : `Created Unit "${unitFormData.title}" for ${currentSelectedClassObj?.kelas_nama || 'Class'}.`,
        type: 'success'
      })
    } catch (err) {
      console.error('Error saving class unit:', err)
      setNotif({
        isOpen: true,
        title: 'Save Failed',
        message: err.message || 'An error occurred while saving the unit.',
        type: 'error'
      })
    } finally {
      setSubmittingUnit(false)
    }
  }

  // Upload Master Image (ATL Skills or Key Concepts) to Supabase Storage
  const handleUploadMasterImage = async (file) => {
    if (!file) return
    try {
      setUploadingAtlImage(true)
      const fileExt = file.name.split('.').pop() || 'png'
      const targetFolder = masterSubTab === 'kc' ? 'pyp-kc' : 'pyp-atls'
      const prefix = masterSubTab === 'kc' ? 'kc' : 'atl'
      const filePath = `${targetFolder}/${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}.${fileExt}`

      const { error: uploadError } = await supabase.storage
        .from('report-assets')
        .upload(filePath, file, { contentType: file.type || 'image/png', upsert: true })

      if (uploadError) throw uploadError

      const { data: pubData } = supabase.storage.from('report-assets').getPublicUrl(filePath)
      const publicUrl = pubData?.publicUrl || ''
      setMasterFormData(prev => ({ ...prev, image_url: publicUrl }))
    } catch (err) {
      console.error('Image upload failed:', err)
      setNotif({
        isOpen: true,
        title: 'Upload Failed',
        message: err.message || 'Could not upload image.',
        type: 'error'
      })
    } finally {
      setUploadingAtlImage(false)
    }
  }

  // Open Master Item Modal (Create or Edit)
  const handleOpenMasterModal = (itemToEdit = null) => {
    setEditingItem(itemToEdit)
    if (itemToEdit) {
      setMasterFormData({
        name: itemToEdit.name || '',
        key: itemToEdit.key || '',
        question: itemToEdit.question || '',
        definition: itemToEdit.definition || '',
        image_url: isUploadedImage(itemToEdit.image_url) ? itemToEdit.image_url : (isUploadedImage(itemToEdit.icon) ? itemToEdit.icon : '')
      })
    } else {
      setMasterFormData({ name: '', key: '', question: '', definition: '', image_url: '' })
    }
    setShowMasterModal(true)
  }

  // Save Master List Item directly to Supabase
  const handleSaveMasterItem = async (e) => {
    e.preventDefault()
    let tableName = 'pyp_ci_list'
    if (masterSubTab === 'loi') tableName = 'pyp_loi_list'
    if (masterSubTab === 'atls') tableName = 'pyp_atls_list'
    if (masterSubTab === 'kc') tableName = 'pyp_kc_list'

    try {
      if (masterSubTab === 'kc') {
        if (!masterFormData.key.trim()) return
        const payload = {
          key: masterFormData.key.trim(),
          question: masterFormData.question.trim(),
          definition: masterFormData.definition.trim(),
          image_url: masterFormData.image_url ? masterFormData.image_url.trim() : null,
          icon: masterFormData.image_url ? masterFormData.image_url.trim() : null
        }

        if (editingItem) {
          const { error } = await supabase.from(tableName).update(payload).eq('id', editingItem.id)
          if (error) throw error
          
          setKcList(prev => prev.map(item => item.id === editingItem.id ? { ...item, ...payload } : item))
        } else {
          const { data, error } = await supabase.from(tableName).insert([payload]).select()
          if (error) throw error
          
          if (data && data[0]) {
            setKcList(prev => [...prev, data[0]])
          }
        }
      } else {
        if (!masterFormData.name.trim()) return
        const payload = { 
          name: masterFormData.name.trim(),
          ...(masterSubTab === 'atls' ? { 
            image_url: masterFormData.image_url || null,
            icon: masterFormData.image_url || null 
          } : {})
        }

        if (editingItem) {
          const { error } = await supabase.from(tableName).update(payload).eq('id', editingItem.id)
          if (error) throw error

          const updateState = (prev) => prev.map(item => item.id === editingItem.id ? { ...item, ...payload } : item)
          if (masterSubTab === 'ci') setCiList(updateState)
          if (masterSubTab === 'loi') setLoiList(updateState)
          if (masterSubTab === 'atls') setAtlsList(updateState)
        } else {
          const { data, error } = await supabase.from(tableName).insert([payload]).select()
          if (error) throw error

          if (data && data[0]) {
            const newObj = data[0]
            if (masterSubTab === 'ci') setCiList(prev => [...prev, newObj])
            if (masterSubTab === 'loi') setLoiList(prev => [...prev, newObj])
            if (masterSubTab === 'atls') setAtlsList(prev => [...prev, newObj])
          }
        }
      }

      setShowMasterModal(false)
      setNotif({
        isOpen: true,
        title: editingItem ? 'Item Updated' : 'Item Added',
        message: `Successfully saved item in database.`,
        type: 'success'
      })
    } catch (err) {
      console.error('Save master item error:', err)
      setNotif({
        isOpen: true,
        title: 'Save Failed',
        message: err.message || 'Could not save item to database.',
        type: 'error'
      })
    }
  }

  // Delete Master Item from Supabase
  const handleDeleteMasterItem = async (id) => {
    let tableName = 'pyp_ci_list'
    if (masterSubTab === 'loi') tableName = 'pyp_loi_list'
    if (masterSubTab === 'atls') tableName = 'pyp_atls_list'
    if (masterSubTab === 'kc') tableName = 'pyp_kc_list'

    try {
      const { error } = await supabase.from(tableName).update({ is_deleted: 1 }).eq('id', id)
      if (error) throw error
      
      const filterState = (prev) => prev.filter(item => item.id !== id)
      if (masterSubTab === 'ci') setCiList(filterState)
      if (masterSubTab === 'loi') setLoiList(filterState)
      if (masterSubTab === 'atls') setAtlsList(filterState)
      if (masterSubTab === 'kc') setKcList(filterState)

      setNotif({
        isOpen: true,
        title: 'Item Deleted',
        message: 'Master item removed successfully.',
        type: 'success'
      })
    } catch (err) {
      console.error('Delete error:', err)
      setNotif({
        isOpen: true,
        title: 'Delete Failed',
        message: err.message || 'Could not delete item.',
        type: 'error'
      })
    }
  }

  // Minimalist UI styling tokens
  const pageBg = isDark ? '#09090B' : '#FBFBFA'
  const cardBg = isDark ? '#18181B' : '#FFFFFF'
  const borderColor = isDark ? '#27272A' : '#EAEAEA'
  const textPrimary = isDark ? '#F4F4F5' : '#111111'
  const textSecondary = isDark ? '#A1A1AA' : '#787774'

  const inputStyle = {
    background: isDark ? '#27272A' : '#FFFFFF',
    border: `1px solid ${borderColor}`,
    color: textPrimary,
    borderRadius: '8px',
    fontSize: '13px'
  }

  const selectStyle = {
    background: isDark ? '#27272A' : '#FFFFFF',
    border: `1px solid ${borderColor}`,
    color: textPrimary,
    borderRadius: '8px',
    fontSize: '13px',
    padding: '8px 12px'
  }

  return (
    <div style={{ background: pageBg, minHeight: '100vh', padding: '24px 32px', color: textPrimary, fontFamily: "'Geist Sans', 'SF Pro Display', system-ui, -apple-system, sans-serif" }}>
      
      {/* ── HEADER & BREADCRUMBS (MATCHING PYP SUBJECTS LAYOUT) ─────────── */}
      <div className="pb-5 border-b flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6" style={{ borderColor }}>
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono tracking-wider uppercase mb-1.5" style={{ color: textSecondary }}>
            <span>[CURRICULUM]</span>
            <span>/</span>
            <span>[PYP MASTER DATA]</span>
            <span>/</span>
            <span className="font-semibold" style={{ color: isDark ? '#60A5FA' : '#0284C7' }}>[UNITS OF INQUIRY]</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded flex items-center justify-center border" style={{ background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#E1F3FE', borderColor: isDark ? '#2563EB' : '#BAE6FD', color: isDark ? '#60A5FA' : '#0284C7' }}>
              <FontAwesomeIcon icon={faBookOpen} className="text-base" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight" style={{ color: textPrimary, letterSpacing: '-0.02em', margin: 0 }}>
                PYP Master Units &amp; Curriculum Framework
              </h1>
              <p className="text-xs" style={{ color: textSecondary, margin: '2px 0 0 0' }}>
                Manage Master Templates, Class Units, Approaches to Learning, Subject Strands, and Homeroom Comments.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ── ACADEMIC YEAR FILTER BAR ────────────────────────────────────────── */}
      <div className="p-3.5 rounded border mb-6" style={{ background: cardBg, borderColor, borderRadius: '8px' }}>
        <div style={{ maxWidth: '280px' }}>
          <label className="text-[10px] font-mono uppercase block mb-1 font-bold" style={{ color: isDark ? '#60A5FA' : '#0284C7' }}>
            1. Academic Year *
          </label>
          <select
            value={selectedYear}
            onChange={e => handleYearChange(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-mono rounded border outline-none cursor-pointer font-bold"
            style={{ background: isDark ? '#18181B' : '#FFFFFF', borderColor, color: textPrimary, borderRadius: '4px' }}
          >
            <option value="">Select Academic Year</option>
            {years.map(y => (
              <option key={y.year_id} value={y.year_name}>{y.year_name}</option>
            ))}
          </select>
        </div>
      </div>

        {/* ------------------------------------------------------------- */}
        {/* TABS NAVIGATION (5 EXACT REQUESTED TABS) */}
        {/* ------------------------------------------------------------- */}
        <div style={{ display: 'flex', borderBottom: `1px solid ${borderColor}`, marginBottom: '24px', gap: '24px', flexWrap: 'wrap' }}>
          
          {/* TAB 1: Master Templates */}
          {canAccessTemplates && (
            <button
              onClick={() => setActiveTab('templates')}
              style={{
                padding: '12px 0',
                fontSize: '14px',
                fontWeight: activeTab === 'templates' ? 600 : 400,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                color: activeTab === 'templates' ? textPrimary : textSecondary,
                borderBottom: activeTab === 'templates' ? `2px solid ${textPrimary}` : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.15s ease'
              }}
            >
              <FontAwesomeIcon icon={faCopy} style={{ fontSize: '13px' }} />
              Master Templates
            </button>
          )}

          {/* TAB 2: Class */}
          {canAccessClassAndHomeroom && (
            <button
              onClick={() => setActiveTab('poi')}
              style={{
                padding: '12px 0',
                fontSize: '14px',
                fontWeight: activeTab === 'poi' ? 600 : 400,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                color: activeTab === 'poi' ? textPrimary : textSecondary,
                borderBottom: activeTab === 'poi' ? `2px solid ${textPrimary}` : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.15s ease'
              }}
            >
              <FontAwesomeIcon icon={faChalkboardUser} style={{ fontSize: '13px' }} />
              Class ({pypClasses.length})
            </button>
          )}

          {/* TAB 3: Subject */}
          {canAccessSubjects && (
            <button
              onClick={() => setActiveTab('subject')}
              style={{
                padding: '12px 0',
                fontSize: '14px',
                fontWeight: activeTab === 'subject' ? 600 : 400,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                color: activeTab === 'subject' ? textPrimary : textSecondary,
                borderBottom: activeTab === 'subject' ? `2px solid ${textPrimary}` : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.15s ease'
              }}
            >
              <FontAwesomeIcon icon={faBookOpen} style={{ fontSize: '13px' }} />
              Subject
            </button>
          )}

          {/* TAB 4: Daily Attendance (PYP) */}
          {canAccessClassAndHomeroom && (
            <button
              onClick={() => setActiveTab('daily_attendance')}
              style={{
                padding: '12px 0',
                fontSize: '14px',
                fontWeight: activeTab === 'daily_attendance' ? 600 : 400,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                color: activeTab === 'daily_attendance' ? textPrimary : textSecondary,
                borderBottom: activeTab === 'daily_attendance' ? `2px solid ${textPrimary}` : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.15s ease'
              }}
            >
              <FontAwesomeIcon icon={faCalendarCheck} style={{ fontSize: '13px' }} />
              Daily Attendance
            </button>
          )}

          {/* TAB 5: Homeroom Comment */}
          {canAccessClassAndHomeroom && (
            <button
              onClick={() => setActiveTab('homeroom_comment')}
              style={{
                padding: '12px 0',
                fontSize: '14px',
                fontWeight: activeTab === 'homeroom_comment' ? 600 : 400,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                color: activeTab === 'homeroom_comment' ? textPrimary : textSecondary,
                borderBottom: activeTab === 'homeroom_comment' ? `2px solid ${textPrimary}` : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.15s ease'
              }}
            >
              <FontAwesomeIcon icon={faHouseUser} style={{ fontSize: '13px' }} />
              Homeroom Comment
            </button>
          )}

          {/* TAB 5: Grade Completeness Recap */}
          {canAccessRecap && (
            <button
              onClick={() => setActiveTab('recap')}
              style={{
                padding: '12px 0',
                fontSize: '14px',
                fontWeight: activeTab === 'recap' ? 600 : 400,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                color: activeTab === 'recap' ? textPrimary : textSecondary,
                borderBottom: activeTab === 'recap' ? `2px solid ${textPrimary}` : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.15s ease'
              }}
            >
              <FontAwesomeIcon icon={faListCheck} style={{ fontSize: '13px' }} />
              Grade Recap
            </button>
          )}

        </div>

        {/* Access Restricted Notice if user has no allowed tabs */}
        {authChecked && !loading && allowedTabs.length === 0 && (
          <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '10px', padding: '40px 20px', textAlign: 'center', marginBottom: '24px' }}>
            <FontAwesomeIcon icon={faExclamationTriangle} style={{ fontSize: '36px', color: '#F59E0B', marginBottom: '16px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 600, color: textPrimary, marginBottom: '8px' }}>
              Access Restricted
            </h3>
            <p style={{ fontSize: '14px', color: textSecondary, maxWidth: '520px', margin: '0 auto' }}>
              You do not have access to the PYP Portal. The Class and Homeroom Comment sections are only accessible to Homeroom Teachers, and Master Templates is accessible to Principals and Administrators.
            </p>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* TAB 1: MASTER DATA LISTS (DB STRICT) */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'templates' && canAccessTemplates && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            
            <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '10px', padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 4px 0', color: textPrimary }}>
                    PYP Master Curriculum Library
                  </h3>
                  <p style={{ fontSize: '13px', color: textSecondary, margin: 0 }}>
                    Manage master lists directly from the database for Central Ideas, Lines of Inquiry, Approaches to Learning, and Key Concepts.
                  </p>
                </div>

                <Button
                  onClick={() => handleOpenMasterModal()}
                  style={{
                    background: textPrimary,
                    color: isDark ? '#09090B' : '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '8px 14px'
                  }}
                >
                  <FontAwesomeIcon icon={faPlus} style={{ marginRight: '6px' }} />
                  Add {masterSubTab === 'ci' ? 'Central Idea' : masterSubTab === 'loi' ? 'Line of Inquiry' : masterSubTab === 'atls' ? 'ATL Skill' : 'Key Concept'}
                </Button>
              </div>

              {/* Master Data Sub-Nav Pills & Search Bar */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '20px' }}>
                <div style={{ display: 'flex', gap: '8px', background: isDark ? '#27272A' : '#F4F4F5', padding: '4px', borderRadius: '8px', overflowX: 'auto' }}>
                  <button
                    onClick={() => handleMasterSubTabChange('ci')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      fontSize: '13px',
                      fontWeight: masterSubTab === 'ci' ? 600 : 400,
                      border: 'none',
                      borderRadius: '6px',
                      background: masterSubTab === 'ci' ? cardBg : 'transparent',
                      color: masterSubTab === 'ci' ? textPrimary : textSecondary,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      boxShadow: masterSubTab === 'ci' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    1. Central Ideas ({ciList.length})
                  </button>

                  <button
                    onClick={() => handleMasterSubTabChange('loi')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      fontSize: '13px',
                      fontWeight: masterSubTab === 'loi' ? 600 : 400,
                      border: 'none',
                      borderRadius: '6px',
                      background: masterSubTab === 'loi' ? cardBg : 'transparent',
                      color: masterSubTab === 'loi' ? textPrimary : textSecondary,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      boxShadow: masterSubTab === 'loi' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    2. Lines of Inquiry ({loiList.length})
                  </button>

                  <button
                    onClick={() => handleMasterSubTabChange('atls')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      fontSize: '13px',
                      fontWeight: masterSubTab === 'atls' ? 600 : 400,
                      border: 'none',
                      borderRadius: '6px',
                      background: masterSubTab === 'atls' ? cardBg : 'transparent',
                      color: masterSubTab === 'atls' ? textPrimary : textSecondary,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      boxShadow: masterSubTab === 'atls' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    3. Approaches to Learning ({atlsList.length})
                  </button>

                  <button
                    onClick={() => handleMasterSubTabChange('kc')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      fontSize: '13px',
                      fontWeight: masterSubTab === 'kc' ? 600 : 400,
                      border: 'none',
                      borderRadius: '6px',
                      background: masterSubTab === 'kc' ? cardBg : 'transparent',
                      color: masterSubTab === 'kc' ? textPrimary : textSecondary,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      boxShadow: masterSubTab === 'kc' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    4. Key Concepts ({kcList.length})
                  </button>
                </div>

                {/* Search Bar Input */}
                <div style={{ position: 'relative', width: '100%' }}>
                  <FontAwesomeIcon icon={faSearch} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: textSecondary, fontSize: '13px' }} />
                  <Input
                    type="text"
                    placeholder={`Search ${masterSubTab === 'ci' ? 'Central Ideas' : masterSubTab === 'loi' ? 'Lines of Inquiry' : masterSubTab === 'atls' ? 'ATL Skills' : 'Key Concepts'}...`}
                    value={masterSearchQuery}
                    onChange={e => {
                      setMasterSearchQuery(e.target.value)
                      setMasterPage(1)
                    }}
                    style={{ ...inputStyle, paddingLeft: '34px', paddingRight: masterSearchQuery ? '32px' : '12px', fontSize: '13px' }}
                  />
                  {masterSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setMasterSearchQuery('')
                        setMasterPage(1)
                      }}
                      style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: textSecondary, cursor: 'pointer', fontSize: '12px' }}
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Master Data Items Display (STRICT DATABASE DATA) */}
              {loadingMaster ? (
                <div style={{ padding: '36px', textAlign: 'center', color: textSecondary }}>
                  <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '18px', marginBottom: '8px' }} />
                  <p style={{ margin: 0, fontSize: '13px' }}>Loading master data from database...</p>
                </div>
              ) : filteredMasterList.length === 0 ? (
                <div style={{ border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '36px', textAlign: 'center' }}>
                  <FontAwesomeIcon icon={faInbox} style={{ fontSize: '24px', color: textSecondary, marginBottom: '8px' }} />
                  <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: textSecondary }}>
                    {masterSearchQuery ? `No matching items found for "${masterSearchQuery}".` : 'No items found in database.'}
                  </p>
                  {!masterSearchQuery && (
                    <Button onClick={() => handleOpenMasterModal()} style={{ background: textPrimary, color: isDark ? '#09090B' : '#FFFFFF', fontSize: '12px', padding: '6px 14px' }}>
                      <FontAwesomeIcon icon={faPlus} style={{ marginRight: '6px' }} /> Add Item
                    </Button>
                  )}
                </div>
              ) : (
                <div>
                  {masterSubTab === 'kc' ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: '14px', width: '100%' }}>
                      {paginatedMasterList.map((item, index) => {
                        const globalIdx = (masterPage - 1) * MASTER_ITEMS_PER_PAGE + index + 1
                        return (
                          <div key={item.id || index} style={{ background: isDark ? '#27272A' : '#FBFBFA', border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  {isUploadedImage(item.image_url || item.icon) ? (
                                    <div 
                                      onClick={() => handleOpenMasterModal(item)}
                                      title="Click to change Key Concept icon"
                                      style={{ width: '32px', height: '32px', borderRadius: '6px', background: isDark ? '#18181B' : '#FFFFFF', border: `1px solid ${borderColor}`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: '2px', cursor: 'pointer', flexShrink: 0 }}
                                    >
                                      <img 
                                        src={item.image_url || item.icon} 
                                        alt={item.key} 
                                        style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                                      />
                                    </div>
                                  ) : (
                                    <div 
                                      onClick={() => handleOpenMasterModal(item)}
                                      title="Click to upload Key Concept icon"
                                      style={{ width: '32px', height: '32px', borderRadius: '6px', background: isDark ? '#18181B' : '#FFFFFF', border: `1px dashed ${borderColor}`, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: textSecondary, flexShrink: 0 }}
                                    >
                                      <FontAwesomeIcon icon={faImage} style={{ fontSize: '13px' }} />
                                    </div>
                                  )}
                                  <span style={{ fontSize: '12px', fontWeight: 700, padding: '3px 8px', borderRadius: '4px', background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#E1F3FE', color: isDark ? '#60A5FA' : '#1F6C9F', fontFamily: 'monospace' }}>
                                    #{globalIdx} {item.key}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                  <button onClick={() => handleOpenMasterModal(item)} style={{ background: 'none', border: 'none', color: textSecondary, cursor: 'pointer', padding: '2px' }}>
                                    <FontAwesomeIcon icon={faEdit} style={{ fontSize: '12px' }} />
                                  </button>
                                  <button onClick={() => handleDeleteMasterItem(item.id)} style={{ background: 'none', border: 'none', color: '#EF4444', cursor: 'pointer', padding: '2px' }}>
                                    <FontAwesomeIcon icon={faTrash} style={{ fontSize: '12px' }} />
                                  </button>
                                </div>
                              </div>

                              {item.question && (
                                <div style={{ fontSize: '12px', fontWeight: 600, color: textPrimary, marginBottom: '6px' }}>
                                  Question: &ldquo;{item.question}&rdquo;
                                </div>
                              )}

                              {item.definition && (
                                <p style={{ fontSize: '12px', color: textSecondary, margin: 0, lineHeight: 1.5 }}>
                                  {item.definition}
                                </p>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {paginatedMasterList.map((item, index) => {
                        const globalIdx = (masterPage - 1) * MASTER_ITEMS_PER_PAGE + index + 1
                        const hasImage = masterSubTab === 'atls' && isUploadedImage(item.image_url || item.icon)
                        return (
                          <div key={item.id || index} style={{ background: isDark ? '#27272A' : '#FBFBFA', border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                              <span style={{ width: '26px', height: '26px', borderRadius: '50%', background: isDark ? '#3F3F46' : '#E5E5E5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 600, color: textSecondary, flexShrink: 0 }}>
                                {globalIdx}
                              </span>

                              {hasImage ? (
                                <div 
                                  onClick={() => handleOpenMasterModal(item)}
                                  title="Click to change ATL image"
                                  style={{ 
                                    width: '38px', 
                                    height: '38px', 
                                    borderRadius: '8px', 
                                    background: isDark ? '#18181B' : '#FFFFFF', 
                                    border: `1px solid ${borderColor}`, 
                                    display: 'flex', 
                                    alignItems: 'center', 
                                    justifyContent: 'center', 
                                    overflow: 'hidden', 
                                    flexShrink: 0, 
                                    padding: '3px',
                                    cursor: 'pointer',
                                    boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                                  }}
                                >
                                  <img 
                                    src={item.image_url || item.icon} 
                                    alt={item.name} 
                                    style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                                  />
                                </div>
                              ) : masterSubTab === 'atls' ? (
                                <div 
                                  onClick={() => handleOpenMasterModal(item)}
                                  title="Click to upload ATL image"
                                  style={{ 
                                    width: '38px', 
                                    height: '38px', 
                                    borderRadius: '8px', 
                                    background: isDark ? '#18181B' : '#FFFFFF', 
                                    border: `1px dashed ${borderColor}`, 
                                    display: 'flex', 
                                    alignItems: 'center', 
                                    justifyContent: 'center', 
                                    flexShrink: 0, 
                                    cursor: 'pointer',
                                    color: textSecondary
                                  }}
                                >
                                  <FontAwesomeIcon icon={faImage} style={{ fontSize: '14px' }} />
                                </div>
                              ) : null}

                              <span style={{ fontSize: '13px', color: textPrimary, lineHeight: 1.5, fontWeight: masterSubTab === 'atls' ? 500 : 400 }}>
                                {item.name}
                              </span>
                            </div>

                            <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                              <button onClick={() => handleOpenMasterModal(item)} style={{ background: 'none', border: 'none', color: textSecondary, cursor: 'pointer', padding: '4px' }}>
                                <FontAwesomeIcon icon={faEdit} style={{ fontSize: '12px' }} />
                              </button>
                              <button onClick={() => handleDeleteMasterItem(item.id)} style={{ background: 'none', border: 'none', color: '#EF4444', cursor: 'pointer', padding: '4px' }}>
                                <FontAwesomeIcon icon={faTrash} style={{ fontSize: '12px' }} />
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* PAGINATION FOOTER BAR */}
                  {filteredMasterList.length > MASTER_ITEMS_PER_PAGE && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '20px', paddingTop: '16px', borderTop: `1px solid ${borderColor}`, flexWrap: 'wrap', gap: '12px' }}>
                      <div style={{ fontSize: '12px', color: textSecondary }}>
                        Showing <strong>{Math.min((masterPage - 1) * MASTER_ITEMS_PER_PAGE + 1, filteredMasterList.length)}–{Math.min(masterPage * MASTER_ITEMS_PER_PAGE, filteredMasterList.length)}</strong> of <strong>{filteredMasterList.length}</strong> items
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Button
                          type="button"
                          disabled={masterPage === 1}
                          onClick={() => setMasterPage(prev => Math.max(prev - 1, 1))}
                          style={{ background: 'none', border: `1px solid ${borderColor}`, color: textPrimary, fontSize: '12px', padding: '6px 12px', height: '32px' }}
                        >
                          <FontAwesomeIcon icon={faChevronLeft} style={{ marginRight: '4px' }} /> Prev
                        </Button>

                        {Array.from({ length: totalMasterPages }, (_, i) => i + 1).map(pNum => (
                          <button
                            key={pNum}
                            onClick={() => setMasterPage(pNum)}
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '6px',
                              border: `1px solid ${pNum === masterPage ? textPrimary : borderColor}`,
                              background: pNum === masterPage ? textPrimary : 'transparent',
                              color: pNum === masterPage ? (isDark ? '#09090B' : '#FFFFFF') : textPrimary,
                              fontWeight: pNum === masterPage ? 700 : 400,
                              fontSize: '12px',
                              cursor: 'pointer',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            {pNum}
                          </button>
                        ))}

                        <Button
                          type="button"
                          disabled={masterPage >= totalMasterPages}
                          onClick={() => setMasterPage(prev => Math.min(prev + 1, totalMasterPages))}
                          style={{ background: 'none', border: `1px solid ${borderColor}`, color: textPrimary, fontSize: '12px', padding: '6px 12px', height: '32px' }}
                        >
                          Next <FontAwesomeIcon icon={faChevronRight} style={{ marginLeft: '4px' }} />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* TAB 2: CLASS (FILTERED STRICTLY BY is_pyp === true) */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'poi' && canAccessClassAndHomeroom && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            
            {/* PYP Class Selector Bar */}
            <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '10px', padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h3 style={{ fontSize: '16px', fontWeight: 600, margin: 0, color: textPrimary }}>
                      PYP School Classes
                    </h3>
                  </div>
                  <p style={{ fontSize: '13px', color: textSecondary, margin: '4px 0 0 0' }}>
                    Select a PYP Class to manage its Units of Inquiry{currentSelectedClassObj?.is_nursery ? ' and Learning Progression' : ''}.
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ minWidth: '220px', maxWidth: '320px' }}>
                    <select
                      value={selectedClassId || ''}
                      onChange={(e) => setSelectedClassId(e.target.value)}
                      style={{
                        ...selectStyle,
                        width: '100%',
                        padding: '10px 14px',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      {pypClasses.length === 0 ? (
                        <option value="">No PYP classes found</option>
                      ) : (
                        pypClasses.map(cls => (
                          <option key={cls.kelas_id} value={cls.kelas_id.toString()}>
                            {cls.kelas_nama}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {currentSelectedClassObj?.is_nursery && (
                    <Button
                      type="button"
                      onClick={handleOpenNurseryMilestoneModal}
                      style={{
                        background: '#FEF3C7',
                        color: '#92400E',
                        border: '1px solid #FDE68A',
                        borderRadius: '6px',
                        fontWeight: 700,
                        fontSize: '12px',
                        padding: '10px 14px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        transition: 'all 0.15s ease'
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = '#FDE68A' }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = '#FEF3C7' }}
                    >
                      <FontAwesomeIcon icon={faSeedling} />
                      <span>Learning Progression</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Units Display for Selected PYP Class */}
            {selectedClassId && (
              <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '10px', padding: 'clamp(14px, 3vw, 24px)', boxSizing: 'border-box', width: '100%', overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
                  <div>
                    <h3 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 4px 0', color: textPrimary }}>
                      Units of Inquiry for {currentSelectedClassObj?.kelas_nama} ({classTopics.length})
                    </h3>
                    <span style={{ fontSize: '12px', color: textSecondary }}>
                      Academic Year: {selectedYear || 'All'}
                    </span>
                  </div>
                </div>

                {loading ? (
                  <div style={{ padding: '48px', textAlign: 'center', color: textSecondary }}>
                    <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '20px', marginBottom: '12px' }} />
                    <p style={{ margin: 0, fontSize: '13px' }}>Loading class units...</p>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: '16px', width: '100%' }}>
                    
                    {/* SINGLE COMBINED ACTION CARD: CREATE, COPY UNIT & PRINT REPORTS */}
                    <div
                      style={{
                        background: isDark ? 'rgba(39, 39, 42, 0.4)' : '#FAF9F5',
                        border: `2px dashed ${borderColor}`,
                        borderRadius: '10px',
                        padding: 'clamp(16px, 3vw, 24px) clamp(12px, 3vw, 20px)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        textAlign: 'center',
                        minHeight: '220px',
                        width: '100%',
                        boxSizing: 'border-box',
                        gap: '14px'
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                        <h4 style={{ fontSize: '15px', fontWeight: 600, margin: 0, color: textPrimary }}>
                          Manage Class Units
                        </h4>
                        <p style={{ fontSize: '12px', color: textSecondary, margin: 0, lineHeight: 1.3, maxWidth: '220px' }}>
                          Create a new Unit of Inquiry, duplicate an existing one, or print report cards.
                        </p>
                      </div>

                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: (currentSelectedClassObj && !currentSelectedClassObj.is_nursery)
                          ? 'repeat(2, minmax(0, 1fr))'
                          : 'repeat(3, minmax(0, 1fr))',
                        gap: '8px',
                        width: '100%',
                        maxWidth: '280px',
                        position: 'relative'
                      }}>
                        <Button
                          onClick={handleOpenClassUnitModal}
                          style={{
                            width: '100%',
                            background: textPrimary,
                            color: isDark ? '#09090B' : '#FFFFFF',
                            border: 'none',
                            borderRadius: '6px',
                            fontWeight: 600,
                            fontSize: '12px',
                            padding: '9px 8px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          <FontAwesomeIcon icon={faPlus} />
                          Create
                        </Button>

                        <Button
                          onClick={handleOpenCopyModal}
                          style={{
                            width: '100%',
                            background: cardBg,
                            border: `1px solid ${borderColor}`,
                            color: textPrimary,
                            borderRadius: '6px',
                            fontWeight: 600,
                            fontSize: '12px',
                            padding: '9px 8px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          <FontAwesomeIcon icon={faCopy} />
                          Copy
                        </Button>

                        {/* Print Button with Click-Triggered Upward Tooltip */}
                        <div
                          ref={printDropdownRef}
                          style={{ position: 'relative', width: '100%' }}
                        >
                          <Button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setShowPrintDropdown(prev => !prev)
                            }}
                            style={{
                              width: '100%',
                              background: showPrintDropdown 
                                ? (isDark ? 'rgba(59, 130, 246, 0.3)' : '#DBEAFE')
                                : (isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF'),
                              border: `1px solid ${showPrintDropdown ? (isDark ? '#60A5FA' : '#3B82F6') : (isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE')}`,
                              color: isDark ? '#93C5FD' : '#1D4ED8',
                              borderRadius: '6px',
                              fontWeight: 600,
                              fontSize: '12px',
                              padding: '9px 8px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <FontAwesomeIcon icon={faPrint} />
                            Print
                          </Button>

                          {/* Upward Tooltip Popover Menu */}
                          {showPrintDropdown && (
                            <div
                              style={{
                                position: 'absolute',
                                bottom: 'calc(100% + 10px)',
                                right: 0,
                                minWidth: '150px',
                                background: isDark ? '#27272A' : '#FFFFFF',
                                border: `1px solid ${borderColor}`,
                                borderRadius: '8px',
                                boxShadow: '0 -4px 20px -2px rgba(0, 0, 0, 0.15), 0 10px 25px -5px rgba(0, 0, 0, 0.1)',
                                padding: '6px',
                                zIndex: 60,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '4px',
                                animation: 'fadeIn 0.15s ease'
                              }}
                            >
                              {/* Downward-pointing arrow indicator */}
                              <div
                                style={{
                                  position: 'absolute',
                                  bottom: '-6px',
                                  right: '28px',
                                  width: '10px',
                                  height: '10px',
                                  background: isDark ? '#27272A' : '#FFFFFF',
                                  borderRight: `1px solid ${borderColor}`,
                                  borderBottom: `1px solid ${borderColor}`,
                                  transform: 'rotate(45deg)',
                                  zIndex: 61
                                }}
                              />

                              <div style={{ fontSize: '10px', fontWeight: 700, color: textSecondary, textTransform: 'uppercase', padding: '4px 8px 2px 8px', letterSpacing: '0.05em', textAlign: 'left' }}>
                                Print Report
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setShowPrintDropdown(false)
                                  handleOpenPrintModal('1')
                                }}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  padding: '7px 10px',
                                  fontSize: '12px',
                                  fontWeight: 500,
                                  color: textPrimary,
                                  background: 'transparent',
                                  border: 'none',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  transition: 'background 0.1s ease',
                                  position: 'relative',
                                  zIndex: 62
                                }}
                                onMouseEnter={e => e.currentTarget.style.background = isDark ? 'rgba(255,255,255,0.08)' : '#F3F4F6'}
                                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                              >
                                <span>Semester 1</span>
                                <span style={{ fontSize: '10px', color: isDark ? '#93C5FD' : '#2563EB', fontWeight: 600, background: isDark ? 'rgba(59, 130, 246, 0.2)' : '#EFF6FF', padding: '1px 5px', borderRadius: '4px' }}>Sem 1</span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setShowPrintDropdown(false)
                                  handleOpenPrintModal('2')
                                }}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  padding: '7px 10px',
                                  fontSize: '12px',
                                  fontWeight: 500,
                                  color: textPrimary,
                                  background: 'transparent',
                                  border: 'none',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  transition: 'background 0.1s ease',
                                  position: 'relative',
                                  zIndex: 62
                                }}
                                onMouseEnter={e => e.currentTarget.style.background = isDark ? 'rgba(255,255,255,0.08)' : '#F3F4F6'}
                                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                              >
                                <span>Semester 2</span>
                                <span style={{ fontSize: '10px', color: isDark ? '#C084FC' : '#7E22CE', fontWeight: 600, background: isDark ? 'rgba(168, 85, 247, 0.2)' : '#FAF5FF', padding: '1px 5px', borderRadius: '4px' }}>Sem 2</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {currentSelectedClassObj && !currentSelectedClassObj.is_nursery && (
                          <Button
                            type="button"
                            disabled={exportingConversionExcel}
                            onClick={handleExportConversionExcel}
                            title="Export National Report Conversion (0-100) to Excel (.xlsx)"
                            style={{
                              width: '100%',
                              background: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ECFDF5',
                              border: `1px solid ${isDark ? 'rgba(16, 185, 129, 0.35)' : '#A7F3D0'}`,
                              color: isDark ? '#6EE7B7' : '#047857',
                              borderRadius: '6px',
                              fontWeight: 600,
                              fontSize: '12px',
                              padding: '9px 8px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                              cursor: exportingConversionExcel ? 'not-allowed' : 'pointer',
                              opacity: exportingConversionExcel ? 0.7 : 1,
                              whiteSpace: 'nowrap',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <FontAwesomeIcon
                              icon={exportingConversionExcel ? faSpinner : faFileExcel}
                              spin={exportingConversionExcel}
                            />
                            {exportingConversionExcel ? 'Exporting...' : 'Excel (0-100)'}
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* EXISTING CREATED UNIT CARDS */}
                    {classTopics.map(t => {
                      // Find linked pivot LOIs, Key Concepts, and ATLs for this topic
                      const linkedLois = loiPivots.filter(p => p.unitId === t.id)
                      const linkedKcs = kcPivots.filter(p => p.unitId === t.id)
                      const linkedAtls = atlPivots.filter(p => p.unitId === t.id)

                      return (
                        <div
                          key={t.uniqueKey || `${t.isDedicated ? 'pyp' : 'topic'}-${t.id}`}
                          onClick={() => handleEditClassUnit(t)}
                          style={{
                            background: isDark ? '#27272A' : '#FBFBFA',
                            border: `1px solid ${borderColor}`,
                            borderRadius: '10px',
                            padding: '16px 18px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            height: '100%',
                            width: '100%',
                            boxSizing: 'border-box',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            position: 'relative'
                          }}
                          onMouseEnter={e => {
                            e.currentTarget.style.borderColor = textPrimary
                            e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.06)'
                          }}
                          onMouseLeave={e => {
                            e.currentTarget.style.borderColor = borderColor
                            e.currentTarget.style.boxShadow = 'none'
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                            
                            {/* 1. Top Metadata Bar: Semester Badge on Left, Duration on Right */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px' }}>
                              <span style={{ 
                                fontSize: '11px', 
                                fontWeight: 600, 
                                padding: '2px 8px', 
                                borderRadius: '9999px', 
                                background: Number(t.semester) === 2 
                                  ? (isDark ? 'rgba(168, 85, 247, 0.15)' : '#FAF5FF') 
                                  : (isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF'), 
                                color: Number(t.semester) === 2 
                                  ? (isDark ? '#C084FC' : '#7E22CE') 
                                  : (isDark ? '#93C5FD' : '#1D4ED8'), 
                                border: `1px solid ${Number(t.semester) === 2 
                                  ? (isDark ? 'rgba(168, 85, 247, 0.3)' : '#E9D5FF') 
                                  : (isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE')}`
                              }}>
                                Semester {t.semester || 1}
                              </span>

                              {t.durationWeeks ? (
                                <span style={{ fontSize: '11px', color: textSecondary, display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, whiteSpace: 'nowrap' }}>
                                  <FontAwesomeIcon icon={faClock} style={{ fontSize: '10px' }} />
                                  {t.durationWeeks} Weeks
                                </span>
                              ) : <span />}
                            </div>

                            {/* 2. Theme Pill Badge with structured container height */}
                            <div style={{ minHeight: '26px', display: 'flex', alignItems: 'center', marginBottom: '8px' }}>
                              <span 
                                style={{ 
                                  fontSize: '10.5px', 
                                  fontWeight: 700, 
                                  padding: '3px 8px', 
                                  borderRadius: '6px', 
                                  background: isDark ? 'rgba(34, 197, 94, 0.15)' : '#EDF3EC', 
                                  color: isDark ? '#4ADE80' : '#15803D', 
                                  textTransform: 'uppercase', 
                                  letterSpacing: '0.04em',
                                  display: 'inline-block',
                                  maxWidth: '100%',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis'
                                }}
                                title={t.theme || 'Who We Are'}
                              >
                                {t.theme || 'Who We Are'}
                              </span>
                            </div>

                            {/* 3. Unit Title with consistent minHeight so all titles start & align at the exact same line */}
                            <h4 
                              style={{ 
                                fontSize: '15px', 
                                fontWeight: 600, 
                                margin: '0 0 8px 0', 
                                color: textPrimary, 
                                lineHeight: 1.35,
                                minHeight: '42px',
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden'
                              }}
                              title={t.title}
                            >
                              {t.title}
                            </h4>

                            {/* 4. Central Idea with consistent minHeight */}
                            <p 
                              style={{ 
                                fontSize: '12.5px', 
                                color: textSecondary, 
                                margin: '0 0 14px 0', 
                                lineHeight: 1.45,
                                minHeight: '52px',
                                display: '-webkit-box',
                                WebkitLineClamp: 3,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden'
                              }}
                              title={t.centralIdea || ''}
                            >
                              {t.centralIdea ? `“${t.centralIdea}”` : '—'}
                            </p>

                            {/* 5. Badges for LOI, Key Concepts & ATL Skills */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '12px', borderTop: `1px solid ${borderColor}`, marginTop: 'auto' }}>
                              <div style={{ fontSize: '11px', color: textSecondary, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <strong>LOIs:</strong>
                                <span style={{ color: textPrimary, fontWeight: 500 }}>{linkedLois.length > 0 ? `${linkedLois.length} selected` : 'None linked'}</span>
                              </div>
                              <div style={{ fontSize: '11px', color: textSecondary, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <strong>Key Concepts:</strong>
                                <span style={{ color: textPrimary, fontWeight: 500 }}>{linkedKcs.length > 0 ? `${linkedKcs.length} selected` : 'None linked'}</span>
                              </div>
                              <div style={{ fontSize: '11px', color: textSecondary, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <strong>ATL Skills:</strong>
                                <span style={{ color: textPrimary, fontWeight: 500 }}>{linkedAtls.length > 0 ? `${linkedAtls.length} selected` : 'None linked'}</span>
                              </div>
                            </div>
                          </div>

                          <div style={{ marginTop: '14px', paddingTop: '10px', borderTop: `1px solid ${borderColor}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: textSecondary, gap: '8px' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleOpenUnitAssessment(t)
                              }}
                              style={{
                                background: isDark ? 'rgba(59, 130, 246, 0.2)' : '#EFF6FF',
                                border: `1px solid ${isDark ? 'rgba(59, 130, 246, 0.4)' : '#BFDBFE'}`,
                                color: isDark ? '#93C5FD' : '#1D4ED8',
                                borderRadius: '6px',
                                padding: '5px 10px',
                                fontSize: '11.5px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                transition: 'all 0.15s ease'
                              }}
                              onMouseEnter={e => e.currentTarget.style.opacity = '0.85'}
                              onMouseLeave={e => e.currentTarget.style.opacity = '1'}
                              title="Input nilai Unit dan ATL Skills untuk siswa di kelas ini"
                            >
                              <FontAwesomeIcon icon={faAward} style={{ fontSize: '11px' }} />
                              <span>Assess Unit &amp; ATL</span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleEditClassUnit(t)
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: isDark ? '#93C5FD' : '#1F6C9F',
                                fontWeight: 500,
                                fontSize: '11.5px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                cursor: 'pointer'
                              }}
                            >
                              <FontAwesomeIcon icon={faEdit} style={{ fontSize: '11px' }} /> Edit
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

          </div>
        )}

        {/* ----------------------------------------------------------        {/* ------------------------------------------------------------- */}
        {/* TAB 3: SUBJECT & STRAND ASSESSMENT (STREAMLINED MATRIX) */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'subject' && canAccessSubjects && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                 {/* Database Setup Notice if table does not exist */}
            {dbAssessSetupNeeded && (
              <div 
                style={{ 
                  background: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FBF3DB', 
                  border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.3)' : '#F5E6B8'}`,
                  borderRadius: '8px',
                  padding: '16px 20px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                    <FontAwesomeIcon icon={faDatabase} style={{ color: isDark ? '#FBBF24' : '#956400', fontSize: '16px', marginTop: '2px' }} />
                    <div>
                      <h4 style={{ margin: '0 0 4px 0', fontSize: '13px', fontWeight: 600, color: isDark ? '#FBBF24' : '#956400' }}>
                        Database Setup Required: <code>pyp_strand_assessment</code>
                      </h4>
                      <p style={{ margin: 0, fontSize: '12px', color: isDark ? '#FDE68A' : '#785A00', lineHeight: 1.5 }}>
                        Tabel <code>pyp_strand_assessment</code> belum dibuat di Supabase. Silakan salin SQL di bawah ini dan jalankan di <strong>Supabase SQL Editor</strong> untuk mulai menyimpan penilaian strand siswa.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyAssessSql}
                    style={{
                      background: isDark ? '#FFFFFF' : '#18181B',
                      border: 'none',
                      color: isDark ? '#09090B' : '#FFFFFF',
                      borderRadius: '6px',
                      padding: '6px 14px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <FontAwesomeIcon icon={copiedAssessSql ? faCheck : faCopy} style={{ fontSize: '11px' }} />
                    <span>{copiedAssessSql ? 'Copied' : 'Copy SQL Schema'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Database Setup Notice for pyp_strand_final_rating */}
            {dbFinalAssessSetupNeeded && activeGradingUnit === 'avg' && (
              <div
                style={{
                  background: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FBF3DB',
                  border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.3)' : '#F5E6B8'}`,
                  borderRadius: '8px',
                  padding: '16px 20px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                    <FontAwesomeIcon icon={faDatabase} style={{ color: isDark ? '#FBBF24' : '#956400', fontSize: '16px', marginTop: '2px' }} />
                    <div>
                      <h4 style={{ margin: '0 0 4px 0', fontSize: '13px', fontWeight: 600, color: isDark ? '#FBBF24' : '#956400' }}>
                        Database Setup Required: <code>pyp_strand_final_rating</code>
                      </h4>
                      <p style={{ margin: 0, fontSize: '12px', color: isDark ? '#FDE68A' : '#785A00', lineHeight: 1.5 }}>
                        Tabel <code>pyp_strand_final_rating</code> belum dibuat di Supabase. Jalankan migrasi <code>migrations/add-pyp-strand-final-rating.sql</code> di <strong>Supabase SQL Editor</strong> untuk menyimpan perubahan manual nilai akhir subject.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyFinalAssessSql}
                    style={{
                      background: isDark ? '#FFFFFF' : '#18181B',
                      border: 'none',
                      color: isDark ? '#09090B' : '#FFFFFF',
                      borderRadius: '6px',
                      padding: '6px 14px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <FontAwesomeIcon icon={copiedFinalAssessSql ? faCheck : faCopy} style={{ fontSize: '11px' }} />
                    <span>{copiedFinalAssessSql ? 'Copied' : 'Copy Final Rating SQL'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Subject Assessment Control Toolbar */}
            <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '24px' }}>
              <div style={{ marginBottom: '16px' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 4px 0', color: textPrimary, letterSpacing: '-0.01em', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FontAwesomeIcon icon={faListCheck} style={{ color: textSecondary, fontSize: '14px' }} />
                  PYP Subject &amp; Strand Assessment Matrix
                </h3>
                <p style={{ fontSize: '13px', color: textSecondary, margin: 0 }}>
                  Evaluate student learning progression against Subject Strands. Scroll horizontally to grade across all strands.
                </p>
              </div>

              {/* Selector Filters (Class, Subject, Active Semester, Search) */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', paddingTop: '16px', borderTop: `1px solid ${borderColor}` }}>
                
                {/* 1. Class Selector */}
                <div>
                  <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
                    1. PYP Class ({pypClasses.length})
                  </Label>
                  <select
                    value={selectedClassId || ''}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    style={{ ...selectStyle, width: '100%', padding: '8px 12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    {pypClasses.length === 0 ? (
                      <option value="">No PYP classes available</option>
                    ) : (
                      pypClasses.map(cls => (
                        <option key={cls.kelas_id} value={cls.kelas_id.toString()}>
                          {cls.kelas_nama}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* 2. Subject Selector (Filtered strictly for selected class & year) */}
                <div>
                  <Label style={{ fontSize: '11px', fontWeight: 600, color: isDark ? '#60A5FA' : '#1F6C9F', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
                    2. PYP Subject * ({availableSubjectsForCurrentClass.length})
                  </Label>
                  <select
                    value={subjectTabSubjectId || ''}
                    onChange={(e) => setSubjectTabSubjectId(e.target.value)}
                    style={{
                      ...selectStyle,
                      width: '100%',
                      padding: '8px 12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      borderColor: isDark ? '#3B82F6' : '#BFDBFE',
                      background: isDark ? 'rgba(59, 130, 246, 0.08)' : '#F0F7FF',
                      color: isDark ? '#93C5FD' : '#1E40AF'
                    }}
                  >
                    {availableSubjectsForCurrentClass.length === 0 ? (
                      <option value="">No subjects assigned to this class</option>
                    ) : (
                      availableSubjectsForCurrentClass.map(subj => {
                        const strandCount = selectedClassId
                          ? masterPypStrands.filter(st => st.subject_id === subj.id && strandClassByPairMap.has(`${st.id}_${selectedClassId}`)).length
                          : masterPypStrands.filter(st => st.subject_id === subj.id).length
                        return (
                          <option key={subj.id} value={subj.id.toString()}>
                            {subj.name} {subj.code ? `(${subj.code})` : ''} • {strandCount} Strands
                          </option>
                        )
                      })
                    )}
                  </select>
                </div>

                {/* 3. Active Grading Period Switcher */}
                <div>
                  <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
                    3. Grading Period *
                  </Label>
                  <div style={{ display: 'flex', borderRadius: '6px', border: `1px solid ${borderColor}`, background: isDark ? '#1F1F23' : '#F7F6F3', padding: '2px', gap: '2px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveGradingSemester('1')
                      }}
                      style={{
                        flex: 1,
                        padding: '6px 10px',
                        fontSize: '11px',
                        fontWeight: activeGradingSemester === '1' ? 700 : 500,
                        borderRadius: '4px',
                        border: 'none',
                        cursor: 'pointer',
                        background: activeGradingSemester === '1' ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                        color: activeGradingSemester === '1' ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary,
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      Semester 1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveGradingSemester('2')
                      }}
                      style={{
                        flex: 1,
                        padding: '6px 10px',
                        fontSize: '11px',
                        fontWeight: activeGradingSemester === '2' ? 700 : 500,
                        borderRadius: '4px',
                        border: 'none',
                        cursor: 'pointer',
                        background: activeGradingSemester === '2' ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                        color: activeGradingSemester === '2' ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary,
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      Semester 2
                    </button>
                  </div>
                </div>

                {/* 4. Student Search */}
                <div>
                  <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
                    4. Search Student ({filteredClassStudents.length}/{classStudents.length})
                  </Label>
                  <input
                    type="text"
                    placeholder="Search student by name..."
                    value={studentSearchQuery}
                    onChange={(e) => setStudentSearchQuery(e.target.value)}
                    style={{ ...inputStyle, width: '100%', padding: '8px 12px', fontSize: '12px' }}
                  />
                </div>

              </div>

              {/* 5. Per-Unit Grading Selector (Linked to Tab Class Units) & Semester Average Preview */}
              <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: `1px solid ${borderColor}`, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Unit Grading:
                  </span>
                  {availableUnitsForGrading.length === 0 ? (
                    <span style={{ fontSize: '11px', fontWeight: 500, padding: '4px 10px', borderRadius: '6px', background: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FEF3C7', color: isDark ? '#FBBF24' : '#92400E', border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.28)' : '#FDE68A'}` }}>
                      No Units configured in Tab Class (Semester {activeGradingSemester})
                    </span>
                  ) : (
                    <div style={{ display: 'inline-flex', flexWrap: 'wrap', borderRadius: '6px', border: `1px solid ${borderColor}`, background: isDark ? '#1F1F23' : '#F7F6F3', padding: '2px', gap: '2px' }}>
                      {availableUnitsForGrading.map(u => {
                        const active = String(activeGradingUnit) === String(u.id)
                        return (
                          <button
                            key={u.id}
                            type="button"
                            title={u.title}
                            onClick={() => setActiveGradingUnit(String(u.id))}
                            style={{
                              padding: '5px 11px',
                              fontSize: '11px',
                              fontWeight: active ? 700 : 500,
                              borderRadius: '4px',
                              border: 'none',
                              cursor: 'pointer',
                              background: active ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                              color: active ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary,
                              transition: 'all 0.15s ease'
                            }}
                          >
                            {u.shortLabel}
                          </button>
                        )
                      })}
                      <button
                        type="button"
                        onClick={() => setActiveGradingUnit('avg')}
                        style={{
                          padding: '5px 11px',
                          fontSize: '11px',
                          fontWeight: activeGradingUnit === 'avg' ? 700 : 600,
                          borderRadius: '4px',
                          border: 'none',
                          cursor: 'pointer',
                          background: activeGradingUnit === 'avg' ? (isDark ? '#2563EB' : '#1D4ED8') : 'transparent',
                          color: activeGradingUnit === 'avg' ? '#FFFFFF' : (isDark ? '#93C5FD' : '#1D4ED8'),
                          transition: 'all 0.15s ease'
                        }}
                      >
                        ∑ Sem {activeGradingSemester} Final
                      </button>
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '11px', color: textSecondary }}>
                    {availableUnitsForGrading.length === 0
                      ? `Create at least 1 Unit in Tab Class for Semester ${activeGradingSemester} before grading subjects.`
                      : activeGradingUnit === 'avg'
                        ? `Auto-averaged across ${availableUnitsForGrading.length} unit(s) in Semester ${activeGradingSemester} (N/A ignored). You can also override any student's final rating manually.`
                        : activeGradingUnitObj
                          ? `Scoring Semester ${activeGradingSemester} — ${activeGradingUnitObj.title}${activeGradingUnitObj.durationWeeks ? ` (${activeGradingUnitObj.durationWeeks}w)` : ''}`
                          : ''}
                  </span>
                  {activeGradingUnit === 'avg' && (() => {
                    let manualCount = 0
                    for (const std of classStudents) {
                      for (const st of currentSubjectStrands) {
                        if (getStudentStrandFinal(std.user_id, st.id).isManualOverride) manualCount++
                      }
                    }
                    if (manualCount === 0) return null
                    return (
                      <button
                        type="button"
                        disabled={savingAssessments}
                        onClick={handleResetAllFinalStrandOverrides}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '5px',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: savingAssessments ? 'not-allowed' : 'pointer',
                          border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.35)' : '#F59E0B'}`,
                          background: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FEF3C7',
                          color: isDark ? '#FCD34D' : '#92400E',
                          opacity: savingAssessments ? 0.6 : 1
                        }}
                        title="Kembalikan semua nilai manual pada subject & semester ini ke rata-rata otomatis"
                      >
                        Reset All Manual ({manualCount})
                      </button>
                    )
                  })()}
                </div>
              </div>
            </div>

            {/* Assessment Content Section */}
            {pypClasses.length === 0 && !isAdminOrPrincipal ? (
              <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '40px 20px', textAlign: 'center' }}>
                <FontAwesomeIcon icon={faChalkboardUser} style={{ fontSize: '26px', color: '#F59E0B', opacity: 0.85, marginBottom: '12px' }} />
                <h4 style={{ fontSize: '14px', fontWeight: 600, color: textPrimary, margin: '0 0 6px 0' }}>
                  Belum Ada Kelas / Mata Pelajaran PYP yang Ditugaskan
                </h4>
                <p style={{ fontSize: '12px', color: textSecondary, margin: '0 auto', maxWidth: '500px', lineHeight: 1.5 }}>
                  Akun Anda sudah memiliki akses menu <code>/data/pyp</code>, tetapi pada tahun ajaran <strong>{selectedYear || 'aktif'}</strong> belum terdaftar sebagai <strong>Wali Kelas</strong> maupun <strong>Specific Teacher</strong> pada mata pelajaran PYP mana pun. Silakan hubungi Admin / Kurikulum untuk mengatur penugasan pengajar di <strong>PYP Subject Management</strong> (<code>/data/pyp-subject</code>).
                </p>
              </div>
            ) : availableSubjectsForCurrentClass.length === 0 ? (
              <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '40px 20px', textAlign: 'center' }}>
                <FontAwesomeIcon icon={faBookOpen} style={{ fontSize: '24px', color: textSecondary, opacity: 0.5, marginBottom: '12px' }} />
                <h4 style={{ fontSize: '14px', fontWeight: 600, color: textPrimary, margin: '0 0 6px 0' }}>
                  No Subjects Linked to {currentSelectedClassObj?.kelas_nama || 'this class'}
                </h4>
                <p style={{ fontSize: '12px', color: textSecondary, margin: '0 0 16px 0', maxWidth: '480px', marginInline: 'auto' }}>
                  {isAdminOrPrincipal
                    ? `Go to /data/pyp-subject to create subjects and assign them to ${currentSelectedClassObj?.kelas_nama || 'this class'}.`
                    : `Tidak ada mata pelajaran yang ditugaskan kepada Anda pada kelas ${currentSelectedClassObj?.kelas_nama || 'ini'}.`}
                </p>
                {isAdminOrPrincipal && (
                  <Link
                    href="/data/pyp-subject"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '6px',
                      background: isDark ? '#FFFFFF' : '#18181B',
                      color: isDark ? '#09090B' : '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 600,
                      textDecoration: 'none'
                    }}
                  >
                    <FontAwesomeIcon icon={faPlus} />
                    Manage PYP Subjects
                  </Link>
                )}
              </div>
            ) : availableUnitsForGrading.length === 0 ? (
              <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '40px 20px', textAlign: 'center' }}>
                <FontAwesomeIcon icon={faLayerGroup} style={{ fontSize: '24px', color: textSecondary, opacity: 0.5, marginBottom: '12px' }} />
                <h4 style={{ fontSize: '14px', fontWeight: 600, color: textPrimary, margin: '0 0 6px 0' }}>
                  No Units Created in Tab Class ({currentSelectedClassObj?.kelas_nama || 'this class'} — Semester {activeGradingSemester})
                </h4>
                <p style={{ fontSize: '12px', color: textSecondary, margin: '0 0 16px 0', maxWidth: '500px', marginInline: 'auto' }}>
                  Subject strand assessments require at least one Unit of Inquiry in the Class tab for this semester.
                  {canAccessClassAndHomeroom
                    ? ' Create a Unit first to enable per-unit grading.'
                    : ' Hubungi Wali Kelas atau Admin untuk menambahkan Unit pada kelas ini terlebih dahulu.'}
                </p>
                {canAccessClassAndHomeroom && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('poi')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      background: isDark ? '#FFFFFF' : '#18181B',
                      color: isDark ? '#09090B' : '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 600
                    }}
                  >
                    <FontAwesomeIcon icon={faPlus} style={{ fontSize: '11px' }} />
                    Go to Class Tab to Add Units
                  </button>
                )}
              </div>
            ) : currentSubjectStrands.length === 0 ? (
              <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '40px 20px', textAlign: 'center' }}>
                <FontAwesomeIcon icon={faListCheck} style={{ fontSize: '24px', color: textSecondary, opacity: 0.5, marginBottom: '12px' }} />
                <h4 style={{ fontSize: '14px', fontWeight: 600, color: textPrimary, margin: '0 0 6px 0' }}>
                  {totalStrandsForSubject > 0
                    ? `No Semester ${activeGradingSemester} Strands for "${currentSelectedSubjectObj?.name}" in ${currentSelectedClassObj?.kelas_nama || 'this class'}`
                    : `No Strands Assigned for "${currentSelectedSubjectObj?.name}" in ${currentSelectedClassObj?.kelas_nama || 'this class'}`}
                </h4>
                <p style={{ fontSize: '12px', color: textSecondary, margin: '0 0 16px 0', maxWidth: '480px', marginInline: 'auto' }}>
                  {totalStrandsForSubject > 0
                    ? `All ${totalStrandsForSubject} strand(s) for this class are scheduled in Semester ${activeGradingSemester === '1' ? '2' : '1'}.`
                    : <>This class does not have learning strands assigned for this subject yet. Configure strands per class in <strong>/data/pyp-subject</strong>.</>}
                </p>
                {totalStrandsForSubject > 0 ? (
                  <button
                    type="button"
                    onClick={() => setActiveGradingSemester(activeGradingSemester === '1' ? '2' : '1')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '6px',
                      background: isDark ? '#FFFFFF' : '#18181B',
                      color: isDark ? '#09090B' : '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 600,
                      border: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    Switch to Semester {activeGradingSemester === '1' ? '2' : '1'}
                  </button>
                ) : (
                  <Link
                    href="/data/pyp-subject"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '6px',
                      background: isDark ? '#FFFFFF' : '#18181B',
                      color: isDark ? '#09090B' : '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 600,
                      textDecoration: 'none'
                    }}
                  >
                    <FontAwesomeIcon icon={faPlus} style={{ fontSize: '11px' }} />
                    Configure in /data/pyp-subject
                  </Link>
                )}
              </div>
            ) : classStudents.length === 0 ? (
              <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '40px 20px', textAlign: 'center' }}>
                <FontAwesomeIcon icon={faUserGraduate} style={{ fontSize: '24px', color: textSecondary, opacity: 0.5, marginBottom: '12px' }} />
                <h4 style={{ fontSize: '14px', fontWeight: 600, color: textPrimary, margin: '0 0 6px 0' }}>
                  No Students Registered in {currentSelectedClassObj?.kelas_nama || 'this class'}
                </h4>
                <p style={{ fontSize: '12px', color: textSecondary, margin: 0 }}>
                  Assign students to this class in <strong>/data/class</strong> to begin scoring subject strands.
                </p>
              </div>
            ) : (
              /* ── STREAMLINED MATRIX TABLE WITH FREEZE/STICKY COLUMNS ───────── */
              <div 
                style={{ 
                  background: cardBg, 
                  border: `1px solid ${borderColor}`, 
                  borderRadius: '8px', 
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column'
                }}
              >
                {/* Scrollable Matrix Table Container */}
                <div style={{ overflowX: 'auto', maxHeight: '72vh', overflowY: 'auto', position: 'relative' }}>
                  <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '12px' }}>
                    <thead>
                      <tr style={{ background: isDark ? '#18181B' : '#F4F4F5' }}>
                        
                        {/* Sticky Column 1: # Index (Freeze Left: 0) */}
                        <th 
                          style={{ 
                            position: 'sticky', 
                            left: 0, 
                            top: 0, 
                            zIndex: 30, 
                            background: isDark ? '#18181B' : '#F4F4F5', 
                            padding: '10px 12px', 
                            textAlign: 'center', 
                            fontWeight: 700, 
                            color: textPrimary, 
                            width: '44px',
                            minWidth: '44px',
                            verticalAlign: 'top',
                            borderBottom: `2px solid ${borderColor}`,
                            borderRight: `1px solid ${borderColor}`
                          }}
                        >
                          <div style={{ height: '96px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <span style={{ fontSize: '11px', fontWeight: 700, fontFamily: 'monospace' }}>#</span>
                          </div>
                        </th>

                        {/* Sticky Column 2: Student Name (Freeze Left: 44px) */}
                        <th 
                          style={{ 
                            position: 'sticky', 
                            left: '44px', 
                            top: 0, 
                            zIndex: 30, 
                            background: isDark ? '#18181B' : '#F4F4F5', 
                            padding: '10px 14px', 
                            textAlign: 'left', 
                            fontWeight: 700, 
                            color: textPrimary, 
                            minWidth: '200px',
                            maxWidth: '240px',
                            verticalAlign: 'top',
                            borderBottom: `2px solid ${borderColor}`,
                            borderRight: `2px solid ${borderColor}`
                          }}
                        >
                          <div style={{ height: '96px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                            <span style={{ fontSize: '12px', fontWeight: 700 }}>Student Name</span>
                            <span style={{ fontSize: '11px', color: textSecondary, fontWeight: 500, marginTop: '2px', fontFamily: 'monospace' }}>
                              {filteredClassStudents.length} Students
                            </span>
                          </div>
                        </th>

                        {/* Dynamic Strand Columns with Semester Applicability & Batch Fill */}
                        {currentSubjectStrands.map((strand, sIdx) => {
                          const strandScope = String(strand.semester || 'all')

                          return (
                            <th 
                              key={strand.id} 
                              style={{ 
                                position: 'sticky',
                                top: 0,
                                zIndex: 20,
                                background: isDark ? '#18181B' : '#F4F4F5',
                                padding: '10px 12px', 
                                textAlign: 'left', 
                                fontWeight: 700, 
                                color: textPrimary, 
                                minWidth: '210px',
                                maxWidth: '240px',
                                verticalAlign: 'top',
                                borderBottom: `2px solid ${borderColor}`,
                                borderRight: `1px solid ${borderColor}`
                              }}
                            >
                              <div style={{ height: '96px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                                
                                {/* Row 1: Strand Title */}
                                <div 
                                  style={{ 
                                    height: '34px', 
                                    display: 'flex', 
                                    alignItems: 'flex-start', 
                                    justifyContent: 'space-between', 
                                    gap: '6px' 
                                  }}
                                  title={strand.description ? `${strand.name}\n\n${strand.description}` : strand.name}
                                >
                                  <span 
                                    style={{ 
                                      fontSize: '11px', 
                                      fontWeight: 600, 
                                      lineHeight: '1.3',
                                      display: '-webkit-box',
                                      WebkitLineClamp: 2,
                                      WebkitBoxOrient: 'vertical',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      color: textPrimary
                                    }}
                                  >
                                    {strand.name}
                                  </span>
                                  <span style={{ fontSize: '10px', fontFamily: 'monospace', fontWeight: 600, padding: '1px 4px', borderRadius: '3px', background: isDark ? '#27272A' : '#E4E4E7', color: textSecondary, flexShrink: 0 }}>
                                    #{sIdx + 1}
                                  </span>
                                </div>

                                {/* Row 2: Strand Scope */}
                                <div style={{ height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', borderTop: `1px solid ${borderColor}`, paddingTop: '3px' }}>
                                  <span style={{ fontSize: '9px', color: textSecondary, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                    Scope:
                                  </span>
                                  <div style={{ display: 'inline-flex', borderRadius: '4px', border: `1px solid ${borderColor}`, overflow: 'hidden', background: isDark ? '#1F1F23' : '#F7F6F3', padding: '1px', gap: '1px' }}>
                                    <button
                                      type="button"
                                      title="Set strand scope to Semester 1 Only"
                                      onClick={() => handleRequestToggleStrandSemester(strand, '1')}
                                      style={{
                                        border: 'none',
                                        padding: '2px 5px',
                                        fontSize: '9px',
                                        fontWeight: strandScope === '1' ? 700 : 500,
                                        borderRadius: '3px',
                                        cursor: 'pointer',
                                        background: strandScope === '1' ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                                        color: strandScope === '1' ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary,
                                        transition: 'all 0.15s ease'
                                      }}
                                    >
                                      Sem 1
                                    </button>
                                    <button
                                      type="button"
                                      title="Set strand scope to Semester 2 Only"
                                      onClick={() => handleRequestToggleStrandSemester(strand, '2')}
                                      style={{
                                        border: 'none',
                                        padding: '2px 5px',
                                        fontSize: '9px',
                                        fontWeight: strandScope === '2' ? 700 : 500,
                                        borderRadius: '3px',
                                        cursor: 'pointer',
                                        background: strandScope === '2' ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                                        color: strandScope === '2' ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary,
                                        transition: 'all 0.15s ease'
                                      }}
                                    >
                                      Sem 2
                                    </button>
                                    <button
                                      type="button"
                                      title="Set strand scope to Both Semesters"
                                      onClick={() => handleRequestToggleStrandSemester(strand, 'all')}
                                      style={{
                                        border: 'none',
                                        padding: '2px 5px',
                                        fontSize: '9px',
                                        fontWeight: strandScope === 'all' ? 700 : 500,
                                        borderRadius: '3px',
                                        cursor: 'pointer',
                                        background: strandScope === 'all' ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                                        color: strandScope === 'all' ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary,
                                        transition: 'all 0.15s ease'
                                      }}
                                    >
                                      Both
                                    </button>
                                  </div>
                                </div>

                                {/* Row 3: Column Quick Fill for Active Unit (or Average mode) */}
                                {activeGradingUnit === 'avg' ? (
                                  <div style={{ height: '22px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                                    <span style={{ fontSize: '9px', color: isDark ? '#93C5FD' : '#1D4ED8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                      Sem {activeGradingSemester} Final
                                    </span>
                                    <span style={{ fontSize: '9px', color: textSecondary, fontFamily: 'monospace' }}>
                                      Auto / Manual
                                    </span>
                                  </div>
                                ) : (
                                  <div style={{ height: '22px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                                    <span style={{ fontSize: '9px', color: textSecondary, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                      Fill U{activeGradingUnitObj?.unitNumber || 1}:
                                    </span>
                                    <select
                                      defaultValue=""
                                      onChange={(e) => {
                                        if (e.target.value) {
                                          handleBatchSetStrandRatings(strand.id, e.target.value)
                                          e.target.value = ''
                                        }
                                      }}
                                      style={{
                                        ...selectStyle,
                                        padding: '1px 4px',
                                        fontSize: '9px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        height: '20px',
                                        borderRadius: '4px'
                                      }}
                                      title={`Batch fill Semester ${activeGradingSemester} (${activeGradingUnitObj?.title || 'Unit'}) for all students`}
                                    >
                                      <option value="" disabled>Set all...</option>
                                      {STRAND_RATING_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                      ))}
                                    </select>
                                  </div>
                                )}

                              </div>
                            </th>
                          )
                        })}

                        {/* Status Column */}
                        <th 
                          style={{ 
                            position: 'sticky',
                            top: 0,
                            zIndex: 20,
                            background: isDark ? '#18181B' : '#F4F4F5',
                            padding: '10px 12px', 
                            textAlign: 'center', 
                            fontWeight: 700, 
                            color: textPrimary, 
                            width: '84px',
                            minWidth: '84px',
                            verticalAlign: 'top',
                            borderBottom: `2px solid ${borderColor}`
                          }}
                        >
                          <div style={{ height: '96px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 700 }}>Status</span>
                            <span style={{ fontSize: '10px', color: textSecondary, fontWeight: 500, fontFamily: 'monospace' }}>
                              {activeGradingUnit === 'avg' ? `S${activeGradingSemester} Final` : `S${activeGradingSemester} • U${activeGradingUnitObj?.unitNumber || 1}`}
                            </span>
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredClassStudents.map((std, idx) => {
                        const sem = Number(activeGradingSemester) || 1
                        const activeUnitId = activeGradingUnitObj?.id
                        let assessedCount = 0
                        for (const st of currentSubjectStrands) {
                          if (activeGradingUnit === 'avg') {
                            const finalObj = getStudentStrandFinal(std.user_id, st.id)
                            if (finalObj.rating && finalObj.rating !== 'N/A') assessedCount++
                          } else if (activeUnitId) {
                            const r = assessmentsMap[`${std.user_id}_${st.id}_${activeUnitId}`]
                            if (r && r !== 'N/A') assessedCount++
                          }
                        }
                        const isAllAssessed = currentSubjectStrands.length > 0 && assessedCount === currentSubjectStrands.length
                        const rowBg = idx % 2 === 0 ? (isDark ? '#141416' : '#FFFFFF') : (isDark ? '#18181B' : '#FAFAFA')

                        return (
                          <tr key={std.user_id} style={{ background: rowBg }}>
                            
                            {/* Sticky # Cell */}
                            <td 
                              style={{ 
                                position: 'sticky', 
                                left: 0, 
                                zIndex: 10, 
                                background: rowBg, 
                                padding: '8px 12px', 
                                color: textSecondary, 
                                fontFamily: 'monospace', 
                                fontSize: '11px',
                                textAlign: 'center',
                                borderBottom: `1px solid ${borderColor}`,
                                borderRight: `1px solid ${borderColor}`
                              }}
                            >
                              {idx + 1}
                            </td>

                            {/* Sticky Student Name Cell */}
                            <td 
                              style={{ 
                                position: 'sticky', 
                                left: '44px', 
                                zIndex: 10, 
                                background: rowBg, 
                                padding: '8px 14px', 
                                fontWeight: 600, 
                                color: textPrimary,
                                minWidth: '200px',
                                maxWidth: '240px',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                borderBottom: `1px solid ${borderColor}`,
                                borderRight: `2px solid ${borderColor}`
                              }}
                            >
                              {std.user_nama_depan} {std.user_nama_belakang}
                            </td>

                            {/* Strand Evaluation Cells (Per-Unit Editor or Semester Final Auto/Manual Editor) */}
                            {currentSubjectStrands.map(strand => {
                              const finalInfo = activeGradingUnit === 'avg' ? getStudentStrandFinal(std.user_id, strand.id) : null
                              const activeRating = activeGradingUnit === 'avg'
                                ? finalInfo.rating
                                : ((activeUnitId && assessmentsMap[`${std.user_id}_${strand.id}_${activeUnitId}`]) || 'N/A')

                              let cellBg = isDark ? '#18181B' : '#FFFFFF'
                              let cellColor = textSecondary
                              let cellBorder = borderColor
                              if (activeRating === 'Beginning') {
                                cellBg = isDark ? 'rgba(245, 158, 11, 0.15)' : '#FBF3DB'
                                cellColor = isDark ? '#FBBF24' : '#956400'
                                cellBorder = isDark ? 'rgba(245, 158, 11, 0.3)' : '#F5E6B8'
                              } else if (activeRating === 'Developing') {
                                cellBg = isDark ? 'rgba(59, 130, 246, 0.15)' : '#E1F3FE'
                                cellColor = isDark ? '#93C5FD' : '#1F6C9F'
                                cellBorder = isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE'
                              } else if (activeRating === 'Achieving') {
                                cellBg = isDark ? 'rgba(52, 211, 153, 0.15)' : '#EDF3EC'
                                cellColor = isDark ? '#34D399' : '#346538'
                                cellBorder = isDark ? 'rgba(52, 211, 153, 0.3)' : '#D1E7DD'
                              } else if (activeRating === 'Exceeding') {
                                cellBg = isDark ? 'rgba(168, 85, 247, 0.15)' : '#EDE9FE'
                                cellColor = isDark ? '#C084FC' : '#6D28D9'
                                cellBorder = isDark ? 'rgba(168, 85, 247, 0.3)' : '#DDD6FE'
                              } else if (activeRating === PYP_NOT_GRADED) {
                                cellBg = isDark ? 'rgba(148, 163, 184, 0.14)' : '#F1F5F9'
                                cellColor = isDark ? '#CBD5E1' : '#475569'
                                cellBorder = isDark ? '#475569' : '#CBD5E1'
                              }

                              return (
                                <td 
                                  key={strand.id} 
                                  style={{ 
                                    padding: '6px 8px',
                                    borderBottom: `1px solid ${borderColor}`,
                                    borderRight: `1px solid ${borderColor}`,
                                    verticalAlign: activeGradingUnit === 'avg' ? 'top' : 'middle'
                                  }}
                                >
                                  {activeGradingUnit === 'avg' ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        <select
                                          value={finalInfo.rating}
                                          onChange={(e) => handleFinalStrandRatingChange(std.user_id, strand.id, e.target.value)}
                                          style={{
                                            ...selectStyle,
                                            width: '100%',
                                            padding: '5px 8px',
                                            fontSize: '11px',
                                            fontWeight: 600,
                                            cursor: 'pointer',
                                            background: cellBg,
                                            color: cellColor,
                                            border: `1px solid ${finalInfo.isManualOverride ? (isDark ? '#F59E0B' : '#D97706') : cellBorder}`,
                                            borderRadius: '4px'
                                          }}
                                        >
                                          {STRAND_RATING_OPTIONS.map(opt => (
                                            <option key={opt.value} value={opt.value}>
                                              {opt.label}
                                            </option>
                                          ))}
                                        </select>
                                        {savingFinalAssessKey === `${std.user_id}_${strand.id}` && (
                                          <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '10px', color: isDark ? '#93C5FD' : '#2563EB', flexShrink: 0 }} />
                                        )}
                                      </div>

                                      {finalInfo.isManualOverride ? (
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', flexWrap: 'wrap' }}>
                                          <span
                                            style={{
                                              fontSize: '9.5px',
                                              fontWeight: 600,
                                              color: isDark ? '#FCD34D' : '#B45309',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: '4px'
                                            }}
                                          >
                                            <span
                                              style={{
                                                padding: '0 4px',
                                                borderRadius: '3px',
                                                background: isDark ? 'rgba(245, 158, 11, 0.2)' : '#FEF3C7',
                                                border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A'}`
                                              }}
                                            >
                                              Manual
                                            </span>
                                            <span style={{ color: textSecondary, fontWeight: 500 }}>
                                              Auto: {finalInfo.autoRating}
                                              {finalInfo.overrideByName ? ` • ${finalInfo.overrideByName}` : ''}
                                            </span>
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => handleResetFinalStrandRatingToAuto(std.user_id, strand.id)}
                                            style={{
                                              background: 'transparent',
                                              border: 'none',
                                              padding: 0,
                                              fontSize: '9.5px',
                                              fontWeight: 600,
                                              color: isDark ? '#93C5FD' : '#2563EB',
                                              cursor: 'pointer',
                                              textDecoration: 'underline'
                                            }}
                                            title={`Reset back to automatic average (${finalInfo.autoRating})`}
                                          >
                                            Reset
                                          </button>
                                        </div>
                                      ) : (
                                        <div style={{ fontSize: '9.5px', color: textSecondary, lineHeight: 1.2, fontFamily: 'monospace' }}>
                                          {finalInfo.rating === PYP_NOT_GRADED
                                            ? 'Auto • Not Graded'
                                            : finalInfo.count > 0
                                              ? `Auto • ${finalInfo.averageScore.toFixed(2)} (${finalInfo.count}u)`
                                              : 'Auto (no unit grades)'}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <select
                                      value={activeRating}
                                      onChange={(e) => handleRatingChange(std.user_id, strand.id, e.target.value)}
                                      style={{
                                        ...selectStyle,
                                        width: '100%',
                                        padding: '5px 8px',
                                        fontSize: '11px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        background: cellBg,
                                        color: cellColor,
                                        border: `1px solid ${cellBorder}`,
                                        borderRadius: '4px'
                                      }}
                                    >
                                      {STRAND_RATING_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </td>
                              )
                            })}

                            {/* Status Cell */}
                            <td 
                              style={{ 
                                padding: '8px 12px', 
                                textAlign: 'center',
                                borderBottom: `1px solid ${borderColor}`,
                                verticalAlign: 'middle'
                              }}
                            >
                              <span 
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 600,
                                  textTransform: 'uppercase',
                                  letterSpacing: '0.04em',
                                  padding: '2px 8px',
                                  borderRadius: '9999px',
                                  display: 'inline-block',
                                  background: isAllAssessed 
                                    ? (isDark ? 'rgba(52, 211, 153, 0.15)' : '#EDF3EC') 
                                    : (isDark ? 'rgba(255,255,255,0.06)' : '#F4F4F5'),
                                  color: isAllAssessed 
                                    ? (isDark ? '#34D399' : '#346538') 
                                    : textSecondary,
                                  border: `1px solid ${
                                    isAllAssessed 
                                      ? (isDark ? 'rgba(52, 211, 153, 0.3)' : '#D1E7DD') 
                                      : borderColor
                                  }`
                                }}
                              >
                                {isAllAssessed ? 'Complete' : `${assessedCount}/${currentSubjectStrands.length}`}
                              </span>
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

        {/* ------------------------------------------------------------- */}
        {/* TAB 4: DAILY ATTENDANCE (PYP) */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'daily_attendance' && canAccessClassAndHomeroom && (
          <PypDailyAttendanceTab
            isDark={isDark}
            colors={{ pageBg, cardBg, borderColor, textPrimary, textSecondary }}
            pypClasses={pypClasses}
            selectedClassId={selectedClassId}
            onSelectClass={setSelectedClassId}
            selectedYear={selectedYear}
            currentUid={currentUid}
            onShowNotif={(payload) => setNotif({ isOpen: true, ...payload })}
          />
        )}

        {/* ------------------------------------------------------------- */}
        {/* TAB 5: HOMEROOM TEACHER COMMENTS & ATTENDANCE */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'homeroom_comment' && canAccessClassAndHomeroom && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            
            {/* Main Container */}
            <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '24px' }}>
              
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
                <div>
                  <h3 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 4px 0', color: textPrimary, letterSpacing: '-0.01em', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <FontAwesomeIcon icon={faHouseUser} style={{ color: textSecondary, fontSize: '14px' }} />
                    PYP Homeroom Teacher Comments &amp; Attendance
                  </h3>
                  <p style={{ fontSize: '13px', color: textSecondary, margin: 0 }}>
                    Write semester homeroom reflection comments and record student attendance summary for official report cards.
                  </p>
                </div>

                {/* Save All Homeroom Comments Button */}
                <Button
                  onClick={handleSaveAllHomeroomComments}
                  disabled={savingAllHomeroomComments || classStudents.length === 0}
                  style={{
                    background: isDark ? '#FFFFFF' : '#18181B',
                    color: isDark ? '#09090B' : '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '12px',
                    padding: '8px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    cursor: savingAllHomeroomComments ? 'not-allowed' : 'pointer',
                    opacity: savingAllHomeroomComments ? 0.7 : 1,
                    transition: 'all 0.15s ease'
                  }}
                >
                  <FontAwesomeIcon icon={savingAllHomeroomComments ? faSpinner : faSave} spin={savingAllHomeroomComments} style={{ fontSize: '12px' }} />
                  <span>{savingAllHomeroomComments ? 'Saving All...' : `Save All Semester ${activeGradingSemester} Homeroom Comments`}</span>
                </Button>
              </div>

              {/* Toolbar Filters (Class, Grading Period, Search Student) */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', paddingTop: '16px', borderTop: `1px solid ${borderColor}` }}>
                
                {/* 1. Class Selector */}
                <div>
                  <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
                    1. PYP Class ({pypClasses.length})
                  </Label>
                  <select
                    value={selectedClassId || ''}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    style={{ ...selectStyle, width: '100%', padding: '8px 12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    {pypClasses.length === 0 ? (
                      <option value="">No PYP classes available</option>
                    ) : (
                      pypClasses.map(cls => (
                        <option key={cls.kelas_id} value={cls.kelas_id.toString()}>
                          {cls.kelas_nama}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* 2. Active Grading Period Switcher */}
                <div>
                  <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
                    2. Grading Period *
                  </Label>
                  <div style={{ display: 'flex', borderRadius: '6px', border: `1px solid ${borderColor}`, background: isDark ? '#1F1F23' : '#F7F6F3', padding: '2px', gap: '2px' }}>
                    <button
                      type="button"
                      onClick={() => setActiveGradingSemester('1')}
                      style={{
                        flex: 1,
                        padding: '6px 10px',
                        fontSize: '11px',
                        fontWeight: activeGradingSemester === '1' ? 700 : 500,
                        borderRadius: '4px',
                        border: 'none',
                        cursor: 'pointer',
                        background: activeGradingSemester === '1' ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                        color: activeGradingSemester === '1' ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary,
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px'
                      }}
                    >
                      <span>Semester 1</span>
                      {activeGradingSemester === '1' && <FontAwesomeIcon icon={faCheck} style={{ fontSize: '9px' }} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveGradingSemester('2')}
                      style={{
                        flex: 1,
                        padding: '6px 10px',
                        fontSize: '11px',
                        fontWeight: activeGradingSemester === '2' ? 700 : 500,
                        borderRadius: '4px',
                        border: 'none',
                        cursor: 'pointer',
                        background: activeGradingSemester === '2' ? (isDark ? '#FFFFFF' : '#18181B') : 'transparent',
                        color: activeGradingSemester === '2' ? (isDark ? '#09090B' : '#FFFFFF') : textSecondary,
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px'
                      }}
                    >
                      <span>Semester 2</span>
                      {activeGradingSemester === '2' && <FontAwesomeIcon icon={faCheck} style={{ fontSize: '9px' }} />}
                    </button>
                  </div>
                </div>

                {/* 3. Search Student in Class */}
                <div>
                  <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
                    3. Search Student ({filteredClassStudents.length}/{classStudents.length})
                  </Label>
                  <div style={{ position: 'relative' }}>
                    <FontAwesomeIcon
                      icon={faSearch}
                      style={{
                        position: 'absolute',
                        left: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: textSecondary,
                        fontSize: '12px',
                        pointerEvents: 'none'
                      }}
                    />
                    <Input
                      type="text"
                      placeholder="Search by student name..."
                      value={studentSearchQuery}
                      onChange={(e) => setStudentSearchQuery(e.target.value)}
                      style={{
                        ...inputStyle,
                        width: '100%',
                        paddingLeft: '30px',
                        paddingRight: studentSearchQuery ? '28px' : '10px',
                        fontSize: '12px',
                        height: '35px'
                      }}
                    />
                    {studentSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setStudentSearchQuery('')}
                        style={{
                          position: 'absolute',
                          right: '8px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          border: 'none',
                          background: 'none',
                          cursor: 'pointer',
                          color: textSecondary,
                          padding: '4px'
                        }}
                      >
                        <FontAwesomeIcon icon={faTimes} style={{ fontSize: '11px' }} />
                      </button>
                    )}
                  </div>
                </div>

              </div>
            </div>

            {/* Students Homeroom Comments & Attendance List */}
            {loadingHomeroomComments ? (
              <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '40px 20px', textAlign: 'center' }}>
                <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '24px', color: textSecondary, marginBottom: '12px' }} />
                <p style={{ margin: 0, fontSize: '13px', color: textSecondary }}>
                  Loading homeroom comments &amp; attendance records...
                </p>
              </div>
            ) : filteredClassStudents.length === 0 ? (
              <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '40px 20px', textAlign: 'center' }}>
                <FontAwesomeIcon icon={faInbox} style={{ fontSize: '20px', color: textSecondary, marginBottom: '8px' }} />
                <p style={{ margin: 0, fontSize: '13px', fontWeight: 600, color: textPrimary }}>
                  No students found in {currentSelectedClassObj?.kelas_nama || 'this class'}.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {filteredClassStudents.map((std, idx) => {
                  const studentName = `${std.user_nama_depan || ''} ${std.user_nama_belakang || ''}`.trim() || 'Student'
                  const currentData = homeroomCommentsMap[std.user_id] || { comment_text: '', absent: 0, present: 0, late: 0, excused: 0, saved: true }
                  const isSaving = savingHomeroomStudentId === std.user_id
                  const isDirty = currentData.saved === false
                  const charCount = (currentData.comment_text || '').length
                  const wordCount = (currentData.comment_text || '').trim() ? (currentData.comment_text || '').trim().split(/\s+/).length : 0

                  return (
                    <div
                      key={std.user_id}
                      style={{
                        background: cardBg,
                        border: `1px solid ${isDirty ? (isDark ? '#FBBF24' : '#EAB308') : borderColor}`,
                        borderRadius: '8px',
                        padding: '18px 20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {/* Student Header */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '4px',
                            background: isDark ? 'rgba(255,255,255,0.06)' : '#F4F4F5',
                            color: textPrimary,
                            border: `1px solid ${borderColor}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '12px',
                            fontWeight: 700,
                            fontFamily: 'monospace'
                          }}>
                            {(std.user_nama_depan?.[0] || 'S').toUpperCase()}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, fontFamily: 'monospace' }}>
                              #{idx + 1}
                            </span>
                            <span style={{ fontSize: '14px', fontWeight: 600, color: textPrimary }}>
                              {studentName}
                            </span>
                          </div>
                        </div>

                        {/* Status Badges & Individual Save Button */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {isDirty ? (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 600,
                              background: isDark ? 'rgba(245, 158, 11, 0.15)' : '#FEF3C7',
                              color: isDark ? '#FBBF24' : '#B45309',
                              border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A'}`
                            }}>
                              Unsaved
                            </span>
                          ) : (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 600,
                              background: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ECFDF5',
                              color: isDark ? '#34D399' : '#047857',
                              border: `1px solid ${isDark ? 'rgba(16, 185, 129, 0.3)' : '#A7F3D0'}`
                            }}>
                              <FontAwesomeIcon icon={faCheck} style={{ fontSize: '9px' }} />
                              Saved
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => handleSaveHomeroomComment(std.user_id)}
                            disabled={isSaving}
                            style={{
                              background: isDark ? '#27272A' : '#F4F4F5',
                              border: `1px solid ${borderColor}`,
                              color: textPrimary,
                              borderRadius: '4px',
                              padding: '4px 10px',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: isSaving ? 'not-allowed' : 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px'
                            }}
                          >
                            <FontAwesomeIcon icon={isSaving ? faSpinner : faSave} spin={isSaving} style={{ fontSize: '10px' }} />
                            <span>{isSaving ? 'Saving...' : 'Save'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Homeroom Comment Textarea (English — IB Report Card & Conversion Report) */}
                      <div>
                        <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
                          Homeroom Comment (English, Semester {activeGradingSemester}) — Used for IB Report Card &amp; Conversion Report
                        </Label>
                        <textarea
                          rows={8}
                          value={currentData.comment_text || ''}
                          onChange={(e) => handleHomeroomFieldChange(std.user_id, 'comment_text', e.target.value)}
                          placeholder={`Write Semester ${activeGradingSemester} homeroom teacher comment in English for ${studentName}...`}
                          style={{
                            ...inputStyle,
                            width: '100%',
                            padding: '12px 14px',
                            fontSize: '13px',
                            lineHeight: 1.65,
                            resize: 'vertical',
                            minHeight: '190px',
                            maxHeight: '560px',
                            fieldSizing: 'content',
                            overflowY: 'auto',
                            fontFamily: 'inherit',
                            background: isDark ? '#18181B' : '#FFFFFF',
                            borderRadius: '6px'
                          }}
                        />
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px', fontSize: '11px', color: textSecondary, fontFamily: 'monospace' }}>
                          <span>{wordCount} words • {charCount} chars</span>
                        </div>
                      </div>

                      {/* Attendance Summary Grid */}
                      <div style={{
                        background: isDark ? 'rgba(255, 255, 255, 0.02)' : '#F9FAFB',
                        border: `1px solid ${borderColor}`,
                        borderRadius: '6px',
                        padding: '12px 14px'
                      }}>
                        <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: textSecondary, marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <FontAwesomeIcon icon={faClock} style={{ fontSize: '11px' }} />
                            Attendance Summary (Semester {activeGradingSemester})
                          </span>
                          {currentData.attendanceAuto ? (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              textTransform: 'none',
                              letterSpacing: 'normal',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ECFDF5',
                              color: isDark ? '#34D399' : '#047857',
                              border: `1px solid ${isDark ? 'rgba(16, 185, 129, 0.3)' : '#A7F3D0'}`
                            }}>
                              Auto-calculated from Daily Attendance
                            </span>
                          ) : !isPypAutoAttendanceEnabled(selectedYear, activeGradingSemester) ? (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 500,
                              textTransform: 'none',
                              letterSpacing: 'normal',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: isDark ? 'rgba(255, 255, 255, 0.05)' : '#F4F4F5',
                              color: textSecondary,
                              border: `1px solid ${borderColor}`
                            }}>
                              Manual Input (Auto-sync starts Semester 2)
                            </span>
                          ) : (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 500,
                              textTransform: 'none',
                              letterSpacing: 'normal',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: isDark ? 'rgba(255, 255, 255, 0.05)' : '#F4F4F5',
                              color: textSecondary,
                              border: `1px solid ${borderColor}`
                            }}>
                              Manual Fallback (No Daily Attendance yet)
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '10px' }}>
                          {[
                            { key: 'absent', label: 'Absent (Alpha)', dot: '#EF4444', lightText: '#DC2626', darkText: '#F87171' },
                            { key: 'present', label: 'Present (Hadir)', dot: '#22C55E', lightText: '#16A34A', darkText: '#4ADE80' },
                            { key: 'late', label: 'Late (Terlambat)', dot: '#EAB308', lightText: '#CA8A04', darkText: '#FACC15' },
                            { key: 'excused', label: 'Excused (Izin)', dot: '#4F46E5', lightText: '#4F46E5', darkText: '#818CF8' }
                          ].map((attField) => (
                            <div key={attField.key}>
                              <label style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                color: isDark ? attField.darkText : attField.lightText,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                marginBottom: '4px'
                              }}>
                                <span style={{ width: '8px', height: '8px', borderRadius: '9999px', background: attField.dot, display: 'inline-block', flexShrink: 0 }} />
                                {attField.label}
                              </label>
                              <input
                                type="number"
                                min="0"
                                readOnly={Boolean(currentData.attendanceAuto)}
                                value={currentData[attField.key] ?? 0}
                                onChange={(e) => {
                                  if (!currentData.attendanceAuto) {
                                    handleHomeroomFieldChange(std.user_id, attField.key, parseInt(e.target.value, 10) || 0)
                                  }
                                }}
                                style={{
                                  ...inputStyle,
                                  width: '100%',
                                  padding: '6px 8px',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  textAlign: 'center',
                                  background: currentData.attendanceAuto
                                    ? (isDark ? '#1F1F23' : '#F4F4F5')
                                    : (isDark ? '#18181B' : '#FFFFFF'),
                                  opacity: currentData.attendanceAuto ? 0.85 : 1,
                                  cursor: currentData.attendanceAuto ? 'default' : 'text'
                                }}
                              />
                            </div>
                          ))}
                        </div>
                      </div>

                    </div>
                  )
                })}
              </div>
            )}

          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* TAB 5: GRADE & REPORT COMPLETENESS RECAP */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'recap' && canAccessRecap && (
          <PypCompletenessRecap
            isDark={isDark}
            colors={{ pageBg, cardBg, borderColor, textPrimary, textSecondary }}
            selectedYearId={selectedYearId}
            selectedYearName={selectedYear}
            accessibleClasses={recapAccessibleClasses}
            isAdminOrPrincipal={isAdminOrPrincipal}
            currentUid={currentUid}
            masterPypSubjects={masterPypSubjects}
            masterPypSubjectClasses={masterPypSubjectClasses}
            masterPypStrands={masterPypStrands}
            masterPypStrandClasses={masterPypStrandClasses}
            allPypUnits={pypUnitsList}
            atlsList={atlsList}
            atlPivots={atlPivots}
            initialSemester={activeGradingSemester}
            onJumpToSubject={(kelasId, subjectId, sem) => {
              setActiveGradingSemester(String(sem || '1'))
              setSelectedClassId(String(kelasId))
              setSubjectTabSubjectId(String(subjectId))
              setActiveTab('subject')
            }}
            onJumpToHomeroom={(kelasId, sem) => {
              setActiveGradingSemester(String(sem || '1'))
              setSelectedClassId(String(kelasId))
              setActiveTab('homeroom_comment')
            }}
          />
        )}

      {/* ------------------------------------------------------------- */}
      {/* 4-STEP WIZARD MODAL: CREATE UNIT FOR PYP CLASS */}
      {/* ------------------------------------------------------------- */}
      {showClassUnitModal && (
        <Modal
          isOpen={showClassUnitModal}
          onClose={() => setShowClassUnitModal(false)}
          disableBackdropClose={true}
          title={editingUnit ? `Edit Unit: ${editingUnit.title}` : `Create Unit for ${currentSelectedClassObj?.kelas_nama || 'PYP Class'}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            
            {/* Interactive Step Progress Tabs */}
            <div style={{ display: 'flex', gap: '8px', borderBottom: `1px solid ${borderColor}`, paddingBottom: '8px' }}>
              {[
                { step: 1, label: '1. Unit Basics' },
                { step: 2, label: `2. Lines of Inquiry (${selectedLoiIds.length})` },
                { step: 3, label: `3. Key Concepts (${selectedKcIds.length})` },
                { step: 4, label: `4. ATL Skills (${selectedAtlIds.length})` }
              ].map(tab => {
                const isActive = wizardStep === tab.step
                return (
                  <button
                    key={tab.step}
                    type="button"
                    onClick={() => setWizardStep(tab.step)}
                    style={{
                      flex: 1,
                      background: 'none',
                      border: 'none',
                      borderBottom: isActive ? `2px solid ${textPrimary}` : '2px solid transparent',
                      paddingBottom: '8px',
                      fontSize: '12px',
                      fontWeight: isActive ? 700 : 500,
                      color: isActive ? textPrimary : textSecondary,
                      cursor: 'pointer',
                      textAlign: 'center',
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={e => {
                      if (!isActive) e.currentTarget.style.color = textPrimary
                    }}
                    onMouseLeave={e => {
                      if (!isActive) e.currentTarget.style.color = textSecondary
                    }}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>

            {/* STEP 1: UNIT BASICS */}
            {wizardStep === 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                    Unit Title *
                  </Label>
                  <Input
                    type="text"
                    required
                    placeholder="e.g. How We Express Identity Through Art"
                    value={unitFormData.title}
                    onChange={e => setUnitFormData({ ...unitFormData, title: e.target.value })}
                    style={inputStyle}
                  />
                </div>

                <div>
                  <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                    Central Idea *
                  </Label>

                  {selectedCiObj ? (
                    <div style={{ background: isDark ? '#27272A' : '#F4F4F5', border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 600, color: isDark ? '#60A5FA' : '#1F6C9F', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                          Selected Central Idea
                        </div>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: textPrimary, lineHeight: 1.4 }}>
                          &ldquo;{selectedCiObj.name}&rdquo;
                        </div>
                      </div>
                      <Button
                        type="button"
                        onClick={() => {
                          setSelectedCiObj(null)
                          setUnitFormData(prev => ({ ...prev, centralIdea: '' }))
                          setSearchCiQuery('')
                          setShowCiSuggestions(true)
                        }}
                        style={{ background: cardBg, border: `1px solid ${borderColor}`, color: textPrimary, fontSize: '12px', padding: '6px 12px', whiteSpace: 'nowrap' }}
                      >
                        Change
                      </Button>
                    </div>
                  ) : (
                    <div style={{ position: 'relative' }}>
                      <Input
                        type="text"
                        placeholder="Search Central Idea (A-Z)..."
                        value={searchCiQuery}
                        onFocus={() => setShowCiSuggestions(true)}
                        onBlur={() => setTimeout(() => setShowCiSuggestions(false), 200)}
                        onChange={e => {
                          setSearchCiQuery(e.target.value)
                          setShowCiSuggestions(true)
                        }}
                        style={inputStyle}
                      />

                      {/* Searchable Autocomplete Suggestions Popup (Sorted A-Z) */}
                      {showCiSuggestions && filteredCiSuggestions.length > 0 && (
                        <div
                          style={{
                            position: 'absolute',
                            top: '100%',
                            left: 0,
                            right: 0,
                            zIndex: 50,
                            marginTop: '4px',
                            maxHeight: '220px',
                            overflowY: 'auto',
                            background: cardBg,
                            border: `1px solid ${borderColor}`,
                            borderRadius: '8px',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                            padding: '4px'
                          }}
                        >
                          <div style={{ padding: '6px 10px', fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: `1px solid ${borderColor}` }}>
                            Central Ideas A-Z ({filteredCiSuggestions.length})
                          </div>
                          {filteredCiSuggestions.map((ci) => (
                            <div
                              key={ci.id}
                              onMouseDown={(e) => {
                                e.preventDefault()
                                setSelectedCiObj(ci)
                                setUnitFormData(prev => ({ ...prev, centralIdea: ci.name }))
                                setShowCiSuggestions(false)
                              }}
                              style={{
                                padding: '10px 12px',
                                fontSize: '12px',
                                color: textPrimary,
                                cursor: 'pointer',
                                borderRadius: '6px',
                                transition: 'background 0.1s ease',
                                lineHeight: 1.4,
                                borderBottom: `1px solid ${borderColor}`
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.background = isDark ? '#27272A' : '#F4F4F5'
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.background = 'transparent'
                              }}
                            >
                              {ci.name}
                            </div>
                          ))}
                        </div>
                      )}

                      {showCiSuggestions && filteredCiSuggestions.length === 0 && (
                        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, marginTop: '4px', background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '12px', textAlign: 'center', fontSize: '12px', color: textSecondary }}>
                          No matching Central Idea for &ldquo;{searchCiQuery}&rdquo;.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '12px' }}>
                  <div>
                    <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                      Transdisciplinary Theme
                    </Label>
                    <select
                      value={unitFormData.theme}
                      onChange={e => setUnitFormData({ ...unitFormData, theme: e.target.value })}
                      style={{ ...selectStyle, width: '100%' }}
                    >
                      {TRANSDISCIPLINARY_THEMES.map(th => (
                        <option key={th} value={th}>{th}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                      Semester *
                    </Label>
                    <select
                      value={unitFormData.semester || '1'}
                      onChange={e => setUnitFormData({ ...unitFormData, semester: e.target.value })}
                      style={{ ...selectStyle, width: '100%' }}
                    >
                      <option value="1">Semester 1</option>
                      <option value="2">Semester 2</option>
                    </select>
                  </div>

                  <div>
                    <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                      Duration (Weeks)
                    </Label>
                    <Input
                      type="number"
                      min="1"
                      max="12"
                      value={unitFormData.duration}
                      onChange={e => setUnitFormData({ ...unitFormData, duration: e.target.value })}
                      style={inputStyle}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: LINES OF INQUIRY (Multi-Select Autocomplete A-Z) */}
            {wizardStep === 2 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingBottom: '20px' }}>
                <Label style={{ fontSize: '12px', fontWeight: 600, color: textPrimary }}>
                  Lines of Inquiry * <span style={{ fontSize: '11px', fontWeight: 400, color: textSecondary }}>({selectedLoiObjs.length} Selected)</span>
                </Label>

                {/* Selected LOI Badges / Chips Container */}
                {selectedLoiObjs.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', background: isDark ? '#27272A' : '#F4F4F5', border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '10px 12px' }}>
                    {selectedLoiObjs.map(loi => (
                      <div
                        key={loi.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          background: cardBg,
                          border: `1px solid ${borderColor}`,
                          borderRadius: '6px',
                          padding: '6px 10px',
                          fontSize: '12px',
                          color: textPrimary,
                          lineHeight: 1.4
                        }}
                      >
                        <span>{loi.name}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLoiObjs(prev => prev.filter(item => item.id !== loi.id))
                            setSelectedLoiIds(prev => prev.filter(id => id !== loi.id))
                          }}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: textSecondary,
                            cursor: 'pointer',
                            padding: '0 2px',
                            fontSize: '12px',
                            lineHeight: 1
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Search Box Input */}
                <div style={{ position: 'relative' }}>
                  <Input
                    type="text"
                    placeholder="Search Lines of Inquiry (A-Z)..."
                    value={searchLoiQuery}
                    onFocus={() => setShowLoiSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowLoiSuggestions(false), 200)}
                    onChange={e => {
                      setSearchLoiQuery(e.target.value)
                      setShowLoiSuggestions(true)
                    }}
                    style={inputStyle}
                  />

                  {/* Multi-Select Autocomplete Suggestions Popup */}
                  {showLoiSuggestions && filteredLoiSuggestions.length > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        zIndex: 50,
                        marginTop: '4px',
                        maxHeight: '160px',
                        overflowY: 'auto',
                        background: cardBg,
                        border: `1px solid ${borderColor}`,
                        borderRadius: '8px',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                        padding: '4px'
                      }}
                    >
                      <div style={{ padding: '6px 10px', fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: `1px solid ${borderColor}` }}>
                        Lines of Inquiry A-Z ({filteredLoiSuggestions.length})
                      </div>
                      {filteredLoiSuggestions.map((loi) => {
                        const isAlreadySelected = selectedLoiObjs.some(item => item.id === loi.id)
                        return (
                          <div
                            key={loi.id}
                            onMouseDown={(e) => {
                              e.preventDefault()
                              if (isAlreadySelected) {
                                setSelectedLoiObjs(prev => prev.filter(item => item.id !== loi.id))
                                setSelectedLoiIds(prev => prev.filter(id => id !== loi.id))
                              } else {
                                setSelectedLoiObjs(prev => [...prev, loi])
                                setSelectedLoiIds(prev => [...prev, loi.id])
                              }
                              // Auto-close popup and clear query so Next button is unblocked
                              setSearchLoiQuery('')
                              setShowLoiSuggestions(false)
                            }}
                            style={{
                              padding: '10px 12px',
                              fontSize: '12px',
                              color: isAlreadySelected ? (isDark ? '#60A5FA' : '#1F6C9F') : textPrimary,
                              fontWeight: isAlreadySelected ? 600 : 400,
                              cursor: 'pointer',
                              borderRadius: '6px',
                              transition: 'background 0.1s ease',
                              lineHeight: 1.4,
                              borderBottom: `1px solid ${borderColor}`,
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '8px',
                              background: isAlreadySelected ? (isDark ? 'rgba(59, 130, 246, 0.1)' : '#E1F3FE') : 'transparent'
                            }}
                            onMouseEnter={(e) => {
                              if (!isAlreadySelected) e.currentTarget.style.background = isDark ? '#27272A' : '#F4F4F5'
                            }}
                            onMouseLeave={(e) => {
                              if (!isAlreadySelected) e.currentTarget.style.background = 'transparent'
                            }}
                          >
                            <span>{loi.name}</span>
                            {isAlreadySelected && (
                              <span style={{ fontSize: '11px', fontWeight: 700, color: isDark ? '#60A5FA' : '#1F6C9F' }}>
                                ✓ Added
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {showLoiSuggestions && filteredLoiSuggestions.length === 0 && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, marginTop: '4px', background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '12px', textAlign: 'center', fontSize: '12px', color: textSecondary }}>
                      No matching Line of Inquiry for &ldquo;{searchLoiQuery}&rdquo;.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 3: KEY CONCEPTS */}
            {wizardStep === 3 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <p style={{ fontSize: '13px', color: textSecondary, margin: 0 }}>
                  Select the Key Concepts for this Unit.
                </p>

                {kcList.length === 0 ? (
                  <div style={{ border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '24px', textAlign: 'center', color: textSecondary, fontSize: '13px' }}>
                    No Key Concepts found. You can add Key Concepts in Tab 1 (Master Templates).
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px', maxHeight: '340px', overflowY: 'auto' }}>
                    {kcList.map(kc => {
                      const isChecked = selectedKcIds.includes(kc.id)
                      return (
                        <label
                          key={kc.id}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '4px',
                            background: isChecked ? (isDark ? 'rgba(59, 130, 246, 0.12)' : '#E1F3FE') : cardBg,
                            border: `1px solid ${isChecked ? (isDark ? '#60A5FA' : '#1F6C9F') : borderColor}`,
                            borderRadius: '8px',
                            padding: '12px 14px',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleKcSelection(kc.id)}
                            />
                            {isUploadedImage(kc.image_url || kc.icon) && (
                              <div style={{ width: '24px', height: '24px', borderRadius: '4px', background: isDark ? '#18181B' : '#FFFFFF', border: `1px solid ${borderColor}`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: '1px', flexShrink: 0 }}>
                                <img 
                                  src={kc.image_url || kc.icon} 
                                  alt={kc.key} 
                                  style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                                />
                              </div>
                            )}
                            <span style={{ fontSize: '13px', fontWeight: 700, color: isChecked ? (isDark ? '#60A5FA' : '#1F6C9F') : textPrimary }}>
                              {kc.key}
                            </span>
                          </div>

                          {kc.question && (
                            <div style={{ fontSize: '12px', fontWeight: 600, color: textPrimary, marginLeft: '24px', lineHeight: 1.3 }}>
                              &ldquo;{kc.question}&rdquo;
                            </div>
                          )}

                          {kc.definition && (
                            <div style={{ fontSize: '11px', color: textSecondary, marginLeft: '24px', lineHeight: 1.4, marginTop: '2px' }}>
                              {kc.definition}
                            </div>
                          )}
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* STEP 4: ATL SKILLS & NOTES */}
            {wizardStep === 4 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <p style={{ fontSize: '13px', color: textSecondary, margin: 0 }}>
                  Select ATL Skills and add notes.
                </p>

                {atlsList.length === 0 ? (
                  <div style={{ border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '24px', textAlign: 'center', color: textSecondary, fontSize: '13px' }}>
                    No ATL Skills found. You can add ATL Skills in Tab 1 (Master Templates).
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '300px', overflowY: 'auto', paddingRight: '4px' }}>
                    {atlsList.map(atl => {
                      const isChecked = selectedAtlIds.includes(atl.id)
                      return (
                        <div
                          key={atl.id}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            background: isChecked ? (isDark ? '#27272A' : '#F4F4F5') : cardBg,
                            border: `1px solid ${isChecked ? textPrimary : borderColor}`,
                            borderRadius: '6px',
                            padding: '12px'
                          }}
                        >
                          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleAtlSelection(atl.id)}
                            />
                            {isUploadedImage(atl.image_url || atl.icon) && (
                              <div style={{ width: '28px', height: '28px', borderRadius: '6px', background: isDark ? '#18181B' : '#FFFFFF', border: `1px solid ${borderColor}`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0, padding: '2px' }}>
                                <img 
                                  src={atl.image_url || atl.icon} 
                                  alt={atl.name} 
                                  style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                                />
                              </div>
                            )}
                            <span style={{ fontSize: '13px', fontWeight: 600, color: textPrimary }}>
                              {atl.name}
                            </span>
                          </label>

                          {isChecked && (
                            <div style={{ marginTop: '4px', marginLeft: '28px' }}>
                              <textarea
                                rows={3}
                                placeholder="Add specific ATL skill indicators / bullet points (e.g., • Ask questions to find information&#10;• Find information from different sources)..."
                                value={atlNotes[atl.id] || ''}
                                onChange={e => setAtlNotes({ ...atlNotes, [atl.id]: e.target.value })}
                                style={{
                                  width: '100%',
                                  background: isDark ? '#18181B' : '#FFFFFF',
                                  border: `1px solid ${borderColor}`,
                                  borderRadius: '6px',
                                  padding: '8px 10px',
                                  fontSize: '12px',
                                  color: textPrimary,
                                  fontFamily: 'inherit',
                                  lineHeight: 1.5,
                                  resize: 'vertical',
                                  outline: 'none'
                                }}
                              />
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Modal Controls Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', paddingTop: '12px', borderTop: `1px solid ${borderColor}` }}>
              {wizardStep > 1 ? (
                <Button
                  type="button"
                  onClick={() => setWizardStep(prev => prev - 1)}
                  style={{ background: 'none', border: `1px solid ${borderColor}`, color: textPrimary, fontSize: '13px' }}
                >
                  <FontAwesomeIcon icon={faChevronLeft} style={{ marginRight: '6px' }} /> Back
                </Button>
              ) : <div />}

              <div style={{ display: 'flex', gap: '8px' }}>
                <Button
                  type="button"
                  onClick={() => setShowClassUnitModal(false)}
                  style={{ background: 'none', border: `1px solid ${borderColor}`, color: textPrimary, fontSize: '13px' }}
                >
                  Cancel
                </Button>

                {wizardStep < 4 ? (
                  <Button
                    type="button"
                    onClick={() => {
                      if (wizardStep === 1) {
                        if (!unitFormData.title.trim()) {
                          setNotif({ isOpen: true, title: 'Missing Unit Title', message: 'Please enter a Unit Title before proceeding.', type: 'error' })
                          return
                        }
                        if (!selectedCiObj) {
                          setNotif({ isOpen: true, title: 'Central Idea Required', message: 'Please select a Central Idea from the list.', type: 'error' })
                          return
                        }
                      }
                      setWizardStep(prev => prev + 1)
                    }}
                    style={{ background: textPrimary, color: isDark ? '#09090B' : '#FFFFFF', fontSize: '13px', fontWeight: 600 }}
                  >
                    Next <FontAwesomeIcon icon={faChevronRight} style={{ marginLeft: '6px' }} />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={submittingUnit}
                    onClick={handleSaveClassUnitWithPivots}
                    style={{ background: textPrimary, color: isDark ? '#09090B' : '#FFFFFF', fontSize: '13px', fontWeight: 600 }}
                  >
                    {submittingUnit ? (editingUnit ? 'Updating Unit...' : 'Saving Unit...') : (editingUnit ? 'Save Changes' : 'Save Complete Unit')}
                  </Button>
                )}
              </div>
            </div>

          </div>
        </Modal>
      )}

      {/* ------------------------------------------------------------- */}
      {/* ADD / EDIT MASTER LIST ITEM MODAL */}
      {/* ------------------------------------------------------------- */}
      {showMasterModal && (
        <Modal
          isOpen={showMasterModal}
          onClose={() => setShowMasterModal(false)}
          disableBackdropClose={true}
          title={`${editingItem ? 'Edit' : 'Add New'} ${
            masterSubTab === 'ci' ? 'Central Idea' :
            masterSubTab === 'loi' ? 'Line of Inquiry' :
            masterSubTab === 'atls' ? 'ATL Skill' : 'Key Concept'
          }`}
        >
          <form onSubmit={handleSaveMasterItem} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {masterSubTab === 'kc' ? (
              <>
                <div>
                  <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                    Concept Keyword (key) *
                  </Label>
                  <Input
                    type="text"
                    required
                    placeholder="e.g. Form, Function, Causation..."
                    value={masterFormData.key}
                    onChange={e => setMasterFormData({ ...masterFormData, key: e.target.value })}
                    style={inputStyle}
                  />
                </div>

                <div>
                  <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                    Guiding Question (question)
                  </Label>
                  <Input
                    type="text"
                    placeholder="e.g. What is it like?"
                    value={masterFormData.question}
                    onChange={e => setMasterFormData({ ...masterFormData, question: e.target.value })}
                    style={inputStyle}
                  />
                </div>

                <div>
                  <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                    Definition / Explanation (definition)
                  </Label>
                  <textarea
                    rows={3}
                    placeholder="Provide concept definition..."
                    value={masterFormData.definition}
                    onChange={e => setMasterFormData({ ...masterFormData, definition: e.target.value })}
                    style={{ ...inputStyle, width: '100%', padding: '8px 12px', resize: 'vertical' }}
                  />
                </div>

                {/* Key Concept Icon / Image Upload */}
                <div>
                  <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                    Key Concept Icon / Image
                  </Label>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', background: isDark ? '#27272A' : '#F4F4F5', border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '14px 16px' }}>
                    {/* Image Preview Thumbnail */}
                    <div style={{ 
                      width: '60px', 
                      height: '60px', 
                      borderRadius: '8px', 
                      background: isDark ? '#18181B' : '#FFFFFF', 
                      border: `1px solid ${borderColor}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      flexShrink: 0,
                      boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                    }}>
                      {masterFormData.image_url ? (
                        <img 
                          src={masterFormData.image_url} 
                          alt="Key Concept Icon Preview" 
                          style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '4px' }} 
                        />
                      ) : (
                        <FontAwesomeIcon icon={faImage} style={{ fontSize: '24px', color: textSecondary }} />
                      )}
                    </div>

                    {/* Upload Controls */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <label style={{
                          background: textPrimary,
                          color: isDark ? '#09090B' : '#FFFFFF',
                          borderRadius: '6px',
                          padding: '7px 14px',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: uploadingAtlImage ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          opacity: uploadingAtlImage ? 0.7 : 1
                        }}>
                          <FontAwesomeIcon icon={uploadingAtlImage ? faSpinner : faUpload} spin={uploadingAtlImage} style={{ fontSize: '11px' }} />
                          <span>{uploadingAtlImage ? 'Uploading...' : masterFormData.image_url ? 'Change Image' : 'Upload Image'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploadingAtlImage}
                            onChange={e => {
                              const file = e.target.files?.[0]
                              if (file) handleUploadMasterImage(file)
                            }}
                            style={{ display: 'none' }}
                          />
                        </label>

                        {masterFormData.image_url && (
                          <button
                            type="button"
                            onClick={() => setMasterFormData({ ...masterFormData, image_url: '' })}
                            style={{
                              background: 'none',
                              border: `1px solid ${borderColor}`,
                              color: '#EF4444',
                              borderRadius: '6px',
                              padding: '6px 10px',
                              fontSize: '12px',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            <FontAwesomeIcon icon={faTimes} style={{ fontSize: '11px' }} />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                      <span style={{ fontSize: '11px', color: textSecondary }}>
                        Upload PNG, JPG, or SVG icon image for this Key Concept.
                      </span>
                    </div>
                  </div>
                </div>
              </>
            ) : masterSubTab === 'atls' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                    ATL Skill Name *
                  </Label>
                  <Input
                    type="text"
                    required
                    placeholder="e.g. Self-management Skill, Research Skill, Thinking Skill..."
                    value={masterFormData.name}
                    onChange={e => setMasterFormData({ ...masterFormData, name: e.target.value })}
                    style={inputStyle}
                  />
                </div>

                {/* ATL Skill Image / Icon Upload */}
                <div>
                  <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                    ATL Skill Icon / Image
                  </Label>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', background: isDark ? '#27272A' : '#F4F4F5', border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '14px 16px' }}>
                    {/* Image Preview Thumbnail */}
                    <div style={{ 
                      width: '60px', 
                      height: '60px', 
                      borderRadius: '8px', 
                      background: isDark ? '#18181B' : '#FFFFFF', 
                      border: `1px solid ${borderColor}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      flexShrink: 0,
                      boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                    }}>
                      {masterFormData.image_url ? (
                        <img 
                          src={masterFormData.image_url} 
                          alt="ATL Skill Icon Preview" 
                          style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '4px' }} 
                        />
                      ) : (
                        <FontAwesomeIcon icon={faImage} style={{ fontSize: '24px', color: textSecondary }} />
                      )}
                    </div>

                    {/* Upload Controls */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <label style={{
                          background: textPrimary,
                          color: isDark ? '#09090B' : '#FFFFFF',
                          borderRadius: '6px',
                          padding: '7px 14px',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: uploadingAtlImage ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          opacity: uploadingAtlImage ? 0.7 : 1
                        }}>
                          <FontAwesomeIcon icon={uploadingAtlImage ? faSpinner : faUpload} spin={uploadingAtlImage} style={{ fontSize: '11px' }} />
                          <span>{uploadingAtlImage ? 'Uploading...' : masterFormData.image_url ? 'Change Image' : 'Upload Image'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploadingAtlImage}
                            onChange={e => {
                              const file = e.target.files?.[0]
                              if (file) handleUploadAtlImage(file)
                            }}
                            style={{ display: 'none' }}
                          />
                        </label>

                        {masterFormData.image_url && (
                          <button
                            type="button"
                            onClick={() => setMasterFormData({ ...masterFormData, image_url: '' })}
                            style={{
                              background: 'none',
                              border: `1px solid ${borderColor}`,
                              color: '#EF4444',
                              borderRadius: '6px',
                              padding: '6px 10px',
                              fontSize: '12px',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            <FontAwesomeIcon icon={faTimes} style={{ fontSize: '11px' }} />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                      <span style={{ fontSize: '11px', color: textSecondary }}>
                        Upload PNG, JPG, or SVG icon image for this Approaches to Learning skill.
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                  Name / Statement *
                </Label>
                <textarea
                  required
                  rows={3}
                  placeholder={`Enter ${masterSubTab === 'ci' ? 'Central Idea' : 'Line of Inquiry'} description...`}
                  value={masterFormData.name}
                  onChange={e => setMasterFormData({ ...masterFormData, name: e.target.value })}
                  style={{ ...inputStyle, width: '100%', padding: '8px 12px', resize: 'vertical' }}
                />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
              <Button
                type="button"
                onClick={() => setShowMasterModal(false)}
                style={{
                  background: 'none',
                  border: `1px solid ${borderColor}`,
                  color: textPrimary,
                  borderRadius: '6px',
                  fontSize: '13px'
                }}
              >
                Cancel
              </Button>

              <Button
                type="submit"
                style={{
                  background: textPrimary,
                  color: isDark ? '#09090B' : '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 600,
                  fontSize: '13px'
                }}
              >
                Save Item
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* ------------------------------------------------------------- */}
      {/* COPY UNIT MODAL */}
      {/* ------------------------------------------------------------- */}
      {showCopyModal && (
        <Modal
          isOpen={showCopyModal}
          onClose={() => setShowCopyModal(false)}
          disableBackdropClose={true}
          title={`Copy Unit to ${currentSelectedClassObj?.kelas_nama || 'Class'} (${selectedYear || '2025/2026'})`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <p style={{ fontSize: '13px', color: textSecondary, margin: 0 }}>
              Select the source Academic Year, Class, and Unit you wish to duplicate. All attached LOIs, Key Concepts, and ATL Skills will be automatically replicated.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                  Source Academic Year
                </Label>
                <select
                  value={copySourceYear}
                  onChange={e => {
                    setCopySourceYear(e.target.value)
                    setCopySourceUnitId('')
                  }}
                  style={{ ...selectStyle, width: '100%' }}
                >
                  {years.map(yr => (
                    <option key={yr.year_name} value={yr.year_name}>{yr.year_name}</option>
                  ))}
                </select>
              </div>

              <div>
                <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                  Source Class
                </Label>
                <select
                  value={copySourceClassId}
                  onChange={e => {
                    setCopySourceClassId(e.target.value)
                    setCopySourceUnitId('')
                  }}
                  style={{ ...selectStyle, width: '100%' }}
                >
                  {pypClasses.map(cls => (
                    <option key={cls.kelas_id} value={cls.kelas_id.toString()}>{cls.kelas_nama}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <Label style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', display: 'block', color: textPrimary }}>
                Select Source Unit to Copy *
              </Label>

              {sourceAvailableUnits.length === 0 ? (
                <div style={{ border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '20px', textAlign: 'center', color: textSecondary, fontSize: '13px' }}>
                  No units available in the selected Source Class & Academic Year.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '240px', overflowY: 'auto', paddingRight: '4px' }}>
                  {sourceAvailableUnits.map(u => {
                    const isSelected = copySourceUnitId === u.id.toString()
                    const linkedLois = loiPivots.filter(p => p.unitId === u.id)
                    const linkedKcs = kcPivots.filter(p => p.unitId === u.id)
                    const linkedAtls = atlPivots.filter(p => p.unitId === u.id)

                    return (
                      <div
                        key={u.uniqueKey || `${u.isDedicated ? 'pyp' : 'topic'}-${u.id}`}
                        onClick={() => setCopySourceUnitId(u.id.toString())}
                        style={{
                          background: isSelected ? (isDark ? 'rgba(59, 130, 246, 0.15)' : '#E1F3FE') : cardBg,
                          border: `1px solid ${isSelected ? (isDark ? '#60A5FA' : '#1F6C9F') : borderColor}`,
                          borderRadius: '8px',
                          padding: '12px 14px',
                          cursor: 'pointer',
                          transition: 'all 0.1s ease',
                          display: 'flex',
                          justify: 'space-between',
                          alignItems: 'center',
                          gap: '12px'
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: textPrimary, marginBottom: '2px' }}>
                            {u.title}
                          </div>
                          <div style={{ fontSize: '12px', color: textSecondary, lineHeight: 1.3 }}>
                            &ldquo;{u.centralIdea}&rdquo;
                          </div>
                          <div style={{ fontSize: '11px', color: textSecondary, marginTop: '4px', display: 'flex', gap: '12px' }}>
                            <span><strong>Theme:</strong> {u.theme}</span>
                            <span><strong>LOIs:</strong> {linkedLois.length}</span>
                            <span><strong>KCs:</strong> {linkedKcs.length}</span>
                            <span><strong>ATLs:</strong> {linkedAtls.length}</span>
                          </div>
                        </div>

                        {isSelected && (
                          <span style={{ fontSize: '12px', fontWeight: 700, color: isDark ? '#60A5FA' : '#1F6C9F', whiteSpace: 'nowrap' }}>
                            ✓ Selected
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Target Destination Card */}
            <div style={{ background: isDark ? '#27272A' : '#F4F4F5', border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '2px' }}>
                  Target Destination
                </div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: textPrimary }}>
                  {currentSelectedClassObj?.kelas_nama || 'Class'} ({selectedYear || '2025/2026'})
                </div>
              </div>
              <span style={{ fontSize: '11px', padding: '4px 8px', borderRadius: '4px', background: isDark ? '#3F3F46' : '#E4E4E7', color: textPrimary, fontWeight: 500 }}>
                Copy Target
              </span>
            </div>

            {/* Controls Bar */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px', paddingTop: '12px', borderTop: `1px solid ${borderColor}` }}>
              <Button
                type="button"
                onClick={() => setShowCopyModal(false)}
                style={{ background: 'none', border: `1px solid ${borderColor}`, color: textPrimary, fontSize: '13px' }}
              >
                Cancel
              </Button>

              <Button
                type="button"
                disabled={submittingCopy || !copySourceUnitId}
                onClick={handleExecuteCopyUnit}
                style={{ background: textPrimary, color: isDark ? '#09090B' : '#FFFFFF', fontSize: '13px', fontWeight: 600 }}
              >
                {submittingCopy ? 'Copying Unit...' : 'Execute Copy Unit'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ------------------------------------------------------------- */}
      {/* STRAND SEMESTER SCOPE CHANGE CONFIRMATION MODAL */}
      {/* ------------------------------------------------------------- */}
      {scopeConfirmModal.isOpen && (
        <Modal
          isOpen={scopeConfirmModal.isOpen}
          onClose={() => {
            if (!scopeConfirmModal.saving) {
              setScopeConfirmModal(prev => ({ ...prev, isOpen: false }))
            }
          }}
          disableBackdropClose={true}
          title="Change Semester Scope"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            
            {/* Warning / Notification Banner */}
            <div 
              style={{ 
                display: 'flex', 
                alignItems: 'flex-start', 
                gap: '12px', 
                padding: '14px 16px', 
                borderRadius: '8px',
                background: isDark ? 'rgba(59, 130, 246, 0.12)' : '#EFF6FF',
                border: `1px solid ${isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE'}`
              }}
            >
              <FontAwesomeIcon icon={faInfoCircle} style={{ color: isDark ? '#60A5FA' : '#2563EB', fontSize: '18px', marginTop: '2px', flexShrink: 0 }} />
              <div>
                <h4 style={{ fontSize: '13px', fontWeight: 700, margin: '0 0 4px 0', color: isDark ? '#93C5FD' : '#1E40AF' }}>
                  Confirm Curriculum Scope Adjustment
                </h4>
                <p style={{ fontSize: '12px', color: textSecondary, margin: 0, lineHeight: '1.45' }}>
                  Are you sure you want to change the teaching and assessment period for <strong>&ldquo;{scopeConfirmModal.strandName}&rdquo;</strong> in <strong>{currentSelectedClassObj?.kelas_nama || 'this class'}</strong>?
                </p>
              </div>
            </div>

            {/* Scope Transition Flow Visual */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '14px', padding: '14px', background: isDark ? '#1F1F23' : '#F9F9F8', borderRadius: '8px', border: `1px solid ${borderColor}` }}>
              <div style={{ textAlign: 'center' }}>
                <span style={{ fontSize: '10px', color: textSecondary, textTransform: 'uppercase', fontWeight: 600, display: 'block', marginBottom: '3px' }}>
                  Current Scope
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: textPrimary, padding: '4px 10px', borderRadius: '4px', background: isDark ? '#27272A' : '#E4E4E7', display: 'inline-block' }}>
                  {getScopeLabel(scopeConfirmModal.currentScope)}
                </span>
              </div>

              <span style={{ fontSize: '18px', color: textSecondary, fontWeight: 700 }}>→</span>

              <div style={{ textAlign: 'center' }}>
                <span style={{ fontSize: '10px', color: isDark ? '#60A5FA' : '#2563EB', textTransform: 'uppercase', fontWeight: 600, display: 'block', marginBottom: '3px' }}>
                  New Scope
                </span>
                <span style={{ 
                  fontSize: '12px', 
                  fontWeight: 700, 
                  color: scopeConfirmModal.targetScope === '1' ? '#3B82F6' : scopeConfirmModal.targetScope === '2' ? '#A855F7' : '#10B981', 
                  padding: '4px 10px', 
                  borderRadius: '4px', 
                  display: 'inline-block',
                  background: scopeConfirmModal.targetScope === '1' ? (isDark ? 'rgba(59,130,246,0.2)' : '#EFF6FF') : scopeConfirmModal.targetScope === '2' ? (isDark ? 'rgba(168,85,247,0.2)' : '#FAF5FF') : (isDark ? 'rgba(16,185,129,0.2)' : '#ECFDF5'),
                  border: `1px solid ${scopeConfirmModal.targetScope === '1' ? '#93C5FD' : scopeConfirmModal.targetScope === '2' ? '#E9D5FF' : '#A7F3D0'}`
                }}>
                  {getScopeLabel(scopeConfirmModal.targetScope)}
                </span>
              </div>
            </div>

            {/* Safe Data Guarantee Reassurance */}
            <div style={{ fontSize: '12px', color: textSecondary, lineHeight: '1.45', background: isDark ? '#141416' : '#FAFAFA', padding: '10px 14px', borderRadius: '6px', border: `1px dashed ${borderColor}` }}>
              <strong style={{ color: textPrimary }}>🛡️ Your data is safe.</strong> Previously recorded student scores will not be lost.
            </div>

            {/* Modal Controls Bar */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px', paddingTop: '14px', borderTop: `1px solid ${borderColor}` }}>
              <Button
                type="button"
                onClick={() => setScopeConfirmModal(prev => ({ ...prev, isOpen: false }))}
                disabled={scopeConfirmModal.saving}
                style={{
                  background: 'none',
                  border: `1px solid ${borderColor}`,
                  color: textPrimary,
                  fontSize: '13px',
                  cursor: scopeConfirmModal.saving ? 'not-allowed' : 'pointer'
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleConfirmStrandSemesterChange}
                disabled={scopeConfirmModal.saving}
                style={{
                  background: isDark ? '#3B82F6' : '#2563EB',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: scopeConfirmModal.saving ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                {scopeConfirmModal.saving && <FontAwesomeIcon icon={faSpinner} spin />}
                <span>{scopeConfirmModal.saving ? 'Saving Scope...' : 'Confirm Scope Change'}</span>
              </Button>
            </div>

          </div>
        </Modal>
      )}

      {/* ------------------------------------------------------------- */}
      {/* PYP REPORT CARD PRINT SELECTION MODAL */}
      {/* ------------------------------------------------------------- */}
      {showPrintModal && (
        <Modal
          isOpen={showPrintModal}
          onClose={() => {
            if (!isGeneratingPdf) setShowPrintModal(false)
          }}
          disableBackdropClose={true}
          title={`Print PYP Report Card — Semester ${printModalSemester}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            
            {/* Target Class Info Banner */}
            <div style={{ background: isDark ? '#27272A' : '#F4F4F5', border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '2px' }}>
                  Target Class &amp; Academic Year
                </div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: textPrimary }}>
                  {currentSelectedClassObj?.kelas_nama || 'Class'} ({selectedYear || '2025/2026'})
                </div>
              </div>
              <span style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: '9999px',
                background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF',
                color: isDark ? '#93C5FD' : '#2563EB',
                border: `1px solid ${isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE'}`
              }}>
                Semester {printModalSemester}
              </span>
            </div>

            {/* Report Type Selector (SD / Elementary only) */}
            {currentSelectedClassObj && !currentSelectedClassObj.is_nursery && (
              <div>
                <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '8px', display: 'block' }}>
                  Report Type / Jenis Rapor *
                </Label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setPrintReportType('ib')}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: `1.5px solid ${printReportType === 'ib' ? (isDark ? '#FFFFFF' : '#18181B') : borderColor}`,
                      background: printReportType === 'ib' ? (isDark ? 'rgba(255,255,255,0.06)' : '#F7F6F3') : 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span style={{ fontSize: '13px', fontWeight: printReportType === 'ib' ? 700 : 600, color: textPrimary }}>
                      IB PYP Report Card
                    </span>
                    <span style={{ fontSize: '11px', color: textSecondary, lineHeight: 1.4, marginTop: '2px' }}>
                      Rapor standar IB PYP (Beginning – Exceeding).
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPrintReportType('conversion')}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: `1.5px solid ${printReportType === 'conversion' ? (isDark ? '#3B82F6' : '#1E40AF') : borderColor}`,
                      background: printReportType === 'conversion' ? (isDark ? 'rgba(59,130,246,0.12)' : '#EFF6FF') : 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span style={{ fontSize: '13px', fontWeight: printReportType === 'conversion' ? 700 : 600, color: printReportType === 'conversion' ? (isDark ? '#93C5FD' : '#1E40AF') : textPrimary }}>
                      Conversion Report SD (0–100)
                    </span>
                    <span style={{ fontSize: '11px', color: textSecondary, lineHeight: 1.4, marginTop: '2px' }}>
                      Primary School Report — PYP Level &amp; DIKNAS Conversion (70–100).
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* Scope Selection: Class vs Single Student */}
            <div>
              <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '8px', display: 'block' }}>
                Print Scope / Target Report *
              </Label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                
                {/* Option 1: Entire Class */}
                <button
                  type="button"
                  onClick={() => setPrintScope('class')}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: '14px',
                    borderRadius: '8px',
                    border: `1.5px solid ${printScope === 'class' ? (isDark ? '#FFFFFF' : '#18181B') : borderColor}`,
                    background: printScope === 'class' ? (isDark ? 'rgba(255,255,255,0.06)' : '#F7F6F3') : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <FontAwesomeIcon icon={faLayerGroup} style={{ color: printScope === 'class' ? textPrimary : textSecondary, fontSize: '13px' }} />
                    <span style={{ fontSize: '13px', fontWeight: printScope === 'class' ? 700 : 600, color: textPrimary }}>
                      All Students in Class
                    </span>
                  </div>
                  <span style={{ fontSize: '11px', color: textSecondary, lineHeight: 1.4 }}>
                    {loadingPrintStudents ? 'Loading students...' : `Export all ${printStudentsList.length} students into one ZIP file (separate PDF per student).`}
                  </span>
                </button>

                {/* Option 2: Single Student */}
                <button
                  type="button"
                  onClick={() => setPrintScope('single')}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: '14px',
                    borderRadius: '8px',
                    border: `1.5px solid ${printScope === 'single' ? (isDark ? '#FFFFFF' : '#18181B') : borderColor}`,
                    background: printScope === 'single' ? (isDark ? 'rgba(255,255,255,0.06)' : '#F7F6F3') : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <FontAwesomeIcon icon={faUserGraduate} style={{ color: printScope === 'single' ? textPrimary : textSecondary, fontSize: '13px' }} />
                    <span style={{ fontSize: '13px', fontWeight: printScope === 'single' ? 700 : 600, color: textPrimary }}>
                      Single Student
                    </span>
                  </div>
                  <span style={{ fontSize: '11px', color: textSecondary, lineHeight: 1.4 }}>
                    Choose 1 specific student to generate their report card.
                  </span>
                </button>

              </div>
            </div>

            {/* Single Student Dropdown Selector (if printScope === 'single') */}
            {printScope === 'single' && (
              <div style={{
                background: isDark ? '#1F1F23' : '#FAF9F5',
                border: `1px solid ${borderColor}`,
                borderRadius: '8px',
                padding: '14px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}>
                <Label style={{ fontSize: '11px', fontWeight: 600, color: isDark ? '#93C5FD' : '#1D4ED8', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                  Select Student to Print *
                </Label>
                {loadingPrintStudents ? (
                  <div style={{ padding: '8px 0', fontSize: '12px', color: textSecondary, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <FontAwesomeIcon icon={faSpinner} spin /> Loading class students...
                  </div>
                ) : printStudentsList.length === 0 ? (
                  <div style={{ padding: '8px 0', fontSize: '12px', color: textSecondary }}>
                    No students registered in this class. Sample preview student will be generated.
                  </div>
                ) : (
                  <select
                    value={printSingleStudentId || ''}
                    onChange={(e) => setPrintSingleStudentId(e.target.value)}
                    style={{
                      ...selectStyle,
                      width: '100%',
                      padding: '9px 12px',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      borderRadius: '6px'
                    }}
                  >
                    {printStudentsList.map((std, sIdx) => {
                      const fullName = `${std.user_nama_depan || ''} ${std.user_nama_belakang || ''}`.trim()
                      return (
                        <option key={std.user_id} value={std.user_id.toString()}>
                          #{sIdx + 1} {fullName}
                        </option>
                      )
                    })}
                  </select>
                )}
              </div>
            )}

            {/* Paper Size Selection */}
            <div>
              <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '8px', display: 'block' }}>
                Paper Size / Ukuran Kertas
              </Label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setPrintPaperSize('a4')}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: `1.5px solid ${printPaperSize === 'a4' ? (isDark ? '#FFFFFF' : '#18181B') : borderColor}`,
                    background: printPaperSize === 'a4' ? (isDark ? 'rgba(255,255,255,0.06)' : '#F7F6F3') : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <span style={{ fontSize: '13px', fontWeight: printPaperSize === 'a4' ? 700 : 600, color: textPrimary }}>
                    A4 (Standard IB)
                  </span>
                  <span style={{ fontSize: '11px', color: textSecondary }}>
                    210 × 297 mm
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrintPaperSize('letter')}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: `1.5px solid ${printPaperSize === 'letter' ? (isDark ? '#FFFFFF' : '#18181B') : borderColor}`,
                    background: printPaperSize === 'letter' ? (isDark ? 'rgba(255,255,255,0.06)' : '#F7F6F3') : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <span style={{ fontSize: '13px', fontWeight: printPaperSize === 'letter' ? 700 : 600, color: textPrimary }}>
                    US Letter
                  </span>
                  <span style={{ fontSize: '11px', color: textSecondary }}>
                    215.9 × 279.4 mm
                  </span>
                </button>
              </div>
            </div>

            {/* Batch Progress Bar when generating class ZIP */}
            {isGeneratingPdf && printBatchProgress.total > 1 && (
              <div style={{ padding: '12px 14px', borderRadius: '8px', background: isDark ? 'rgba(59, 130, 246, 0.12)' : '#EFF6FF', border: `1px solid ${isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE'}`, marginTop: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', fontWeight: 600, color: isDark ? '#93C5FD' : '#1D4ED8', marginBottom: '6px' }}>
                  <span>Generating ZIP ({printBatchProgress.current}/{printBatchProgress.total})</span>
                  <span>{Math.round((printBatchProgress.current / printBatchProgress.total) * 100)}%</span>
                </div>
                <div style={{ width: '100%', height: '6px', background: isDark ? 'rgba(255,255,255,0.1)' : '#DBEAFE', borderRadius: '9999px', overflow: 'hidden' }}>
                  <div style={{ width: `${(printBatchProgress.current / printBatchProgress.total) * 100}%`, height: '100%', background: isDark ? '#60A5FA' : '#2563EB', transition: 'width 0.2s ease' }} />
                </div>
                <div style={{ fontSize: '11px', color: textSecondary, marginTop: '6px', textAlign: 'center', fontStyle: 'italic' }}>
                  {printBatchProgress.name}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px', paddingTop: '14px', borderTop: `1px solid ${borderColor}` }}>
              <Button
                type="button"
                onClick={() => setShowPrintModal(false)}
                disabled={isGeneratingPdf}
                style={{ background: 'none', border: `1px solid ${borderColor}`, color: textPrimary, fontSize: '13px' }}
              >
                Cancel
              </Button>

              <Button
                type="button"
                disabled={isGeneratingPdf || (printScope === 'single' && !printSingleStudentId && printStudentsList.length > 0)}
                onClick={() => {
                  if (printScope === 'single') {
                    setShowPrintModal(false)
                    setShowPypPreviewModal(true)
                  } else {
                    handleExecutePrintPdf()
                  }
                }}
                style={{
                  background: isDark ? '#FFFFFF' : '#18181B',
                  color: isDark ? '#09090B' : '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '9px 16px',
                  borderRadius: '6px'
                }}
              >
                {isGeneratingPdf ? (
                  <>
                    <FontAwesomeIcon icon={faSpinner} spin />
                    <span>{printScope === 'class' && printBatchProgress.total > 1 ? `Generating ZIP (${printBatchProgress.current}/${printBatchProgress.total})...` : 'Generating PDF...'}</span>
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={printScope === 'single' ? faEye : faPrint} />
                    <span>{printScope === 'class' ? 'Generate & Download ZIP' : 'Preview Report'}</span>
                  </>
                )}
              </Button>
            </div>

          </div>
        </Modal>
      )}

      {/* ------------------------------------------------------------- */}
      {/* UNIT OF INQUIRY & ATL SKILLS ASSESSMENT MATRIX MODAL */}
      {/* ------------------------------------------------------------- */}
      {showUnitAssessModal && activeAssessingUnit && (() => {
        // Find linked ATL skills for active assessing unit
        const activeUnitAtls = getActiveUnitAtls(activeAssessingUnit)

        // Filtered students in class for unit assessment
        const displayedStudents = (classStudents || []).filter(s => {
          if (!unitAssessSearch.trim()) return true
          const q = unitAssessSearch.toLowerCase()
          return `${s.user_nama_depan || ''} ${s.user_nama_belakang || ''}`.toLowerCase().includes(q)
        })

        // Compute effective rating per student once
        const resolvedByStudentId = {}
        let gradedCount = 0
        let manualOverrideCount = 0
        for (const s of (classStudents || [])) {
          const atlRatings = activeUnitAtls.map(a => unitAtlAssessMap[`${s.user_id}_${a.id}`] || 'N/A')
          const resolved = resolveEffectiveUnitRating({
            savedUnitRow: unitAssessMap[s.user_id],
            atlRatings
          })
          resolvedByStudentId[s.user_id] = resolved
          if (resolved.rating && resolved.rating !== 'N/A') gradedCount += 1
          if (resolved.isManualOverride) manualOverrideCount += 1
        }

        return (
          <Modal
            isOpen={showUnitAssessModal}
            onClose={() => setShowUnitAssessModal(false)}
            disableBackdropClose={true}
            size="xl"
            title={`Unit & ATL Assessment Matrix — ${activeAssessingUnit.title}`}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

              {/* Unit Context & Overview Banner */}
              <div 
                style={{ 
                  background: isDark ? 'rgba(39, 39, 42, 0.6)' : '#FAF9F5', 
                  border: `1px solid ${borderColor}`, 
                  borderRadius: '8px', 
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 8px', borderRadius: '9999px', background: isDark ? 'rgba(34, 197, 94, 0.15)' : '#EDF3EC', color: isDark ? '#4ADE80' : '#15803D', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {activeAssessingUnit.theme || 'Who We Are'}
                    </span>
                    <span style={{ 
                      fontSize: '11px', 
                      fontWeight: 700, 
                      padding: '3px 8px', 
                      borderRadius: '9999px', 
                      background: Number(activeAssessingUnit.semester) === 2 ? (isDark ? 'rgba(168, 85, 247, 0.2)' : '#FAF5FF') : (isDark ? 'rgba(59, 130, 246, 0.2)' : '#EFF6FF'), 
                      color: Number(activeAssessingUnit.semester) === 2 ? (isDark ? '#C084FC' : '#7E22CE') : (isDark ? '#93C5FD' : '#1D4ED8'),
                      border: `1px solid ${Number(activeAssessingUnit.semester) === 2 ? (isDark ? 'rgba(168, 85, 247, 0.3)' : '#E9D5FF') : (isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE')}`
                    }}>
                      Semester {activeAssessingUnit.semester || 1}
                    </span>
                    <span style={{ fontSize: '11px', fontWeight: 600, padding: '3px 8px', borderRadius: '6px', background: isDark ? '#27272A' : '#E4E4E7', color: textPrimary }}>
                      {currentSelectedClassObj?.kelas_nama || 'Class'} ({selectedYear || '2025/2026'})
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {manualOverrideCount > 0 && (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: '9999px',
                          background: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FEF3C7',
                          color: isDark ? '#FCD34D' : '#B45309',
                          border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A'}`
                        }}
                      >
                        {manualOverrideCount} Manual Override
                      </span>
                    )}
                    <div style={{ fontSize: '12px', fontWeight: 600, color: gradedCount > 0 ? (isDark ? '#4ADE80' : '#15803D') : textSecondary }}>
                      <FontAwesomeIcon icon={faCheckCircle} style={{ marginRight: '5px' }} />
                      {gradedCount} / {classStudents.length} Students Graded
                    </div>
                  </div>
                </div>

                {activeAssessingUnit.central_idea && (
                  <p style={{ margin: 0, fontSize: '12.5px', color: textSecondary, fontStyle: 'italic', lineHeight: 1.45 }}>
                    &ldquo;{activeAssessingUnit.central_idea}&rdquo;
                  </p>
                )}

                {/* Linked ATL Skills Tags */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', paddingTop: '6px', borderTop: `1px dashed ${borderColor}` }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: textSecondary }}>Linked ATL Skills ({activeUnitAtls.length}):</span>
                  {activeUnitAtls.length === 0 ? (
                    <span style={{ fontSize: '11px', color: textSecondary, fontStyle: 'italic' }}>No ATL skills linked to this unit. (Edit unit to attach ATLs)</span>
                  ) : (
                    activeUnitAtls.map(atl => (
                      <span 
                        key={atl.id}
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: '4px',
                          background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF',
                          color: isDark ? '#93C5FD' : '#1D4ED8',
                          border: `1px solid ${isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE'}`
                        }}
                      >
                        {atl.name}
                      </span>
                    ))
                  )}
                </div>
              </div>

              {/* Database Setup Notice if tables not yet created */}
              {dbUnitAssessSetupNeeded && (
                <div 
                  style={{ 
                    background: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FBF3DB', 
                    border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.3)' : '#F5E6B8'}`,
                    borderRadius: '8px', 
                    padding: '14px 18px' 
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '14px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                      <FontAwesomeIcon icon={faDatabase} style={{ color: isDark ? '#FBBF24' : '#956400', fontSize: '16px', marginTop: '2px' }} />
                      <div>
                        <h4 style={{ margin: '0 0 4px 0', fontSize: '13px', fontWeight: 600, color: isDark ? '#FBBF24' : '#956400' }}>
                          Database Setup Required: <code>pyp_unit_assessment</code> &amp; <code>pyp_atl_assessment</code>
                        </h4>
                        <p style={{ margin: 0, fontSize: '12px', color: isDark ? '#FDE68A' : '#785A00', lineHeight: 1.45 }}>
                          Tabel penilaian Unit dan ATL belum dibuat di Supabase. Silakan salin skrip SQL di bawah dan jalankan di <strong>Supabase SQL Editor</strong> untuk mulai menyimpan nilai.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyUnitAssessSql}
                      style={{
                        background: isDark ? '#FFFFFF' : '#18181B',
                        border: 'none',
                        color: isDark ? '#09090B' : '#FFFFFF',
                        borderRadius: '6px',
                        padding: '6px 14px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <FontAwesomeIcon icon={copiedUnitAssessSql ? faCheck : faCopy} style={{ fontSize: '11px' }} />
                      <span>{copiedUnitAssessSql ? 'Copied' : 'Copy SQL Schema'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Assessment Controls Bar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div className="relative" style={{ minWidth: '220px', maxWidth: '320px', width: '100%' }}>
                  <FontAwesomeIcon icon={faSearch} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: textSecondary, fontSize: '12px' }} />
                  <Input
                    type="text"
                    placeholder="Search student name..."
                    value={unitAssessSearch}
                    onChange={(e) => setUnitAssessSearch(e.target.value)}
                    style={{ paddingLeft: '30px', fontSize: '12px', height: '34px' }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: textSecondary }}>Batch Fill:</span>
                  <button
                    type="button"
                    onClick={handleBatchResetUnitToAuto}
                    style={{
                      background: isDark ? 'rgba(59, 130, 246, 0.14)' : '#EFF6FF',
                      border: `1px solid ${isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE'}`,
                      color: isDark ? '#93C5FD' : '#1D4ED8',
                      borderRadius: '5px',
                      padding: '4px 10px',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                    title="Recalculate all students' Unit Overall Rating from their ATL ratings (clears manual overrides)"
                  >
                    <FontAwesomeIcon icon={faRotateLeft} style={{ fontSize: '10px' }} />
                    <span>Sync / Reset All to Auto</span>
                  </button>

                  {activeUnitAtls.map(atl => (
                    <button
                      key={atl.id}
                      type="button"
                      onClick={() => handleBatchSetAtlRating(atl.id, atl.name, 'Achieving')}
                      style={{
                        background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF',
                        border: `1px solid ${isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE'}`,
                        color: isDark ? '#93C5FD' : '#1D4ED8',
                        borderRadius: '5px',
                        padding: '4px 10px',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                      title={`Set all students' ${atl.name} to Achieving`}
                    >
                      Set {atl.name}: Achieving
                    </button>
                  ))}
                </div>
              </div>

              {/* Assessment Table Matrix */}
              <div 
                style={{ 
                  overflowX: 'auto', 
                  border: `1px solid ${borderColor}`, 
                  borderRadius: '8px',
                  background: cardBg,
                  maxHeight: '480px'
                }}
              >
                {loadingUnitAssess ? (
                  <div style={{ padding: '40px', textAlign: 'center', color: textSecondary }}>
                    <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '20px', marginBottom: '10px' }} />
                    <p style={{ margin: 0, fontSize: '13px' }}>Loading students and assessment records...</p>
                  </div>
                ) : displayedStudents.length === 0 ? (
                  <div style={{ padding: '36px', textAlign: 'center', color: textSecondary }}>
                    <p style={{ margin: 0, fontSize: '13px' }}>No students found in this class.</p>
                  </div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: isDark ? '#27272A' : '#F4F4F5', borderBottom: `1px solid ${borderColor}`, position: 'sticky', top: 0, zIndex: 10 }}>
                        <th style={{ padding: '10px 12px', width: '40px', fontWeight: 600, color: textSecondary, textAlign: 'center' }}>#</th>
                        <th style={{ padding: '10px 12px', minWidth: '180px', fontWeight: 600, color: textPrimary }}>Student Name</th>
                        <th style={{ padding: '10px 12px', minWidth: '185px', fontWeight: 700, color: isDark ? '#60A5FA' : '#1E40AF', background: isDark ? 'rgba(59,130,246,0.1)' : '#EFF6FF' }}>
                          <div>Unit Overall Rating</div>
                          <div style={{ fontSize: '10px', fontWeight: 500, color: textSecondary, marginTop: '1px' }}>
                            (Auto from ATL • Editable)
                          </div>
                        </th>
                        {activeUnitAtls.map(atl => (
                          <th key={atl.id} style={{ padding: '10px 12px', minWidth: '160px', fontWeight: 600, color: textPrimary }}>
                            {atl.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {displayedStudents.map((std, idx) => {
                        const studentFullName = `${std.user_nama_depan || ''} ${std.user_nama_belakang || ''}`.trim() || `Student ${idx + 1}`
                        const resolvedUnit = resolvedByStudentId[std.user_id] || { rating: 'N/A', autoRating: 'N/A', averageScore: null, isManualOverride: false, overrideByName: null }
                        const unitBadge = getRatingBadgeStyle(resolvedUnit.rating, isDark)

                        return (
                          <tr 
                            key={std.user_id} 
                            style={{ 
                              borderBottom: `1px solid ${borderColor}`,
                              background: idx % 2 === 0 ? 'transparent' : (isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.01)')
                            }}
                          >
                            <td style={{ padding: '10px 12px', textAlign: 'center', color: textSecondary, fontWeight: 500 }}>
                              {idx + 1}
                            </td>

                            {/* Student Info */}
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: textPrimary }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div 
                                  style={{ 
                                    width: '26px', 
                                    height: '26px', 
                                    borderRadius: '9999px', 
                                    background: isDark ? '#3F3F46' : '#E4E4E7', 
                                    color: textPrimary, 
                                    display: 'flex', 
                                    alignItems: 'center', 
                                    justifyContent: 'center', 
                                    fontSize: '10px', 
                                    fontWeight: 700, 
                                    flexShrink: 0 
                                  }}
                                >
                                  {std.user_nama_depan?.[0]?.toUpperCase() || '?'}
                                </div>
                                <span style={{ whiteSpace: 'nowrap' }}>{studentFullName}</span>
                              </div>
                            </td>

                            {/* Unit Overall Rating */}
                            <td style={{ padding: '8px 12px', background: isDark ? 'rgba(59,130,246,0.04)' : '#F9FBFE', verticalAlign: 'top' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <select
                                    value={resolvedUnit.rating}
                                    onChange={(e) => handleUnitRatingChange(std.user_id, e.target.value)}
                                    style={{
                                      padding: '5px 8px',
                                      fontSize: '11.5px',
                                      fontWeight: 600,
                                      borderRadius: '5px',
                                      border: `1px solid ${resolvedUnit.isManualOverride ? (isDark ? '#F59E0B' : '#D97706') : unitBadge.border}`,
                                      background: unitBadge.bg,
                                      color: unitBadge.text,
                                      cursor: 'pointer',
                                      width: '100%',
                                      outline: 'none'
                                    }}
                                  >
                                    {STRAND_RATING_OPTIONS.map(opt => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                  {savingUnitAssessId === `unit_${std.user_id}` && (
                                    <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '10px', color: isDark ? '#93C5FD' : '#2563EB' }} />
                                  )}
                                </div>

                                {resolvedUnit.isManualOverride ? (
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                                    <span
                                      style={{
                                        fontSize: '10px',
                                        fontWeight: 600,
                                        color: isDark ? '#FCD34D' : '#B45309',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px'
                                      }}
                                    >
                                      <span
                                        style={{
                                          padding: '0 4px',
                                          borderRadius: '3px',
                                          background: isDark ? 'rgba(245, 158, 11, 0.2)' : '#FEF3C7',
                                          border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A'}`
                                        }}
                                      >
                                        Manual
                                      </span>
                                      <span style={{ color: textSecondary, fontWeight: 500 }}>
                                        Auto: {resolvedUnit.autoRating}
                                        {resolvedUnit.overrideByName ? ` • ${resolvedUnit.overrideByName}` : ''}
                                      </span>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleResetUnitRatingToAuto(std.user_id)}
                                      style={{
                                        background: 'transparent',
                                        border: 'none',
                                        padding: 0,
                                        fontSize: '10px',
                                        fontWeight: 600,
                                        color: isDark ? '#93C5FD' : '#2563EB',
                                        cursor: 'pointer',
                                        textDecoration: 'underline'
                                      }}
                                      title={`Reset back to automatic rating (${resolvedUnit.autoRating})`}
                                    >
                                      Reset
                                    </button>
                                  </div>
                                ) : (
                                  <div style={{ fontSize: '10px', color: textSecondary, lineHeight: 1.2 }}>
                                    {resolvedUnit.rating === PYP_NOT_GRADED
                                      ? 'Auto • Not Graded'
                                      : resolvedUnit.rating !== 'N/A'
                                        ? `Auto • Avg ${resolvedUnit.averageScore}`
                                        : 'Auto (grade ATL skills)'}
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* Dynamic ATL Skills Columns */}
                            {activeUnitAtls.map(atl => {
                              const atlRating = unitAtlAssessMap[`${std.user_id}_${atl.id}`] || 'N/A'
                              const atlBadge = getRatingBadgeStyle(atlRating, isDark)

                              return (
                                <td key={atl.id} style={{ padding: '8px 12px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <select
                                      value={atlRating}
                                      onChange={(e) => handleUnitAtlRatingChange(std.user_id, atl.id, e.target.value)}
                                      style={{
                                        padding: '5px 8px',
                                        fontSize: '11.5px',
                                        fontWeight: 600,
                                        borderRadius: '5px',
                                        border: `1px solid ${atlBadge.border}`,
                                        background: atlBadge.bg,
                                        color: atlBadge.text,
                                        cursor: 'pointer',
                                        width: '100%',
                                        outline: 'none'
                                      }}
                                    >
                                      {STRAND_RATING_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                    {savingUnitAssessId === `atl_${std.user_id}_${atl.id}` && (
                                      <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '10px', color: isDark ? '#93C5FD' : '#2563EB' }} />
                                    )}
                                  </div>
                                </td>
                              )
                            })}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Modal Footer */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '12px', borderTop: `1px solid ${borderColor}`, flexWrap: 'wrap', gap: '10px' }}>
                <span style={{ fontSize: '11.5px', color: textSecondary, display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <FontAwesomeIcon icon={faCheckCircle} style={{ color: isDark ? '#4ADE80' : '#15803D' }} />
                  All scores are saved automatically in real-time.
                </span>

                <Button
                  type="button"
                  onClick={() => setShowUnitAssessModal(false)}
                  style={{
                    background: isDark ? '#FFFFFF' : '#18181B',
                    color: isDark ? '#09090B' : '#FFFFFF',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    padding: '8px 20px',
                    borderRadius: '6px'
                  }}
                >
                  Close
                </Button>
              </div>

            </div>
          </Modal>
        )
      })()}

      {/* ------------------------------------------------------------- */}
      {/* NURSERY LEARNING PROGRESSION (DEVELOPMENTAL MILESTONES) MODAL */}
      {/* ------------------------------------------------------------- */}
      {showNurseryMilestoneModal && (
        <Modal
          isOpen={showNurseryMilestoneModal}
          onClose={() => {
            if (nurseryHasUnsavedChanges) {
              if (!confirm('You have unsaved changes. Are you sure you want to close?')) return
            }
            setShowNurseryMilestoneModal(false)
          }}
          disableBackdropClose={true}
          size="xl"
          title={`Learning Progression — ${currentSelectedClassObj?.kelas_nama || 'Class'}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* Header: Student Selector & Info & Top Actions */}
            <div
              style={{
                background: isDark ? 'rgba(39, 39, 42, 0.6)' : '#F9FAFB',
                border: `1px solid ${borderColor}`,
                borderRadius: '8px',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '16px'
              }}
            >
              {/* Left: Student & Class Info */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '240px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: textPrimary }}>
                    Name :
                  </span>
                  <div style={{ minWidth: '220px', maxWidth: '320px' }}>
                    <select
                      value={nurserySelectedStudentId || ''}
                      onChange={(e) => handleChangeNurseryStudent(e.target.value)}
                      style={{
                        ...selectStyle,
                        width: '100%',
                        padding: '6px 10px',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      {classStudents.length === 0 ? (
                        <option value="">No students in this class</option>
                      ) : (
                        classStudents.map(s => (
                          <option key={s.user_id} value={s.user_id.toString()}>
                            {s.user_nama_depan} {s.user_nama_belakang}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                <div style={{ fontSize: '12.5px', color: textSecondary }}>
                  <strong style={{ color: textPrimary }}>Grade :</strong> {currentSelectedClassObj?.kelas_nama}
                </div>
              </div>

              {/* Right: Status Indicator & Action Buttons (Print, Close, Save) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                {/* Status Indicator */}
                <div style={{ marginRight: '2px' }}>
                  {nurseryHasUnsavedChanges ? (
                    <span style={{ fontSize: '12px', fontWeight: 600, color: '#D97706', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#F59E0B', display: 'inline-block' }} />
                      Unsaved changes detected
                    </span>
                  ) : (
                    <span style={{ fontSize: '12px', color: textSecondary, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <FontAwesomeIcon icon={faCheckCircle} style={{ color: isDark ? '#4ADE80' : '#15803D' }} />
                      All changes are up to date.
                    </span>
                  )}
                </div>

                {/* Print Button */}
                <Button
                  type="button"
                  onClick={handleOpenNurseryPrintModal}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 13px',
                    background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF',
                    border: `1px solid ${isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE'}`,
                    color: isDark ? '#93C5FD' : '#1D4ED8',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '12px',
                    cursor: 'pointer'
                  }}
                >
                  <FontAwesomeIcon icon={faPrint} />
                  <span>Print Learning Progression</span>
                </Button>

                {/* Close Button */}
                <Button
                  type="button"
                  onClick={() => {
                    if (nurseryHasUnsavedChanges) {
                      if (!confirm('You have unsaved changes. Are you sure you want to close?')) return
                    }
                    setShowNurseryMilestoneModal(false)
                  }}
                  style={{
                    background: isDark ? '#27272A' : '#F4F4F5',
                    color: textPrimary,
                    border: `1px solid ${borderColor}`,
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '7px 15px',
                    borderRadius: '6px',
                    cursor: 'pointer'
                  }}
                >
                  Close
                </Button>

                {/* Save Progress Button */}
                <Button
                  type="button"
                  onClick={handleSaveNurseryScores}
                  disabled={nurseryScoresSaving || nurseryScoresLoading || nurseryMilestoneAreas.length === 0}
                  style={{
                    background: '#F59E0B',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '7px 18px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 2px 6px rgba(245, 158, 11, 0.3)',
                    opacity: (nurseryScoresSaving || nurseryScoresLoading || nurseryMilestoneAreas.length === 0) ? 0.5 : 1
                  }}
                >
                  {nurseryScoresSaving ? (
                    <>
                      <FontAwesomeIcon icon={faSpinner} spin />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <FontAwesomeIcon icon={faSave} />
                      <span>Save Progress</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            {/* Rubric / Legend Card (from user reference image) */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '12px',
                padding: '12px 16px',
                borderRadius: '8px',
                background: isDark ? 'rgba(39, 39, 42, 0.4)' : '#FFFFFF',
                border: `1px solid ${borderColor}`,
                fontSize: '11px'
              }}
            >
              {/* Not Assessed */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ display: 'inline-flex', border: '1px solid #4B5563', borderRadius: '2px', overflow: 'hidden', marginTop: '2px' }}>
                  <span style={{ width: '13px', height: '13px', background: isDark ? '#3F3F46' : '#E5E7EB', borderRight: '1px solid #4B5563' }} />
                  <span style={{ width: '13px', height: '13px', background: isDark ? '#3F3F46' : '#E5E7EB', borderRight: '1px solid #4B5563' }} />
                  <span style={{ width: '13px', height: '13px', background: isDark ? '#3F3F46' : '#E5E7EB' }} />
                </div>
                <div>
                  <strong style={{ color: textPrimary }}>: Not Assessed</strong>
                  <div style={{ fontSize: '10px', color: textSecondary, fontStyle: 'italic' }}>
                    The skill has not been assessed yet.
                  </div>
                </div>
              </div>

              {/* Beginning */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ display: 'inline-flex', border: '1px solid #4B5563', borderRadius: '2px', overflow: 'hidden', marginTop: '2px' }}>
                  <span style={{ width: '13px', height: '13px', background: '#FEF08A', borderRight: '1px solid #4B5563' }} />
                  <span style={{ width: '13px', height: '13px', background: isDark ? '#3F3F46' : '#E5E7EB', borderRight: '1px solid #4B5563' }} />
                  <span style={{ width: '13px', height: '13px', background: isDark ? '#3F3F46' : '#E5E7EB' }} />
                </div>
                <div>
                  <strong style={{ color: textPrimary }}>: Beginning</strong>
                  <div style={{ fontSize: '10px', color: textSecondary, fontStyle: 'italic' }}>
                    Has not yet shown the skill or just starting.
                  </div>
                </div>
              </div>

              {/* In Progress */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ display: 'inline-flex', border: '1px solid #4B5563', borderRadius: '2px', overflow: 'hidden', marginTop: '2px' }}>
                  <span style={{ width: '13px', height: '13px', background: '#FEF08A', borderRight: '1px solid #4B5563' }} />
                  <span style={{ width: '13px', height: '13px', background: '#FEF08A', borderRight: '1px solid #4B5563' }} />
                  <span style={{ width: '13px', height: '13px', background: isDark ? '#3F3F46' : '#E5E7EB' }} />
                </div>
                <div>
                  <strong style={{ color: textPrimary }}>: In Progress</strong>
                  <div style={{ fontSize: '10px', color: textSecondary, fontStyle: 'italic' }}>
                    Demonstrates the skill with help or inconsistently.
                  </div>
                </div>
              </div>

              {/* Achieved */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ display: 'inline-flex', border: '1px solid #4B5563', borderRadius: '2px', overflow: 'hidden', marginTop: '2px' }}>
                  <span style={{ width: '13px', height: '13px', background: '#FEF08A', borderRight: '1px solid #4B5563' }} />
                  <span style={{ width: '13px', height: '13px', background: '#FEF08A', borderRight: '1px solid #4B5563' }} />
                  <span style={{ width: '13px', height: '13px', background: '#FEF08A' }} />
                </div>
                <div>
                  <strong style={{ color: textPrimary }}>: Achieved</strong>
                  <div style={{ fontSize: '10px', color: textSecondary, fontStyle: 'italic' }}>
                    Demonstrates the skill independently and consistently.
                  </div>
                </div>
              </div>
            </div>

            {/* Assessment Matrix Table */}
            <div
              style={{
                overflowX: 'auto',
                border: `1px solid ${borderColor}`,
                borderRadius: '8px',
                background: cardBg,
                maxHeight: '480px'
              }}
            >
              {nurseryScoresLoading ? (
                <div style={{ padding: '48px', textAlign: 'center', color: textSecondary }}>
                  <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '22px', marginBottom: '10px', color: '#F59E0B' }} />
                  <p style={{ margin: 0, fontSize: '13px' }}>Loading learning progression &amp; student scores...</p>
                </div>
              ) : nurseryMilestoneAreas.length === 0 ? (
                <div style={{ padding: '48px', textAlign: 'center', color: textSecondary }}>
                  <FontAwesomeIcon icon={faSeedling} style={{ fontSize: '32px', marginBottom: '12px', opacity: 0.3 }} />
                  <h4 style={{ margin: '0 0 6px 0', fontSize: '15px', fontWeight: 600, color: textPrimary }}>
                    No Area of Development Configured
                  </h4>
                  <p style={{ margin: '0 0 16px 0', fontSize: '13px', maxWidth: '380px', marginInline: 'auto' }}>
                    This class does not have any developmental areas or criteria set up yet.
                  </p>
                  <Link
                    href="/data/class"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      background: '#F59E0B',
                      color: '#FFFFFF',
                      borderRadius: '6px',
                      fontWeight: 600,
                      fontSize: '12px',
                      textDecoration: 'none'
                    }}
                  >
                    <span>Configure in /data/class →</span>
                  </Link>
                </div>
              ) : !nurserySelectedStudentId ? (
                <div style={{ padding: '48px', textAlign: 'center', color: textSecondary }}>
                  <p style={{ margin: 0, fontSize: '13px' }}>Please select a student from the dropdown above to view scores.</p>
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: isDark ? '#27272A' : '#F4F4F5', borderBottom: `2px solid ${borderColor}` }}>
                      <th style={{ padding: '12px 16px', textAlign: 'left', fontWeight: 700, color: textPrimary, width: '56%' }}>
                        Term Developmental Milestone
                      </th>
                      {[1, 2, 3, 4].map(tNum => (
                        <th key={tNum} style={{ padding: '12px 8px', textAlign: 'center', fontWeight: 700, color: textPrimary, width: '11%' }}>
                          Term {tNum}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {nurseryMilestoneAreas.map((area, aIdx) => (
                      <React.Fragment key={area.area_id || aIdx}>
                        {/* Area of Development Group Header */}
                        <tr style={{ background: isDark ? 'rgba(39, 39, 42, 0.4)' : '#FAF9F5', borderTop: `1px solid ${borderColor}`, borderBottom: `1px solid ${borderColor}` }}>
                          <td
                            colSpan={5}
                            style={{
                              padding: '10px 16px',
                              fontWeight: 700,
                              fontSize: '13px',
                              color: textPrimary
                            }}
                          >
                            {aIdx + 1}. {area.area_name}
                          </td>
                        </tr>

                        {/* Criteria Rows */}
                        {(area.criteria || []).map((crit, cIdx) => {
                          const letter = String.fromCharCode(97 + cIdx) // 'a', 'b', 'c', ...
                          return (
                            <tr
                              key={crit.criteria_id || cIdx}
                              style={{
                                borderBottom: `1px solid ${borderColor}`,
                                transition: 'background-color 0.1s ease'
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.background = isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)'
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.background = 'transparent'
                              }}
                            >
                              {/* Milestone Statement & Translation */}
                              <td style={{ padding: '10px 16px', verticalAlign: 'top' }}>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                                  <span style={{ fontWeight: 600, color: textSecondary, minWidth: '18px' }}>
                                    {letter}.
                                  </span>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                    <span style={{ color: textPrimary, lineHeight: 1.4 }}>
                                      {crit.criteria_text}
                                    </span>
                                    {crit.criteria_translation && (
                                      <span style={{ fontSize: '11.5px', color: textSecondary, fontStyle: 'italic', lineHeight: 1.3 }}>
                                        {crit.criteria_translation}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* Terms 1 to 4: 3-Box Clickable Component */}
                              {[1, 2, 3, 4].map(tNum => {
                                const score = nurseryStudentScores[`${crit.criteria_id}_${tNum}`] || 0
                                let prevScore = 0
                                for (let p = 1; p < tNum; p++) {
                                  const ps = nurseryStudentScores[`${crit.criteria_id}_${p}`] || 0
                                  if (ps > prevScore) prevScore = ps
                                }
                                return (
                                  <td
                                    key={tNum}
                                    style={{
                                      padding: '10px 8px',
                                      textAlign: 'center',
                                      verticalAlign: 'middle'
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        border: '1px solid #4B5563',
                                        borderRadius: '3px',
                                        overflow: 'hidden',
                                        cursor: 'pointer',
                                        boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                                        userSelect: 'none'
                                      }}
                                      title={prevScore > 0 ? `Term ${tNum} - Score: ${score}/3 (Minimum ${prevScore} from previous Term)` : `Term ${tNum} - Score: ${score}/3`}
                                    >
                                      {[1, 2, 3].map(boxNum => {
                                        const isFilled = score >= boxNum
                                        const isLocked = boxNum < prevScore
                                        return (
                                          <div
                                            key={boxNum}
                                            onClick={() => handleToggleScore(crit.criteria_id, tNum, boxNum)}
                                            title={isLocked ? `Cannot be set to ${boxNum} because the previous Term is ${prevScore}` : `Term ${tNum} - ${boxNum}/3`}
                                            style={{
                                              width: '18px',
                                              height: '18px',
                                              background: isFilled ? '#FEF08A' : (isDark ? '#3F3F46' : '#E5E7EB'),
                                              borderRight: boxNum < 3 ? '1px solid #4B5563' : 'none',
                                              cursor: isLocked ? 'not-allowed' : 'pointer',
                                              opacity: isLocked && !isFilled ? 0.4 : 1,
                                              transition: 'all 0.1s ease'
                                            }}
                                            onMouseEnter={(e) => {
                                              if (!isLocked) e.currentTarget.style.filter = 'brightness(1.15)'
                                            }}
                                            onMouseLeave={(e) => {
                                              e.currentTarget.style.filter = 'none'
                                            }}
                                          />
                                        )
                                      })}
                                    </div>
                                  </td>
                                )
                              })}
                            </tr>
                          )
                        })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Suggestion to Move Forward Section (Per Term 1-4) */}
            {nurserySelectedStudentId && nurseryMilestoneAreas.length > 0 && !nurseryScoresLoading && (
              <div
                style={{
                  background: isDark ? 'rgba(39, 39, 42, 0.4)' : '#FFFFFF',
                  border: `1px solid ${borderColor}`,
                  borderRadius: '8px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <label style={{ fontSize: '13px', fontWeight: 700, color: textPrimary, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>Suggestion(s) to move forward:</span>
                    </label>
                    <div style={{ display: 'inline-flex', gap: '4px', padding: '2px', borderRadius: '6px', background: isDark ? '#18181B' : '#F4F4F5', border: `1px solid ${borderColor}` }}>
                      {[1, 2, 3, 4].map((t) => {
                        const isActive = nurserySuggestionTerm === t
                        const hasContent = (nurseryStudentSuggestions[t] || '').trim().length > 0
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setNurserySuggestionTerm(t)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '4px',
                              border: 'none',
                              fontSize: '11.5px',
                              fontWeight: isActive ? 700 : 500,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              background: isActive ? (isDark ? '#27272A' : '#FFFFFF') : 'transparent',
                              color: isActive ? textPrimary : textSecondary,
                              boxShadow: isActive ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <span>Term {t}</span>
                            {hasContent && (
                              <span
                                style={{
                                  width: '6px',
                                  height: '6px',
                                  borderRadius: '9999px',
                                  background: '#10B981',
                                  display: 'inline-block'
                                }}
                                title={`Term ${t} has suggestion text`}
                              />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <span style={{ fontSize: '11px', color: textSecondary }}>
                    Will be printed on the final page for <strong>Term {nurserySuggestionTerm}</strong>.
                  </span>
                </div>

                {nurserySuggestionMissingTermCol && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: '6px',
                      background: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB',
                      border: `1px solid ${isDark ? '#78350F' : '#FCD34D'}`,
                      color: isDark ? '#FCD34D' : '#92400E',
                      fontSize: '11.5px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      flexWrap: 'wrap'
                    }}
                  >
                    <span>
                      Kolom <code>term</code> belum ada di tabel <code>nursery_student_suggestion</code>. Jalankan <code>migrations/add-term-to-nursery-student-suggestion.sql</code> di Supabase SQL Editor untuk menyimpan Term 2–4.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const sql = `ALTER TABLE public.nursery_student_suggestion ADD COLUMN IF NOT EXISTS term SMALLINT NOT NULL DEFAULT 1;\nDO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_nursery_suggestion_term') THEN ALTER TABLE public.nursery_student_suggestion ADD CONSTRAINT chk_nursery_suggestion_term CHECK (term BETWEEN 1 AND 4); END IF; END $$;\nALTER TABLE public.nursery_student_suggestion DROP CONSTRAINT IF EXISTS uq_nursery_student_class_suggestion;\nDO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_nursery_student_class_term_suggestion') THEN ALTER TABLE public.nursery_student_suggestion ADD CONSTRAINT uq_nursery_student_class_term_suggestion UNIQUE (kelas_id, student_user_id, term); END IF; END $$;`
                        navigator.clipboard.writeText(sql)
                        setCopiedNurseryTermSql(true)
                        setTimeout(() => setCopiedNurseryTermSql(false), 2500)
                      }}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '4px',
                        border: 'none',
                        background: isDark ? '#F59E0B' : '#92400E',
                        color: '#FFFFFF',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {copiedNurseryTermSql ? 'SQL Copied!' : 'Copy SQL Migration'}
                    </button>
                  </div>
                )}

                <textarea
                  rows={3}
                  value={nurseryStudentSuggestions[nurserySuggestionTerm] || ''}
                  onChange={(e) => {
                    const val = e.target.value
                    setNurseryStudentSuggestions(prev => ({
                      ...prev,
                      [nurserySuggestionTerm]: val
                    }))
                    setNurseryHasUnsavedChanges(true)
                  }}
                  placeholder={`Write developmental suggestions or recommendations for Term ${nurserySuggestionTerm}...`}
                  style={{
                    ...inputStyle,
                    width: '100%',
                    padding: '10px 12px',
                    fontSize: '12.5px',
                    lineHeight: 1.5,
                    borderRadius: '6px',
                    resize: 'vertical'
                  }}
                />
              </div>
            )}

          </div>
        </Modal>
      )}

      {/* NURSERY LEARNING PROGRESSION PRINT SETTINGS MODAL */}
      {showNurseryPrintModal && (
        <Modal
          isOpen={showNurseryPrintModal}
          onClose={() => {
            if (!nurseryIsPrinting) setShowNurseryPrintModal(false)
          }}
          title="Print Learning Progression"
          size="md"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* Print Scope */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: textPrimary, marginBottom: '8px' }}>
                Print Scope:
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    border: `1px solid ${nurseryPrintScope === 'single' ? '#F59E0B' : borderColor}`,
                    background: nurseryPrintScope === 'single' ? (isDark ? 'rgba(245, 158, 11, 0.15)' : '#FEF3C7') : 'transparent',
                    cursor: 'pointer',
                    fontSize: '13px'
                  }}
                >
                  <input
                    type="radio"
                    name="nurseryPrintScope"
                    value="single"
                    checked={nurseryPrintScope === 'single'}
                    onChange={() => setNurseryPrintScope('single')}
                  />
                  <div>
                    <strong style={{ color: textPrimary }}>Selected Student Only</strong>
                    <div style={{ fontSize: '11.5px', color: textSecondary }}>
                      {(() => {
                        const sel = classStudents.find(s => s.user_id.toString() === nurserySelectedStudentId)
                        return sel ? `${sel.user_nama_depan} ${sel.user_nama_belakang}` : (classStudents[0] ? `${classStudents[0].user_nama_depan} ${classStudents[0].user_nama_belakang}` : 'Current student')
                      })()}
                    </div>
                  </div>
                </label>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    border: `1px solid ${nurseryPrintScope === 'batch' ? '#F59E0B' : borderColor}`,
                    background: nurseryPrintScope === 'batch' ? (isDark ? 'rgba(245, 158, 11, 0.15)' : '#FEF3C7') : 'transparent',
                    cursor: 'pointer',
                    fontSize: '13px'
                  }}
                >
                  <input
                    type="radio"
                    name="nurseryPrintScope"
                    value="batch"
                    checked={nurseryPrintScope === 'batch'}
                    onChange={() => setNurseryPrintScope('batch')}
                  />
                  <div>
                    <strong style={{ color: textPrimary }}>All Students in Class (Batch Print)</strong>
                    <div style={{ fontSize: '11.5px', color: textSecondary }}>
                      Generate individual PDFs packaged as a ZIP archive for all {classStudents.length} students in {currentSelectedClassObj?.kelas_nama}
                    </div>
                  </div>
                </label>
              </div>
            </div>

            {/* Term Selection */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: textPrimary, marginBottom: '6px' }}>
                Term:
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                {[1, 2, 3, 4].map((t) => {
                  const isSelected = nurseryPrintTerm === t
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setNurseryPrintTerm(t)}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        border: `1.5px solid ${isSelected ? '#F59E0B' : borderColor}`,
                        background: isSelected ? (isDark ? 'rgba(245, 158, 11, 0.2)' : '#FEF3C7') : (isDark ? '#27272A' : '#FFFFFF'),
                        color: isSelected ? (isDark ? '#FDE68A' : '#92400E') : textPrimary,
                        fontWeight: isSelected ? 700 : 500,
                        fontSize: '12.5px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <input
                        type="radio"
                        name="nurseryTermSelection"
                        checked={isSelected}
                        onChange={() => setNurseryPrintTerm(t)}
                        style={{ accentColor: '#F59E0B', cursor: 'pointer', margin: 0 }}
                      />
                      <span>Term {t}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Date Range */}
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: textPrimary, marginBottom: '6px' }}>
                Date Range / Period:
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <span style={{ fontSize: '11.5px', color: textSecondary, display: 'block', marginBottom: '3px' }}>Start Date</span>
                  <input
                    type="date"
                    value={nurseryPrintStartDate}
                    onChange={(e) => setNurseryPrintStartDate(e.target.value)}
                    style={{
                      ...inputStyle,
                      width: '100%',
                      padding: '8px 10px',
                      fontSize: '12.5px'
                    }}
                  />
                </div>
                <div>
                  <span style={{ fontSize: '11.5px', color: textSecondary, display: 'block', marginBottom: '3px' }}>End Date</span>
                  <input
                    type="date"
                    value={nurseryPrintEndDate}
                    onChange={(e) => setNurseryPrintEndDate(e.target.value)}
                    style={{
                      ...inputStyle,
                      width: '100%',
                      padding: '8px 10px',
                      fontSize: '12.5px'
                    }}
                  />
                </div>
              </div>
              <div style={{ marginTop: '6px', fontSize: '11.5px', color: textSecondary }}>
                Printed Header: <span style={{ fontWeight: 600, color: textPrimary }}>{formatNurseryDatePreview(nurseryPrintStartDate, nurseryPrintEndDate, nurseryPrintTerm)}</span>
              </div>
            </div>

            {/* Progress status */}
            {nurseryIsPrinting && (
              <div style={{ padding: '10px 14px', borderRadius: '6px', background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF', border: '1px solid #BFDBFE', fontSize: '12px', color: isDark ? '#93C5FD' : '#1D4ED8', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FontAwesomeIcon icon={faSpinner} spin />
                <span>{nurseryPrintProgress.status || 'Generating PDF document, please wait...'}</span>
              </div>
            )}

            {/* Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '10px', borderTop: `1px solid ${borderColor}` }}>
              <Button
                type="button"
                onClick={() => setShowNurseryPrintModal(false)}
                disabled={nurseryIsPrinting}
                style={{
                  background: isDark ? '#27272A' : '#F4F4F5',
                  color: textPrimary,
                  border: `1px solid ${borderColor}`,
                  fontSize: '12.5px',
                  fontWeight: 600,
                  padding: '8px 16px',
                  borderRadius: '6px',
                  cursor: 'pointer'
                }}
              >
                Cancel
              </Button>

              <Button
                type="button"
                onClick={handleExecuteNurseryPrint}
                disabled={nurseryIsPrinting || classStudents.length === 0}
                style={{
                  background: '#F59E0B',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  padding: '8px 20px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 6px rgba(245, 158, 11, 0.3)',
                  opacity: (nurseryIsPrinting || classStudents.length === 0) ? 0.5 : 1
                }}
              >
                {nurseryIsPrinting ? (
                  <>
                    <FontAwesomeIcon icon={faSpinner} spin />
                    <span>Generating...</span>
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faPrint} />
                    <span>{nurseryPrintScope === 'batch' ? 'Download ZIP' : 'Download PDF'}</span>
                  </>
                )}
              </Button>
            </div>

          </div>
        </Modal>
      )}

      {/* PYP / Conversion Student Report Pop-up Preview Modal */}
      <PypReportPreviewModal
        isOpen={showPypPreviewModal}
        onClose={() => setShowPypPreviewModal(false)}
        classId={selectedClassId}
        className={currentSelectedClassObj?.kelas_nama || ''}
        isNursery={Boolean(currentSelectedClassObj?.is_nursery)}
        yearId={selectedYearId}
        yearName={selectedYear}
        semester={printModalSemester}
        initialStudentId={printSingleStudentId}
        initialReportType={printReportType}
        paperSize={printPaperSize}
        theme={theme}
        isDark={isDark}
      />

      {/* NOTIFICATION MODAL */}
      {notif.isOpen && (
        <NotificationModal
          isOpen={notif.isOpen}
          onClose={() => setNotif({ ...notif, isOpen: false })}
          title={notif.title}
          message={notif.message}
          type={notif.type}
        />
      )}

    </div>
  )
}
