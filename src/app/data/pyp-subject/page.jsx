'use client'

import { useState, useEffect, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/utils'
import { useTheme } from '@/lib/theme'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faBookOpen,
  faPlus,
  faSearch,
  faEdit,
  faTrash,
  faSpinner,
  faChevronDown,
  faChevronRight,
  faCopy,
  faCheckCircle,
  faExclamationTriangle,
  faDatabase,
  faCheck,
  faCheckSquare,
  faSquare,
  faChalkboardUser,
  faUsers
} from '@fortawesome/free-solid-svg-icons'
import { summarizeSubjectTeachers } from '../pyp/lib/pypSubjectAccess'

export default function PypSubjectManagementPage() {
  const { theme, isDark } = useTheme()

  // Primary Data States
  const [subjects, setSubjects] = useState([])
  const [subjectClasses, setSubjectClasses] = useState([])
  const [strands, setStrands] = useState([])
  const [strandClasses, setStrandClasses] = useState([])
  const [years, setYears] = useState([])
  const [pypClasses, setPypClasses] = useState([])
  const [teachersList, setTeachersList] = useState([])

  // Filter States
  const [selectedYearId, setSelectedYearId] = useState('')
  const [selectedClassId, setSelectedClassId] = useState('All')
  const [searchQuery, setSearchQuery] = useState('')
  const [expandedSubjects, setExpandedSubjects] = useState(new Set())
  const [loading, setLoading] = useState(true)
  const [dbSetupNeeded, setDbSetupNeeded] = useState(false)
  const [copiedSql, setCopiedSql] = useState(false)
  const [dbStrandClassSetupNeeded, setDbStrandClassSetupNeeded] = useState(false)
  const [copiedStrandClassSql, setCopiedStrandClassSql] = useState(false)
  const [dbConversionSetupNeeded, setDbConversionSetupNeeded] = useState(false)
  const [copiedConversionSql, setCopiedConversionSql] = useState(false)
  const [dbTeacherMappingSetupNeeded, setDbTeacherMappingSetupNeeded] = useState(false)
  const [copiedTeacherMappingSql, setCopiedTeacherMappingSql] = useState(false)
  const [dbIncludeHomeroomSetupNeeded, setDbIncludeHomeroomSetupNeeded] = useState(false)
  const [copiedIncludeHomeroomSql, setCopiedIncludeHomeroomSql] = useState(false)

  // Subject Modal State
  const [showSubjectModal, setShowSubjectModal] = useState(false)
  const [editingSubject, setEditingSubject] = useState(null)
  const [subjectAssignTab, setSubjectAssignTab] = useState('homeroom') // 'homeroom' | 'specific'
  const [subjectForm, setSubjectForm] = useState({
    year_id: '',
    homeroom_kelas_ids: [],
    specific_groups: [{ id: 'spec-1', teacher_user_id: '', teacher_user_id_2: '', include_homeroom: false, kelas_ids: [] }],
    name: '',
    code: '',
    description: '',
    order_index: 0,
    include_in_conversion: true
  })
  const [savingSubject, setSavingSubject] = useState(false)

  // Strand Modal State
  const [showStrandModal, setShowStrandModal] = useState(false)
  const [editingStrand, setEditingStrand] = useState(null)
  const [strandForm, setStrandForm] = useState({
    subject_id: '',
    name: '',
    description: '',
    order_index: 0,
    classAssignments: {} // { [kelas_id]: '1' | '2' | 'all' }
  })
  const [savingStrand, setSavingStrand] = useState(false)

  // Copy Curriculum Modal State
  const [showCopyModal, setShowCopyModal] = useState(false)
  const [copySourceYearId, setCopySourceYearId] = useState('')
  const [copyingCurriculum, setCopyingCurriculum] = useState(false)

  // Notifications
  const [toast, setToast] = useState(null)
  const showToast = (message, type = 'success') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 4000)
  }

  // 1. Fetch Academic Years
  const fetchYears = async () => {
    try {
      const { data, error } = await supabase
        .from('year')
        .select('year_id, year_name, start_date, end_date')
        .order('year_name', { ascending: false })

      if (error) throw error
      setYears(data || [])

      if (data && data.length > 0) {
        const today = new Date().toISOString().split('T')[0]
        const current = data.find(y => {
          const s = y.start_date ? y.start_date.split('T')[0] : ''
          const e = y.end_date ? y.end_date.split('T')[0] : ''
          return s <= today && today <= e
        })
        const targetId = current ? String(current.year_id) : String(data[0].year_id)
        setSelectedYearId(prev => prev || targetId)
      }
    } catch (err) {
      console.error('Error fetching academic years:', err)
    }
  }

  // 2. Fetch PYP Classes from /data/class (kelas table)
  const fetchPypClasses = async () => {
    try {
      const { data: unitsData, error: unitErr } = await supabase
        .from('unit')
        .select('unit_id, unit_name, is_pyp')
        .eq('is_pyp', true)

      if (unitErr) throw unitErr

      const pypUnitIds = (unitsData || []).map(u => u.unit_id)
      if (pypUnitIds.length === 0) return

      const { data: classesData, error: classErr } = await supabase
        .from('kelas')
        .select('kelas_id, kelas_nama, kelas_unit_id, kelas_year_id')
        .in('kelas_unit_id', pypUnitIds)
        .order('kelas_nama', { ascending: true })

      if (classErr) throw classErr
      setPypClasses(classesData || [])
    } catch (err) {
      console.error('Error fetching PYP classes from /data/class:', err)
    }
  }

  // 2b. Fetch active teaching/academic staff for specific subject teacher assignments
  const fetchTeachers = async () => {
    try {
      const [{ data: usersData, error: uErr }, { data: rolesData, error: rErr }] = await Promise.all([
        supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, user_role_id, is_active')
          .eq('is_active', true)
          .order('user_nama_depan', { ascending: true }),
        supabase
          .from('role')
          .select('role_id, role_name, is_teacher, is_admin, is_principal, is_curriculum, is_counselor, is_student')
      ])
      if (uErr || rErr) throw (uErr || rErr)

      const roleMap = new Map((rolesData || []).map(r => [Number(r.role_id), r]))
      const eligible = (usersData || [])
        .map(u => {
          const r = roleMap.get(Number(u.user_role_id))
          const isTeachingStaff = r
            ? (Boolean(r.is_teacher) || Boolean(r.is_admin) || Boolean(r.is_principal) || Boolean(r.is_curriculum) || Boolean(r.is_counselor)) && !r.is_student
            : false
          return {
            user_id: Number(u.user_id),
            fullName: `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.replace(/\s+/g, ' ').trim(),
            roleName: r?.role_name || '',
            isTeachingStaff
          }
        })
        .filter(u => u.isTeachingStaff && u.fullName)
        .sort((a, b) => a.fullName.localeCompare(b.fullName))

      setTeachersList(eligible)
    } catch (err) {
      console.warn('Error fetching teaching staff list:', err)
    }
  }

  // 3. Fetch PYP Subjects, Subject Classes Junction, & Strands
  const fetchSubjectsAndStrands = async () => {
    try {
      setLoading(true)

      // Fetch Subjects
      let subData = []
      try {
        subData = await fetchAllRows((from, to) =>
          supabase
            .from('pyp_subject')
            .select('*')
            .eq('is_active', true)
            .order('order_index', { ascending: true })
            .order('name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        )
      } catch (subError) {
        if (subError.code === '42P01' || subError.message?.includes('does not exist') || subError.message?.includes('relation "public.pyp_subject"')) {
          setDbSetupNeeded(true)
          setLoading(false)
          return
        }
        throw subError
      }

      setSubjects(subData)
      const missingConversionCol = subData.length > 0 && !('include_in_conversion' in subData[0])
      setDbConversionSetupNeeded(missingConversionCol)
      let missingTeacherCol = subData.length > 0 && !('teacher_mode' in subData[0])
      let missingIncludeHomeroomCol = false
      // Cards stay closed (collapsed) by default

      // Fetch Subject Classes Junction
      try {
        const scData = await fetchAllRows((from, to) =>
          supabase
            .from('pyp_subject_class')
            .select('*')
            .order('id', { ascending: true })
            .range(from, to)
        )
        setSubjectClasses(scData)
        if (scData.length > 0) {
          if (!('teacher_user_id' in scData[0])) missingTeacherCol = true
          if (!('include_homeroom' in scData[0])) missingIncludeHomeroomCol = true
        } else {
          if (!missingTeacherCol) {
            const { error: colProbeErr } = await supabase
              .from('pyp_subject_class')
              .select('teacher_user_id, teacher_user_id_2')
              .limit(1)
            if (colProbeErr && (colProbeErr.code === '42703' || colProbeErr.message?.includes('teacher_user_id'))) {
              missingTeacherCol = true
            }
          }
          const { error: ihProbeErr } = await supabase
            .from('pyp_subject_class')
            .select('include_homeroom')
            .limit(1)
          if (ihProbeErr && (ihProbeErr.code === '42703' || ihProbeErr.message?.includes('include_homeroom'))) {
            missingIncludeHomeroomCol = true
          }
        }
      } catch (scError) {
        if (scError.code === '42P01' || scError.message?.includes('does not exist') || scError.message?.includes('relation "public.pyp_subject_class"')) {
          setDbSetupNeeded(true)
        } else {
          console.warn('pyp_subject_class error:', scError)
        }
      }
      setDbTeacherMappingSetupNeeded(missingTeacherCol)
      setDbIncludeHomeroomSetupNeeded(missingIncludeHomeroomCol)

      // Fetch Master Strands
      try {
        const strData = await fetchAllRows((from, to) =>
          supabase
            .from('pyp_subject_strand')
            .select('*')
            .eq('is_active', true)
            .order('order_index', { ascending: true })
            .order('name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        )
        setStrands(strData)
      } catch (strError) {
        if (strError.code !== '42P01') throw strError
      }

      // Fetch Strict Per-Class Strand Junction (NO fallback)
      try {
        const stcData = await fetchAllRows((from, to) =>
          supabase
            .from('pyp_subject_strand_class')
            .select('id, strand_id, kelas_id, semester, order_index')
            .order('order_index', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        )
        setStrandClasses(stcData)
        setDbStrandClassSetupNeeded(false)
      } catch (stcError) {
        if (stcError.code === '42P01' || stcError.message?.includes('does not exist') || stcError.message?.includes('pyp_subject_strand_class')) {
          setDbStrandClassSetupNeeded(true)
          setStrandClasses([])
        } else {
          console.warn('pyp_subject_strand_class error:', stcError)
        }
      }
    } catch (err) {
      console.error('Error fetching PYP master data:', err)
      showToast(err.message || 'Failed to load data', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchYears()
    fetchPypClasses()
    fetchTeachers()
    fetchSubjectsAndStrands()
  }, [])

  // Teacher lookup map: user_id -> full name
  const userNameById = useMemo(() => {
    const map = new Map()
    for (const t of teachersList) {
      map.set(Number(t.user_id), t.fullName)
    }
    return map
  }, [teachersList])

  // Classes map for quick lookup
  const classesByIdMap = useMemo(() => {
    const map = new Map()
    for (const c of pypClasses) {
      map.set(Number(c.kelas_id), c)
    }
    return map
  }, [pypClasses])

  // Subject -> Set of Kelas IDs map & Subject -> Full junction rows map
  const { classesBySubjectMap, subjectClassRowsBySubjectMap } = useMemo(() => {
    const idMap = new Map()
    const rowMap = new Map()
    for (const sc of subjectClasses) {
      const sid = Number(sc.subject_id)
      const set = idMap.get(sid) || new Set()
      set.add(Number(sc.kelas_id))
      idMap.set(sid, set)
      const arr = rowMap.get(sid) || []
      arr.push(sc)
      rowMap.set(sid, arr)
    }
    return { classesBySubjectMap: idMap, subjectClassRowsBySubjectMap: rowMap }
  }, [subjectClasses])

  // Available classes for currently selected academic year
  const availableClasses = useMemo(() => {
    if (!selectedYearId) return pypClasses
    const scoped = pypClasses.filter(c => String(c.kelas_year_id) === String(selectedYearId))
    return scoped.length > 0 ? scoped : pypClasses
  }, [pypClasses, selectedYearId])

  // Classes for the year selected in subject form modal
  const formYearClasses = useMemo(() => {
    const targetYid = subjectForm.year_id || selectedYearId
    if (!targetYid) return pypClasses
    const scoped = pypClasses.filter(c => String(c.kelas_year_id) === String(targetYid))
    return scoped.length > 0 ? scoped : pypClasses
  }, [pypClasses, subjectForm.year_id, selectedYearId])

  // Toggle Subject Card Expand
  const toggleSubjectExpand = (subjId) => {
    setExpandedSubjects(prev => {
      const next = new Set(prev)
      if (next.has(subjId)) next.delete(subjId)
      else next.add(subjId)
      return next
    })
  }

  // Strand -> Array of Class Assignments & Pair Map (Strict per-class, NO fallback)
  const strandClassesByStrandMap = useMemo(() => {
    const map = new Map()
    for (const row of strandClasses) {
      const sid = Number(row.strand_id)
      if (!map.has(sid)) map.set(sid, [])
      map.get(sid).push(row)
    }
    return map
  }, [strandClasses])

  const strandClassByPairMap = useMemo(() => {
    const map = new Map()
    for (const row of strandClasses) {
      map.set(`${Number(row.strand_id)}_${Number(row.kelas_id)}`, row)
    }
    return map
  }, [strandClasses])

  // Filtered Strands by Subject (when a specific class is selected, strictly filter by pyp_subject_strand_class)
  const strandsBySubjectMap = useMemo(() => {
    const map = new Map()
    const filterByClass = selectedClassId && selectedClassId !== 'All'
    const targetKid = filterByClass ? Number(selectedClassId) : null

    for (const strand of strands) {
      const matchesSearch = !searchQuery.trim() || 
        strand.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
        (strand.description && strand.description.toLowerCase().includes(searchQuery.toLowerCase()))

      if (!matchesSearch) continue

      if (filterByClass) {
        const classMapping = strandClassByPairMap.get(`${Number(strand.id)}_${targetKid}`)
        if (!classMapping) continue // Strict per-class: NOT assigned to this class
        const list = map.get(strand.subject_id) || []
        list.push({
          ...strand,
          activeClassSemester: classMapping.semester || '1',
          activeClassOrderIndex: classMapping.order_index ?? strand.order_index ?? 0
        })
        map.set(strand.subject_id, list)
      } else {
        const list = map.get(strand.subject_id) || []
        list.push(strand)
        map.set(strand.subject_id, list)
      }
    }

    if (filterByClass) {
      for (const [sid, list] of map.entries()) {
        list.sort((a, b) => (a.activeClassOrderIndex ?? 0) - (b.activeClassOrderIndex ?? 0) || a.name.localeCompare(b.name))
      }
    }
    return map
  }, [strands, searchQuery, selectedClassId, strandClassByPairMap])

  // Filtered Subjects list (Scoped strictly to selected Academic Year AND Class)
  const filteredSubjects = useMemo(() => {
    let list = subjects

    // 1. Filter by Academic Year
    if (selectedYearId) {
      list = list.filter(s => String(s.year_id) === String(selectedYearId))
    }

    // 2. Filter by Class
    if (selectedClassId && selectedClassId !== 'All') {
      const targetKid = Number(selectedClassId)
      list = list.filter(s => {
        const classSet = classesBySubjectMap.get(s.id)
        if (!classSet || classSet.size === 0) return false
        return classSet.has(targetKid)
      })
    }

    // 3. Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      list = list.filter(s => {
        const nameMatch = s.name?.toLowerCase().includes(q)
        const codeMatch = s.code && s.code?.toLowerCase().includes(q)
        const descMatch = s.description && s.description?.toLowerCase().includes(q)
        
        // Match class names
        const classSet = classesBySubjectMap.get(s.id) || new Set()
        let classMatch = false
        for (const kid of classSet) {
          const cName = classesByIdMap.get(kid)?.kelas_nama || ''
          if (cName.toLowerCase().includes(q)) {
            classMatch = true
            break
          }
        }

        const strandMatch = (strandsBySubjectMap.get(s.id) || []).some(
          st => st.name?.toLowerCase().includes(q) || (st.description && st.description?.toLowerCase().includes(q))
        )
        return nameMatch || codeMatch || descMatch || classMatch || strandMatch
      })
    }

    return list
  }, [subjects, selectedYearId, selectedClassId, searchQuery, classesBySubjectMap, classesByIdMap, strandsBySubjectMap])

  // -------------------------------------------------------------
  // SUBJECT ACTIONS
  // -------------------------------------------------------------
  const handleOpenAddSubject = () => {
    setEditingSubject(null)
    const targetYid = selectedYearId || (years[0]?.year_id ? String(years[0].year_id) : '')
    
    // Classes for selected year
    const activeClasses = pypClasses.filter(c => String(c.kelas_year_id) === String(targetYid))
    const initialClasses = selectedClassId !== 'All' 
      ? [Number(selectedClassId)] 
      : activeClasses.map(c => Number(c.kelas_id))

    setSubjectAssignTab('homeroom')
    setSubjectForm({
      year_id: targetYid,
      homeroom_kelas_ids: initialClasses,
      specific_groups: [{ id: `spec-${Date.now()}`, teacher_user_id: '', teacher_user_id_2: '', include_homeroom: false, kelas_ids: [] }],
      name: '',
      code: '',
      description: '',
      order_index: filteredSubjects.length + 1,
      include_in_conversion: true
    })
    setShowSubjectModal(true)
  }

  const handleOpenEditSubject = (subj) => {
    setEditingSubject(subj)
    const rows = subjectClassRowsBySubjectMap.get(Number(subj.id)) || []
    const homeroomIds = []
    const groupsByTeacherPair = new Map()

    for (const r of rows) {
      const kid = Number(r.kelas_id)
      const t1 = r.teacher_user_id ? String(r.teacher_user_id) : ''
      const t2 = r.teacher_user_id_2 ? String(r.teacher_user_id_2) : ''
      const ih = Boolean(r.include_homeroom)
      if (t1 || t2) {
        const key = `${t1}_${t2}_${ih ? '1' : '0'}`
        if (!groupsByTeacherPair.has(key)) {
          groupsByTeacherPair.set(key, {
            id: `spec-${key}`,
            teacher_user_id: t1,
            teacher_user_id_2: t2,
            include_homeroom: ih,
            kelas_ids: []
          })
        }
        groupsByTeacherPair.get(key).kelas_ids.push(kid)
      } else {
        homeroomIds.push(kid)
      }
    }

    const specificGroups = Array.from(groupsByTeacherPair.values())
    setSubjectAssignTab(specificGroups.length > 0 && homeroomIds.length === 0 ? 'specific' : 'homeroom')

    setSubjectForm({
      year_id: subj.year_id ? String(subj.year_id) : '',
      homeroom_kelas_ids: homeroomIds,
      specific_groups: specificGroups.length > 0
        ? specificGroups
        : [{ id: `spec-${Date.now()}`, teacher_user_id: '', teacher_user_id_2: '', include_homeroom: false, kelas_ids: [] }],
      name: subj.name,
      code: subj.code || '',
      description: subj.description || '',
      order_index: subj.order_index ?? 0,
      include_in_conversion: subj.include_in_conversion !== false
    })
    setShowSubjectModal(true)
  }

  const handleToggleHomeroomClass = (rawKelasId) => {
    const kid = Number(rawKelasId)
    setSubjectForm(prev => {
      const exists = prev.homeroom_kelas_ids.some(id => Number(id) === kid)
      const nextHomeroom = exists
        ? prev.homeroom_kelas_ids.filter(id => Number(id) !== kid)
        : [...prev.homeroom_kelas_ids, kid]
      // Mutually exclusive: moving a class into Homeroom removes it from Specific groups
      const nextSpecific = exists
        ? prev.specific_groups
        : prev.specific_groups.map(g => ({
            ...g,
            kelas_ids: g.kelas_ids.filter(id => Number(id) !== kid)
          }))
      return { ...prev, homeroom_kelas_ids: nextHomeroom, specific_groups: nextSpecific }
    })
  }

  const handleSelectAllHomeroomClasses = () => {
    const allIds = formYearClasses.map(c => Number(c.kelas_id))
    setSubjectForm(prev => ({
      ...prev,
      homeroom_kelas_ids: allIds,
      specific_groups: prev.specific_groups.map(g => ({ ...g, kelas_ids: [] }))
    }))
  }

  const handleClearHomeroomClasses = () => {
    setSubjectForm(prev => ({
      ...prev,
      homeroom_kelas_ids: []
    }))
  }

  const handleUpdateSpecificGroupTeacher = (groupId, field, value) => {
    setSubjectForm(prev => ({
      ...prev,
      specific_groups: prev.specific_groups.map(g =>
        g.id === groupId ? { ...g, [field]: value } : g
      )
    }))
  }

  const handleToggleSpecificGroupClass = (groupId, rawKelasId) => {
    const kid = Number(rawKelasId)
    setSubjectForm(prev => {
      const targetGroup = prev.specific_groups.find(g => g.id === groupId)
      const alreadyInTarget = targetGroup?.kelas_ids.some(id => Number(id) === kid)

      const nextHomeroom = alreadyInTarget
        ? prev.homeroom_kelas_ids
        : prev.homeroom_kelas_ids.filter(id => Number(id) !== kid)

      const nextSpecific = prev.specific_groups.map(g => {
        if (g.id === groupId) {
          return {
            ...g,
            kelas_ids: alreadyInTarget
              ? g.kelas_ids.filter(id => Number(id) !== kid)
              : [...g.kelas_ids, kid]
          }
        }
        return {
          ...g,
          kelas_ids: alreadyInTarget ? g.kelas_ids : g.kelas_ids.filter(id => Number(id) !== kid)
        }
      })

      return { ...prev, homeroom_kelas_ids: nextHomeroom, specific_groups: nextSpecific }
    })
  }

  const handleSelectAllForSpecificGroup = (groupId, onlyUnassigned = false) => {
    setSubjectForm(prev => {
      const targetIds = formYearClasses
        .map(c => Number(c.kelas_id))
        .filter(kid => {
          if (!onlyUnassigned) return true
          const inHomeroom = prev.homeroom_kelas_ids.some(id => Number(id) === kid)
          const inOtherSpec = prev.specific_groups.some(g => g.id !== groupId && g.kelas_ids.some(id => Number(id) === kid))
          return !inHomeroom && !inOtherSpec
        })

      const targetSet = new Set(targetIds)
      return {
        ...prev,
        homeroom_kelas_ids: prev.homeroom_kelas_ids.filter(id => !targetSet.has(Number(id))),
        specific_groups: prev.specific_groups.map(g => {
          if (g.id === groupId) {
            return { ...g, kelas_ids: targetIds }
          }
          return { ...g, kelas_ids: g.kelas_ids.filter(id => !targetSet.has(Number(id))) }
        })
      }
    })
  }

  const handleClearSpecificGroupClasses = (groupId) => {
    setSubjectForm(prev => ({
      ...prev,
      specific_groups: prev.specific_groups.map(g =>
        g.id === groupId ? { ...g, kelas_ids: [] } : g
      )
    }))
  }

  const handleAddSpecificGroup = () => {
    setSubjectForm(prev => ({
      ...prev,
      specific_groups: [
        ...prev.specific_groups,
        { id: `spec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, teacher_user_id: '', teacher_user_id_2: '', include_homeroom: false, kelas_ids: [] }
      ]
    }))
  }

  const handleRemoveSpecificGroup = (groupId) => {
    setSubjectForm(prev => {
      const remaining = prev.specific_groups.filter(g => g.id !== groupId)
      return {
        ...prev,
        specific_groups: remaining.length > 0
          ? remaining
          : [{ id: `spec-${Date.now()}`, teacher_user_id: '', teacher_user_id_2: '', include_homeroom: false, kelas_ids: [] }]
      }
    })
  }

  const handleSaveSubject = async (e) => {
    e.preventDefault()
    if (!subjectForm.name.trim()) {
      showToast('Subject name is required', 'error')
      return
    }
    if (!subjectForm.year_id) {
      showToast('Academic year selection is required', 'error')
      return
    }

    const homeroomIds = [...new Set((subjectForm.homeroom_kelas_ids || []).map(Number).filter(Boolean))]
    const activeSpecificGroups = (subjectForm.specific_groups || []).filter(g => (g.kelas_ids || []).length > 0)

    if (homeroomIds.length === 0 && activeSpecificGroups.length === 0) {
      showToast('Pilih minimal satu kelas di Homeroom atau Specific Subject', 'error')
      return
    }

    const groupMissingTeacher = activeSpecificGroups.find(g => !g.teacher_user_id && !g.teacher_user_id_2)
    if (groupMissingTeacher) {
      setSubjectAssignTab('specific')
      showToast('Pilih nama guru terlebih dahulu untuk kelas yang dipilih di Specific Subject', 'error')
      return
    }

    const derivedMode =
      homeroomIds.length > 0 && activeSpecificGroups.length > 0
        ? 'mixed'
        : activeSpecificGroups.length > 0
          ? 'specific'
          : 'homeroom'

    try {
      setSavingSubject(true)
      const payload = {
        year_id: Number(subjectForm.year_id),
        name: subjectForm.name.trim(),
        code: subjectForm.code ? subjectForm.code.trim().toUpperCase() : null,
        description: subjectForm.description ? subjectForm.description.trim() : null,
        order_index: Number(subjectForm.order_index) || 0,
        ...(!dbConversionSetupNeeded ? { include_in_conversion: subjectForm.include_in_conversion !== false } : {}),
        ...(!dbTeacherMappingSetupNeeded ? { teacher_mode: derivedMode } : {}),
        updated_at: new Date().toISOString()
      }

      let subjectId = editingSubject?.id

      if (editingSubject) {
        const { error } = await supabase
          .from('pyp_subject')
          .update(payload)
          .eq('id', editingSubject.id)

        if (error) throw error
      } else {
        const { data: inserted, error } = await supabase
          .from('pyp_subject')
          .insert([payload])
          .select('id')
          .single()

        if (error) throw error
        subjectId = inserted.id
      }

      // Sync subject classes junction table
      if (subjectId) {
        // 1. Delete existing associations
        const { error: delErr } = await supabase
          .from('pyp_subject_class')
          .delete()
          .eq('subject_id', subjectId)

        if (delErr && (delErr.code === '42P01' || delErr.message?.includes('does not exist'))) {
          setDbSetupNeeded(true)
          throw new Error('Table pyp_subject_class does not exist yet. Please run the SQL schema in Supabase.')
        }

        // 2. Build unified rows from both Homeroom and Specific Subject groups
        const junctionRows = []
        const seenKelas = new Set()

        for (const kid of homeroomIds) {
          if (seenKelas.has(kid)) continue
          seenKelas.add(kid)
          junctionRows.push({
            subject_id: subjectId,
            kelas_id: kid,
            ...(!dbTeacherMappingSetupNeeded ? { teacher_user_id: null, teacher_user_id_2: null } : {}),
            ...(!dbIncludeHomeroomSetupNeeded ? { include_homeroom: false } : {})
          })
        }

        for (const g of activeSpecificGroups) {
          for (const rawKid of g.kelas_ids) {
            const kid = Number(rawKid)
            if (!kid || seenKelas.has(kid)) continue
            seenKelas.add(kid)
            junctionRows.push({
              subject_id: subjectId,
              kelas_id: kid,
              ...(!dbTeacherMappingSetupNeeded
                ? {
                    teacher_user_id: g.teacher_user_id ? Number(g.teacher_user_id) : null,
                    teacher_user_id_2: g.teacher_user_id_2 ? Number(g.teacher_user_id_2) : null
                  }
                : {}),
              ...(!dbIncludeHomeroomSetupNeeded ? { include_homeroom: Boolean(g.include_homeroom) } : {})
            })
          }
        }

        if (junctionRows.length > 0) {
          const { error: juncErr } = await supabase
            .from('pyp_subject_class')
            .insert(junctionRows)

          if (juncErr) {
            if (juncErr.code === '42P01' || juncErr.message?.includes('does not exist')) {
              setDbSetupNeeded(true)
              throw new Error('Table pyp_subject_class does not exist yet. Please run the SQL schema in Supabase.')
            }
            throw juncErr
          }
        }
      }

      showToast(editingSubject ? 'Subject updated successfully' : 'Subject created successfully')
      setShowSubjectModal(false)
      await fetchSubjectsAndStrands()
    } catch (err) {
      console.error('Error saving subject:', err)
      showToast(err.message || 'Failed to save subject', 'error')
    } finally {
      setSavingSubject(false)
    }
  }

  const handleDeleteSubject = async (subj) => {
    const strandCount = (strandsBySubjectMap.get(subj.id) || []).length
    const confirmText = strandCount > 0 
      ? `Are you sure you want to delete "${subj.name}" and all its ${strandCount} strands?` 
      : `Are you sure you want to delete "${subj.name}"?`

    if (!confirm(confirmText)) return

    try {
      const { error } = await supabase
        .from('pyp_subject')
        .delete()
        .eq('id', subj.id)

      if (error) throw error
      showToast('Subject deleted successfully')
      await fetchSubjectsAndStrands()
    } catch (err) {
      console.error('Error deleting subject:', err)
      showToast(err.message || 'Failed to delete subject', 'error')
    }
  }

  // -------------------------------------------------------------
  // STRAND ACTIONS (Master Strand PK + Strict Per-Class Junction)
  // -------------------------------------------------------------
  const getSubjectApplicableClasses = (subjectId) => {
    const classIdSet = classesBySubjectMap.get(Number(subjectId))
    if (classIdSet && classIdSet.size > 0) {
      return availableClasses.filter(c => classIdSet.has(Number(c.kelas_id)))
    }
    return availableClasses
  }

  const buildDefaultStrandAssignments = (subjectId) => {
    const applicable = getSubjectApplicableClasses(subjectId)
    const assignments = {}
    if (selectedClassId && selectedClassId !== 'All') {
      const targetKid = Number(selectedClassId)
      if (applicable.some(c => Number(c.kelas_id) === targetKid)) {
        assignments[targetKid] = '1'
        return assignments
      }
    }
    for (const c of applicable) {
      assignments[Number(c.kelas_id)] = '1'
    }
    return assignments
  }

  const handleOpenAddStrand = (subjectId) => {
    setEditingStrand(null)
    setExpandedSubjects(prev => new Set(prev).add(subjectId))
    const existingStrands = strandsBySubjectMap.get(subjectId) || []
    setStrandForm({
      subject_id: subjectId,
      name: '',
      description: '',
      order_index: existingStrands.length + 1,
      classAssignments: buildDefaultStrandAssignments(subjectId)
    })
    setShowStrandModal(true)
  }

  const handleOpenEditStrand = (strand) => {
    setEditingStrand(strand)
    setExpandedSubjects(prev => new Set(prev).add(strand.subject_id))
    const existingClassRows = strandClassesByStrandMap.get(Number(strand.id)) || []
    const assignments = {}
    for (const row of existingClassRows) {
      assignments[Number(row.kelas_id)] = row.semester || '1'
    }
    setStrandForm({
      subject_id: strand.subject_id,
      name: strand.name,
      description: strand.description || '',
      order_index: strand.order_index ?? 0,
      classAssignments: assignments
    })
    setShowStrandModal(true)
  }

  const handleToggleStrandClass = (rawKelasId) => {
    const kid = Number(rawKelasId)
    setStrandForm(prev => {
      const next = { ...(prev.classAssignments || {}) }
      if (next[kid] !== undefined) delete next[kid]
      else next[kid] = '1'
      return { ...prev, classAssignments: next }
    })
  }

  const handleSetStrandClassSemester = (rawKelasId, sem) => {
    const kid = Number(rawKelasId)
    setStrandForm(prev => ({
      ...prev,
      classAssignments: {
        ...(prev.classAssignments || {}),
        [kid]: sem
      }
    }))
  }

  const handleBulkStrandClasses = (action, semesterVal = '1') => {
    const applicable = getSubjectApplicableClasses(strandForm.subject_id)
    setStrandForm(prev => {
      const current = { ...(prev.classAssignments || {}) }
      if (action === 'select_all') {
        const next = {}
        for (const c of applicable) {
          const kid = Number(c.kelas_id)
          next[kid] = current[kid] || '1'
        }
        return { ...prev, classAssignments: next }
      }
      if (action === 'deselect_all') {
        return { ...prev, classAssignments: {} }
      }
      if (action === 'set_checked_semester') {
        const next = {}
        for (const [kid, _] of Object.entries(current)) {
          next[kid] = semesterVal
        }
        return { ...prev, classAssignments: next }
      }
      return prev
    })
  }

  const handleSaveStrand = async (e) => {
    e.preventDefault()
    if (!strandForm.name.trim()) {
      showToast('Strand name is required', 'error')
      return
    }
    if (!strandForm.subject_id) {
      showToast('Subject selection is required', 'error')
      return
    }
    const assignmentEntries = Object.entries(strandForm.classAssignments || {})
    if (assignmentEntries.length === 0) {
      showToast('Please select at least one class for this strand', 'error')
      return
    }

    try {
      setSavingStrand(true)
      const nowIso = new Date().toISOString()
      const payload = {
        subject_id: Number(strandForm.subject_id),
        name: strandForm.name.trim(),
        description: strandForm.description ? strandForm.description.trim() : null,
        order_index: Number(strandForm.order_index) || 0,
        updated_at: nowIso
      }

      let savedStrandId = editingStrand?.id
      if (editingStrand) {
        const { error } = await supabase
          .from('pyp_subject_strand')
          .update(payload)
          .eq('id', editingStrand.id)

        if (error) throw error
      } else {
        const { data: insertedStrand, error } = await supabase
          .from('pyp_subject_strand')
          .insert([{ ...payload, is_active: true }])
          .select('id')
          .single()

        if (error) throw error
        savedStrandId = insertedStrand.id
      }

      // Sync pyp_subject_strand_class strictly (zero fallback)
      const desiredClassIds = new Set(assignmentEntries.map(([kid]) => Number(kid)))
      const previousRows = editingStrand ? (strandClassesByStrandMap.get(Number(savedStrandId)) || []) : []
      const removedClassIds = previousRows
        .map(r => Number(r.kelas_id))
        .filter(kid => !desiredClassIds.has(kid))

      if (removedClassIds.length > 0) {
        const { error: delErr } = await supabase
          .from('pyp_subject_strand_class')
          .delete()
          .eq('strand_id', savedStrandId)
          .in('kelas_id', removedClassIds)
        if (delErr) throw delErr
      }

      const upsertRows = assignmentEntries.map(([kid, sem]) => ({
        strand_id: savedStrandId,
        kelas_id: Number(kid),
        semester: sem || '1',
        order_index: Number(strandForm.order_index) || 0,
        updated_at: nowIso
      }))

      const { error: upErr } = await supabase
        .from('pyp_subject_strand_class')
        .upsert(upsertRows, { onConflict: 'strand_id,kelas_id' })

      if (upErr) {
        if (upErr.code === '42P01' || upErr.message?.includes('pyp_subject_strand_class')) {
          setDbStrandClassSetupNeeded(true)
          throw new Error('Table pyp_subject_strand_class does not exist yet. Please run the SQL migration first.')
        }
        throw upErr
      }

      showToast(editingStrand ? 'Strand & class mappings updated' : 'Strand created & mapped to selected classes')
      setShowStrandModal(false)
      if (strandForm.subject_id) {
        setExpandedSubjects(prev => new Set(prev).add(Number(strandForm.subject_id)))
      }
      await fetchSubjectsAndStrands()
    } catch (err) {
      console.error('Error saving strand:', err)
      showToast(err.message || 'Failed to save strand', 'error')
    } finally {
      setSavingStrand(false)
    }
  }

  const handleDeleteStrand = async (strand) => {
    if (!confirm(`Are you sure you want to delete strand "${strand.name}"?`)) return

    try {
      const { error } = await supabase
        .from('pyp_subject_strand')
        .delete()
        .eq('id', strand.id)

      if (error) throw error
      showToast('Strand deleted successfully')
      await fetchSubjectsAndStrands()
    } catch (err) {
      console.error('Error deleting strand:', err)
      showToast(err.message || 'Failed to delete strand', 'error')
    }
  }

  // -------------------------------------------------------------
  // COPY CURRICULUM FROM PREVIOUS YEAR
  // -------------------------------------------------------------
  const handleCopyCurriculumFromYear = async () => {
    if (!copySourceYearId || !selectedYearId) {
      showToast('Please select source and target academic years', 'error')
      return
    }
    if (copySourceYearId === selectedYearId) {
      showToast('Source and Target years cannot be the same', 'error')
      return
    }

    try {
      setCopyingCurriculum(true)
      
      // 1. Fetch subjects from source year
      const { data: sourceSubjects, error: subErr } = await supabase
        .from('pyp_subject')
        .select('*')
        .eq('year_id', Number(copySourceYearId))
        .eq('is_active', true)

      if (subErr) throw subErr

      if (!sourceSubjects || sourceSubjects.length === 0) {
        showToast('No subjects found in the selected source academic year', 'error')
        return
      }

      const sourceSubjectIds = sourceSubjects.map(s => s.id)

      // 2. Fetch strands & class associations
      const [strRes, scRes] = await Promise.all([
        supabase.from('pyp_subject_strand').select('*').in('subject_id', sourceSubjectIds).eq('is_active', true),
        supabase.from('pyp_subject_class').select('*').in('subject_id', sourceSubjectIds)
      ])

      const sourceStrands = strRes.data || []
      const sourceSC = scRes.data || []

      let sourceStrandClasses = []
      if (sourceStrands.length > 0) {
        try {
          sourceStrandClasses = await fetchAllRows((from, to) =>
            supabase
              .from('pyp_subject_strand_class')
              .select('strand_id, kelas_id, semester, order_index')
              .in('strand_id', sourceStrands.map(s => s.id))
              .range(from, to)
          )
        } catch (_) {
          sourceStrandClasses = []
        }
      }

      let totalSubjectsCreated = 0
      let totalStrandsCreated = 0

      // Map target year classes by name for seamless class re-linking
      const targetYearClasses = pypClasses.filter(c => String(c.kelas_year_id) === String(selectedYearId))
      const targetClassByName = new Map()
      for (const tc of targetYearClasses) {
        targetClassByName.set(tc.kelas_nama.toLowerCase(), Number(tc.kelas_id))
      }

      // 3. Clone each subject into target year
      for (const sourceSubj of sourceSubjects) {
        const { data: newSubjData, error: insSubjErr } = await supabase
          .from('pyp_subject')
          .insert([{
            year_id: Number(selectedYearId),
            name: sourceSubj.name,
            code: sourceSubj.code || null,
            description: sourceSubj.description || null,
            order_index: sourceSubj.order_index ?? 0,
            ...(!dbConversionSetupNeeded ? { include_in_conversion: sourceSubj.include_in_conversion !== false } : {}),
            is_active: true,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }])
          .select('id')
          .single()

        if (insSubjErr) throw insSubjErr
        totalSubjectsCreated++
        const newSubjId = newSubjData.id

        // Re-link classes
        const matchingSC = sourceSC.filter(sc => sc.subject_id === sourceSubj.id)
        if (matchingSC.length > 0) {
          const newJunctions = []
          for (const oldSc of matchingSC) {
            const oldClassName = classesByIdMap.get(Number(oldSc.kelas_id))?.kelas_nama?.toLowerCase()
            const targetKid = oldClassName ? targetClassByName.get(oldClassName) : null
            if (targetKid) {
              newJunctions.push({ subject_id: newSubjId, kelas_id: targetKid })
            }
          }
          if (newJunctions.length > 0) {
            await supabase.from('pyp_subject_class').insert(newJunctions)
          }
        }

        // Re-create strands and their per-class assignments
        const matchingStrands = sourceStrands.filter(s => s.subject_id === sourceSubj.id)
        if (matchingStrands.length > 0) {
          const nowIso = new Date().toISOString()
          const strandClones = matchingStrands.map(str => ({
            subject_id: newSubjId,
            name: str.name,
            description: str.description || null,
            order_index: str.order_index ?? 0,
            is_active: true,
            created_at: nowIso,
            updated_at: nowIso
          }))

          const { data: insertedStrands, error: insStrErr } = await supabase
            .from('pyp_subject_strand')
            .insert(strandClones)
            .select('id')

          if (insStrErr) throw insStrErr
          totalStrandsCreated += strandClones.length

          if (insertedStrands && insertedStrands.length === matchingStrands.length) {
            const stcClones = []
            matchingStrands.forEach((oldStr, idx) => {
              const newStrId = insertedStrands[idx]?.id
              if (!newStrId) return
              const oldMappings = sourceStrandClasses.filter(m => Number(m.strand_id) === Number(oldStr.id))
              for (const om of oldMappings) {
                const oldClassName = classesByIdMap.get(Number(om.kelas_id))?.kelas_nama?.toLowerCase()
                const targetKid = oldClassName ? targetClassByName.get(oldClassName) : null
                if (targetKid) {
                  stcClones.push({
                    strand_id: newStrId,
                    kelas_id: targetKid,
                    semester: om.semester || '1',
                    order_index: om.order_index ?? oldStr.order_index ?? 0,
                    updated_at: nowIso
                  })
                }
              }
            })
            if (stcClones.length > 0) {
              await supabase.from('pyp_subject_strand_class').insert(stcClones)
            }
          }
        }
      }

      showToast(`Successfully copied ${totalSubjectsCreated} subjects & ${totalStrandsCreated} strands into selected academic year!`)
      setShowCopyModal(false)
      await fetchSubjectsAndStrands()
    } catch (err) {
      console.error('Error copying curriculum:', err)
      showToast(err.message || 'Failed to copy curriculum', 'error')
    } finally {
      setCopyingCurriculum(false)
    }
  }

  // SQL Schema Script string for 1-click copy
  const SQL_SCHEMA_STRING = `-- ==============================================================================
-- 1. CREATE JUNCTION TABLE pyp_subject_class
-- Copy & Run in Supabase SQL Editor
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.pyp_subject_class (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    subject_id BIGINT NOT NULL REFERENCES public.pyp_subject(id) ON DELETE CASCADE,
    kelas_id BIGINT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_pyp_subject_class UNIQUE (subject_id, kelas_id)
);

CREATE INDEX IF NOT EXISTS idx_pyp_subj_class_subj ON public.pyp_subject_class(subject_id);
CREATE INDEX IF NOT EXISTS idx_pyp_subj_class_kelas ON public.pyp_subject_class(kelas_id);

ALTER TABLE public.pyp_subject_class ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read access to pyp_subject_class" ON public.pyp_subject_class;
CREATE POLICY "Allow read access to pyp_subject_class" ON public.pyp_subject_class FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow full access to pyp_subject_class" ON public.pyp_subject_class;
CREATE POLICY "Allow full access to pyp_subject_class" ON public.pyp_subject_class FOR ALL USING (true) WITH CHECK (true);
`

  const handleCopySql = () => {
    navigator.clipboard.writeText(SQL_SCHEMA_STRING)
    setCopiedSql(true)
    setTimeout(() => setCopiedSql(false), 3000)
    showToast('SQL Schema copied to clipboard!')
  }

  const SQL_STRAND_CLASS_SCHEMA_STRING = `-- ==============================================================================
-- CREATE JUNCTION TABLE pyp_subject_strand_class
-- Strict per-class strand assignment & semester applicability (NO fallback)
-- Copy & Run in Supabase SQL Editor
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.pyp_subject_strand_class (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    strand_id BIGINT NOT NULL REFERENCES public.pyp_subject_strand(id) ON DELETE CASCADE,
    kelas_id BIGINT NOT NULL REFERENCES public.kelas(kelas_id) ON DELETE CASCADE,
    semester VARCHAR(20) NOT NULL DEFAULT '1',
    order_index INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_pyp_subject_strand_class UNIQUE (strand_id, kelas_id)
);

CREATE INDEX IF NOT EXISTS idx_pyp_strand_class_strand ON public.pyp_subject_strand_class(strand_id);
CREATE INDEX IF NOT EXISTS idx_pyp_strand_class_kelas  ON public.pyp_subject_strand_class(kelas_id);

ALTER TABLE public.pyp_subject_strand_class ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read access to pyp_subject_strand_class" ON public.pyp_subject_strand_class;
CREATE POLICY "Allow read access to pyp_subject_strand_class" ON public.pyp_subject_strand_class FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow full access to pyp_subject_strand_class" ON public.pyp_subject_strand_class;
CREATE POLICY "Allow full access to pyp_subject_strand_class" ON public.pyp_subject_strand_class FOR ALL USING (true) WITH CHECK (true);
`

  const handleCopyStrandClassSql = () => {
    navigator.clipboard.writeText(SQL_STRAND_CLASS_SCHEMA_STRING)
    setCopiedStrandClassSql(true)
    setTimeout(() => setCopiedStrandClassSql(false), 3000)
    showToast('SQL Schema pyp_subject_strand_class copied to clipboard!')
  }

  const SQL_CONVERSION_COLUMN_STRING = `-- ==============================================================================
-- ADD include_in_conversion TO pyp_subject
-- Determines whether a PYP subject is included in the 0-100 Conversion Report.
-- Copy & Run in Supabase SQL Editor
-- ==============================================================================

ALTER TABLE public.pyp_subject
  ADD COLUMN IF NOT EXISTS include_in_conversion BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE public.pyp_subject
  SET include_in_conversion = FALSE
  WHERE UPPER(COALESCE(code, '')) IN ('IT', 'PAUD');
`

  const handleCopyConversionSql = () => {
    navigator.clipboard.writeText(SQL_CONVERSION_COLUMN_STRING)
    setCopiedConversionSql(true)
    setTimeout(() => setCopiedConversionSql(false), 3000)
    showToast('SQL Migration include_in_conversion copied to clipboard!')
  }

  const SQL_TEACHER_MAPPING_STRING = `-- ==============================================================================
-- ADD DYNAMIC TEACHER ASSIGNMENT FOR PYP SUBJECTS (HOMEROOM vs SPECIFIC TEACHER)
-- Copy & Run in Supabase SQL Editor
-- ==============================================================================

ALTER TABLE public.pyp_subject
  ADD COLUMN IF NOT EXISTS teacher_mode VARCHAR(20) NOT NULL DEFAULT 'homeroom';

ALTER TABLE public.pyp_subject_class
  ADD COLUMN IF NOT EXISTS teacher_user_id INTEGER NULL REFERENCES public.users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS teacher_user_id_2 INTEGER NULL REFERENCES public.users(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS include_homeroom BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_pyp_subject_class_teacher_1
  ON public.pyp_subject_class(teacher_user_id);

CREATE INDEX IF NOT EXISTS idx_pyp_subject_class_teacher_2
  ON public.pyp_subject_class(teacher_user_id_2);
`

  const handleCopyTeacherMappingSql = () => {
    navigator.clipboard.writeText(SQL_TEACHER_MAPPING_STRING)
    setCopiedTeacherMappingSql(true)
    setTimeout(() => setCopiedTeacherMappingSql(false), 3000)
    showToast('SQL Migration Teacher Mapping copied to clipboard!')
  }

  const SQL_INCLUDE_HOMEROOM_STRING = `-- ==============================================================================
-- ADD include_homeroom COLUMN FOR COLLABORATIVE HOMEROOM + SPECIFIC TEACHER
-- Copy & Run in Supabase SQL Editor
-- ==============================================================================

ALTER TABLE public.pyp_subject_class
  ADD COLUMN IF NOT EXISTS include_homeroom BOOLEAN NOT NULL DEFAULT FALSE;
`

  const handleCopyIncludeHomeroomSql = () => {
    navigator.clipboard.writeText(SQL_INCLUDE_HOMEROOM_STRING)
    setCopiedIncludeHomeroomSql(true)
    setTimeout(() => setCopiedIncludeHomeroomSql(false), 3000)
    showToast('SQL Migration include_homeroom copied to clipboard!')
  }

  const selectedYearObj = years.find(y => String(y.year_id) === String(selectedYearId))
  const selectedClassObj = pypClasses.find(c => String(c.kelas_id) === String(selectedClassId))

  return (
    <div className="min-h-screen p-4 md:p-8 space-y-6" style={{ background: theme.bg, color: theme.textPrimary, fontFamily: "'SF Pro Display', 'Geist Sans', 'Helvetica Neue', sans-serif" }}>
      
      {/* Toast Notification */}
      {toast && (
        <div 
          className="fixed top-5 right-5 z-50 px-4 py-2.5 rounded shadow-lg text-xs font-mono flex items-center gap-2 border animate-in fade-in slide-in-from-top-2"
          style={{
            background: toast.type === 'error' ? (isDark ? '#3E1D22' : '#FDE8E8') : (isDark ? '#1C3326' : '#EDF3EC'),
            borderColor: toast.type === 'error' ? '#F8B4B4' : '#C3E6CB',
            color: toast.type === 'error' ? '#9B1C1C' : '#155724'
          }}
        >
          <FontAwesomeIcon icon={toast.type === 'error' ? faExclamationTriangle : faCheckCircle} />
          <span>{toast.message}</span>
        </div>
      )}

      {/* ── HEADER & BREADCRUMBS ─────────────────────────────────────────── */}
      <div className="pb-5 border-b flex flex-col md:flex-row md:items-end justify-between gap-4" style={{ borderColor: theme.border }}>
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono tracking-wider uppercase mb-1.5" style={{ color: theme.textSecondary }}>
            <span>[CURRICULUM]</span>
            <span>/</span>
            <span>[PYP MASTER DATA]</span>
            <span>/</span>
            <span className="font-semibold" style={{ color: theme.blueText }}>[SUBJECTS & STRANDS]</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded flex items-center justify-center border" style={{ background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#E1F3FE', borderColor: isDark ? '#2563EB' : '#BAE6FD', color: theme.blueText }}>
              <FontAwesomeIcon icon={faBookOpen} className="text-base" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.02em' }}>
                PYP Master Subjects & Strands
              </h1>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Manage IB PYP Scope & Sequence subjects and yearly learning strands per academic year and class.
              </p>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowCopyModal(true)}
            className="px-3 py-1.5 text-xs font-mono font-semibold rounded border transition-colors flex items-center gap-1.5 cursor-pointer"
            style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
          >
            <FontAwesomeIcon icon={faCopy} />
            <span>Copy from Year</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAddSubject}
            className="px-3.5 py-1.5 text-xs font-semibold rounded transition-all flex items-center gap-1.5 cursor-pointer"
            style={{ background: theme.textPrimary, color: theme.cardBg }}
          >
            <FontAwesomeIcon icon={faPlus} />
            <span>Add PYP Subject</span>
          </button>
        </div>
      </div>

      {/* ── DATABASE SETUP NOTICE BANNER (IF TABLE DOES NOT EXIST) ─────────── */}
      {dbSetupNeeded && (
        <div className="p-4 rounded border space-y-3" style={{ background: isDark ? 'rgba(234, 179, 8, 0.1)' : '#FEFCE8', borderColor: isDark ? 'rgba(234, 179, 8, 0.3)' : '#FEF08A' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <FontAwesomeIcon icon={faDatabase} className="text-amber-500 mt-0.5 text-base" />
              <div>
                <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Database Table Setup Required: <code>pyp_subject_class</code>
                </h3>
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                  Tabel <code>pyp_subject_class</code> belum ada di Supabase. Silakan salin dan jalankan script SQL di bawah ini pada <strong>Supabase SQL Editor</strong> agar kelas dapat tersimpan dengan benar.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopySql}
              className="px-3 py-1.5 text-xs font-mono font-bold rounded border transition-colors flex items-center gap-1.5 shrink-0"
              style={{ background: isDark ? '#1F2937' : '#FFFFFF', borderColor: isDark ? '#374151' : '#E5E7EB', color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={copiedSql ? faCheck : faCopy} className={copiedSql ? 'text-green-500' : ''} />
              <span>{copiedSql ? 'Copied!' : 'Copy SQL Schema'}</span>
            </button>
          </div>
          <pre className="p-3 rounded text-[11px] font-mono overflow-x-auto max-h-48 border" style={{ background: isDark ? '#111827' : '#F9FAFB', borderColor: isDark ? '#374151' : '#E5E7EB', color: isDark ? '#D1D5DB' : '#374151' }}>
            {SQL_SCHEMA_STRING}
          </pre>
        </div>
      )}

      {/* ── DATABASE SETUP NOTICE BANNER (pyp_subject_strand_class) ─────────── */}
      {dbStrandClassSetupNeeded && (
        <div className="p-4 rounded border space-y-3" style={{ background: isDark ? 'rgba(234, 179, 8, 0.1)' : '#FEFCE8', borderColor: isDark ? 'rgba(234, 179, 8, 0.3)' : '#FEF08A' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <FontAwesomeIcon icon={faDatabase} className="text-amber-500 mt-0.5 text-base" />
              <div>
                <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Database Table Setup Required: <code>pyp_subject_strand_class</code>
                </h3>
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                  Tabel <code>pyp_subject_strand_class</code> belum ada di Supabase. Salin dan jalankan script SQL di bawah ini pada <strong>Supabase SQL Editor</strong> untuk mengaktifkan mapping strand per kelas.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyStrandClassSql}
              className="px-3 py-1.5 text-xs font-mono font-bold rounded border transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
              style={{ background: isDark ? '#1F2937' : '#FFFFFF', borderColor: isDark ? '#374151' : '#E5E7EB', color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={copiedStrandClassSql ? faCheck : faCopy} className={copiedStrandClassSql ? 'text-green-500' : ''} />
              <span>{copiedStrandClassSql ? 'Copied!' : 'Copy SQL Schema'}</span>
            </button>
          </div>
          <pre className="p-3 rounded text-[11px] font-mono overflow-x-auto max-h-48 border" style={{ background: isDark ? '#111827' : '#F9FAFB', borderColor: isDark ? '#374151' : '#E5E7EB', color: isDark ? '#D1D5DB' : '#374151' }}>
            {SQL_STRAND_CLASS_SCHEMA_STRING}
          </pre>
        </div>
      )}

      {/* ── DATABASE SETUP NOTICE BANNER (pyp_subject.include_in_conversion) ── */}
      {dbConversionSetupNeeded && (
        <div className="p-4 rounded border space-y-3" style={{ background: isDark ? 'rgba(234, 179, 8, 0.1)' : '#FEFCE8', borderColor: isDark ? 'rgba(234, 179, 8, 0.3)' : '#FEF08A' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <FontAwesomeIcon icon={faDatabase} className="text-amber-500 mt-0.5 text-base" />
              <div>
                <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Database Column Setup Required: <code>pyp_subject.include_in_conversion</code>
                </h3>
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                  Kolom <code>include_in_conversion</code> belum ada pada tabel <code>pyp_subject</code> di Supabase. Salin dan jalankan SQL di bawah pada <strong>Supabase SQL Editor</strong> agar pengaturan mapel Conversion Report (0–100) dapat disimpan.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyConversionSql}
              className="px-3 py-1.5 text-xs font-mono font-bold rounded border transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
              style={{ background: isDark ? '#1F2937' : '#FFFFFF', borderColor: isDark ? '#374151' : '#E5E7EB', color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={copiedConversionSql ? faCheck : faCopy} className={copiedConversionSql ? 'text-green-500' : ''} />
              <span>{copiedConversionSql ? 'Copied!' : 'Copy SQL Migration'}</span>
            </button>
          </div>
          <pre className="p-3 rounded text-[11px] font-mono overflow-x-auto max-h-48 border" style={{ background: isDark ? '#111827' : '#F9FAFB', borderColor: isDark ? '#374151' : '#E5E7EB', color: isDark ? '#D1D5DB' : '#374151' }}>
            {SQL_CONVERSION_COLUMN_STRING}
          </pre>
        </div>
      )}

      {/* ── DATABASE SETUP NOTICE BANNER (Dynamic Subject Teacher Mapping) ── */}
      {dbTeacherMappingSetupNeeded && (
        <div className="p-4 rounded border space-y-3" style={{ background: isDark ? 'rgba(59, 130, 246, 0.1)' : '#EFF6FF', borderColor: isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <FontAwesomeIcon icon={faDatabase} className="text-blue-500 mt-0.5 text-base" />
              <div>
                <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-blue-700 dark:text-blue-300">
                  Database Column Setup Required: Dynamic Teacher Mapping (<code>pyp_subject.teacher_mode</code> &amp; <code>pyp_subject_class.teacher_user_id</code>)
                </h3>
                <p className="text-xs text-blue-700 dark:text-blue-200 mt-0.5">
                  Jalankan SQL di bawah pada <strong>Supabase SQL Editor</strong> agar Anda dapat memilih apakah setiap mata pelajaran PYP diajar oleh <strong>Homeroom Teacher</strong> atau <strong>Specific Teacher</strong> per kelas.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyTeacherMappingSql}
              className="px-3 py-1.5 text-xs font-mono font-bold rounded border transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
              style={{ background: isDark ? '#1F2937' : '#FFFFFF', borderColor: isDark ? '#374151' : '#E5E7EB', color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={copiedTeacherMappingSql ? faCheck : faCopy} className={copiedTeacherMappingSql ? 'text-green-500' : ''} />
              <span>{copiedTeacherMappingSql ? 'Copied!' : 'Copy SQL Migration'}</span>
            </button>
          </div>
          <pre className="p-3 rounded text-[11px] font-mono overflow-x-auto max-h-48 border" style={{ background: isDark ? '#111827' : '#F9FAFB', borderColor: isDark ? '#374151' : '#E5E7EB', color: isDark ? '#D1D5DB' : '#374151' }}>
            {SQL_TEACHER_MAPPING_STRING}
          </pre>
        </div>
      )}

      {/* ── DATABASE SETUP NOTICE BANNER (Collaborative include_homeroom column) ── */}
      {!dbTeacherMappingSetupNeeded && dbIncludeHomeroomSetupNeeded && (
        <div className="p-4 rounded border space-y-3" style={{ background: isDark ? 'rgba(20, 184, 166, 0.1)' : '#F0FDFA', borderColor: isDark ? 'rgba(20, 184, 166, 0.3)' : '#99F6E4' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <FontAwesomeIcon icon={faDatabase} className="text-teal-500 mt-0.5 text-base" />
              <div>
                <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-teal-700 dark:text-teal-300">
                  Database Column Setup Required: <code>pyp_subject_class.include_homeroom</code>
                </h3>
                <p className="text-xs text-teal-700 dark:text-teal-200 mt-0.5">
                  Jalankan SQL singkat di bawah pada <strong>Supabase SQL Editor</strong> agar opsi kolaborasi <strong>Homeroom + Specific Teacher</strong> (mis. English) dapat disimpan.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyIncludeHomeroomSql}
              className="px-3 py-1.5 text-xs font-mono font-bold rounded border transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
              style={{ background: isDark ? '#1F2937' : '#FFFFFF', borderColor: isDark ? '#374151' : '#E5E7EB', color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={copiedIncludeHomeroomSql ? faCheck : faCopy} className={copiedIncludeHomeroomSql ? 'text-green-500' : ''} />
              <span>{copiedIncludeHomeroomSql ? 'Copied!' : 'Copy SQL Migration'}</span>
            </button>
          </div>
          <pre className="p-3 rounded text-[11px] font-mono overflow-x-auto max-h-48 border" style={{ background: isDark ? '#111827' : '#F9FAFB', borderColor: isDark ? '#374151' : '#E5E7EB', color: isDark ? '#D1D5DB' : '#374151' }}>
            {SQL_INCLUDE_HOMEROOM_STRING}
          </pre>
        </div>
      )}

      {/* ── FILTER & SEARCH TOOLBAR ────────────────────────────────────────── */}
      <div className="p-3.5 rounded border" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          
          {/* 1. Academic Year Filter */}
          <div>
            <label className="text-[10px] font-mono uppercase block mb-1 font-bold" style={{ color: theme.blueText }}>
              1. Academic Year *
            </label>
            <select
              value={selectedYearId}
              onChange={e => {
                setSelectedYearId(e.target.value)
                setSelectedClassId('All')
              }}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded border outline-none cursor-pointer font-bold"
              style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
            >
              {years.map(y => (
                <option key={y.year_id} value={String(y.year_id)}>
                  {y.year_name}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Class Filter (Dynamic from /data/class) */}
          <div>
            <label className="text-[10px] font-mono uppercase block mb-1 font-bold" style={{ color: theme.textSecondary }}>
              2. Class / Kelas
            </label>
            <select
              value={selectedClassId}
              onChange={e => setSelectedClassId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded border outline-none cursor-pointer font-semibold"
              style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
            >
              <option value="All">All Classes ({availableClasses.length})</option>
              {availableClasses.map(c => (
                <option key={c.kelas_id} value={String(c.kelas_id)}>{c.kelas_nama}</option>
              ))}
            </select>
          </div>

          {/* 3. Search Query */}
          <div className="sm:col-span-2">
            <label className="text-[10px] font-mono uppercase block mb-1 font-bold" style={{ color: theme.textSecondary }}>
              3. Search Subject or Strand
            </label>
            <div className="relative">
              <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs pointer-events-none" />
              <input
                type="text"
                placeholder="Search subject name, code, class or strand..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs font-mono rounded border outline-none"
                style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
              />
            </div>
          </div>
        </div>

        {/* Counts summary */}
        <div className="mt-3 pt-2.5 border-t flex items-center justify-between text-[11px] font-mono" style={{ borderColor: theme.border, color: theme.textSecondary }}>
          <span>
            Academic Year: <strong>{selectedYearObj?.year_name || 'Selected Year'}</strong> • Showing <strong>{filteredSubjects.length}</strong> subject{filteredSubjects.length !== 1 ? 's' : ''} & <strong>{filteredSubjects.reduce((acc, s) => acc + (strandsBySubjectMap.get(s.id) || []).length, 0)}</strong> strand{filteredSubjects.reduce((acc, s) => acc + (strandsBySubjectMap.get(s.id) || []).length, 0) !== 1 ? 's' : ''}
          </span>
          <span className="text-[10px] uppercase tracking-wider">
            Class Filter: {selectedClassId === 'All' ? 'All Classes' : (selectedClassObj?.kelas_nama || 'Selected Class')}
          </span>
        </div>
      </div>

      {/* ── CONTENT BODY ───────────────────────────────────────────────────── */}
      {loading ? (
        <div className="p-12 text-center border rounded space-y-2" style={{ borderColor: theme.border, background: theme.cardBg }}>
          <FontAwesomeIcon icon={faSpinner} className="animate-spin text-xl opacity-40" />
          <p className="text-xs font-mono" style={{ color: theme.textSecondary }}>Loading PYP subjects and strands...</p>
        </div>
      ) : filteredSubjects.length === 0 ? (
        <div className="p-10 text-center border rounded" style={{ borderColor: theme.border, background: theme.cardBg }}>
          <p className="text-xs font-mono" style={{ color: theme.textSecondary }}>
            No data available
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredSubjects.map(subject => {
            const subjectStrands = strandsBySubjectMap.get(subject.id) || []
            const isExpanded = expandedSubjects.has(subject.id)
            const classIds = Array.from(classesBySubjectMap.get(subject.id) || [])

            return (
              <div 
                key={subject.id} 
                className="rounded border overflow-hidden transition-shadow" 
                style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}
              >
                {/* Subject Header Row */}
                <div 
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 border-b cursor-pointer select-none"
                  style={{ borderColor: isExpanded ? theme.border : 'transparent', background: theme.subtleBg }}
                  onClick={() => toggleSubjectExpand(subject.id)}
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      className="w-6 h-6 rounded flex items-center justify-center text-xs transition-transform"
                      style={{ color: theme.textSecondary }}
                    >
                      <FontAwesomeIcon icon={isExpanded ? faChevronDown : faChevronRight} />
                    </button>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold tracking-tight" style={{ color: theme.textPrimary }}>
                          {subject.name}
                        </h3>
                        {subject.code && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#E1F3FE] text-[#1F6C9F] border border-[#BDE3FC]">
                            {subject.code}
                          </span>
                        )}

                        {subject.include_in_conversion === false ? (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border"
                            style={{ background: isDark ? 'rgba(107, 114, 128, 0.18)' : '#F3F4F6', borderColor: isDark ? '#4B5563' : '#D1D5DB', color: theme.textSecondary }}
                            title="Excluded from 0–100 Conversion Report"
                          >
                            Non-Conversion
                          </span>
                        ) : (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border"
                            style={{ background: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ECFDF5', borderColor: isDark ? '#059669' : '#A7F3D0', color: isDark ? '#34D399' : '#065F46' }}
                            title="Included in 0–100 Conversion Report"
                          >
                            Conversion 0–100
                          </span>
                        )}

                        {/* Assigned Classes Badges */}
                        <div className="flex items-center gap-1 flex-wrap">
                          {classIds.length === 0 ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono text-amber-600 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                              No classes assigned
                            </span>
                          ) : classIds.length === availableClasses.length && availableClasses.length > 0 ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                              All {classIds.length} Classes
                            </span>
                          ) : (
                            classIds.map(kid => {
                              const cName = classesByIdMap.get(kid)?.kelas_nama
                              if (!cName) return null
                              return (
                                <span key={kid} className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-[#EDF3EC] text-[#346538] border border-[#D5E6D3]">
                                  {cName}
                                </span>
                              )
                            })
                          )}
                        </div>

                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold" style={{ background: theme.cardBg, borderColor: theme.border, border: '1px solid' }}>
                          {subjectStrands.length} strand{subjectStrands.length !== 1 ? 's' : ''}
                        </span>

                        {(() => {
                          const subjRows = subjectClassRowsBySubjectMap.get(Number(subject.id)) || []
                          const summary = summarizeSubjectTeachers({
                            subject,
                            subjectClassRows: subjRows,
                            userNameById
                          })
                          const isHomeroomOnly = summary.mode === 'homeroom'
                          const isMixed = summary.mode === 'mixed'
                          const isUnassigned = summary.mode === 'specific' && summary.names.length === 0
                          return (
                            <span
                              className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold border inline-flex items-center gap-1"
                              style={{
                                background: isHomeroomOnly
                                  ? (isDark ? 'rgba(59, 130, 246, 0.14)' : '#EFF6FF')
                                  : isMixed
                                    ? (isDark ? 'rgba(20, 184, 166, 0.16)' : '#F0FDFA')
                                    : isUnassigned
                                      ? (isDark ? 'rgba(245, 158, 11, 0.15)' : '#FEF3C7')
                                      : (isDark ? 'rgba(139, 92, 246, 0.16)' : '#F5F3FF'),
                                borderColor: isHomeroomOnly
                                  ? (isDark ? '#2563EB' : '#BFDBFE')
                                  : isMixed
                                    ? (isDark ? '#0D9488' : '#99F6E4')
                                    : isUnassigned
                                      ? (isDark ? '#D97706' : '#FCD34D')
                                      : (isDark ? '#7C3AED' : '#DDD6FE'),
                                color: isHomeroomOnly
                                  ? (isDark ? '#93C5FD' : '#1D4ED8')
                                  : isMixed
                                    ? (isDark ? '#5EEAD4' : '#0F766E')
                                    : isUnassigned
                                      ? (isDark ? '#FBBF24' : '#92400E')
                                      : (isDark ? '#C4B5FD' : '#5B21B6')
                              }}
                              title={`Teaching assignment: ${summary.label}`}
                            >
                              <FontAwesomeIcon icon={isHomeroomOnly ? faUsers : faChalkboardUser} className="text-[9px]" />
                              <span className="truncate max-w-[260px]">{summary.label}</span>
                            </span>
                          )
                        })()}
                      </div>
                      {subject.description && (
                        <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                          {subject.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Actions for this Subject */}
                  <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleOpenAddStrand(subject.id)}
                      className="px-2.5 py-1 text-xs font-mono font-semibold rounded border transition-colors flex items-center gap-1 cursor-pointer"
                      style={{ background: isDark ? 'rgba(59, 130, 246, 0.15)' : '#E1F3FE', borderColor: isDark ? '#2563EB' : '#BAE6FD', color: theme.blueText }}
                      title="Add new strand to this subject"
                    >
                      <FontAwesomeIcon icon={faPlus} className="text-[10px]" />
                      <span>Strand</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditSubject(subject)}
                      className="px-2.5 py-1 text-xs font-mono rounded border transition-colors cursor-pointer"
                      style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
                      title="Edit Subject"
                    >
                      <FontAwesomeIcon icon={faEdit} />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSubject(subject)}
                      className="px-2.5 py-1 text-xs font-mono rounded border transition-colors cursor-pointer text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      style={{ borderColor: theme.border }}
                      title="Delete Subject"
                    >
                      <FontAwesomeIcon icon={faTrash} />
                    </button>
                  </div>
                </div>

                {/* Strands List Body */}
                {isExpanded && (
                  <div className="p-4 space-y-2.5">
                    {subjectStrands.length === 0 ? (
                      <div className="p-6 text-center border border-dashed rounded text-xs font-mono" style={{ borderColor: theme.border, color: theme.textSecondary }}>
                        <p>
                          {selectedClassId !== 'All'
                            ? `No strands assigned to ${selectedClassObj?.kelas_nama || 'this class'} for ${subject.name}.`
                            : 'No strands configured for this subject in the selected academic year.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleOpenAddStrand(subject.id)}
                          className="mt-2 text-xs font-bold underline cursor-pointer"
                          style={{ color: theme.blueText }}
                        >
                          + Add strand for {selectedClassId !== 'All' ? (selectedClassObj?.kelas_nama || subject.name) : subject.name}
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {subjectStrands.map(strand => {
                          const allMappings = strandClassesByStrandMap.get(Number(strand.id)) || []
                          const sem1Count = allMappings.filter(m => m.semester === '1').length
                          const sem2Count = allMappings.filter(m => m.semester === '2').length
                          const bothCount = allMappings.filter(m => m.semester === 'all').length
                          const isSingleClass = selectedClassId !== 'All'
                          const displaySem = isSingleClass ? strand.activeClassSemester : null

                          return (
                            <div
                              key={strand.id}
                              className="p-3 rounded border flex flex-col justify-between gap-2 group transition-all"
                              style={{ background: theme.cardBg, borderColor: theme.border }}
                            >
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-bold font-mono" style={{ color: theme.textPrimary }}>
                                      {strand.name}
                                    </span>

                                    {isSingleClass ? (
                                      <span 
                                        className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold"
                                        style={{
                                          background: displaySem === '2' ? (isDark ? 'rgba(139, 92, 246, 0.15)' : '#F5F3FF') : displaySem === 'all' ? (isDark ? 'rgba(16, 185, 129, 0.15)' : '#ECFDF5') : (isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF'),
                                          color: displaySem === '2' ? (isDark ? '#C4B5FD' : '#6D28D9') : displaySem === 'all' ? (isDark ? '#6EE7B7' : '#047857') : (isDark ? '#93C5FD' : '#1D4ED8'),
                                          border: `1px solid ${displaySem === '2' ? (isDark ? '#8B5CF6' : '#DDD6FE') : displaySem === 'all' ? (isDark ? '#10B981' : '#A7F3D0') : (isDark ? '#3B82F6' : '#BFDBFE')}`
                                        }}
                                      >
                                        {displaySem === '2' ? 'Sem 2' : displaySem === 'all' ? 'Sem 1 & 2' : 'Sem 1'}
                                      </span>
                                    ) : (
                                      <div className="flex items-center gap-1 flex-wrap">
                                        <span
                                          className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold"
                                          style={{ background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}
                                        >
                                          {allMappings.length} class{allMappings.length !== 1 ? 'es' : ''}
                                        </span>
                                        {sem1Count > 0 && (
                                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                            S1: {sem1Count}
                                          </span>
                                        )}
                                        {sem2Count > 0 && (
                                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-violet-50 dark:bg-violet-950/30 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800">
                                            S2: {sem2Count}
                                          </span>
                                        )}
                                        {bothCount > 0 && (
                                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                            Both: {bothCount}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditStrand(strand)}
                                      className="w-6 h-6 rounded flex items-center justify-center text-xs hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                                      style={{ color: theme.textSecondary }}
                                      title="Edit Strand & Class Mapping"
                                    >
                                      <FontAwesomeIcon icon={faEdit} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteStrand(strand)}
                                      className="w-6 h-6 rounded flex items-center justify-center text-xs text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                      title="Delete Strand"
                                    >
                                      <FontAwesomeIcon icon={faTrash} />
                                    </button>
                                  </div>
                                </div>

                                {strand.description && (
                                  <p className="text-xs mt-1 leading-relaxed" style={{ color: theme.textSecondary }}>
                                    {strand.description}
                                  </p>
                                )}

                                {!isSingleClass && allMappings.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-2 pt-2 border-t" style={{ borderColor: theme.border }}>
                                    {allMappings.map(m => {
                                      const cName = classesByIdMap.get(Number(m.kelas_id))?.kelas_nama
                                      if (!cName) return null
                                      const semTag = m.semester === '2' ? 'S2' : m.semester === 'all' ? 'S1&2' : 'S1'
                                      return (
                                        <span
                                          key={m.id || `${m.strand_id}_${m.kelas_id}`}
                                          className="px-1.5 py-0.5 rounded text-[9px] font-mono border"
                                          style={{
                                            background: m.semester === '2' ? (isDark ? 'rgba(139, 92, 246, 0.12)' : '#FAF5FF') : m.semester === 'all' ? (isDark ? 'rgba(16, 185, 129, 0.12)' : '#ECFDF5') : (isDark ? 'rgba(59, 130, 246, 0.12)' : '#F0F7FF'),
                                            borderColor: m.semester === '2' ? (isDark ? '#7C3AED' : '#E9D5FF') : m.semester === 'all' ? (isDark ? '#059669' : '#A7F3D0') : (isDark ? '#2563EB' : '#BFDBFE'),
                                            color: m.semester === '2' ? (isDark ? '#DDD6FE' : '#6D28D9') : m.semester === 'all' ? (isDark ? '#6EE7B7' : '#047857') : (isDark ? '#93C5FD' : '#1E40AF')
                                          }}
                                        >
                                          {cName} ({semTag})
                                        </span>
                                      )
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* ── MODAL: ADD / EDIT SUBJECT ──────────────────────────────────────── */}
      {showSubjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div 
            className="w-full max-w-2xl rounded-lg shadow-xl border overflow-hidden max-h-[90vh] flex flex-col"
            style={{ background: theme.cardBg, borderColor: theme.border }}
          >
            <div className="px-5 py-4 border-b flex items-center justify-between shrink-0" style={{ borderColor: theme.border }}>
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase" style={{ color: theme.textPrimary }}>
                {editingSubject ? 'Edit PYP Subject' : 'Add New PYP Subject'}
              </h3>
              <button 
                type="button" 
                onClick={() => setShowSubjectModal(false)}
                className="text-xs font-mono opacity-60 hover:opacity-100"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveSubject} className="p-5 space-y-4 text-xs font-mono overflow-y-auto">
              <div>
                <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                  Academic Year *
                </label>
                <select
                  required
                  value={subjectForm.year_id}
                  onChange={e => {
                    const newYid = e.target.value
                    const newClasses = pypClasses.filter(c => String(c.kelas_year_id) === String(newYid))
                    const newClassIdSet = new Set(newClasses.map(c => Number(c.kelas_id)))
                    setSubjectForm(prev => ({
                      ...prev,
                      year_id: newYid,
                      homeroom_kelas_ids: subjectAssignTab === 'homeroom'
                        ? newClasses.map(c => Number(c.kelas_id))
                        : prev.homeroom_kelas_ids.filter(id => newClassIdSet.has(Number(id))),
                      specific_groups: prev.specific_groups.map(g => ({
                        ...g,
                        kelas_ids: g.kelas_ids.filter(id => newClassIdSet.has(Number(id)))
                      }))
                    }))
                  }}
                  className="w-full px-3 py-2 text-xs rounded border outline-none cursor-pointer font-bold"
                  style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                >
                  <option value="">Select Academic Year</option>
                  {years.map(y => (
                    <option key={y.year_id} value={String(y.year_id)}>{y.year_name}</option>
                  ))}
                </select>
              </div>

              {/* Unified 2-Mode Class & Teacher Assignment */}
              {(() => {
                const homeroomCount = (subjectForm.homeroom_kelas_ids || []).length
                const specificTotalCount = (subjectForm.specific_groups || []).reduce(
                  (sum, g) => sum + (g.kelas_ids || []).length,
                  0
                )
                const totalSelectedCount = homeroomCount + specificTotalCount

                // Helper to see where a class is currently assigned
                const findSpecificOwner = (kelasId) => {
                  for (const g of subjectForm.specific_groups || []) {
                    if (g.kelas_ids.some(id => Number(id) === Number(kelasId))) {
                      const tName = g.teacher_user_id ? userNameById.get(Number(g.teacher_user_id)) : null
                      return { groupId: g.id, label: tName || 'Guru Lain' }
                    }
                  }
                  return null
                }

                return (
                  <div className="p-3 rounded border space-y-3" style={{ background: theme.subtleBg, borderColor: theme.border, borderRadius: '6px' }}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="block text-[10px] uppercase font-bold" style={{ color: theme.blueText }}>
                        Teaching Assignment &amp; Classes * ({totalSelectedCount} kelas aktif)
                      </label>
                      {homeroomCount > 0 && specificTotalCount > 0 && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded border" style={{ background: isDark ? 'rgba(20, 184, 166, 0.16)' : '#F0FDFA', borderColor: isDark ? '#0D9488' : '#99F6E4', color: isDark ? '#5EEAD4' : '#0F766E' }}>
                          Mixed: Homeroom ({homeroomCount}) + Specific ({specificTotalCount})
                        </span>
                      )}
                    </div>

                    {/* 2 Clean Toggle Buttons */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSubjectAssignTab('homeroom')}
                        className="p-2.5 rounded border text-left cursor-pointer transition-all"
                        style={{
                          background: subjectAssignTab === 'homeroom'
                            ? (isDark ? 'rgba(59, 130, 246, 0.18)' : '#EFF6FF')
                            : theme.cardBg,
                          borderColor: subjectAssignTab === 'homeroom'
                            ? (isDark ? '#3B82F6' : '#60A5FA')
                            : theme.border
                        }}
                      >
                        <div className="text-xs font-bold flex items-center justify-between gap-1.5" style={{ color: theme.textPrimary }}>
                          <span className="flex items-center gap-1.5">
                            <FontAwesomeIcon icon={faUsers} className="text-[11px] text-blue-500" />
                            <span>Homeroom</span>
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-300">
                            {homeroomCount}
                          </span>
                        </div>
                        <div className="text-[10px] font-sans mt-0.5" style={{ color: theme.textSecondary }}>
                          Pilih kelas yang diajar Wali Kelas.
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSubjectAssignTab('specific')}
                        className="p-2.5 rounded border text-left cursor-pointer transition-all"
                        style={{
                          background: subjectAssignTab === 'specific'
                            ? (isDark ? 'rgba(139, 92, 246, 0.18)' : '#F5F3FF')
                            : theme.cardBg,
                          borderColor: subjectAssignTab === 'specific'
                            ? (isDark ? '#8B5CF6' : '#A78BFA')
                            : theme.border
                        }}
                      >
                        <div className="text-xs font-bold flex items-center justify-between gap-1.5" style={{ color: theme.textPrimary }}>
                          <span className="flex items-center gap-1.5">
                            <FontAwesomeIcon icon={faChalkboardUser} className="text-[11px] text-violet-500" />
                            <span>Specific Subject</span>
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-600 dark:text-violet-300">
                            {specificTotalCount}
                          </span>
                        </div>
                        <div className="text-[10px] font-sans mt-0.5" style={{ color: theme.textSecondary }}>
                          Pilih guru, lalu pilih kelasnya.
                        </div>
                      </button>
                    </div>

                    {/* TAB 1: HOMEROOM -> Select Classes */}
                    {subjectAssignTab === 'homeroom' && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-semibold uppercase" style={{ color: theme.textSecondary }}>
                            Pilih Kelas untuk Wali Kelas ({homeroomCount} dipilih)
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleSelectAllHomeroomClasses}
                              className="text-[10px] text-blue-500 hover:underline cursor-pointer"
                            >
                              Select All
                            </button>
                            <span className="text-gray-400">|</span>
                            <button
                              type="button"
                              onClick={handleClearHomeroomClasses}
                              className="text-[10px] text-gray-400 hover:underline cursor-pointer"
                            >
                              Clear
                            </button>
                          </div>
                        </div>

                        <div
                          className="p-2.5 rounded border grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto"
                          style={{ background: theme.inputBg, borderColor: theme.border, borderRadius: '4px' }}
                        >
                          {formYearClasses.length === 0 ? (
                            <p className="col-span-3 text-[11px] text-gray-400 py-2 text-center">No PYP classes registered for this academic year.</p>
                          ) : (
                            formYearClasses.map(c => {
                              const isChecked = subjectForm.homeroom_kelas_ids.some(id => Number(id) === Number(c.kelas_id))
                              const specOwner = !isChecked ? findSpecificOwner(c.kelas_id) : null
                              return (
                                <button
                                  type="button"
                                  key={c.kelas_id}
                                  onClick={() => handleToggleHomeroomClass(c.kelas_id)}
                                  className="flex flex-col gap-0.5 p-2 rounded cursor-pointer select-none transition-all border text-[11px] text-left"
                                  style={{
                                    background: isChecked ? (isDark ? 'rgba(59, 130, 246, 0.18)' : '#E1F3FE') : theme.cardBg,
                                    borderColor: isChecked ? (isDark ? '#3B82F6' : '#93C5FD') : theme.border,
                                    color: isChecked ? theme.blueText : theme.textPrimary
                                  }}
                                >
                                  <div className="flex items-center gap-2">
                                    <FontAwesomeIcon icon={isChecked ? faCheckSquare : faSquare} className={`text-xs shrink-0 ${isChecked ? 'text-blue-600 dark:text-blue-400' : 'text-gray-400 opacity-60'}`} />
                                    <span className="font-semibold truncate">{c.kelas_nama}</span>
                                  </div>
                                  {specOwner && (
                                    <span className="text-[9px] font-sans pl-5 truncate" style={{ color: isDark ? '#C4B5FD' : '#6D28D9' }}>
                                      Specific: {specOwner.label}
                                    </span>
                                  )}
                                </button>
                              )
                            })
                          )}
                        </div>
                      </div>
                    )}

                    {/* TAB 2: SPECIFIC SUBJECT -> Pick Teacher(s), then Check Classes */}
                    {subjectAssignTab === 'specific' && (
                      <div className="space-y-3 pt-1">
                        {subjectForm.specific_groups.map((group, gIdx) => {
                          const groupCount = (group.kelas_ids || []).length
                          return (
                            <div
                              key={group.id}
                              className="p-2.5 rounded border space-y-2.5"
                              style={{ background: theme.cardBg, borderColor: theme.border }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase" style={{ color: isDark ? '#C4B5FD' : '#6D28D9' }}>
                                  Specific Teacher #{gIdx + 1} ({groupCount} kelas)
                                </span>
                                {subjectForm.specific_groups.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveSpecificGroup(group.id)}
                                    className="text-[10px] text-red-500 hover:underline cursor-pointer flex items-center gap-1"
                                  >
                                    <FontAwesomeIcon icon={faTrash} className="text-[9px]" />
                                    <span>Hapus</span>
                                  </button>
                                )}
                              </div>

                              {/* 1. Pick Person */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[9px] uppercase font-bold mb-1" style={{ color: theme.textSecondary }}>
                                    1. Pilih Guru *
                                  </label>
                                  <select
                                    value={group.teacher_user_id || ''}
                                    onChange={e => handleUpdateSpecificGroupTeacher(group.id, 'teacher_user_id', e.target.value)}
                                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary }}
                                  >
                                    <option value="">-- Pilih Guru --</option>
                                    {teachersList.map(t => (
                                      <option key={t.user_id} value={String(t.user_id)}>
                                        {t.fullName}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[9px] uppercase font-bold mb-1" style={{ color: theme.textSecondary }}>
                                    Co-Teacher (Opsional)
                                  </label>
                                  <select
                                    value={group.teacher_user_id_2 || ''}
                                    onChange={e => handleUpdateSpecificGroupTeacher(group.id, 'teacher_user_id_2', e.target.value)}
                                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none cursor-pointer"
                                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary }}
                                  >
                                    <option value="">-- Tidak Ada --</option>
                                    {teachersList
                                      .filter(t => String(t.user_id) !== String(group.teacher_user_id))
                                      .map(t => (
                                        <option key={t.user_id} value={String(t.user_id)}>
                                          {t.fullName}
                                        </option>
                                      ))}
                                  </select>
                                </div>
                              </div>

                              {/* Optional Collaboration Toggle: Share access with Homeroom Teacher */}
                              <label
                                className="flex items-start gap-2 p-2 rounded border cursor-pointer select-none"
                                style={{
                                  background: group.include_homeroom
                                    ? (isDark ? 'rgba(20, 184, 166, 0.14)' : '#F0FDFA')
                                    : theme.inputBg,
                                  borderColor: group.include_homeroom
                                    ? (isDark ? '#0D9488' : '#99F6E4')
                                    : theme.border
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(group.include_homeroom)}
                                  onChange={e => handleUpdateSpecificGroupTeacher(group.id, 'include_homeroom', e.target.checked)}
                                  className="mt-0.5 rounded cursor-pointer"
                                />
                                <div className="leading-snug">
                                  <div className="text-[11px] font-bold" style={{ color: theme.textPrimary }}>
                                    Sertakan Wali Kelas (Kolaborasi Homeroom + Specific Teacher)
                                  </div>
                                  <div className="text-[10px] font-sans mt-0.5" style={{ color: theme.textSecondary }}>
                                    Centang jika Wali Kelas pada kelas terpilih juga ikut mengajar &amp; mengisi nilai mapel ini bersama guru di atas (mis. English).
                                  </div>
                                </div>
                              </label>

                              {/* 2. Pick Classes for this Person */}
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-[9px] uppercase font-bold" style={{ color: theme.textSecondary }}>
                                    2. Pilih Kelas yang Diajar Guru Ini
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleSelectAllForSpecificGroup(group.id, true)}
                                      className="text-[10px] text-violet-500 hover:underline cursor-pointer"
                                      title="Pilih kelas yang belum ditugaskan"
                                    >
                                      Unassigned
                                    </button>
                                    <span className="text-gray-400">|</span>
                                    <button
                                      type="button"
                                      onClick={() => handleSelectAllForSpecificGroup(group.id, false)}
                                      className="text-[10px] text-blue-500 hover:underline cursor-pointer"
                                    >
                                      Select All
                                    </button>
                                    <span className="text-gray-400">|</span>
                                    <button
                                      type="button"
                                      onClick={() => handleClearSpecificGroupClasses(group.id)}
                                      className="text-[10px] text-gray-400 hover:underline cursor-pointer"
                                    >
                                      Clear
                                    </button>
                                  </div>
                                </div>

                                <div
                                  className="p-2 rounded border grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto"
                                  style={{ background: theme.inputBg, borderColor: theme.border }}
                                >
                                  {formYearClasses.length === 0 ? (
                                    <p className="col-span-3 text-[11px] text-gray-400 py-2 text-center">No PYP classes in this year.</p>
                                  ) : (
                                    formYearClasses.map(c => {
                                      const isChecked = group.kelas_ids.some(id => Number(id) === Number(c.kelas_id))
                                      const inHomeroom = !isChecked && subjectForm.homeroom_kelas_ids.some(id => Number(id) === Number(c.kelas_id))
                                      const otherOwner = !isChecked && !inHomeroom ? findSpecificOwner(c.kelas_id) : null
                                      return (
                                        <button
                                          type="button"
                                          key={c.kelas_id}
                                          onClick={() => handleToggleSpecificGroupClass(group.id, c.kelas_id)}
                                          className="flex flex-col gap-0.5 p-1.5 rounded cursor-pointer select-none transition-all border text-[11px] text-left"
                                          style={{
                                            background: isChecked ? (isDark ? 'rgba(139, 92, 246, 0.22)' : '#F5F3FF') : theme.cardBg,
                                            borderColor: isChecked ? (isDark ? '#8B5CF6' : '#C4B5FD') : theme.border,
                                            color: isChecked ? (isDark ? '#DDD6FE' : '#5B21B6') : theme.textPrimary
                                          }}
                                        >
                                          <div className="flex items-center gap-1.5">
                                            <FontAwesomeIcon
                                              icon={isChecked ? faCheckSquare : faSquare}
                                              className={`text-xs shrink-0 ${isChecked ? 'text-violet-600 dark:text-violet-400' : 'text-gray-400 opacity-60'}`}
                                            />
                                            <span className="font-semibold truncate">{c.kelas_nama}</span>
                                          </div>
                                          {inHomeroom && (
                                            <span className="text-[9px] font-sans pl-5 truncate" style={{ color: isDark ? '#93C5FD' : '#2563EB' }}>
                                              Homeroom
                                            </span>
                                          )}
                                          {otherOwner && (
                                            <span className="text-[9px] font-sans pl-5 truncate" style={{ color: theme.textSecondary }}>
                                              {otherOwner.label}
                                            </span>
                                          )}
                                        </button>
                                      )
                                    })
                                  )}
                                </div>
                              </div>
                            </div>
                          )
                        })}

                        <button
                          type="button"
                          onClick={handleAddSpecificGroup}
                          className="w-full py-1.5 px-3 text-[11px] font-bold rounded border border-dashed cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                          style={{
                            borderColor: isDark ? '#6D28D9' : '#C4B5FD',
                            color: isDark ? '#C4B5FD' : '#6D28D9',
                            background: isDark ? 'rgba(139, 92, 246, 0.08)' : '#FAF5FF'
                          }}
                        >
                          <FontAwesomeIcon icon={faPlus} className="text-[10px]" />
                          <span>Tambah Guru Specific Lain (Jika Beda Pengajar Antar Kelas)</span>
                        </button>
                      </div>
                    )}

                    {/* Combined Assignment Summary */}
                    {totalSelectedCount > 0 && (
                      <div className="pt-2 border-t flex flex-wrap items-center gap-1.5" style={{ borderColor: theme.border }}>
                        <span className="text-[10px] font-bold uppercase mr-1" style={{ color: theme.textSecondary }}>
                          Ringkasan:
                        </span>
                        {homeroomCount > 0 && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded border" style={{ background: isDark ? 'rgba(59, 130, 246, 0.14)' : '#EFF6FF', borderColor: isDark ? '#2563EB' : '#BFDBFE', color: isDark ? '#93C5FD' : '#1D4ED8' }}>
                            Homeroom: {subjectForm.homeroom_kelas_ids.map(id => classesByIdMap.get(Number(id))?.kelas_nama).filter(Boolean).join(', ')}
                          </span>
                        )}
                        {subjectForm.specific_groups.filter(g => g.kelas_ids.length > 0).map(g => {
                          const t1 = g.teacher_user_id ? userNameById.get(Number(g.teacher_user_id)) : 'Belum pilih guru'
                          const t2 = g.teacher_user_id_2 ? userNameById.get(Number(g.teacher_user_id_2)) : null
                          const kList = g.kelas_ids.map(id => classesByIdMap.get(Number(id))?.kelas_nama).filter(Boolean).join(', ')
                          return (
                            <span key={g.id} className="text-[10px] font-mono px-2 py-0.5 rounded border" style={{ background: isDark ? 'rgba(139, 92, 246, 0.14)' : '#F5F3FF', borderColor: isDark ? '#7C3AED' : '#DDD6FE', color: isDark ? '#C4B5FD' : '#5B21B6' }}>
                              {g.include_homeroom ? 'Homeroom + ' : ''}{t1}{t2 ? ` & ${t2}` : ''}: {kList}
                            </span>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })()}

              <div>
                <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                  Subject Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Language, Mathematics, Arts, Science"
                  value={subjectForm.name}
                  onChange={e => setSubjectForm({ ...subjectForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded border outline-none"
                  style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                    Code / Abbreviation
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. LANG, MATH"
                    value={subjectForm.code}
                    onChange={e => setSubjectForm({ ...subjectForm, code: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded border outline-none"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                    Display Order
                  </label>
                  <input
                    type="number"
                    value={subjectForm.order_index}
                    onChange={e => setSubjectForm({ ...subjectForm, order_index: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded border outline-none"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  />
                </div>
              </div>

              <label
                className="flex items-start gap-2.5 p-2.5 rounded border cursor-pointer select-none"
                style={{ background: theme.subtleBg, borderColor: theme.border }}
              >
                <input
                  type="checkbox"
                  checked={subjectForm.include_in_conversion !== false}
                  onChange={e => setSubjectForm({ ...subjectForm, include_in_conversion: e.target.checked })}
                  className="mt-0.5 rounded cursor-pointer"
                />
                <div className="leading-snug">
                  <div className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                    Include in Conversion Report (0–100)
                  </div>
                  <div className="text-[11px] font-sans mt-0.5" style={{ color: theme.textSecondary }}>
                    Centang jika mata pelajaran ini masuk pada Conversion Report / Evaluasi Belajar skala 0–100 (nonaktifkan untuk Technology, Kurikulum PAUD, dll.).
                  </div>
                </div>
              </label>

              <div>
                <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                  Subject Description / Scope Overview
                </label>
                <textarea
                  rows={3}
                  placeholder="Overview of subject disciplines, inquiry connections, etc."
                  value={subjectForm.description}
                  onChange={e => setSubjectForm({ ...subjectForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded border outline-none"
                  style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                />
              </div>

              <div className="pt-3 border-t flex items-center justify-end gap-2 shrink-0" style={{ borderColor: theme.border }}>
                <button
                  type="button"
                  onClick={() => setShowSubjectModal(false)}
                  className="px-3 py-1.5 text-xs rounded border transition-colors"
                  style={{ borderColor: theme.border, color: theme.textPrimary }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSubject}
                  className="px-4 py-1.5 text-xs font-bold rounded transition-all flex items-center gap-1.5"
                  style={{ background: theme.textPrimary, color: theme.cardBg }}
                >
                  {savingSubject && <FontAwesomeIcon icon={faSpinner} className="animate-spin text-xs" />}
                  <span>{editingSubject ? 'Save Changes' : 'Create Subject'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: ADD / EDIT STRAND ────────────────────────────────────────── */}
      {showStrandModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div 
            className="w-full max-w-2xl rounded-lg shadow-xl border overflow-hidden max-h-[90vh] flex flex-col"
            style={{ background: theme.cardBg, borderColor: theme.border }}
          >
            <div className="px-5 py-4 border-b flex items-center justify-between shrink-0" style={{ borderColor: theme.border }}>
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase" style={{ color: theme.textPrimary }}>
                {editingStrand ? 'Edit Subject Strand' : 'Add Subject Strand'}
              </h3>
              <button 
                type="button" 
                onClick={() => setShowStrandModal(false)}
                className="text-xs font-mono opacity-60 hover:opacity-100"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveStrand} className="p-5 space-y-4 text-xs font-mono overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                    PYP Subject ({selectedYearObj?.year_name}) *
                  </label>
                  <select
                    required
                    value={strandForm.subject_id}
                    onChange={e => {
                      const nextSid = e.target.value
                      setStrandForm(prev => ({
                        ...prev,
                        subject_id: nextSid,
                        classAssignments: editingStrand ? prev.classAssignments : buildDefaultStrandAssignments(nextSid)
                      }))
                    }}
                    className="w-full px-3 py-2 text-xs rounded border outline-none cursor-pointer"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  >
                    <option value="">Select Subject</option>
                    {filteredSubjects.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} {s.code ? `[${s.code}]` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                    Sort Order
                  </label>
                  <input
                    type="number"
                    value={strandForm.order_index}
                    onChange={e => setStrandForm({ ...strandForm, order_index: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded border outline-none"
                    style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                  Strand Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Oral Communication, Number, Living Things"
                  value={strandForm.name}
                  onChange={e => setStrandForm({ ...strandForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded border outline-none"
                  style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                  Learning Outcomes / Strand Description
                </label>
                <textarea
                  rows={2}
                  placeholder="Key concepts, learning objectives, and scope expectations..."
                  value={strandForm.description}
                  onChange={e => setStrandForm({ ...strandForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded border outline-none"
                  style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                />
              </div>

              {/* Per-Class Assignment & Semester Matrix */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-[10px] uppercase font-bold" style={{ color: theme.blueText }}>
                    Class & Semester Assignment * ({Object.keys(strandForm.classAssignments || {}).length} selected)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <button type="button" onClick={() => handleBulkStrandClasses('select_all')} className="text-blue-500 hover:underline cursor-pointer">
                      Select All
                    </button>
                    <span className="text-gray-400">|</span>
                    <button type="button" onClick={() => handleBulkStrandClasses('deselect_all')} className="text-gray-400 hover:underline cursor-pointer">
                      Clear
                    </button>
                    <span className="text-gray-400">|</span>
                    <button type="button" onClick={() => handleBulkStrandClasses('set_checked_semester', '1')} className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-300 border border-blue-200 dark:border-blue-800 cursor-pointer">
                      Checked → S1
                    </button>
                    <button type="button" onClick={() => handleBulkStrandClasses('set_checked_semester', '2')} className="px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-950/30 text-violet-600 dark:text-violet-300 border border-violet-200 dark:border-violet-800 cursor-pointer">
                      Checked → S2
                    </button>
                    <button type="button" onClick={() => handleBulkStrandClasses('set_checked_semester', 'all')} className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-pointer">
                      Checked → Both
                    </button>
                  </div>
                </div>

                <div
                  className="rounded border divide-y max-h-56 overflow-y-auto"
                  style={{ background: theme.inputBg, borderColor: theme.border, borderRadius: '4px' }}
                >
                  {getSubjectApplicableClasses(strandForm.subject_id).map(c => {
                    const kid = Number(c.kelas_id)
                    const assignedSem = (strandForm.classAssignments || {})[kid]
                    const isChecked = assignedSem !== undefined

                    return (
                      <div
                        key={kid}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                        style={{
                          borderColor: theme.border,
                          background: isChecked ? (isDark ? 'rgba(59, 130, 246, 0.08)' : '#F8FAFC') : 'transparent'
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleStrandClass(kid)}
                          className="flex items-center gap-2 text-left cursor-pointer flex-1 min-w-0"
                          style={{ color: isChecked ? theme.textPrimary : theme.textSecondary }}
                        >
                          <FontAwesomeIcon
                            icon={isChecked ? faCheckSquare : faSquare}
                            className={`text-xs shrink-0 ${isChecked ? 'text-blue-600 dark:text-blue-400' : 'text-gray-400 opacity-60'}`}
                          />
                          <span className="font-semibold truncate">{c.kelas_nama}</span>
                        </button>

                        {isChecked ? (
                          <div className="inline-flex rounded border p-0.5 gap-0.5 shrink-0" style={{ borderColor: theme.border, background: theme.cardBg }}>
                            {[
                              { val: '1', label: 'Sem 1', bg: '#2563EB' },
                              { val: '2', label: 'Sem 2', bg: '#7C3AED' },
                              { val: 'all', label: 'Both', bg: '#059669' },
                            ].map(opt => {
                              const active = assignedSem === opt.val
                              return (
                                <button
                                  key={opt.val}
                                  type="button"
                                  onClick={() => handleSetStrandClassSemester(kid, opt.val)}
                                  className="px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-all"
                                  style={active ? { background: opt.bg, color: '#FFFFFF' } : { background: 'transparent', color: theme.textSecondary }}
                                >
                                  {opt.label}
                                </button>
                              )
                            })}
                          </div>
                        ) : (
                          <span className="text-[10px] opacity-50 shrink-0">Not assigned</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="pt-3 border-t flex items-center justify-end gap-2 shrink-0" style={{ borderColor: theme.border }}>
                <button
                  type="button"
                  onClick={() => setShowStrandModal(false)}
                  className="px-3 py-1.5 text-xs rounded border transition-colors cursor-pointer"
                  style={{ borderColor: theme.border, color: theme.textPrimary }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStrand}
                  className="px-4 py-1.5 text-xs font-bold rounded transition-all flex items-center gap-1.5 cursor-pointer"
                  style={{ background: theme.textPrimary, color: theme.cardBg }}
                >
                  {savingStrand && <FontAwesomeIcon icon={faSpinner} className="animate-spin text-xs" />}
                  <span>{editingStrand ? 'Save Changes' : 'Create Strand'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: COPY CURRICULUM FROM PREVIOUS YEAR ──────────────────────── */}
      {showCopyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div 
            className="w-full max-w-md rounded-lg shadow-xl border overflow-hidden"
            style={{ background: theme.cardBg, borderColor: theme.border }}
          >
            <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: theme.border }}>
              <h3 className="text-sm font-bold font-mono tracking-wider uppercase" style={{ color: theme.textPrimary }}>
                Copy Subjects & Strands from Another Year
              </h3>
              <button 
                type="button" 
                onClick={() => setShowCopyModal(false)}
                className="text-xs font-mono opacity-60 hover:opacity-100"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs font-mono">
              <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                Duplicate all subjects and strands from a source academic year into the target year ({selectedYearObj?.year_name}).
              </p>

              <div>
                <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                  Source Academic Year (Copy From) *
                </label>
                <select
                  value={copySourceYearId}
                  onChange={e => setCopySourceYearId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded border outline-none cursor-pointer"
                  style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                >
                  <option value="">Select Source Year</option>
                  {years.filter(y => String(y.year_id) !== String(selectedYearId)).map(y => (
                    <option key={y.year_id} value={String(y.year_id)}>{y.year_name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] uppercase mb-1 font-bold" style={{ color: theme.textSecondary }}>
                  Target Academic Year (Copy To)
                </label>
                <input
                  type="text"
                  disabled
                  value={selectedYearObj?.year_name || 'Selected Target Year'}
                  className="w-full px-3 py-2 text-xs rounded border outline-none font-bold opacity-80"
                  style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary, borderRadius: '4px' }}
                />
              </div>

              <div className="pt-3 border-t flex items-center justify-end gap-2" style={{ borderColor: theme.border }}>
                <button
                  type="button"
                  onClick={() => setShowCopyModal(false)}
                  className="px-3 py-1.5 text-xs rounded border transition-colors"
                  style={{ borderColor: theme.border, color: theme.textPrimary }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!copySourceYearId || copyingCurriculum}
                  onClick={handleCopyCurriculumFromYear}
                  className="px-4 py-1.5 text-xs font-bold rounded transition-all flex items-center gap-1.5 disabled:opacity-50"
                  style={{ background: theme.textPrimary, color: theme.cardBg }}
                >
                  {copyingCurriculum && <FontAwesomeIcon icon={faSpinner} className="animate-spin text-xs" />}
                  <span>Start Copy</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
