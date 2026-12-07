'use client'

import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck, faTimes, faBan, faSpinner, faPaperclip, faUpload
} from '@fortawesome/free-solid-svg-icons'
import { formatCurrency } from '@/lib/utils'
import { getLocalDateWIB, getToneStyle } from '../lib/uniformSalesHelpers'

export default function SalesActionModals({
  theme,
  isDark,
  saving,
  // 1. Checkout Confirm Payment Modal
  showConfirm,
  onCloseConfirm,
  pendingConfirmSale,
  onConfirmMarkPaid,
  // 2. History Mark Paid Confirm Modal
  showHistoryMarkPaidModal,
  onCloseHistoryMarkPaid,
  selectedSaleForMarkPaid,
  historyMarkPaidDate,
  setHistoryMarkPaidDate,
  onConfirmHistoryMarkPaid,
  // 3. Void Modal
  showVoidModal,
  onCloseVoidModal,
  selectedSaleForVoid,
  voidReason,
  setVoidReason,
  voiding,
  onVoidSale,
  // 4. Pickup Modal
  showPickupModal,
  onClosePickupModal,
  selectedSaleForPickup,
  pickupDate,
  setPickupDate,
  markingPickup,
  onMarkAsPickedUp,
  // 5. Edit Pickup Modal
  showEditPickupModal,
  onCloseEditPickupModal,
  selectedSaleForEditPickup,
  editPickupDate,
  setEditPickupDate,
  updatingPickup,
  onUpdatePickupDate,
  // 6. Edit Receipt Modal
  showEditReceiptModal,
  onCloseEditReceiptModal,
  selectedSaleForEditReceipt,
  newReceiptFile,
  setNewReceiptFile,
  updatingReceipt,
  onUpdateReceipt,
  onReceiptFileError,
  // 7. Note Modal
  showNoteModal,
  onCloseNoteModal,
  selectedSaleForNote,
  noteEdit,
  setNoteEdit,
  savingNote,
  onSaveNote,
}) {
  const redTone = getToneStyle('red', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)

  const summaryBoxStyle = {
    background: theme.cardBgAlt,
    border: `1px solid ${theme.border}`,
    borderRadius: '8px',
    padding: '14px 16px',
  }

  const inputStyle = {
    width: '100%',
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    fontSize: '13px',
    padding: '8px 12px',
    outline: 'none',
  }

  const secondaryBtnStyle = {
    background: theme.cardBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    padding: '8px 14px',
    fontSize: '13px',
    fontWeight: 500,
  }

  const primaryBtnStyle = {
    background: theme.textPrimary,
    border: `1px solid ${theme.textPrimary}`,
    color: theme.cardBg,
    borderRadius: '6px',
    padding: '8px 14px',
    fontSize: '13px',
    fontWeight: 500,
  }

  return (
    <>
      {/* 1. Checkout Confirm Payment Modal */}
      <Modal
        isOpen={showConfirm}
        onClose={() => !saving && onCloseConfirm()}
        title="Konfirmasi Pembayaran"
        size="md"
      >
        <div className="space-y-4">
          <div
            className="p-3.5 border text-xs rounded-lg"
            style={{
              background: blueTone.bg,
              borderColor: blueTone.border,
              color: blueTone.text,
            }}
          >
            <strong>Perhatian:</strong> Setelah ditandai Lunas, stok akan langsung berkurang sesuai
            jumlah penjualan. Transaksi berstatus Pending atau Lunas masih dapat dibatalkan (void) jika
            diperlukan.
          </div>

          {pendingConfirmSale && (
            <div style={summaryBoxStyle} className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>ID Transaksi</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  #{pendingConfirmSale.saleId}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Siswa</span>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>
                  {pendingConfirmSale.studentName}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Total Qty</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  {pendingConfirmSale.itemCount} pcs
                </span>
              </div>
              <div
                className="flex justify-between border-t pt-2 mt-2"
                style={{ borderColor: theme.border }}
              >
                <span className="font-medium" style={{ color: theme.textPrimary }}>
                  Total Bayar
                </span>
                <span className="font-mono font-semibold text-sm" style={{ color: theme.textPrimary }}>
                  {formatCurrency(pendingConfirmSale.totalAmount)}
                </span>
              </div>
            </div>
          )}

          <div
            className="flex gap-3 pt-4 border-t"
            style={{ borderColor: theme.border }}
          >
            <button
              type="button"
              onClick={onCloseConfirm}
              disabled={saving}
              className="flex-1 cursor-pointer hover:opacity-80 disabled:opacity-50"
              style={secondaryBtnStyle}
            >
              Simpan sebagai Pending
            </button>
            <button
              type="button"
              onClick={onConfirmMarkPaid}
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              style={primaryBtnStyle}
            >
              <FontAwesomeIcon icon={saving ? faSpinner : faCheck} spin={saving} />
              <span>{saving ? 'Memproses...' : 'Tandai Lunas'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* 2. History Mark Paid Confirm Modal */}
      <Modal
        isOpen={showHistoryMarkPaidModal}
        onClose={() => !saving && onCloseHistoryMarkPaid()}
        title="Konfirmasi Pelunasan Transaksi"
        size="md"
      >
        <div className="space-y-4">
          <div
            className="p-3.5 border text-xs rounded-lg"
            style={{
              background: blueTone.bg,
              borderColor: blueTone.border,
              color: blueTone.text,
            }}
          >
            Menandai transaksi ini sebagai Lunas akan memotong stok seragam sesuai stok supplier yang
            tersedia dan membuka kwitansi pembayaran.
          </div>

          {selectedSaleForMarkPaid && (
            <div style={summaryBoxStyle} className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>ID Transaksi</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  #{selectedSaleForMarkPaid.sale_id}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Siswa</span>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>
                  {selectedSaleForMarkPaid.user_name}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Total Bayar</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  {formatCurrency(selectedSaleForMarkPaid.total_amount)}
                </span>
              </div>
            </div>
          )}

          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Tanggal Pengambilan (Opsional)
            </label>
            <input
              type="date"
              value={historyMarkPaidDate}
              onChange={(e) => setHistoryMarkPaidDate(e.target.value)}
              disabled={saving}
              style={inputStyle}
            />
          </div>

          <div className="flex gap-3 pt-4 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={onCloseHistoryMarkPaid}
              disabled={saving}
              className="flex-1 cursor-pointer hover:opacity-80 disabled:opacity-50"
              style={secondaryBtnStyle}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onConfirmHistoryMarkPaid}
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              style={primaryBtnStyle}
            >
              <FontAwesomeIcon icon={saving ? faSpinner : faCheck} spin={saving} />
              <span>{saving ? 'Memproses...' : 'Tandai Lunas'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* 3. Void Modal */}
      <Modal
        isOpen={showVoidModal}
        onClose={() => !voiding && onCloseVoidModal()}
        title="Batalkan Transaksi"
        size="md"
      >
        <div className="space-y-4">
          <div
            className="p-3.5 border text-xs rounded-lg"
            style={{
              background: redTone.bg,
              borderColor: redTone.border,
              color: redTone.text,
            }}
          >
            <strong>Perhatian:</strong> Pembatalan transaksi yang sudah Lunas akan mengembalikan stok
            ke masing-masing supplier asalnya. Transaksi yang sudah di-void tidak dapat dipulihkan.
          </div>

          {selectedSaleForVoid && (
            <div style={summaryBoxStyle} className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>ID Transaksi</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  #{selectedSaleForVoid.sale_id}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Siswa</span>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>
                  {selectedSaleForVoid.user_name}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Status</span>
                <span
                  className="font-semibold"
                  style={{
                    color: selectedSaleForVoid.status === 'paid' ? greenTone.text : yellowTone.text,
                  }}
                >
                  {selectedSaleForVoid.status === 'paid' ? 'Lunas' : 'Pending'}
                </span>
              </div>
              <div
                className="flex justify-between border-t pt-2"
                style={{ borderColor: theme.border }}
              >
                <span className="font-medium" style={{ color: theme.textPrimary }}>
                  Total
                </span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  {formatCurrency(selectedSaleForVoid.total_amount)}
                </span>
              </div>
            </div>
          )}

          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Alasan Pembatalan <span style={{ color: redTone.text }}>*</span>
            </label>
            <textarea
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Masukkan alasan pembatalan transaksi..."
              rows={3}
              disabled={voiding}
              style={{ ...inputStyle, resize: 'none' }}
            />
            {!voidReason.trim() && (
              <p className="text-[11px] mt-1" style={{ color: redTone.text }}>
                Alasan pembatalan wajib diisi.
              </p>
            )}
          </div>

          <div className="flex gap-3 pt-4 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={onCloseVoidModal}
              disabled={voiding}
              className="flex-1 cursor-pointer hover:opacity-80 disabled:opacity-50"
              style={secondaryBtnStyle}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onVoidSale}
              disabled={voiding || !voidReason.trim()}
              className="flex-1 inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              style={{
                background: redTone.bg,
                border: `1px solid ${redTone.border}`,
                color: redTone.text,
                borderRadius: '6px',
                padding: '8px 14px',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              <FontAwesomeIcon icon={voiding ? faSpinner : faBan} spin={voiding} />
              <span>{voiding ? 'Membatalkan...' : 'Batalkan Transaksi'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* 4. Mark As Picked Up Modal */}
      <Modal
        isOpen={showPickupModal}
        onClose={() => !markingPickup && onClosePickupModal()}
        title="Tandai Seragam Diambil"
        size="md"
      >
        <div className="space-y-4">
          <div
            className="p-3.5 border text-xs rounded-lg"
            style={{
              background: blueTone.bg,
              borderColor: blueTone.border,
              color: blueTone.text,
            }}
          >
            Catat tanggal seragam diambil oleh siswa atau orang tua.
          </div>

          {selectedSaleForPickup && (
            <div style={summaryBoxStyle} className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>ID Transaksi</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  #{selectedSaleForPickup.sale_id}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Siswa</span>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>
                  {selectedSaleForPickup.user_name}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Total Item</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  {selectedSaleForPickup.item_count} item
                </span>
              </div>
            </div>
          )}

          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Tanggal Pengambilan <span style={{ color: redTone.text }}>*</span>
            </label>
            <div className="space-y-2">
              <input
                type="date"
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
                disabled={markingPickup}
                style={inputStyle}
              />
              <div className="flex gap-1.5 flex-wrap">
                {[
                  { label: 'Hari Ini', offset: 0 },
                  { label: '+3 Hari', offset: 3 },
                  { label: '+7 Hari', offset: 7 },
                  { label: '+14 Hari', offset: 14 },
                ].map((preset) => (
                  <button
                    key={preset.offset}
                    type="button"
                    onClick={() => setPickupDate(getLocalDateWIB(preset.offset))}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer hover:opacity-80"
                    style={{
                      background: theme.subtleBg,
                      color: theme.textPrimary,
                      borderColor: theme.border,
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-4 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={onClosePickupModal}
              disabled={markingPickup}
              className="flex-1 cursor-pointer hover:opacity-80 disabled:opacity-50"
              style={secondaryBtnStyle}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onMarkAsPickedUp}
              disabled={markingPickup || !pickupDate}
              className="flex-1 inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              style={primaryBtnStyle}
            >
              <FontAwesomeIcon icon={markingPickup ? faSpinner : faCheck} spin={markingPickup} />
              <span>{markingPickup ? 'Menyimpan...' : 'Tandai Sudah Diambil'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* 5. Edit Pickup Date Modal */}
      <Modal
        isOpen={showEditPickupModal}
        onClose={() => !updatingPickup && onCloseEditPickupModal()}
        title="Edit Tanggal Pengambilan"
        size="md"
      >
        <div className="space-y-4">
          {selectedSaleForEditPickup && (
            <div style={summaryBoxStyle} className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>ID Transaksi</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  #{selectedSaleForEditPickup.sale_id}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Siswa</span>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>
                  {selectedSaleForEditPickup.user_name}
                </span>
              </div>
              {selectedSaleForEditPickup.pickup_date && (
                <div className="flex justify-between">
                  <span style={{ color: theme.textSecondary }}>Tanggal Saat Ini</span>
                  <span className="font-semibold" style={{ color: theme.textPrimary }}>
                    {new Date(
                      `${selectedSaleForEditPickup.pickup_date}T00:00:00+07:00`
                    ).toLocaleDateString('id-ID', {
                      timeZone: 'Asia/Jakarta',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                </div>
              )}
            </div>
          )}

          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Tanggal Pengambilan Baru <span style={{ color: redTone.text }}>*</span>
            </label>
            <div className="space-y-2">
              <input
                type="date"
                value={editPickupDate}
                onChange={(e) => setEditPickupDate(e.target.value)}
                disabled={updatingPickup}
                style={inputStyle}
              />
              <div className="flex gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setEditPickupDate(getLocalDateWIB(0))}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer hover:opacity-80"
                  style={{
                    background: theme.subtleBg,
                    color: theme.textPrimary,
                    borderColor: theme.border,
                  }}
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => setEditPickupDate(getLocalDateWIB(-1))}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer hover:opacity-80"
                  style={{
                    background: theme.subtleBg,
                    color: theme.textPrimary,
                    borderColor: theme.border,
                  }}
                >
                  Kemarin
                </button>
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-4 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={onCloseEditPickupModal}
              disabled={updatingPickup}
              className="flex-1 cursor-pointer hover:opacity-80 disabled:opacity-50"
              style={secondaryBtnStyle}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onUpdatePickupDate}
              disabled={updatingPickup || !editPickupDate}
              className="flex-1 inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              style={primaryBtnStyle}
            >
              <FontAwesomeIcon icon={updatingPickup ? faSpinner : faCheck} spin={updatingPickup} />
              <span>{updatingPickup ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* 6. Edit Receipt Modal */}
      <Modal
        isOpen={showEditReceiptModal}
        onClose={() => !updatingReceipt && onCloseEditReceiptModal()}
        title="Upload / Edit Bukti Transfer"
        size="md"
      >
        <div className="space-y-4">
          {selectedSaleForEditReceipt && (
            <div style={summaryBoxStyle} className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>ID Transaksi</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  #{selectedSaleForEditReceipt.sale_id}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Siswa</span>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>
                  {selectedSaleForEditReceipt.user_name}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Total</span>
                <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>
                  {formatCurrency(selectedSaleForEditReceipt.total_amount)}
                </span>
              </div>
              {selectedSaleForEditReceipt.receipt_url && (
                <div className="flex justify-between items-center">
                  <span style={{ color: theme.textSecondary }}>Bukti Saat Ini</span>
                  <a
                    href={selectedSaleForEditReceipt.receipt_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline font-medium"
                    style={{ color: blueTone.text }}
                  >
                    <FontAwesomeIcon icon={faPaperclip} className="text-[10px]" />
                    <span>Lihat File</span>
                  </a>
                </div>
              )}
            </div>
          )}

          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Bukti Transfer Baru <span style={{ color: redTone.text }}>*</span>
            </label>
            <input
              type="file"
              accept="image/*,.pdf"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) {
                  if (file.size > 5 * 1024 * 1024) {
                    onReceiptFileError?.('Ukuran file terlalu besar. Maksimal 5MB.')
                    e.target.value = ''
                    return
                  }
                  setNewReceiptFile(file)
                }
              }}
              disabled={updatingReceipt}
              style={inputStyle}
            />
            {newReceiptFile && (
              <div
                className="flex items-center justify-between gap-2 mt-2 px-3 py-2 border text-xs rounded-md"
                style={{
                  background: greenTone.bg,
                  borderColor: greenTone.border,
                  color: greenTone.text,
                }}
              >
                <span className="truncate">{newReceiptFile.name}</span>
                <button
                  type="button"
                  onClick={() => setNewReceiptFile(null)}
                  disabled={updatingReceipt}
                  className="cursor-pointer hover:opacity-75"
                >
                  <FontAwesomeIcon icon={faTimes} />
                </button>
              </div>
            )}
            <p className="text-[11px] mt-1" style={{ color: theme.textSecondary }}>
              Format: JPG, PNG, PDF (Maksimal 5MB)
            </p>
          </div>

          <div className="flex gap-3 pt-4 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={onCloseEditReceiptModal}
              disabled={updatingReceipt}
              className="flex-1 cursor-pointer hover:opacity-80 disabled:opacity-50"
              style={secondaryBtnStyle}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onUpdateReceipt}
              disabled={updatingReceipt || !newReceiptFile}
              className="flex-1 inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              style={primaryBtnStyle}
            >
              <FontAwesomeIcon icon={updatingReceipt ? faSpinner : faUpload} spin={updatingReceipt} />
              <span>{updatingReceipt ? 'Mengupload...' : 'Upload Bukti'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* 7. Edit Note Modal */}
      <Modal
        isOpen={showNoteModal}
        onClose={() => !savingNote && onCloseNoteModal()}
        title="Catatan Penjualan"
        size="sm"
      >
        <div className="space-y-4">
          <div
            className="p-3 border text-xs rounded-lg"
            style={{
              background: yellowTone.bg,
              borderColor: yellowTone.border,
              color: yellowTone.text,
            }}
          >
            <p>
              Catatan untuk transaksi <strong>#{selectedSaleForNote?.sale_id}</strong> atas nama{' '}
              <strong>{selectedSaleForNote?.user_name}</strong>.
            </p>
            <p className="mt-1 opacity-85">
              Contoh: kelebihan bayar Rp 50.000, sudah dikembalikan.
            </p>
          </div>

          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Catatan
            </label>
            <textarea
              value={noteEdit}
              onChange={(e) => setNoteEdit(e.target.value)}
              rows={4}
              placeholder="Tulis catatan di sini... (kosongkan untuk menghapus catatan)"
              disabled={savingNote}
              style={{ ...inputStyle, resize: 'none' }}
            />
          </div>

          <div className="flex gap-3 pt-2 border-t" style={{ borderColor: theme.border }}>
            <button
              type="button"
              onClick={onCloseNoteModal}
              disabled={savingNote}
              className="flex-1 cursor-pointer hover:opacity-80 disabled:opacity-50"
              style={secondaryBtnStyle}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onSaveNote}
              disabled={savingNote}
              className="flex-1 inline-flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              style={primaryBtnStyle}
            >
              <FontAwesomeIcon icon={savingNote ? faSpinner : faCheck} spin={savingNote} />
              <span>{savingNote ? 'Menyimpan...' : 'Simpan Catatan'}</span>
            </button>
          </div>
        </div>
      </Modal>
    </>
  )
}
