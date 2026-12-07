'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faShoppingCart, faClockRotateLeft, faChartBar, faSpinner,
  faCheckCircle, faExclamationTriangle, faTimesCircle, faShirt
} from '@fortawesome/free-solid-svg-icons'
import KwitansiModal from '@/components/KwitansiModal'
import DetailTransaksiModal from '@/components/DetailTransaksiModal'
import { canVoidTransactions, getUserData } from '@/lib/permissions'
import {
  buildSaleStockDeductionRows,
  buildStockIndexes,
  fetchAllRows,
  getLocalDateWIB,
  getLocalMonthWIB,
  getToneStyle,
  getWibDateRangeISO,
  validateCartStock,
} from './lib/uniformSalesHelpers'
import { exportUniformReportToExcel } from './lib/uniformExcelExport'
import SalesFormTab from './components/SalesFormTab'
import SalesHistoryTab from './components/SalesHistoryTab'
import SalesReportTab from './components/SalesReportTab'
import SalesActionModals from './components/SalesActionModals'

export default function UniformSalesPage() {
  const { theme, isDark } = useTheme()

  // ── Master Data States ─────────────────────────────────────────────────────
  const [allStudents, setAllStudents] = useState([])
  const [unitsList, setUnitsList] = useState([])
  const [allUniforms, setAllUniforms] = useState([]) // Includes inactive for legacy receipts/reports
  const [allSizes, setAllSizes] = useState([])       // Includes inactive for legacy receipts/reports
  const [suppliers, setSuppliers] = useState([])
  const [variants, setVariants] = useState([])
  const [stockTxns, setStockTxns] = useState([])
  const [loading, setLoading] = useState(true)

  // ── Auth / Permissions (SSR-safe) ──────────────────────────────────────────
  const [currentUser, setCurrentUser] = useState(null)
  const [hasVoidPermission, setHasVoidPermission] = useState(false)

  useEffect(() => {
    const ud = getUserData()
    setCurrentUser(ud)
    setHasVoidPermission(canVoidTransactions(ud))
  }, [])

  // ── UI Feedback States ─────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState('penjualan') // 'penjualan' | 'history' | 'laporan'
  const [error, setError] = useState('')
  const [notif, setNotif] = useState({ show: false, message: '', type: 'success' })

  const showNotification = useCallback((message, type = 'success') => {
    setNotif({ show: true, message, type })
    setTimeout(() => {
      setNotif((prev) => ({ ...prev, show: false }))
    }, 4000)
  }, [])

  // ── Checkout / Sales Form States ───────────────────────────────────────────
  const [selectedStudent, setSelectedStudent] = useState(null)
  const [items, setItems] = useState([])
  const [paymentMethod, setPaymentMethod] = useState('transfer')
  const [receiptFile, setReceiptFile] = useState(null)
  const [pickupDate, setPickupDate] = useState(() => getLocalDateWIB())
  const [saving, setSaving] = useState(false)

  // Confirm Payment Modal State (carries exact saleId & cart snapshot)
  const [showConfirm, setShowConfirm] = useState(false)
  const [pendingConfirmSale, setPendingConfirmSale] = useState(null)

  // ── History States ─────────────────────────────────────────────────────────
  const [salesHistory, setSalesHistory] = useState([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  // Print Modals State
  const [showKwitansi, setShowKwitansi] = useState(false)
  const [selectedSaleForKwitansi, setSelectedSaleForKwitansi] = useState(null)
  const [kwitansiItems, setKwitansiItems] = useState([])

  const [showDetail, setShowDetail] = useState(false)
  const [selectedSaleForDetail, setSelectedSaleForDetail] = useState(null)
  const [detailItems, setDetailItems] = useState([])

  // History Action Modals State
  const [showHistoryMarkPaidModal, setShowHistoryMarkPaidModal] = useState(false)
  const [selectedSaleForMarkPaid, setSelectedSaleForMarkPaid] = useState(null)
  const [historyMarkPaidDate, setHistoryMarkPaidDate] = useState(() => getLocalDateWIB())

  const [showVoidModal, setShowVoidModal] = useState(false)
  const [selectedSaleForVoid, setSelectedSaleForVoid] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [voiding, setVoiding] = useState(false)

  const [showPickupModal, setShowPickupModal] = useState(false)
  const [selectedSaleForPickup, setSelectedSaleForPickup] = useState(null)
  const [historyPickupDate, setHistoryPickupDate] = useState(() => getLocalDateWIB())
  const [markingPickup, setMarkingPickup] = useState(false)

  const [showEditPickupModal, setShowEditPickupModal] = useState(false)
  const [selectedSaleForEditPickup, setSelectedSaleForEditPickup] = useState(null)
  const [editPickupDate, setEditPickupDate] = useState('')
  const [updatingPickup, setUpdatingPickup] = useState(false)

  const [showEditReceiptModal, setShowEditReceiptModal] = useState(false)
  const [selectedSaleForEditReceipt, setSelectedSaleForEditReceipt] = useState(null)
  const [newReceiptFile, setNewReceiptFile] = useState(null)
  const [updatingReceipt, setUpdatingReceipt] = useState(false)

  const [showNoteModal, setShowNoteModal] = useState(false)
  const [selectedSaleForNote, setSelectedSaleForNote] = useState(null)
  const [noteEdit, setNoteEdit] = useState('')
  const [savingNote, setSavingNote] = useState(false)

  // ── Laporan States ─────────────────────────────────────────────────────────
  const [reportPeriod, setReportPeriod] = useState('month')
  const [reportMonth, setReportMonth] = useState(() => getLocalMonthWIB())
  const [reportStartDate, setReportStartDate] = useState('')
  const [reportEndDate, setReportEndDate] = useState('')
  const [reportData, setReportData] = useState([])
  const [reportSummary, setReportSummary] = useState({
    total_sales: 0,
    total_amount: 0,
    total_cost: 0,
    total_profit: 0,
    total_items: 0,
    paid_count: 0,
    pending_count: 0,
  })
  const [loadingReport, setLoadingReport] = useState(false)
  const [exportingExcel, setExportingExcel] = useState(false)
  const [exportProgress, setExportProgress] = useState('')

  // ── Derived O(1) Lookups ───────────────────────────────────────────────────
  const activeUniforms = useMemo(
    () => allUniforms.filter((u) => u.is_active),
    [allUniforms]
  )
  const activeSizes = useMemo(
    () => allSizes.filter((s) => s.is_active),
    [allSizes]
  )
  const unitMap = useMemo(
    () => new Map(unitsList.map((u) => [u.unit_id, u.unit_name])),
    [unitsList]
  )
  const allUniformMap = useMemo(
    () => new Map(allUniforms.map((u) => [u.uniform_id, u])),
    [allUniforms]
  )
  const allSizeMap = useMemo(
    () => new Map(allSizes.map((s) => [s.size_id, s])),
    [allSizes]
  )
  const variantMap = useMemo(() => {
    const m = new Map()
    for (const v of variants) {
      m.set(`${v.uniform_id}_${v.size_id}`, v)
    }
    return m
  }, [variants])

  const { stockMap, stockBySupplier, suppliersByVariant } = useMemo(
    () => buildStockIndexes(stockTxns, suppliers),
    [stockTxns, suppliers]
  )

  // ── Data Fetching Helpers ──────────────────────────────────────────────────
  const fetchFullStockTxns = useCallback(async () => {
    return fetchAllRows((from, to) =>
      supabase
        .from('uniform_stock_txn')
        .select('txn_id, uniform_id, size_id, supplier_id, qty_delta')
        .order('txn_id', { ascending: true })
        .range(from, to)
    )
  }, [])

  const refreshStock = useCallback(async () => {
    const txns = await fetchFullStockTxns()
    setStockTxns(txns)
    return txns
  }, [fetchFullStockTxns])

  useEffect(() => {
    const fetchInitialData = async () => {
      setLoading(true)
      try {
        const { data: roleData, error: roleErr } = await supabase
          .from('role')
          .select('role_id')
          .eq('role_name', 'Student')
          .single()

        if (roleErr) throw roleErr
        const studentRoleId = roleData?.role_id

        const [
          studentRows,
          unitsRes,
          uniformsRes,
          sizesRes,
          variantsRows,
          suppRes,
          allStockData,
        ] = await Promise.all([
          fetchAllRows((from, to) =>
            supabase
              .from('users')
              .select(
                'user_id, user_nama_depan, user_nama_belakang, user_unit_id, user_manual_picture'
              )
              .eq('user_role_id', studentRoleId)
              .eq('is_active', true)
              .order('user_nama_depan', { ascending: true })
              .order('user_id', { ascending: true })
              .range(from, to)
          ),
          supabase.from('unit').select('unit_id, unit_name'),
          // Load ALL uniforms & sizes (including inactive) so history receipts never lose old item names
          supabase
            .from('uniform')
            .select('uniform_id, uniform_name, is_universal, is_active, uniform_unit(unit_id)')
            .order('uniform_name'),
          supabase.from('uniform_size').select('*').order('display_order'),
          fetchAllRows((from, to) =>
            supabase
              .from('uniform_variant')
              .select('uniform_id, size_id, hpp, price')
              .order('uniform_id', { ascending: true })
              .order('size_id', { ascending: true })
              .range(from, to)
          ),
          supabase.from('uniform_supplier').select('*').order('supplier_name'),
          fetchFullStockTxns(),
        ])

        if (unitsRes.error) throw unitsRes.error
        if (uniformsRes.error) throw uniformsRes.error
        if (sizesRes.error) throw sizesRes.error
        if (suppRes.error) throw suppRes.error

        const localUnitMap = new Map((unitsRes.data || []).map((u) => [u.unit_id, u.unit_name]))
        const formattedStudents = (studentRows || []).map((u) => ({
          user_id: u.user_id,
          user_name: `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim(),
          user_nama_depan: u.user_nama_depan,
          user_nama_belakang: u.user_nama_belakang,
          user_unit_id: u.user_unit_id,
          user_unit_name: localUnitMap.get(u.user_unit_id) || '-',
          user_photo: u.user_manual_picture || null,
        }))

        setAllStudents(formattedStudents)
        setUnitsList(unitsRes.data || [])
        setAllUniforms(uniformsRes.data || [])
        setAllSizes(sizesRes.data || [])
        setVariants(variantsRows || [])
        setSuppliers(suppRes.data || [])
        setStockTxns(allStockData || [])
      } catch (e) {
        console.error('Error loading uniform sales initial data:', e)
        setError(e.message)
      } finally {
        setLoading(false)
      }
    }

    fetchInitialData()
  }, [fetchFullStockTxns])

  // ── Cart Handlers ──────────────────────────────────────────────────────────
  const handleSelectStudent = (student) => {
    setSelectedStudent(student)
    setItems([])
    setError('')
  }

  const handleClearStudent = () => {
    setSelectedStudent(null)
    setItems([])
    setError('')
  }

  const addItem = (newItem) => {
    setItems((prev) => [...prev, newItem])
  }

  const updateItem = (idx, patch) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
  }

  const removeItem = (idx) => {
    setItems((prev) => prev.filter((_, i) => i !== idx))
  }

  const totals = useMemo(() => {
    const amount = items.reduce((sum, it) => sum + Number(it.qty || 0) * Number(it.unit_price || 0), 0)
    const cost = items.reduce((sum, it) => sum + Number(it.qty || 0) * Number(it.unit_hpp || 0), 0)
    return { amount, cost }
  }, [items])

  // ── Receipt Upload Helper ──────────────────────────────────────────────────
  const uploadReceiptFile = async (saleId, file) => {
    if (!file) return null
    const ext = file.name.split('.').pop() || 'jpg'
    const path = `${saleId}/${Date.now()}.${ext}`
    const { error: uploadErr } = await supabase.storage
      .from('uniform-receipts')
      .upload(path, file, { cacheControl: '3600', upsert: false })
    if (uploadErr) throw uploadErr
    const { data: pub } = supabase.storage.from('uniform-receipts').getPublicUrl(path)
    return pub?.publicUrl || null
  }

  // ── Create Sale ────────────────────────────────────────────────────────────
  const createSale = async () => {
    if (!selectedStudent) {
      setError('Pilih siswa terlebih dahulu')
      return
    }
    const validationError = validateCartStock(
      items,
      stockBySupplier,
      stockMap,
      allUniformMap,
      allSizeMap
    )
    if (validationError) {
      setError(validationError)
      return
    }

    setSaving(true)
    setError('')

    try {
      const processedBy = parseInt(localStorage.getItem('kr_id'), 10) || null
      const isFree = paymentMethod === 'free'
      const cartSnapshot = items.map((it) => ({ ...it }))
      const totalAmount = isFree ? 0 : totals.amount
      const totalCost = totals.cost
      const effectivePickupDate = pickupDate || getLocalDateWIB()

      // 1) Insert sale header
      const { data: sale, error: saleErr } = await supabase
        .from('uniform_sale')
        .insert([
          {
            user_id: Number(selectedStudent.user_id),
            unit_id: Number(selectedStudent.user_unit_id),
            status: isFree ? 'paid' : 'pending',
            payment_method: paymentMethod,
            total_amount: totalAmount,
            total_cost: totalCost,
            processed_by: processedBy,
            ...(isFree ? { pickup_date: effectivePickupDate } : {}),
          },
        ])
        .select('*')
        .single()

      if (saleErr) throw saleErr
      const saleId = sale.sale_id

      // 2) Upload receipt if transfer + file provided
      if (paymentMethod === 'transfer' && receiptFile) {
        const receiptUrl = await uploadReceiptFile(saleId, receiptFile)
        if (receiptUrl) {
          await supabase
            .from('uniform_sale')
            .update({ receipt_url: receiptUrl })
            .eq('sale_id', saleId)
        }
      }

      // 3) Insert sale items
      const payloadItems = cartSnapshot.map((it) => {
        const variant = variantMap.get(`${it.uniform_id}_${it.size_id}`)
        const price = isFree
          ? 0
          : it.unit_price !== null && it.unit_price !== undefined && it.unit_price !== ''
          ? Number(it.unit_price)
          : variant?.price || 0
        const hpp =
          it.unit_hpp !== null && it.unit_hpp !== undefined && it.unit_hpp !== ''
            ? Number(it.unit_hpp)
            : variant?.hpp || 0
        return {
          sale_id: saleId,
          uniform_id: Number(it.uniform_id),
          size_id: Number(it.size_id),
          qty: Number(it.qty),
          unit_price: price,
          unit_hpp: hpp,
          subtotal: Number(it.qty) * price,
        }
      })

      const { error: itemErr } = await supabase.from('uniform_sale_item').insert(payloadItems)
      if (itemErr) throw itemErr

      if (isFree) {
        // Deduct stock immediately with exact supplier per cart line
        const stockRows = buildSaleStockDeductionRows({
          saleId,
          saleItems: payloadItems,
          cartSnapshot,
          stockBySupplier,
          suppliersByVariant,
          notes: 'promo free seragam',
        })
        if (stockRows.length > 0) {
          const { error: stErr } = await supabase.from('uniform_stock_txn').insert(stockRows)
          if (stErr) throw stErr
        }

        await refreshStock()

        setKwitansiItems(payloadItems)
        setSelectedSaleForKwitansi({
          ...sale,
          status: 'paid',
          pickup_date: effectivePickupDate,
          user_name: selectedStudent.user_name || 'Unknown',
          unit_name: selectedStudent.user_unit_name || '-',
        })
        setShowKwitansi(true)

        setItems([])
        setReceiptFile(null)
        setPickupDate(getLocalDateWIB())
        showNotification(`Transaksi promo free #${saleId} berhasil diproses.`)
        return
      }

      // Non-free: bind exact saleId & cartSnapshot to confirm modal and clear cart so closing modal never creates duplicates
      const itemCount = payloadItems.reduce((sum, it) => sum + Number(it.qty || 0), 0)
      setPendingConfirmSale({
        saleId,
        totalAmount,
        totalCost,
        studentName: selectedStudent.user_name,
        unitName: selectedStudent.user_unit_name || '-',
        itemCount,
        cartSnapshot,
        saleItems: payloadItems,
        pickupDate: effectivePickupDate,
      })
      setItems([])
      setReceiptFile(null)
      setShowConfirm(true)
    } catch (e) {
      console.error('Error creating uniform sale:', e)
      setError(e.message || 'Gagal menyimpan transaksi')
      showNotification('Gagal menyimpan transaksi: ' + e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  // ── Mark Paid immediately from Checkout Confirm Modal ──────────────────────
  const markPaid = async () => {
    if (!pendingConfirmSale?.saleId) return
    setSaving(true)
    setError('')

    const saleId = pendingConfirmSale.saleId
    try {
      // Guard against duplicate sale stock deduction
      const { data: existingTxns, error: exErr } = await supabase
        .from('uniform_stock_txn')
        .select('txn_id')
        .eq('txn_type', 'sale')
        .eq('ref_table', 'uniform_sale')
        .eq('ref_id', saleId)
        .limit(1)
      if (exErr) throw exErr
      if (existingTxns && existingTxns.length > 0) {
        throw new Error(`Stok untuk transaksi #${saleId} sudah pernah dipotong.`)
      }

      // Atomic pending -> paid update
      const { data: updatedRows, error: updErr } = await supabase
        .from('uniform_sale')
        .update({
          status: 'paid',
          pickup_date: pendingConfirmSale.pickupDate || null,
          updated_at: new Date().toISOString(),
        })
        .eq('sale_id', saleId)
        .eq('status', 'pending')
        .eq('is_voided', false)
        .select('*')

      if (updErr) throw updErr
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error(`Transaksi #${saleId} sudah diproses atau dibatalkan sebelumnya.`)
      }
      const updatedSale = updatedRows[0]

      const stockRows = buildSaleStockDeductionRows({
        saleId,
        saleItems: pendingConfirmSale.saleItems,
        cartSnapshot: pendingConfirmSale.cartSnapshot,
        stockBySupplier,
        suppliersByVariant,
        notes: 'penjualan seragam',
      })

      if (stockRows.length > 0) {
        const { error: stErr } = await supabase.from('uniform_stock_txn').insert(stockRows)
        if (stErr) {
          // Rollback sale status so stock & status remain consistent
          await supabase
            .from('uniform_sale')
            .update({ status: 'pending', pickup_date: null })
            .eq('sale_id', saleId)
          throw stErr
        }
      }

      await refreshStock()

      setKwitansiItems(pendingConfirmSale.saleItems || [])
      setSelectedSaleForKwitansi({
        ...updatedSale,
        status: 'paid',
        user_name: pendingConfirmSale.studentName || 'Unknown',
        unit_name: pendingConfirmSale.unitName || '-',
      })

      setShowConfirm(false)
      setPendingConfirmSale(null)
      setPickupDate(getLocalDateWIB())
      setShowKwitansi(true)
      showNotification(`Transaksi #${saleId} berhasil ditandai Lunas.`)
    } catch (e) {
      console.error('Error marking sale paid:', e)
      setError(e.message)
      showNotification('Gagal menandai lunas: ' + e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  // ── Fetch Sales History (Full Pagination, Immune to 1,000-row limit) ───────
  const fetchSalesHistory = useCallback(async () => {
    setLoadingHistory(true)
    setError('')
    try {
      const sales = await fetchAllRows((from, to) =>
        supabase
          .from('uniform_sale')
          .select(
            'sale_id, user_id, unit_id, sale_date, status, payment_method, receipt_url, total_amount, total_cost, created_at, updated_at, is_voided, voided_at, voided_by, void_reason, pickup_date, processed_by, note'
          )
          .order('sale_id', { ascending: false })
          .range(from, to)
      )

      if (sales.length === 0) {
        setSalesHistory([])
        return
      }

      const userIds = [...new Set(sales.map((s) => s.user_id).filter(Boolean))]
      const processedByIds = [...new Set(sales.map((s) => s.processed_by).filter(Boolean))]
      const allUserIds = [...new Set([...userIds, ...processedByIds])]

      // Fetch users in chunks of 200
      let usersData = []
      for (let i = 0; i < allUserIds.length; i += 200) {
        const chunk = allUserIds.slice(i, i + 200)
        const { data: uBatch, error: uErr } = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang, user_manual_picture')
          .in('user_id', chunk)
        if (uErr) throw uErr
        if (uBatch) usersData = usersData.concat(uBatch)
      }

      const userMap = new Map(
        usersData.map((u) => [
          u.user_id,
          {
            name: `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim(),
            photo: u.user_manual_picture || null,
          },
        ])
      )

      // Fetch items in chunks of 150 sale_ids WITH inner fetchAllRows per chunk (avoids 1,000-row cap)
      const saleIds = sales.map((s) => s.sale_id)
      let allItems = []
      for (let i = 0; i < saleIds.length; i += 150) {
        const chunkIds = saleIds.slice(i, i + 150)
        const chunkItems = await fetchAllRows((from, to) =>
          supabase
            .from('uniform_sale_item')
            .select('item_id, sale_id, uniform_id, size_id, qty, unit_price, subtotal')
            .in('sale_id', chunkIds)
            .order('item_id', { ascending: true })
            .range(from, to)
        )
        allItems = allItems.concat(chunkItems)
      }

      const itemsBySale = new Map()
      for (const item of allItems) {
        if (!itemsBySale.has(item.sale_id)) {
          itemsBySale.set(item.sale_id, [])
        }
        itemsBySale.get(item.sale_id).push(item)
      }

      const enrichedSales = sales.map((s) => {
        const saleItemList = itemsBySale.get(s.sale_id) || []
        return {
          ...s,
          user_name: userMap.get(s.user_id)?.name || 'Unknown',
          user_photo: userMap.get(s.user_id)?.photo || null,
          unit_name: unitMap.get(s.unit_id) || '-',
          processed_by_name: s.processed_by
            ? userMap.get(s.processed_by)?.name || 'Unknown'
            : null,
          items: saleItemList,
          item_count: saleItemList.reduce((sum, i) => sum + Number(i.qty || 0), 0),
        }
      })

      setSalesHistory(enrichedSales)
    } catch (e) {
      console.error('Error fetching sales history:', e)
      setError('Gagal memuat riwayat penjualan: ' + e.message)
      showNotification('Gagal memuat riwayat penjualan: ' + e.message, 'error')
    } finally {
      setLoadingHistory(false)
    }
  }, [unitMap, showNotification])

  useEffect(() => {
    if (activeTab === 'history') {
      fetchSalesHistory()
    }
  }, [activeTab, fetchSalesHistory])

  // ── Print Kwitansi & Detail Handlers ───────────────────────────────────────
  const handlePrintKwitansi = async (sale) => {
    try {
      const { data: saleItems, error: itemsErr } = await supabase
        .from('uniform_sale_item')
        .select('*')
        .eq('sale_id', sale.sale_id)
      if (itemsErr) throw itemsErr

      setKwitansiItems(saleItems || [])
      setSelectedSaleForKwitansi(sale)
      setShowKwitansi(true)
    } catch (e) {
      console.error('Error fetching kwitansi items:', e)
      showNotification('Gagal memuat detail penjualan: ' + e.message, 'error')
    }
  }

  const handlePrintDetail = async (sale) => {
    try {
      const { data: saleItems, error: itemsErr } = await supabase
        .from('uniform_sale_item')
        .select('*')
        .eq('sale_id', sale.sale_id)
      if (itemsErr) throw itemsErr

      setDetailItems(saleItems || [])
      setSelectedSaleForDetail(sale)
      setShowDetail(true)
    } catch (e) {
      console.error('Error fetching detail items:', e)
      showNotification('Gagal memuat detail transaksi: ' + e.message, 'error')
    }
  }

  // ── History: Mark Pending Sale as Paid (Supplier-Aware & Atomic) ───────────
  const handleConfirmHistoryMarkPaid = async () => {
    const sale = selectedSaleForMarkPaid
    if (!sale) return

    setSaving(true)
    setError('')

    try {
      const [saleItemsRes, existingTxnRes, latestTxns] = await Promise.all([
        supabase.from('uniform_sale_item').select('*').eq('sale_id', sale.sale_id),
        supabase
          .from('uniform_stock_txn')
          .select('txn_id')
          .eq('txn_type', 'sale')
          .eq('ref_table', 'uniform_sale')
          .eq('ref_id', sale.sale_id)
          .limit(1),
        fetchFullStockTxns(),
      ])

      if (saleItemsRes.error) throw saleItemsRes.error
      if (existingTxnRes.error) throw existingTxnRes.error
      if (existingTxnRes.data && existingTxnRes.data.length > 0) {
        throw new Error(`Stok untuk transaksi #${sale.sale_id} sudah pernah dipotong sebelumnya.`)
      }

      const saleItems = saleItemsRes.data || []
      const { stockBySupplier: freshBySupp, suppliersByVariant: freshSuppByVar } = buildStockIndexes(
        latestTxns,
        suppliers
      )

      const nowIso = new Date().toISOString()
      const nextPickupDate = historyMarkPaidDate || sale.pickup_date || null

      // Atomic status transition pending -> paid
      const { data: updatedRows, error: updErr } = await supabase
        .from('uniform_sale')
        .update({
          status: 'paid',
          pickup_date: nextPickupDate,
          updated_at: nowIso,
        })
        .eq('sale_id', sale.sale_id)
        .eq('status', 'pending')
        .eq('is_voided', false)
        .select('*')

      if (updErr) throw updErr
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error(`Transaksi #${sale.sale_id} sudah tidak berstatus Pending.`)
      }
      const updatedSale = updatedRows[0]

      const stockRows = buildSaleStockDeductionRows({
        saleId: sale.sale_id,
        saleItems,
        cartSnapshot: null,
        stockBySupplier: freshBySupp,
        suppliersByVariant: freshSuppByVar,
        notes: 'penjualan seragam',
      })

      if (stockRows.length > 0) {
        const { error: stErr } = await supabase.from('uniform_stock_txn').insert(stockRows)
        if (stErr) {
          // Rollback pending status
          await supabase
            .from('uniform_sale')
            .update({ status: 'pending', pickup_date: sale.pickup_date || null })
            .eq('sale_id', sale.sale_id)
          throw stErr
        }
      }

      await refreshStock()

      // Patch salesHistory locally (avoid full history refetch)
      setSalesHistory((prev) =>
        prev.map((row) =>
          row.sale_id === sale.sale_id
            ? {
                ...row,
                status: 'paid',
                pickup_date: updatedSale.pickup_date,
                updated_at: updatedSale.updated_at,
              }
            : row
        )
      )

      setShowHistoryMarkPaidModal(false)
      setSelectedSaleForMarkPaid(null)

      setKwitansiItems(saleItems)
      setSelectedSaleForKwitansi({
        ...sale,
        status: 'paid',
        pickup_date: updatedSale.pickup_date,
      })
      setShowKwitansi(true)
      showNotification(`Transaksi #${sale.sale_id} berhasil ditandai Lunas.`)
    } catch (e) {
      console.error('Error marking history sale paid:', e)
      setError('Gagal menandai lunas: ' + e.message)
      showNotification('Gagal menandai lunas: ' + e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  // ── History: Targeted Field Updates (No Full Refetch) ──────────────────────
  const handleMarkAsPickedUp = async () => {
    if (!selectedSaleForPickup || !historyPickupDate) return
    setMarkingPickup(true)
    setError('')

    try {
      const updatedAt = new Date().toISOString()
      const { error: updateErr } = await supabase
        .from('uniform_sale')
        .update({ pickup_date: historyPickupDate, updated_at: updatedAt })
        .eq('sale_id', selectedSaleForPickup.sale_id)

      if (updateErr) throw updateErr

      const targetId = selectedSaleForPickup.sale_id
      setSalesHistory((prev) =>
        prev.map((row) =>
          row.sale_id === targetId
            ? { ...row, pickup_date: historyPickupDate, updated_at: updatedAt }
            : row
        )
      )
      setShowPickupModal(false)
      setSelectedSaleForPickup(null)
      setHistoryPickupDate(getLocalDateWIB())
      showNotification(`Tanggal pengambilan transaksi #${targetId} disimpan.`)
    } catch (e) {
      console.error('Error marking pickup:', e)
      showNotification('Gagal menandai pengambilan: ' + e.message, 'error')
    } finally {
      setMarkingPickup(false)
    }
  }

  const handleUpdatePickupDate = async () => {
    if (!selectedSaleForEditPickup || !editPickupDate) return
    setUpdatingPickup(true)
    setError('')

    try {
      const updatedAt = new Date().toISOString()
      const { error: updateErr } = await supabase
        .from('uniform_sale')
        .update({ pickup_date: editPickupDate, updated_at: updatedAt })
        .eq('sale_id', selectedSaleForEditPickup.sale_id)

      if (updateErr) throw updateErr

      const targetId = selectedSaleForEditPickup.sale_id
      setSalesHistory((prev) =>
        prev.map((row) =>
          row.sale_id === targetId
            ? { ...row, pickup_date: editPickupDate, updated_at: updatedAt }
            : row
        )
      )
      setShowEditPickupModal(false)
      setSelectedSaleForEditPickup(null)
      setEditPickupDate('')
      showNotification(`Tanggal pengambilan transaksi #${targetId} diperbarui.`)
    } catch (e) {
      console.error('Error updating pickup date:', e)
      showNotification('Gagal memperbarui tanggal pengambilan: ' + e.message, 'error')
    } finally {
      setUpdatingPickup(false)
    }
  }

  const handleUpdateReceipt = async () => {
    if (!selectedSaleForEditReceipt || !newReceiptFile) return
    setUpdatingReceipt(true)
    setError('')

    try {
      const targetId = selectedSaleForEditReceipt.sale_id
      const receiptUrl = await uploadReceiptFile(targetId, newReceiptFile)
      const updatedAt = new Date().toISOString()

      const { error: updateErr } = await supabase
        .from('uniform_sale')
        .update({ receipt_url: receiptUrl, updated_at: updatedAt })
        .eq('sale_id', targetId)

      if (updateErr) throw updateErr

      setSalesHistory((prev) =>
        prev.map((row) =>
          row.sale_id === targetId
            ? { ...row, receipt_url: receiptUrl, updated_at: updatedAt }
            : row
        )
      )
      setShowEditReceiptModal(false)
      setSelectedSaleForEditReceipt(null)
      setNewReceiptFile(null)
      showNotification(`Bukti transfer transaksi #${targetId} berhasil diperbarui.`)
    } catch (e) {
      console.error('Error updating receipt:', e)
      showNotification('Gagal mengupload bukti transfer: ' + e.message, 'error')
    } finally {
      setUpdatingReceipt(false)
    }
  }

  const handleSaveNote = async () => {
    if (!selectedSaleForNote) return
    setSavingNote(true)
    setError('')

    try {
      const targetId = selectedSaleForNote.sale_id
      const cleanedNote = noteEdit.trim() || null
      const { error: noteErr } = await supabase
        .from('uniform_sale')
        .update({ note: cleanedNote })
        .eq('sale_id', targetId)

      if (noteErr) throw noteErr

      setSalesHistory((prev) =>
        prev.map((row) => (row.sale_id === targetId ? { ...row, note: cleanedNote } : row))
      )
      setShowNoteModal(false)
      setSelectedSaleForNote(null)
      setNoteEdit('')
      showNotification(`Catatan transaksi #${targetId} berhasil disimpan.`)
    } catch (e) {
      console.error('Error saving note:', e)
      showNotification('Gagal menyimpan catatan: ' + e.message, 'error')
    } finally {
      setSavingNote(false)
    }
  }

  // ── History: Void Sale (Atomic Lock + Exact Per-Txn Stock Reversal + Refresh) ──
  const handleVoidSale = async () => {
    if (!selectedSaleForVoid || !voidReason.trim()) {
      setError('Alasan pembatalan harus diisi')
      return
    }

    setVoiding(true)
    setError('')

    try {
      const targetId = selectedSaleForVoid.sale_id
      const ud = currentUser || getUserData() || {}
      const userName = `${ud.user_nama_depan || ''} ${ud.user_nama_belakang || ''}`.trim()

      const [freshSaleRes, originalTxnsRes, existingVoidRes] = await Promise.all([
        supabase
          .from('uniform_sale')
          .select('sale_id, is_voided, status')
          .eq('sale_id', targetId)
          .single(),
        supabase
          .from('uniform_stock_txn')
          .select('uniform_id, size_id, supplier_id, qty_delta')
          .eq('txn_type', 'sale')
          .eq('ref_table', 'uniform_sale')
          .eq('ref_id', targetId),
        supabase
          .from('uniform_stock_txn')
          .select('txn_id')
          .eq('txn_type', 'void')
          .eq('ref_table', 'uniform_sale')
          .eq('ref_id', targetId)
          .limit(1),
      ])

      if (freshSaleRes.error) throw freshSaleRes.error
      if (originalTxnsRes.error) throw originalTxnsRes.error
      if (existingVoidRes.error) throw existingVoidRes.error

      if (freshSaleRes.data?.is_voided) {
        throw new Error('Transaksi ini sudah pernah dibatalkan (void).')
      }

      const voidedAt = new Date().toISOString()
      const cleanedReason = voidReason.trim()

      // Atomic void update conditioned on is_voided = false
      const { data: voidedRows, error: updateErr } = await supabase
        .from('uniform_sale')
        .update({
          is_voided: true,
          voided_at: voidedAt,
          voided_by: userName,
          void_reason: cleanedReason,
        })
        .eq('sale_id', targetId)
        .eq('is_voided', false)
        .select('sale_id')

      if (updateErr) throw updateErr
      if (!voidedRows || voidedRows.length === 0) {
        throw new Error('Transaksi sudah dibatalkan oleh pengguna lain.')
      }

      const originalTxns = originalTxnsRes.data || []
      const hasExistingVoidTxn = (existingVoidRes.data || []).length > 0
      const hasDeductedStock =
        originalTxns.length > 0 && freshSaleRes.data?.status === 'paid' && !hasExistingVoidTxn

      if (hasDeductedStock) {
        // Reverse every original sale stock ledger row 1-to-1 so multi-supplier splits restore cleanly
        const reverseTransactions = originalTxns.map((txn) => ({
          uniform_id: txn.uniform_id,
          size_id: txn.size_id,
          qty_delta: Math.abs(Number(txn.qty_delta)),
          txn_type: 'void',
          ref_table: 'uniform_sale',
          ref_id: targetId,
          supplier_id: txn.supplier_id ?? null,
          notes: `Void sale #${targetId}: ${cleanedReason}`,
          created_at: voidedAt,
        }))

        if (reverseTransactions.length > 0) {
          const { error: insertTxnErr } = await supabase
            .from('uniform_stock_txn')
            .insert(reverseTransactions)
          if (insertTxnErr) throw insertTxnErr
        }
      }

      await refreshStock()

      setSalesHistory((prev) =>
        prev.map((row) =>
          row.sale_id === targetId
            ? {
                ...row,
                is_voided: true,
                voided_at: voidedAt,
                voided_by: userName,
                void_reason: cleanedReason,
              }
            : row
        )
      )

      setShowVoidModal(false)
      setSelectedSaleForVoid(null)
      setVoidReason('')

      showNotification(
        hasDeductedStock
          ? `Transaksi #${targetId} dibatalkan dan stok telah dikembalikan.`
          : `Transaksi #${targetId} dibatalkan (tanpa perubahan stok).`
      )
    } catch (e) {
      console.error('Error voiding sale:', e)
      setError('Gagal membatalkan transaksi: ' + e.message)
      showNotification('Gagal membatalkan transaksi: ' + e.message, 'error')
    } finally {
      setVoiding(false)
    }
  }

  // ── Fetch Sales Report (Accurate WIB Range + Full Pagination) ──────────────
  const fetchSalesReport = useCallback(async () => {
    setLoadingReport(true)
    setError('')

    try {
      if (reportPeriod === 'custom') {
        if (!reportStartDate || !reportEndDate) {
          setError('Pilih tanggal mulai dan tanggal akhir')
          return
        }
        if (reportStartDate > reportEndDate) {
          setError('Tanggal mulai tidak boleh melebihi tanggal akhir')
          return
        }
      }

      const { startISO, endISO } = getWibDateRangeISO(
        reportPeriod,
        reportMonth,
        reportStartDate,
        reportEndDate
      )

      const sales = await fetchAllRows((from, to) =>
        supabase
          .from('uniform_sale')
          .select(
            'sale_id, user_id, unit_id, sale_date, status, payment_method, receipt_url, total_amount, total_cost, is_voided, pickup_date, processed_by'
          )
          .gte('sale_date', startISO)
          .lte('sale_date', endISO)
          .eq('is_voided', false)
          .order('sale_date', { ascending: false })
          .order('sale_id', { ascending: false })
          .range(from, to)
      )

      if (sales.length === 0) {
        setReportData([])
        setReportSummary({
          total_sales: 0,
          total_amount: 0,
          total_cost: 0,
          total_profit: 0,
          total_items: 0,
          paid_count: 0,
          pending_count: 0,
        })
        return
      }

      const userIds = [...new Set(sales.map((s) => s.user_id).filter(Boolean))]
      const processedByIds = [...new Set(sales.map((s) => s.processed_by).filter(Boolean))]
      const allUserIds = [...new Set([...userIds, ...processedByIds])]

      let usersData = []
      for (let i = 0; i < allUserIds.length; i += 200) {
        const chunk = allUserIds.slice(i, i + 200)
        const { data: uBatch, error: uErr } = await supabase
          .from('users')
          .select('user_id, user_nama_depan, user_nama_belakang')
          .in('user_id', chunk)
        if (uErr) throw uErr
        if (uBatch) usersData = usersData.concat(uBatch)
      }

      const userMap = new Map(
        usersData.map((u) => [
          u.user_id,
          `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim(),
        ])
      )

      const saleIds = sales.map((s) => s.sale_id)
      let allItems = []
      for (let i = 0; i < saleIds.length; i += 150) {
        const chunkIds = saleIds.slice(i, i + 150)
        const chunkItems = await fetchAllRows((from, to) =>
          supabase
            .from('uniform_sale_item')
            .select('item_id, sale_id, uniform_id, size_id, qty, unit_price')
            .in('sale_id', chunkIds)
            .order('item_id', { ascending: true })
            .range(from, to)
        )
        allItems = allItems.concat(chunkItems)
      }

      const itemsBySale = new Map()
      const itemDetailsBySale = new Map()

      for (const item of allItems) {
        itemsBySale.set(item.sale_id, (itemsBySale.get(item.sale_id) || 0) + Number(item.qty || 0))
        if (!itemDetailsBySale.has(item.sale_id)) {
          itemDetailsBySale.set(item.sale_id, [])
        }
        itemDetailsBySale.get(item.sale_id).push({
          uniform_name: allUniformMap.get(item.uniform_id)?.uniform_name || 'Unknown',
          size_name: allSizeMap.get(item.size_id)?.size_name || '-',
          qty: item.qty,
          unit_price: item.unit_price,
        })
      }

      const enrichedSales = sales.map((s) => ({
        ...s,
        user_name: userMap.get(s.user_id) || 'Unknown',
        unit_name: unitMap.get(s.unit_id) || '-',
        processed_by_name: s.processed_by ? userMap.get(s.processed_by) || 'Unknown' : null,
        item_count: itemsBySale.get(s.sale_id) || 0,
        item_details: itemDetailsBySale.get(s.sale_id) || [],
      }))

      const totalAmount = enrichedSales.reduce((sum, s) => sum + Number(s.total_amount || 0), 0)
      const totalCost = enrichedSales.reduce((sum, s) => sum + Number(s.total_cost || 0), 0)
      const totalItems = enrichedSales.reduce((sum, s) => sum + Number(s.item_count || 0), 0)

      setReportData(enrichedSales)
      setReportSummary({
        total_sales: enrichedSales.length,
        total_amount: totalAmount,
        total_cost: totalCost,
        total_profit: totalAmount - totalCost,
        total_items: totalItems,
        pending_count: enrichedSales.filter((s) => s.status === 'pending').length,
        paid_count: enrichedSales.filter((s) => s.status === 'paid').length,
      })
    } catch (e) {
      console.error('Error fetching sales report:', e)
      setError('Gagal memuat laporan: ' + e.message)
      showNotification('Gagal memuat laporan: ' + e.message, 'error')
    } finally {
      setLoadingReport(false)
    }
  }, [
    reportPeriod,
    reportMonth,
    reportStartDate,
    reportEndDate,
    unitMap,
    allUniformMap,
    allSizeMap,
    showNotification,
  ])

  const handleExportToExcel = async () => {
    if (reportData.length === 0) {
      showNotification('Tidak ada data untuk di-export.', 'warning')
      return
    }
    try {
      setExportingExcel(true)
      await exportUniformReportToExcel({
        reportData,
        reportSummary,
        reportPeriod,
        reportMonth,
        reportStartDate,
        reportEndDate,
        onProgress: setExportProgress,
      })
      showNotification('File Excel laporan berhasil diunduh.')
    } catch (e) {
      console.error('Error exporting to Excel:', e)
      showNotification('Gagal export ke Excel: ' + e.message, 'error')
    } finally {
      setExportingExcel(false)
      setExportProgress('')
    }
  }

  // ── Shared Minimalist UI Tokens ────────────────────────────────────────────
  const redTone = getToneStyle('red', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const notifTone =
    notif.type === 'error' ? redTone : notif.type === 'warning' ? yellowTone : greenTone

  const navTabs = [
    { id: 'penjualan', label: 'Penjualan', icon: faShoppingCart },
    { id: 'history', label: 'History', icon: faClockRotateLeft },
    { id: 'laporan', label: 'Laporan Penjualan', icon: faChartBar },
  ]

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="px-4 py-5 md:px-8 md:py-6 space-y-6" style={{ color: theme.textBody }}>
      {/* Toast Notification */}
      {notif.show && (
        <div
          className="fixed top-4 right-4 z-50 px-4 py-3 text-xs font-medium flex items-center gap-2 transition-all"
          style={{
            background: notifTone.bg,
            color: notifTone.text,
            border: `1px solid ${notifTone.border}`,
            borderRadius: '8px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
          }}
        >
          <FontAwesomeIcon
            icon={
              notif.type === 'error'
                ? faTimesCircle
                : notif.type === 'warning'
                ? faExclamationTriangle
                : faCheckCircle
            }
          />
          <span>{notif.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="pb-5 border-b" style={{ borderColor: theme.border }}>
        <p className="text-[11px] font-medium mb-1.5" style={{ color: theme.textSecondary }}>
          Sales &amp; Operations · Inventory Checkout
        </p>
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-md flex items-center justify-center border flex-shrink-0"
            style={{
              background: theme.subtleBg,
              borderColor: theme.border,
              color: theme.textPrimary,
            }}
          >
            <FontAwesomeIcon icon={faShirt} className="text-sm" />
          </div>
          <div>
            <h1
              className="text-xl font-semibold tracking-tight"
              style={{ color: theme.textPrimary, letterSpacing: '-0.02em', margin: 0 }}
            >
              Penjualan Seragam
            </h1>
            <p className="text-xs mt-0.5" style={{ color: theme.textSecondary, margin: '2px 0 0 0' }}>
              Kelola transaksi penjualan seragam siswa, pelunasan, riwayat, dan laporan periode.
            </p>
          </div>
        </div>
      </div>

      {/* Inline Error Banner */}
      {error && (
        <div
          className="px-4 py-3 border text-xs flex items-center justify-between gap-3"
          style={{
            background: redTone.bg,
            borderColor: redTone.border,
            color: redTone.text,
            borderRadius: '8px',
          }}
        >
          <div className="flex items-center gap-2">
            <FontAwesomeIcon icon={faExclamationTriangle} />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError('')}
            className="cursor-pointer hover:opacity-75"
          >
            <FontAwesomeIcon icon={faTimesCircle} />
          </button>
        </div>
      )}

      {/* Underline Navigation Tabs (matching /data/pyp) */}
      <div
        className="flex flex-wrap items-center"
        style={{ borderBottom: `1px solid ${theme.border}`, gap: '24px' }}
      >
        {navTabs.map((tab) => {
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id)
                setError('')
                if (tab.id === 'laporan' && reportData.length === 0) {
                  fetchSalesReport()
                }
              }}
              style={{
                padding: '10px 0',
                fontSize: '13px',
                fontWeight: isActive ? 600 : 400,
                border: 'none',
                borderBottom: isActive ? `2px solid ${theme.textPrimary}` : '2px solid transparent',
                background: 'none',
                cursor: 'pointer',
                color: isActive ? theme.textPrimary : theme.textSecondary,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'color 0.15s ease, border-color 0.15s ease',
              }}
            >
              <FontAwesomeIcon icon={tab.icon} className="text-xs" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* Main Content */}
      {loading && activeTab === 'penjualan' ? (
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
          Memuat data siswa dan stok seragam...
        </div>
      ) : activeTab === 'penjualan' ? (
        <SalesFormTab
          theme={theme}
          isDark={isDark}
          allStudents={allStudents}
          selectedStudent={selectedStudent}
          onSelectStudent={handleSelectStudent}
          onClearStudent={handleClearStudent}
          activeUniforms={activeUniforms}
          activeSizes={activeSizes}
          variantMap={variantMap}
          stockMap={stockMap}
          suppliersByVariant={suppliersByVariant}
          items={items}
          onAddItem={addItem}
          onUpdateItem={updateItem}
          onRemoveItem={removeItem}
          paymentMethod={paymentMethod}
          setPaymentMethod={setPaymentMethod}
          receiptFile={receiptFile}
          setReceiptFile={setReceiptFile}
          onReceiptError={(msg) => showNotification(msg, 'error')}
          pickupDate={pickupDate}
          setPickupDate={setPickupDate}
          totals={totals}
          saving={saving}
          onCreateSale={createSale}
        />
      ) : activeTab === 'history' ? (
        <SalesHistoryTab
          theme={theme}
          isDark={isDark}
          salesHistory={salesHistory}
          loadingHistory={loadingHistory}
          saving={saving}
          hasVoidPermission={hasVoidPermission}
          onRefresh={fetchSalesHistory}
          onMarkPaidClick={(sale) => {
            setSelectedSaleForMarkPaid(sale)
            setHistoryMarkPaidDate(sale.pickup_date || getLocalDateWIB())
            setShowHistoryMarkPaidModal(true)
          }}
          onPrintKwitansi={handlePrintKwitansi}
          onPrintDetail={handlePrintDetail}
          onOpenPickup={(sale) => {
            setSelectedSaleForPickup(sale)
            setHistoryPickupDate(getLocalDateWIB())
            setShowPickupModal(true)
          }}
          onOpenEditPickup={(sale) => {
            setSelectedSaleForEditPickup(sale)
            setEditPickupDate(sale.pickup_date)
            setShowEditPickupModal(true)
          }}
          onOpenEditReceipt={(sale) => {
            setSelectedSaleForEditReceipt(sale)
            setNewReceiptFile(null)
            setShowEditReceiptModal(true)
          }}
          onOpenNote={(sale) => {
            setSelectedSaleForNote(sale)
            setNoteEdit(sale.note || '')
            setShowNoteModal(true)
          }}
          onOpenVoid={(sale) => {
            setSelectedSaleForVoid(sale)
            setVoidReason('')
            setShowVoidModal(true)
          }}
        />
      ) : (
        <SalesReportTab
          theme={theme}
          isDark={isDark}
          reportPeriod={reportPeriod}
          setReportPeriod={setReportPeriod}
          reportMonth={reportMonth}
          setReportMonth={setReportMonth}
          reportStartDate={reportStartDate}
          setReportStartDate={setReportStartDate}
          reportEndDate={reportEndDate}
          setReportEndDate={setReportEndDate}
          reportData={reportData}
          reportSummary={reportSummary}
          loadingReport={loadingReport}
          exportingExcel={exportingExcel}
          exportProgress={exportProgress}
          onFetchReport={fetchSalesReport}
          onExportExcel={handleExportToExcel}
        />
      )}

      {/* Printable Receipt Modal (receives allUniforms & allSizes including inactive) */}
      <KwitansiModal
        isOpen={showKwitansi}
        onClose={() => {
          setShowKwitansi(false)
          setSelectedSaleForKwitansi(null)
          setKwitansiItems([])
          if (activeTab === 'penjualan') {
            setSelectedStudent(null)
            setItems([])
            setReceiptFile(null)
            setPickupDate(getLocalDateWIB())
          }
        }}
        sale={selectedSaleForKwitansi}
        items={kwitansiItems}
        uniforms={allUniforms}
        sizes={allSizes}
      />

      {/* Printable Transaction Detail Modal (receives allUniforms & allSizes including inactive) */}
      <DetailTransaksiModal
        isOpen={showDetail}
        onClose={() => {
          setShowDetail(false)
          setSelectedSaleForDetail(null)
          setDetailItems([])
        }}
        sale={selectedSaleForDetail}
        items={detailItems}
        uniforms={allUniforms}
        sizes={allSizes}
      />

      {/* Operational Modals */}
      <SalesActionModals
        theme={theme}
        isDark={isDark}
        saving={saving}
        showConfirm={showConfirm}
        onCloseConfirm={() => {
          setShowConfirm(false)
          if (pendingConfirmSale) {
            showNotification(
              `Transaksi #${pendingConfirmSale.saleId} tersimpan sebagai Pending.`,
              'warning'
            )
            setPendingConfirmSale(null)
            setSelectedStudent(null)
            setPickupDate(getLocalDateWIB())
          }
        }}
        pendingConfirmSale={pendingConfirmSale}
        onConfirmMarkPaid={markPaid}
        showHistoryMarkPaidModal={showHistoryMarkPaidModal}
        onCloseHistoryMarkPaid={() => {
          setShowHistoryMarkPaidModal(false)
          setSelectedSaleForMarkPaid(null)
        }}
        selectedSaleForMarkPaid={selectedSaleForMarkPaid}
        historyMarkPaidDate={historyMarkPaidDate}
        setHistoryMarkPaidDate={setHistoryMarkPaidDate}
        onConfirmHistoryMarkPaid={handleConfirmHistoryMarkPaid}
        showVoidModal={showVoidModal}
        onCloseVoidModal={() => {
          setShowVoidModal(false)
          setSelectedSaleForVoid(null)
          setVoidReason('')
        }}
        selectedSaleForVoid={selectedSaleForVoid}
        voidReason={voidReason}
        setVoidReason={setVoidReason}
        voiding={voiding}
        onVoidSale={handleVoidSale}
        showPickupModal={showPickupModal}
        onClosePickupModal={() => {
          setShowPickupModal(false)
          setSelectedSaleForPickup(null)
          setHistoryPickupDate(getLocalDateWIB())
        }}
        selectedSaleForPickup={selectedSaleForPickup}
        pickupDate={historyPickupDate}
        setPickupDate={setHistoryPickupDate}
        markingPickup={markingPickup}
        onMarkAsPickedUp={handleMarkAsPickedUp}
        showEditPickupModal={showEditPickupModal}
        onCloseEditPickupModal={() => {
          setShowEditPickupModal(false)
          setSelectedSaleForEditPickup(null)
          setEditPickupDate('')
        }}
        selectedSaleForEditPickup={selectedSaleForEditPickup}
        editPickupDate={editPickupDate}
        setEditPickupDate={setEditPickupDate}
        updatingPickup={updatingPickup}
        onUpdatePickupDate={handleUpdatePickupDate}
        showEditReceiptModal={showEditReceiptModal}
        onCloseEditReceiptModal={() => {
          setShowEditReceiptModal(false)
          setSelectedSaleForEditReceipt(null)
          setNewReceiptFile(null)
        }}
        selectedSaleForEditReceipt={selectedSaleForEditReceipt}
        newReceiptFile={newReceiptFile}
        setNewReceiptFile={setNewReceiptFile}
        updatingReceipt={updatingReceipt}
        onUpdateReceipt={handleUpdateReceipt}
        onReceiptFileError={(msg) => showNotification(msg, 'error')}
        showNoteModal={showNoteModal}
        onCloseNoteModal={() => {
          setShowNoteModal(false)
          setSelectedSaleForNote(null)
          setNoteEdit('')
        }}
        selectedSaleForNote={selectedSaleForNote}
        noteEdit={noteEdit}
        setNoteEdit={setNoteEdit}
        savingNote={savingNote}
        onSaveNote={handleSaveNote}
      />
    </div>
  )
}
