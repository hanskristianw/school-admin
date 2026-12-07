'use client'

import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck,
  faExclamationTriangle,
  faFileExcel,
  faInfoCircle,
  faSpinner,
} from '@fortawesome/free-solid-svg-icons'
import { getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

export const UNIVERSAL_UNIT_OPTION = '__universal__'

export default function InitialStockModals({
  theme,
  isDark,
  // 1. Add Initial Stock Modal
  showModal,
  onCloseModal,
  units,
  uniformsFiltered,
  sizes,
  activeSuppliers,
  formData,
  setFormData,
  itemAddedSuccess,
  modalError,
  onAddToList,
  // 2. Export Report Modal
  showExportModal,
  onCloseExportModal,
  exportYears,
  selectedYearId,
  onSelectExportYear,
  exportStartDate,
  setExportStartDate,
  exportEndDate,
  setExportEndDate,
  exportError,
  exporting,
  onExport,
  // 3. Adjust Init Stock Modal
  adjustModal,
  onCloseAdjustModal,
  adjustNewQty,
  setAdjustNewQty,
  adjustSaving,
  adjustError,
  onSaveAdjustInit,
}) {
  const redTone = getToneStyle('red', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)

  const inputStyle = {
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    padding: '8px 10px',
    fontSize: '12px',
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
    justifyContent: 'center',
    gap: '6px',
    cursor: 'pointer',
    border: 'none',
    flex: 1,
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
    justifyContent: 'center',
    gap: '6px',
    cursor: 'pointer',
    flex: 1,
  }

  return (
    <>
      {/* 1. Tambah Stock Awal Modal */}
      <Modal isOpen={showModal} onClose={onCloseModal} title="Tambah Stock Awal Seragam" size="md">
        <div className="space-y-3.5 text-xs">
          {itemAddedSuccess && (
            <div
              className="p-3 rounded-lg border flex items-center gap-2"
              style={{ background: greenTone.bg, borderColor: greenTone.border, color: greenTone.text }}
            >
              <FontAwesomeIcon icon={faCheck} />
              <span className="font-semibold">Item berhasil ditambahkan ke daftar antrean submit.</span>
            </div>
          )}

          <div>
            <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
              1. Unit Sekolah / Kategori <span style={{ color: redTone.text }}>*</span>
            </label>
            <select
              value={formData.unit_id}
              onChange={e => setFormData(prev => ({ ...prev, unit_id: e.target.value, uniform_id: '', size_id: '' }))}
              style={inputStyle}
            >
              <option value="">-- Pilih Unit --</option>
              <option value={UNIVERSAL_UNIT_OPTION}>Universal (Semua Unit)</option>
              {units.map(u => (
                <option key={u.unit_id} value={u.unit_id}>
                  {u.unit_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
              2. Jenis Seragam <span style={{ color: redTone.text }}>*</span>
            </label>
            <select
              value={formData.uniform_id}
              onChange={e => setFormData(prev => ({ ...prev, uniform_id: e.target.value }))}
              disabled={!formData.unit_id}
              style={{ ...inputStyle, opacity: !formData.unit_id ? 0.6 : 1 }}
            >
              <option value="">-- Pilih Seragam --</option>
              {uniformsFiltered.map(u => (
                <option key={u.uniform_id} value={u.uniform_id}>
                  {u.uniform_name}{u.is_universal ? ' (Universal)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
              3. Ukuran <span style={{ color: redTone.text }}>*</span>
            </label>
            <select
              value={formData.size_id}
              onChange={e => setFormData(prev => ({ ...prev, size_id: e.target.value }))}
              disabled={!formData.uniform_id}
              style={{ ...inputStyle, opacity: !formData.uniform_id ? 0.6 : 1 }}
            >
              <option value="">-- Pilih Ukuran --</option>
              {sizes.map(s => (
                <option key={s.size_id} value={s.size_id}>
                  {s.size_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
              4. Supplier / Vendor (Opsional)
            </label>
            <select
              value={formData.supplier_id}
              onChange={e => setFormData(prev => ({ ...prev, supplier_id: e.target.value }))}
              style={inputStyle}
            >
              <option value="">Tanpa Supplier (Stock Awal / Stok Lama)</option>
              {activeSuppliers.map(s => (
                <option key={s.supplier_id} value={s.supplier_id}>
                  {s.supplier_code ? `${s.supplier_code} - ` : ''}{s.supplier_name}
                </option>
              ))}
            </select>
            <p className="text-[11px] mt-1" style={{ color: theme.textSecondary }}>
              Kosongkan jika seragam berasal dari stok awal lama sebelum integrasi supplier.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
                5. Kuantitas (Qty) <span style={{ color: redTone.text }}>*</span>
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={formData.qty}
                onChange={e => setFormData(prev => ({ ...prev, qty: e.target.value }))}
                placeholder="1"
                className="font-mono font-semibold"
                style={inputStyle}
              />
            </div>

            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
                6. Catatan Tambahan
              </label>
              <input
                type="text"
                value={formData.notes}
                onChange={e => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Contoh: Stok opname per 1 Juli"
                style={inputStyle}
              />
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

          <div className="flex gap-2.5 pt-3 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={onCloseModal} style={secondaryBtnStyle}>
              Tutup
            </button>
            <button type="button" onClick={onAddToList} style={primaryBtnStyle}>
              <FontAwesomeIcon icon={faCheck} className="text-xs" />
              <span>Tambahkan ke Daftar</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* 2. Export Laporan Modal */}
      <Modal
        isOpen={showExportModal}
        onClose={() => { if (!exporting) onCloseExportModal() }}
        title="Export Laporan Stok Seragam"
        size="md"
      >
        <div className="space-y-4 text-xs">
          <p style={{ color: theme.textSecondary }}>
            Pilih tahun ajaran dan rentang tanggal untuk mengekspor laporan Excel (Stock Awal, Realisasi Pembelian per PO, Penjualan, dan Stock Akhir).
          </p>

          <div>
            <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
              Tahun Ajaran <span style={{ color: redTone.text }}>*</span>
            </label>
            <select
              value={selectedYearId}
              onChange={e => onSelectExportYear(e.target.value)}
              style={inputStyle}
            >
              <option value="">-- Pilih Tahun Ajaran --</option>
              {exportYears.map(y => (
                <option key={y.year_id} value={y.year_id}>
                  {y.year_name} ({new Date(`${y.start_date}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })} - {new Date(`${y.end_date}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })})
                </option>
              ))}
            </select>
          </div>

          {selectedYearId && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Dari Tanggal</label>
                  <input
                    type="date"
                    value={exportStartDate}
                    onChange={e => setExportStartDate(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Sampai Tanggal</label>
                  <input
                    type="date"
                    value={exportEndDate}
                    onChange={e => setExportEndDate(e.target.value)}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div
                className="p-3 rounded-lg border flex items-start gap-2 leading-relaxed"
                style={{ background: blueTone.bg, borderColor: blueTone.border, color: blueTone.text }}
              >
                <FontAwesomeIcon icon={faInfoCircle} className="mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold mb-0.5">Informasi Periode Laporan</p>
                  <p className="opacity-90 text-[11px]">
                    Untuk tahun 2026/2027, periode default dimulai <strong>01 Maret 2026</strong> agar siklus pengadaan awal (PO 11 dst.) dan penjualan awal tahun terhitung lengkap.
                  </p>
                </div>
              </div>
            </div>
          )}

          {exportError && (
            <div
              className="p-3 rounded-lg border flex items-center gap-2"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} />
              <span>{exportError}</span>
            </div>
          )}

          <div className="flex gap-2.5 pt-3 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={onCloseExportModal} disabled={exporting} style={secondaryBtnStyle}>
              Batal
            </button>
            <button
              type="button"
              onClick={onExport}
              disabled={!selectedYearId || exporting}
              style={{
                ...primaryBtnStyle,
                opacity: !selectedYearId || exporting ? 0.5 : 1,
                cursor: !selectedYearId || exporting ? 'not-allowed' : 'pointer',
              }}
            >
              {exporting ? (
                <>
                  <FontAwesomeIcon icon={faSpinner} spin className="text-xs" />
                  <span>Mengekspor...</span>
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faFileExcel} className="text-xs" />
                  <span>Export Excel</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>

      {/* 3. Koreksi / Adjust Init Stock Modal */}
      <Modal isOpen={adjustModal.open} onClose={onCloseAdjustModal} title="Sesuaikan Stok Awal" size="sm">
        <div className="space-y-3.5 text-xs">
          <div className="rounded-lg p-3 space-y-1.5 border" style={{ background: theme.subtleBg, borderColor: theme.border }}>
            <div style={{ color: theme.textSecondary }}>
              Seragam: <strong style={{ color: theme.textPrimary }}>{adjustModal.uniform_name}</strong>
            </div>
            <div style={{ color: theme.textSecondary }}>
              Ukuran: <strong style={{ color: theme.textPrimary }}>{adjustModal.size_name}</strong>
            </div>
            <div style={{ color: theme.textSecondary }}>
              Supplier: <strong style={{ color: theme.textPrimary }}>{adjustModal.supplier_name}</strong>
            </div>
            <div style={{ color: theme.textSecondary }}>
              Qty saat ini: <strong className="font-mono" style={{ color: blueTone.text }}>{adjustModal.current_qty} pcs</strong>
            </div>
          </div>

          <div
            className="p-3 rounded-lg border flex items-start gap-2"
            style={{ background: yellowTone.bg, borderColor: yellowTone.border, color: yellowTone.text }}
          >
            <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
            <span>
              Koreksi stok awal langsung memperbarui baris transaksi awal (`init`) secara permanen.
            </span>
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
              Kuantitas Baru (Qty) <span style={{ color: redTone.text }}>*</span>
            </label>
            <input
              type="number"
              min={0}
              step={1}
              value={adjustNewQty}
              onChange={e => setAdjustNewQty(e.target.value)}
              placeholder="Masukkan jumlah baru"
              className="font-mono font-semibold"
              style={inputStyle}
            />
          </div>

          {adjustError && (
            <div
              className="p-3 rounded-lg border flex items-start gap-2"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
              <span>{adjustError}</span>
            </div>
          )}

          <div className="flex gap-2.5 pt-2 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={onCloseAdjustModal} disabled={adjustSaving} style={secondaryBtnStyle}>
              Batal
            </button>
            <button
              type="button"
              onClick={onSaveAdjustInit}
              disabled={adjustSaving || adjustNewQty === ''}
              style={{
                ...primaryBtnStyle,
                opacity: adjustSaving || adjustNewQty === '' ? 0.5 : 1,
                cursor: adjustSaving || adjustNewQty === '' ? 'not-allowed' : 'pointer',
              }}
            >
              {adjustSaving ? (
                <>
                  <FontAwesomeIcon icon={faSpinner} spin className="text-xs" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faCheck} className="text-xs" />
                  <span>Simpan Perubahan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </>
  )
}
