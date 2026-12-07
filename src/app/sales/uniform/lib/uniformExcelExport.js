import { PAYMENT_METHOD_LABELS } from './uniformSalesHelpers'

function isLikelyPdfReceipt(url, contentType = '') {
  if (contentType && contentType.toLowerCase().includes('pdf')) return true
  if (!url) return false
  const cleanUrl = url.split('?')[0].toLowerCase()
  return cleanUrl.endsWith('.pdf')
}

function resolveExcelImageExtension(contentType = '', url = '') {
  const ct = contentType.toLowerCase()
  if (ct.includes('png')) return 'png'
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpeg'
  if (ct.includes('gif')) return 'gif'

  const cleanUrl = (url || '').split('?')[0].toLowerCase()
  if (cleanUrl.endsWith('.png')) return 'png'
  if (cleanUrl.endsWith('.jpg') || cleanUrl.endsWith('.jpeg')) return 'jpeg'
  if (cleanUrl.endsWith('.gif')) return 'gif'
  return null
}

async function fetchReceiptAsset(sale) {
  if (!sale.receipt_url) return { status: 'none' }
  if (isLikelyPdfReceipt(sale.receipt_url)) return { status: 'pdf' }

  try {
    const res = await fetch(sale.receipt_url)
    if (!res.ok) return { status: 'error' }

    const contentType = res.headers.get('content-type') || ''
    if (isLikelyPdfReceipt(sale.receipt_url, contentType)) {
      return { status: 'pdf' }
    }

    const ext = resolveExcelImageExtension(contentType, sale.receipt_url)
    if (!ext) return { status: 'unsupported' }

    const buffer = await res.arrayBuffer()
    return { status: 'image', buffer, ext }
  } catch (err) {
    console.warn(`Could not load image for sale #${sale.sale_id}:`, err)
    return { status: 'error' }
  }
}

