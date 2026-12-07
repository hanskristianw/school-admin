import ExcelJS from 'exceljs'
import { supabase } from '@/lib/supabase'
import { fetchAllRows } from '@/app/sales/uniform/lib/uniformSalesHelpers'

export async function exportInitialStockReportToExcel({ selectedYear, exportStartDate, exportEndDate }) {
  if (!selectedYear) {
    throw new Error('Pilih tahun ajaran terlebih dahulu')
  }

  const start_date = exportStartDate || selectedYear.start_date
  const end_date = exportEndDate || selectedYear.end_date
  const year_name = selectedYear.year_name

  if (!start_date || !end_date) {
    throw new Error('Tanggal awal dan tanggal akhir periode wajib diisi')
  }
  if (start_date > end_date) {
    throw new Error('Tanggal awal tidak boleh melebihi tanggal akhir')
  }

  const startISO = `${start_date}T00:00:00+07:00`
  const endISO = `${end_date}T23:59:59.999+07:00`

  // 1-5. Fetch all suppliers & uniforms (including inactive so deactivated items stay accounted for), variants, stock txns, purchases
  const [suppRes, unifRes, varRes, allStockTxns, purchases] = await Promise.all([
    supabase
      .from('uniform_supplier')
      .select('supplier_id, supplier_name, supplier_code')
      .order('supplier_code'),
    supabase
      .from('uniform')
      .select('uniform_id, uniform_name, is_universal')
      .order('uniform_name'),
    fetchAllRows((from, to) =>
      supabase
        .from('uniform_variant')
        .select('uniform_id, size_id, hpp, price')
        .order('uniform_id')
        .order('size_id')
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from('uniform_stock_txn')
        .select('txn_id, uniform_id, size_id, supplier_id, qty_delta, txn_type, created_at')
        .order('txn_id', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from('uniform_purchase')
        .select('purchase_id, supplier_id, po_number, purchase_date, status, is_voided')
        .gte('purchase_date', start_date)
        .lte('purchase_date', end_date)
        .eq('is_voided', false)
        .order('purchase_date')
        .order('purchase_id')
        .range(from, to)
    ),
  ])

  if (suppRes.error) throw suppRes.error
  if (unifRes.error) throw unifRes.error

  const allSuppliers = suppRes.data || []
  const allUniforms = unifRes.data || []
  const allVariants = varRes || []
  const purchaseIds = purchases.map(p => p.purchase_id)

  // 6. Fetch purchase items for those POs (paginated)
  let purchaseItems = []
  if (purchaseIds.length > 0) {
    purchaseItems = await fetchAllRows((from, to) =>
      supabase
        .from('uniform_purchase_item')
        .select('item_id, purchase_id, uniform_id, size_id, qty, unit_cost')
        .in('purchase_id', purchaseIds)
        .order('item_id')
        .range(from, to)
    )
  }

  // 7. Fetch receipt items for those POs (realized purchases)
  let receiptData = []
  if (purchaseIds.length > 0) {
    const receipts = await fetchAllRows((from, to) =>
      supabase
        .from('uniform_purchase_receipt')
        .select('receipt_id, purchase_id, receipt_date')
        .in('purchase_id', purchaseIds)
        .order('receipt_date')
        .order('receipt_id')
        .range(from, to)
    )

    const receiptIds = receipts.map(r => r.receipt_id)
    if (receiptIds.length > 0) {
      const rItems = await fetchAllRows((from, to) =>
        supabase
          .from('uniform_purchase_receipt_item')
          .select('receipt_item_id, receipt_id, purchase_item_id, qty_received, unit_cost')
          .in('receipt_id', receiptIds)
          .order('receipt_item_id')
          .range(from, to)
      )

      receiptData = rItems.map(ri => {
        const receipt = receipts.find(r => r.receipt_id === ri.receipt_id)
        const pItem = purchaseItems.find(pi => pi.item_id === ri.purchase_item_id)
        const purchase = purchases.find(p => p.purchase_id === receipt?.purchase_id)
        return {
          ...ri,
          purchase_id: receipt?.purchase_id,
          supplier_id: purchase?.supplier_id,
          receipt_date: receipt?.receipt_date,
          uniform_id: pItem?.uniform_id,
          size_id: pItem?.size_id,
        }
      })
    }
  }

  // 8. Fetch sales within the year period in WIB (+07:00), fully paginated past 1,000 rows
  const sales = await fetchAllRows((from, to) =>
    supabase
      .from('uniform_sale')
      .select('sale_id, total_amount, total_cost, is_voided, status')
      .gte('sale_date', startISO)
      .lte('sale_date', endISO)
      .eq('is_voided', false)
      .eq('status', 'paid')
      .order('sale_id')
      .range(from, to)
  )

  const saleIds = sales.map(s => s.sale_id)
  let saleItems = []
  for (let i = 0; i < saleIds.length; i += 150) {
    const chunkIds = saleIds.slice(i, i + 150)
    const chunkItems = await fetchAllRows((from, to) =>
      supabase
        .from('uniform_sale_item')
        .select('item_id, sale_id, uniform_id, size_id, qty, unit_price, unit_hpp, subtotal')
        .in('sale_id', chunkIds)
        .order('item_id')
        .range(from, to)
    )
    saleItems = saleItems.concat(chunkItems)
  }

  // ============ BUILD REPORT DATA ============
  const supplierList = allSuppliers
  const uniformList = allUniforms

  const poList = purchases.map((po, idx) => ({
    ...po,
    poLabel: `PO ${idx + 1}`,
  }))

  const isFirstCycle = start_date <= '2026-07-01'
  const startMs = new Date(startISO).getTime()
  const endMs = new Date(endISO).getTime()

  const reportRows = uniformList.map(uniform => {
    const uId = uniform.uniform_id
    const variants = allVariants.filter(v => v.uniform_id === uId)

    // -- STOCK AWAL --
    const stockAwalTxns = allStockTxns.filter(t => {
      if (t.uniform_id !== uId) return false
      if (isFirstCycle) return t.txn_type === 'init'
      return t.created_at && new Date(t.created_at).getTime() < startMs
    })
    const rawStockAwalBySupplier = {}
    supplierList.forEach(s => {
      rawStockAwalBySupplier[s.supplier_id] = stockAwalTxns
        .filter(t => t.supplier_id === s.supplier_id)
        .reduce((sum, t) => sum + Number(t.qty_delta || 0), 0)
    })
    const rawStockAwalInv = stockAwalTxns
      .filter(t => !t.supplier_id || !supplierList.some(s => s.supplier_id === t.supplier_id))
      .reduce((sum, t) => sum + Number(t.qty_delta || 0), 0)

    const totalStockAwal =
      rawStockAwalInv + Object.values(rawStockAwalBySupplier).reduce((a, b) => a + b, 0)

    // -- HPP (weighted average from init txns + variant HPP) --
    let totalHppQty = 0
    let totalHppValue = 0
    allStockTxns
      .filter(t => t.uniform_id === uId && t.txn_type === 'init' && t.qty_delta > 0)
      .forEach(t => {
        const variant = variants.find(v => v.size_id === t.size_id)
        if (variant && variant.hpp) {
          totalHppQty += t.qty_delta
          totalHppValue += t.qty_delta * Number(variant.hpp)
        }
      })
    const weightedAvgHpp =
      totalHppQty > 0
        ? Math.round(totalHppValue / totalHppQty)
        : variants.length > 0
        ? Math.round(variants.reduce((sum, v) => sum + Number(v.hpp || 0), 0) / variants.length)
        : 0

    // -- REALISASI PEMBELIAN per PO --
    const purchaseByPo = {}
    poList.forEach(po => {
      const matching = receiptData.filter(ri => ri.purchase_id === po.purchase_id && ri.uniform_id === uId)
      const qtyForPo = matching.reduce((sum, ri) => sum + ri.qty_received, 0)
      const costForPo = matching.reduce((sum, ri) => sum + ri.qty_received * Number(ri.unit_cost || 0), 0)
      purchaseByPo[po.purchase_id] = { qty: qtyForPo, cost: costForPo }
    })
    const totalPurchaseQty = Object.values(purchaseByPo).reduce((sum, item) => sum + (item?.qty || 0), 0)
    const totalPurchaseCost = Object.values(purchaseByPo).reduce((sum, item) => sum + (item?.cost || 0), 0)
    const avgPurchasePrice = totalPurchaseQty > 0 ? Math.round(totalPurchaseCost / totalPurchaseQty) : 0

    // -- HASIL PENJUALAN --
    const salesForUniform = saleItems.filter(si => si.uniform_id === uId)
    const paidItems = salesForUniform.filter(si => Number(si.unit_price || 0) > 0)
    const freeItems = salesForUniform.filter(si => Number(si.unit_price || 0) === 0)

    const paidSoldQty = paidItems.reduce((sum, si) => sum + si.qty, 0)
    const freeSoldQty = freeItems.reduce((sum, si) => sum + si.qty, 0)
    const totalSoldQty = paidSoldQty + freeSoldQty

    const totalSaleRevenue = paidItems.reduce((sum, si) => sum + Number(si.subtotal || 0), 0)

    const priceMap = {}
    paidItems.forEach(si => {
      const p = Number(si.unit_price || 0)
      priceMap[p] = (priceMap[p] || 0) + si.qty
    })
    const priceEntries = Object.entries(priceMap).sort((a, b) => Number(a[0]) - Number(b[0]))

    let hargaJualDisplay = ''
    let hargaJualLineCount = 1
    if (priceEntries.length === 0) {
      hargaJualDisplay = variants.length > 0 && Number(variants[0]?.price || 0) > 0 ? Number(variants[0].price) : '-'
    } else if (priceEntries.length === 1) {
      hargaJualDisplay = Number(priceEntries[0][0])
    } else {
      hargaJualDisplay = priceEntries
        .map(([price, qty]) => `${qty} pcs @ Rp ${Number(price).toLocaleString('id-ID')}`)
        .join('\n')
      hargaJualLineCount = priceEntries.length
    }

    const totalSaleCost = salesForUniform.reduce(
      (sum, si) => sum + si.qty * Number(si.unit_hpp || weightedAvgHpp || 0),
      0
    )
    const profit = totalSaleRevenue - totalSaleCost

    // -- STOCK AKHIR --
    const stockAkhirTxns = allStockTxns.filter(
      t => t.uniform_id === uId && (!t.created_at || new Date(t.created_at).getTime() <= endMs)
    )
    const rawStockAkhirBySupplier = {}
    supplierList.forEach(s => {
      rawStockAkhirBySupplier[s.supplier_id] = stockAkhirTxns
        .filter(t => t.supplier_id === s.supplier_id)
        .reduce((sum, t) => sum + Number(t.qty_delta || 0), 0)
    })
    const rawStockAkhirInv = stockAkhirTxns
      .filter(t => !t.supplier_id || !supplierList.some(s => s.supplier_id === t.supplier_id))
      .reduce((sum, t) => sum + Number(t.qty_delta || 0), 0)

    const totalStockAkhir =
      rawStockAkhirInv + Object.values(rawStockAkhirBySupplier).reduce((a, b) => a + b, 0)

    return {
      uniform_name: uniform.uniform_name,
      stockAwalInv: rawStockAwalInv,
      stockAwalBySupplier: rawStockAwalBySupplier,
      weightedAvgHpp,
      totalStockAwal,
      purchaseByPo,
      totalPurchaseQty,
      totalPurchaseCost,
      avgPurchasePrice,
      paidSoldQty,
      freeSoldQty,
      totalSoldQty,
      hargaJualDisplay,
      hargaJualLineCount,
      totalSaleRevenue,
      profit,
      stockAkhirInv: rawStockAkhirInv,
      stockAkhirBySupplier: rawStockAkhirBySupplier,
      totalStockAkhir,
    }
  })

  // ============ GENERATE EXCEL WORKBOOK ============
  const wb = new ExcelJS.Workbook()
  wb.creator = 'School Admin System'
  wb.created = new Date()

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFD3D3D3' } },
    left: { style: 'thin', color: { argb: 'FFD3D3D3' } },
    bottom: { style: 'thin', color: { argb: 'FFD3D3D3' } },
    right: { style: 'thin', color: { argb: 'FFD3D3D3' } },
  }

  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E8D2' } }
  const groupFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } }
  const totalFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } }

  const ws = wb.addWorksheet('Laporan Stok')

  const supplierCount = supplierList.length
  const poCount = Math.max(poList.length, 1)

  const C = {
    jenisSeragam: 1,
    inv: 2,
    suppAwalStart: 3,
    hpp: 3 + supplierCount,
    nilai: 4 + supplierCount,
    totalStokAwal: 5 + supplierCount,
    poStart: 6 + supplierCount,
    hargaBeli: 6 + supplierCount + poCount,
    totalPembelian: 7 + supplierCount + poCount,
    jmlTerjualPaid: 8 + supplierCount + poCount,
    jmlTerjualFree: 9 + supplierCount + poCount,
    jmlTerjualTotal: 10 + supplierCount + poCount,
    hargaJual: 11 + supplierCount + poCount,
    totalPenjualan: 12 + supplierCount + poCount,
    keuntungan: 13 + supplierCount + poCount,
    akhirJenis: 14 + supplierCount + poCount,
    akhirInv: 15 + supplierCount + poCount,
    suppAkhirStart: 16 + supplierCount + poCount,
    totalStokAkhir: 16 + supplierCount * 2 + poCount,
  }
  const totalCols = C.totalStokAkhir

  for (let i = 1; i <= totalCols; i++) ws.getColumn(i).width = 14
  ws.getColumn(C.jenisSeragam).width = 26
  ws.getColumn(C.akhirJenis).width = 26
  ws.getColumn(C.totalPembelian).width = 22
  ws.getColumn(C.jmlTerjualPaid).width = 18
  ws.getColumn(C.jmlTerjualFree).width = 18
  ws.getColumn(C.jmlTerjualTotal).width = 16
  ws.getColumn(C.hargaJual).width = 24
  ws.getColumn(C.totalPenjualan).width = 22
  ws.getColumn(C.keuntungan).width = 26

  const startFormatted = new Date(start_date + 'T00:00:00').toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  const endFormatted = new Date(end_date + 'T00:00:00').toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  const titleRow = ws.addRow([`LAPORAN STOK SERAGAM - ${year_name}`])
  titleRow.getCell(1).font = { bold: true, size: 14 }
  ws.mergeCells(1, 1, 1, totalCols)

  const periodRow = ws.addRow([`Periode: ${startFormatted} - ${endFormatted}`])
  periodRow.getCell(1).font = { italic: true, size: 11 }
  ws.mergeCells(2, 1, 2, totalCols)

  ws.addRow([])

  const groupHeaderRow = ws.addRow([])
  const groupHeaders = [
    { col: C.jenisSeragam, end: C.totalStokAwal, label: 'STOCK AWAL' },
    { col: C.poStart, end: C.totalPembelian, label: 'REALISASI PEMBELIAN SERAGAM' },
    { col: C.jmlTerjualPaid, end: C.keuntungan, label: 'HASIL PENJUALAN SERAGAM' },
    { col: C.akhirJenis, end: totalCols, label: 'STOCK AKHIR' },
  ]
  groupHeaders.forEach(g => {
    const cell = groupHeaderRow.getCell(g.col)
    cell.value = g.label
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
    cell.fill = groupFill
    cell.alignment = { horizontal: 'center' }
    cell.border = thinBorder
    ws.mergeCells(4, g.col, 4, g.end)
    for (let c = g.col + 1; c <= g.end; c++) {
      groupHeaderRow.getCell(c).border = thinBorder
      groupHeaderRow.getCell(c).fill = groupFill
    }
  })

  const subHeaders = new Array(totalCols).fill('')
  subHeaders[C.jenisSeragam - 1] = 'Jenis Seragam'
  subHeaders[C.inv - 1] = 'Inv'
  supplierList.forEach((s, i) => {
    subHeaders[C.suppAwalStart + i - 1] = s.supplier_name
  })
  subHeaders[C.hpp - 1] = 'HPP'
  subHeaders[C.nilai - 1] = 'Nilai'
  subHeaders[C.totalStokAwal - 1] = 'Total Stok'
  if (poList.length > 0) {
    poList.forEach((po, i) => {
      subHeaders[C.poStart + i - 1] = po.poLabel
    })
  } else {
    subHeaders[C.poStart - 1] = 'PO 1'
  }
  subHeaders[C.hargaBeli - 1] = 'Harga'
  subHeaders[C.totalPembelian - 1] = 'Total Pembelian Seragam'
  subHeaders[C.jmlTerjualPaid - 1] = 'Terjual (Berbayar)'
  subHeaders[C.jmlTerjualFree - 1] = 'Terjual (Free/Paket)'
  subHeaders[C.jmlTerjualTotal - 1] = 'Total Terjual'
  subHeaders[C.hargaJual - 1] = 'Harga Jual'
  subHeaders[C.totalPenjualan - 1] = 'Total Penjualan'
  subHeaders[C.keuntungan - 1] = 'Keuntungan Penjualan Seragam'
  subHeaders[C.akhirJenis - 1] = 'Jenis Seragam'
  subHeaders[C.akhirInv - 1] = 'Inv'
  supplierList.forEach((s, i) => {
    subHeaders[C.suppAkhirStart + i - 1] = s.supplier_name
  })
  subHeaders[C.totalStokAkhir - 1] = 'Total Stok'

  const subHeaderRow = ws.addRow(subHeaders)
  subHeaderRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
    if (colNum <= totalCols) {
      cell.font = { bold: true, size: 10 }
      cell.fill = headerFill
      cell.border = thinBorder
      cell.alignment = { horizontal: 'center', wrapText: true }
    }
  })

  const totals = {
    inv: 0,
    suppAwal: {},
    hppNilai: 0,
    totalStokAwal: 0,
    poQty: {},
    totalPoQty: 0,
    totalPembelian: 0,
    jmlTerjualPaid: 0,
    jmlTerjualFree: 0,
    jmlTerjualTotal: 0,
    totalPenjualan: 0,
    keuntungan: 0,
    akhirInv: 0,
    suppAkhir: {},
    totalStokAkhir: 0,
  }
  supplierList.forEach(s => {
    totals.suppAwal[s.supplier_id] = 0
    totals.suppAkhir[s.supplier_id] = 0
  })
  poList.forEach(po => {
    totals.poQty[po.purchase_id] = 0
  })

  const fmtNum = v => (v === 0 || v === null || v === undefined ? '' : v)

  reportRows.forEach(row => {
    const vals = new Array(totalCols).fill('')
    vals[C.jenisSeragam - 1] = row.uniform_name
    vals[C.inv - 1] = fmtNum(row.stockAwalInv)
    supplierList.forEach((s, i) => {
      const v = row.stockAwalBySupplier[s.supplier_id] || 0
      vals[C.suppAwalStart + i - 1] = fmtNum(v)
      totals.suppAwal[s.supplier_id] += v
    })
    vals[C.hpp - 1] = fmtNum(row.weightedAvgHpp)
    const nilai = row.totalStockAwal * row.weightedAvgHpp
    vals[C.nilai - 1] = fmtNum(nilai)
    vals[C.totalStokAwal - 1] = fmtNum(row.totalStockAwal)

    if (poList.length > 0) {
      poList.forEach((po, i) => {
        const pd = row.purchaseByPo[po.purchase_id]
        vals[C.poStart + i - 1] = fmtNum(pd?.qty)
        totals.poQty[po.purchase_id] = (totals.poQty[po.purchase_id] || 0) + (pd?.qty || 0)
      })
    }
    vals[C.hargaBeli - 1] = fmtNum(row.avgPurchasePrice)
    vals[C.totalPembelian - 1] = fmtNum(row.totalPurchaseCost)
    vals[C.jmlTerjualPaid - 1] = fmtNum(row.paidSoldQty)
    vals[C.jmlTerjualFree - 1] = fmtNum(row.freeSoldQty)
    vals[C.jmlTerjualTotal - 1] = fmtNum(row.totalSoldQty)
    vals[C.hargaJual - 1] = fmtNum(row.hargaJualDisplay)
    vals[C.totalPenjualan - 1] = fmtNum(row.totalSaleRevenue)
    vals[C.keuntungan - 1] = fmtNum(row.profit)
    vals[C.akhirJenis - 1] = row.uniform_name
    vals[C.akhirInv - 1] = fmtNum(row.stockAkhirInv)
    supplierList.forEach((s, i) => {
      const v = row.stockAkhirBySupplier[s.supplier_id] || 0
      vals[C.suppAkhirStart + i - 1] = fmtNum(v)
      totals.suppAkhir[s.supplier_id] += v
    })
    vals[C.totalStokAkhir - 1] = fmtNum(row.totalStockAkhir)

    totals.inv += row.stockAwalInv || 0
    totals.hppNilai += nilai || 0
    totals.totalStokAwal += row.totalStockAwal || 0
    totals.totalPoQty += row.totalPurchaseQty || 0
    totals.totalPembelian += row.totalPurchaseCost || 0
    totals.jmlTerjualPaid += row.paidSoldQty || 0
    totals.jmlTerjualFree += row.freeSoldQty || 0
    totals.jmlTerjualTotal += row.totalSoldQty || 0
    totals.totalPenjualan += row.totalSaleRevenue || 0
    totals.keuntungan += row.profit || 0
    totals.akhirInv += row.stockAkhirInv || 0
    totals.totalStokAkhir += row.totalStockAkhir || 0

    const dataRow = ws.addRow(vals)
    if (row.hargaJualLineCount > 1) {
      dataRow.height = Math.max(34, row.hargaJualLineCount * 18)
    }
    dataRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      if (colNum <= totalCols) {
        cell.border = thinBorder
        cell.alignment = {
          vertical: 'middle',
          wrapText: colNum === C.hargaJual || colNum === C.jenisSeragam || colNum === C.akhirJenis,
          horizontal:
            colNum === C.hargaJual && typeof cell.value === 'string' && cell.value.includes('\n')
              ? 'center'
              : undefined,
        }
        if (
          typeof cell.value === 'number' &&
          [C.hpp, C.nilai, C.hargaBeli, C.totalPembelian, C.hargaJual, C.totalPenjualan, C.keuntungan].includes(colNum)
        ) {
          cell.numFmt = '#,##0'
        }
      }
    })
  })

  // TOTAL row
  const totalVals = new Array(totalCols).fill('')
  totalVals[C.jenisSeragam - 1] = 'TOTAL'
  totalVals[C.inv - 1] = fmtNum(totals.inv)
  supplierList.forEach((s, i) => {
    totalVals[C.suppAwalStart + i - 1] = fmtNum(totals.suppAwal[s.supplier_id])
  })
  totalVals[C.nilai - 1] = fmtNum(totals.hppNilai)
  totalVals[C.totalStokAwal - 1] = fmtNum(totals.totalStokAwal)
  if (poList.length > 0) {
    poList.forEach((po, i) => {
      totalVals[C.poStart + i - 1] = fmtNum(totals.poQty[po.purchase_id])
    })
  }
  totalVals[C.hargaBeli - 1] =
    totals.totalPoQty > 0 ? fmtNum(Math.round(totals.totalPembelian / totals.totalPoQty)) : ''
  totalVals[C.totalPembelian - 1] = fmtNum(totals.totalPembelian)
  totalVals[C.jmlTerjualPaid - 1] = fmtNum(totals.jmlTerjualPaid)
  totalVals[C.jmlTerjualFree - 1] = fmtNum(totals.jmlTerjualFree)
  totalVals[C.jmlTerjualTotal - 1] = fmtNum(totals.jmlTerjualTotal)
  totalVals[C.hargaJual - 1] = '-'
  totalVals[C.totalPenjualan - 1] = fmtNum(totals.totalPenjualan)
  totalVals[C.keuntungan - 1] = fmtNum(totals.keuntungan)
  totalVals[C.akhirJenis - 1] = 'TOTAL'
  totalVals[C.akhirInv - 1] = fmtNum(totals.akhirInv)
  supplierList.forEach((s, i) => {
    totalVals[C.suppAkhirStart + i - 1] = fmtNum(totals.suppAkhir[s.supplier_id])
  })
  totalVals[C.totalStokAkhir - 1] = fmtNum(totals.totalStokAkhir)

  const totalRow = ws.addRow(totalVals)
  totalRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
    if (colNum <= totalCols) {
      cell.font = { bold: true }
      cell.fill = totalFill
      cell.border = thinBorder
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNum === C.hargaJual ? 'center' : undefined,
      }
      if (
        typeof cell.value === 'number' &&
        [C.nilai, C.hargaBeli, C.totalPembelian, C.hargaJual, C.totalPenjualan, C.keuntungan].includes(colNum)
      ) {
        cell.numFmt = '#,##0'
      }
    }
  })

  const fileName = `Laporan_Stok_Seragam_${year_name.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`
  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)

  return { yearName: year_name, fileName }
}
