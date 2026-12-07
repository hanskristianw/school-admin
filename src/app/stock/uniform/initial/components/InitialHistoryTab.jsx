'use client'

import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faGlobe,
  faHistory,
  faPen,
  faRotateRight,
  faSearch,
  faShoppingCart,
  faSpinner,
  faTimes,
} from '@fortawesome/free-solid-svg-icons'
import { getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

const TXN_TYPES = [
  { value: 'all', label: 'Semua Tipe' },
  { value: 'init', label: 'init (Saldo Awal)' },
  { value: 'purchase', label: 'purchase (Pembelian)' },
  { value: 'sale', label: 'sale (Penjualan)' },
  { value: 'adjust', label: 'adjust (Penyesuaian)' },
  { value: 'void', label: 'void (Pembatalan)' },
]

export default function InitialHistoryTab({
  theme,
  isDark,
  loadingHistory,
  onRefresh,
  filterSupplier,
  setFilterSupplier,
  filterUniform,
  setFilterUniform,
  filterSize,
  setFilterSize,
  filterTxnType,
  setFilterTxnType,
  historySearch,
  setHistorySearch,
  uniqueSuppliers,
  hasNoSupplier,
  uniqueUniforms,
  uniqueSizes,
  filteredHistory,
  paginatedHistory,
  historyMetrics,
  safePage,
  totalPages,
  setCurrentPage,
  onOpenAdjust,
  getSupplierLabel,
}) {
  const redTone = getToneStyle('red', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)

  const inputStyle = {
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    padding: '7px 10px',
    fontSize: '12px',
    width: '100%',
    outline: 'none',
  }

  const maxButtons = 5
  const startPage = Math.max(1, Math.min(safePage - 2, totalPages - maxButtons + 1))
  const pageCount = Math.min(maxButtons, totalPages)

  return (
    <div className="space-y-4">
      {/* History Filter Bar */}
      <div
        className="p-4 border space-y-3"
        style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
              Supplier
            </label>
            <select
              value={filterSupplier}
              onChange={e => setFilterSupplier(e.target.value)}
              style={inputStyle}
            >
              <option value="all">Semua Supplier</option>
              {hasNoSupplier && <option value="null">Stock Awal (Tanpa Supplier)</option>}
              {uniqueSuppliers.map(s => (
                <option key={s.supplier_id} value={s.supplier_id}>
                  {getSupplierLabel(s)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
              Seragam
            </label>
            <select
              value={filterUniform}
              onChange={e => setFilterUniform(e.target.value)}
              style={inputStyle}
            >
              <option value="all">Semua Seragam</option>
              {uniqueUniforms.map(u => (
                <option key={u.uniform_id} value={u.uniform_id}>
                  {u.uniform_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
              Ukuran
            </label>
            <select
              value={filterSize}
              onChange={e => setFilterSize(e.target.value)}
              style={inputStyle}
            >
              <option value="all">Semua Ukuran</option>
              {uniqueSizes.map(s => (
                <option key={s.size_id} value={s.size_id}>
                  {s.size_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
              Tipe Mutasi
            </label>
            <select
              value={filterTxnType}
              onChange={e => setFilterTxnType(e.target.value)}
              style={inputStyle}
            >
              {TXN_TYPES.map(t => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="relative flex-1">
            <FontAwesomeIcon
              icon={faSearch}
              className="text-xs absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: theme.textSecondary }}
            />
            <input
              type="text"
              value={historySearch}
              onChange={e => setHistorySearch(e.target.value)}
              placeholder="Cari nama seragam, catatan, pembeli, atau supplier..."
              style={{ ...inputStyle, paddingLeft: '30px', paddingRight: '28px' }}
            />
            {historySearch && (
              <button
                type="button"
                onClick={() => setHistorySearch('')}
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
            className="px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shrink-0"
            style={{
              background: theme.textPrimary,
              color: theme.cardBg,
              borderRadius: '6px',
              border: 'none',
              opacity: loadingHistory ? 0.6 : 1,
            }}
          >
            <FontAwesomeIcon icon={loadingHistory ? faSpinner : faRotateRight} spin={loadingHistory} className="text-xs" />
            <span>{loadingHistory ? 'Memuat...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Metrics Mini Bar */}
      <div
        className="flex items-center gap-4 text-xs font-mono px-4 py-3 border flex-wrap"
        style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}
      >
        <span style={{ color: theme.textSecondary }}>Metrik Filter:</span>
        <span className="font-semibold" style={{ color: theme.textPrimary }}>
          Total Transaksi: {filteredHistory.length}
        </span>
        <span style={{ color: theme.border }}>|</span>
        <span className="font-semibold" style={{ color: greenTone.text }}>
          Masuk (+): +{historyMetrics.qtyIn}
        </span>
        <span style={{ color: theme.border }}>|</span>
        <span className="font-semibold" style={{ color: redTone.text }}>
          Keluar (-): -{historyMetrics.qtyOut}
        </span>
        <span style={{ color: theme.border }}>|</span>
        <span className="font-semibold" style={{ color: blueTone.text }}>
          Net Saldo: {historyMetrics.netQty > 0 ? `+${historyMetrics.netQty}` : historyMetrics.netQty}
        </span>
      </div>

      {/* History Table */}
      <div
        style={{
          background: theme.cardBg,
          border: `1px solid ${theme.border}`,
          borderRadius: '8px',
          overflow: 'hidden',
        }}
      >
        {loadingHistory ? (
          <div className="py-12 text-center text-xs space-y-2" style={{ color: theme.textSecondary }}>
            <FontAwesomeIcon icon={faSpinner} spin className="text-lg block mx-auto" />
            <div>Memuat riwayat transaksi...</div>
          </div>
        ) : paginatedHistory.length === 0 ? (
          <div
            className="py-12 px-5 text-center text-xs space-y-2"
            style={{ background: theme.cardBgAlt, color: theme.textSecondary }}
          >
            <FontAwesomeIcon icon={faHistory} className="text-xl block mx-auto" />
            <p style={{ margin: 0 }}>Belum ada data riwayat mutasi yang sesuai filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr
                  style={{
                    background: theme.cardBgAlt,
                    borderBottom: `1px solid ${theme.border}`,
                    color: theme.textSecondary,
                  }}
                >
                  <th className="text-left px-3.5 py-3 font-semibold">Waktu Transaksi</th>
                  <th className="text-left px-3.5 py-3 font-semibold">Seragam</th>
                  <th className="text-left px-3.5 py-3 font-semibold">Ukuran</th>
                  <th className="text-center px-3.5 py-3 font-semibold">Mutasi</th>
                  <th className="text-center px-3.5 py-3 font-semibold">Tipe</th>
                  <th className="text-left px-3.5 py-3 font-semibold">Supplier / Asal</th>
                  <th className="text-left px-3.5 py-3 font-semibold">Catatan / Pembeli</th>
                  <th className="text-right px-3.5 py-3 font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {paginatedHistory.map((row, hIdx) => (
                  <tr
                    key={row.txn_id}
                    style={{
                      borderBottom: hIdx !== paginatedHistory.length - 1 ? `1px solid ${theme.border}` : 'none',
                    }}
                  >
                    <td className="px-3.5 py-3 font-mono text-[11px] whitespace-nowrap" style={{ color: theme.textSecondary }}>
                      {new Date(row.created_at).toLocaleDateString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>

                    <td className="px-3.5 py-3 font-semibold" style={{ color: theme.textPrimary }}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{row.uniform?.uniform_name || '-'}</span>
                        {row.uniform?.is_universal && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full font-medium inline-flex items-center gap-1"
                            style={{ background: blueTone.bg, color: blueTone.text, border: `1px solid ${blueTone.border}` }}
                          >
                            <FontAwesomeIcon icon={faGlobe} className="text-[9px]" />
                            Universal
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-3.5 py-3">
                      <span
                        className="px-2 py-0.5 rounded font-mono text-[11px] font-semibold"
                        style={{ background: blueTone.bg, color: blueTone.text, border: `1px solid ${blueTone.border}` }}
                      >
                        {row.size?.size_name || '-'}
                      </span>
                    </td>

                    <td className="px-3.5 py-3 text-center font-mono font-bold">
                      <span style={{ color: row.qty_delta >= 0 ? greenTone.text : redTone.text }}>
                        {row.qty_delta >= 0 ? `+${row.qty_delta}` : row.qty_delta}
                      </span>
                    </td>

                    <td className="px-3.5 py-3 text-center">
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] uppercase font-mono font-semibold"
                        style={{
                          background: neutralTone.bg,
                          color: neutralTone.text,
                          border: `1px solid ${neutralTone.border}`,
                        }}
                      >
                        {row.txn_type}
                      </span>
                    </td>

                    <td className="px-3.5 py-3 font-mono text-[11px]" style={{ color: theme.textSecondary }}>
                      {row.supplier ? (
                        <span>{getSupplierLabel(row.supplier)}</span>
                      ) : (
                        <span className="italic">Stock Awal</span>
                      )}
                    </td>

                    <td className="px-3.5 py-3" style={{ color: theme.textSecondary }}>
                      <div>{row.notes || '-'}</div>
                      {row.buyer_name && (
                        <div className="font-semibold flex items-center gap-1 mt-0.5" style={{ color: blueTone.text }}>
                          <FontAwesomeIcon icon={faShoppingCart} className="text-[10px]" />
                          <span>Terjual ke: {row.buyer_name}</span>
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-3 text-right">
                      {row.txn_type === 'init' && (
                        <button
                          type="button"
                          onClick={() => onOpenAdjust(row)}
                          className="px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          style={{
                            background: yellowTone.bg,
                            border: `1px solid ${yellowTone.border}`,
                            color: yellowTone.text,
                            borderRadius: '6px',
                          }}
                        >
                          <FontAwesomeIcon icon={faPen} className="text-[10px]" />
                          <span>Koreksi</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Deterministic Pagination Controls */}
        {totalPages > 1 && (
          <div
            className="p-3 border-t flex items-center justify-between gap-3 flex-wrap text-xs"
            style={{ borderColor: theme.border, background: theme.cardBg }}
          >
            <span className="font-mono" style={{ color: theme.textSecondary }}>
              Halaman <strong>{safePage}</strong> dari <strong>{totalPages}</strong> ({filteredHistory.length} transaksi)
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                className="px-2.5 py-1 font-mono rounded border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary }}
              >
                Sebelumnya
              </button>

              {Array.from({ length: pageCount }, (_, i) => {
                const pageNum = startPage + i
                const isCurrent = safePage === pageNum
                return (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => setCurrentPage(pageNum)}
                    className="px-2.5 py-1 font-mono rounded border cursor-pointer font-semibold"
                    style={{
                      background: isCurrent ? theme.textPrimary : theme.inputBg,
                      borderColor: isCurrent ? theme.textPrimary : theme.border,
                      color: isCurrent ? theme.cardBg : theme.textSecondary,
                    }}
                  >
                    {pageNum}
                  </button>
                )
              })}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 font-mono rounded border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: theme.inputBg, borderColor: theme.border, color: theme.textPrimary }}
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