export async function exportUniformReportToExcel({
  reportData,
  reportSummary,
  reportPeriod,
  reportMonth,
  reportStartDate,
  reportEndDate,
  onProgress,
}) {
  onProgress?.('Mempersiapkan lembar kerja...')

  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'School Admin System'
  wb.lastModifiedBy = 'School Admin System'
  wb.created = new Date()

  let periodText = ''
  if (reportPeriod === 'month') {
    const date = new Date(`${reportMonth}-01T00:00:00+07:00`)
    periodText = date.toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      month: 'long',
      year: 'numeric',
    })
  } else {
    const start = new Date(`${reportStartDate}T00:00:00+07:00`).toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
    const end = new Date(`${reportEndDate}T00:00:00+07:00`).toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
    periodText = `${start} - ${end}`
  }

  // ==========================================
  // SHEET 1: RINGKASAN PENJUALAN
  // ==========================================
  const wsSummary = wb.addWorksheet('Ringkasan', {
    views: [{ showGridLines: true }],
  })

  wsSummary.columns = [{ width: 30 }, { width: 28 }]

  const titleRow1 = wsSummary.addRow(['LAPORAN PENJUALAN SERAGAM'])
  titleRow1.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF1F4E79' } }

  const titleRow2 = wsSummary.addRow(['Chung Chung Christian School'])
  titleRow2.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF595959' } }

  const titleRow3 = wsSummary.addRow(['Periode: ' + periodText])
  titleRow3.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF595959' } }

  wsSummary.addRow([])

  const secHeader = wsSummary.addRow(['METRIK UTAMA', 'NILAI / JUMLAH'])
  secHeader.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
  secHeader.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } }
    cell.alignment = { vertical: 'middle', horizontal: 'left' }
  })

  const summaryRows = [
    ['Total Transaksi Penjualan', `${reportSummary.total_sales} Transaksi`],
    ['Penjualan Lunas', `${reportSummary.paid_count} Transaksi`],
    ['Penjualan Pending', `${reportSummary.pending_count} Transaksi`],
    ['Total Fisik Seragam Terjual', `${reportSummary.total_items} Pcs`],
    ['Total Penerimaan / Omset', reportSummary.total_amount],
    ['Total Modal / HPP', reportSummary.total_cost],
    ['Total Profit Bersih', reportSummary.total_profit],
  ]

  summaryRows.forEach((r, idx) => {
    const row = wsSummary.addRow(r)
    row.font = { name: 'Calibri', size: 10 }
    if (idx >= 4) {
      row.getCell(2).numFmt = '"Rp" #,##0'
      row.getCell(2).font = { name: 'Calibri', size: 10, bold: true }
    }
    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        right: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      }
    })
  })

  // ==========================================
  // SHEET 2: DETAIL TRANSAKSI & BUKTI TRANSFER
  // ==========================================
  const wsDetail = wb.addWorksheet('Detail Penjualan', {
    views: [{ showGridLines: true }],
  })

  wsDetail.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'ID Transaksi', key: 'id', width: 13 },
    { header: 'Tanggal', key: 'date', width: 14 },
    { header: 'Nama Siswa', key: 'student', width: 26 },
    { header: 'Unit Sekolah', key: 'unit', width: 14 },
    { header: 'Staff Kasir', key: 'staff', width: 20 },
    { header: 'Metode Bayar', key: 'payment_method', width: 18 },
    { header: 'Rincian Seragam & Ukuran', key: 'items', width: 38 },
    { header: 'Total Item (Pcs)', key: 'qty', width: 15 },
    { header: 'Total Bayar (Rp)', key: 'total', width: 18 },
    { header: 'HPP / Modal (Rp)', key: 'cost', width: 18 },
    { header: 'Profit (Rp)', key: 'profit', width: 18 },
    { header: 'Status Bayar', key: 'status', width: 14 },
    { header: 'Tgl Pengambilan', key: 'pickup', width: 16 },
    { header: 'Link Bukti Transfer', key: 'receipt_link', width: 22 },
    { header: 'Foto Bukti Transfer', key: 'receipt_photo', width: 26 },
  ]

  const headerRow = wsDetail.getRow(1)
  headerRow.height = 28
  headerRow.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
  headerRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } }
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF1F4E79' } },
      left: { style: 'thin', color: { argb: 'FF1F4E79' } },
      bottom: { style: 'medium', color: { argb: 'FF0D2840' } },
      right: { style: 'thin', color: { argb: 'FF1F4E79' } },
    }
  })

  // Fetch receipt files in parallel batches of 6
  const receiptAssets = new Array(reportData.length)
  const BATCH_SIZE = 6
  for (let start = 0; start < reportData.length; start += BATCH_SIZE) {
    const end = Math.min(start + BATCH_SIZE, reportData.length)
    onProgress?.(`Memproses bukti transfer (${end}/${reportData.length})...`)
    const slice = reportData.slice(start, end)
    const results = await Promise.all(slice.map((sale) => fetchReceiptAsset(sale)))
    for (let k = 0; k < results.length; k++) {
      receiptAssets[start + k] = results[k]
    }
  }

  for (let i = 0; i < reportData.length; i++) {
    const sale = reportData[i]
    const rowIndex = i + 2
    const asset = receiptAssets[i]

    const itemsText = (sale.item_details || [])
      .map((item) => `${item.uniform_name} (${item.size_name}) x${item.qty}`)
      .join('\n')

    const payMethodLabel = PAYMENT_METHOD_LABELS[sale.payment_method] || sale.payment_method || '-'
    const statusLabel = sale.status === 'paid' ? 'Lunas' : 'Pending'
    const hasReceipt = Boolean(sale.receipt_url)
    const itemCount = (sale.item_details || []).length || 1
    const minTextHeight = Math.max(26, itemCount * 19)

    const fallbackLinkText =
      sale.payment_method === 'transfer' ? 'Belum Ada Bukti' : payMethodLabel

    const rowData = {
      no: i + 1,
      id: `#${sale.sale_id}`,
      date: new Date(sale.sale_date).toLocaleDateString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
      student: sale.user_name || '-',
      unit: sale.unit_name || '-',
      staff: sale.processed_by_name || '-',
      payment_method: payMethodLabel,
      items: itemsText || '-',
      qty: sale.item_count || 0,
      total: Number(sale.total_amount || 0),
      cost: Number(sale.total_cost || 0),
      profit: Number((sale.total_amount || 0) - (sale.total_cost || 0)),
      status: statusLabel,
      pickup: sale.pickup_date
        ? new Date(`${sale.pickup_date}T00:00:00+07:00`).toLocaleDateString('id-ID', {
            timeZone: 'Asia/Jakarta',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : '-',
      receipt_link: hasReceipt
        ? { text: 'Buka Bukti', hyperlink: sale.receipt_url }
        : fallbackLinkText,
      receipt_photo: '',
    }

    const addedRow = wsDetail.addRow(rowData)
    addedRow.font = { name: 'Calibri', size: 9.5 }

    addedRow.getCell('no').alignment = { vertical: 'middle', horizontal: 'center' }
    addedRow.getCell('id').alignment = { vertical: 'middle', horizontal: 'center' }
    addedRow.getCell('date').alignment = { vertical: 'middle', horizontal: 'center' }
    addedRow.getCell('student').alignment = { vertical: 'middle', horizontal: 'left' }
    addedRow.getCell('unit').alignment = { vertical: 'middle', horizontal: 'center' }
    addedRow.getCell('staff').alignment = { vertical: 'middle', horizontal: 'left' }
    addedRow.getCell('payment_method').alignment = { vertical: 'middle', horizontal: 'center' }
    addedRow.getCell('items').alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
    addedRow.getCell('qty').alignment = { vertical: 'middle', horizontal: 'center' }
    addedRow.getCell('status').alignment = { vertical: 'middle', horizontal: 'center' }
    addedRow.getCell('pickup').alignment = { vertical: 'middle', horizontal: 'center' }
    addedRow.getCell('receipt_link').alignment = { vertical: 'middle', horizontal: 'center' }

    addedRow.getCell('total').numFmt = '"Rp" #,##0'
    addedRow.getCell('total').alignment = { vertical: 'middle', horizontal: 'right' }
    addedRow.getCell('cost').numFmt = '"Rp" #,##0'
    addedRow.getCell('cost').alignment = { vertical: 'middle', horizontal: 'right' }
    addedRow.getCell('profit').numFmt = '"Rp" #,##0'
    addedRow.getCell('profit').alignment = { vertical: 'middle', horizontal: 'right' }

    addedRow.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        right: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      }
    })

    if (asset?.status === 'image') {
      addedRow.height = Math.max(85, minTextHeight)
      const imgId = wb.addImage({
        buffer: asset.buffer,
        extension: asset.ext,
      })
      wsDetail.addImage(imgId, {
        tl: { col: 15.1, row: rowIndex - 1 + 0.08 },
        ext: { width: 130, height: 95 },
        editAs: 'oneCell',
      })
    } else {
      addedRow.height = minTextHeight
      addedRow.getCell('receipt_photo').value =
        asset?.status === 'pdf'
          ? 'Lihat Link (PDF)'
          : asset?.status === 'unsupported' || asset?.status === 'error'
          ? 'Lihat Link'
          : sale.payment_method === 'transfer'
          ? '-'
          : payMethodLabel
      addedRow.getCell('receipt_photo').alignment = { vertical: 'middle', horizontal: 'center' }
    }
  }

  const totalRow = wsDetail.addRow({
    no: '',
    id: '',
    date: '',
    student: '',
    unit: '',
    staff: '',
    payment_method: '',
    items: 'TOTAL KESELURUHAN',
    qty: reportSummary.total_items,
    total: reportSummary.total_amount,
    cost: reportSummary.total_cost,
    profit: reportSummary.total_profit,
    status: '',
    pickup: '',
    receipt_link: '',
    receipt_photo: '',
  })

  totalRow.height = 26
  totalRow.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1F4E79' } }
  totalRow.getCell('items').alignment = { vertical: 'middle', horizontal: 'right' }
  totalRow.getCell('qty').alignment = { vertical: 'middle', horizontal: 'center' }
  totalRow.getCell('total').numFmt = '"Rp" #,##0'
  totalRow.getCell('total').alignment = { vertical: 'middle', horizontal: 'right' }
  totalRow.getCell('cost').numFmt = '"Rp" #,##0'
  totalRow.getCell('cost').alignment = { vertical: 'middle', horizontal: 'right' }
  totalRow.getCell('profit').numFmt = '"Rp" #,##0'
  totalRow.getCell('profit').alignment = { vertical: 'middle', horizontal: 'right' }

  totalRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } }
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF1F4E79' } },
      bottom: { style: 'double', color: { argb: 'FF1F4E79' } },
      left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      right: { style: 'thin', color: { argb: 'FFE0E0E0' } },
    }
  })

  onProgress?.('Menyimpan file Excel...')

  const filename = `Laporan_Penjualan_Seragam_${
    reportPeriod === 'month' ? reportMonth : `${reportStartDate}_${reportEndDate}`
  }.xlsx`
  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}
