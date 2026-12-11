'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import Modal from '@/components/ui/modal';
import NotificationModal from '@/components/ui/notification-modal';
import SquareIconCropModal from '@/components/ui/SquareIconCropModal';
import MergedSubjectsPanel from './components/MergedSubjectsPanel';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faChalkboardTeacher,
  faGraduationCap,
  faBookOpen,
  faUserGraduate,
  faPlus,
  faSearch,
  faFilter,
  faBuilding,
  faCalendarAlt,
  faEdit,
  faTrash,
  faSlidersH,
  faSpinner,
  faThLarge,
  faList,
  faCheckCircle,
  faTimesCircle,
  faExclamationTriangle,
  faUserCheck,
  faTimes,
  faSeedling,
  faCopy,
  faArrowUp,
  faArrowDown
} from '@fortawesome/free-solid-svg-icons';

export default function ClassManagement() {
  const { t } = useI18n();
  const { theme, isDark } = useTheme();

  // Dynamic Styles tied to useTheme() (100% Light & Dark Mode Compatible)
  const inputStyle = { background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary, borderRadius: '6px' };
  const selectStyle = { background: theme.inputBg, border: `1px solid ${theme.border}`, color: theme.textPrimary, borderRadius: '6px' };
  const btnPrimaryStyle = { background: theme.textPrimary, color: isDark ? '#18171A' : '#FFFFFF', border: 'none' };
  const btnSecondaryStyle = { background: theme.cardBg, color: theme.textPrimary, border: `1px solid ${theme.border}` };

  const ui = useMemo(() => ({
    blue:    { bg: theme.blueBg,   text: theme.blueText,   border: isDark ? 'rgba(124, 184, 220, 0.25)' : '#BDE3FC' },
    green:   { bg: theme.greenBg,  text: theme.greenText,  border: isDark ? 'rgba(123, 175, 123, 0.25)' : '#D5E6D3' },
    yellow:  { bg: theme.yellowBg, text: theme.yellowText, border: isDark ? 'rgba(196, 162, 74, 0.28)' : '#F5E6B3' },
    red:     { bg: theme.redBg,    text: theme.redText,    border: isDark ? 'rgba(220, 133, 133, 0.28)' : '#F8C9CC' },
    purple:  { bg: isDark ? 'rgba(168, 85, 247, 0.14)' : '#F3E8FF', text: isDark ? '#C084FC' : '#6B21A8', border: isDark ? 'rgba(192, 132, 252, 0.25)' : '#E9D5FF' },
    neutral: { bg: theme.subtleBg, text: theme.textSecondary, border: theme.border },
  }), [theme, isDark]);

  // Confirmation modal state (replaces native browser confirm())
  const [confirmDialog, setConfirmDialog] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    danger: false,
    onConfirm: null
  });
  const closeConfirmDialog = () => setConfirmDialog(prev => ({ ...prev, isOpen: false, onConfirm: null }));

  // View Mode: 'grid' | 'table'
  const [viewMode, setViewMode] = useState('grid');

  const [classes, setClasses] = useState([]);
  const [users, setUsers] = useState([]);
  const [units, setUnits] = useState([]);
  const [years, setYears] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [formData, setFormData] = useState({
    kelas_nama: '',
    kelas_user_id: '',
    kelas_user_id_2: '',
    kelas_unit_id: '',
    kelas_year_id: '',
    is_nursery: false,
    stamp_level: ''
  });
  const [formErrors, setFormErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  
  // Manage Subjects modal states
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [selectedClassForSubjects, setSelectedClassForSubjects] = useState(null);
  const [availableSubjects, setAvailableSubjects] = useState([]);
  const [assignedSubjectIds, setAssignedSubjectIds] = useState([]); // current from DB
  const [selectedSubjectIds, setSelectedSubjectIds] = useState([]); // UI selection
  const [subjectMypYearMap, setSubjectMypYearMap] = useState({}); // { [subject_id]: { s1: myp_year, s2: myp_year } }
  const [detailKelasIdMap, setDetailKelasIdMap] = useState({}); // { [subject_id]: detail_kelas_id }
  const [teacherOverrideMap, setTeacherOverrideMap] = useState({}); // { [subject_id]: teacher_user_id | null }
  const [subjectsLoading, setSubjectsLoading] = useState(false);
  const [subjectsSaving, setSubjectsSaving] = useState(false);
  const [subjectModalTab, setSubjectModalTab] = useState('subjects');
  const [mergedCropSrc, setMergedCropSrc] = useState(null);
  const mergedCropCallbackRef = useRef(null);
  
  // Manage Students modal states
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [selectedClassForStudents, setSelectedClassForStudents] = useState(null);
  const [availableStudents, setAvailableStudents] = useState([]); // users with is_student=true
  const [assignedStudentIds, setAssignedStudentIds] = useState([]); // from detail_siswa
  const [selectedStudentIds, setSelectedStudentIds] = useState([]); // UI selection
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsSaving, setStudentsSaving] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  // Students already assigned to another class in the same year
  const [yearConflictByUser, setYearConflictByUser] = useState(new Map()); // user_id -> { kelas_id, kelas_nama }

  // View Roster modal states (Read-only list of enrolled students)
  const [rosterModalOpen, setRosterModalOpen] = useState(false);
  const [selectedClassForRoster, setSelectedClassForRoster] = useState(null);
  const [rosterSearch, setRosterSearch] = useState('');
  
  // Area of Development modal states (strictly for Nursery classes)
  const [devAreaModalOpen, setDevAreaModalOpen] = useState(false);
  const [selectedClassForDevArea, setSelectedClassForDevArea] = useState(null);
  const [devAreas, setDevAreas] = useState([]);
  const [devAreasLoading, setDevAreasLoading] = useState(false);
  const [devAreasSaving, setDevAreasSaving] = useState(false);
  const [deletedAreaIds, setDeletedAreaIds] = useState([]);
  const [deletedCriteriaIds, setDeletedCriteriaIds] = useState([]);
  const [copyableClasses, setCopyableClasses] = useState([]);
  const [sourceClassIdForCopy, setSourceClassIdForCopy] = useState('');
  const [copyingDevArea, setCopyingDevArea] = useState(false);
  
  // Notification modal states
  const [notification, setNotification] = useState({
    isOpen: false,
    title: '',
    message: '',
    type: 'success'
  });

  // Filter states
  const [filters, setFilters] = useState({
    year: '',
    unit: '',
    waliKelas: '',
    search: ''
  });

  // Cache roles for display
  const [roles, setRoles] = useState([]);

  useEffect(() => {
    fetchClasses();
    fetchUsers();
    fetchUnits();
    fetchYears();
  }, []);

  // Show notification helper
  const showNotification = (title, message, type = 'success') => {
    setNotification({
      isOpen: true,
      title,
      message,
      type
    });
  };

  const openViewRoster = (kelas) => {
    setSelectedClassForRoster(kelas);
    setRosterSearch('');
    setRosterModalOpen(true);
  };

  const fetchClasses = async () => {
    try {
      setLoading(true);
      setError('');
      
      let classesData = [];
      const resClasses = await supabase
        .from('kelas')
        .select('kelas_id, kelas_nama, kelas_user_id, kelas_user_id_2, kelas_unit_id, kelas_year_id, is_nursery, stamp_level')
        .order('kelas_id');

      if (resClasses.error && (resClasses.error.message?.includes('stamp_level') || resClasses.error.message?.includes('kelas_user_id_2'))) {
        const resWithCo = await supabase
          .from('kelas')
          .select('kelas_id, kelas_nama, kelas_user_id, kelas_user_id_2, kelas_unit_id, kelas_year_id, is_nursery')
          .order('kelas_id');
        if (resWithCo.error && resWithCo.error.message?.includes('kelas_user_id_2')) {
          const resFallback = await supabase
            .from('kelas')
            .select('kelas_id, kelas_nama, kelas_user_id, kelas_unit_id, kelas_year_id, is_nursery')
            .order('kelas_id');
          if (resFallback.error) throw new Error(resFallback.error.message);
          classesData = resFallback.data || [];
        } else if (resWithCo.error) {
          throw new Error(resWithCo.error.message);
        } else {
          classesData = resWithCo.data || [];
        }
      } else if (resClasses.error) {
        throw new Error(resClasses.error.message);
      } else {
        classesData = resClasses.data || [];
      }

      const { data: usersData, error: usersError } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang');

      if (usersError) {
        throw new Error(usersError.message);
      }

      const { data: unitsData, error: unitsError } = await supabase
        .from('unit')
        .select('unit_id, unit_name, is_pyp, is_myp, is_dp, is_school');

      if (unitsError) {
        throw new Error(unitsError.message);
      }

      const { data: yearsData, error: yearsError } = await supabase
        .from('year')
        .select('year_id, year_name');

      if (yearsError) {
        throw new Error(yearsError.message);
      }

      // Fetch all student-class relations with user names
      const { data: detailSiswaData } = await supabase
        .from('detail_siswa')
        .select('detail_siswa_kelas_id, detail_siswa_user_id, users(user_id, user_nama_depan, user_nama_belakang)');

      const studentsByClass = {};
      (detailSiswaData || []).forEach(row => {
        const kid = row.detail_siswa_kelas_id;
        if (!studentsByClass[kid]) studentsByClass[kid] = [];
        if (row.users) {
          studentsByClass[kid].push(row.users);
        }
      });

      const transformedData = classesData.map(kelas => {
        const user = usersData.find(u => u.user_id === kelas.kelas_user_id);
        const user2 = kelas.kelas_user_id_2 ? usersData.find(u => u.user_id === kelas.kelas_user_id_2) : null;
        const unit = unitsData.find(u => u.unit_id === kelas.kelas_unit_id);
        const year = yearsData.find(y => y.year_id === kelas.kelas_year_id);
        const studentList = studentsByClass[kelas.kelas_id] || [];
        const isPyp = Boolean(unit?.is_pyp) || (unit?.unit_name || '').toUpperCase().includes('PYP');
        const isMyp = Boolean(unit?.is_myp) || (unit?.unit_name || '').toUpperCase().includes('MYP');

        return {
          kelas_id: kelas.kelas_id,
          kelas_nama: kelas.kelas_nama,
          kelas_user_id: kelas.kelas_user_id,
          kelas_user_id_2: kelas.kelas_user_id_2 || null,
          kelas_unit_id: kelas.kelas_unit_id,
          kelas_year_id: kelas.kelas_year_id,
          user_nama_depan: user?.user_nama_depan || '',
          user_nama_belakang: user?.user_nama_belakang || '',
          user2_nama_depan: user2?.user_nama_depan || '',
          user2_nama_belakang: user2?.user_nama_belakang || '',
          unit_name: unit?.unit_name || '',
          is_pyp: isPyp,
          is_myp: isMyp,
          is_nursery: Boolean(kelas.is_nursery),
          stamp_level: kelas.stamp_level || '',
          year_name: year?.year_name || '',
          student_count: studentList.length,
          students: studentList,
        };
      });

      setClasses(transformedData);
    } catch (err) {
      console.error('Error fetching classes:', err);
      setError('Error fetching classes: ' + err.message);
      setClasses([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchUsers = async () => {
    try {
      const { data: usersData, error: usersError } = await supabase
        .from('users')
        .select('user_id, user_nama_depan, user_nama_belakang, user_role_id, user_unit_id')
        .eq('is_active', true)
        .order('user_nama_depan');

      if (usersError) throw new Error(usersError.message);

      const { data: rolesData, error: rolesError } = await supabase
        .from('role')
        .select('role_id, role_name, is_teacher, is_admin, is_principal, is_curriculum, is_counselor, is_student');

      if (rolesError) throw new Error(rolesError.message);

      const usersWithRoles = (usersData || []).map(user => {
        const role = (rolesData || []).find(r => Number(r.role_id) === Number(user.user_role_id));
        const isTeacherStaff = role
          ? (Boolean(role.is_teacher) || Boolean(role.is_admin) || Boolean(role.is_principal) || Boolean(role.is_curriculum) || Boolean(role.is_counselor)) && !role.is_student
          : false;

        return {
          ...user,
          role_name: role?.role_name || 'Unknown Role',
          is_teacher: isTeacherStaff
        };
      });

      setUsers(usersWithRoles || []);
      setRoles(rolesData || []);
    } catch (err) {
      console.error('Error fetching users:', err);
    }
  };

  const fetchUnits = async () => {
    try {
      const { data, error } = await supabase
        .from('unit')
        .select('unit_id, unit_name, is_pyp, is_myp, is_dp, is_school')
        .order('unit_name');

      if (error) throw new Error(error.message);
      setUnits(data || []);
    } catch (err) {
      console.error('Error fetching units:', err);
    }
  };

  const fetchYears = async () => {
    try {
      const { data, error } = await supabase
        .from('year')
        .select('year_id, year_name, start_date, end_date')
        .order('year_name');

      if (error) throw new Error(error.message);
      setYears(data || []);

      const today = new Date();
      const current = (data || []).find(y => {
        if (!y.start_date || !y.end_date) return false;
        return new Date(y.start_date) <= today && today <= new Date(y.end_date);
      });
      if (current) {
        setFilters(prev => ({ ...prev, year: String(current.year_id) }));
      }
    } catch (err) {
      console.error('Error fetching years:', err);
    }
  };

  // Open Manage Subjects modal for a class
  const openManageSubjects = async (kelas) => {
    setSelectedClassForSubjects(kelas);
    setSubjectModalTab('subjects');
    setSubjectModalOpen(true);
    setAvailableSubjects([]);
    setAssignedSubjectIds([]);
    setSelectedSubjectIds([]);
    setTeacherOverrideMap({});
    setSubjectsLoading(true);

    try {
      const { data: subjectsData, error: subjectsError } = await supabase
        .from('subject')
        .select('subject_id, subject_name, subject_unit_id, subject_icon, subject_user_id, core_subject, print_order, subject_group_id, custom_grade_boundaries')
        .eq('subject_unit_id', kelas.kelas_unit_id)
        .order('subject_name');

      if (subjectsError) throw new Error(subjectsError.message);

      const { data: details, error: detailError } = await supabase
        .from('detail_kelas')
        .select('detail_kelas_id, detail_kelas_subject_id, myp_year_s1, myp_year_s2, teacher_user_id')
        .eq('detail_kelas_kelas_id', kelas.kelas_id);

      if (detailError) throw new Error(detailError.message);

      const assignedIds = (details || []).map(d => d.detail_kelas_subject_id);
      const mypMap = {};
      const idMap = {};
      const teacherMap = {};
      (details || []).forEach(d => {
        mypMap[d.detail_kelas_subject_id] = { s1: d.myp_year_s1 ?? 1, s2: d.myp_year_s2 ?? 1 };
        idMap[d.detail_kelas_subject_id] = d.detail_kelas_id;
        teacherMap[d.detail_kelas_subject_id] = d.teacher_user_id ?? null;
      });
      setAvailableSubjects(subjectsData || []);
      setAssignedSubjectIds(assignedIds);
      setSelectedSubjectIds(assignedIds);
      setSubjectMypYearMap(mypMap);
      setDetailKelasIdMap(idMap);
      setTeacherOverrideMap(teacherMap);

    } catch (err) {
      console.error('Error opening Manage Subjects:', err);
      showNotification(t('classManagement.notifErrorTitle') || 'Error', (t('classManagement.loadSubjectsErrorPrefix') || 'Failed to load subjects/relations: ') + err.message, 'error');
    } finally {
      setSubjectsLoading(false);
    }
  };

  // Open Manage Students modal for a class
  const openManageStudents = async (kelas) => {
    setSelectedClassForStudents(kelas);
    setStudentModalOpen(true);
    setAvailableStudents([]);
    setAssignedStudentIds([]);
    setSelectedStudentIds([]);
    setStudentsLoading(true);

    try {
      const { data: studentRoles, error: studentRolesErr } = await supabase
        .from('role')
        .select('role_id, role_name, is_student')
        .eq('is_student', true);
      if (studentRolesErr) throw new Error(studentRolesErr.message);

      const studentRoleIds = (studentRoles || []).map(r => r.role_id);

      let studentsData = [];
      if (studentRoleIds.length > 0) {
        const { data: uData, error: usersError } = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, user_role_id')
          .eq('is_active', true)
          .in('user_role_id', studentRoleIds)
          .order('user_nama_depan');
        if (usersError) throw new Error(usersError.message);
        studentsData = uData || [];
      }

      const combinedRoles = [...(roles || []), ...(studentRoles || [])];
      const roleMap = new Map(combinedRoles.map(r => [r.role_id, r.role_name]));
      const studentsWithRole = (studentsData || []).map(u => ({
        ...u,
        role_name: roleMap.get(u.user_role_id) || 'Student'
      }));

      const sameYearClassIds = classes
        .filter(c => c.kelas_year_id === kelas.kelas_year_id)
        .map(c => c.kelas_id);

      const studentsRes = await fetch(
        `/api/class/students?kelas_id=${kelas.kelas_id}&year_kelas_ids=${sameYearClassIds.join(',')}`
      );
      if (!studentsRes.ok) throw new Error('Failed to load student assignments');
      const { assigned: assignedIds, year_details: allYearDetails } = await studentsRes.json();

      const kelasMap = new Map(classes.map(c => [c.kelas_id, c.kelas_nama]));
      const conflictMap = new Map();
      for (const row of (allYearDetails || [])) {
        if (row.detail_siswa_kelas_id !== kelas.kelas_id) {
          conflictMap.set(row.detail_siswa_user_id, {
            kelas_id: row.detail_siswa_kelas_id,
            kelas_nama: kelasMap.get(row.detail_siswa_kelas_id) || ''
          });
        }
      }

      setYearConflictByUser(conflictMap);
      setAvailableStudents(studentsWithRole);
      setAssignedStudentIds(assignedIds);
      setSelectedStudentIds(assignedIds);
    } catch (err) {
      console.error('Error opening Manage Students:', err);
      showNotification(t('classManagement.notifErrorTitle') || 'Error', (t('classManagement.loadStudentsErrorPrefix') || 'Failed to load students/relations: ') + err.message, 'error');
    } finally {
      setStudentsLoading(false);
    }
  };

  const toggleStudentSelection = (userId) => {
    if (yearConflictByUser.has(userId)) return;
    setSelectedStudentIds(prev => {
      const set = new Set(prev);
      if (set.has(userId)) set.delete(userId); else set.add(userId);
      return Array.from(set);
    });
  };

  const saveStudents = async () => {
    if (!selectedClassForStudents) return;
    setStudentsSaving(true);
    try {
      const existing = new Set(assignedStudentIds);
      const selected = new Set(selectedStudentIds);
      const toAddRaw = Array.from(selected).filter(id => !existing.has(id));
      const toAdd = toAddRaw.filter(id => !yearConflictByUser.has(id));
      const toRemove = Array.from(existing).filter(id => !selected.has(id));

      const res = await fetch('/api/class/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kelas_id: selectedClassForStudents.kelas_id,
          to_add: toAdd,
          to_remove: toRemove,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to save');
      }

      setAssignedStudentIds(selectedStudentIds);
      showNotification(t('classManagement.notifSuccessTitle') || 'Success', t('classManagement.studentsSaved') || 'Class-student relations saved successfully.', 'success');
      setStudentModalOpen(false);
      setSelectedClassForStudents(null);
      await fetchClasses();

      const blocked = toAddRaw.filter(id => yearConflictByUser.has(id));
      if (blocked.length > 0) {
        const name = (id) => {
          const u = availableStudents.find(s => s.user_id === id);
          return u ? `${u.user_nama_depan} ${u.user_nama_belakang}` : `User ${id}`;
        };
        const details = blocked.map(id => {
          const info = yearConflictByUser.get(id);
          const line = t('classManagement.partialItem', { name: name(id), class: info?.kelas_nama || info?.kelas_id || '?' });
          return line || `- ${name(id)} (already in class ${info?.kelas_nama || info?.kelas_id || '?'})`;
        }).join('\n');
        showNotification(t('classManagement.studentsPartialTitle') || 'Some not saved', (t('classManagement.studentsPartialMessagePrefix') || 'Some students couldn\'t be added because they\'re already assigned to another class in the same academic year:') + '\n' + details, 'error');
      }
    } catch (err) {
      showNotification(t('classManagement.notifErrorTitle') || 'Error', (t('classManagement.saveStudentsErrorPrefix') || 'Failed to save student relations: ') + err.message, 'error');
    } finally {
      setStudentsSaving(false);
    }
  };

  const toggleSubjectSelection = (subjectId) => {
    setSelectedSubjectIds(prev => {
      const set = new Set(prev);
      if (set.has(subjectId)) set.delete(subjectId); else set.add(subjectId);
      return Array.from(set);
    });
  };

  const saveSubjects = async () => {
    if (!selectedClassForSubjects) return;
    setSubjectsSaving(true);
    try {
      const existing = new Set(assignedSubjectIds);
      const selected = new Set(selectedSubjectIds);
      const toAdd = Array.from(selected).filter(id => !existing.has(id));
      const toRemove = Array.from(existing).filter(id => !selected.has(id));

      if (toAdd.length > 0) {
        const rows = toAdd.map(subjectId => ({
          detail_kelas_subject_id: subjectId,
          detail_kelas_kelas_id: selectedClassForSubjects.kelas_id,
          myp_year_s1: subjectMypYearMap[subjectId]?.s1 ?? 1,
          myp_year_s2: subjectMypYearMap[subjectId]?.s2 ?? 1,
          teacher_user_id: teacherOverrideMap[subjectId] || null
        }));
        const { error: insertErr } = await supabase
          .from('detail_kelas')
          .insert(rows);
        if (insertErr) throw new Error(insertErr.message);
      }

      const toKeep = Array.from(selected).filter(id => existing.has(id));
      for (const subjectId of toKeep) {
        if (detailKelasIdMap[subjectId]) {
          const { error: updateErr } = await supabase
            .from('detail_kelas')
            .update({
              myp_year_s1: subjectMypYearMap[subjectId]?.s1 ?? 1,
              myp_year_s2: subjectMypYearMap[subjectId]?.s2 ?? 1,
              teacher_user_id: teacherOverrideMap[subjectId] || null
            })
            .eq('detail_kelas_id', detailKelasIdMap[subjectId]);
          if (updateErr) throw new Error(updateErr.message);
        }
      }

      if (toRemove.length > 0) {
        const { error: deleteErr } = await supabase
          .from('detail_kelas')
          .delete()
          .eq('detail_kelas_kelas_id', selectedClassForSubjects.kelas_id)
          .in('detail_kelas_subject_id', toRemove);
        if (deleteErr) throw new Error(deleteErr.message);
      }

      setAssignedSubjectIds(selectedSubjectIds);
      showNotification(t('classManagement.notifSuccessTitle') || 'Success', t('classManagement.subjectsSaved') || 'Class-subject relations saved successfully.', 'success');
      setSubjectModalOpen(false);
      setSelectedClassForSubjects(null);
    } catch (err) {
      showNotification(t('classManagement.notifErrorTitle') || 'Error', (t('classManagement.saveSubjectsErrorPrefix') || 'Failed to save subject relations: ') + err.message, 'error');
    } finally {
      setSubjectsSaving(false);
    }
  };

  // ─── AREA OF DEVELOPMENT (NURSERY ONLY) HANDLERS ───
  const openManageDevAreas = async (kelas) => {
    setSelectedClassForDevArea(kelas);
    setDevAreaModalOpen(true);
    setDevAreasLoading(true);
    setDeletedAreaIds([]);
    setDeletedCriteriaIds([]);

    try {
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
        .eq('kelas_id', kelas.kelas_id)
        .order('sort_order', { ascending: true })
        .order('area_id', { ascending: true });

      if (aErr) throw new Error(aErr.message);

      if (areas && areas.length > 0) {
        const formatted = areas.map(a => ({
          area_id: a.area_id,
          area_name: a.area_name || '',
          criteria: (a.criteria || [])
            .sort((c1, c2) => (c1.sort_order || 0) - (c2.sort_order || 0))
            .map(c => ({
              criteria_id: c.criteria_id,
              criteria_text: c.criteria_text || '',
              criteria_translation: c.criteria_translation || ''
            }))
        }));
        setDevAreas(formatted);
      } else {
        setDevAreas([
          {
            area_id: null,
            area_name: '',
            criteria: [
              {
                criteria_id: null,
                criteria_text: '',
                criteria_translation: ''
              }
            ]
          }
        ]);
      }

      // Fetch classes that have development areas configured (excluding current class)
      const { data: allDevAreas } = await supabase
        .from('class_development_areas')
        .select('kelas_id')
        .neq('kelas_id', kelas.kelas_id);

      if (allDevAreas && allDevAreas.length > 0) {
        const counts = {};
        allDevAreas.forEach(row => {
          counts[row.kelas_id] = (counts[row.kelas_id] || 0) + 1;
        });

        const list = Object.keys(counts)
          .map(kId => {
            const classObj = classes.find(c => Number(c.kelas_id) === Number(kId));
            if (!classObj) return null;
            return {
              kelas_id: classObj.kelas_id,
              kelas_nama: classObj.kelas_nama,
              year_name: classObj.year_name,
              area_count: counts[kId]
            };
          })
          .filter(Boolean)
          .sort((a, b) => a.kelas_nama.localeCompare(b.kelas_nama));

        setCopyableClasses(list);
      } else {
        setCopyableClasses([]);
      }
      setSourceClassIdForCopy('');
    } catch (err) {
      console.error('Error fetching dev areas:', err);
      showNotification('Error', 'Failed to load Area of Development: ' + err.message, 'error');
      setDevAreas([]);
    } finally {
      setDevAreasLoading(false);
    }
  };

  const executeCopyFromClass = async () => {
    if (!sourceClassIdForCopy) return;
    setCopyingDevArea(true);
    try {
      const { data: srcAreas, error: sErr } = await supabase
        .from('class_development_areas')
        .select(`
          area_name,
          sort_order,
          criteria:class_development_criteria(
            criteria_text,
            criteria_translation,
            sort_order
          )
        `)
        .eq('kelas_id', Number(sourceClassIdForCopy))
        .order('sort_order', { ascending: true })
        .order('area_id', { ascending: true });

      if (sErr) throw new Error(sErr.message);

      if (!srcAreas || srcAreas.length === 0) {
        showNotification('Notice', 'The selected class has no Area of Development configured.', 'info');
        return;
      }

      const currentDbAreaIds = devAreas.map(a => a.area_id).filter(Boolean);
      if (currentDbAreaIds.length > 0) {
        setDeletedAreaIds(prev => [...prev, ...currentDbAreaIds]);
      }

      const cloned = srcAreas.map(a => ({
        area_id: null,
        area_name: a.area_name || '',
        criteria: (a.criteria || [])
          .sort((c1, c2) => (c1.sort_order || 0) - (c2.sort_order || 0))
          .map(c => ({
            criteria_id: null,
            criteria_text: c.criteria_text || '',
            criteria_translation: c.criteria_translation || ''
          }))
      }));

      setDevAreas(cloned);
      setSourceClassIdForCopy('');
      showNotification(
        'Success',
        `Successfully copied ${cloned.length} areas from ${sourceClass?.kelas_nama || 'class'}! Remember to click "Save Changes" to save.`,
        'success'
      );
    } catch (err) {
      console.error('Error copying dev areas:', err);
      showNotification('Error', 'Failed to copy Area of Development: ' + err.message, 'error');
    } finally {
      setCopyingDevArea(false);
    }
  };

  const addArea = () => {
    setDevAreas(prev => [
      ...prev,
      {
        area_id: null,
        area_name: '',
        criteria: [
          { criteria_id: null, criteria_text: '', criteria_translation: '' }
        ]
      }
    ]);
  };

  const removeArea = (areaIndex) => {
    setDevAreas(prev => {
      const target = prev[areaIndex];
      if (target?.area_id) {
        setDeletedAreaIds(d => [...d, target.area_id]);
      }
      return prev.filter((_, idx) => idx !== areaIndex);
    });
  };

  const updateAreaName = (areaIndex, value) => {
    setDevAreas(prev => {
      const copy = [...prev];
      copy[areaIndex] = { ...copy[areaIndex], area_name: value };
      return copy;
    });
  };

  const addCriterion = (areaIndex) => {
    setDevAreas(prev => {
      const copy = [...prev];
      const area = copy[areaIndex];
      copy[areaIndex] = {
        ...area,
        criteria: [
          ...(area.criteria || []),
          { criteria_id: null, criteria_text: '', criteria_translation: '' }
        ]
      };
      return copy;
    });
  };

  const removeCriterion = (areaIndex, critIndex) => {
    setDevAreas(prev => {
      const copy = [...prev];
      const area = copy[areaIndex];
      const target = area.criteria[critIndex];
      if (target?.criteria_id) {
        setDeletedCriteriaIds(d => [...d, target.criteria_id]);
      }
      copy[areaIndex] = {
        ...area,
        criteria: area.criteria.filter((_, idx) => idx !== critIndex)
      };
      return copy;
    });
  };

  const updateCriterion = (areaIndex, critIndex, field, value) => {
    setDevAreas(prev => {
      const copy = [...prev];
      const area = copy[areaIndex];
      const crits = [...area.criteria];
      crits[critIndex] = { ...crits[critIndex], [field]: value };
      copy[areaIndex] = { ...area, criteria: crits };
      return copy;
    });
  };

  const insertCriterion = (areaIndex, afterCritIndex) => {
    setDevAreas(prev => {
      const copy = [...prev];
      const area = copy[areaIndex];
      const crits = [...(area.criteria || [])];
      crits.splice(afterCritIndex + 1, 0, {
        criteria_id: null,
        criteria_text: '',
        criteria_translation: ''
      });
      copy[areaIndex] = { ...area, criteria: crits };
      return copy;
    });
  };

  const moveCriterion = (areaIndex, critIndex, direction) => {
    setDevAreas(prev => {
      const copy = [...prev];
      const area = copy[areaIndex];
      const crits = [...(area.criteria || [])];
      const targetIndex = critIndex + direction;
      if (targetIndex < 0 || targetIndex >= crits.length) return prev;
      const temp = crits[critIndex];
      crits[critIndex] = crits[targetIndex];
      crits[targetIndex] = temp;
      copy[areaIndex] = { ...area, criteria: crits };
      return copy;
    });
  };

  const moveArea = (areaIndex, direction) => {
    setDevAreas(prev => {
      const targetIndex = areaIndex + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[areaIndex];
      copy[areaIndex] = copy[targetIndex];
      copy[targetIndex] = temp;
      return copy;
    });
  };

  const handleCopyFromClass = () => {
    if (!sourceClassIdForCopy) return;
    const sourceClass = copyableClasses.find(c => String(c.kelas_id) === String(sourceClassIdForCopy));
    const hasExistingContent = devAreas.some(a => (a.area_name || '').trim() || (a.criteria || []).some(c => (c.criteria_text || '').trim()));
    if (hasExistingContent) {
      setConfirmDialog({
        isOpen: true,
        title: 'Replace Current Areas?',
        message: `Copying will replace the current areas in this modal with areas from "${sourceClass?.kelas_nama || 'selected class'}". Continue?`,
        confirmLabel: 'Yes, Copy Areas',
        danger: false,
        onConfirm: async () => {
          closeConfirmDialog();
          await executeCopyFromClass();
        }
      });
      return;
    }
    executeCopyFromClass();
  };

  const handleSaveDevAreas = async () => {
    if (!selectedClassForDevArea) return;
    setDevAreasSaving(true);

    try {
      if (deletedAreaIds.length > 0) {
        const { error: delAreaErr } = await supabase
          .from('class_development_areas')
          .delete()
          .in('area_id', deletedAreaIds);
        if (delAreaErr) throw new Error(delAreaErr.message);
      }

      if (deletedCriteriaIds.length > 0) {
        const { error: delCritErr } = await supabase
          .from('class_development_criteria')
          .delete()
          .in('criteria_id', deletedCriteriaIds);
        if (delCritErr) throw new Error(delCritErr.message);
      }

      for (let aIdx = 0; aIdx < devAreas.length; aIdx++) {
        const area = devAreas[aIdx];
        const trimmedAreaName = (area.area_name || '').trim();

        if (!trimmedAreaName && (!area.criteria || area.criteria.length === 0)) continue;

        let currentAreaId = area.area_id;

        if (currentAreaId) {
          const { error: uErr } = await supabase
            .from('class_development_areas')
            .update({
              area_name: trimmedAreaName || 'Untitled Area',
              sort_order: aIdx,
              updated_at: new Date().toISOString()
            })
            .eq('area_id', currentAreaId);
          if (uErr) throw new Error(uErr.message);
        } else {
          const { data: newArea, error: iErr } = await supabase
            .from('class_development_areas')
            .insert({
              kelas_id: selectedClassForDevArea.kelas_id,
              area_name: trimmedAreaName || 'Untitled Area',
              sort_order: aIdx
            })
            .select('area_id')
            .single();
          if (iErr) throw new Error(iErr.message);
          currentAreaId = newArea.area_id;
        }

        const criteriaList = area.criteria || [];
        for (let cIdx = 0; cIdx < criteriaList.length; cIdx++) {
          const crit = criteriaList[cIdx];
          const trimmedText = (crit.criteria_text || '').trim();
          const trimmedTrans = (crit.criteria_translation || '').trim();

          if (!trimmedText && !trimmedTrans) continue;

          if (crit.criteria_id) {
            const { error: cUpErr } = await supabase
              .from('class_development_criteria')
              .update({
                criteria_text: trimmedText,
                criteria_translation: trimmedTrans,
                sort_order: cIdx,
                updated_at: new Date().toISOString()
              })
              .eq('criteria_id', crit.criteria_id);
            if (cUpErr) throw new Error(cUpErr.message);
          } else {
            const { error: cInErr } = await supabase
              .from('class_development_criteria')
              .insert({
                area_id: currentAreaId,
                criteria_text: trimmedText,
                criteria_translation: trimmedTrans,
                sort_order: cIdx
              });
            if (cInErr) throw new Error(cInErr.message);
          }
        }
      }

      showNotification('Success', 'Area of Development settings saved successfully.', 'success');
      setDevAreaModalOpen(false);
      setSelectedClassForDevArea(null);
    } catch (err) {
      console.error('Error saving dev areas:', err);
      showNotification('Error', 'Failed to save Area of Development: ' + err.message, 'error');
    } finally {
      setDevAreasSaving(false);
    }
  };

  const processErrorMessage = (errorMessage) => {
    const message = errorMessage?.toLowerCase() || '';
    if (message.includes('duplicate key value violates unique constraint') && message.includes('kelas_nama')) {
      return t('classManagement.classNameDuplicate') || 'Class name already in use. Please choose a different name.';
    }
    if (message.includes('foreign key constraint') || message.includes('violates foreign key')) {
      return t('classManagement.invalidSelection') || 'Invalid selection. Please ensure homeroom teacher and unit are correct.';
    }
    if (message.includes('all fields are required') || message.includes('cannot be null')) {
      return t('classManagement.requiredFields') || 'All fields are required.';
    }
    if (message.includes('connection') || message.includes('network')) {
      return t('classManagement.connectionError') || 'Connection issue. Please try again.';
    }
    if (message.includes('server error') || message.includes('internal server error')) {
      return t('classManagement.serverError') || 'Server error. Please try again or contact administrator.';
    }
    return errorMessage;
  };

  // Filter classes based on selected filters
  const filteredClasses = useMemo(() => {
    return classes.filter(kelas => {
      const yearMatch = !filters.year || String(kelas.kelas_year_id) === String(filters.year);
      const unitMatch = !filters.unit || kelas.unit_name === filters.unit;
      const waliKelasMatch = !filters.waliKelas || 
        `${kelas.user_nama_depan} ${kelas.user_nama_belakang}`.toLowerCase().includes(filters.waliKelas.toLowerCase());
      const searchMatch = !filters.search ||
        (kelas.kelas_nama || '').toLowerCase().includes(filters.search.toLowerCase()) ||
        `${kelas.user_nama_depan} ${kelas.user_nama_belakang}`.toLowerCase().includes(filters.search.toLowerCase());
      
      return yearMatch && unitMatch && waliKelasMatch && searchMatch;
    });
  }, [classes, filters]);

  const getUniqueYears = () => {
    const seen = new Map();
    classes.forEach(k => { if (k.kelas_year_id && k.year_name) seen.set(k.kelas_year_id, k.year_name); });
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name })).sort((a, b) => String(b.name).localeCompare(String(a.name)));
  };

  const getUniqueUnits = () => {
    const src = filters.year ? classes.filter(k => String(k.kelas_year_id) === String(filters.year)) : classes;
    const unitSet = new Set(src.map(k => k.unit_name).filter(Boolean));
    return Array.from(unitSet).sort();
  };

  const validateForm = () => {
    const errors = {};
    if (!formData.kelas_nama.trim()) {
      errors.kelas_nama = t('classManagement.validation.classNameRequired') || 'Class name is required';
    } else if (formData.kelas_nama.length < 2) {
      errors.kelas_nama = t('classManagement.validation.classNameMin') || 'Class name must be at least 2 characters';
    }
    if (!formData.kelas_user_id) {
      errors.kelas_user_id = t('classManagement.validation.waliKelasRequired') || 'Homeroom teacher is required';
    }
    if (!formData.kelas_unit_id) {
      errors.kelas_unit_id = t('classManagement.validation.unitRequired') || 'Unit is required';
    }
    if (!formData.kelas_year_id) {
      errors.kelas_year_id = t('classManagement.validation.yearRequired') || 'Academic year is required';
    }

    // Validation for secondary teacher
    const selectedUnitObj = units.find(u => Number(u.unit_id) === Number(formData.kelas_unit_id));
    const isPypUnit = Boolean(selectedUnitObj?.is_pyp) || (selectedUnitObj?.unit_name || '').toUpperCase().includes('PYP');
    if (isPypUnit && formData.kelas_user_id_2 && String(formData.kelas_user_id_2) === String(formData.kelas_user_id)) {
      errors.kelas_user_id_2 = 'Homeroom Teacher 2 cannot be the same person as Homeroom Teacher 1';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSubmitting(true);
    try {
      const selectedUnitObj = units.find(u => Number(u.unit_id) === Number(formData.kelas_unit_id));
      const isPypUnit = Boolean(selectedUnitObj?.is_pyp) || (selectedUnitObj?.unit_name || '').toUpperCase().includes('PYP');
      const isMypUnit = Boolean(selectedUnitObj?.is_myp) || (selectedUnitObj?.unit_name || '').toUpperCase().includes('MYP');

      const submitData = {
        kelas_nama: formData.kelas_nama.trim(),
        kelas_user_id: Number(formData.kelas_user_id),
        kelas_unit_id: Number(formData.kelas_unit_id),
        kelas_year_id: Number(formData.kelas_year_id),
        is_nursery: isPypUnit ? Boolean(formData.is_nursery) : false,
        stamp_level: isMypUnit ? (formData.stamp_level || null) : null
      };

      if (isPypUnit && formData.kelas_user_id_2) {
        submitData.kelas_user_id_2 = Number(formData.kelas_user_id_2);
      } else {
        submitData.kelas_user_id_2 = null;
      }

      const saveClass = async (dataToSave) => {
        if (editingClass) {
          return supabase.from('kelas').update(dataToSave).eq('kelas_id', editingClass.kelas_id);
        }
        return supabase.from('kelas').insert([dataToSave]);
      };

      let result = await saveClass(submitData);
      if (result.error && (result.error.code === '42703' || String(result.error.message || '').includes('stamp_level'))) {
        const { stamp_level, ...fallbackSubmit } = submitData;
        result = await saveClass(fallbackSubmit);
      }

      if (result.error) {
        if (result.error.message?.includes('kelas_user_id_2')) {
          throw new Error("Column 'kelas_user_id_2' does not exist in the database yet. Please run 'migrations/add-kelas-user-id-2.sql' in your Supabase SQL Editor first.");
        }
        throw new Error(result.error.message);
      }

      await fetchClasses();
      setShowForm(false);
      setEditingClass(null);
      setFormData({ kelas_nama: '', kelas_user_id: '', kelas_user_id_2: '', kelas_unit_id: '', kelas_year_id: '', is_nursery: false, stamp_level: '' });
      setError('');
      showNotification(
        t('classManagement.notifSuccessTitle') || 'Success',
        editingClass ? (t('classManagement.classUpdated') || 'Class updated successfully') : (t('classManagement.classCreated') || 'Class created successfully'),
        'success'
      );
    } catch (err) {
      const friendlyErrorMessage = processErrorMessage(err.message);
      setError('Error: ' + friendlyErrorMessage);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (kelas) => {
    setEditingClass(kelas);
    setFormData({
      kelas_nama: kelas.kelas_nama,
      kelas_user_id: kelas.kelas_user_id,
      kelas_user_id_2: kelas.kelas_user_id_2 || '',
      kelas_unit_id: kelas.kelas_unit_id,
      kelas_year_id: kelas.kelas_year_id,
      is_nursery: Boolean(kelas.is_nursery),
      stamp_level: kelas.stamp_level || ''
    });
    setShowForm(true);
    setFormErrors({});
    setError('');
  };

  const handleDelete = (kelas) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Delete Class',
      message: t('classManagement.confirmDeleteQuestion', { name: kelas.kelas_nama }) || `Are you sure you want to delete class "${kelas.kelas_nama}"?`,
      confirmLabel: 'Yes, Delete',
      danger: true,
      onConfirm: async () => {
        closeConfirmDialog();
        try {
          const { error } = await supabase
            .from('kelas')
            .delete()
            .eq('kelas_id', kelas.kelas_id);

          if (error) throw new Error(error.message);

          await fetchClasses();
          showNotification(
            t('classManagement.notifSuccessTitle') || 'Success',
            t('classManagement.deleted') || 'Class deleted successfully!',
            'success'
          );
        } catch (err) {
          const friendlyErrorMessage = processErrorMessage(err.message);
          showNotification(t('classManagement.notifErrorTitle') || 'Error', friendlyErrorMessage, 'error');
        }
      }
    });
  };

  const handleAddNew = () => {
    setEditingClass(null);
    setFormData({
      kelas_nama: '',
      kelas_user_id: '',
      kelas_user_id_2: '',
      kelas_unit_id: '',
      kelas_year_id: '',
      is_nursery: false
    });
    setShowForm(true);
    setFormErrors({});
    setError('');
  };

  return (
    <div
      className="min-h-screen p-6 sm:px-8 space-y-6"
      style={{
        background: theme.pageBg,
        color: theme.textPrimary,
        fontFamily: "'Geist Sans', 'SF Pro Display', system-ui, -apple-system, sans-serif"
      }}
    >

      {/* ─── Editorial Header (Consistent with /data/pyp) ─── */}
      <div className="pb-5 border-b flex flex-col md:flex-row md:items-end justify-between gap-4" style={{ borderColor: theme.border }}>
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono tracking-wider uppercase mb-1.5" style={{ color: theme.textSecondary }}>
            <span>[ACADEMIC]</span>
            <span>/</span>
            <span>[MASTER DATA]</span>
            <span>/</span>
            <span className="font-semibold" style={{ color: ui.blue.text }}>[CLASSES]</span>
          </div>
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-md flex items-center justify-center border shrink-0"
              style={{ background: ui.blue.bg, borderColor: ui.blue.border, color: ui.blue.text }}
            >
              <FontAwesomeIcon icon={faChalkboardTeacher} className="text-base" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight" style={{ color: theme.textPrimary, letterSpacing: '-0.02em', margin: 0 }}>
                {t('classManagement.title') || 'Class Management'}
              </h1>
              <p className="text-xs mt-0.5" style={{ color: theme.textSecondary, margin: '2px 0 0 0' }}>
                Manage classes, homeroom teachers, student rosters, MYP subjects, and Learning Progression areas.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* View Mode Segment Toggle */}
          <div className="inline-flex p-1 rounded-md border" style={{ background: theme.cardBg, borderColor: theme.border }}>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className="px-3 py-1.5 rounded text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5"
              style={{
                background: viewMode === 'grid' ? theme.textPrimary : 'transparent',
                color: viewMode === 'grid' ? (isDark ? '#18171A' : '#FFFFFF') : theme.textSecondary,
                border: 'none'
              }}
            >
              <FontAwesomeIcon icon={faThLarge} className="text-[11px]" />
              <span>Grid View</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className="px-3 py-1.5 rounded text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5"
              style={{
                background: viewMode === 'table' ? theme.textPrimary : 'transparent',
                color: viewMode === 'table' ? (isDark ? '#18171A' : '#FFFFFF') : theme.textSecondary,
                border: 'none'
              }}
            >
              <FontAwesomeIcon icon={faList} className="text-[11px]" />
              <span>Table View</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleAddNew}
            className="inline-flex items-center gap-2 text-xs font-semibold px-4 py-2 rounded-md transition-all cursor-pointer active:scale-[0.98]"
            style={btnPrimaryStyle}
          >
            <FontAwesomeIcon icon={faPlus} className="text-[11px]" />
            <span>{t('classManagement.addNew')?.replace(/^\+\s*/, '') || 'Add Class'}</span>
          </button>
        </div>
      </div>

      {/* ─── Search & Filter Toolbar ─── */}
      <div className="rounded-lg border p-4 space-y-3" style={{ background: theme.cardBg, borderColor: theme.border }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Quick Search */}
          <div>
            <Label className="text-[10px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: theme.textSecondary }}>
              1. Search Class / Teacher
            </Label>
            <div className="relative">
              <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: theme.textSecondary }} />
              <Input
                type="text"
                placeholder="Search class name or teacher..."
                value={filters.search}
                onChange={e => setFilters(p => ({ ...p, search: e.target.value }))}
                style={inputStyle}
                className="pl-8 text-xs w-full h-[36px]"
              />
            </div>
          </div>

          {/* Year Filter */}
          <div>
            <Label className="text-[10px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: theme.textSecondary }}>
              2. Academic Year
            </Label>
            <select
              value={filters.year}
              onChange={e => setFilters(prev => ({ ...prev, year: e.target.value, unit: '' }))}
              style={selectStyle}
              className="w-full px-3 py-2 text-xs font-semibold focus:outline-none h-[36px] cursor-pointer"
            >
              <option value="">All Academic Years</option>
              {getUniqueYears().map(y => (
                <option key={y.id} value={y.id}>{y.name}</option>
              ))}
            </select>
          </div>

          {/* Unit Filter */}
          <div>
            <Label className="text-[10px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: theme.textSecondary }}>
              3. Unit
            </Label>
            <select
              value={filters.unit}
              onChange={e => setFilters(prev => ({ ...prev, unit: e.target.value }))}
              style={selectStyle}
              className="w-full px-3 py-2 text-xs font-semibold focus:outline-none h-[36px] cursor-pointer"
            >
              <option value="">{t('classManagement.allUnits') || 'All Units'}</option>
              {getUniqueUnits().map(unit => (
                <option key={unit} value={unit}>{unit}</option>
              ))}
            </select>
          </div>

          {/* Homeroom Teacher Filter */}
          <div>
            <Label className="text-[10px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: theme.textSecondary }}>
              4. Homeroom Teacher
            </Label>
            <Input
              placeholder={t('classManagement.filterByWaliKelasPlaceholder') || 'Filter by homeroom teacher...'}
              value={filters.waliKelas}
              onChange={(e) => setFilters(prev => ({ ...prev, waliKelas: e.target.value }))}
              style={inputStyle}
              className="text-xs w-full h-[36px]"
            />
          </div>
        </div>

        {/* Active Filter Chips */}
        {(filters.year || filters.unit || filters.waliKelas || filters.search) && (
          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t text-xs" style={{ borderColor: theme.border }}>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider" style={{ color: theme.textSecondary }}>
              Active Filters:
            </span>

            {filters.year && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider border"
                style={{ background: ui.yellow.bg, color: ui.yellow.text, borderColor: ui.yellow.border }}
              >
                Year: {getUniqueYears().find(y => String(y.id) === String(filters.year))?.name || filters.year}
                <button type="button" onClick={() => setFilters(prev => ({ ...prev, year: '', unit: '' }))} className="hover:opacity-75 font-bold bg-transparent border-none cursor-pointer" style={{ color: ui.yellow.text }}>
                  <FontAwesomeIcon icon={faTimes} className="text-[9px]" />
                </button>
              </span>
            )}

            {filters.unit && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider border"
                style={{ background: ui.blue.bg, color: ui.blue.text, borderColor: ui.blue.border }}
              >
                Unit: {filters.unit}
                <button type="button" onClick={() => setFilters(prev => ({ ...prev, unit: '' }))} className="hover:opacity-75 font-bold bg-transparent border-none cursor-pointer" style={{ color: ui.blue.text }}>
                  <FontAwesomeIcon icon={faTimes} className="text-[9px]" />
                </button>
              </span>
            )}

            {filters.waliKelas && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider border"
                style={{ background: ui.green.bg, color: ui.green.text, borderColor: ui.green.border }}
              >
                Homeroom: {filters.waliKelas}
                <button type="button" onClick={() => setFilters(prev => ({ ...prev, waliKelas: '' }))} className="hover:opacity-75 font-bold bg-transparent border-none cursor-pointer" style={{ color: ui.green.text }}>
                  <FontAwesomeIcon icon={faTimes} className="text-[9px]" />
                </button>
              </span>
            )}

            {filters.search && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider border"
                style={{ background: ui.purple.bg, color: ui.purple.text, borderColor: ui.purple.border }}
              >
                Search: {filters.search}
                <button type="button" onClick={() => setFilters(prev => ({ ...prev, search: '' }))} className="hover:opacity-75 font-bold bg-transparent border-none cursor-pointer" style={{ color: ui.purple.text }}>
                  <FontAwesomeIcon icon={faTimes} className="text-[9px]" />
                </button>
              </span>
            )}

            <button
              type="button"
              onClick={() => setFilters({ year: '', unit: '', waliKelas: '', search: '' })}
              className="text-xs font-semibold hover:underline ml-1 bg-transparent border-none cursor-pointer"
              style={{ color: theme.textSecondary }}
            >
              Clear all filters
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg border text-xs font-semibold" style={{ background: ui.red.bg, borderColor: ui.red.border, color: ui.red.text }}>
          {error}
        </div>
      )}

      {/* ─── CLASS LIST CONTENT (GRID / BENTO VIEW vs TABLE VIEW) ─── */}
      {loading ? (
        <div className="py-16 text-center text-xs flex flex-col items-center justify-center gap-2 rounded-lg border" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}>
          <FontAwesomeIcon icon={faSpinner} spin className="text-xl" style={{ color: ui.blue.text }} />
          <span className="font-semibold">Loading class architecture &amp; rosters...</span>
        </div>
      ) : filteredClasses.length === 0 ? (
        <div className="py-16 text-center text-xs rounded-lg border" style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}>
          <FontAwesomeIcon icon={faChalkboardTeacher} className="text-3xl mb-3 opacity-30" />
          <p className="font-bold text-sm" style={{ color: theme.textPrimary }}>No Classes Found</p>
          <p className="mt-1">
            {classes.length === 0 
              ? (t('classManagement.emptyNone') || 'No classes created yet. Click "Add Class" to set up your first class.')
              : (t('classManagement.emptyNoMatch') || 'No classes match the selected filter criteria.')
            }
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        /* ─── BENTO GRID VIEW (Flat Minimalist Cards) ─── */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredClasses.map((kelas) => {
            const teacherName = `${kelas.user_nama_depan || ''} ${kelas.user_nama_belakang || ''}`.trim() || 'Unassigned Teacher';
            const teacher2Name = `${kelas.user2_nama_depan || ''} ${kelas.user2_nama_belakang || ''}`.trim();
            const effStamp = kelas.is_myp
              ? (kelas.stamp_level || (/\b(grade|kelas|g)\s*(10|11|12)\b/i.test(kelas.kelas_nama || '') ? 'SMA' : 'SMP'))
              : null;

            return (
              <div
                key={kelas.kelas_id}
                className="p-5 rounded-lg border transition-colors duration-150 space-y-4"
                style={{
                  background: kelas.is_nursery
                    ? (isDark ? 'rgba(196, 162, 74, 0.06)' : '#FFFDF5')
                    : theme.cardBg,
                  borderColor: kelas.is_nursery ? ui.yellow.border : theme.border
                }}
              >
                {/* Header Tag & Class Name */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border"
                        style={{ background: ui.blue.bg, color: ui.blue.text, borderColor: ui.blue.border }}
                      >
                        <FontAwesomeIcon icon={faBuilding} className="text-[9px]" />
                        {kelas.unit_name || 'Unit'}
                      </span>
                      {kelas.is_nursery && (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border"
                          style={{ background: ui.yellow.bg, color: ui.yellow.text, borderColor: ui.yellow.border }}
                        >
                          <FontAwesomeIcon icon={faSeedling} className="text-[9px]" />
                          Learning Progression
                        </span>
                      )}
                      {effStamp && (
                        <span
                          className="inline-flex items-center text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border"
                          style={effStamp === 'SMA'
                            ? { background: ui.purple.bg, color: ui.purple.text, borderColor: ui.purple.border }
                            : { background: ui.neutral.bg, color: ui.neutral.text, borderColor: ui.neutral.border }}
                          title={kelas.stamp_level ? `Report Stamp: ${effStamp} (Manual)` : `Report Stamp: ${effStamp} (Auto)`}
                        >
                          Stamp {effStamp}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold mt-2 tracking-tight" style={{ color: theme.textPrimary }}>
                      {kelas.kelas_nama}
                    </h3>
                  </div>

                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded border shrink-0" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
                    #{kelas.kelas_id}
                  </span>
                </div>

                {/* Metadata info */}
                <div className="space-y-2 pt-3 border-t text-xs" style={{ borderColor: theme.border }}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium shrink-0 pt-0.5" style={{ color: theme.textSecondary }}>
                      <FontAwesomeIcon icon={faChalkboardTeacher} className="text-[11px]" />
                      {teacher2Name ? 'Homeroom Teachers:' : 'Homeroom Teacher:'}
                    </span>
                    <div className="text-right">
                      <div className="font-bold" style={{ color: theme.textPrimary }}>{teacherName}</div>
                      {teacher2Name && (
                        <div className="text-[11px] font-medium mt-0.5" style={{ color: theme.textSecondary }}>
                          <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase mr-1 border" style={{ background: theme.subtleBg, borderColor: theme.border }}>
                            Co-Teacher
                          </span>
                          {teacher2Name}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium" style={{ color: theme.textSecondary }}>
                      <FontAwesomeIcon icon={faCalendarAlt} className="text-[11px]" />
                      Academic Year:
                    </span>
                    <span
                      className="font-mono font-bold px-2 py-0.5 rounded text-[10px] border"
                      style={{ background: ui.green.bg, color: ui.green.text, borderColor: ui.green.border }}
                    >
                      {kelas.year_name || '-'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium" style={{ color: theme.textSecondary }}>
                      <FontAwesomeIcon icon={faUserGraduate} className="text-[11px]" />
                      Enrolled Students:
                    </span>
                    <button
                      type="button"
                      onClick={() => openViewRoster(kelas)}
                      className="font-mono font-bold text-[10px] px-2.5 py-0.5 rounded-full border cursor-pointer transition-opacity hover:opacity-80 active:scale-[0.98] inline-flex items-center gap-1"
                      style={{ background: ui.green.bg, color: ui.green.text, borderColor: ui.green.border }}
                    >
                      <span>{kelas.student_count || 0} Students</span>
                      <span className="text-[9px] font-bold">→</span>
                    </button>
                  </div>
                </div>

                {/* Action Buttons Grid */}
                <div className="pt-3 border-t grid grid-cols-2 gap-2" style={{ borderColor: theme.border }}>
                  {!kelas.is_pyp && (
                    <button
                      type="button"
                      onClick={() => openManageSubjects(kelas)}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded border transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.98]"
                      style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                    >
                      <FontAwesomeIcon icon={faBookOpen} className="text-[10px]" />
                      <span>Subjects</span>
                    </button>
                  )}

                  {kelas.is_nursery && (
                    <button
                      type="button"
                      onClick={() => openManageDevAreas(kelas)}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded border transition-opacity hover:opacity-85 cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.98]"
                      style={{ background: ui.yellow.bg, color: ui.yellow.text, borderColor: ui.yellow.border }}
                    >
                      <FontAwesomeIcon icon={faSeedling} className="text-[10px]" />
                      <span>Area of Dev</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openManageStudents(kelas)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded border transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.98] ${kelas.is_pyp && !kelas.is_nursery ? 'col-span-2' : ''}`}
                    style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                  >
                    <FontAwesomeIcon icon={faUserGraduate} className="text-[10px]" />
                    <span>Manage Roster</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleEdit(kelas)}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded border transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    style={btnSecondaryStyle}
                  >
                    <FontAwesomeIcon icon={faEdit} className="text-[10px]" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(kelas)}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded border transition-opacity hover:opacity-85 cursor-pointer flex items-center justify-center gap-1.5"
                    style={{ background: ui.red.bg, color: ui.red.text, borderColor: ui.red.border }}
                  >
                    <FontAwesomeIcon icon={faTrash} className="text-[10px]" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        /* ─── TABLE VIEW ─── */
        <div className="rounded-lg border overflow-hidden" style={{ background: theme.cardBg, borderColor: theme.border }}>
          <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: theme.border }}>
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: theme.textPrimary, margin: 0 }}>
              Class Directory ({filteredClasses.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs border-collapse">
              <thead>
                <tr className="border-b font-mono font-semibold uppercase tracking-wider text-[10px]" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
                  <th className="p-3 text-left w-16">ID</th>
                  <th className="p-3 text-left">Class Name</th>
                  <th className="p-3 text-left">Homeroom Teacher</th>
                  <th className="p-3 text-left">Unit</th>
                  <th className="p-3 text-left">Academic Year</th>
                  <th className="p-3 text-center">Students</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredClasses.map((kelas) => {
                  const effStamp = kelas.is_myp
                    ? (kelas.stamp_level || (/\b(grade|kelas|g)\s*(10|11|12)\b/i.test(kelas.kelas_nama || '') ? 'SMA' : 'SMP'))
                    : null;
                  return (
                    <tr
                      key={kelas.kelas_id}
                      className="border-b transition-colors"
                      style={{
                        borderColor: theme.border,
                        background: kelas.is_nursery
                          ? (isDark ? 'rgba(196, 162, 74, 0.05)' : '#FFFDF5')
                          : 'transparent'
                      }}
                    >
                      <td className="p-3 font-mono font-bold text-[11px]" style={{ color: theme.textSecondary }}>
                        #{kelas.kelas_id}
                      </td>
                      <td className="p-3 font-bold" style={{ color: theme.textPrimary }}>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>{kelas.kelas_nama}</span>
                          {kelas.is_nursery && (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border"
                              style={{ background: ui.yellow.bg, color: ui.yellow.text, borderColor: ui.yellow.border }}
                            >
                              <FontAwesomeIcon icon={faSeedling} className="text-[9px]" />
                              Learning Progression
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3" style={{ color: theme.textPrimary }}>
                        <div className="font-medium">
                          {kelas.user_nama_depan} {kelas.user_nama_belakang}
                        </div>
                        {(kelas.user2_nama_depan || kelas.user2_nama_belakang) && (
                          <div className="text-[10px] flex items-center gap-1 mt-0.5" style={{ color: theme.textSecondary }}>
                            <span className="px-1 py-0.5 rounded text-[9px] font-semibold uppercase border" style={{ background: theme.subtleBg, borderColor: theme.border }}>Co</span>
                            <span>{kelas.user2_nama_depan} {kelas.user2_nama_belakang}</span>
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border"
                            style={{ background: ui.blue.bg, color: ui.blue.text, borderColor: ui.blue.border }}
                          >
                            {kelas.unit_name}
                          </span>
                          {effStamp && (
                            <span
                              className="inline-flex items-center text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border"
                              style={effStamp === 'SMA'
                                ? { background: ui.purple.bg, color: ui.purple.text, borderColor: ui.purple.border }
                                : { background: ui.neutral.bg, color: ui.neutral.text, borderColor: ui.neutral.border }}
                              title={kelas.stamp_level ? `Report Stamp: ${effStamp} (Manual)` : `Report Stamp: ${effStamp} (Auto)`}
                            >
                              Stamp {effStamp}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 font-mono font-bold text-[11px]" style={{ color: ui.green.text }}>
                        {kelas.year_name || '-'}
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => openViewRoster(kelas)}
                          className="font-mono font-bold text-[10px] px-2.5 py-0.5 rounded-full border cursor-pointer transition-opacity hover:opacity-80 inline-flex items-center gap-1"
                          style={{ background: ui.green.bg, color: ui.green.text, borderColor: ui.green.border }}
                        >
                          <span>{kelas.student_count || 0} Students</span>
                          <span className="text-[9px]">→</span>
                        </button>
                      </td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        {!kelas.is_pyp && (
                          <button
                            type="button"
                            onClick={() => openManageSubjects(kelas)}
                            className="px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer"
                            style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                          >
                            Subjects
                          </button>
                        )}
                        {kelas.is_nursery && (
                          <button
                            type="button"
                            onClick={() => openManageDevAreas(kelas)}
                            className="px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer inline-flex items-center gap-1 transition-opacity hover:opacity-85"
                            style={{ background: ui.yellow.bg, color: ui.yellow.text, borderColor: ui.yellow.border }}
                          >
                            <FontAwesomeIcon icon={faSeedling} className="text-[10px]" />
                            <span>Area of Dev</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openManageStudents(kelas)}
                          className="px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer"
                          style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                        >
                          Students
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEdit(kelas)}
                          className="px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer"
                          style={btnSecondaryStyle}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(kelas)}
                          className="px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer transition-opacity hover:opacity-85"
                          style={{ background: ui.red.bg, color: ui.red.text, borderColor: ui.red.border }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── MODAL 1: ADD / EDIT CLASS MODAL ─── */}
      <Modal
        isOpen={showForm}
        onClose={() => setShowForm(false)}
        title={editingClass ? (t('classManagement.editTitle') || 'Edit Class') : (t('classManagement.createTitle') || 'Add New Class')}
        size="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <p className="text-[11px]" style={{ color: theme.textSecondary, marginTop: '-4px' }}>
            Assign class name, homeroom teacher, unit, and academic year.
          </p>

          {error && (
            <div className="p-3 rounded-lg border font-semibold text-xs" style={{ background: ui.red.bg, borderColor: ui.red.border, color: ui.red.text }}>
              {error}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <Label htmlFor="kelas_nama" className="block font-semibold mb-1" style={{ color: theme.textPrimary }}>{t('classManagement.classNameLabel') || 'Class Name *'}</Label>
              <Input
                id="kelas_nama"
                type="text"
                required
                placeholder={t('classManagement.classNamePlaceholder') || 'e.g. 7 Humility, MYP 1 Alpha, Grade 10-A'}
                value={formData.kelas_nama}
                onChange={(e) => setFormData(prev => ({ ...prev, kelas_nama: e.target.value }))}
                style={inputStyle}
                className="w-full text-xs"
              />
              {formErrors.kelas_nama && (
                <p className="text-red-500 text-[11px] mt-1">{formErrors.kelas_nama}</p>
              )}
            </div>

            <div>
              <Label htmlFor="kelas_unit_id" className="block font-semibold mb-1" style={{ color: theme.textPrimary }}>{t('classManagement.unitLabel') || 'Unit *'}</Label>
              <select
                id="kelas_unit_id"
                required
                value={formData.kelas_unit_id}
                onChange={(e) => {
                  const newUnitId = e.target.value;
                  const unitObj = units.find(u => Number(u.unit_id) === Number(newUnitId));
                  const isPyp = Boolean(unitObj?.is_pyp) || (unitObj?.unit_name || '').toUpperCase().includes('PYP');
                  const isMyp = Boolean(unitObj?.is_myp) || (unitObj?.unit_name || '').toUpperCase().includes('MYP');
                  setFormData(prev => ({
                    ...prev,
                    kelas_unit_id: newUnitId,
                    kelas_user_id_2: isPyp ? prev.kelas_user_id_2 : '',
                    is_nursery: isPyp ? prev.is_nursery : false,
                    stamp_level: isMyp ? prev.stamp_level : ''
                  }));
                }}
                style={selectStyle}
                className="w-full p-2.5 text-xs font-semibold focus:outline-none"
              >
                <option value="">{t('classManagement.selectUnit') || '-- Select School Unit --'}</option>
                {units.map((unit) => (
                  <option key={unit.unit_id} value={unit.unit_id}>
                    {unit.unit_name}
                  </option>
                ))}
              </select>
              {formErrors.kelas_unit_id && (
                <p className="text-red-500 text-[11px] mt-1">{formErrors.kelas_unit_id}</p>
              )}
            </div>

            {(() => {
              const selectedUnit = units.find(u => Number(u.unit_id) === Number(formData.kelas_unit_id));
              const isPyp = Boolean(selectedUnit?.is_pyp) || (selectedUnit?.unit_name || '').toUpperCase().includes('PYP');
              const isMyp = Boolean(selectedUnit?.is_myp) || (selectedUnit?.unit_name || '').toUpperCase().includes('MYP');

              return (
                <>
                  <div>
                    <Label htmlFor="kelas_user_id" className="block font-semibold mb-1" style={{ color: theme.textPrimary }}>
                      {isPyp ? (t('classManagement.waliKelas1Label') || 'Homeroom Teacher 1 *') : (t('classManagement.waliKelasLabel') || 'Homeroom Teacher *')}
                    </Label>
                    <select
                      id="kelas_user_id"
                      required
                      value={formData.kelas_user_id}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormData(prev => ({
                          ...prev,
                          kelas_user_id: val,
                          kelas_user_id_2: String(prev.kelas_user_id_2) === String(val) ? '' : prev.kelas_user_id_2
                        }));
                      }}
                      style={selectStyle}
                      className="w-full p-2.5 text-xs font-semibold focus:outline-none"
                    >
                      <option value="">{t('classManagement.selectWaliKelas') || '-- Select Homeroom Teacher --'}</option>
                      {users
                        .filter(user => user.is_teacher || String(user.user_id) === String(formData.kelas_user_id))
                        .map((user) => (
                          <option key={user.user_id} value={user.user_id}>
                            {user.user_nama_depan} {user.user_nama_belakang} ({user.role_name})
                          </option>
                        ))}
                    </select>
                    {formErrors.kelas_user_id && (
                      <p className="text-red-500 text-[11px] mt-1">{formErrors.kelas_user_id}</p>
                    )}
                  </div>

                  {/* Homeroom Teacher 2 (Only for PYP) */}
                  {isPyp && (
                    <div className="p-3 rounded-lg border space-y-1.5" style={{ background: theme.subtleBg, borderColor: theme.border }}>
                      <div className="flex items-center justify-between">
                        <Label htmlFor="kelas_user_id_2" className="block font-bold text-xs" style={{ color: theme.textPrimary }}>
                          {t('classManagement.waliKelas2Label') || 'Homeroom Teacher 2 (Co-Teacher)'}
                        </Label>
                        <span
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                          style={{ background: ui.blue.bg, color: ui.blue.text, borderColor: ui.blue.border }}
                        >
                          PYP Co-Teacher
                        </span>
                      </div>
                      <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                        {t('classManagement.waliKelas2Desc') || 'Optional second homeroom teacher for PYP classes and report cards.'}
                      </p>
                      <select
                        id="kelas_user_id_2"
                        value={formData.kelas_user_id_2}
                        onChange={(e) => setFormData(prev => ({ ...prev, kelas_user_id_2: e.target.value }))}
                        style={selectStyle}
                        className="w-full p-2.5 text-xs font-semibold focus:outline-none"
                      >
                        <option value="">{t('classManagement.selectWaliKelas2') || '-- None / No Co-Teacher --'}</option>
                        {users
                          .filter(user => (user.is_teacher || String(user.user_id) === String(formData.kelas_user_id_2)) && String(user.user_id) !== String(formData.kelas_user_id))
                          .map((user) => (
                            <option key={user.user_id} value={user.user_id}>
                              {user.user_nama_depan} {user.user_nama_belakang} ({user.role_name})
                            </option>
                          ))}
                      </select>
                      {formErrors.kelas_user_id_2 && (
                        <p className="text-red-500 text-[11px] mt-1">{formErrors.kelas_user_id_2}</p>
                      )}
                    </div>
                  )}

                  {/* Nursery Flag (Only for PYP) */}
                  {isPyp && (
                    <div className="p-3 rounded-lg border flex items-center justify-between transition-all" style={{ background: theme.subtleBg, borderColor: theme.border }}>
                      <div>
                        <Label htmlFor="is_nursery" className="flex items-center gap-1.5 font-bold text-xs cursor-pointer select-none" style={{ color: theme.textPrimary }}>
                          <FontAwesomeIcon icon={faSeedling} className="text-[11px]" style={{ color: ui.yellow.text }} />
                          <span>{t('classManagement.nurseryClassLabel') || 'Learning Progression Class'}</span>
                        </Label>
                        <p className="text-[11px] select-none mt-0.5" style={{ color: theme.textSecondary }}>
                          {t('classManagement.nurseryClassDesc') || 'Check this option if this class uses Learning Progression developmental assessment (PYP unit only).'}
                        </p>
                      </div>
                      <input
                        id="is_nursery"
                        type="checkbox"
                        checked={Boolean(formData.is_nursery)}
                        onChange={(e) => setFormData(prev => ({ ...prev, is_nursery: e.target.checked }))}
                        className="w-4 h-4 rounded cursor-pointer accent-blue-600"
                      />
                    </div>
                  )}

                  {/* School Stamp Level Selector (Only for MYP) */}
                  {isMyp && (
                    <div>
                      <Label htmlFor="stamp_level" className="block font-semibold mb-1" style={{ color: theme.textPrimary }}>
                        Report Stamp Level (SMP / SMA)
                      </Label>
                      <select
                        id="stamp_level"
                        value={formData.stamp_level || ''}
                        onChange={(e) => setFormData(prev => ({ ...prev, stamp_level: e.target.value }))}
                        style={selectStyle}
                        className="w-full p-2.5 text-xs font-semibold focus:outline-none"
                      >
                        <option value="">Auto (Grade 7–9: Stamp SMP, Grade 10–12: Stamp SMA)</option>
                        <option value="SMP">SMP — Use SMP Stamp</option>
                        <option value="SMA">SMA — Use SMA Stamp</option>
                      </select>
                      <p className="text-[11px] mt-1" style={{ color: theme.textSecondary }}>
                        Uses stamp configured in /settings/unit (SMP or SMA slot). If SMA stamp is not uploaded yet, SMA classes will not show the SMP stamp.
                      </p>
                    </div>
                  )}
                </>
              );
            })()}

            <div>
              <Label htmlFor="kelas_year_id" className="block font-semibold mb-1" style={{ color: theme.textPrimary }}>{t('classManagement.yearLabel') || 'Academic Year *'}</Label>
              <select
                id="kelas_year_id"
                required
                value={formData.kelas_year_id}
                onChange={(e) => setFormData(prev => ({ ...prev, kelas_year_id: e.target.value }))}
                style={selectStyle}
                className="w-full p-2.5 text-xs font-semibold focus:outline-none"
              >
                <option value="">{t('classManagement.selectYear') || '-- Select Academic Year --'}</option>
                {years.map((year) => (
                  <option key={year.year_id} value={year.year_id}>
                    {year.year_name}
                  </option>
                ))}
              </select>
              {formErrors.kelas_year_id && (
                <p className="text-red-500 text-[11px] mt-1">{formErrors.kelas_year_id}</p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer"
              style={btnSecondaryStyle}
            >
              {t('classManagement.cancel') || 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-bold rounded-md cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              style={btnPrimaryStyle}
            >
              {submitting ? (
                <>
                  <FontAwesomeIcon icon={faSpinner} spin />
                  <span>Saving...</span>
                </>
              ) : (
                editingClass ? (t('classManagement.updateClass') || 'Update Class') : (t('classManagement.createClass') || 'Add Class')
              )}
            </button>
          </div>
        </form>
      </Modal>

      {/* ─── MODAL 2: MANAGE STUDENTS MODAL ─── */}
      <Modal
        isOpen={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        title={t('classManagement.manageStudentsTitle', { class: selectedClassForStudents?.kelas_nama || '' }) || `Manage Students — ${selectedClassForStudents?.kelas_nama || ''}`}
        size="md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-[11px]" style={{ color: theme.textSecondary, marginTop: '-4px' }}>
            Select students enrolled in this class roster.
          </p>

          {studentsLoading ? (
            <div className="py-8 text-center" style={{ color: theme.textSecondary }}>
              <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-1" style={{ color: ui.blue.text }} />
              <p>{t('classManagement.loadingStudents') || 'Loading student roster...'}</p>
            </div>
          ) : (
            <>
              {availableStudents.length === 0 ? (
                <div className="py-8 text-center" style={{ color: theme.textSecondary }}>
                  {t('classManagement.emptyStudents') || 'No students found in directory.'}
                </div>
              ) : (
                <>
                  <div className="relative">
                    <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-xs" style={{ color: theme.textSecondary }} />
                    <Input
                      id="student-search"
                      placeholder={t('classManagement.studentSearchPlaceholder') || 'Search student by name...'}
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      style={inputStyle}
                      className="pl-9 text-xs w-full"
                    />
                  </div>

                  <div className="max-h-72 overflow-y-auto rounded-lg border p-2 space-y-1.5" style={{ borderColor: theme.border, background: theme.subtleBg }}>
                    {availableStudents
                      .filter(s =>
                        !studentSearch ||
                        `${s.user_nama_depan} ${s.user_nama_belakang}`
                          .toLowerCase()
                          .includes(studentSearch.toLowerCase())
                      )
                      .map(stu => {
                        const isConflict = yearConflictByUser.has(stu.user_id);
                        const conflictInfo = yearConflictByUser.get(stu.user_id);
                        const isChecked = selectedStudentIds.includes(stu.user_id);

                        return (
                          <label
                            key={stu.user_id}
                            className={`p-2.5 rounded-lg border flex items-center justify-between transition-all select-none ${
                              isConflict ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                            }`}
                            style={{
                              borderColor: isConflict ? ui.red.border : theme.border,
                              background: isConflict ? ui.red.bg : (isChecked ? theme.cardBg : 'transparent')
                            }}
                          >
                            <div className="flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => !isConflict && toggleStudentSelection(stu.user_id)}
                                disabled={isConflict}
                                className="rounded cursor-pointer"
                              />
                              <div>
                                <span className="font-semibold block" style={{ color: theme.textPrimary }}>
                                  {stu.user_nama_depan} {stu.user_nama_belakang}
                                </span>
                                {stu.role_name && (
                                  <span className="text-[10px]" style={{ color: theme.textSecondary }}>{stu.role_name}</span>
                                )}
                              </div>
                            </div>

                            {isConflict && (
                              <span
                                className="text-[10px] font-bold px-2 py-0.5 rounded border"
                                style={{ background: ui.red.bg, color: ui.red.text, borderColor: ui.red.border }}
                              >
                                {t('classManagement.conflictNote', { class: conflictInfo?.kelas_nama || conflictInfo?.kelas_id }) || `Already in ${conflictInfo?.kelas_nama || conflictInfo?.kelas_id}`}
                              </span>
                            )}
                          </label>
                        )
                      })}
                  </div>
                </>
              )}

              <div className="flex items-center justify-between pt-3 border-t" style={{ borderColor: theme.border }}>
                <span className="text-[11px] font-semibold" style={{ color: theme.textSecondary }}>
                  Selected: {selectedStudentIds.length} students
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStudentModalOpen(false)}
                    disabled={studentsSaving}
                    className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer"
                    style={btnSecondaryStyle}
                  >
                    {t('classManagement.cancel') || 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={saveStudents}
                    disabled={studentsSaving}
                    className="px-4 py-2 text-xs font-bold rounded-md cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 border-none"
                    style={btnPrimaryStyle}
                  >
                    {studentsSaving ? (
                      <>
                        <FontAwesomeIcon icon={faSpinner} spin />
                        <span>Saving...</span>
                      </>
                    ) : (
                      t('classManagement.save') || 'Save Roster'
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* ─── MODAL 3: MANAGE SUBJECTS MODAL ─── */}
      <Modal
        isOpen={subjectModalOpen}
        onClose={() => setSubjectModalOpen(false)}
        title={t('classManagement.manageSubjectsTitle', { class: selectedClassForSubjects?.kelas_nama || '' }) || `Manage Subjects — ${selectedClassForSubjects?.kelas_nama || ''}`}
        size="lg"
      >
        <div className="space-y-4 text-xs">
          <p className="text-[11px]" style={{ color: theme.textSecondary, marginTop: '-4px' }}>
            Assign unit subjects, teacher overrides, MYP Year mapping (S1/S2), and report card subject merges.
          </p>

          {!subjectsLoading && (
            <div className="flex items-center gap-4 border-b" style={{ borderColor: theme.border }}>
              <button
                type="button"
                onClick={() => setSubjectModalTab('subjects')}
                className="pb-2 text-xs font-semibold transition-colors cursor-pointer"
                style={{
                  color: subjectModalTab === 'subjects' ? theme.textPrimary : theme.textSecondary,
                  borderBottom: subjectModalTab === 'subjects' ? `2px solid ${theme.textPrimary}` : '2px solid transparent'
                }}
              >
                Class Subjects ({selectedSubjectIds.length})
              </button>
              <button
                type="button"
                onClick={() => setSubjectModalTab('merged')}
                className="pb-2 text-xs font-semibold transition-colors cursor-pointer"
                style={{
                  color: subjectModalTab === 'merged' ? theme.textPrimary : theme.textSecondary,
                  borderBottom: subjectModalTab === 'merged' ? `2px solid ${theme.textPrimary}` : '2px solid transparent'
                }}
              >
                Merged Report Subjects
              </button>
            </div>
          )}

          {subjectsLoading ? (
            <div className="py-8 text-center" style={{ color: theme.textSecondary }}>
              <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-1" style={{ color: theme.textPrimary }} />
              <p>{t('classManagement.loadingSubjects') || 'Loading subject relations...'}</p>
            </div>
          ) : subjectModalTab === 'merged' ? (
            <MergedSubjectsPanel
              kelas={selectedClassForSubjects}
              availableSubjects={availableSubjects}
              selectedSubjectIds={selectedSubjectIds}
              teacherOverrideMap={teacherOverrideMap}
              users={users}
              onNotify={showNotification}
              onRequestCrop={(src, cb) => {
                mergedCropCallbackRef.current = cb;
                setMergedCropSrc(src);
              }}
            />
          ) : (
            <>
              {availableSubjects.length === 0 ? (
                <div className="py-8 text-center" style={{ color: theme.textSecondary }}>
                  {t('classManagement.emptySubjects') || 'No subjects registered for this unit.'}
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto rounded-lg border p-3 space-y-2" style={{ borderColor: theme.border, background: theme.subtleBg }}>
                  {availableSubjects.map(subj => {
                    const isSelected = selectedSubjectIds.includes(subj.subject_id);

                    return (
                      <div key={subj.subject_id} className="p-3 rounded-lg border space-y-2" style={{ background: theme.cardBg, borderColor: theme.border }}>
                        <div className="flex items-center justify-between">
                          <label htmlFor={`subj-${subj.subject_id}`} className="flex items-center gap-2 cursor-pointer font-bold text-xs" style={{ color: theme.textPrimary }}>
                            <input
                              id={`subj-${subj.subject_id}`}
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSubjectSelection(subj.subject_id)}
                              className="rounded cursor-pointer"
                            />
                            <span>{subj.subject_name}</span>
                          </label>
                        </div>

                        {isSelected && (
                          <div className="pl-6 space-y-2 pt-2 border-t text-xs" style={{ borderColor: theme.border }}>
                            {/* Teacher Override */}
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-semibold w-24 shrink-0" style={{ color: theme.textSecondary }}>Teacher Override:</span>
                              <select
                                value={teacherOverrideMap[subj.subject_id] ?? ''}
                                onChange={e => setTeacherOverrideMap(prev => ({ ...prev, [subj.subject_id]: e.target.value ? Number(e.target.value) : null }))}
                                style={selectStyle}
                                className="text-xs p-1.5 flex-1 focus:outline-none font-medium"
                              >
                                <option value="">— Use Subject Default Teacher —</option>
                                {users.map(u => (
                                  <option key={u.user_id} value={u.user_id}>
                                    {u.user_nama_depan} {u.user_nama_belakang}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* MYP Year S1/S2 Selectors */}
                            <div className="flex items-center gap-4">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-mono font-bold uppercase tracking-wider" style={{ color: theme.textSecondary }}>MYP S1:</span>
                                {[1, 2, 3, 4, 5].map(yr => (
                                  <button
                                    key={yr}
                                    type="button"
                                    onClick={() => setSubjectMypYearMap(prev => ({
                                      ...prev,
                                      [subj.subject_id]: { ...(prev[subj.subject_id] ?? { s1: 1, s2: 1 }), s1: yr }
                                    }))}
                                    className="px-2 py-0.5 text-[10px] font-mono font-bold rounded cursor-pointer transition-all border"
                                    style={{
                                      background: (subjectMypYearMap[subj.subject_id]?.s1 ?? 1) === yr ? theme.textPrimary : theme.subtleBg,
                                      color: (subjectMypYearMap[subj.subject_id]?.s1 ?? 1) === yr ? theme.pageBg : theme.textSecondary,
                                      borderColor: theme.border,
                                    }}
                                  >
                                    Yr {yr}
                                  </button>
                                ))}
                              </div>

                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-mono font-bold uppercase tracking-wider" style={{ color: theme.textSecondary }}>MYP S2:</span>
                                {[1, 2, 3, 4, 5].map(yr => (
                                  <button
                                    key={yr}
                                    type="button"
                                    onClick={() => setSubjectMypYearMap(prev => ({
                                      ...prev,
                                      [subj.subject_id]: { ...(prev[subj.subject_id] ?? { s1: 1, s2: 1 }), s2: yr }
                                    }))}
                                    className="px-2 py-0.5 text-[10px] font-mono font-bold rounded cursor-pointer transition-all border"
                                    style={{
                                      background: (subjectMypYearMap[subj.subject_id]?.s2 ?? 1) === yr ? theme.textPrimary : theme.subtleBg,
                                      color: (subjectMypYearMap[subj.subject_id]?.s2 ?? 1) === yr ? theme.pageBg : theme.textSecondary,
                                      borderColor: theme.border,
                                    }}
                                  >
                                    Yr {yr}
                                  </button>
                                ))}
                              </div>
                            </div>

                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t" style={{ borderColor: theme.border }}>
                <span className="text-[11px] font-semibold" style={{ color: theme.textSecondary }}>
                  Selected: {selectedSubjectIds.length} subjects
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSubjectModalOpen(false)}
                    disabled={subjectsSaving}
                    className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer"
                    style={btnSecondaryStyle}
                  >
                    {t('classManagement.cancel') || 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={saveSubjects}
                    disabled={subjectsSaving}
                    className="px-4 py-2 text-xs font-bold rounded-md cursor-pointer border-none disabled:opacity-50 inline-flex items-center gap-1.5"
                    style={btnPrimaryStyle}
                  >
                    {subjectsSaving ? (
                      <>
                        <FontAwesomeIcon icon={faSpinner} spin />
                        <span>Saving...</span>
                      </>
                    ) : (
                      t('classManagement.save') || 'Save Subject Relations'
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* ─── MODAL 4: VIEW ROSTER MODAL (Student List Popup) ─── */}
      <Modal
        isOpen={rosterModalOpen}
        onClose={() => setRosterModalOpen(false)}
        title={`${selectedClassForRoster?.kelas_nama || 'Class'} Roster`}
        size="sm"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2" style={{ marginTop: '-4px' }}>
            <p className="text-[11px]" style={{ color: theme.textSecondary }}>
              {selectedClassForRoster?.unit_name} · {selectedClassForRoster?.year_name || 'Academic Year'}
            </p>
            <span
              className="font-mono font-bold text-[10px] px-2.5 py-0.5 rounded-full border shrink-0"
              style={{ background: ui.green.bg, color: ui.green.text, borderColor: ui.green.border }}
            >
              {selectedClassForRoster?.students?.length || 0} Enrolled
            </span>
          </div>

          <div className="relative">
            <FontAwesomeIcon icon={faSearch} className="absolute left-3 top-1/2 -translate-y-1/2 text-xs" style={{ color: theme.textSecondary }} />
            <Input
              id="roster-search"
              placeholder="Search enrolled student..."
              value={rosterSearch}
              onChange={(e) => setRosterSearch(e.target.value)}
              style={inputStyle}
              className="pl-9 text-xs w-full"
            />
          </div>

          {(!selectedClassForRoster?.students || selectedClassForRoster.students.length === 0) ? (
            <div className="py-8 text-center" style={{ color: theme.textSecondary }}>
              <FontAwesomeIcon icon={faUserGraduate} className="text-3xl mb-2 opacity-30" />
              <p className="font-semibold text-xs">No students enrolled in this class yet.</p>
              <button
                type="button"
                onClick={() => {
                  setRosterModalOpen(false);
                  openManageStudents(selectedClassForRoster);
                }}
                className="mt-3 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer border-none"
                style={btnPrimaryStyle}
              >
                Add Students to Class
              </button>
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto rounded-lg border p-2 space-y-1.5" style={{ borderColor: theme.border, background: theme.subtleBg }}>
              {selectedClassForRoster.students
                .filter(s => !rosterSearch || `${s.user_nama_depan} ${s.user_nama_belakang}`.toLowerCase().includes(rosterSearch.toLowerCase()))
                .map((stu, index) => (
                  <div
                    key={stu.user_id}
                    className="p-2.5 rounded-lg border flex items-center justify-between"
                    style={{ background: theme.cardBg, borderColor: theme.border }}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono font-bold text-[10px] w-6 h-6 rounded-full flex items-center justify-center border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
                        {index + 1}
                      </span>
                      <span className="font-semibold text-xs" style={{ color: theme.textPrimary }}>
                        {stu.user_nama_depan} {stu.user_nama_belakang}
                      </span>
                    </div>

                    <span className="font-mono text-[10px]" style={{ color: theme.textSecondary }}>
                      ID #{stu.user_id}
                    </span>
                  </div>
                ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={() => {
                setRosterModalOpen(false);
                openManageStudents(selectedClassForRoster);
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded border cursor-pointer transition-all active:scale-[0.98] inline-flex items-center gap-1.5"
              style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={faUserGraduate} className="text-[10px]" />
              <span>Manage Students</span>
            </button>

            <button
              type="button"
              onClick={() => setRosterModalOpen(false)}
              className="px-4 py-1.5 text-xs font-medium rounded cursor-pointer"
              style={btnSecondaryStyle}
            >
              Close
            </button>
          </div>
        </div>
      </Modal>

      {/* ─── MODAL 5: MANAGE AREA OF DEVELOPMENT (NURSERY ONLY) ─── */}
      <Modal
        isOpen={devAreaModalOpen}
        onClose={() => setDevAreaModalOpen(false)}
        title={`Area of Development — ${selectedClassForDevArea?.kelas_nama || ''}`}
        size="lg"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2" style={{ marginTop: '-4px' }}>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border"
                style={{ background: ui.yellow.bg, color: ui.yellow.text, borderColor: ui.yellow.border }}
              >
                <FontAwesomeIcon icon={faSeedling} className="text-[9px]" />
                Learning Progression
              </span>
              <span className="text-[11px]" style={{ color: theme.textSecondary }}>
                Configure developmental areas and evaluation criteria.
              </span>
            </div>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded border shrink-0" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}>
              #{selectedClassForDevArea?.kelas_id}
            </span>
          </div>

          {/* Copy from another class toolbar */}
          {copyableClasses.length > 0 && (
            <div
              className="p-2.5 rounded-lg border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 transition-all"
              style={{ background: theme.subtleBg, borderColor: theme.border }}
            >
              <div className="flex items-center gap-2">
                <FontAwesomeIcon icon={faCopy} className="text-xs" style={{ color: ui.blue.text }} />
                <span className="font-semibold text-xs" style={{ color: theme.textPrimary }}>
                  Copy configuration from:
                </span>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <select
                  value={sourceClassIdForCopy}
                  onChange={(e) => setSourceClassIdForCopy(e.target.value)}
                  style={selectStyle}
                  className="p-1.5 text-xs font-semibold focus:outline-none flex-1 sm:w-64"
                >
                  <option value="">-- Choose Class to Copy --</option>
                  {copyableClasses.map((c) => (
                    <option key={c.kelas_id} value={c.kelas_id}>
                      {c.kelas_nama} ({c.year_name || 'No Year'}) - {c.area_count} Area(s)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleCopyFromClass}
                  disabled={!sourceClassIdForCopy || copyingDevArea}
                  className="px-3 py-1.5 text-xs font-bold rounded cursor-pointer whitespace-nowrap inline-flex items-center gap-1 disabled:opacity-40 transition-opacity hover:opacity-85 border"
                  style={{ background: ui.blue.bg, color: ui.blue.text, borderColor: ui.blue.border }}
                >
                  {copyingDevArea ? (
                    <>
                      <FontAwesomeIcon icon={faSpinner} spin className="text-[10px]" />
                      <span>Copying...</span>
                    </>
                  ) : (
                    <>
                      <FontAwesomeIcon icon={faCopy} className="text-[10px]" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {devAreasLoading ? (
            <div className="py-12 text-center" style={{ color: theme.textSecondary }}>
              <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-2" style={{ color: ui.blue.text }} />
              <p className="font-semibold">Loading Area of Development settings...</p>
            </div>
          ) : (
            <div className="space-y-5 max-h-[60vh] overflow-y-auto pr-1">
              {devAreas.length === 0 ? (
                <div className="p-8 text-center rounded-lg border border-dashed" style={{ borderColor: theme.border, color: theme.textSecondary }}>
                  <FontAwesomeIcon icon={faSeedling} className="text-3xl mb-2 opacity-30" />
                  <p className="font-bold text-sm" style={{ color: theme.textPrimary }}>No Areas Configured</p>
                  <p className="text-[11px] mt-1">Click the button below to add your first Area of Development.</p>
                </div>
              ) : (
                devAreas.map((area, aIdx) => (
                  <div
                    key={aIdx}
                    className="p-4 rounded-lg border space-y-3 transition-all"
                    style={{ background: theme.cardBg, borderColor: theme.border }}
                  >
                    {/* Level 1: Area of Development Header & Input */}
                    <div className="flex items-start gap-2">
                      <div className="flex-1 space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider block" style={{ color: ui.yellow.text }}>
                          Area of Development #{aIdx + 1}
                        </label>
                        <Input
                          type="text"
                          placeholder="Area of Development (e.g. Physical Development, Personal, Social and Emotional)"
                          value={area.area_name}
                          onChange={(e) => updateAreaName(aIdx, e.target.value)}
                          style={inputStyle}
                          className="w-full text-xs font-semibold"
                        />
                      </div>
                      <div className="mt-4 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveArea(aIdx, -1)}
                          disabled={aIdx === 0}
                          title="Move Area Up"
                          className="w-8 h-8 rounded-md border flex items-center justify-center cursor-pointer transition-opacity disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-80"
                          style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
                        >
                          <FontAwesomeIcon icon={faArrowUp} className="text-xs" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveArea(aIdx, 1)}
                          disabled={aIdx === devAreas.length - 1}
                          title="Move Area Down"
                          className="w-8 h-8 rounded-md border flex items-center justify-center cursor-pointer transition-opacity disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-80"
                          style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
                        >
                          <FontAwesomeIcon icon={faArrowDown} className="text-xs" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeArea(aIdx)}
                          title="Delete Area of Development"
                          className="w-8 h-8 rounded-md border transition-opacity hover:opacity-80 flex items-center justify-center cursor-pointer flex-shrink-0 ml-1"
                          style={{ background: ui.red.bg, borderColor: ui.red.border, color: ui.red.text }}
                        >
                          <FontAwesomeIcon icon={faTrash} className="text-xs" />
                        </button>
                      </div>
                    </div>

                    {/* Level 2: Indented Criteria Items */}
                    <div className="pl-6 space-y-3 border-l-2 ml-3" style={{ borderColor: ui.blue.border }}>
                      {(area.criteria || []).map((crit, cIdx) => (
                        <div key={cIdx} className="space-y-2.5 p-3 rounded-lg border" style={{ background: theme.subtleBg, borderColor: theme.border }}>
                          {/* Criteria Top Bar with Order, Move Up/Down, Delete */}
                          <div className="flex items-center justify-between gap-2 pb-1 border-b" style={{ borderColor: theme.border }}>
                            <span className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: ui.blue.text }}>
                              <span
                                className="w-5 h-5 rounded-full inline-flex items-center justify-center text-[10px] font-mono border"
                                style={{ background: ui.blue.bg, color: ui.blue.text, borderColor: ui.blue.border }}
                              >
                                {cIdx + 1}
                              </span>
                              <span>Criteria #{cIdx + 1} (English)</span>
                            </span>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => moveCriterion(aIdx, cIdx, -1)}
                                disabled={cIdx === 0}
                                title="Move Criterion Up"
                                className="w-6 h-6 rounded border flex items-center justify-center cursor-pointer transition-opacity disabled:opacity-25 disabled:cursor-not-allowed hover:opacity-80"
                                style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}
                              >
                                <FontAwesomeIcon icon={faArrowUp} className="text-[9px]" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveCriterion(aIdx, cIdx, 1)}
                                disabled={cIdx === (area.criteria.length - 1)}
                                title="Move Criterion Down"
                                className="w-6 h-6 rounded border flex items-center justify-center cursor-pointer transition-opacity disabled:opacity-25 disabled:cursor-not-allowed hover:opacity-80"
                                style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }}
                              >
                                <FontAwesomeIcon icon={faArrowDown} className="text-[9px]" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeCriterion(aIdx, cIdx)}
                                title="Delete Criterion"
                                className="w-6 h-6 rounded border transition-opacity hover:opacity-80 flex items-center justify-center cursor-pointer ml-1"
                                style={{ background: ui.red.bg, borderColor: ui.red.border, color: ui.red.text }}
                              >
                                <FontAwesomeIcon icon={faTrash} className="text-[9px]" />
                              </button>
                            </div>
                          </div>

                          {/* Criteria English Input */}
                          <div className="space-y-1">
                            <textarea
                              rows={2}
                              placeholder="Criteria in English..."
                              value={crit.criteria_text}
                              onChange={(e) => updateCriterion(aIdx, cIdx, 'criteria_text', e.target.value)}
                              onInput={(e) => {
                                e.target.style.height = 'auto';
                                e.target.style.height = Math.max(52, e.target.scrollHeight) + 'px';
                              }}
                              style={{
                                ...inputStyle,
                                resize: 'vertical',
                                minHeight: '52px',
                                lineHeight: '1.45',
                                padding: '8px 10px',
                              }}
                              className="w-full text-xs transition-all focus:outline-none"
                            />
                          </div>

                          {/* Translate in Bahasa Indonesia Input */}
                          <div className="space-y-1">
                            <label className="text-[10px] font-bold uppercase tracking-wider block" style={{ color: ui.green.text }}>
                              Indonesian Translation
                            </label>
                            <textarea
                              rows={2}
                              placeholder="Terjemahan dalam Bahasa Indonesia..."
                              value={crit.criteria_translation}
                              onChange={(e) => updateCriterion(aIdx, cIdx, 'criteria_translation', e.target.value)}
                              onInput={(e) => {
                                e.target.style.height = 'auto';
                                e.target.style.height = Math.max(52, e.target.scrollHeight) + 'px';
                              }}
                              style={{
                                ...inputStyle,
                                resize: 'vertical',
                                minHeight: '52px',
                                lineHeight: '1.45',
                                padding: '8px 10px',
                              }}
                              className="w-full text-xs transition-all focus:outline-none"
                            />
                          </div>

                          {/* Quick Action: Insert Below */}
                          <div className="pt-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => insertCriterion(aIdx, cIdx)}
                              title={`Insert criterion right below Criteria #${cIdx + 1}`}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded border transition-opacity hover:opacity-85 cursor-pointer inline-flex items-center gap-1.5"
                              style={{ background: ui.blue.bg, color: ui.blue.text, borderColor: ui.blue.border }}
                            >
                              <FontAwesomeIcon icon={faPlus} className="text-[9px]" />
                              <span>Insert Criterion Below (#{cIdx + 2})</span>
                            </button>
                          </div>
                        </div>
                      ))}

                      {/* Button to add criteria to this area */}
                      <button
                        type="button"
                        onClick={() => addCriterion(aIdx)}
                        className="px-3 py-1.5 rounded-md border text-[11px] font-bold cursor-pointer transition-opacity hover:opacity-85 inline-flex items-center gap-1.5"
                        style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                      >
                        <FontAwesomeIcon icon={faPlus} className="text-[9px]" />
                        <span>Add Criteria</span>
                      </button>
                    </div>
                  </div>
                ))
              )}

              {/* Button to add a new Area of Development */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={addArea}
                  className="w-full py-2.5 rounded-lg border border-dashed font-bold text-xs cursor-pointer transition-opacity hover:opacity-85 inline-flex items-center justify-center gap-2"
                  style={{ borderColor: theme.border, color: theme.textPrimary, background: theme.subtleBg }}
                >
                  <FontAwesomeIcon icon={faPlus} className="text-xs" />
                  <span>Add Area of Development</span>
                </button>
              </div>
            </div>
          )}

          {/* Modal Footer Actions */}
          <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={() => setDevAreaModalOpen(false)}
              disabled={devAreasSaving}
              className="px-4 py-2 text-xs font-medium rounded-md cursor-pointer"
              style={btnSecondaryStyle}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveDevAreas}
              disabled={devAreasSaving || devAreasLoading}
              className="px-5 py-2 text-xs font-bold rounded-md cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              style={btnPrimaryStyle}
            >
              {devAreasSaving ? (
                <>
                  <FontAwesomeIcon icon={faSpinner} spin />
                  <span>Saving...</span>
                </>
              ) : (
                <span>Save Changes</span>
              )}
            </button>
          </div>
        </div>
      </Modal>

      {/* Shared Minimalist Confirmation Modal (Replaces browser confirm()) */}
      <Modal
        isOpen={confirmDialog.isOpen}
        onClose={closeConfirmDialog}
        title={confirmDialog.title || 'Confirm Action'}
        size="sm"
      >
        <div className="space-y-4 text-xs">
          <p className="leading-relaxed" style={{ color: theme.textPrimary }}>
            {confirmDialog.message}
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={closeConfirmDialog}
              className="px-4 py-1.5 text-xs font-medium rounded-md cursor-pointer"
              style={btnSecondaryStyle}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => confirmDialog.onConfirm?.()}
              className="px-4 py-1.5 text-xs font-semibold rounded-md cursor-pointer border"
              style={
                confirmDialog.danger
                  ? { background: ui.red.bg, color: ui.red.text, borderColor: ui.red.border }
                  : { ...btnPrimaryStyle, borderColor: theme.textPrimary }
              }
            >
              {confirmDialog.confirmLabel || 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Merged Subject Icon 1:1 Crop / Extend Modal */}
      <SquareIconCropModal
        isOpen={Boolean(mergedCropSrc)}
        imageSrc={mergedCropSrc}
        onClose={() => {
          mergedCropCallbackRef.current = null;
          setMergedCropSrc(null);
        }}
        onApply={(processedFile) => {
          mergedCropCallbackRef.current?.(processedFile);
          mergedCropCallbackRef.current = null;
          setMergedCropSrc(null);
        }}
        title="Atur Ikon Mapel Gabungan (1:1)"
        outputSize={512}
      />

      {/* Notification Toast Modal */}
      <NotificationModal
        isOpen={notification.isOpen}
        onClose={() => setNotification(prev => ({ ...prev, isOpen: false }))}
        title={notification.title}
        message={notification.message}
        type={notification.type}
      />
    </div>
  );
}
