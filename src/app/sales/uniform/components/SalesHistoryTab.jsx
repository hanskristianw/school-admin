'use client'

import { useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faSearch, faTimes, faSync, faCheck, faPrint, faFileLines,
  faBoxOpen, faPenToSquare, faBan, faPaperclip, faUpload,
  faCalendarCheck, faStickyNote, faChevronLeft, faChevronRight, faReceipt
} from '@fortawesome/free-solid-svg-icons'
import { formatCurrency } from '@/lib/utils'
import { getToneStyle, PAYMENT_METHOD_LABELS } from '../lib/uniformSalesHelpers'

const PAGE_SIZE = 25

export default function SalesHistoryTab({
  theme,
  isDark,
  salesHistory,
  loadingHistory,
  saving,
  hasVoidPermission,
  onRefresh,
  onMarkPaidClick,
  onPrintKwitansi,
  onPrintDetail,
  onOpenPickup,
  onOpenEditPickup,
  onOpenEditReceipt,
  onOpenNote,
  onOpenVoid,
}) {
  const [historyFilter, setHistoryFilter] = useState('all')
  const [historySearch, setHistorySearch] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [historyFilter, historySearch])

  const filteredHistory = useMemo(() => {
    const query = historySearch.trim().toLowerCase()
    return salesHistory.filter((s) => {
      if (historyFilter === 'voided' && !s.is_voided) return false
      if (
        historyFilter !== 'all' &&
        historyFilter !== 'voided' &&
        (s.status !== historyFilter || s.is_voided)
      ) {
        return false
      }

      if (query) {
        const matchName = s.user_name?.toLowerCase().includes(query)
        const matchId = s.sale_id?.toString().includes(query)
        const matchUnit = s.unit_name?.toLowerCase().includes(query)
        const matchStaff = s.processed_by_name?.toLowerCase().includes(query)
        if (!matchName && !matchId && !matchUnit && !matchStaff) return false
      }

      return true
    })
  }, [salesHistory, historyFilter, historySearch])

  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paginatedSales = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredHistory.slice(start, start + PAGE_SIZE)
  }, [filteredHistory, safePage])

  const redTone = getToneStyle('red', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)

  const filterButtons = [
    { id: 'all', label: 'Semua' },
    { id: 'pending', label: 'Pending' },
    { id: 'paid', label: 'Lunas' },
    { id: 'voided', label: 'Dibatalkan (Void)' },
  ]

  const actionBtnBase = {
    borderRadius: '6px',
    fontSize: '12px',
    fontWeight: 500,
    padding: '6px 11px',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
  }

  return (
    <div className="space-y-4">
      {/* Search & Filter Card */}
      <div
        className="border space-y-4"
        style={{
          background: theme.cardBg,
          borderColor: theme.border,
          borderRadius: '8px',
          padding: '16px 20px',
        }}
      >
        {/* Search Input */}
        <div>
          <div className="relative flex items-center">
            <FontAwesomeIcon
              icon={faSearch}
              className="absolute left-3 text-xs pointer-events-none"
              style={{ color: theme.textSecondary }}
            />
            <input
              type="text"
              placeholder="Cari nama siswa, ID transaksi, unit, atau nama staff..."
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              style={{
                width: '100%',
                background: theme.inputBg,
                border: `1px solid ${theme.border}`,
                color: theme.textPrimary,
                borderRadius: '6px',
                fontSize: '13px',
                padding: '8px 34px 8px 32px',
                outline: 'none',
              }}
            />
            {historySearch && (
              <button
                type="button"
                onClick={() => setHistorySearch('')}
                className="absolute right-3 text-xs cursor-pointer hover:opacity-75"
                style={{ color: theme.textSecondary }}
                title="Bersihkan pencarian"
              >
                <FontAwesomeIcon icon={faTimes} />
              </button>
            )}
          </div>
          {historySearch && (
            <p className="text-[11px] mt-1.5" style={{ color: theme.textSecondary }}>
              Menampilkan {filteredHistory.length} hasil untuk &quot;{historySearch}&quot;
            </p>
          )}
        </div>

        {/* Filter Chips & Refresh */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t"
          style={{ borderColor: theme.border }}
        >
          <div className="flex flex-wrap gap-2">
            {filterButtons.map((btn) => {
              const active = historyFilter === btn.id
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setHistoryFilter(btn.id)}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer"
                  style={{
                    background: active ? theme.textPrimary : theme.cardBg,
                    color: active ? theme.cardBg : theme.textSecondary,
                    borderColor: active ? theme.textPrimary : theme.border,
                  }}
                >
                  {btn.label}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loadingHistory}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border transition-opacity hover:opacity-80 disabled:opacity-50 cursor-pointer"
            style={{
              background: theme.cardBg,
              color: theme.textPrimary,
              borderColor: theme.border,
            }}
          >
            <FontAwesomeIcon icon={faSync} spin={loadingHistory} className="text-[11px]" />
            <span>{loadingHistory ? 'Memuat...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Summary Count + Top Pagination Info */}
      {!loadingHistory && filteredHistory.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs">
          <div style={{ color: theme.textSecondary }}>
            Menampilkan{' '}
            <span className="font-semibold" style={{ color: theme.textPrimary }}>
              {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredHistory.length)}
            </span>{' '}
            dari{' '}
            <span className="font-semibold" style={{ color: theme.textPrimary }}>
              {filteredHistory.length}
            </span>{' '}
            transaksi
          </div>
          {totalPages > 1 && (
            <div className="text-[11px] font-mono" style={{ color: theme.textSecondary }}>
              Halaman {safePage} / {totalPages}
            </div>
          )}
        </div>
      )}

      {/* History List */}
      {loadingHistory ? (
        <div
          className="border text-center text-xs"
          style={{
            background: theme.cardBg,
            borderColor: theme.border,
            borderRadius: '8px',
            padding: '48px 24px',
            color: theme.textSecondary,
          }}
        >
          <FontAwesomeIcon icon={faSync} spin className="text-lg mb-2.5 block mx-auto" />
          Memuat riwayat penjualan...
        </div>
      ) : paginatedSales.length === 0 ? (
        <div
          className="border text-center space-y-1.5"
          style={{
            background: theme.cardBg,
            borderColor: theme.border,
            borderRadius: '8px',
            padding: '48px 24px',
          }}
        >
          <FontAwesomeIcon
            icon={faReceipt}
            className="text-2xl mb-2 block mx-auto"
            style={{ color: theme.textSecondary }}
          />
          <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
            Tidak ada data penjualan
          </p>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            Ubah filter status atau kata kunci pencarian untuk melihat transaksi lainnya.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {paginatedSales.map((sale) => {
            const payLabel =
              PAYMENT_METHOD_LABELS[sale.payment_method] || sale.payment_method || '-'
            const statusTone = sale.is_voided
              ? neutralTone
              : sale.status === 'paid'
              ? greenTone
              : sale.status === 'pending'
              ? yellowTone
              : redTone

            const statusLabel = sale.is_voided
              ? 'VOID'
              : sale.status === 'paid'
              ? 'Lunas'
              : sale.status === 'pending'
              ? 'Pending'
              : 'Batal'

            return (
              <div
                key={sale.sale_id}
                className="border transition-colors"
                style={{
                  background: theme.cardBg,
                  borderColor: theme.border,
                  borderRadius: '8px',
                  padding: '16px 18px',
                }}
              >
                <div className="flex flex-col sm:flex-row items-start gap-4">
                  {/* Student Avatar */}
                  <div className="flex-shrink-0">
                    {sale.user_photo ? (
                      <img
                        src={sale.user_photo}
                        alt={sale.user_name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover"
                        style={{ border: `1px solid ${theme.border}` }}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none'
                          if (e.currentTarget.nextSibling) {
                            e.currentTarget.nextSibling.style.display = 'flex'
                          }
                        }}
                      />
                    ) : null}
                    <div
                      className="w-12 h-12 rounded-full items-center justify-center text-sm font-semibold"
                      style={{
                        display: sale.user_photo ? 'none' : 'flex',
                        background: theme.subtleBg,
                        color: theme.textPrimary,
                        border: `1px solid ${theme.border}`,
                      }}
                    >
                      {sale.user_name?.charAt(0) || '?'}
                    </div>
                  </div>

                  {/* Sale Content */}
                  <div className="flex-1 min-w-0 w-full">
                    {/* Top Row: Student Name + Status Pills */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-sm" style={{ color: theme.textPrimary }}>
                          {sale.user_name}
                        </h3>
                        <div
                          className="flex flex-wrap items-center gap-2 mt-1 text-xs"
                          style={{ color: theme.textSecondary }}
                        >
                          <span className="font-mono">#{sale.sale_id}</span>
                          <span>•</span>
                          <span>
                            {new Date(sale.sale_date).toLocaleDateString('id-ID', {
                              timeZone: 'Asia/Jakarta',
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <span>•</span>
                          <span>{sale.unit_name}</span>
                        </div>
                        {sale.processed_by_name && (
                          <div className="mt-1 text-xs" style={{ color: theme.textSecondary }}>
                            Staff:{' '}
                            <span className="font-medium" style={{ color: theme.textPrimary }}>
                              {sale.processed_by_name}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <div className="flex items-center gap-1.5">
                          {sale.payment_method === 'free' && (
                            <span
                              className="rounded-full text-[10px] font-semibold uppercase tracking-wide px-2.5 py-0.5 border"
                              style={{
                                background: greenTone.bg,
                                color: greenTone.text,
                                borderColor: greenTone.border,
                              }}
                            >
                              Free
                            </span>
                          )}
                          <span
                            className="rounded-full text-[10px] font-semibold uppercase tracking-wide px-2.5 py-0.5 border"
                            style={{
                              background: statusTone.bg,
                              color: statusTone.text,
                              borderColor: statusTone.border,
                            }}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        {sale.is_voided && sale.voided_at && (
                          <span className="text-[11px]" style={{ color: theme.textSecondary }}>
                            Void:{' '}
                            {new Date(sale.voided_at).toLocaleDateString('id-ID', {
                              timeZone: 'Asia/Jakarta',
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Metadata & Total */}
                    <div
                      className="mt-3 pt-3 border-t flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                      style={{ borderColor: theme.border }}
                    >
                      <div className="text-xs space-y-1.5" style={{ color: theme.textSecondary }}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium" style={{ color: theme.textPrimary }}>
                            {sale.item_count} item
                          </span>
                          <span>•</span>
                          <span>{payLabel}</span>

                          {sale.payment_method === 'transfer' && sale.receipt_url && (
                            <>
                              <span>•</span>
                              <a
                                href={sale.receipt_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium hover:underline"
                                style={{ color: blueTone.text }}
                              >
                                <FontAwesomeIcon icon={faPaperclip} className="text-[10px]" />
                                <span>Bukti Transfer</span>
                              </a>
                              {!sale.is_voided && (
                                <button
                                  type="button"
                                  onClick={() => onOpenEditReceipt(sale)}
                                  className="inline-flex items-center gap-1 text-[11px] hover:underline cursor-pointer"
                                  style={{ color: theme.textSecondary }}
                                  title="Edit bukti transfer"
                                >
                                  <FontAwesomeIcon icon={faPenToSquare} />
                                  <span>Edit</span>
                                </button>
                              )}
                            </>
                          )}

                          {sale.payment_method === 'transfer' &&
                            !sale.receipt_url &&
                            !sale.is_voided && (
                              <>
                                <span>•</span>
                                <button
                                  type="button"
                                  onClick={() => onOpenEditReceipt(sale)}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline cursor-pointer"
                                  style={{ color: yellowTone.text }}
                                >
                                  <FontAwesomeIcon icon={faUpload} className="text-[10px]" />
                                  <span>Upload Bukti</span>
                                </button>
                              </>
                            )}
                        </div>

                        {sale.note && (
                          <div
                            className="inline-flex items-start gap-1.5 px-2.5 py-1 border rounded-md text-xs"
                            style={{
                              background: yellowTone.bg,
                              borderColor: yellowTone.border,
                              color: yellowTone.text,
                            }}
                          >
                            <FontAwesomeIcon icon={faStickyNote} className="mt-0.5 text-[10px]" />
                            <span>{sale.note}</span>
                          </div>
                        )}

                        {sale.pickup_date && (
                          <div
                            className="inline-flex items-center gap-2 px-2.5 py-1 border rounded-md text-xs ml-0 mr-2"
                            style={{
                              background: greenTone.bg,
                              borderColor: greenTone.border,
                              color: greenTone.text,
                            }}
                          >
                            <FontAwesomeIcon icon={faCalendarCheck} className="text-[10px]" />
                            <span>
                              Diambil:{' '}
                              {new Date(`${sale.pickup_date}T00:00:00+07:00`).toLocaleDateString(
                                'id-ID',
                                {
                                  timeZone: 'Asia/Jakarta',
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                }
                              )}
                            </span>
                            {!sale.is_voided && (
                              <button
                                type="button"
                                onClick={() => onOpenEditPickup(sale)}
                                className="ml-1 hover:underline cursor-pointer"
                                title="Edit tanggal pengambilan"
                              >
                                <FontAwesomeIcon icon={faPenToSquare} className="text-[10px]" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Total & Action Buttons */}
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="sm:text-right mr-1">
                          <div className="text-[11px]" style={{ color: theme.textSecondary }}>
                            Total
                          </div>
                          <div
                            className="text-base font-mono font-semibold"
                            style={{ color: theme.textPrimary }}
                          >
                            {formatCurrency(sale.total_amount)}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {sale.status === 'pending' && !sale.is_voided && (
                            <button
                              type="button"
                              onClick={() => onMarkPaidClick(sale)}
                              disabled={saving}
                              className="transition-opacity hover:opacity-90 disabled:opacity-50"
                              style={{
                                ...actionBtnBase,
                                background: theme.textPrimary,
                                color: theme.cardBg,
                                border: `1px solid ${theme.textPrimary}`,
                              }}
                            >
                              <FontAwesomeIcon icon={faCheck} className="text-[10px]" />
                              <span>Tandai Lunas</span>
                            </button>
                          )}

                          {sale.status === 'paid' && !sale.is_voided && (
                            <button
                              type="button"
                              onClick={() => onPrintKwitansi(sale)}
                              className="transition-opacity hover:opacity-85"
                              style={{
                                ...actionBtnBase,
                                background: greenTone.bg,
                                color: greenTone.text,
                                border: `1px solid ${greenTone.border}`,
                              }}
                            >
                              <FontAwesomeIcon icon={faPrint} className="text-[10px]" />
                              <span>Cetak Kwitansi</span>
                            </button>
                          )}

                          {!sale.is_voided &&
                            (sale.status === 'pending' || sale.status === 'paid') && (
                              <button
                                type="button"
                                onClick={() => onPrintDetail(sale)}
                                className="transition-opacity hover:opacity-85"
                                style={{
                                  ...actionBtnBase,
                                  background: theme.cardBg,
                                  color: theme.textPrimary,
                                  border: `1px solid ${theme.border}`,
                                }}
                              >
                                <FontAwesomeIcon icon={faFileLines} className="text-[10px]" />
                                <span>Cetak Detail</span>
                              </button>
                            )}

                          {sale.status === 'paid' && !sale.is_voided && !sale.pickup_date && (
                            <button
                              type="button"
                              onClick={() => onOpenPickup(sale)}
                              className="transition-opacity hover:opacity-85"
                              style={{
                                ...actionBtnBase,
                                background: blueTone.bg,
                                color: blueTone.text,
                                border: `1px solid ${blueTone.border}`,
                              }}
                            >
                              <FontAwesomeIcon icon={faBoxOpen} className="text-[10px]" />
                              <span>Tandai Diambil</span>
                            </button>
                          )}

                          {sale.is_voided && (
                            <button
                              type="button"
                              onClick={() => onPrintKwitansi(sale)}
                              className="transition-opacity hover:opacity-85"
                              style={{
                                ...actionBtnBase,
                                background: theme.subtleBg,
                                color: theme.textSecondary,
                                border: `1px solid ${theme.border}`,
                              }}
                            >
                              <FontAwesomeIcon icon={faPrint} className="text-[10px]" />
                              <span>Kwitansi (VOID)</span>
                            </button>
                          )}

                          {!sale.is_voided && (
                            <button
                              type="button"
                              onClick={() => onOpenNote(sale)}
                              className="transition-opacity hover:opacity-85"
                              style={{
                                ...actionBtnBase,
                                background: yellowTone.bg,
                                color: yellowTone.text,
                                border: `1px solid ${yellowTone.border}`,
                              }}
                            >
                              <FontAwesomeIcon icon={faPenToSquare} className="text-[10px]" />
                              <span>{sale.note ? 'Edit Catatan' : 'Catatan'}</span>
                            </button>
                          )}

                          {!sale.is_voided &&
                            (sale.status === 'pending' || sale.status === 'paid') &&
                            (hasVoidPermission ? (
                              <button
                                type="button"
                                onClick={() => onOpenVoid(sale)}
                                className="transition-opacity hover:opacity-85"
                                style={{
                                  ...actionBtnBase,
                                  background: redTone.bg,
                                  color: redTone.text,
                                  border: `1px solid ${redTone.border}`,
                                }}
                              >
                                <FontAwesomeIcon icon={faBan} className="text-[10px]" />
                                <span>Batalkan</span>
                              </button>
                            ) : (
                              <span
                                className="text-[11px] italic px-2 py-1.5"
                                style={{ color: theme.textSecondary }}
                                title="Anda tidak memiliki izin untuk membatalkan penjualan"
                              >
                                Tidak ada akses void
                              </span>
                            ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Bottom Pagination Controls */}
      {totalPages > 1 && (
        <div
          className="flex items-center justify-between pt-2 border-t text-xs"
          style={{ borderColor: theme.border }}
        >
          <span style={{ color: theme.textSecondary }}>
            Halaman {safePage} dari {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border font-medium disabled:opacity-40 cursor-pointer"
              style={{
                background: theme.cardBg,
                borderColor: theme.border,
                color: theme.textPrimary,
              }}
            >
              <FontAwesomeIcon icon={faChevronLeft} className="text-[10px]" />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border font-medium disabled:opacity-40 cursor-pointer"
              style={{
                background: theme.cardBg,
                borderColor: theme.border,
                color: theme.textPrimary,
              }}
            >
              <span>Berikutnya</span>
              <FontAwesomeIcon icon={faChevronRight} className="text-[10px]" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
