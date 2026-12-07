'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck,
  faCheckCircle,
  faExclamationTriangle,
  faHashtag,
  faInfoCircle,
  faPenToSquare,
  faRotateLeft,
  faSpinner,
  faSync,
  faTimes,
  faTimesCircle,
} from '@fortawesome/free-solid-svg-icons'
import { getLocalDateWIB, getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']

const MONTH_LABEL_LIST = [
  { roman: 'I', label: 'Januari' },
  { roman: 'II', label: 'Februari' },
  { roman: 'III', label: 'Maret' },
  { roman: 'IV', label: 'April' },
  { roman: 'V', label: 'Mei' },
  { roman: 'VI', label: 'Juni' },
  { roman: 'VII', label: 'Juli' },
  { roman: 'VIII', label: 'Agustus' },
  { roman: 'IX', label: 'September' },
  { roman: 'X', label: 'Oktober' },
  { roman: 'XI', label: 'November' },
  { roman: 'XII', label: 'Desember' },
]

function sanitizePrefix(val) {
  return String(val || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
}

function formatPONumberPreview(seqVal, prefVal) {
  if (seqVal === '' || seqVal === null || seqVal === undefined) return '-'
  const seqNum = Number(seqVal)
  if (!Number.isInteger(seqNum) || seqNum < 0) return '-'
  const cleanPrefix = sanitizePrefix(prefVal) || 'PO/CCS'
  const [yStr, mStr] = getLocalDateWIB().split('-')
  const month = ROMAN_MONTHS[Number(mStr) - 1] || 'I'
  const year = yStr.slice(-2)
  const seq = String(seqNum + 1).padStart(4, '0')
  return `${cleanPrefix}/${month}/${year}/${seq}`
}

function formatDateID(dateStr) {
  if (!dateStr) return '-'
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(`${dateStr}T00:00:00`)
    : new Date(dateStr)
  if (Number.isNaN(parsed.getTime())) return dateStr
  return parsed.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function POSettingsPage() {
  const { theme, isDark } = useTheme()

  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notif, setNotif] = useState({ show: false, message: '', type: 'success' })
  const notifTimerRef = useRef(null)

  // Edit form state
  const [editMode, setEditMode] = useState(false)
  const [lastSequence, setLastSequence] = useState('0')
  const [prefix, setPrefix] = useState('PO/CCS')
  const [notes, setNotes] = useState('')

  // Reset modal state
  const [showResetModal, setShowResetModal] = useState(false)
  const [resetValue, setResetValue] = useState('0')
  const [resetNotes, setResetNotes] = useState('')
  const [resetError, setResetError] = useState('')

  const showNotification = useCallback((message, type = 'success') => {
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current)
    setNotif({ show: true, message, type })
    notifTimerRef.current = setTimeout(() => {
      setNotif(prev => ({ ...prev, show: false }))
    }, 4000)
  }, [])

  const loadSettings = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { data, error: err } = await supabase
        .from('uniform_po_settings')
        .select('*')
        .eq('id', 1)
        .single()
      if (err) throw err

      setSettings(data)
      setLastSequence(String(data.last_sequence ?? 0))
      setPrefix(data.prefix || 'PO/CCS')
      setNotes(data.notes || '')
    } catch (e) {
      setError('Gagal memuat pengaturan PO: ' + e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  const handleSave = async () => {
    const cleanPrefix = sanitizePrefix(prefix)
    const seqStr = String(lastSequence).trim()
    const seqNum = seqStr === '' ? NaN : Number(seqStr)

    if (!cleanPrefix) {
      setError('Prefix nomor PO wajib diisi')
      return
    }
    if (!Number.isInteger(seqNum) || seqNum < 0) {
      setError('Last Sequence harus berupa bilangan bulat >= 0')
      return
    }

    setSaving(true)
    setError('')
    try {
      const { error: err } = await supabase
        .from('uniform_po_settings')
        .update({
          last_sequence: seqNum,
          prefix: cleanPrefix,
          notes: notes.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
      if (err) throw err

      setEditMode(false)
      await loadSettings()
      showNotification('Pengaturan nomor PO berhasil disimpan', 'success')
    } catch (e) {
      setError('Gagal menyimpan pengaturan: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  const openResetModal = () => {
    setResetError('')
    setResetValue('0')
    setResetNotes('')
    setShowResetModal(true)
  }

  const closeResetModal = () => {
    if (saving) return
    setResetError('')
    setShowResetModal(false)
  }

  const handleReset = async () => {
    const valStr = String(resetValue).trim()
    const newSequence = valStr === '' ? NaN : Number(valStr)
    if (!Number.isInteger(newSequence) || newSequence < 0) {
      setResetError('Nomor reset harus berupa bilangan bulat >= 0')
      return
    }
    if (!resetNotes.trim()) {
      setResetError('Catatan reset wajib diisi untuk jejak audit')
      return
    }

    setSaving(true)
    setResetError('')
    try {
      const resetDate = getLocalDateWIB()
      const { error: err } = await supabase
        .from('uniform_po_settings')
        .update({
          last_sequence: newSequence,
          last_reset_date: resetDate,
          notes: resetNotes.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
      if (err) throw err

      setShowResetModal(false)
      setResetValue('0')
      setResetNotes('')
      await loadSettings()
      showNotification(`Counter PO berhasil direset ke ${newSequence}`, 'success')
    } catch (e) {
      setResetError('Gagal reset counter: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  const cancelEdit = () => {
    setEditMode(false)
    setLastSequence(String(settings?.last_sequence ?? 0))
    setPrefix(settings?.prefix || 'PO/CCS')
    setNotes(settings?.notes || '')
    setError('')
  }

  const greenTone = getToneStyle('green', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const redTone = getToneStyle('red', theme, isDark)
  const toastTone = notif.type === 'error' ? redTone : greenTone

  const cardStyle = {
    background: theme.cardBg,
    border: `1px solid ${theme.border}`,
    borderRadius: '8px',
  }

  const inputStyle = {
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    padding: '8px 12px',
    fontSize: '13px',
    width: '100%',
    outline: 'none',
  }

  const primaryBtnStyle = {
    background: theme.textPrimary,
    color: theme.cardBg,
    borderRadius: '6px',
    padding: '8px 14px',
    fontSize: '12px',
    fontWeight: 600,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    cursor: 'pointer',
    border: 'none',
  }

  const secondaryBtnStyle = {
    background: theme.cardBg,
    color: theme.textPrimary,
    border: `1px solid ${theme.border}`,
    borderRadius: '6px',
    padding: '8px 14px',
    fontSize: '12px',
    fontWeight: 500,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    cursor: 'pointer',
  }

  const liveNextPONumber = editMode
    ? formatPONumberPreview(lastSequence, prefix)
    : formatPONumberPreview(settings?.last_sequence ?? 0, settings?.prefix || 'PO/CCS')

  const resetStr = String(resetValue).trim()
  const resetSeqNum = resetStr === '' ? NaN : Number(resetStr)
  const isResetValid = Number.isInteger(resetSeqNum) && resetSeqNum >= 0 && resetNotes.trim().length > 0
  const resetNextPONumber = formatPONumberPreview(resetStr, settings?.prefix || 'PO/CCS')
  const previewPrefixLabel = sanitizePrefix(prefix) || 'PO/CCS'

  if (loading) {
    return (
      <div className="p-4 sm:p-6 space-y-5" style={{ background: theme.pageBg, minHeight: '100%' }}>
        <div
          className="border p-12 text-center text-xs"
          style={{ ...cardStyle, color: theme.textSecondary }}
        >
          <FontAwesomeIcon icon={faSpinner} spin className="text-lg mb-2.5 block mx-auto" />
          Memuat pengaturan nomor Purchase Order...
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 space-y-5" style={{ background: theme.pageBg, minHeight: '100%' }}>
      {/* Floating Toast */}
      {notif.show && (
        <div
          className="fixed top-4 right-4 z-[60] max-w-sm px-4 py-3 border text-xs flex items-center gap-2.5"
          style={{
            background: toastTone.bg,
            borderColor: toastTone.border,
            color: toastTone.text,
            borderRadius: '8px',
          }}
        >
          <FontAwesomeIcon
            icon={notif.type === 'error' ? faExclamationTriangle : faCheckCircle}
            className="text-sm shrink-0"
          />
          <span className="font-medium flex-1">{notif.message}</span>
          <button
            type="button"
            onClick={() => setNotif(prev => ({ ...prev, show: false }))}
            className="cursor-pointer hover:opacity-75"
          >
            <FontAwesomeIcon icon={faTimesCircle} />
          </button>
        </div>
      )}

      {/* Page Header */}
      <div
        className="pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3"
        style={{ borderColor: theme.border }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg border flex items-center justify-center shrink-0"
            style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
          >
            <FontAwesomeIcon icon={faHashtag} className="text-base" />
          </div>
          <div>
            <h1
              className="text-xl font-semibold tracking-tight"
              style={{ color: theme.textPrimary, letterSpacing: '-0.02em', margin: 0 }}
            >
              Pengaturan Nomor PO
            </h1>
            <p className="text-xs mt-0.5" style={{ color: theme.textSecondary, margin: '2px 0 0 0' }}>
              Kelola format prefix, urutan otomatis, dan reset counter tahunan Purchase Order seragam.
            </p>
          </div>
        </div>
        <button type="button" onClick={loadSettings} style={secondaryBtnStyle}>
          <FontAwesomeIcon icon={faSync} className="text-xs" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Inline Error Banner */}
      {error && (
        <div
          className="px-4 py-3 border text-xs flex items-center justify-between gap-3"
          style={{
            background: redTone.bg,
            borderColor: redTone.border,
            color: redTone.text,
            borderRadius: '8px',
          }}
        >
          <div className="flex items-center gap-2">
            <FontAwesomeIcon icon={faExclamationTriangle} />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="cursor-pointer hover:opacity-75">
            <FontAwesomeIcon icon={faTimesCircle} />
          </button>
        </div>
      )}

      {/* 4-Column Bento KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 border" style={cardStyle}>
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: theme.textSecondary }}>
            Nomor PO Berikutnya
          </div>
          <div className="mt-1.5 font-mono font-bold text-base sm:text-lg truncate" style={{ color: blueTone.text }} title={liveNextPONumber}>
            {liveNextPONumber}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: theme.textSecondary }}>
            {editMode ? 'pratinjau edit' : 'format aktif'}
          </div>
        </div>

        <div className="p-4 border" style={cardStyle}>
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: theme.textSecondary }}>
            Sequence Terakhir
          </div>
          <div className="mt-1.5 font-mono font-bold text-xl" style={{ color: theme.textPrimary }}>
            {settings?.last_sequence ?? 0}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: theme.textSecondary }}>
            berikutnya +1
          </div>
        </div>

        <div className="p-4 border" style={cardStyle}>
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: theme.textSecondary }}>
            Prefix Aktif
          </div>
          <div className="mt-1.5 font-mono font-bold text-lg truncate" style={{ color: theme.textPrimary }}>
            {settings?.prefix || 'PO/CCS'}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: theme.textSecondary }}>
            bulan romawi / tahun
          </div>
        </div>

        <div className="p-4 border" style={cardStyle}>
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: theme.textSecondary }}>
            Terakhir Reset
          </div>
          <div className="mt-1.5 font-mono font-semibold text-base" style={{ color: theme.textPrimary }}>
            {formatDateID(settings?.last_reset_date)}
          </div>
          <div className="text-[11px] mt-0.5 truncate" style={{ color: theme.textSecondary }}>
            Update: {settings?.updated_at ? new Date(settings.updated_at).toLocaleDateString('id-ID') : '-'}
          </div>
        </div>
      </div>

      {/* Full-Width 2-Column Bento Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Edit Settings */}
        <div className="lg:col-span-7 p-5 sm:p-6 space-y-4" style={cardStyle}>
          <div className="flex items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: theme.border }}>
            <div>
              <h2 className="text-base font-semibold" style={{ color: theme.textPrimary }}>
                Kelola Pengaturan
              </h2>
              <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                Ubah prefix nomor dokumen, urutan counter, atau catatan konfigurasi.
              </p>
            </div>
            {!editMode ? (
              <button type="button" onClick={() => { setError(''); setEditMode(true) }} style={primaryBtnStyle}>
                <FontAwesomeIcon icon={faPenToSquare} className="text-xs" />
                <span>Edit</span>
              </button>
            ) : (
              <div className="flex gap-2">
                <button type="button" onClick={cancelEdit} disabled={saving} style={secondaryBtnStyle}>
                  <FontAwesomeIcon icon={faTimes} className="text-xs" />
                  <span>Batal</span>
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  style={{
                    ...primaryBtnStyle,
                    opacity: saving ? 0.5 : 1,
                    cursor: saving ? 'not-allowed' : 'pointer',
                  }}
                >
                  {saving ? (
                    <>
                      <FontAwesomeIcon icon={faSpinner} spin className="text-xs" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <FontAwesomeIcon icon={faCheck} className="text-xs" />
                      <span>Simpan</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label htmlFor="last_sequence" className="block font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                Last Sequence <span style={{ color: redTone.text }}>*</span>
              </label>
              <input
                id="last_sequence"
                type="number"
                min={0}
                value={lastSequence}
                onChange={e => setLastSequence(e.target.value)}
                disabled={!editMode}
                className="font-mono"
                style={{
                  ...inputStyle,
                  opacity: !editMode ? 0.65 : 1,
                }}
              />
              <p className="text-[11px] mt-1" style={{ color: theme.textSecondary }}>
                Nomor urut terakhir yang digunakan. PO berikutnya otomatis +1.
              </p>
            </div>

            <div>
              <label htmlFor="prefix" className="block font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                Prefix <span style={{ color: redTone.text }}>*</span>
              </label>
              <input
                id="prefix"
                type="text"
                value={prefix}
                onChange={e => setPrefix(e.target.value)}
                disabled={!editMode}
                placeholder="PO/CCS"
                className="font-mono"
                style={{
                  ...inputStyle,
                  opacity: !editMode ? 0.65 : 1,
                }}
              />
              <p className="text-[11px] mt-1 font-mono" style={{ color: theme.textSecondary }}>
                Format: {previewPrefixLabel}/{'{Bulan}'}/{'{Tahun}'}/{'{Nomor}'}
              </p>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="notes" className="block font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                Catatan
              </label>
              <textarea
                id="notes"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                disabled={!editMode}
                rows={4}
                placeholder="Catatan opsional perubahan konfigurasi..."
                style={{
                  ...inputStyle,
                  opacity: !editMode ? 0.65 : 1,
                  resize: 'vertical',
                }}
              />
            </div>
          </div>

          {!editMode && settings?.notes && (
            <div
              className="p-3 rounded-lg border text-xs"
              style={{ background: theme.subtleBg, borderColor: theme.border }}
            >
              <div className="font-medium mb-0.5" style={{ color: theme.textSecondary }}>
                Catatan Terakhir Tersimpan
              </div>
              <div style={{ color: theme.textPrimary }}>{settings.notes}</div>
            </div>
          )}
        </div>

        {/* Right Column: Format Reference & Reset Counter */}
        <div className="lg:col-span-5 space-y-5">
          {/* Format Reference Card */}
          <div className="p-5 sm:p-6 space-y-3 text-xs" style={cardStyle}>
            <div className="flex items-center gap-2 text-sm font-semibold pb-2 border-b" style={{ color: theme.textPrimary, borderColor: theme.border }}>
              <FontAwesomeIcon icon={faInfoCircle} style={{ color: blueTone.text }} />
              <span>Referensi Format Nomor PO</span>
            </div>
            <div className="space-y-2" style={{ color: theme.textBody }}>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: theme.textSecondary }}>Pola:</span>
                <code className="font-mono px-2 py-0.5 rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}>
                  {previewPrefixLabel}/{'{Bulan}'}/{'{Tahun}'}/{'{Nomor}'}
                </code>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: theme.textSecondary }}>Contoh:</span>
                <code className="font-mono px-2 py-0.5 rounded border" style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textPrimary }}>
                  {previewPrefixLabel}/I/26/0001
                </code>
              </div>
            </div>
            <div className="pt-2">
              <div className="text-[11px] font-medium mb-2" style={{ color: theme.textSecondary }}>
                Konversi Bulan Romawi
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono">
                {MONTH_LABEL_LIST.map(m => (
                  <div
                    key={m.roman}
                    className="px-2 py-1 rounded border flex items-center justify-between"
                    style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textBody }}
                  >
                    <span className="font-semibold" style={{ color: theme.textPrimary }}>{m.roman}</span>
                    <span style={{ color: theme.textSecondary }}>{m.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Reset Counter Card (flat card with inner subtle yellowTone notice) */}
          <div className="p-5 sm:p-6 space-y-3 text-xs" style={cardStyle}>
            <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: theme.textPrimary }}>
              <FontAwesomeIcon icon={faRotateLeft} style={{ color: yellowTone.text }} />
              <span>Reset Counter Nomor PO</span>
            </div>

            <div
              className="p-3 rounded-lg border flex items-start gap-2"
              style={{ background: yellowTone.bg, borderColor: yellowTone.border, color: yellowTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="font-semibold">Gunakan saat pergantian tahun ajaran.</p>
                <p className="opacity-90 text-[11px]">
                  Mengatur ulang last_sequence ke nilai tertentu dan mencatat tanggal reset WIB untuk jejak audit.
                </p>
              </div>
            </div>

            <ul className="list-disc list-inside space-y-1 text-[11px]" style={{ color: theme.textSecondary }}>
              <li>PO berikutnya otomatis memakai nomor reset + 1.</li>
              <li>Tidak mengubah nomor PO lama yang sudah tersimpan.</li>
            </ul>

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={openResetModal}
                className="px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                style={{
                  background: yellowTone.text,
                  color: '#FFFFFF',
                  borderRadius: '6px',
                  border: 'none',
                }}
              >
                <FontAwesomeIcon icon={faRotateLeft} className="text-xs" />
                <span>Reset Counter</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Reset Modal */}
      <Modal isOpen={showResetModal} onClose={closeResetModal} title="Reset Counter Nomor PO" size="sm">
        <div className="space-y-4 text-xs">
          <div
            className="p-3 rounded-lg border flex items-start gap-2"
            style={{ background: yellowTone.bg, borderColor: yellowTone.border, color: yellowTone.text }}
          >
            <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
            <span>
              <strong>Peringatan:</strong> Reset counter mengubah nomor urut PO berikutnya secara permanen.
            </span>
          </div>

          <div>
            <label htmlFor="reset_value" className="block font-medium mb-1.5" style={{ color: theme.textPrimary }}>
              Reset Last Sequence Ke <span style={{ color: redTone.text }}>*</span>
            </label>
            <input
              id="reset_value"
              type="number"
              min={0}
              value={resetValue}
              onChange={e => setResetValue(e.target.value)}
              placeholder="0"
              className="font-mono"
              style={inputStyle}
            />
            <p className="text-[11px] mt-1.5" style={{ color: theme.textSecondary }}>
              Nomor PO berikutnya: <strong className="font-mono" style={{ color: theme.textPrimary }}>{resetNextPONumber}</strong>
            </p>
          </div>

          <div>
            <label htmlFor="reset_notes" className="block font-medium mb-1.5" style={{ color: theme.textPrimary }}>
              Catatan Reset <span style={{ color: redTone.text }}>*</span>
            </label>
            <textarea
              id="reset_notes"
              value={resetNotes}
              onChange={e => setResetNotes(e.target.value)}
              rows={2}
              placeholder="Contoh: Reset counter untuk tahun ajaran 2026/2027"
              style={{ ...inputStyle, resize: 'vertical' }}
            />
          </div>

          {resetError && (
            <div
              className="p-3 rounded-lg border flex items-center gap-2"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} />
              <span>{resetError}</span>
            </div>
          )}

          <div className="flex gap-2 justify-end pt-3 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={closeResetModal} disabled={saving} style={secondaryBtnStyle}>
              Batal
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={saving || !isResetValid}
              style={{
                background: yellowTone.text,
                color: '#FFFFFF',
                borderRadius: '6px',
                padding: '8px 14px',
                fontSize: '12px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: saving || !isResetValid ? 'not-allowed' : 'pointer',
                opacity: saving || !isResetValid ? 0.5 : 1,
                border: 'none',
              }}
            >
              {saving ? (
                <>
                  <FontAwesomeIcon icon={faSpinner} spin className="text-xs" />
                  <span>Mereset...</span>
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faRotateLeft} className="text-xs" />
                  <span>Reset Sekarang</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
