export const PAYMENT_METHOD_LABELS = {
  transfer: 'Transfer Bank',
  cash: 'Tunai / Cash',
  credit_card: 'Kartu Kredit',
  debit_card: 'Kartu Debit',
  free: 'Promo Free Seragam',
}

/**
 * Paginated Supabase fetch to bypass PostgREST's 1,000-row response cap.
 */
export async function fetchAllRows(queryFn, chunkSize = 1000) {
  let allRows = []
  let from = 0
  while (true) {
    const { data, error } = await queryFn(from, from + chunkSize - 1)
    if (error) throw error
    if (!data || data.length === 0) break
    allRows = allRows.concat(data)
    if (data.length < chunkSize) break
    from += chunkSize
  }
  return allRows
}

/**
 * Returns YYYY-MM-DD in Asia/Jakarta (+07:00), optionally shifted by offsetDays.
 */
export function getLocalDateWIB(offsetDays = 0) {
  const wibToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

  if (!offsetDays) return wibToday

  const [y, m, d] = wibToday.split('-').map(Number)
  const shifted = new Date(Date.UTC(y, m - 1, d + offsetDays))
  return shifted.toISOString().slice(0, 10)
}

/**
 * Returns YYYY-MM in Asia/Jakarta (+07:00).
 */
export function getLocalMonthWIB() {
  return getLocalDateWIB(0).slice(0, 7)
}

/**
 * Converts a month ('YYYY-MM') or custom date range ('YYYY-MM-DD' .. 'YYYY-MM-DD')
 * into full-day Asia/Jakarta (+07:00) ISO timestamps for TIMESTAMPTZ queries.
 */
export function getWibDateRangeISO(period, month, startDate, endDate) {
  if (period === 'month') {
    const [y, m] = (month || getLocalMonthWIB()).split('-').map(Number)
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const ym = `${y}-${String(m).padStart(2, '0')}`
    return {
      startISO: `${ym}-01T00:00:00+07:00`,
      endISO: `${ym}-${String(lastDay).padStart(2, '0')}T23:59:59.999+07:00`,
    }
  }

  return {
    startISO: `${startDate}T00:00:00+07:00`,
    endISO: `${endDate}T23:59:59.999+07:00`,
  }
}

/**
 * Minimalist-UI muted pastel tones derived from src/lib/theme.js tokens.
 */
export function getToneStyle(tone, theme, isDark) {
  switch (tone) {
    case 'red':
      return {
        bg: theme.redBg,
        text: theme.redText,
        border: isDark ? 'rgba(220,133,133,0.25)' : '#F5D0D2',
      }
    case 'yellow':
      return {
        bg: theme.yellowBg,
        text: theme.yellowText,
        border: isDark ? 'rgba(196,162,74,0.25)' : '#EFE1B8',
      }
    case 'green':
      return {
        bg: theme.greenBg,
        text: theme.greenText,
        border: isDark ? 'rgba(123,175,123,0.25)' : '#D3E4D1',
      }
    case 'blue':
      return {
        bg: theme.blueBg,
        text: theme.blueText,
        border: isDark ? 'rgba(124,184,220,0.25)' : '#C6E3F7',
      }
    default:
      return {
        bg: theme.subtleBg,
        text: theme.textSecondary,
        border: theme.border,
      }
  }
}

/**
 * Builds O(1) lookup Maps from uniform_stock_txn rows and active suppliers.
 */
export function buildStockIndexes(txns, suppliers) {
  const stockMap = new Map()
  const stockBySupplier = new Map()

  for (const row of txns || []) {
    const varKey = `${row.uniform_id}_${row.size_id}`
    const suppKey = `${varKey}_${row.supplier_id ?? 'null'}`
    const delta = Number(row.qty_delta || 0)
    stockMap.set(varKey, (stockMap.get(varKey) || 0) + delta)
    stockBySupplier.set(suppKey, (stockBySupplier.get(suppKey) || 0) + delta)
  }

  const supplierObjMap = new Map((suppliers || []).map((s) => [s.supplier_id, s]))
  const suppliersByVariant = new Map()

  for (const [suppKey, qty] of stockBySupplier.entries()) {
    if (qty <= 0) continue
    const [uStr, sStr, suppStr] = suppKey.split('_')
    const varKey = `${uStr}_${sStr}`
    const actualSuppId = suppStr === 'null' ? null : Number(suppStr)
    const supplier = actualSuppId !== null ? supplierObjMap.get(actualSuppId) : null

    if (!suppliersByVariant.has(varKey)) {
      suppliersByVariant.set(varKey, [])
    }
    suppliersByVariant.get(varKey).push({
      supplier_id: actualSuppId,
      supplier_name: supplier ? supplier.supplier_name : 'Stock Awal (Tanpa Supplier)',
      available: qty,
    })
  }

  for (const list of suppliersByVariant.values()) {
    list.sort((a, b) => {
      if (a.supplier_id === null) return -1
      if (b.supplier_id === null) return 1
      return a.supplier_name.localeCompare(b.supplier_name)
    })
  }

  return { stockMap, stockBySupplier, suppliersByVariant }
}

/**
 * Validates cart items, aggregating quantities per (uniform_id, size_id, supplier_id)
 * so duplicate lines for the same item/supplier cannot bypass available stock.
 */
