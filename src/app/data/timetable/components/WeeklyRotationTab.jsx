'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faCheck,
  faExclamationTriangle,
  faInfoCircle,
  faPlus,
  faRotateLeft,
  faSpinner,
  faSyncAlt,
  faTimes,
} from '@fortawesome/free-solid-svg-icons';
import {
  buildPatternAssignments,
  generateAcademicYearWeeks,
  getMondayOfDate,
} from '@/lib/timetableResolver';

export default function WeeklyRotationTab({
  theme,
  isDark,
  years = [],
  selectedYearId = '',
  onChangeYear,
  selectedYearObj = null,
  presets = [],
  assignments = [],
  loadingAssignments = false,
  tableMissing = false,
  busy = false,
  onAssignSingleWeek,
  onApplyPattern,
  onClearRange,
}) {
  const weeks = useMemo(
    () =>
      generateAcademicYearWeeks(
        selectedYearObj?.start_date,
        selectedYearObj?.end_date,
        selectedYearObj?.year_name
      ),
    [selectedYearObj?.start_date, selectedYearObj?.end_date, selectedYearObj?.year_name]
  );

  const currentMonday = useMemo(() => getMondayOfDate(new Date()), []);

  const assignmentMap = useMemo(() => {
    const map = new Map();
    for (const row of assignments || []) {
      if (row?.week_start_date) map.set(row.week_start_date, row);
    }
    return map;
  }, [assignments]);

  const presetColorMap = useMemo(() => {
    const map = new Map();
    const accents = theme?.CARD_ACCENTS || [
      { bg: '#EDF3EC', text: '#346538' },
      { bg: '#E1F3FE', text: '#1F6C9F' },
      { bg: '#FBF3DB', text: '#956400' },
      { bg: '#FDEBEC', text: '#9F2F2D' },
    ];
    (presets || []).forEach((p, idx) => {
      map.set(Number(p.preset_id), accents[idx % accents.length]);
    });
    return map;
  }, [presets, theme?.CARD_ACCENTS]);

  const presetNameMap = useMemo(
    () => new Map((presets || []).map((p) => [Number(p.preset_id), p.preset_name])),
    [presets]
  );

  // Quick-fill pattern builder state
  const [fromWeek, setFromWeek] = useState('');
  const [toWeek, setToWeek] = useState('');
  const [patternMode, setPatternMode] = useState('single'); // 'single' | 'repeating'
  const [patternSteps, setPatternSteps] = useState(['', '']);
  const [patternNote, setPatternNote] = useState('');
  const [confirmClearRange, setConfirmClearRange] = useState(false);

  // Inline note editing on individual week rows
  const [editingNoteWeek, setEditingNoteWeek] = useState(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  // Sync week range bounds and default pattern steps when year/presets change
  useEffect(() => {
    if (weeks.length > 0) {
      const defaultFrom =
        weeks.find((w) => w.weekStart >= currentMonday)?.weekStart || weeks[0].weekStart;
      setFromWeek(defaultFrom);
      setToWeek(weeks[weeks.length - 1].weekStart);
    } else {
      setFromWeek('');
      setToWeek('');
    }
    setConfirmClearRange(false);
  }, [selectedYearId, weeks, currentMonday]);

  useEffect(() => {
    if (presets.length > 0) {
      setPatternSteps((prev) => {
        const firstId = String(presets[0].preset_id);
        const secondId = String(presets[1]?.preset_id ?? presets[0].preset_id);
        return prev.map((val, idx) => {
          if (val && presets.some((p) => String(p.preset_id) === String(val))) return val;
          return idx % 2 === 0 ? firstId : secondId;
        });
      });
    } else {
      setPatternSteps(['', '']);
    }
  }, [presets]);

  const activeSequence = useMemo(() => {
    const seq = patternMode === 'single' ? [patternSteps[0]] : patternSteps;
    return seq.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  }, [patternMode, patternSteps]);

  const previewRecords = useMemo(
    () =>
      buildPatternAssignments({
        weeks,
        startWeek: fromWeek,
        endWeek: toWeek,
        presetSequence: activeSequence,
        note: patternNote,
      }),
    [weeks, fromWeek, toWeek, activeSequence, patternNote]
  );

  const selectedRangeWeekCount = useMemo(() => {
    if (!fromWeek || !toWeek || fromWeek > toWeek) return 0;
    return weeks.filter((w) => w.weekStart >= fromWeek && w.weekStart <= toWeek).length;
  }, [weeks, fromWeek, toWeek]);

  const weeksByMonth = useMemo(() => {
    const groups = new Map();
    for (const w of weeks) {
      if (!groups.has(w.monthKey)) {
        groups.set(w.monthKey, { monthKey: w.monthKey, monthLabel: w.monthLabel, items: [] });
      }
      groups.get(w.monthKey).items.push(w);
    }
    return Array.from(groups.values());
  }, [weeks]);

  const cardBorder = `1px solid ${theme?.border || '#EAEAEA'}`;
  const inputStyle = {
    background: theme?.inputBg || '#FFFFFF',
    border: cardBorder,
    color: theme?.textPrimary || '#111111',
    borderRadius: '6px',
    fontSize: '13px',
    outline: 'none',
  };

  const handleApplyClick = async () => {
    if (previewRecords.length === 0) return;
    await onApplyPattern({
      startWeek: fromWeek,
      endWeek: toWeek,
      presetSequence: activeSequence,
      note: patternNote,
    });
  };

  const handleConfirmResetRange = async () => {
    if (!fromWeek || !toWeek || fromWeek > toWeek) return;
    const ok = await onClearRange({ startWeek: fromWeek, endWeek: toWeek });
    if (ok) setConfirmClearRange(false);
  };

  const startEditNote = (weekStart, currentNote) => {
    setEditingNoteWeek(weekStart);
    setEditingNoteText(currentNote || '');
  };

  const saveEditNote = async (weekStart, presetId) => {
    await onAssignSingleWeek(weekStart, presetId, editingNoteText.trim());
    setEditingNoteWeek(null);
    setEditingNoteText('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Migration Warning */}
      {tableMissing && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            background: theme?.yellowBg,
            color: theme?.yellowText,
            border: `1px solid ${isDark ? 'rgba(196, 162, 74, 0.35)' : '#F5D67B'}`,
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            fontSize: '13px',
            lineHeight: 1.5,
          }}
        >
          <FontAwesomeIcon icon={faExclamationTriangle} style={{ marginTop: '3px', flexShrink: 0 }} />
          <div>
            <strong>Database table missing:</strong> Run{' '}
            <code style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 600 }}>
              migrations/add-timetable-week-assignment.sql
            </code>{' '}
            in your Supabase SQL Editor (after <code style={{ fontFamily: 'ui-monospace, monospace' }}>add-timetable-preset.sql</code>) to enable weekly preset rotation.
          </div>
        </div>
      )}

      {/* Year Context + Stats Bar */}
      <div
        style={{
          background: theme?.cardBg,
          border: cardBorder,
          borderRadius: '10px',
          padding: '16px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '180px' }}>
            <label
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: theme?.textSecondary,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Academic Year
            </label>
            <select
              value={selectedYearId}
              onChange={(e) => onChangeYear(e.target.value)}
              style={{ ...inputStyle, padding: '8px 12px' }}
            >
              <option value="">-- Select Year --</option>
              {years.map((y) => (
                <option key={y.year_id} value={y.year_id}>
                  {y.year_name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ fontSize: '12.5px', color: theme?.textSecondary, maxWidth: '520px' }}>
            Assign saved timetable presets to specific weeks (e.g., Week 1 = Preset A, Week 2 = Preset B).
            Unassigned weeks automatically use the live schedule in <strong>Weekly Schedule</strong>.
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div
            style={{
              padding: '6px 12px',
              borderRadius: '6px',
              background: theme?.cardBgAlt,
              border: cardBorder,
              fontSize: '12px',
              fontFamily: 'ui-monospace, monospace',
              color: theme?.textPrimary,
            }}
          >
            <strong>{assignments.length}</strong> / {weeks.length} Weeks Assigned
          </div>
          <div
            style={{
              padding: '6px 12px',
              borderRadius: '6px',
              background: theme?.cardBgAlt,
              border: cardBorder,
              fontSize: '12px',
              fontFamily: 'ui-monospace, monospace',
              color: theme?.textSecondary,
            }}
          >
            <strong>{presets.length}</strong> Presets Available
          </div>
        </div>
      </div>

      {/* Info Notice when no Presets exist */}
      {!tableMissing && selectedYearId && presets.length === 0 && (
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '8px',
            background: theme?.blueBg,
            color: theme?.blueText,
            border: `1px solid ${isDark ? 'rgba(124, 184, 220, 0.3)' : '#BCE0FA'}`,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
          }}
        >
          <FontAwesomeIcon icon={faInfoCircle} />
          <span>
            No presets saved yet for <strong>{selectedYearObj?.year_name}</strong>. Switch to the{' '}
            <strong>Weekly Schedule</strong> tab and open <strong>Presets</strong> to save at least one schedule preset first.
          </span>
        </div>
      )}

      {/* Quick Fill / Repeating Pattern Builder */}
      {selectedYearId && presets.length > 0 && (
        <div
          style={{
            background: theme?.cardBg,
            border: cardBorder,
            borderRadius: '10px',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '14.5px', fontWeight: 700, color: theme?.textPrimary }}>
                Quick Fill & Repeating Pattern
              </h3>
              <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: theme?.textSecondary }}>
                Fill a range of weeks with a single preset or an alternating sequence (A → B → A → B).
              </p>
            </div>

            {/* Mode Switcher */}
            <div
              style={{
                display: 'inline-flex',
                background: theme?.cardBgAlt,
                border: cardBorder,
                borderRadius: '6px',
                padding: '3px',
                gap: '3px',
              }}
            >
              {[
                { id: 'single', label: 'Single Preset' },
                { id: 'repeating', label: 'Repeating Pattern (A → B → ...)' },
              ].map((m) => {
                const active = patternMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPatternMode(m.id)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '4px',
                      fontSize: '12px',
                      fontWeight: active ? 600 : 500,
                      color: active ? theme?.textPrimary : theme?.textSecondary,
                      background: active ? theme?.cardBg : 'transparent',
                      border: active ? cardBorder : '1px solid transparent',
                      cursor: 'pointer',
                    }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Range + Note row */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Label style={{ fontSize: '11.5px', color: theme?.textSecondary }}>From Week</Label>
              <select
                value={fromWeek}
                disabled={busy || tableMissing}
                onChange={(e) => {
                  const val = e.target.value;
                  setFromWeek(val);
                  if (toWeek && val > toWeek) setToWeek(val);
                  setConfirmClearRange(false);
                }}
                style={{ ...inputStyle, padding: '8px 10px' }}
              >
                {weeks.map((w) => (
                  <option key={w.weekStart} value={w.weekStart}>
                    W{w.weekIndex}: {w.rangeLabel}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Label style={{ fontSize: '11.5px', color: theme?.textSecondary }}>To Week</Label>
              <select
                value={toWeek}
                disabled={busy || tableMissing}
                onChange={(e) => {
                  setToWeek(e.target.value);
                  setConfirmClearRange(false);
                }}
                style={{ ...inputStyle, padding: '8px 10px' }}
              >
                {weeks
                  .filter((w) => !fromWeek || w.weekStart >= fromWeek)
                  .map((w) => (
                    <option key={w.weekStart} value={w.weekStart}>
                      W{w.weekIndex}: {w.rangeLabel}
                    </option>
                  ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <Label style={{ fontSize: '11.5px', color: theme?.textSecondary }}>
                Note for Assigned Weeks (optional)
              </Label>
              <Input
                value={patternNote}
                disabled={busy || tableMissing}
                onChange={(e) => setPatternNote(e.target.value)}
                placeholder="e.g., Odd/Even Block Rotation"
                style={inputStyle}
              />
            </div>
          </div>

          {/* Preset Step Selectors */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '10px' }}>
            {(patternMode === 'single' ? [patternSteps[0]] : patternSteps).map((stepVal, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  minWidth: '190px',
                  flex: '1 1 190px',
                  maxWidth: '280px',
                }}
              >
                <Label style={{ fontSize: '11.5px', color: theme?.textSecondary }}>
                  {patternMode === 'single' ? 'Preset to Apply' : `Step ${idx + 1} (Week +${idx})`}
                </Label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <select
                    value={stepVal}
                    disabled={busy || tableMissing}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPatternSteps((prev) => prev.map((p, i) => (i === idx ? val : p)));
                    }}
                    style={{ ...inputStyle, padding: '8px 10px', width: '100%' }}
                  >
                    <option value="">-- Select Preset --</option>
                    {presets.map((p) => (
                      <option key={p.preset_id} value={p.preset_id}>
                        {p.preset_name}
                      </option>
                    ))}
                  </select>
                  {patternMode === 'repeating' && patternSteps.length > 2 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setPatternSteps((prev) => prev.filter((_, i) => i !== idx))
                      }
                      title="Remove step"
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        border: cardBorder,
                        background: 'transparent',
                        color: theme?.textSecondary,
                        cursor: 'pointer',
                      }}
                    >
                      <FontAwesomeIcon icon={faTimes} style={{ fontSize: '11px' }} />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {patternMode === 'repeating' && patternSteps.length < 4 && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setPatternSteps((prev) => [
                    ...prev,
                    String(presets[prev.length % presets.length]?.preset_id || ''),
                  ])
                }
                style={{
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: cardBorder,
                  background: theme?.cardBgAlt,
                  color: theme?.textPrimary,
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <FontAwesomeIcon icon={faPlus} style={{ fontSize: '11px' }} />
                <span>Add Step</span>
              </button>
            )}
          </div>

          {/* Live Preview + Actions */}
          <div
            style={{
              paddingTop: '12px',
              borderTop: cardBorder,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '12px', color: theme?.textSecondary }}>
              <strong>{selectedRangeWeekCount}</strong> week(s) selected
              {previewRecords.length > 0 && (
                <>
                  {' '}
                  • Preview:{' '}
                  <span style={{ color: theme?.textPrimary, fontWeight: 500 }}>
                    {previewRecords
                      .slice(0, 4)
                      .map((r) => presetNameMap.get(Number(r.preset_id)) || `#${r.preset_id}`)
                      .join(' → ')}
                    {previewRecords.length > 4 ? ' → ...' : ''}
                  </span>
                </>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {!confirmClearRange ? (
                <Button
                  type="button"
                  disabled={busy || tableMissing || selectedRangeWeekCount === 0}
                  onClick={() => setConfirmClearRange(true)}
                  style={{
                    background: 'transparent',
                    border: cardBorder,
                    color: theme?.textSecondary,
                    borderRadius: '6px',
                    fontSize: '12.5px',
                    padding: '8px 12px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <FontAwesomeIcon icon={faRotateLeft} style={{ fontSize: '11px' }} />
                  <span>Reset Range to Default</span>
                </Button>
              ) : (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 8px',
                    borderRadius: '6px',
                    background: theme?.redBg,
                    border: `1px solid ${isDark ? 'rgba(220, 133, 133, 0.35)' : '#FCA5A5'}`,
                    fontSize: '12px',
                  }}
                >
                  <span style={{ color: theme?.redText, fontWeight: 500 }}>
                    Clear {selectedRangeWeekCount} week(s)?
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleConfirmResetRange}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '4px',
                      border: 'none',
                      background: isDark ? '#EF4444' : '#DC2626',
                      color: '#FFFFFF',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClearRange(false)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: cardBorder,
                      background: theme?.cardBg,
                      color: theme?.textPrimary,
                      fontSize: '11.5px',
                      cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}

              <Button
                type="button"
                disabled={busy || tableMissing || previewRecords.length === 0}
                onClick={handleApplyClick}
                style={{
                  background: isDark ? '#FFFFFF' : '#111111',
                  color: isDark ? '#111111' : '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  padding: '8px 16px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  cursor: 'pointer',
                }}
              >
                <FontAwesomeIcon icon={busy ? faSpinner : faSyncAlt} spin={busy} style={{ fontSize: '12px' }} />
                <span>Apply to {selectedRangeWeekCount} Week(s)</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Monthly Week Calendar List */}
      {!selectedYearId ? (
        <div
          style={{
            background: theme?.cardBg,
            border: cardBorder,
            borderRadius: '10px',
            padding: '36px 24px',
            textAlign: 'center',
            color: theme?.textSecondary,
            fontSize: '13px',
          }}
        >
          Please select an Academic Year to manage weekly preset assignments.
        </div>
      ) : loadingAssignments ? (
        <div
          style={{
            background: theme?.cardBg,
            border: cardBorder,
            borderRadius: '10px',
            padding: '40px 24px',
            textAlign: 'center',
            color: theme?.textSecondary,
            fontSize: '13px',
          }}
        >
          <FontAwesomeIcon icon={faSpinner} spin style={{ marginRight: '8px' }} />
          Loading weekly schedule rotation...
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {weeksByMonth.map((group) => {
            const assignedInMonth = group.items.filter((w) => assignmentMap.has(w.weekStart)).length;
            return (
              <div
                key={group.monthKey}
                style={{
                  background: theme?.cardBg,
                  border: cardBorder,
                  borderRadius: '10px',
                  overflow: 'hidden',
                }}
              >
                {/* Month Header */}
                <div
                  style={{
                    padding: '12px 18px',
                    background: theme?.cardBgAlt,
                    borderBottom: cardBorder,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span style={{ fontSize: '13.5px', fontWeight: 700, color: theme?.textPrimary }}>
                    {group.monthLabel}
                  </span>
                  <span
                    style={{
                      fontSize: '11.5px',
                      fontFamily: 'ui-monospace, monospace',
                      color: theme?.textSecondary,
                    }}
                  >
                    {assignedInMonth} / {group.items.length} assigned
                  </span>
                </div>

                {/* Week Rows */}
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {group.items.map((w, idx) => {
                    const assigned = assignmentMap.get(w.weekStart);
                    const assignedPresetId = assigned ? Number(assigned.preset_id) : '';
                    const accent = assigned ? presetColorMap.get(assignedPresetId) : null;
                    const isCurrent = w.weekStart === currentMonday;
                    const isEditingNote = editingNoteWeek === w.weekStart;

                    return (
                      <div
                        key={w.weekStart}
                        style={{
                          padding: '12px 18px',
                          borderBottom: idx < group.items.length - 1 ? cardBorder : 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '12px',
                          background: isCurrent
                            ? isDark
                              ? 'rgba(255,255,255,0.03)'
                              : '#FAF9F5'
                            : 'transparent',
                        }}
                      >
                        {/* Week Number + Date Range */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: '250px' }}>
                          <span
                            style={{
                              fontSize: '11.5px',
                              fontFamily: 'ui-monospace, monospace',
                              fontWeight: 700,
                              padding: '3px 8px',
                              borderRadius: '5px',
                              background: isCurrent ? theme?.todayBg : theme?.cardBgAlt,
                              color: isCurrent ? theme?.todayText : theme?.textSecondary,
                              border: isCurrent ? 'none' : cardBorder,
                            }}
                          >
                            W{w.weekIndex}
                          </span>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '13px', fontWeight: 600, color: theme?.textPrimary }}>
                                {w.rangeLabel}
                              </span>
                              {isCurrent && (
                                <span
                                  style={{
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.04em',
                                    padding: '2px 7px',
                                    borderRadius: '9999px',
                                    background: theme?.blueBg,
                                    color: theme?.blueText,
                                  }}
                                >
                                  Current Week
                                </span>
                              )}
                            </div>

                            {assigned && !isEditingNote && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11.5px', color: theme?.textSecondary }}>
                                {assigned.note && <span>{assigned.note}</span>}
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => startEditNote(w.weekStart, assigned.note)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    padding: 0,
                                    color: theme?.blueText,
                                    fontSize: '11.5px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  {assigned.note ? 'Edit note' : '+ Add note'}
                                </button>
                              </div>
                            )}

                            {isEditingNote && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                                <Input
                                  value={editingNoteText}
                                  disabled={busy}
                                  onChange={(e) => setEditingNoteText(e.target.value)}
                                  placeholder="Optional week note..."
                                  style={{ ...inputStyle, padding: '4px 8px', height: '28px', fontSize: '12px', width: '210px' }}
                                />
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => saveEditNote(w.weekStart, assignedPresetId)}
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    border: 'none',
                                    background: theme?.greenBg,
                                    color: theme?.greenText,
                                    fontSize: '11.5px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <FontAwesomeIcon icon={faCheck} />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setEditingNoteWeek(null)}
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    border: cardBorder,
                                    background: 'transparent',
                                    color: theme?.textSecondary,
                                    fontSize: '11.5px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <FontAwesomeIcon icon={faTimes} />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Preset Badge + Selector */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                          {assigned && accent && (
                            <span
                              style={{
                                fontSize: '11.5px',
                                fontWeight: 600,
                                padding: '3px 10px',
                                borderRadius: '9999px',
                                background: accent.bg,
                                color: accent.text,
                              }}
                            >
                              {presetNameMap.get(assignedPresetId) || assigned?.preset?.preset_name || `Preset #${assignedPresetId}`}
                            </span>
                          )}

                          <select
                            value={assignedPresetId ? String(assignedPresetId) : ''}
                            disabled={busy || tableMissing || presets.length === 0}
                            onChange={(e) =>
                              onAssignSingleWeek(
                                w.weekStart,
                                e.target.value ? Number(e.target.value) : null,
                                assigned?.note || ''
                              )
                            }
                            style={{
                              ...inputStyle,
                              padding: '7px 10px',
                              minWidth: '210px',
                              opacity: presets.length === 0 ? 0.6 : 1,
                            }}
                          >
                            <option value="">Default (Live Schedule)</option>
                            {presets.map((p) => (
                              <option key={p.preset_id} value={p.preset_id}>
                                {p.preset_name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
