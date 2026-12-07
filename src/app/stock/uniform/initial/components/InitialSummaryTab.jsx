'use client'

import { Fragment } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faBoxes,
  faChevronDown,
  faChevronUp,
  faExclamationTriangle,
  faGlobe,
  faRotateRight,
  faSearch,
  faSpinner,
  faTimes,
  faTshirt,
} from '@fortawesome/free-solid-svg-icons'
import { getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

export default function InitialSummaryTab({
  theme,
  isDark,
  suppliers,
  summarySupplierFilter,
  setSummarySupplierFilter,
  searchQuery,
  setSearchQuery,
  loadingSummary,
  onRefresh,
  groupedUniforms,
  filteredSummaryData,
  totalSummaryStock,
  expandedUniforms,
  onToggleExpand,
  sortSizesHelper,
  getSupplierLabel,
}) {
  const redTone = getToneStyle('red', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)

  const inputStyle = {
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    padding: '7px 10px',
    fontSize: '12px',
    outline: 'none',
  }

  return (
    <div className="space-y-4">
      {/* Filter Control Bar */}
      <div
        className="p-4 border flex flex-col md:flex-row md:items-end justify-between gap-3"
        style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}
      >
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 flex-1">
          <div className="sm:w-64">
            <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
              Filter Supplier / Asal
            </label>
            <select
              value={summarySupplierFilter}
              onChange={e => setSummarySupplierFilter(e.target.value)}
              style={{ ...inputStyle, width: '100%' }}
            >
              <option value="all">Semua Supplier &amp; Stok Awal</option>
              <option value="null">Stok Awal (Tanpa Supplier)</option>
              {suppliers.map(s => (
                <option key={s.supplier_id} value={s.supplier_id}>
                  {getSupplierLabel(s)}{s.is_active === false ? ' (Non-Aktif)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-w-[220px]">
            <label className="text-[11px] font-medium block mb-1" style={{ color: theme.textSecondary }}>
              Cari Seragam, Ukuran, atau Supplier
            </label>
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
                placeholder="Ketik nama seragam, ukuran, atau kode supplier..."
                style={{ ...inputStyle, width: '100%', paddingLeft: '30px', paddingRight: '28px' }}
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
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loadingSummary}
          className="px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shrink-0"
          style={{
            background: theme.textPrimary,
            color: theme.cardBg,
            borderRadius: '6px',
            border: 'none',
            opacity: loadingSummary ? 0.6 : 1,
          }}
        >
          <FontAwesomeIcon icon={loadingSummary ? faSpinner : faRotateRight} spin={loadingSummary} className="text-xs" />
          <span>{loadingSummary ? 'Memuat...' : 'Refresh'}</span>
        </button>
      </div>

      {/* Grouped Accordion Table */}
      <div
        style={{
          background: theme.cardBg,
          border: `1px solid ${theme.border}`,
          borderRadius: '8px',
          overflow: 'hidden',
        }}
      >
        {loadingSummary ? (
          <div className="py-12 text-center text-xs space-y-2" style={{ color: theme.textSecondary }}>
            <FontAwesomeIcon icon={faSpinner} spin className="text-lg block mx-auto" />
            <div>Memuat ringkasan stok...</div>
          </div>
        ) : groupedUniforms.length === 0 ? (
          <div
            className="py-12 px-5 text-center text-xs space-y-2"
            style={{ background: theme.cardBgAlt, color: theme.textSecondary }}
          >
            <FontAwesomeIcon icon={faBoxes} className="text-xl block mx-auto" />
            <p style={{ margin: 0 }}>
              {searchQuery || summarySupplierFilter !== 'all'
                ? 'Tidak ada stok seragam yang cocok dengan kriteria filter.'
                : 'Belum ada data stok seragam di sistem.'}
            </p>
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
                  <th className="text-left px-3.5 py-3 font-semibold">Nama Seragam &amp; Varian</th>
                  <th className="text-left px-3.5 py-3 font-semibold">Daftar Ukuran</th>
                  <th className="text-center px-3.5 py-3 font-semibold">Total Stok</th>
                  <th className="text-left px-3.5 py-3 font-semibold">Supplier / Asal</th>
                  <th className="text-right px-3.5 py-3 font-semibold">Rincian</th>
                </tr>
              </thead>
              <tbody>
                {groupedUniforms.map(group => {
                  const isExpanded = Boolean(expandedUniforms[group.uniform_id])
                  const uniqueSizesInGroup = Array.from(
                    new Set(group.items.map(i => i.size?.size_name).filter(Boolean))
                  ).sort(sortSizesHelper)
                  const sizesList = uniqueSizesInGroup.join(', ')
                  const uniqueSuppliersInGroup = Array.from(
                    new Set(
                      group.items
                        .map(i => (i.supplier ? getSupplierLabel(i.supplier) : 'Stock Awal'))
                        .filter(Boolean)
                    )
                  )
                  const supplierSummaryText =
                    uniqueSuppliersInGroup.length === 1
                      ? uniqueSuppliersInGroup[0]
                      : `${uniqueSuppliersInGroup.length} Supplier`

                  const sortedChildItems = [...group.items].sort((a, b) => {
                    const orderA = a.size?.display_order ?? 9999
                    const orderB = b.size?.display_order ?? 9999
                    if (orderA !== orderB) return orderA - orderB
                    const sizeCmp = sortSizesHelper(a.size?.size_name, b.size?.size_name)
                    if (sizeCmp !== 0) return sizeCmp
                    const supA = a.supplier ? getSupplierLabel(a.supplier) : 'Stock Awal'
                    const supB = b.supplier ? getSupplierLabel(b.supplier) : 'Stock Awal'
                    return supA.localeCompare(supB, 'id', { sensitivity: 'base', numeric: true })
                  })

                  const qtyTone = group.total_qty < 0 ? redTone : greenTone

                  return (
                    <Fragment key={`group-${group.uniform_id}`}>
                      <tr
                        onClick={() => onToggleExpand(group.uniform_id)}
                        className="cursor-pointer transition-colors"
                        style={{
                          background: isExpanded ? theme.subtleBg : 'transparent',
                          borderBottom: `1px solid ${theme.border}`,
                        }}
                      >
                        <td className="px-3.5 py-3 font-semibold" style={{ color: theme.textPrimary }}>
                          <div className="flex flex-wrap items-center gap-2">
                            <FontAwesomeIcon
                              icon={isExpanded ? faChevronUp : faChevronDown}
                              className="text-[11px]"
                              style={{ color: theme.textSecondary }}
                            />
                            <FontAwesomeIcon icon={faTshirt} className="text-xs" style={{ color: blueTone.text }} />
                            <span>{group.uniform_name}</span>
                            {group.is_universal && (
                              <span
                                className="text-[10px] px-1.5 py-0.5 rounded-full font-medium inline-flex items-center gap-1"
                                style={{ background: blueTone.bg, color: blueTone.text, border: `1px solid ${blueTone.border}` }}
                              >
                                <FontAwesomeIcon icon={faGlobe} className="text-[9px]" />
                                Universal
                              </span>
                            )}
                            <span
                              className="text-[10px] px-2 py-0.5 rounded-full font-mono"
                              style={{ background: neutralTone.bg, color: neutralTone.text, border: `1px solid ${neutralTone.border}` }}
                            >
                              {group.items.length} varian
                            </span>
                          </div>
                        </td>

                        <td className="px-3.5 py-3 font-mono text-[11px]" style={{ color: theme.textSecondary }}>
                          {sizesList || '-'}
                        </td>

                        <td className="px-3.5 py-3 text-center">
                          <span
                            className="px-2.5 py-0.5 rounded-full font-mono font-semibold text-[11px]"
                            style={{ background: qtyTone.bg, color: qtyTone.text, border: `1px solid ${qtyTone.border}` }}
                          >
                            {group.total_qty} pcs
                          </span>
                        </td>

                        <td className="px-3.5 py-3 font-mono text-[11px]" style={{ color: theme.textSecondary }}>
                          {supplierSummaryText}
                        </td>

                        <td className="px-3.5 py-3 text-right">
                          <FontAwesomeIcon
                            icon={isExpanded ? faChevronUp : faChevronDown}
                            className="text-[11px]"
                            style={{ color: theme.textSecondary }}
                          />
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={5} className="p-0" style={{ borderBottom: `1px solid ${theme.border}` }}>
                            <div className="p-4" style={{ background: theme.subtleBg }}>
                              <div className="flex items-center gap-2 text-xs font-semibold mb-2.5" style={{ color: theme.textPrimary }}>
                                <FontAwesomeIcon icon={faBoxes} style={{ color: blueTone.text }} />
                                <span>Rincian Varian Ukuran &amp; Supplier — {group.uniform_name}</span>
                              </div>
                              <div className="border rounded-lg overflow-hidden" style={{ borderColor: theme.border, background: theme.cardBg }}>
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr style={{ background: theme.cardBgAlt, borderBottom: `1px solid ${theme.border}`, color: theme.textSecondary }}>
                                      <th className="text-left px-3 py-2 font-semibold">#</th>
                                      <th className="text-left px-3 py-2 font-semibold">Ukuran</th>
                                      <th className="text-center px-3 py-2 font-semibold">Jumlah (Qty)</th>
                                      <th className="text-left px-3 py-2 font-semibold">Supplier / Asal Mutasi</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {sortedChildItems.map((item, iIdx) => (
                                      <tr
                                        key={`child-${group.uniform_id}-${item.size?.size_id || iIdx}-${item.supplier?.supplier_id || 'null'}`}
                                        style={{
                                          borderBottom: iIdx !== sortedChildItems.length - 1 ? `1px solid ${theme.border}` : 'none',
                                        }}
                                      >
                                        <td className="px-3 py-2 font-mono text-[11px]" style={{ color: theme.textSecondary, width: '36px' }}>
                                          {iIdx + 1}
                                        </td>
                                        <td className="px-3 py-2">
                                          <span
                                            className="px-2 py-0.5 rounded font-mono text-[11px] font-semibold"
                                            style={{ background: blueTone.bg, color: blueTone.text, border: `1px solid ${blueTone.border}` }}
                                          >
                                            {item.size?.size_name || '-'}
                                          </span>
                                        </td>
                                        <td className="px-3 py-2 text-center font-mono font-semibold">
                                          {item.total_qty < 0 ? (
                                            <span
                                              className="px-2 py-0.5 rounded-full text-[11px] inline-flex items-center gap-1"
                                              style={{ background: redTone.bg, color: redTone.text, border: `1px solid ${redTone.border}` }}
                                            >
                                              <FontAwesomeIcon icon={faExclamationTriangle} className="text-[10px]" />
                                              {item.total_qty} pcs (Minus)
                                            </span>
                                          ) : (
                                            <span style={{ color: theme.textPrimary }}>{item.total_qty} pcs</span>
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-[11px]" style={{ color: theme.textSecondary }}>
                                          {item.supplier ? (
                                            <span className="font-medium font-mono" style={{ color: theme.textPrimary }}>
                                              {getSupplierLabel(item.supplier)}
                                            </span>
                                          ) : (
                                            <span className="italic">Stock Awal (Tanpa Supplier)</span>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
              <tfoot>
                <tr
                  style={{
                    background: theme.cardBgAlt,
                    borderTop: `1px solid ${theme.border}`,
                    color: theme.textPrimary,
                  }}
                >
                  <td colSpan={2} className="px-3.5 py-3 font-semibold font-mono text-[11px]">
                    TOTAL KESELURUHAN ({groupedUniforms.length} SERAGAM / {filteredSummaryData.length} VARIAN)
                  </td>
                  <td className="px-3.5 py-3 text-center font-bold font-mono text-xs" style={{ color: blueTone.text }}>
                    {totalSummaryStock} pcs
                  </td>
                  <td colSpan={2} className="px-3.5 py-3 text-right font-mono text-[11px]" style={{ color: theme.textSecondary }}>
                    Saldo Realtime
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