export function validateCartStock(items, stockBySupplier, stockMap, uniformMap, sizeMap) {
  if (!items || !items.length) return 'Tambahkan item terlebih dahulu'

  const aggregated = new Map()

  for (const it of items) {
    const qty = Number(it.qty)
    if (!it.uniform_id || !it.size_id || !Number.isFinite(qty) || qty <= 0) {
      return 'Item atau jumlah (Qty) tidak valid'
    }

    const hasExplicitSupp = it.supplier_id !== undefined
    const bucketKey = `${it.uniform_id}_${it.size_id}_${hasExplicitSupp ? (it.supplier_id ?? 'null') : '__ANY__'}`
    const prev = aggregated.get(bucketKey)
    aggregated.set(bucketKey, {
      uniform_id: Number(it.uniform_id),
      size_id: Number(it.size_id),
      supplier_id: it.supplier_id,
      hasExplicitSupp,
      requestedQty: (prev?.requestedQty || 0) + qty,
    })
  }

  for (const entry of aggregated.values()) {
    const varKey = `${entry.uniform_id}_${entry.size_id}`
    const available = entry.hasExplicitSupp
      ? stockBySupplier.get(`${varKey}_${entry.supplier_id ?? 'null'}`) || 0
      : stockMap.get(varKey) || 0

    if (entry.requestedQty > available) {
      const uName = uniformMap?.get(entry.uniform_id)?.uniform_name || `ID ${entry.uniform_id}`
      const sName = sizeMap?.get(entry.size_id)?.size_name || `ID ${entry.size_id}`
      return `Stok tidak cukup untuk ${uName} (${sName}): tersedia ${available}, diminta ${entry.requestedQty}`
    }
  }

  return ''
}

/**
 * Generates uniform_stock_txn deduction rows for a sale:
 * - When cartSnapshot is provided (checkout flow), consumes cart rows 1-to-1 so duplicate
 *   items from distinct suppliers keep their chosen supplier_id.
 * - When cartSnapshot is absent (History pending->paid flow), allocates across suppliers
 *   with positive live stock rather than hardcoding supplier_id: null.
 */
export function buildSaleStockDeductionRows({
  saleId,
  saleItems,
  cartSnapshot = null,
  stockBySupplier,
  suppliersByVariant,
  notes = 'penjualan seragam',
}) {
  const stockRows = []

  if (Array.isArray(cartSnapshot) && cartSnapshot.length > 0) {
    const remainingCart = cartSnapshot.map((c) => ({ ...c, _used: false }))

    for (const it of saleItems || []) {
      let match = remainingCart.find(
        (c) =>
          !c._used &&
          Number(c.uniform_id) === Number(it.uniform_id) &&
          Number(c.size_id) === Number(it.size_id) &&
          Number(c.qty) === Number(it.qty)
      )
      if (!match) {
        match = remainingCart.find(
          (c) =>
            !c._used &&
            Number(c.uniform_id) === Number(it.uniform_id) &&
            Number(c.size_id) === Number(it.size_id)
        )
      }

      const varKey = `${it.uniform_id}_${it.size_id}`
      let suppId = null
      if (match) {
        match._used = true
        suppId = match.supplier_id !== undefined ? match.supplier_id : null
      } else {
        const candidates = suppliersByVariant?.get(varKey) || []
        suppId = candidates.length > 0 ? candidates[0].supplier_id : null
      }

      stockRows.push({
        uniform_id: Number(it.uniform_id),
        size_id: Number(it.size_id),
        supplier_id: suppId,
        qty_delta: -Math.abs(Number(it.qty)),
        txn_type: 'sale',
        ref_table: 'uniform_sale',
        ref_id: saleId,
        notes,
      })
    }

    return stockRows
  }

  // History flow: allocate greedily from suppliers that actually have remaining live stock
  const remainingBySupplier = new Map(stockBySupplier || [])

  for (const it of saleItems || []) {
    let needed = Math.abs(Number(it.qty || 0))
    if (needed <= 0) continue

    const varKey = `${it.uniform_id}_${it.size_id}`
    const candidates = suppliersByVariant?.get(varKey) || []

    for (const cand of candidates) {
      if (needed <= 0) break
      const suppKey = `${varKey}_${cand.supplier_id ?? 'null'}`
      const avail = remainingBySupplier.get(suppKey) || 0
      if (avail <= 0) continue

      const take = Math.min(needed, avail)
      remainingBySupplier.set(suppKey, avail - take)
      needed -= take

      stockRows.push({
        uniform_id: Number(it.uniform_id),
        size_id: Number(it.size_id),
        supplier_id: cand.supplier_id ?? null,
        qty_delta: -take,
        txn_type: 'sale',
        ref_table: 'uniform_sale',
        ref_id: saleId,
        notes,
      })
    }

    // Fallback only if live stock was insufficient to cover the full pending sale qty
    if (needed > 0) {
      const fallbackSuppId = candidates.length > 0 ? (candidates[0].supplier_id ?? null) : null
      stockRows.push({
        uniform_id: Number(it.uniform_id),
        size_id: Number(it.size_id),
        supplier_id: fallbackSuppId,
        qty_delta: -needed,
        txn_type: 'sale',
        ref_table: 'uniform_sale',
        ref_id: saleId,
        notes,
      })
    }
  }

  return stockRows
}
