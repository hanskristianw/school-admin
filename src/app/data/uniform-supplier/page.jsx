'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck,
  faCheckCircle,
  faExclamationTriangle,
  faPenToSquare,
  faPlus,
  faSearch,
  faSpinner,
  faSync,
  faTimes,
  faTimesCircle,
  faTrash,
  faTruckField,
} from '@fortawesome/free-solid-svg-icons'
import { fetchAllRows, getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

const EMPTY_FORM = {
  supplier_code: '',
  supplier_name: '',
  contact_person: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  postal_code: '',
  province: '',
  notes: '',
  is_active: true,
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function nullableTrim(val) {
  const s = String(val || '').trim()
  return s ? s : null
}

export default function UniformSupplierPage() {
  const { theme, isDark } = useTheme()

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [togglingId, setTogglingId] = useState(null)
  const [error, setError] = useState('')
  const [notif, setNotif] = useState({ show: false, message: '', type: 'success' })
  const notifTimerRef = useRef(null)

  // Search & Status Filters
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all') // 'all' | 'active' | 'inactive'

  // Create / Edit Modal
  const [showModal, setShowModal] = useState(false)
  const [edit, setEdit] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [modalError, setModalError] = useState('')

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const showNotification = useCallback((message, type = 'success') => {
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current)
    setNotif({ show: true, message, type })
    notifTimerRef.current = setTimeout(() => {
      setNotif(prev => ({ ...prev, show: false }))
    }, 4000)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await fetchAllRows((from, to) =>
        supabase
          .from('uniform_supplier')
          .select('*')
          .order('supplier_code', { ascending: true })
          .order('supplier_id', { ascending: true })
          .range(from, to)
      )
      setRows(data || [])
    } catch (e) {
      setError('Gagal memuat data supplier: ' + e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const counts = useMemo(() => {
    let active = 0
    let inactive = 0
    for (const r of rows) {
      if (r.is_active) active += 1
      else inactive += 1
    }
    return { total: rows.length, active, inactive }
  }, [rows])

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return rows.filter(r => {
      if (statusFilter === 'active' && !r.is_active) return false
      if (statusFilter === 'inactive' && r.is_active) return false
      if (!q) return true
      return (
        r.supplier_code?.toLowerCase().includes(q) ||
        r.supplier_name?.toLowerCase().includes(q) ||
        r.contact_person?.toLowerCase().includes(q) ||
        r.phone?.toLowerCase().includes(q) ||
        r.email?.toLowerCase().includes(q) ||
        r.address?.toLowerCase().includes(q) ||
        r.city?.toLowerCase().includes(q)
      )
    })
  }, [rows, statusFilter, searchQuery])

  const openCreate = () => {
    setEdit(null)
    setForm(EMPTY_FORM)
    setModalError('')
    setShowModal(true)
  }

  const openEdit = (row) => {
    setEdit(row)
    setForm({
      supplier_code: row.supplier_code || '',
      supplier_name: row.supplier_name || '',
      contact_person: row.contact_person || '',
      phone: row.phone || '',
      email: row.email || '',
      address: row.address || '',
      city: row.city || '',
      postal_code: row.postal_code || '',
      province: row.province || '',
      notes: row.notes || '',
      is_active: !!row.is_active,
    })
    setModalError('')
    setShowModal(true)
  }

  const closeFormModal = () => {
    if (saving) return
    setShowModal(false)
    setModalError('')
  }

  const save = async () => {
    const trimmedName = (form.supplier_name || '').trim()
    if (!trimmedName) {
      setModalError('Nama supplier wajib diisi')
      return
    }
    const trimmedEmail = (form.email || '').trim()
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      setModalError('Format email tidak valid')
      return
    }

    setSaving(true)
    setModalError('')
    try {
      const payload = {
        supplier_code: nullableTrim(form.supplier_code),
        supplier_name: trimmedName,
        contact_person: nullableTrim(form.contact_person),
        phone: nullableTrim(form.phone),
        email: trimmedEmail || null,
        address: nullableTrim(form.address),
        city: nullableTrim(form.city),
        postal_code: nullableTrim(form.postal_code),
        province: nullableTrim(form.province),
        notes: nullableTrim(form.notes),
        is_active: Boolean(form.is_active),
      }

      if (edit) {
        const { error: updErr } = await supabase
          .from('uniform_supplier')
          .update(payload)
          .eq('supplier_id', edit.supplier_id)
        if (updErr) throw updErr
      } else {
        const { error: insErr } = await supabase.from('uniform_supplier').insert([payload])
        if (insErr) throw insErr
      }

      setShowModal(false)
      await load()
      showNotification(
        edit ? `Supplier "${trimmedName}" berhasil diperbarui` : `Supplier "${trimmedName}" berhasil ditambahkan`,
        'success'
      )
    } catch (e) {
      const msg =
        e?.code === '23505'
          ? 'Kode supplier sudah digunakan oleh supplier lain.'
          : e.message || 'Gagal menyimpan data supplier.'
      setModalError(msg)
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async (row, nextActive) => {
    if (togglingId === row.supplier_id) return
    setTogglingId(row.supplier_id)
    setError('')
    try {
      const { error: toggleErr } = await supabase
        .from('uniform_supplier')
        .update({ is_active: nextActive })
        .eq('supplier_id', row.supplier_id)
      if (toggleErr) throw toggleErr

      setRows(prev =>
        prev.map(item => (item.supplier_id === row.supplier_id ? { ...item, is_active: nextActive } : item))
      )
      showNotification(
        `Status supplier "${row.supplier_name}" diubah menjadi ${nextActive ? 'Aktif' : 'Non-Aktif'}`,
        'success'
      )
    } catch (e) {
      setError('Gagal memperbarui status supplier: ' + e.message)
    } finally {
      setTogglingId(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setError('')
    const targetName = deleteTarget.supplier_name
    try {
      const { error: delErr } = await supabase
        .from('uniform_supplier')
        .delete()
        .eq('supplier_id', deleteTarget.supplier_id)
      if (delErr) throw delErr

      setDeleteTarget(null)
      await load()
      showNotification(`Supplier "${targetName}" berhasil dihapus`, 'success')
    } catch (e) {
      setDeleteTarget(null)
      const msg = e?.message?.includes('violates foreign key')
        ? `Supplier "${targetName}" sudah tercatat pada PO atau mutasi stok sehingga tidak dapat dihapus. Nonaktifkan status Aktif sebagai gantinya.`
        : e.message || 'Gagal menghapus supplier.'
      setError(msg)
    } finally {
      setDeleting(false)
    }
  }

  const greenTone = getToneStyle('green', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const redTone = getToneStyle('red', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)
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
    background: 'transparent',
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

  const filterButtons = [
    { id: 'all', label: `Semua (${counts.total})` },
    { id: 'active', label: `Aktif (${counts.active})` },
    { id: 'inactive', label: `Non-Aktif (${counts.inactive})` },
  ]

  return (
    <div className="p-4 sm:p-6 min-h-screen space-y-5" style={{ background: theme.pageBg }}>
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg border flex items-center justify-center shrink-0"
            style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
          >
            <FontAwesomeIcon icon={faTruckField} className="text-base" />
          </div>
          <div>
            <h1
              className="text-xl font-semibold tracking-tight"
              style={{ color: theme.textPrimary, letterSpacing: '-0.02em', margin: 0 }}
            >
              Master Supplier Seragam
            </h1>
            <p className="text-xs mt-0.5" style={{ color: theme.textSecondary, margin: '2px 0 0 0' }}>
              Kelola vendor pemasok seragam sekolah beserta informasi kontak, alamat, dan status aktif.
            </p>
          </div>
        </div>
        <button type="button" onClick={openCreate} style={primaryBtnStyle}>
          <FontAwesomeIcon icon={faPlus} className="text-xs" />
          <span>Tambah Supplier</span>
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

      {/* Main Content Card */}
      <div className="p-4 sm:p-5 space-y-4" style={cardStyle}>
        {/* Filter & Search Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterButtons.map(btn => {
              const active = statusFilter === btn.id
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setStatusFilter(btn.id)}
                  className="px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors"
                  style={{
                    borderRadius: '6px',
                    background: active ? theme.textPrimary : theme.subtleBg,
                    color: active ? theme.cardBg : theme.textSecondary,
                    border: `1px solid ${active ? theme.textPrimary : theme.border}`,
                  }}
                >
                  {btn.label}
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <FontAwesomeIcon
                icon={faSearch}
                className="text-xs absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: theme.textSecondary }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Cari kode, nama, kontak, kota..."
                style={{
                  background: theme.inputBg,
                  border: `1px solid ${theme.border}`,
                  color: theme.textPrimary,
                  borderRadius: '6px',
                  padding: '6px 28px 6px 30px',
                  fontSize: '12px',
                  width: '240px',
                  outline: 'none',
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                  style={{ color: theme.textSecondary }}
                >
                  <FontAwesomeIcon icon={faTimes} className="text-xs" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={load}
              disabled={loading}
              style={{
                ...secondaryBtnStyle,
                padding: '6px 12px',
                opacity: loading ? 0.6 : 1,
              }}
            >
              <FontAwesomeIcon icon={faSync} spin={loading} className="text-[11px]" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto border rounded-lg" style={{ borderColor: theme.border }}>
          <table className="min-w-full text-xs">
            <thead>
              <tr style={{ background: theme.cardBgAlt, borderBottom: `1px solid ${theme.border}` }}>
                <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Kode</th>
                <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Nama Supplier</th>
                <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Kontak</th>
                <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Telepon / Email</th>
                <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Alamat &amp; Kota</th>
                <th className="py-2.5 px-3 text-center font-semibold" style={{ color: theme.textSecondary }}>Status</th>
                <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center" style={{ color: theme.textSecondary }}>
                    <FontAwesomeIcon icon={faSpinner} spin className="text-base mb-2 block mx-auto" />
                    Memuat data supplier...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center" style={{ color: theme.textSecondary }}>
                    {searchQuery.trim() || statusFilter !== 'all'
                      ? 'Tidak ada supplier yang sesuai pencarian atau filter.'
                      : 'Belum ada data supplier.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((r, idx) => (
                  <tr
                    key={r.supplier_id}
                    style={{ borderBottom: idx < filteredRows.length - 1 ? `1px solid ${theme.border}` : 'none' }}
                  >
                    <td className="py-2.5 px-3">
                      {r.supplier_code ? (
                        <span
                          className="font-mono text-[11px] px-2 py-0.5 rounded"
                          style={{ background: theme.subtleBg, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
                        >
                          {r.supplier_code}
                        </span>
                      ) : (
                        <span style={{ color: theme.textSecondary }}>-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-semibold" style={{ color: theme.textPrimary }}>
                      {r.supplier_name}
                      {r.notes && (
                        <p className="text-[11px] font-normal mt-0.5 max-w-[200px] truncate" title={r.notes} style={{ color: theme.textSecondary }}>
                          {r.notes}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-3" style={{ color: theme.textBody }}>
                      {r.contact_person || '-'}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono" style={{ color: theme.textPrimary }}>{r.phone || '-'}</div>
                      {r.email && (
                        <div className="text-[11px] mt-0.5" style={{ color: theme.textSecondary }}>
                          {r.email}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 max-w-[240px]">
                      <div className="truncate" title={r.address || '-'} style={{ color: theme.textBody }}>
                        {r.address || '-'}
                      </div>
                      {(r.city || r.province || r.postal_code) && (
                        <div className="text-[11px] mt-0.5" style={{ color: theme.textSecondary }}>
                          {[r.city, r.province, r.postal_code].filter(Boolean).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!r.is_active}
                          disabled={togglingId === r.supplier_id}
                          onChange={e => toggleActive(r, e.target.checked)}
                          className="w-3.5 h-3.5 cursor-pointer"
                        />
                        <span
                          className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full"
                          style={{
                            background: r.is_active ? greenTone.bg : neutralTone.bg,
                            color: r.is_active ? greenTone.text : neutralTone.text,
                            border: `1px solid ${r.is_active ? greenTone.border : neutralTone.border}`,
                          }}
                        >
                          {r.is_active ? 'Aktif' : 'Non-Aktif'}
                        </span>
                      </label>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            background: blueTone.bg,
                            color: blueTone.text,
                            border: `1px solid ${blueTone.border}`,
                            borderRadius: '6px',
                          }}
                        >
                          <FontAwesomeIcon icon={faPenToSquare} className="text-[10px]" />
                          <span>Ubah</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(r)}
                          className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            background: redTone.bg,
                            color: redTone.text,
                            border: `1px solid ${redTone.border}`,
                            borderRadius: '6px',
                          }}
                        >
                          <FontAwesomeIcon icon={faTrash} className="text-[10px]" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        isOpen={showModal}
        onClose={closeFormModal}
        title={edit ? 'Ubah Data Supplier' : 'Tambah Supplier Baru'}
        size="md"
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Kode Supplier</label>
              <input
                type="text"
                value={form.supplier_code}
                onChange={e => setForm(f => ({ ...f, supplier_code: e.target.value }))}
                placeholder="Contoh: 001"
                className="font-mono"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
                Nama Supplier <span style={{ color: redTone.text }}>*</span>
              </label>
              <input
                type="text"
                value={form.supplier_name}
                onChange={e => setForm(f => ({ ...f, supplier_name: e.target.value }))}
                placeholder="Nama PT / vendor..."
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Kontak PIC</label>
              <input
                type="text"
                value={form.contact_person}
                onChange={e => setForm(f => ({ ...f, contact_person: e.target.value }))}
                placeholder="Nama narahubung"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Telepon / WA</label>
              <input
                type="text"
                value={form.phone}
                onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                placeholder="08..."
                style={inputStyle}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Email</label>
              <input
                type="email"
                value={form.email}
                onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                placeholder="vendor@example.com"
                style={inputStyle}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Alamat Jalan</label>
              <input
                type="text"
                value={form.address}
                onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
                placeholder="Jl. Contoh No. 123"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Kota</label>
              <input
                type="text"
                value={form.city}
                onChange={e => setForm(f => ({ ...f, city: e.target.value }))}
                placeholder="Surabaya"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Kode Pos</label>
              <input
                type="text"
                value={form.postal_code}
                onChange={e => setForm(f => ({ ...f, postal_code: e.target.value }))}
                placeholder="60294"
                style={inputStyle}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Provinsi</label>
              <input
                type="text"
                value={form.province}
                onChange={e => setForm(f => ({ ...f, province: e.target.value }))}
                placeholder="Jawa Timur"
                style={inputStyle}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Catatan</label>
              <input
                type="text"
                value={form.notes}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                placeholder="Catatan tambahan..."
                style={inputStyle}
              />
            </div>
            <div className="md:col-span-2">
              <label className="inline-flex items-center gap-2 cursor-pointer" style={{ color: theme.textPrimary }}>
                <input
                  type="checkbox"
                  checked={!!form.is_active}
                  onChange={e => setForm(f => ({ ...f, is_active: e.target.checked }))}
                  className="w-4 h-4"
                />
                <span className="font-medium">Supplier Aktif</span>
              </label>
            </div>
          </div>

          {modalError && (
            <div
              className="p-3 rounded-lg border flex items-center gap-2"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} />
              <span>{modalError}</span>
            </div>
          )}

          <div className="flex gap-2 justify-end pt-3 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={closeFormModal} disabled={saving} style={secondaryBtnStyle}>
              Batal
            </button>
            <button
              type="button"
              onClick={save}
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
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null) }}
        title="Hapus Supplier"
        size="sm"
      >
        {deleteTarget && (
          <div className="space-y-4 text-xs">
            <div
              className="p-3.5 rounded-lg border space-y-1.5"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <p className="font-semibold">Konfirmasi penghapusan data supplier</p>
              <p>
                Apakah Anda yakin ingin menghapus supplier{' '}
                <strong>{deleteTarget.supplier_name}</strong>
                {deleteTarget.supplier_code ? ` (${deleteTarget.supplier_code})` : ''}?
              </p>
            </div>
            <div className="flex gap-2 justify-end pt-2 border-t" style={{ borderColor: theme.border }}>
              <button type="button" onClick={() => setDeleteTarget(null)} disabled={deleting} style={secondaryBtnStyle}>
                Batal
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                style={{
                  background: redTone.text,
                  color: '#FFFFFF',
                  borderRadius: '6px',
                  padding: '8px 14px',
                  fontSize: '12px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: deleting ? 'not-allowed' : 'pointer',
                  opacity: deleting ? 0.6 : 1,
                  border: 'none',
                }}
              >
                {deleting ? (
                  <>
                    <FontAwesomeIcon icon={faSpinner} spin className="text-xs" />
                    <span>Menghapus...</span>
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faTrash} className="text-xs" />
                    <span>Ya, Hapus Supplier</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
