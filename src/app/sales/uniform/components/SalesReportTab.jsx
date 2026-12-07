'use client'

import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChartBar, faDownload, faSpinner, faCheck
} from '@fortawesome/free-solid-svg-icons'
import { formatCurrency } from '@/lib/utils'
import { getToneStyle } from '../lib/uniformSalesHelpers'

export default function SalesReportTab({
  theme,
  isDark,
  reportPeriod,
  setReportPeriod,
  reportMonth,
  setReportMonth,
  reportStartDate,
  setReportStartDate,
  reportEndDate,
  setReportEndDate,
  reportData,
  reportSummary,
  loadingReport,
  exportingExcel,
  exportProgress,
  onFetchReport,
  onExportExcel,
}) {
  const greenTone = getToneStyle('green', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)

  const controlStyle = {
    width: '100%',
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    fontSize: '13px',
    padding: '8px 12px',
    outline: 'none',
  }

  const marginPct =
    reportSummary.total_amount > 0
      ? ((reportSummary.total_profit / reportSummary.total_amount) * 100).toFixed(1)
      : '0'

  const kpiCards = [
    {
      label: 'Total Penjualan',
      value: String(reportSummary.total_sales || 0),
      sub: `${reportSummary.paid_count || 0} lunas · ${reportSummary.pending_count || 0} pending`,
      tone: blueTone,
    },
    {
      label: 'Total Pendapatan',
      value: formatCurrency(reportSummary.total_amount || 0),
      sub: `${reportSummary.total_items || 0} item terjual`,
      tone: greenTone,
    },
    {
      label: 'Total HPP',
      value: formatCurrency(reportSummary.total_cost || 0),
      sub: 'Harga Pokok Penjualan',
      tone: yellowTone,
    },
    {
      label: 'Total Profit',
      value: formatCurrency(reportSummary.total_profit || 0),
      sub: `Margin: ${marginPct}%`,
      tone: neutralTone,
    },
  ]

  return (
    <div className="space-y-5">
      {/* Period Filter Card */}
      <div
        className="border space-y-4"
        style={{
          background: theme.cardBg,
          borderColor: theme.border,
          borderRadius: '8px',
          padding: '18px 20px',
        }}
      >
        <h3 className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
          Filter Periode Laporan
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label
              className="block text-xs font-medium mb-1.5"
              style={{ color: theme.textSecondary }}
            >
              Tipe Periode
            </label>
            <select
              value={reportPeriod}
              onChange={(e) => setReportPeriod(e.target.value)}
              className="cursor-pointer"
              style={controlStyle}
            >
              <option value="month">Bulanan</option>
              <option value="custom">Custom Range</option>
            </select>
          </div>

          {reportPeriod === 'month' ? (
            <div>
              <label
                className="block text-xs font-medium mb-1.5"
                style={{ color: theme.textSecondary }}
              >
                Pilih Bulan
              </label>
              <input
                type="month"
                value={reportMonth}
                onChange={(e) => setReportMonth(e.target.value)}
                style={controlStyle}
              />
            </div>
          ) : (
            <>
              <div>
                <label
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: theme.textSecondary }}
                >
                  Tanggal Mulai
                </label>
                <input
                  type="date"
                  value={reportStartDate}
                  onChange={(e) => setReportStartDate(e.target.value)}
                  style={controlStyle}
                />
              </div>
              <div>
                <label
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: theme.textSecondary }}
                >
                  Tanggal Akhir
                </label>
                <input
                  type="date"
                  value={reportEndDate}
                  onChange={(e) => setReportEndDate(e.target.value)}
                  style={controlStyle}
                />
              </div>
            </>
          )}
        </div>

        <div
          className="flex flex-wrap justify-end gap-2.5 pt-3 border-t"
          style={{ borderColor: theme.border }}
        >
          <button
            type="button"
            onClick={onFetchReport}
            disabled={loadingReport}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
            style={{
              background: theme.textPrimary,
              color: theme.cardBg,
            }}
          >
            <FontAwesomeIcon icon={loadingReport ? faSpinner : faChartBar} spin={loadingReport} />
            <span>{loadingReport ? 'Memuat...' : 'Tampilkan Laporan'}</span>
          </button>

          {reportData.length > 0 && (
            <button
              type="button"
              onClick={onExportExcel}
              disabled={exportingExcel}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border transition-opacity hover:opacity-85 disabled:opacity-50 cursor-pointer"
              style={{
                background: greenTone.bg,
                color: greenTone.text,
                borderColor: greenTone.border,
              }}
            >
              <FontAwesomeIcon
                icon={exportingExcel ? faSpinner : faDownload}
                spin={exportingExcel}
              />
              <span>
                {exportingExcel
                  ? exportProgress || 'Mengunduh Excel...'
                  : 'Export Excel (dengan Foto Bukti)'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Flat Monochrome KPI Bento Cards */}
      {reportData.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpiCards.map((card) => (
            <div
              key={card.label}
              className="border"
              style={{
                background: theme.cardBg,
                borderColor: theme.border,
                borderRadius: '8px',
                padding: '16px 18px',
              }}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                  {card.label}
                </span>
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: card.tone.text }}
                />
              </div>
              <div
                className="text-xl font-mono font-semibold"
                style={{ color: theme.textPrimary }}
              >
                {card.value}
              </div>
              <div className="text-[11px] mt-1" style={{ color: theme.textSecondary }}>
                {card.sub}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Report Table / States */}
      {loadingReport ? (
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
          <FontAwesomeIcon icon={faSpinner} spin className="text-lg mb-2.5 block mx-auto" />
          Memuat laporan penjualan...
        </div>
      ) : reportData.length === 0 ? (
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
            icon={faChartBar}
            className="text-2xl mb-2 block mx-auto"
            style={{ color: theme.textSecondary }}
          />
          <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
            Tidak ada data penjualan pada periode ini
          </p>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            Pilih bulan atau rentang tanggal lain lalu klik Tampilkan Laporan.
          </p>
        </div>
      ) : (
        <div
          className="border overflow-hidden"
          style={{
            background: theme.cardBg,
            borderColor: theme.border,
            borderRadius: '8px',
          }}
        >
          <div
            className="flex items-center justify-between px-5 py-3.5 border-b"
            style={{ borderColor: theme.border }}
          >
            <h3 className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
              Detail Penjualan
            </h3>
            <span className="text-xs font-mono" style={{ color: theme.textSecondary }}>
              {reportData.length} transaksi
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-xs border-collapse">
              <thead>
                <tr
                  className="uppercase tracking-wider text-[10px]"
                  style={{
                    background: theme.subtleBg,
                    color: theme.textSecondary,
                    borderBottom: `1px solid ${theme.border}`,
                  }}
                >
                  <th className="py-2.5 px-3 text-left font-semibold">ID</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Tanggal</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Siswa</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Unit</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Staff</th>
                  <th className="py-2.5 px-3 text-center font-semibold">Items</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Total</th>
                  <th className="py-2.5 px-3 text-right font-semibold">HPP</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Profit</th>
                  <th className="py-2.5 px-3 text-center font-semibold">Status</th>
                  <th className="py-2.5 px-3 text-center font-semibold">Diambil</th>
                </tr>
              </thead>
              <tbody>
                {reportData.map((sale, idx) => {
                  const statusTone = sale.status === 'paid' ? greenTone : yellowTone
                  const profitVal = Number(sale.total_amount || 0) - Number(sale.total_cost || 0)
                  return (
                    <tr
                      key={sale.sale_id}
                      style={{
                        borderBottom:
                          idx < reportData.length - 1 ? `1px solid ${theme.border}` : 'none',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = theme.cardBgAlt
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent'
                      }}
                    >
                      <td className="py-2.5 px-3 font-mono" style={{ color: theme.textPrimary }}>
                        #{sale.sale_id}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap" style={{ color: theme.textSecondary }}>
                        {new Date(sale.sale_date).toLocaleDateString('id-ID', {
                          timeZone: 'Asia/Jakarta',
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="py-2.5 px-3 font-medium" style={{ color: theme.textPrimary }}>
                        {sale.user_name}
                      </td>
                      <td className="py-2.5 px-3" style={{ color: theme.textSecondary }}>
                        {sale.unit_name}
                      </td>
                      <td className="py-2.5 px-3" style={{ color: theme.textSecondary }}>
                        {sale.processed_by_name || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono" style={{ color: theme.textPrimary }}>
                        {sale.item_count}
                      </td>
                      <td
                        className="py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap"
                        style={{ color: theme.textPrimary }}
                      >
                        {formatCurrency(sale.total_amount)}
                      </td>
                      <td
                        className="py-2.5 px-3 text-right font-mono whitespace-nowrap"
                        style={{ color: theme.textSecondary }}
                      >
                        {formatCurrency(sale.total_cost)}
                      </td>
                      <td
                        className="py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap"
                        style={{ color: greenTone.text }}
                      >
                        {formatCurrency(profitVal)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide border"
                          style={{
                            background: statusTone.bg,
                            color: statusTone.text,
                            borderColor: statusTone.border,
                          }}
                        >
                          {sale.status === 'paid' ? 'Lunas' : 'Pending'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {sale.pickup_date ? (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-medium"
                            style={{ color: greenTone.text }}
                          >
                            <FontAwesomeIcon icon={faCheck} className="text-[10px]" />
                            <span>
                              {new Date(`${sale.pickup_date}T00:00:00+07:00`).toLocaleDateString(
                                'id-ID',
                                {
                                  timeZone: 'Asia/Jakarta',
                                  day: 'numeric',
                                  month: 'short',
                                }
                              )}
                            </span>
                          </span>
                        ) : (
                          <span style={{ color: theme.textSecondary }}>—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr
                  className="font-semibold border-t"
                  style={{
                    background: theme.subtleBg,
                    borderColor: theme.border,
                  }}
                >
                  <td colSpan="6" className="py-3 px-3 text-right" style={{ color: theme.textPrimary }}>
                    TOTAL
                  </td>
                  <td
                    className="py-3 px-3 text-right font-mono whitespace-nowrap"
                    style={{ color: theme.textPrimary }}
                  >
                    {formatCurrency(reportSummary.total_amount)}
                  </td>
                  <td
                    className="py-3 px-3 text-right font-mono whitespace-nowrap"
                    style={{ color: theme.textPrimary }}
                  >
                    {formatCurrency(reportSummary.total_cost)}
                  </td>
                  <td
                    className="py-3 px-3 text-right font-mono whitespace-nowrap"
                    style={{ color: greenTone.text }}
                  >
                    {formatCurrency(reportSummary.total_profit)}
                  </td>
                  <td colSpan="2" />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
