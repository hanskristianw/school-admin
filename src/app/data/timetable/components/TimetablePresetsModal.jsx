'use client';

import { useEffect, useMemo, useState } from 'react';
import Modal from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faBookmark,
  faCheck,
  faChevronDown,
  faChevronUp,
  faEdit,
  faExclamationTriangle,
  faFolderOpen,
  faSave,
  faSpinner,
  faSyncAlt,
  faTrash,
} from '@fortawesome/free-solid-svg-icons';
import {
  computeScheduleFingerprint,
  summarizeSlotsByClass,
  validatePresetSlotsForYear,
} from '../lib/timetablePresetHelpers';

const formatTimestamp = (iso) => {
  if (!iso) return '-';
  try {
    const dt = new Date(iso);
    if (isNaN(dt.getTime())) return '-';
    return dt.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
};

export default function TimetablePresetsModal({
  isOpen,
  onClose,
  theme,
  isDark,
  selectedYear,
  presets = [],
  loadingPresets = false,
  presetTableMissing = false,
  activeYearSummary = { totalSlots: 0, classCount: 0, byClass: [] },
  activeYearFingerprint = '',
  dkMap,
  kelasMap,
  busy = false,
  onSaveNew,
  onOverwrite,
  onLoad,
  onUpdateMeta,
  onDelete,
}) {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [saveError, setSaveError] = useState('');

  const [activePanel, setActivePanel] = useState(null); // { type: 'load' | 'overwrite' | 'edit' | 'delete', presetId }
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editError, setEditError] = useState('');
  const [expandedPresetId, setExpandedPresetId] = useState(null);

  useEffect(() => {
    if (!isOpen) {
      setNewName('');
      setNewDesc('');
      setSaveError('');
      setActivePanel(null);
      setEditName('');
      setEditDesc('');
      setEditError('');
      setExpandedPresetId(null);
    }
  }, [isOpen, selectedYear?.year_id]);

  const cardBorder = `1px solid ${theme?.border || '#EAEAEA'}`;
  const inputStyle = {
    background: theme?.inputBg || '#FFFFFF',
    border: cardBorder,
    color: theme?.textPrimary || '#111111',
    borderRadius: '6px',
    fontSize: '13px',
    outline: 'none',
  };

  // Precompute metadata per preset so badges & warnings render crisply
  const enrichedPresets = useMemo(() => {
    const targetYearId = selectedYear?.year_id;
    return (presets || []).map((preset) => {
      const slots = Array.isArray(preset.slots) ? preset.slots : [];
      const fp = computeScheduleFingerprint(slots);
      const isExactMatch = Boolean(activeYearFingerprint) && fp === activeYearFingerprint;
      const isModifiedActive = !isExactMatch && Boolean(preset.is_active);
      const summary = summarizeSlotsByClass(slots, dkMap, kelasMap);
      const validation = targetYearId
        ? validatePresetSlotsForYear(slots, targetYearId, dkMap, kelasMap)
        : { validSlots: [], skippedSlots: [] };

      return {
        ...preset,
        slots,
        isExactMatch,
        isModifiedActive,
        summary,
        validation,
      };
    });
  }, [presets, activeYearFingerprint, selectedYear?.year_id, dkMap, kelasMap]);

  const handleSaveSubmit = async (e) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setSaveError('Preset name is required');
      return;
    }
    if (activeYearSummary.totalSlots === 0) {
      setSaveError('Cannot save an empty schedule');
      return;
    }
    setSaveError('');
    const ok = await onSaveNew({ presetName: trimmed, description: newDesc.trim() });
    if (ok) {
      setNewName('');
      setNewDesc('');
    }
  };

  const openEditPanel = (preset) => {
    setEditName(preset.preset_name || '');
    setEditDesc(preset.description || '');
    setEditError('');
    setActivePanel({ type: 'edit', presetId: preset.preset_id });
  };

  const handleEditSubmit = async (presetId) => {
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditError('Preset name is required');
      return;
    }
    setEditError('');
    const ok = await onUpdateMeta(presetId, { presetName: trimmed, description: editDesc.trim() });
    if (ok) setActivePanel(null);
  };

  const handleConfirmLoad = async (preset) => {
    const ok = await onLoad(preset);
    if (ok) setActivePanel(null);
  };

  const handleConfirmOverwrite = async (preset) => {
    const ok = await onOverwrite(preset);
    if (ok) setActivePanel(null);
  };

  const handleConfirmDelete = async (preset) => {
    const ok = await onDelete(preset);
    if (ok) setActivePanel(null);
  };

  const yearLabel = selectedYear?.year_name || 'Selected Year';

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => { if (!busy) onClose(); }}
      title={`Timetable Presets — ${yearLabel}`}
      size="lg"
      disableBackdropClose={busy}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>

        {/* Migration Alert if table is not yet created */}
        {presetTableMissing && (
          <div style={{
            padding: '12px 14px',
            borderRadius: '8px',
            background: theme?.yellowBg,
            color: theme?.yellowText,
            border: `1px solid ${isDark ? 'rgba(196, 162, 74, 0.35)' : '#F5D67B'}`,
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            fontSize: '12.5px',
            lineHeight: 1.5,
          }}>
            <FontAwesomeIcon icon={faExclamationTriangle} style={{ marginTop: '3px', flexShrink: 0 }} />
            <div>
              <strong>Database table missing:</strong> Run{' '}
              <code style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 600 }}>migrations/add-timetable-preset.sql</code>{' '}
              in your Supabase SQL Editor to enable saving and loading timetable presets.
            </div>
          </div>
        )}

        {/* Current Year Context Banner */}
        <div style={{
          padding: '12px 16px',
          borderRadius: '8px',
          background: theme?.cardBgAlt,
          border: cardBorder,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: theme?.textPrimary, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FontAwesomeIcon icon={faBookmark} style={{ fontSize: '12px', color: theme?.blueText }} />
              <span>Active Live Schedule ({yearLabel})</span>
            </div>
            <div style={{ fontSize: '12px', color: theme?.textSecondary }}>
              Presets snapshot all classes in {yearLabel} at once. Academic Exceptions are managed separately and stay untouched.
            </div>
          </div>
          <div style={{
            padding: '6px 12px',
            borderRadius: '6px',
            background: theme?.cardBg,
            border: cardBorder,
            fontSize: '12px',
            fontFamily: 'ui-monospace, monospace',
            color: theme?.textPrimary,
            fontWeight: 600,
          }}>
            {activeYearSummary.totalSlots} blocks • {activeYearSummary.classCount} classes
          </div>
        </div>

        {/* Save Current Schedule as New Preset */}
        <form
          onSubmit={handleSaveSubmit}
          style={{
            padding: '14px 16px',
            borderRadius: '8px',
            background: theme?.cardBg,
            border: cardBorder,
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: theme?.textPrimary }}>
              Save Current Live Schedule as New Preset
            </span>
            {activeYearSummary.totalSlots === 0 && (
              <span style={{ fontSize: '11.5px', color: theme?.yellowText }}>
                Add at least 1 schedule block in {yearLabel} before saving a preset.
              </span>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Label style={{ fontSize: '11.5px', color: theme?.textSecondary }}>Preset Name *</Label>
              <Input
                value={newName}
                disabled={busy || presetTableMissing || activeYearSummary.totalSlots === 0}
                onChange={(e) => { setNewName(e.target.value); if (saveError) setSaveError(''); }}
                placeholder="e.g., Reguler Semester 1, Exam Week"
                maxLength={150}
                style={inputStyle}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Label style={{ fontSize: '11.5px', color: theme?.textSecondary }}>Notes / Description (optional)</Label>
              <Input
                value={newDesc}
                disabled={busy || presetTableMissing || activeYearSummary.totalSlots === 0}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="e.g., Effective July–December"
                style={inputStyle}
              />
            </div>
          </div>

          {saveError && (
            <div style={{ fontSize: '12px', color: theme?.redText }}>{saveError}</div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              type="submit"
              disabled={busy || presetTableMissing || activeYearSummary.totalSlots === 0 || !newName.trim()}
              style={{
                background: isDark ? '#FFFFFF' : '#111111',
                color: isDark ? '#111111' : '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                fontSize: '12.5px',
                fontWeight: 600,
                padding: '8px 14px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                cursor: 'pointer',
              }}
            >
              <FontAwesomeIcon icon={busy ? faSpinner : faSave} spin={busy} style={{ fontSize: '12px' }} />
              <span>Save Current Schedule</span>
            </Button>
          </div>
        </form>

        {/* Saved Presets List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ margin: 0, fontSize: '13px', fontWeight: 600, color: theme?.textPrimary }}>
              Saved Presets for {yearLabel} ({enrichedPresets.length})
            </h4>
          </div>

          {loadingPresets ? (
            <div style={{ padding: '28px', textAlign: 'center', color: theme?.textSecondary, fontSize: '13px' }}>
              <FontAwesomeIcon icon={faSpinner} spin style={{ marginRight: '8px' }} />
              Loading presets...
            </div>
          ) : enrichedPresets.length === 0 ? (
            <div style={{
              padding: '28px 16px',
              textAlign: 'center',
              borderRadius: '8px',
              border: `1px dashed ${theme?.border || '#D4D4D4'}`,
              color: theme?.textSecondary,
              fontSize: '13px',
            }}>
              No saved presets yet for {yearLabel}. Save your current live schedule above to create your first preset.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {enrichedPresets.map((preset) => {
                const isPanel = (type) => activePanel?.presetId === preset.preset_id && activePanel?.type === type;
                const isExpanded = expandedPresetId === preset.preset_id;
                const skippedCount = preset.validation?.skippedSlots?.length || 0;
                const validCount = preset.validation?.validSlots?.length ?? preset.slots.length;

                return (
                  <div
                    key={preset.preset_id}
                    style={{
                      padding: '14px 16px',
                      borderRadius: '8px',
                      background: theme?.cardBg,
                      border: preset.isExactMatch
                        ? `1px solid ${isDark ? 'rgba(123, 175, 123, 0.5)' : '#86B98A'}`
                        : cardBorder,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    {/* Header row */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minWidth: '220px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                          <span style={{ fontSize: '14px', fontWeight: 700, color: theme?.textPrimary }}>
                            {preset.preset_name}
                          </span>

                          {preset.isExactMatch && (
                            <span style={{
                              fontSize: '10.5px',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: '9999px',
                              background: theme?.greenBg,
                              color: theme?.greenText,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}>
                              <FontAwesomeIcon icon={faCheck} style={{ fontSize: '9px' }} />
                              Active
                            </span>
                          )}

                          {preset.isModifiedActive && (
                            <span style={{
                              fontSize: '10.5px',
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: '9999px',
                              background: theme?.yellowBg,
                              color: theme?.yellowText,
                            }}>
                              Last Loaded • Modified
                            </span>
                          )}

                          <span style={{
                            fontSize: '11px',
                            fontFamily: 'ui-monospace, monospace',
                            padding: '2px 7px',
                            borderRadius: '9999px',
                            background: theme?.cardBgAlt,
                            border: cardBorder,
                            color: theme?.textSecondary,
                          }}>
                            {preset.slot_count ?? preset.slots.length} blocks • {preset.class_count ?? preset.summary.classCount} classes
                          </span>
                        </div>

                        {preset.description && (
                          <div style={{ fontSize: '12.5px', color: theme?.textSecondary }}>
                            {preset.description}
                          </div>
                        )}

                        <div style={{ fontSize: '11.5px', color: theme?.textSecondary }}>
                          Updated {formatTimestamp(preset.updated_at)}
                          {preset.updated_by_name ? ` by ${preset.updated_by_name}` : ''}
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActivePanel(isPanel('load') ? null : { type: 'load', presetId: preset.preset_id })}
                          style={{
                            padding: '6px 11px',
                            borderRadius: '6px',
                            border: 'none',
                            background: theme?.blueBg,
                            color: theme?.blueText,
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                          }}
                        >
                          <FontAwesomeIcon icon={faFolderOpen} style={{ fontSize: '11px' }} />
                          <span>Load</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy || activeYearSummary.totalSlots === 0}
                          onClick={() => setActivePanel(isPanel('overwrite') ? null : { type: 'overwrite', presetId: preset.preset_id })}
                          title="Overwrite this preset with the current live schedule"
                          style={{
                            padding: '6px 10px',
                            borderRadius: '6px',
                            border: cardBorder,
                            background: theme?.cardBgAlt,
                            color: theme?.textPrimary,
                            fontSize: '12px',
                            fontWeight: 500,
                            cursor: activeYearSummary.totalSlots === 0 ? 'not-allowed' : 'pointer',
                            opacity: activeYearSummary.totalSlots === 0 ? 0.5 : 1,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                          }}
                        >
                          <FontAwesomeIcon icon={faSyncAlt} style={{ fontSize: '11px' }} />
                          <span>Update</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => (isPanel('edit') ? setActivePanel(null) : openEditPanel(preset))}
                          title="Rename or edit description"
                          style={{
                            padding: '6px 9px',
                            borderRadius: '6px',
                            border: cardBorder,
                            background: 'transparent',
                            color: theme?.textSecondary,
                            fontSize: '12px',
                            cursor: 'pointer',
                          }}
                        >
                          <FontAwesomeIcon icon={faEdit} style={{ fontSize: '11px' }} />
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActivePanel(isPanel('delete') ? null : { type: 'delete', presetId: preset.preset_id })}
                          title="Delete preset"
                          style={{
                            padding: '6px 9px',
                            borderRadius: '6px',
                            border: cardBorder,
                            background: 'transparent',
                            color: theme?.redText,
                            fontSize: '12px',
                            cursor: 'pointer',
                          }}
                        >
                          <FontAwesomeIcon icon={faTrash} style={{ fontSize: '11px' }} />
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedPresetId(isExpanded ? null : preset.preset_id)}
                          title="Show class breakdown"
                          style={{
                            padding: '6px 9px',
                            borderRadius: '6px',
                            border: cardBorder,
                            background: 'transparent',
                            color: theme?.textSecondary,
                            fontSize: '11px',
                            cursor: 'pointer',
                          }}
                        >
                          <FontAwesomeIcon icon={isExpanded ? faChevronUp : faChevronDown} />
                        </button>
                      </div>
                    </div>

                    {/* Class Breakdown Chips (expandable) */}
                    {isExpanded && (
                      <div style={{
                        padding: '10px 12px',
                        borderRadius: '6px',
                        background: theme?.cardBgAlt,
                        border: cardBorder,
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '6px',
                      }}>
                        {preset.summary.byClass.length === 0 ? (
                          <span style={{ fontSize: '12px', color: theme?.textSecondary }}>No class slots in this preset.</span>
                        ) : preset.summary.byClass.map((cls) => (
                          <span
                            key={String(cls.kelasId ?? cls.kelasNama)}
                            style={{
                              fontSize: '11.5px',
                              padding: '3px 9px',
                              borderRadius: '9999px',
                              background: theme?.cardBg,
                              border: cardBorder,
                              color: theme?.textPrimary,
                            }}
                          >
                            <strong>{cls.kelasNama}</strong>: {cls.count} blocks
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Inline Load Confirmation Panel */}
                    {isPanel('load') && (
                      <div style={{
                        padding: '12px 14px',
                        borderRadius: '6px',
                        background: theme?.blueBg,
                        border: `1px solid ${isDark ? 'rgba(124, 184, 220, 0.3)' : '#BCE0FA'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                        fontSize: '12.5px',
                      }}>
                        <div style={{ color: theme?.textPrimary }}>
                          Replace the current live schedule for <strong>{yearLabel}</strong> ({activeYearSummary.totalSlots} blocks across {activeYearSummary.classCount} classes) with{' '}
                          <strong>{preset.preset_name}</strong> ({validCount} valid blocks)?
                        </div>
                        {skippedCount > 0 && (
                          <div style={{
                            padding: '8px 10px',
                            borderRadius: '6px',
                            background: theme?.yellowBg,
                            color: theme?.yellowText,
                            fontSize: '12px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                          }}>
                            <FontAwesomeIcon icon={faExclamationTriangle} />
                            <span>
                              {skippedCount} block(s) in this preset point to class-subject mappings that no longer exist in {yearLabel} and will be skipped automatically.
                            </span>
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={() => setActivePanel(null)}
                            style={{ background: theme?.cardBg, border: cardBorder, color: theme?.textPrimary, fontSize: '12px', padding: '6px 12px' }}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            disabled={busy || validCount === 0}
                            onClick={() => handleConfirmLoad(preset)}
                            style={{
                              background: isDark ? '#FFFFFF' : '#111111',
                              color: isDark ? '#111111' : '#FFFFFF',
                              border: 'none',
                              fontSize: '12px',
                              fontWeight: 600,
                              padding: '6px 14px',
                            }}
                          >
                            {busy ? 'Loading...' : 'Confirm & Load Preset'}
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Inline Overwrite Confirmation Panel */}
                    {isPanel('overwrite') && (
                      <div style={{
                        padding: '12px 14px',
                        borderRadius: '6px',
                        background: theme?.yellowBg,
                        border: `1px solid ${isDark ? 'rgba(196, 162, 74, 0.35)' : '#F5D67B'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                        fontSize: '12.5px',
                      }}>
                        <div style={{ color: theme?.textPrimary }}>
                          Overwrite <strong>{preset.preset_name}</strong> with the current live schedule ({activeYearSummary.totalSlots} blocks across {activeYearSummary.classCount} classes)?
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={() => setActivePanel(null)}
                            style={{ background: theme?.cardBg, border: cardBorder, color: theme?.textPrimary, fontSize: '12px', padding: '6px 12px' }}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={() => handleConfirmOverwrite(preset)}
                            style={{
                              background: isDark ? '#FFFFFF' : '#111111',
                              color: isDark ? '#111111' : '#FFFFFF',
                              border: 'none',
                              fontSize: '12px',
                              fontWeight: 600,
                              padding: '6px 14px',
                            }}
                          >
                            {busy ? 'Updating...' : 'Yes, Overwrite Preset'}
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Inline Rename/Edit Panel */}
                    {isPanel('edit') && (
                      <div style={{
                        padding: '12px 14px',
                        borderRadius: '6px',
                        background: theme?.cardBgAlt,
                        border: cardBorder,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <Label style={{ fontSize: '11.5px', color: theme?.textSecondary }}>Preset Name *</Label>
                            <Input
                              value={editName}
                              disabled={busy}
                              onChange={(e) => { setEditName(e.target.value); if (editError) setEditError(''); }}
                              maxLength={150}
                              style={inputStyle}
                            />
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <Label style={{ fontSize: '11.5px', color: theme?.textSecondary }}>Description</Label>
                            <Input
                              value={editDesc}
                              disabled={busy}
                              onChange={(e) => setEditDesc(e.target.value)}
                              style={inputStyle}
                            />
                          </div>
                        </div>
                        {editError && <div style={{ fontSize: '12px', color: theme?.redText }}>{editError}</div>}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={() => setActivePanel(null)}
                            style={{ background: theme?.cardBg, border: cardBorder, color: theme?.textPrimary, fontSize: '12px', padding: '6px 12px' }}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            disabled={busy || !editName.trim()}
                            onClick={() => handleEditSubmit(preset.preset_id)}
                            style={{
                              background: isDark ? '#FFFFFF' : '#111111',
                              color: isDark ? '#111111' : '#FFFFFF',
                              border: 'none',
                              fontSize: '12px',
                              fontWeight: 600,
                              padding: '6px 14px',
                            }}
                          >
                            {busy ? 'Saving...' : 'Save Changes'}
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Inline Delete Confirmation Panel */}
                    {isPanel('delete') && (
                      <div style={{
                        padding: '12px 14px',
                        borderRadius: '6px',
                        background: theme?.redBg,
                        border: `1px solid ${isDark ? 'rgba(220, 133, 133, 0.35)' : '#FCA5A5'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                        fontSize: '12.5px',
                      }}>
                        <div style={{ color: theme?.textPrimary }}>
                          Delete preset <strong>{preset.preset_name}</strong>? This will not delete your current live schedule.
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={() => setActivePanel(null)}
                            style={{ background: theme?.cardBg, border: cardBorder, color: theme?.textPrimary, fontSize: '12px', padding: '6px 12px' }}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={() => handleConfirmDelete(preset)}
                            style={{
                              background: isDark ? '#EF4444' : '#DC2626',
                              color: '#FFFFFF',
                              border: 'none',
                              fontSize: '12px',
                              fontWeight: 600,
                              padding: '6px 14px',
                            }}
                          >
                            {busy ? 'Deleting...' : 'Yes, Delete'}
                          </Button>
                        </div>
                      </div>
                    )}

                  </div>
                );
              })}
            </div>
          )}
        </div>

      </div>
    </Modal>
  );
}
