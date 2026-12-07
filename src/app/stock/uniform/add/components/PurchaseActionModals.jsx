'use client'

import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck, faCheckCircle, faExclamationTriangle, faPenToSquare,
  faInfoCircle, faSpinner, faTrash, faBan
} from '@fortawesome/free-solid-svg-icons'
import { toNumber } from '@/lib/utils'
import { getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

export default function PurchaseActionModals({
  theme,
  isDark,
  uniforms,
  sizes,
  // 1. Order Saved Confirmation Modal
  showConfirm,
  setShowConfirm,
  onGoToReceiveTab,
  // 2. Receive Goods Modal
  showReceive,
  onCloseReceive,
  purchaseId,
  receiveRows,
  setReceiveRows,
  receiptDate,
  setReceiptDate,
  receiptNotes,
  setReceiptNotes,
  receiveAllRows,
  receiveAllForRow,
  postReceipt,
  saving,
  receiveError,
  receipts,
  onOpenEditReceipt,
  // 3. History Detail Modal
  showHistory,
  setShowHistory,
  historyHeader,
  historyItems,
  historyReceipts,
  // 4. Edit Receipt Modal
  showEditReceiptModal,
  onCloseEditReceipt,
  editingReceipt,
  setEditingReceipt,
  editReceiptItems,
  setEditReceiptItems,
  editReceiptError,
  savingEdit,
  saveEditReceipt,
  // 5. Delete Draft Confirmation Modal
  deleteTarget,
  onCloseDeleteModal,
  onConfirmDeleteDraft,
  deleting,
  // 6. Void Purchase Modal
  showVoidModal,
  onCloseVoidModal,
  voidingPurchase,
  voidReason,
  setVoidReason,
  voidError,
  voiding,
  voidPurchase,
}) {
  const greenTone = getToneStyle('green', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const redTone = getToneStyle('red', theme, isDark)

  const uniformMap = new Map(uniforms.map(u => [u.uniform_id, u.uniform_name]))
  const sizeMap = new Map(sizes.map(s => [s.size_id, s.size_name]))

  const inputStyle = {
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    padding: '6px 10px',
    fontSize: '12px',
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

  const remainingReceiveRows = receiveRows.filter(r => Number(r.qty_remaining) > 0)

  return (
    <>
      {/* 1. Order Berhasil Disimpan */}
      <Modal isOpen={showConfirm} onClose={() => setShowConfirm(false)} title="Order Berhasil Disimpan" size="sm">
        <div className="space-y-4 text-xs">
          <div className="flex items-start gap-2.5">
            <FontAwesomeIcon icon={faCheckCircle} className="text-base mt-0.5" style={{ color: greenTone.text }} />
            <div className="space-y-1">
              <p className="font-semibold text-sm" style={{ color: theme.textPrimary }}>
                Order telah disimpan sebagai draft.
              </p>
              <p style={{ color: theme.textSecondary }}>
                Kunjungi tab <strong>Terima Barang</strong> untuk mencatat penerimaan barang atau mencetak PO.
              </p>
            </div>
          </div>
          <div className="flex gap-2 justify-end pt-2 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={() => setShowConfirm(false)} style={secondaryBtnStyle}>
              Tutup
            </button>
            <button type="button" onClick={onGoToReceiveTab} style={primaryBtnStyle}>
              Ke Tab Terima Barang
            </button>
          </div>
        </div>
      </Modal>

      {/* 2. Terima Barang Modal */}
      <Modal isOpen={showReceive} onClose={onCloseReceive} title="Terima Barang (Partial)" size="lg">
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border" style={{ background: theme.subtleBg, borderColor: theme.border }}>
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
                Tanggal Penerimaan
              </label>
              <input
                type="date"
                value={receiptDate}
                onChange={e => setReceiptDate(e.target.value)}
                style={{ ...inputStyle, width: '100%' }}
              />
            </div>
            <div>
              <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>
                Catatan Penerimaan
              </label>
              <input
                type="text"
                value={receiptNotes}
                onChange={e => setReceiptNotes(e.target.value)}
                placeholder="No. surat jalan / catatan opsional..."
                style={{ ...inputStyle, width: '100%' }}
              />
            </div>
          </div>

          {remainingReceiveRows.length === 0 ? (
            <div className="text-center py-8 border rounded-lg" style={{ borderColor: theme.border, color: theme.textSecondary }}>
              <FontAwesomeIcon icon={faCheckCircle} className="text-lg mb-2 block mx-auto" style={{ color: greenTone.text }} />
              <p className="font-semibold" style={{ color: theme.textPrimary }}>Semua barang sudah diterima</p>
              <p className="mt-0.5">Tidak ada item tersisa pada PO ini.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p style={{ color: theme.textSecondary }}>
                  Item dengan status <strong>Ditolak</strong> mengurangi sisa PO tetapi tidak menambah stok.
                </p>
                <button
                  type="button"
                  onClick={receiveAllRows}
                  className="px-3 py-1.5 font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    background: blueTone.bg,
                    color: blueTone.text,
                    border: `1px solid ${blueTone.border}`,
                    borderRadius: '6px',
                  }}
                >
                  <FontAwesomeIcon icon={faCheck} className="text-[11px]" />
                  <span>Terima Semua Item</span>
                </button>
              </div>

              <div className="overflow-x-auto max-h-[48vh] border rounded-lg" style={{ borderColor: theme.border }}>
                <table className="min-w-full text-xs">
                  <thead>
                    <tr style={{ background: theme.cardBgAlt, borderBottom: `1px solid ${theme.border}` }}>
                      <th className="py-2 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Seragam</th>
                      <th className="py-2 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Ukuran</th>
                      <th className="py-2 px-3 text-right font-semibold" style={{ color: theme.textSecondary }}>Sisa</th>
                      <th className="py-2 px-3 text-left font-semibold" style={{ color: greenTone.text }}>Diterima</th>
                      <th className="py-2 px-3 text-left font-semibold" style={{ color: redTone.text }}>Ditolak</th>
                      <th className="py-2 px-3 text-left font-semibold" style={{ color: redTone.text }}>Alasan Tolak</th>
                      <th className="py-2 px-3 text-center font-semibold" style={{ color: theme.textSecondary }}>Isi</th>
                      <th className="py-2 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Biaya/Unit</th>
                      <th className="py-2 px-3 text-center font-semibold" style={{ color: theme.textSecondary }}>Update HPP?</th>
                    </tr>
                  </thead>
                  <tbody>
                    {remainingReceiveRows.map((r, idx) => (
                      <tr
                        key={r.purchase_item_id}
                        style={{ borderBottom: idx < remainingReceiveRows.length - 1 ? `1px solid ${theme.border}` : 'none' }}
                      >
                        <td className="py-2 px-3 font-medium" style={{ color: theme.textPrimary }}>
                          {uniformMap.get(r.uniform_id) || r.uniform_id}
                        </td>
                        <td className="py-2 px-3" style={{ color: theme.textBody }}>
                          {sizeMap.get(r.size_id) || r.size_id}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold" style={{ color: theme.textPrimary }}>
                          {r.qty_remaining}
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min={0}
                            max={Math.max(0, Number(r.qty_remaining || 0) - Number(r.qty_reject || 0))}
                            value={r.qty_receive}
                            onChange={e => {
                              const q = Math.max(0, Math.min(toNumber(e.target.value), Number(r.qty_remaining || 0) - Number(r.qty_reject || 0)))
                              setReceiveRows(prev => prev.map(x => x.purchase_item_id === r.purchase_item_id ? { ...x, qty_receive: q } : x))
                            }}
                            style={{ ...inputStyle, width: '72px', borderColor: greenTone.border }}
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min={0}
                            max={Math.max(0, Number(r.qty_remaining || 0) - Number(r.qty_receive || 0))}
                            value={r.qty_reject}
                            onChange={e => {
                              const q = Math.max(0, Math.min(toNumber(e.target.value), Number(r.qty_remaining || 0) - Number(r.qty_receive || 0)))
                              setReceiveRows(prev => prev.map(x => x.purchase_item_id === r.purchase_item_id ? { ...x, qty_reject: q } : x))
                            }}
                            style={{ ...inputStyle, width: '72px', borderColor: redTone.border }}
                          />
                        </td>
                        <td className="py-2 px-3">
                          {Number(r.qty_reject) > 0 ? (
                            <input
                              type="text"
                              value={r.reject_reason}
                              placeholder="Alasan wajib diisi..."
                              onChange={e => setReceiveRows(prev => prev.map(x => x.purchase_item_id === r.purchase_item_id ? { ...x, reject_reason: e.target.value } : x))}
                              style={{
                                ...inputStyle,
                                width: '150px',
                                borderColor: !r.reject_reason?.trim() ? redTone.border : theme.border,
                                background: !r.reject_reason?.trim() ? redTone.bg : theme.inputBg,
                              }}
                            />
                          ) : (
                            <span style={{ color: theme.textSecondary }}>-</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => receiveAllForRow(r.purchase_item_id)}
                            className="px-2 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap"
                            style={{
                              background: blueTone.bg,
                              color: blueTone.text,
                              border: `1px solid ${blueTone.border}`,
                              borderRadius: '4px',
                            }}
                          >
                            Semua
                          </button>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min={0}
                            value={r.unit_cost}
                            onChange={e => {
                              const val = Math.max(0, toNumber(e.target.value))
                              setReceiveRows(prev => prev.map(x => x.purchase_item_id === r.purchase_item_id ? { ...x, unit_cost: val } : x))
                            }}
                            style={{ ...inputStyle, width: '106px' }}
                          />
                        </td>
                        <td className="py-2 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={!!r.update_hpp}
                            onChange={e => setReceiveRows(prev => prev.map(x => x.purchase_item_id === r.purchase_item_id ? { ...x, update_hpp: e.target.checked } : x))}
                            className="w-4 h-4 cursor-pointer"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {receiveError && (
            <div
              className="p-3 rounded-lg border flex items-start gap-2"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
              <span>{receiveError}</span>
            </div>
          )}

          {remainingReceiveRows.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={postReceipt}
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
                    <span>Simpan Penerimaan</span>
                  </>
                )}
              </button>
            </div>
          )}

          <div className="pt-3 border-t space-y-2" style={{ borderColor: theme.border }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold" style={{ color: theme.textPrimary }}>Riwayat Penerimaan</h3>
              <span
                className="text-[11px] px-2 py-0.5 rounded border inline-flex items-center gap-1"
                style={{ background: yellowTone.bg, borderColor: yellowTone.border, color: yellowTone.text }}
              >
                <FontAwesomeIcon icon={faInfoCircle} className="text-[10px]" />
                Klik Edit pada riwayat jika perlu koreksi jumlah atau penolakan
              </span>
            </div>
            {receipts.length === 0 ? (
              <p className="italic" style={{ color: theme.textSecondary }}>Belum ada penerimaan.</p>
            ) : (
              <div className="border rounded-lg overflow-hidden divide-y" style={{ borderColor: theme.border }}>
                {receipts.map(r => (
                  <div
                    key={r.receipt_id}
                    className="flex items-center justify-between px-3.5 py-2.5"
                    style={{ background: theme.cardBgAlt, borderColor: theme.border }}
                  >
                    <div>
                      <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>#{r.receipt_id}</span>
                      <span className="mx-2" style={{ color: theme.textSecondary }}>•</span>
                      <span className="font-mono" style={{ color: theme.textBody }}>{r.receipt_date}</span>
                      {r.notes && <span className="ml-2 italic" style={{ color: theme.textSecondary }}>— {r.notes}</span>}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenEditReceipt({ ...r, purchase_id: purchaseId })}
                      className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      style={{
                        background: blueTone.bg,
                        color: blueTone.text,
                        border: `1px solid ${blueTone.border}`,
                        borderRadius: '6px',
                      }}
                    >
                      <FontAwesomeIcon icon={faPenToSquare} className="text-[11px]" />
                      <span>Edit</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* 3. Detail Riwayat Transaksi Modal */}
      <Modal isOpen={showHistory} onClose={() => setShowHistory(false)} title="Detail Riwayat Transaksi" size="lg">
        <div className="space-y-4 text-xs">
          {historyHeader && (
            <div className="p-3.5 rounded-lg border space-y-2" style={{ background: theme.subtleBg, borderColor: theme.border }}>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <span style={{ color: theme.textSecondary }}>No. PO: </span>
                  <strong className="font-mono" style={{ color: theme.textPrimary }}>{historyHeader.po_number || '-'}</strong>
                </div>
                <div>
                  <span style={{ color: theme.textSecondary }}>Invoice: </span>
                  <strong className="font-mono" style={{ color: theme.textPrimary }}>{historyHeader.invoice_no || '-'}</strong>
                </div>
                <div>
                  <span style={{ color: theme.textSecondary }}>Tanggal: </span>
                  <strong className="font-mono" style={{ color: theme.textPrimary }}>{historyHeader.purchase_date}</strong>
                </div>
                <div>
                  <span style={{ color: theme.textSecondary }}>Supplier: </span>
                  <strong style={{ color: theme.textPrimary }}>{historyHeader.supplier?.supplier_name || '-'}</strong>
                </div>
                <div>
                  <span style={{ color: theme.textSecondary }}>Status: </span>
                  <span
                    className="uppercase text-[10px] font-semibold px-2 py-0.5 rounded-full"
                    style={{
                      background: historyHeader.is_voided ? redTone.bg : greenTone.bg,
                      color: historyHeader.is_voided ? redTone.text : greenTone.text,
                      border: `1px solid ${historyHeader.is_voided ? redTone.border : greenTone.border}`,
                    }}
                  >
                    {historyHeader.is_voided ? 'Dibatalkan (Void)' : historyHeader.status}
                  </span>
                </div>
              </div>
              {historyHeader.notes && (
                <div style={{ color: theme.textSecondary }}>Catatan: {historyHeader.notes}</div>
              )}
              {historyHeader.is_voided && historyHeader.void_reason && (
                <div
                  className="p-2.5 rounded border"
                  style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
                >
                  <strong>Alasan Pembatalan:</strong> {historyHeader.void_reason}
                </div>
              )}
            </div>
          )}

          <div>
            <h3 className="font-semibold mb-2" style={{ color: theme.textPrimary }}>Ringkasan Item</h3>
            <div className="overflow-x-auto border rounded-lg" style={{ borderColor: theme.border }}>
              <table className="min-w-full text-xs">
                <thead>
                  <tr style={{ background: theme.cardBgAlt, borderBottom: `1px solid ${theme.border}` }}>
                    <th className="py-2 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Seragam</th>
                    <th className="py-2 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Ukuran</th>
                    <th className="py-2 px-3 text-right font-semibold" style={{ color: theme.textSecondary }}>Dipesan</th>
                    <th className="py-2 px-3 text-right font-semibold" style={{ color: greenTone.text }}>Diterima</th>
                    <th className="py-2 px-3 text-right font-semibold" style={{ color: redTone.text }}>Ditolak</th>
                    <th className="py-2 px-3 text-right font-semibold" style={{ color: theme.textSecondary }}>Sisa</th>
                  </tr>
                </thead>
                <tbody>
                  {historyItems.map((it, idx) => (
                    <tr
                      key={it.purchase_item_id}
                      style={{ borderBottom: idx < historyItems.length - 1 ? `1px solid ${theme.border}` : 'none' }}
                    >
                      <td className="py-2 px-3 font-medium" style={{ color: theme.textPrimary }}>
                        {uniformMap.get(it.uniform_id) || it.uniform_id}
                      </td>
                      <td className="py-2 px-3" style={{ color: theme.textBody }}>
                        {sizeMap.get(it.size_id) || it.size_id}
                      </td>
                      <td className="py-2 px-3 text-right font-mono" style={{ color: theme.textPrimary }}>
                        {it.qty_ordered}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold" style={{ color: greenTone.text }}>
                        {it.qty_received}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {it.qty_rejected > 0 ? (
                          <span className="font-semibold" style={{ color: redTone.text }}>{it.qty_rejected}</span>
                        ) : (
                          <span style={{ color: theme.textSecondary }}>0</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono" style={{ color: theme.textBody }}>
                        {it.qty_remaining}
                      </td>
                    </tr>
                  ))}
                  {!historyItems.length && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center" style={{ color: theme.textSecondary }}>
                        Tidak ada data item.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h3 className="font-semibold mb-2" style={{ color: theme.textPrimary }}>Riwayat Penerimaan</h3>
            {historyReceipts.length === 0 ? (
              <p className="italic" style={{ color: theme.textSecondary }}>Belum ada penerimaan.</p>
            ) : (
              <div className="border rounded-lg overflow-hidden divide-y" style={{ borderColor: theme.border }}>
                {historyReceipts.map(r => (
                  <div
                    key={r.receipt_id}
                    className="flex items-center justify-between px-3.5 py-2.5"
                    style={{ background: theme.cardBgAlt, borderColor: theme.border }}
                  >
                    <div>
                      <span className="font-mono font-semibold" style={{ color: theme.textPrimary }}>#{r.receipt_id}</span>
                      <span className="mx-2" style={{ color: theme.textSecondary }}>•</span>
                      <span className="font-mono" style={{ color: theme.textBody }}>{r.receipt_date}</span>
                      {r.notes && <span className="ml-2 italic" style={{ color: theme.textSecondary }}>— {r.notes}</span>}
                    </div>
                    {!historyHeader?.is_voided && (
                      <button
                        type="button"
                        onClick={() => onOpenEditReceipt({ ...r, purchase_id: historyHeader?.purchase_id })}
                        className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          background: blueTone.bg,
                          color: blueTone.text,
                          border: `1px solid ${blueTone.border}`,
                          borderRadius: '6px',
                        }}
                      >
                        <FontAwesomeIcon icon={faPenToSquare} className="text-[11px]" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* 4. Edit Receipt Modal */}
      <Modal
        isOpen={showEditReceiptModal}
        onClose={onCloseEditReceipt}
        title={`Edit Penerimaan #${editingReceipt?.receipt_id || ''}`}
        size="lg"
      >
        {editingReceipt && (
          <div className="space-y-4 text-xs">
            <div
              className="p-3 rounded-lg border flex items-start gap-2.5"
              style={{ background: yellowTone.bg, borderColor: yellowTone.border, color: yellowTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">Perhatian: edit penerimaan akan menyesuaikan buku besar stok supplier secara otomatis.</p>
                <p className="mt-0.5 opacity-90">Jika qty diterima dikurangi, sistem memastikan stok supplier saat ini tetap mencukupi.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Tanggal Penerimaan</label>
                <input
                  type="date"
                  value={editingReceipt.receipt_date || ''}
                  onChange={e => setEditingReceipt(prev => ({ ...prev, receipt_date: e.target.value }))}
                  style={{ ...inputStyle, width: '100%' }}
                />
              </div>
              <div>
                <label className="block font-medium mb-1" style={{ color: theme.textPrimary }}>Catatan</label>
                <input
                  type="text"
                  value={editingReceipt.notes || ''}
                  onChange={e => setEditingReceipt(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Opsional"
                  style={{ ...inputStyle, width: '100%' }}
                />
              </div>
            </div>

            <div className="overflow-x-auto border rounded-lg" style={{ borderColor: theme.border }}>
              <table className="min-w-full text-xs">
                <thead>
                  <tr style={{ background: theme.cardBgAlt, borderBottom: `1px solid ${theme.border}` }}>
                    <th className="py-2 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Seragam</th>
                    <th className="py-2 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Ukuran</th>
                    <th className="py-2 px-3 text-center font-semibold" style={{ color: theme.textSecondary }}>Qty Awal</th>
                    <th className="py-2 px-3 text-left font-semibold" style={{ color: greenTone.text }}>Diterima (Koreksi)</th>
                    <th className="py-2 px-3 text-left font-semibold" style={{ color: redTone.text }}>Ditolak</th>
                    <th className="py-2 px-3 text-left font-semibold" style={{ color: redTone.text }}>Alasan Tolak</th>
                    <th className="py-2 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Harga/Unit</th>
                  </tr>
                </thead>
                <tbody>
                  {editReceiptItems.map((row, idx) => {
                    const diff = row.qty_received - row.qty_received_orig
                    return (
                      <tr
                        key={row.receipt_item_id}
                        style={{ borderBottom: idx < editReceiptItems.length - 1 ? `1px solid ${theme.border}` : 'none' }}
                      >
                        <td className="py-2 px-3 font-medium" style={{ color: theme.textPrimary }}>
                          {uniformMap.get(row.uniform_id) || row.uniform_id}
                        </td>
                        <td className="py-2 px-3" style={{ color: theme.textBody }}>
                          {sizeMap.get(row.size_id) || row.size_id}
                        </td>
                        <td className="py-2 px-3 text-center font-mono" style={{ color: theme.textSecondary }}>
                          {row.qty_received_orig}
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              value={row.qty_received}
                              onChange={e => {
                                const val = Math.max(0, toNumber(e.target.value))
                                setEditReceiptItems(prev => prev.map((x, i) => i === idx ? { ...x, qty_received: val } : x))
                              }}
                              style={{ ...inputStyle, width: '76px' }}
                            />
                            {diff !== 0 && (
                              <span
                                className="font-mono font-semibold"
                                style={{ color: diff > 0 ? greenTone.text : redTone.text }}
                              >
                                {diff > 0 ? `+${diff}` : diff}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min={0}
                            value={row.qty_rejected ?? 0}
                            onChange={e => {
                              const val = Math.max(0, toNumber(e.target.value))
                              setEditReceiptItems(prev => prev.map((x, i) => i === idx ? { ...x, qty_rejected: val } : x))
                            }}
                            style={{ ...inputStyle, width: '72px', borderColor: redTone.border }}
                          />
                        </td>
                        <td className="py-2 px-3">
                          {row.qty_rejected > 0 ? (
                            <input
                              type="text"
                              value={row.reject_reason || ''}
                              placeholder="Alasan wajib diisi"
                              onChange={e => setEditReceiptItems(prev => prev.map((x, i) => i === idx ? { ...x, reject_reason: e.target.value } : x))}
                              style={{
                                ...inputStyle,
                                width: '140px',
                                borderColor: !String(row.reject_reason || '').trim() ? redTone.border : theme.border,
                              }}
                            />
                          ) : (
                            <span style={{ color: theme.textSecondary }}>-</span>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min={0}
                            value={row.unit_cost}
                            onChange={e => {
                              const val = Math.max(0, toNumber(e.target.value))
                              setEditReceiptItems(prev => prev.map((x, i) => i === idx ? { ...x, unit_cost: val } : x))
                            }}
                            style={{ ...inputStyle, width: '110px' }}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {editReceiptError && (
              <div
                className="p-3 rounded-lg border flex items-start gap-2"
                style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
              >
                <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
                <span>{editReceiptError}</span>
              </div>
            )}

            <div className="flex gap-2.5 justify-end pt-3 border-t" style={{ borderColor: theme.border }}>
              <button type="button" onClick={onCloseEditReceipt} disabled={savingEdit} style={secondaryBtnStyle}>
                Batal
              </button>
              <button
                type="button"
                onClick={saveEditReceipt}
                disabled={savingEdit}
                style={{
                  ...primaryBtnStyle,
                  opacity: savingEdit ? 0.5 : 1,
                  cursor: savingEdit ? 'not-allowed' : 'pointer',
                }}
              >
                {savingEdit ? (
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
        )}
      </Modal>

      {/* 5. Delete Draft Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) onCloseDeleteModal() }}
        title="Hapus Pesanan Draft"
        size="sm"
      >
        {deleteTarget && (
          <div className="space-y-4 text-xs">
            <div
              className="p-3.5 rounded-lg border space-y-1.5"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <p className="font-semibold">Tindakan ini tidak dapat dibatalkan.</p>
              <p>
                Pesanan <strong>{deleteTarget.po_number || `#${deleteTarget.purchase_id}`}</strong> ({deleteTarget.supplier?.supplier_name || '-'}, tanggal {deleteTarget.purchase_date}) akan dihapus permanen.
              </p>
            </div>
            <div className="flex gap-2 justify-end pt-2 border-t" style={{ borderColor: theme.border }}>
              <button type="button" onClick={onCloseDeleteModal} disabled={deleting} style={secondaryBtnStyle}>
                Batal
              </button>
              <button
                type="button"
                onClick={onConfirmDeleteDraft}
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
                    <span>Ya, Hapus Draft</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 6. Void Purchase Modal */}
      <Modal
        isOpen={showVoidModal}
        onClose={() => { if (!voiding) onCloseVoidModal() }}
        title="Batalkan Pesanan (Void PO)"
        size="md"
      >
        <div className="space-y-4 text-xs">
          {voidError && (
            <div
              className="p-3 rounded-lg border whitespace-pre-line flex items-start gap-2"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
              <span>{voidError}</span>
            </div>
          )}

          {voidingPurchase && (
            <div
              className="p-3.5 rounded-lg border space-y-1.5"
              style={{ background: yellowTone.bg, borderColor: yellowTone.border, color: yellowTone.text }}
            >
              <p><strong>No. PO:</strong> <span className="font-mono">{voidingPurchase.po_number || `#${voidingPurchase.purchase_id}`}</span></p>
              <p><strong>Supplier:</strong> {voidingPurchase.supplier?.supplier_name || '-'}</p>
              <p><strong>Tanggal:</strong> <span className="font-mono">{voidingPurchase.purchase_date}</span></p>
              <p className="pt-1.5">
                <strong>Validasi Otomatis:</strong> Sistem mengecek kecukupan stok supplier saat ini sebelum mencatat jurnal pembalikan void.
              </p>
            </div>
          )}

          <div>
            <label className="block font-medium mb-1.5" style={{ color: theme.textPrimary }}>
              Alasan Pembatalan <span style={{ color: redTone.text }}>*</span>
            </label>
            <textarea
              value={voidReason}
              onChange={e => setVoidReason(e.target.value)}
              rows={4}
              placeholder="Masukkan alasan pembatalan pesanan ini..."
              style={{ ...inputStyle, width: '100%', resize: 'vertical' }}
            />
          </div>

          <div className="flex gap-2 justify-end pt-2 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={onCloseVoidModal} disabled={voiding} style={secondaryBtnStyle}>
              Batal
            </button>
            <button
              type="button"
              onClick={voidPurchase}
              disabled={voiding || !voidReason.trim()}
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
                cursor: voiding || !voidReason.trim() ? 'not-allowed' : 'pointer',
                opacity: voiding || !voidReason.trim() ? 0.5 : 1,
                border: 'none',
              }}
            >
              {voiding ? (
                <>
                  <FontAwesomeIcon icon={faSpinner} spin className="text-xs" />
                  <span>Memproses...</span>
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faBan} className="text-xs" />
                  <span>Ya, Batalkan Pesanan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </>
  )
}
