'use client'

import { useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faSearch, faTimes, faSync, faFileLines, faPrint, faBan,
  faChevronLeft, faChevronRight, faClipboardList
} from '@fortawesome/free-solid-svg-icons'
import { getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

const PAGE_SIZE = 25

export default function PurchaseHistoryTab({
  theme,
  isDark,
  purchases,
  loadingHistory,
  hasVoidPermission,
  onRefresh,
  onOpenHistory,
  onPrintPO,
  onOpenVoid,
}) {
  const [statusFilter, setStatusFilter] = useState('completed') // 'completed' | 'voided' | 'all'
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [statusFilter, searchQuery])

  const counts = useMemo(() => {
    let completedCount = 0
    let voidedCount = 0
    for (const p of purchases) {
      if (p.is_voided) voidedCount += 1
      else completedCount += 1
    }
    return { completedCount, voidedCount, allCount: purchases.length }
  }, [purchases])

  const filteredPurchases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return purchases.filter(p => {
      if (statusFilter === 'completed' && p.is_voided) return false
      if (statusFilter === 'voided' && !p.is_voided) return false
      if (!q) return true
      const matchId = String(p.purchase_id || '').includes(q)
      const matchPo = p.po_number?.toLowerCase().includes(q)
      const matchSupplier = p.supplier?.supplier_name?.toLowerCase().includes(q)
      const matchInvoice = p.invoice_no?.toLowerCase().includes(q)
      const matchVoidReason = p.void_reason?.toLowerCase().includes(q)
      const matchUnit = (p.items || []).some(i => i.unit?.unit_name?.toLowerCase().includes(q))
      return matchId || matchPo || matchSupplier || matchInvoice || matchVoidReason || matchUnit
    })
  }, [purchases, statusFilter, searchQuery])

  const totalPages = Math.max(1, Math.ceil(filteredPurchases.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredPurchases.slice(start, start + PAGE_SIZE)
  }, [filteredPurchases, safePage])

  const greenTone = getToneStyle('green', theme, isDark)
  const redTone = getToneStyle('red', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)

  const filterButtons = [
    { id: 'completed', label: `Selesai (${counts.completedCount})` },
    { id: 'voided', label: `Dibatalkan / Void (${counts.voidedCount})` },
    { id: 'all', label: `Semua (${counts.allCount})` },
  ]

  return (
    <div
      className="p-4 sm:p-5 space-y-4"
      style={{
        background: theme.cardBg,
        border: `1px solid ${theme.border}`,
        borderRadius: '8px',
      }}
    >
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
              placeholder="Cari No. PO, supplier, unit, alasan void..."
              style={{
                background: theme.inputBg,
                border: `1px solid ${theme.border}`,
                color: theme.textPrimary,
                borderRadius: '6px',
                padding: '6px 28px 6px 30px',
                fontSize: '12px',
                width: '250px',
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
            disabled={loadingHistory}
            className="px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              background: theme.subtleBg,
              color: theme.textPrimary,
              border: `1px solid ${theme.border}`,
              borderRadius: '6px',
              opacity: loadingHistory ? 0.6 : 1,
            }}
          >
            <FontAwesomeIcon icon={faSync} spin={loadingHistory} className="text-[11px]" />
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
                    {p.is_voided ? (
                      <div>
                        <span
                          className="text-[11px] px-2 py-0.5 rounded-full font-semibold uppercase tracking-wide inline-block"
                          style={{ background: redTone.bg, color: redTone.text, border: `1px solid ${redTone.border}` }}
                        >
                          Dibatalkan
                        </span>
                        {p.void_reason && (
                          <p className="text-[11px] mt-1 max-w-[180px] truncate" title={p.void_reason} style={{ color: theme.textSecondary }}>
                            {p.void_reason}
                          </p>
                        )}
                      </div>
                    ) : (
                      <span
                        className="text-[11px] px-2 py-0.5 rounded-full font-semibold uppercase tracking-wide"
                        style={{ background: greenTone.bg, color: greenTone.text, border: `1px solid ${greenTone.border}` }}
                      >
                        Selesai
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenHistory(p.purchase_id)}
                        className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        style={{
                          background: blueTone.bg,
                          color: blueTone.text,
                          border: `1px solid ${blueTone.border}`,
                          borderRadius: '6px',
                        }}
                      >
                        <FontAwesomeIcon icon={faFileLines} className="text-[11px]" />
                        <span>Lihat Detail</span>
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
                      {hasVoidPermission && !p.is_voided && (
                        <button
                          type="button"
                          onClick={() => onOpenVoid(p)}
                          title="Batalkan pesanan (stok akan dikembalikan)"
                          className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          style={{
                            background: redTone.bg,
                            color: redTone.text,
                            border: `1px solid ${redTone.border}`,
                            borderRadius: '6px',
                          }}
                        >
                          <FontAwesomeIcon icon={faBan} className="text-[11px]" />
                          <span>Batalkan</span>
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
                  <FontAwesomeIcon icon={faClipboardList} className="text-lg mb-2 block mx-auto" />
                  <span>
                    {searchQuery.trim()
                      ? 'Tidak ada transaksi yang sesuai pencarian.'
                      : 'Belum ada transaksi.'}
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filteredPurchases.length > PAGE_SIZE && (
        <div className="flex items-center justify-between pt-2 text-xs" style={{ color: theme.textSecondary }}>
          <span>
            Menampilkan {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredPurchases.length)} dari {filteredPurchases.length} transaksi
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
