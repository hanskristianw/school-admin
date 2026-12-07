'use client'

import { useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faSearch, faTimes, faSync, faBoxOpen, faPrint, faTrash,
  faChevronLeft, faChevronRight, faCheckCircle
} from '@fortawesome/free-solid-svg-icons'
import { getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

const PAGE_SIZE = 25

export default function PendingReceiveTab({
  theme,
  isDark,
  pending,
  loadingPending,
  hasVoidPermission,
  onRefresh,
  onOpenReceive,
  onPrintPO,
  onRequestDelete,
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [searchQuery])

  const filteredPending = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return pending
    return pending.filter(p => {
      const matchId = String(p.purchase_id || '').includes(q)
      const matchPo = p.po_number?.toLowerCase().includes(q)
      const matchSupplier = p.supplier?.supplier_name?.toLowerCase().includes(q)
      const matchInvoice = p.invoice_no?.toLowerCase().includes(q)
      const matchUnit = (p.items || []).some(i => i.unit?.unit_name?.toLowerCase().includes(q))
      return matchId || matchPo || matchSupplier || matchInvoice || matchUnit
    })
  }, [pending, searchQuery])

  const totalPages = Math.max(1, Math.ceil(filteredPending.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredPending.slice(start, start + PAGE_SIZE)
  }, [filteredPending, safePage])

  const yellowTone = getToneStyle('yellow', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const redTone = getToneStyle('red', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)

  return (
    <div
      className="p-4 sm:p-5 space-y-4"
      style={{
        background: theme.cardBg,
        border: `1px solid ${theme.border}`,
        borderRadius: '8px',
      }}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: theme.textPrimary }}>
            Pending Order (Menunggu Penerimaan)
          </h2>
          <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
            Cetak PO untuk dikirim ke supplier atau catat penerimaan barang bertahap.
          </p>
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
              placeholder="Cari No. PO, supplier, unit, invoice..."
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
            onClick={onRefresh}
            disabled={loadingPending}
            className="px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              background: theme.subtleBg,
              color: theme.textPrimary,
              border: `1px solid ${theme.border}`,
              borderRadius: '6px',
              opacity: loadingPending ? 0.6 : 1,
            }}
          >
            <FontAwesomeIcon icon={faSync} spin={loadingPending} className="text-[11px]" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto border rounded-lg" style={{ borderColor: theme.border }}>
        <table className="min-w-full text-xs">
          <thead>
            <tr style={{ background: theme.cardBgAlt, borderBottom: `1px solid ${theme.border}` }}>
              <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>ID</th>
              <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>No. PO</th>
              <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Tanggal</th>
              <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Supplier</th>
              <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Unit</th>
              <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Invoice</th>
              <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Status</th>
              <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {paginatedRows.map((p, idx) => {
              const uniqueUnits = [...new Set((p.items || []).map(i => i.unit?.unit_name).filter(Boolean))]
              const receiptCount = Array.isArray(p.receipts) ? p.receipts.length : 0
              const hasPartialReceipts = receiptCount > 0

              return (
                <tr
                  key={p.purchase_id}
                  style={{ borderBottom: idx < paginatedRows.length - 1 ? `1px solid ${theme.border}` : 'none' }}
                >
                  <td className="py-2.5 px-3 font-mono" style={{ color: theme.textSecondary }}>
                    #{p.purchase_id}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className="font-mono text-[11px] px-2 py-0.5 rounded"
                      style={{ background: theme.subtleBg, border: `1px solid ${theme.border}`, color: theme.textPrimary }}
                    >
                      {p.po_number || '-'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-mono" style={{ color: theme.textBody }}>
                    {p.purchase_date}
                  </td>
                  <td className="py-2.5 px-3 font-medium" style={{ color: theme.textPrimary }}>
                    {p.supplier?.supplier_name || '-'}
                  </td>
                  <td className="py-2.5 px-3">
                    {uniqueUnits.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {uniqueUnits.map((unit, uIdx) => (
                          <span
                            key={uIdx}
                            className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                            style={{ background: blueTone.bg, color: blueTone.text, border: `1px solid ${blueTone.border}` }}
                          >
                            {unit}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span
                        className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                        style={{ background: neutralTone.bg, color: neutralTone.text, border: `1px solid ${neutralTone.border}` }}
                      >
                        Universal
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono" style={{ color: theme.textBody }}>
                    {p.invoice_no || '-'}
                  </td>
                  <td className="py-2.5 px-3">
                    {hasPartialReceipts ? (
                      <span
                        className="text-[11px] px-2 py-0.5 rounded-full font-semibold uppercase tracking-wide"
                        style={{ background: yellowTone.bg, color: yellowTone.text, border: `1px solid ${yellowTone.border}` }}
                      >
                        Partial ({receiptCount})
                      </span>
                    ) : (
                      <span
                        className="text-[11px] px-2 py-0.5 rounded-full font-semibold uppercase tracking-wide"
                        style={{ background: neutralTone.bg, color: neutralTone.text, border: `1px solid ${neutralTone.border}` }}
                      >
                        Draft
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenReceive(p.purchase_id)}
                        className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        style={{
                          background: greenTone.bg,
                          color: greenTone.text,
                          border: `1px solid ${greenTone.border}`,
                          borderRadius: '6px',
                        }}
                      >
                        <FontAwesomeIcon icon={faBoxOpen} className="text-[11px]" />
                        <span>Terima Barang</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintPO(p)}
                        className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        style={{
                          background: theme.subtleBg,
                          color: theme.textPrimary,
                          border: `1px solid ${theme.border}`,
                          borderRadius: '6px',
                        }}
                      >
                        <FontAwesomeIcon icon={faPrint} className="text-[11px]" />
                        <span>Cetak PO</span>
                      </button>
                      {hasVoidPermission && (
                        <button
                          type="button"
                          disabled={hasPartialReceipts}
                          onClick={() => onRequestDelete(p)}
                          title={
                            hasPartialReceipts
                              ? 'Draft dengan riwayat penerimaan sebagian tidak dapat dihapus'
                              : 'Hapus pesanan draft'
                          }
                          className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1.5"
                          style={{
                            background: redTone.bg,
                            color: redTone.text,
                            border: `1px solid ${redTone.border}`,
                            borderRadius: '6px',
                            opacity: hasPartialReceipts ? 0.45 : 1,
                            cursor: hasPartialReceipts ? 'not-allowed' : 'pointer',
                          }}
                        >
                          <FontAwesomeIcon icon={faTrash} className="text-[10px]" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
            {paginatedRows.length === 0 && (
              <tr>
                <td colSpan={8} className="py-10 text-center" style={{ color: theme.textSecondary }}>
                  <FontAwesomeIcon icon={faCheckCircle} className="text-lg mb-2 block mx-auto" />
                  <span>
                    {searchQuery.trim()
                      ? 'Tidak ada order pending yang sesuai pencarian.'
                      : 'Tidak ada order pending.'}
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filteredPending.length > PAGE_SIZE && (
        <div className="flex items-center justify-between pt-2 text-xs" style={{ color: theme.textSecondary }}>
          <span>
            Menampilkan {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredPending.length)} dari {filteredPending.length} order
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="px-2.5 py-1 rounded border cursor-pointer disabled:opacity-40"
              style={{ borderColor: theme.border, color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={faChevronLeft} className="text-[10px]" />
            </button>
            <span className="px-2 font-mono">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="px-2.5 py-1 rounded border cursor-pointer disabled:opacity-40"
              style={{ borderColor: theme.border, color: theme.textPrimary }}
            >
              <FontAwesomeIcon icon={faChevronRight} className="text-[10px]" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
