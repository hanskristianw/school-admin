'use client'

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faLayerGroup,
  faPlus,
  faEdit,
  faTrash,
  faSpinner,
  faUpload,
  faTimes,
  faCheck,
  faExclamationTriangle
} from '@fortawesome/free-solid-svg-icons'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import { isMissingMergedSubjectTableError } from '@/lib/mypMergedSubjects'

export default function MergedSubjectsPanel({
  kelas,
  availableSubjects = [],
  selectedSubjectIds = [],
  teacherOverrideMap = {},
  users = [],
  onNotify,
  onRequestCrop
}) {
  const { theme, isDark } = useTheme()

  const [mergedList, setMergedList] = useState([])
  const [loading, setLoading] = useState(true)
  const [tableMissing, setTableMissing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)

  // Add / Edit Form State
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [mergedName, setMergedName] = useState('')
  const [sourceIds, setSourceIds] = useState([])
  const [commentSourceId, setCommentSourceId] = useState('')
  const [coreSubject, setCoreSubject] = useState(true)
  const [printOrder, setPrintOrder] = useState(0)
  const [iconUrl, setIconUrl] = useState('')
  const [iconFile, setIconFile] = useState(null)
  const [iconPreview, setIconPreview] = useState('')
  const [formError, setFormError] = useState('')

  const inputStyle = {
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px'
  }

  const subjectByIdMap = useMemo(() => {
    const map = new Map()
    for (const s of availableSubjects) {
      map.set(Number(s.subject_id), s)
    }
    return map
  }, [availableSubjects])

  const userByIdMap = useMemo(() => {
    const map = new Map()
    for (const u of users) {
      map.set(Number(u.user_id), `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim())
    }
    return map
  }, [users])

  // Subjects currently assigned to this class
  const assignedSubjects = useMemo(() => {
    const selectedSet = new Set(selectedSubjectIds.map(Number))
    return availableSubjects.filter(s => selectedSet.has(Number(s.subject_id)))
  }, [availableSubjects, selectedSubjectIds])

  const loadMergedSubjects = useCallback(async () => {
    if (!kelas?.kelas_id) return
    setLoading(true)
    setTableMissing(false)
    try {
      const { data, error } = await supabase
        .from('report_merged_subject')
        .select('*')
        .eq('kelas_id', Number(kelas.kelas_id))
        .eq('is_active', true)
        .order('print_order', { ascending: true })
        .order('id', { ascending: true })

      if (error) {
        if (isMissingMergedSubjectTableError(error)) {
          setTableMissing(true)
          setMergedList([])
          return
        }
        throw error
      }
      setMergedList(data || [])
    } catch (err) {
      console.error('[MergedSubjectsPanel] load error:', err)
      onNotify?.('Error', err.message || 'Failed to load merged subjects.', 'error')
    } finally {
      setLoading(false)
    }
  }, [kelas?.kelas_id, onNotify])

  useEffect(() => {
    loadMergedSubjects()
  }, [loadMergedSubjects])

  const resolveTeacherForSubject = useCallback((sid) => {
    const numId = Number(sid)
    const overrideUid = teacherOverrideMap[numId]
    const defaultUid = subjectByIdMap.get(numId)?.subject_user_id
    const targetUid = overrideUid || defaultUid
    return (targetUid && userByIdMap.get(Number(targetUid))) || ''
  }, [teacherOverrideMap, subjectByIdMap, userByIdMap])

  const buildCombinedTeachersLabel = useCallback((ids) => {
    const names = []
    const seen = new Set()
    for (const sid of ids) {
      const name = resolveTeacherForSubject(sid)
      if (name && !seen.has(name)) {
        seen.add(name)
        names.push(name)
      }
    }
    return names.length > 0 ? names.join(' & ') : '—'
  }, [resolveTeacherForSubject])

  // Track subject IDs already claimed by other active merge rules on this class
  const usedInOtherMerges = useMemo(() => {
    const used = new Map()
    for (const rule of mergedList) {
      if (editingId && Number(rule.id) === Number(editingId)) continue
      for (const sid of (rule.source_subject_ids || [])) {
        used.set(Number(sid), rule.merged_name)
      }
    }
    return used
  }, [mergedList, editingId])

  const resetForm = () => {
    if (iconPreview && iconPreview.startsWith('blob:')) {
      URL.revokeObjectURL(iconPreview)
    }
    setShowForm(false)
    setEditingId(null)
    setMergedName('')
    setSourceIds([])
    setCommentSourceId('')
    setCoreSubject(true)
    setPrintOrder(0)
    setIconUrl('')
    setIconFile(null)
    setIconPreview('')
    setFormError('')
  }

  const openAddForm = () => {
    resetForm()
    setShowForm(true)
  }

  const openEditForm = (rule) => {
    if (iconPreview && iconPreview.startsWith('blob:')) {
      URL.revokeObjectURL(iconPreview)
    }
    const ids = (rule.source_subject_ids || []).map(Number)
    setEditingId(rule.id)
    setMergedName(rule.merged_name || '')
    setSourceIds(ids)
    setCommentSourceId(String(rule.comment_source_subject_id || ids[0] || ''))
    setCoreSubject(rule.core_subject !== false)
    setPrintOrder(rule.print_order ?? 0)
    setIconUrl(rule.icon_url || '')
    setIconFile(null)
    setIconPreview(rule.icon_url || '')
    setFormError('')
    setShowForm(true)
  }

  const toggleSourceSubject = (sid) => {
    const numId = Number(sid)
    setFormError('')
    setSourceIds(prev => {
      const exists = prev.includes(numId)
      const next = exists ? prev.filter(id => id !== numId) : [...prev, numId]

      // Auto-sync default comment source, core_subject, and print_order on first pick
      if (next.length > 0) {
        if (!commentSourceId || !next.includes(Number(commentSourceId))) {
          setCommentSourceId(String(next[0]))
        }
        if (prev.length === 0) {
          const firstSubj = subjectByIdMap.get(next[0])
          if (firstSubj) {
            setCoreSubject(firstSubj.core_subject !== false)
            setPrintOrder(firstSubj.print_order ?? 0)
          }
        }
      } else {
        setCommentSourceId('')
      }
      return next
    })
  }

  const handleIconFileSelect = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setFormError('Icon file must be an image (PNG, JPG, WEBP, or SVG).')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setFormError('Icon file size must be 5 MB or smaller.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (onRequestCrop) {
        onRequestCrop(reader.result, (processedFile) => {
          if (!processedFile) return
          setIconFile(processedFile)
          setIconPreview(URL.createObjectURL(processedFile))
        })
      } else {
        setIconFile(file)
        setIconPreview(reader.result)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSaveRule = async (e) => {
    e.preventDefault()
    setFormError('')

    const cleanName = mergedName.trim()
    if (!cleanName) {
      setFormError('Merged subject name is required (e.g. Science).')
      return
    }
    if (sourceIds.length < 2) {
      setFormError('Select at least 2 subjects to merge.')
      return
    }
    const chosenCommentId = Number(commentSourceId) || sourceIds[0]
    if (!sourceIds.includes(chosenCommentId)) {
      setFormError('Comment source subject must be one of the merged subjects.')
      return
    }

    setSaving(true)
    try {
      let finalIconUrl = iconUrl || null
      if (iconFile) {
        const ext = (iconFile.name || 'png').split('.').pop() || 'png'
        const path = `subject-icons/merged_${Date.now()}.${ext}`
        const { error: uploadErr } = await supabase.storage
          .from('profile-pictures')
          .upload(path, iconFile, { cacheControl: '3600', upsert: false })
        if (uploadErr) throw uploadErr
        const { data: pubData } = supabase.storage
          .from('profile-pictures')
          .getPublicUrl(path)
        finalIconUrl = pubData?.publicUrl || null
      }

      const primarySubj = subjectByIdMap.get(chosenCommentId) || subjectByIdMap.get(sourceIds[0])
      const payload = {
        kelas_id: Number(kelas.kelas_id),
        merged_name: cleanName,
        source_subject_ids: sourceIds.map(Number),
        comment_source_subject_id: chosenCommentId,
        icon_url: finalIconUrl,
        core_subject: Boolean(coreSubject),
        print_order: Number(printOrder) || 0,
        subject_group_id: primarySubj?.subject_group_id || null,
        custom_grade_boundaries: primarySubj?.custom_grade_boundaries || null,
        is_active: true,
        updated_at: new Date().toISOString()
      }

      if (editingId) {
        const { error } = await supabase
          .from('report_merged_subject')
          .update(payload)
          .eq('id', editingId)
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('report_merged_subject')
          .insert([payload])
        if (error) throw error
      }

      await loadMergedSubjects()
      resetForm()
      onNotify?.(
        'Saved',
        editingId ? `Updated merged report subject "${cleanName}".` : `Created merged report subject "${cleanName}".`,
        'success'
      )
    } catch (err) {
      console.error('[MergedSubjectsPanel] save error:', err)
      setFormError(err.message || 'Failed to save merged subject rule.')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteRule = async (id) => {
    setDeletingId(id)
    try {
      const { error } = await supabase
        .from('report_merged_subject')
        .delete()
        .eq('id', id)
      if (error) throw error
      setConfirmDeleteId(null)
      await loadMergedSubjects()
      onNotify?.('Deleted', 'Merged subject configuration removed.', 'success')
    } catch (err) {
      console.error('[MergedSubjectsPanel] delete error:', err)
      onNotify?.('Error', err.message || 'Failed to delete merged subject rule.', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  if (loading) {
    return (
      <div className="py-10 text-center" style={{ color: theme.textSecondary }}>
        <FontAwesomeIcon icon={faSpinner} spin className="text-xl mb-1" />
        <p className="text-xs">Loading merged report subjects...</p>
      </div>
    )
  }

  if (tableMissing) {
    return (
      <div
        className="p-4 rounded-lg border space-y-2 text-xs"
        style={{
          background: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB',
          borderColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A',
          color: isDark ? '#FCD34D' : '#92400E'
        }}
      >
        <div className="font-bold flex items-center gap-2">
          <FontAwesomeIcon icon={faExclamationTriangle} />
          <span>Database Migration Required</span>
        </div>
        <p className="leading-relaxed">
          Table <code className="font-mono font-semibold">public.report_merged_subject</code> does not exist yet in Supabase.
          Please run <code className="font-mono font-semibold">migrations/add-report-merged-subject.sql</code> in the Supabase SQL Editor first.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4 text-xs">
      {/* Info Banner */}
      <div
        className="p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        style={{ background: theme.subtleBg, borderColor: theme.border }}
      >
        <div className="space-y-0.5">
          <p className="font-bold text-xs flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
            <FontAwesomeIcon icon={faLayerGroup} className="text-[11px]" />
            <span>Virtual Merged Report Subjects ({mergedList.length})</span>
          </p>
          <p className="text-[11px]" style={{ color: theme.textSecondary }}>
            Combine 2+ subjects into 1 entry on MYP Report PDF &amp; HTML Preview (50:50 averaged criteria, combined teachers, selected comment &amp; custom icon). Cohort Ranking stays separate.
          </p>
        </div>

        {!showForm && (
          <button
            type="button"
            onClick={openAddForm}
            disabled={assignedSubjects.length < 2}
            className="px-3 py-1.5 rounded-md font-bold text-xs shrink-0 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            style={{ background: theme.textPrimary, color: isDark ? '#18171A' : '#FFFFFF' }}
          >
            <FontAwesomeIcon icon={faPlus} className="text-[10px]" />
            <span>Add Merge Rule</span>
          </button>
        )}
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSaveRule}
          className="p-4 rounded-lg border space-y-3.5"
          style={{ background: theme.cardBg, borderColor: theme.border }}
        >
          <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: theme.border }}>
            <h4 className="font-bold text-xs" style={{ color: theme.textPrimary }}>
              {editingId ? 'Edit Merged Subject Rule' : 'New Merged Subject Rule'}
            </h4>
            <button
              type="button"
              onClick={resetForm}
              className="p-1 rounded hover:opacity-75 cursor-pointer"
              style={{ color: theme.textSecondary }}
            >
              <FontAwesomeIcon icon={faTimes} />
            </button>
          </div>

          {formError && (
            <div
              className="p-2.5 rounded border text-[11px] font-semibold"
              style={{
                background: theme.redBg,
                color: theme.redText,
                borderColor: isDark ? 'rgba(220, 133, 133, 0.28)' : '#F8C9CC'
              }}
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.textPrimary }}>
                Merged Subject Name on Report *
              </label>
              <input
                type="text"
                value={mergedName}
                onChange={(e) => setMergedName(e.target.value)}
                placeholder="e.g. Science"
                style={inputStyle}
                className="w-full px-2.5 py-1.5 text-xs font-medium outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.textPrimary }}>
                Comment Source Subject *
              </label>
              <select
                value={commentSourceId}
                onChange={(e) => setCommentSourceId(e.target.value)}
                disabled={sourceIds.length === 0}
                style={inputStyle}
                className="w-full px-2.5 py-1.5 text-xs font-medium outline-none cursor-pointer disabled:opacity-50"
              >
                {sourceIds.length === 0 ? (
                  <option value="">Select merged subjects first</option>
                ) : (
                  sourceIds.map(sid => {
                    const s = subjectByIdMap.get(Number(sid))
                    return (
                      <option key={sid} value={sid}>
                        {s?.subject_name || `Subject #${sid}`}
                      </option>
                    )
                  })
                )}
              </select>
            </div>
          </div>

          {/* Subjects to Merge */}
          <div>
            <label className="block text-[11px] font-semibold mb-1.5" style={{ color: theme.textPrimary }}>
              Subjects to Merge ({sourceIds.length} selected — min 2) *
            </label>
            <div
              className="max-h-40 overflow-y-auto rounded-md border p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5"
              style={{ background: theme.subtleBg, borderColor: theme.border }}
            >
              {assignedSubjects.map(subj => {
                const sid = Number(subj.subject_id)
                const checked = sourceIds.includes(sid)
                const conflictRuleName = usedInOtherMerges.get(sid)
                const teacherLabel = resolveTeacherForSubject(sid)
                return (
                  <label
                    key={sid}
                    className={`p-2 rounded border flex items-center justify-between gap-2 select-none ${
                      conflictRuleName ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                    }`}
                    style={{
                      background: checked ? theme.cardBg : 'transparent',
                      borderColor: checked ? theme.textPrimary : theme.border
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={Boolean(conflictRuleName)}
                        onChange={() => !conflictRuleName && toggleSourceSubject(sid)}
                        className="rounded cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <span className="font-semibold block truncate" style={{ color: theme.textPrimary }}>
                          {subj.subject_name}
                        </span>
                        {teacherLabel && (
                          <span className="text-[10px] block truncate" style={{ color: theme.textSecondary }}>
                            {teacherLabel}
                          </span>
                        )}
                      </div>
                    </div>
                    {conflictRuleName && (
                      <span
                        className="text-[9.5px] font-mono px-1.5 py-0.5 rounded border shrink-0"
                        style={{
                          background: theme.yellowBg,
                          color: theme.yellowText,
                          borderColor: isDark ? 'rgba(196, 162, 74, 0.28)' : '#F5E6B3'
                        }}
                      >
                        In: {conflictRuleName}
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
          </div>

          {/* Combined Teachers Preview */}
          {sourceIds.length > 0 && (
            <div className="p-2.5 rounded border flex items-center justify-between gap-2" style={{ background: theme.subtleBg, borderColor: theme.border }}>
              <span className="text-[11px] font-semibold" style={{ color: theme.textSecondary }}>
                Teachers on Report Card:
              </span>
              <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                {buildCombinedTeachersLabel(sourceIds)}
              </span>
            </div>
          )}

          {/* Icon Upload + Core / Print Order */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold mb-1.5" style={{ color: theme.textPrimary }}>
                Report Icon (1:1 Crop / Extend)
              </label>
              <div className="flex items-center gap-2.5">
                {iconPreview ? (
                  <img
                    src={iconPreview}
                    alt="Merged icon"
                    className="w-10 h-10 rounded border object-contain shrink-0"
                    style={{ borderColor: theme.border, background: isDark ? '#18181B' : '#FFFFFF' }}
                  />
                ) : (
                  <div
                    className="w-10 h-10 rounded border flex items-center justify-center font-bold text-xs shrink-0"
                    style={{ borderColor: theme.border, background: theme.subtleBg, color: theme.textSecondary }}
                  >
                    {(mergedName || 'M').charAt(0).toUpperCase()}
                  </div>
                )}

                <label
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-[11px] font-semibold cursor-pointer"
                  style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                >
                  <FontAwesomeIcon icon={faUpload} className="text-[10px]" />
                  <span>{iconPreview ? 'Change Icon' : 'Upload Icon'}</span>
                  <input type="file" accept="image/*" onChange={handleIconFileSelect} className="hidden" />
                </label>

                {iconPreview && (
                  <button
                    type="button"
                    onClick={() => {
                      if (iconPreview.startsWith('blob:')) URL.revokeObjectURL(iconPreview)
                      setIconFile(null)
                      setIconPreview('')
                      setIconUrl('')
                    }}
                    className="px-2 py-1.5 rounded border text-[11px] font-semibold cursor-pointer"
                    style={{
                      background: theme.redBg,
                      color: theme.redText,
                      borderColor: isDark ? 'rgba(220, 133, 133, 0.28)' : '#F8C9CC'
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-end gap-3">
              <label className="flex items-center gap-2 cursor-pointer pb-1.5">
                <input
                  type="checkbox"
                  checked={coreSubject}
                  onChange={(e) => setCoreSubject(e.target.checked)}
                  className="rounded cursor-pointer"
                />
                <span className="font-semibold" style={{ color: theme.textPrimary }}>Core Subject</span>
              </label>

              <div className="flex-1">
                <label className="block text-[11px] font-semibold mb-1" style={{ color: theme.textPrimary }}>
                  Print Order
                </label>
                <input
                  type="number"
                  value={printOrder}
                  onChange={(e) => setPrintOrder(parseInt(e.target.value, 10) || 0)}
                  style={inputStyle}
                  className="w-full px-2.5 py-1.5 text-xs font-medium outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={resetForm}
              disabled={saving}
              className="px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer"
              style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-1.5 text-xs font-bold rounded-md cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
              style={{ background: theme.textPrimary, color: isDark ? '#18171A' : '#FFFFFF' }}
            >
              {saving ? (
                <>
                  <FontAwesomeIcon icon={faSpinner} spin />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faCheck} className="text-[10px]" />
                  <span>{editingId ? 'Update Merge Rule' : 'Save Merge Rule'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Existing Merge Rules List */}
      {mergedList.length === 0 && !showForm ? (
        <div
          className="p-6 rounded-lg border border-dashed text-center space-y-1"
          style={{ borderColor: theme.border, color: theme.textSecondary }}
        >
          <p className="font-semibold text-xs" style={{ color: theme.textPrimary }}>
            No merged report subjects configured for {kelas?.kelas_nama}.
          </p>
          <p className="text-[11px]">
            {assignedSubjects.length < 2
              ? 'Assign at least 2 subjects in the Class Subjects tab first.'
              : 'Click "Add Merge Rule" above to combine subjects (e.g. BioChem + Physics) on report cards.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {mergedList.map(rule => {
            const ids = (rule.source_subject_ids || []).map(Number)
            const commentSubj = subjectByIdMap.get(Number(rule.comment_source_subject_id))
            const isConfirmingDelete = confirmDeleteId === rule.id

            return (
              <div
                key={rule.id}
                className="p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                style={{ background: theme.cardBg, borderColor: theme.border }}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {rule.icon_url ? (
                    <img
                      src={rule.icon_url}
                      alt={rule.merged_name}
                      className="w-10 h-10 rounded border object-contain shrink-0"
                      style={{ borderColor: theme.border, background: isDark ? '#18181B' : '#FFFFFF' }}
                    />
                  ) : (
                    <div
                      className="w-10 h-10 rounded border flex items-center justify-center font-bold text-xs shrink-0"
                      style={{ borderColor: theme.border, background: theme.subtleBg, color: theme.textPrimary }}
                    >
                      {rule.merged_name.charAt(0).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-xs" style={{ color: theme.textPrimary }}>
                        {rule.merged_name}
                      </span>
                      <span
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                        style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
                      >
                        {rule.core_subject !== false ? 'Core' : 'Non-Core'} · Order #{rule.print_order ?? 0}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {ids.map(sid => {
                        const s = subjectByIdMap.get(sid)
                        const isCommentSrc = Number(rule.comment_source_subject_id) === sid
                        return (
                          <span
                            key={sid}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded border"
                            style={{
                              background: isCommentSrc
                                ? (isDark ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF')
                                : theme.subtleBg,
                              borderColor: isCommentSrc
                                ? (isDark ? 'rgba(96, 165, 250, 0.4)' : '#BFDBFE')
                                : theme.border,
                              color: isCommentSrc
                                ? (isDark ? '#93C5FD' : '#1D4ED8')
                                : theme.textSecondary
                            }}
                          >
                            {s?.subject_name || `Subject #${sid}`}
                            {isCommentSrc ? ' (Comment)' : ''}
                          </span>
                        )
                      })}
                    </div>

                    <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                      Teachers: <strong style={{ color: theme.textPrimary }}>{buildCombinedTeachersLabel(ids)}</strong>
                      {commentSubj ? ` · Comment from ${commentSubj.subject_name}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                  {isConfirmingDelete ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule.id)}
                        disabled={deletingId === rule.id}
                        className="px-2.5 py-1 rounded text-[11px] font-bold bg-red-600 text-white cursor-pointer disabled:opacity-50"
                      >
                        {deletingId === rule.id ? 'Deleting...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded border text-[11px] font-semibold cursor-pointer"
                        style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditForm(rule)}
                        className="px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                        style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}
                      >
                        <FontAwesomeIcon icon={faEdit} className="text-[10px]" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(rule.id)}
                        className="px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                        style={{
                          background: theme.redBg,
                          color: theme.redText,
                          borderColor: isDark ? 'rgba(220, 133, 133, 0.28)' : '#F8C9CC'
                        }}
                      >
                        <FontAwesomeIcon icon={faTrash} className="text-[10px]" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
