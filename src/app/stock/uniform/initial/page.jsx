'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faBoxes,
  faCheck,
  faCheckCircle,
  faExclamationTriangle,
  faFileExcel,
  faHistory,
  faLayerGroup,
  faPlus,
  faShieldAlt,
  faSpinner,
  faTimesCircle,
  faTrash,
} from '@fortawesome/free-solid-svg-icons'
import { fetchAllRows, getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'
import { exportInitialStockReportToExcel } from './lib/initialStockExcelExport'
import InitialSummaryTab from './components/InitialSummaryTab'
import InitialHistoryTab from './components/InitialHistoryTab'
import InitialStockModals, { UNIVERSAL_UNIT_OPTION } from './components/InitialStockModals'

function getSupplierLabel(s) {
  if (!s) return ''
  return s.supplier_code ? `${s.supplier_code} - ${s.supplier_name}` : s.supplier_name
}

function sortSizesHelper(aName, bName) {
  const strA = String(aName || '').trim()
  const strB = String(bName || '').trim()
  const numA = parseFloat(strA)
  const numB = parseFloat(strB)

  if (!isNaN(numA) && !isNaN(numB) && String(numA) === strA && String(numB) === strB) {
    return numA - numB
  }

  const letterOrder = { XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6, '2XL': 6, '3XL': 7, '4XL': 8 }
  const orderA = letterOrder[strA.toUpperCase()]
  const orderB = letterOrder[strB.toUpperCase()]
  if (orderA && orderB) return orderA - orderB
  if (orderA) return -1
  if (orderB) return 1

  return strA.localeCompare(strB, undefined, { numeric: true, sensitivity: 'base' })
}

export default function InitialStockPage() {
  const router = useRouter()
  const { theme, isDark } = useTheme()

  // Navigation & Global Feedback
  const [activeTab, setActiveTab] = useState('summary') // 'summary' | 'history'
  const [error, setError] = useState('')
  const [notif, setNotif] = useState({ show: false, message: '', type: 'success' })
  const notifTimerRef = useRef(null)

  const showNotification = useCallback((message, type = 'success') => {
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current)
    setNotif({ show: true, message, type })
    notifTimerRef.current = setTimeout(() => {
      setNotif(prev => ({ ...prev, show: false }))
    }, 4000)
  }, [])

  // Master Data
  const [units, setUnits] = useState([])
  const [uniforms, setUniforms] = useState([])
  const [sizes, setSizes] = useState([])
  const [allSuppliers, setAllSuppliers] = useState([])

  // Staged Initial Stock Queue
  const [initialStockItems, setInitialStockItems] = useState([])
  const [saving, setSaving] = useState(false)

  // Ledger & Summary Data
  const [summaryData, setSummaryData] = useState([])
  const [loadingSummary, setLoadingSummary] = useState(true)
  const [historyData, setHistoryData] = useState([])
  const [loadingHistory, setLoadingHistory] = useState(true)

  // Summary Filters
  const [searchQuery, setSearchQuery] = useState('')
  const [summarySupplierFilter, setSummarySupplierFilter] = useState('all')
  const [expandedUniforms, setExpandedUniforms] = useState({})

  // History Filters & Pagination
  const [filterSupplier, setFilterSupplier] = useState('all')
  const [filterUniform, setFilterUniform] = useState('all')
  const [filterSize, setFilterSize] = useState('all')
  const [filterTxnType, setFilterTxnType] = useState('all')
  const [historySearch, setHistorySearch] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 20

  // Add Initial Stock Modal
  const [showModal, setShowModal] = useState(false)
  const [modalError, setModalError] = useState('')
  const [itemAddedSuccess, setItemAddedSuccess] = useState(false)
  const [formData, setFormData] = useState({
    unit_id: '',
    uniform_id: '',
    size_id: '',
    supplier_id: '',
    qty: 1,
    notes: '',
  })

  // Export Modal
  const [showExportModal, setShowExportModal] = useState(false)
  const [exportYears, setExportYears] = useState([])
  const [selectedYearId, setSelectedYearId] = useState('')
  const [exportStartDate, setExportStartDate] = useState('')
  const [exportEndDate, setExportEndDate] = useState('')
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState(false)

  // Adjust Init Stock Modal
  const [adjustModal, setAdjustModal] = useState({
    open: false,
    txn_id: null,
    uniform_id: null,
    size_id: null,
    supplier_id: null,
    uniform_name: '',
    size_name: '',
    supplier_name: '',
    current_qty: 0,
    notes: '',
  })
  const [adjustNewQty, setAdjustNewQty] = useState('')
  const [adjustSaving, setAdjustSaving] = useState(false)
  const [adjustError, setAdjustError] = useState('')

  const activeSuppliers = useMemo(
    () => allSuppliers.filter(s => s.is_active !== false),
    [allSuppliers]
  )

  const fetchStockData = useCallback(async () => {
    setLoadingSummary(true)
    setLoadingHistory(true)
    setError('')
    try {
      const txns = await fetchAllRows((from, to) =>
        supabase
          .from('uniform_stock_txn')
          .select(`
            txn_id,
            txn_type,
            qty_delta,
            ref_table,
            ref_id,
            notes,
            created_at,
            uniform_id,
            size_id,
            supplier_id,
            uniform:uniform_id(uniform_id, uniform_name, is_universal),
            size:size_id(size_id, size_name, display_order),
            supplier:supplier_id(supplier_id, supplier_name, supplier_code, is_active)
          `)
          .order('created_at', { ascending: false })
          .order('txn_id', { ascending: false })
          .range(from, to)
      )

      // 1) Aggregate summary qty by uniform_id + size_id + supplier_id
      const summaryMap = new Map()
      for (const row of txns) {
        const key = `${row.uniform_id}|${row.size_id}|${row.supplier_id || 'null'}`
        if (!summaryMap.has(key)) {
          summaryMap.set(key, {
            uniform: row.uniform,
            size: row.size,
            supplier: row.supplier,
            total_qty: 0,
          })
        }
        summaryMap.get(key).total_qty += Number(row.qty_delta || 0)
      }
      setSummaryData(Array.from(summaryMap.values()).filter(item => item.total_qty !== 0))

      // 2) Enrich buyer names for sale txns in chunked queries
      const saleTxns = txns.filter(t => t.ref_table === 'uniform_sale' && t.ref_id)
      const saleIds = [...new Set(saleTxns.map(t => Number(t.ref_id)).filter(Boolean))]
      const buyerMap = new Map()

      if (saleIds.length > 0) {
        let salesData = []
        for (let i = 0; i < saleIds.length; i += 200) {
          const chunk = saleIds.slice(i, i + 200)
          const { data: sBatch, error: sErr } = await supabase
            .from('uniform_sale')
            .select('sale_id, user_id')
            .in('sale_id', chunk)
          if (sErr) throw sErr
          if (sBatch) salesData = salesData.concat(sBatch)
        }

        if (salesData.length > 0) {
          const userIds = [...new Set(salesData.map(s => s.user_id).filter(Boolean))]
          let usersData = []
          for (let i = 0; i < userIds.length; i += 200) {
            const chunk = userIds.slice(i, i + 200)
            const { data: uBatch, error: uErr } = await supabase
              .from('users')
              .select('user_id, user_nama_depan, user_nama_belakang')
              .in('user_id', chunk)
            if (uErr) throw uErr
            if (uBatch) usersData = usersData.concat(uBatch)
          }

          const userMap = new Map(
            usersData.map(u => [
              u.user_id,
              `${u.user_nama_depan || ''} ${u.user_nama_belakang || ''}`.trim(),
            ])
          )

          salesData.forEach(s => {
            const name = userMap.get(s.user_id)
            if (name) buyerMap.set(Number(s.sale_id), name)
          })
        }
      }

      setHistoryData(
        txns.map(row => ({
          ...row,
          buyer_name: row.ref_table === 'uniform_sale' && row.ref_id ? buyerMap.get(Number(row.ref_id)) || null : null,
        }))
      )
    } catch (e) {
      console.error('Error loading stock data:', e)
      setError('Gagal memuat data stok: ' + e.message)
    } finally {
      setLoadingSummary(false)
      setLoadingHistory(false)
    }
  }, [])

  useEffect(() => {
    const fetchMasterData = async () => {
      try {
        const [uRes, unifRes, sizeRes, suppRes] = await Promise.all([
          supabase.from('unit').select('unit_id, unit_name').eq('is_school', true).order('unit_name'),
          supabase
            .from('uniform')
            .select('uniform_id, uniform_name, is_universal, uniform_unit(unit_id)')
            .eq('is_active', true)
            .order('uniform_name'),
          supabase.from('uniform_size').select('*').eq('is_active', true).order('display_order'),
          supabase.from('uniform_supplier').select('*').order('supplier_code'),
        ])
        if (uRes.error) throw uRes.error
        if (unifRes.error) throw unifRes.error
        if (sizeRes.error) throw sizeRes.error
        if (suppRes.error) throw suppRes.error

        setUnits(uRes.data || [])
        if (uRes.data?.length) {
          setFormData(prev => ({ ...prev, unit_id: String(uRes.data[0].unit_id) }))
        }
        setUniforms(unifRes.data || [])
        setSizes(sizeRes.data || [])
        setAllSuppliers(suppRes.data || [])
      } catch (err) {
        setError('Gagal memuat data master: ' + err.message)
      }
    }

    fetchMasterData()
    fetchStockData()
  }, [fetchStockData])

  // Export Year Helpers
  const openExportModal = async () => {
    setExportError('')
    setSelectedYearId('')
    setExportStartDate('')
    setExportEndDate('')
    setShowExportModal(true)
    try {
      const { data, error: yErr } = await supabase
        .from('year')
        .select('year_id, year_name, start_date, end_date')
        .not('start_date', 'is', null)
        .not('end_date', 'is', null)
        .order('year_name', { ascending: false })
      if (yErr) throw yErr
      setExportYears(data || [])
    } catch (e) {
      setExportError('Gagal memuat daftar tahun ajaran: ' + e.message)
    }
  }

  const handleExportYearSelect = (yearId) => {
    setSelectedYearId(yearId)
    setExportError('')
    const y = exportYears.find(yr => yr.year_id === Number(yearId))
    if (y) {
      if (y.year_name.includes('2026') || y.year_name.includes('26/27')) {
        setExportStartDate('2026-03-01')
      } else {
        setExportStartDate(y.start_date || '')
      }
      setExportEndDate(y.end_date || '')
    } else {
      setExportStartDate('')
      setExportEndDate('')
    }
  }

  const handleExportToExcel = async () => {
    if (!selectedYearId) {
      setExportError('Pilih tahun ajaran terlebih dahulu')
      return
    }
    const selectedYear = exportYears.find(y => y.year_id === Number(selectedYearId))
    if (!selectedYear) return

    setExporting(true)
    setExportError('')
    try {
      const res = await exportInitialStockReportToExcel({
        selectedYear,
        exportStartDate,
        exportEndDate,
      })
      setShowExportModal(false)
      showNotification(`Laporan stok seragam periode ${res.yearName} berhasil diekspor.`, 'success')
    } catch (e) {
      console.error('Export error:', e)
      setExportError('Gagal mengekspor laporan: ' + e.message)
    } finally {
      setExporting(false)
    }
  }

  // Modal Tambah Stock Awal
  const openAddModal = () => {
    setFormData({
      unit_id: units.length > 0 ? String(units[0].unit_id) : UNIVERSAL_UNIT_OPTION,
      uniform_id: '',
      size_id: '',
      supplier_id: '',
      qty: 1,
      notes: '',
    })
    setModalError('')
    setItemAddedSuccess(false)
    setShowModal(true)
  }

  const addToList = () => {
    if (!formData.unit_id || !formData.uniform_id || !formData.size_id) {
      setModalError('Pilih unit/kategori, seragam, dan ukuran')
      return
    }
    const qtyNum = Number(formData.qty)
    if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
      setModalError('Kuantitas harus berupa bilangan bulat > 0')
      return
    }

    const isUniversalUnit = formData.unit_id === UNIVERSAL_UNIT_OPTION
    const unit = !isUniversalUnit ? units.find(u => u.unit_id === Number(formData.unit_id)) : null
    const uniform = uniforms.find(u => u.uniform_id === Number(formData.uniform_id))
    const size = sizes.find(s => s.size_id === Number(formData.size_id))
    const supplier = formData.supplier_id
      ? activeSuppliers.find(s => s.supplier_id === Number(formData.supplier_id))
      : null

    const trimmedNote = (formData.notes || '').trim()

    setInitialStockItems(prev => {
      const existingIdx = prev.findIndex(
        it =>
          Number(it.uniform_id) === Number(formData.uniform_id) &&
          Number(it.size_id) === Number(formData.size_id) &&
          String(it.supplier_id || '') === String(formData.supplier_id || '')
      )

      if (existingIdx !== -1) {
        return prev.map((it, idx) => {
          if (idx !== existingIdx) return it
          const combinedNote =
            trimmedNote && it.notes && it.notes !== trimmedNote
              ? `${it.notes}; ${trimmedNote}`
              : trimmedNote || it.notes
          return {
            ...it,
            qty: Number(it.qty) + qtyNum,
            notes: combinedNote,
          }
        })
      }

      return [
        ...prev,
        {
          unit_id: isUniversalUnit ? '' : formData.unit_id,
          uniform_id: formData.uniform_id,
          size_id: formData.size_id,
          supplier_id: formData.supplier_id,
          qty: qtyNum,
          notes: trimmedNote,
          unit_name: isUniversalUnit ? 'Universal' : unit?.unit_name || '-',
          uniform_name: uniform?.uniform_name || '-',
          size_name: size?.size_name || '-',
          supplier_name: supplier ? getSupplierLabel(supplier) : 'Tanpa Supplier (Stock Awal)',
        },
      ]
    })

    setItemAddedSuccess(true)
    setTimeout(() => setItemAddedSuccess(false), 2000)

    setFormData(prev => ({
      unit_id: prev.unit_id,
      uniform_id: '',
      size_id: '',
      supplier_id: prev.supplier_id,
      qty: 1,
      notes: '',
    }))
    setModalError('')
  }

  const updateStagedQty = (idx, rawVal) => {
    const val = parseInt(rawVal, 10)
    setInitialStockItems(prev =>
      prev.map((it, i) => (i === idx ? { ...it, qty: Number.isNaN(val) || val < 1 ? 1 : val } : it))
    )
  }

  const removeItem = (idx) => {
    setInitialStockItems(prev => prev.filter((_, i) => i !== idx))
  }

  const submitInitialStock = async () => {
    if (initialStockItems.length === 0 || saving) return

    setSaving(true)
    setError('')
    try {
      const userId = parseInt(localStorage.getItem('kr_id'), 10) || null
      const transactions = initialStockItems.map(item => ({
        uniform_id: Number(item.uniform_id),
        size_id: Number(item.size_id),
        supplier_id: item.supplier_id ? Number(item.supplier_id) : null,
        qty_delta: Number(item.qty),
        txn_type: 'init',
        ref_table: 'manual',
        ref_id: null,
        notes: item.notes || 'Stock awal sistem',
        created_by: userId,
      }))

      const { error: insErr } = await supabase.from('uniform_stock_txn').insert(transactions)
      if (insErr) throw insErr

      const count = initialStockItems.length
      setInitialStockItems([])
      setShowModal(false)
      await fetchStockData()
      showNotification(`Berhasil menginput ${count} item stock awal`, 'success')
    } catch (e) {
      setError('Gagal menyimpan stock awal: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  // Koreksi / Adjust Init Stock
  const openAdjustModal = (row) => {
    setAdjustModal({
      open: true,
      txn_id: row.txn_id,
      uniform_id: row.uniform_id,
      size_id: row.size_id,
      supplier_id: row.supplier_id ?? null,
      uniform_name: row.uniform?.uniform_name || '-',
      size_name: row.size?.size_name || '-',
      supplier_name: row.supplier ? getSupplierLabel(row.supplier) : 'Tanpa Supplier (Stock Awal)',
      current_qty: row.qty_delta,
      notes: row.notes || '',
    })
    setAdjustNewQty(String(row.qty_delta))
    setAdjustError('')
  }

  const saveAdjustInit = async () => {
    const qtyStr = String(adjustNewQty).trim()
    const newQty = qtyStr === '' ? NaN : Number(qtyStr)
    if (!Number.isInteger(newQty) || newQty < 0) {
      setAdjustError('Masukkan bilangan bulat >= 0')
      return
    }

    setAdjustSaving(true)
    setAdjustError('')
    try {
      if (adjustModal.uniform_id && adjustModal.size_id) {
        const liveTxns = await fetchAllRows((from, to) => {
          let q = supabase
            .from('uniform_stock_txn')
            .select('txn_id, qty_delta')
            .eq('uniform_id', adjustModal.uniform_id)
            .eq('size_id', adjustModal.size_id)
            .order('txn_id')
            .range(from, to)
          q =
            adjustModal.supplier_id !== null && adjustModal.supplier_id !== undefined
              ? q.eq('supplier_id', adjustModal.supplier_id)
              : q.is('supplier_id', null)
          return q
        })
        const currentNetStock = liveTxns.reduce((sum, r) => sum + Number(r.qty_delta || 0), 0)
        const projectedStock = currentNetStock + (newQty - Number(adjustModal.current_qty || 0))
        if (projectedStock < 0) {
          const minAllowed = Math.max(0, Number(adjustModal.current_qty || 0) - currentNetStock)
          setAdjustError(
            `Tidak dapat menurunkan ke ${newQty} pcs karena sudah ada penjualan/keluar. Minimum aman: ${minAllowed} pcs (saldo net saat ini: ${currentNetStock} pcs).`
          )
          setAdjustSaving(false)
          return
        }
      }

      const { error: updErr } = await supabase
        .from('uniform_stock_txn')
        .update({ qty_delta: newQty })
        .eq('txn_id', adjustModal.txn_id)
      if (updErr) throw updErr

      setAdjustModal(prev => ({ ...prev, open: false }))
      setAdjustNewQty('')
      await fetchStockData()
      showNotification('Stok awal berhasil dikoreksi', 'success')
    } catch (e) {
      setAdjustError(e.message)
    } finally {
      setAdjustSaving(false)
    }
  }

  // Derived Computations
  const uniformsFiltered = useMemo(() => {
    if (formData.unit_id === UNIVERSAL_UNIT_OPTION) {
      return uniforms.filter(u => u.is_universal)
    }
    return uniforms.filter(
      u => u.is_universal || (u.uniform_unit || []).some(uu => String(uu.unit_id) === String(formData.unit_id))
    )
  }, [uniforms, formData.unit_id])

  const stagedTotalQty = useMemo(
    () => initialStockItems.reduce((sum, item) => sum + Number(item.qty || 0), 0),
    [initialStockItems]
  )

  const { filteredSummaryData, groupedUniforms, totalSummaryStock } = useMemo(() => {
    let filtered = summaryData
    if (summarySupplierFilter !== 'all') {
      if (summarySupplierFilter === 'null') {
        filtered = summaryData.filter(row => !row.supplier)
      } else {
        filtered = summaryData.filter(row => row.supplier?.supplier_id === Number(summarySupplierFilter))
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      filtered = filtered.filter(row => {
        const uName = (row.uniform?.uniform_name || '').toLowerCase()
        const sName = (row.size?.size_name || '').toLowerCase()
        const suppName = (row.supplier?.supplier_name || '').toLowerCase()
        const suppCode = (row.supplier?.supplier_code || '').toLowerCase()
        return uName.includes(q) || sName.includes(q) || suppName.includes(q) || suppCode.includes(q)
      })
    }

    const groups = {}
    filtered.forEach(item => {
      const uId = item.uniform?.uniform_id || 0
      if (!groups[uId]) {
        groups[uId] = {
          uniform_id: uId,
          uniform_name: item.uniform?.uniform_name || 'Tanpa Nama',
          is_universal: item.uniform?.is_universal || false,
          total_qty: 0,
          items: [],
        }
      }
      groups[uId].total_qty += item.total_qty
      groups[uId].items.push(item)
    })

    const groupList = Object.values(groups).sort((a, b) => a.uniform_name.localeCompare(b.uniform_name))
    const totalStock = filtered.reduce((sum, row) => sum + (row.total_qty || 0), 0)

    return {
      filteredSummaryData: filtered,
      groupedUniforms: groupList,
      totalSummaryStock: totalStock,
    }
  }, [summaryData, summarySupplierFilter, searchQuery])

  const {
    filteredHistory,
    paginatedHistory,
    totalPages,
    safePage,
    uniqueSuppliers,
    hasNoSupplier,
    uniqueUniforms,
    uniqueSizes,
    historyMetrics,
  } = useMemo(() => {
    const uSuppliers = Array.from(
      new Map(historyData.filter(row => row.supplier).map(row => [row.supplier.supplier_id, row.supplier])).values()
    ).sort((a, b) => getSupplierLabel(a).localeCompare(getSupplierLabel(b), 'id', { sensitivity: 'base', numeric: true }))

    const noSupp = historyData.some(row => !row.supplier)

    const uUniforms = Array.from(
      new Map(historyData.filter(row => row.uniform).map(row => [row.uniform.uniform_id, row.uniform])).values()
    ).sort((a, b) => (a.uniform_name || '').localeCompare(b.uniform_name || '', 'id', { sensitivity: 'base', numeric: true }))

    const uSizes = Array.from(
      new Map(historyData.filter(row => row.size).map(row => [row.size.size_id, row.size])).values()
    ).sort((a, b) => {
      if (a.display_order !== undefined && b.display_order !== undefined && a.display_order !== b.display_order) {
        return (a.display_order || 0) - (b.display_order || 0)
      }
      return sortSizesHelper(a.size_name, b.size_name)
    })

    const q = historySearch.trim().toLowerCase()
    const filtered = historyData.filter(row => {
      if (filterSupplier !== 'all') {
        if (filterSupplier === 'null') {
          if (row.supplier_id !== null && row.supplier !== null) return false
        } else if (row.supplier_id !== Number(filterSupplier)) {
          return false
        }
      }
      if (filterUniform !== 'all' && row.uniform_id !== Number(filterUniform)) return false
      if (filterSize !== 'all' && row.size_id !== Number(filterSize)) return false
      if (filterTxnType !== 'all' && row.txn_type !== filterTxnType) return false
      if (q) {
        const matchUni = row.uniform?.uniform_name?.toLowerCase().includes(q)
        const matchNotes = row.notes?.toLowerCase().includes(q)
        const matchBuyer = row.buyer_name?.toLowerCase().includes(q)
        const matchSupp = row.supplier?.supplier_name?.toLowerCase().includes(q) || row.supplier?.supplier_code?.toLowerCase().includes(q)
        if (!matchUni && !matchNotes && !matchBuyer && !matchSupp) return false
      }
      return true
    })

    const pages = Math.max(1, Math.ceil(filtered.length / itemsPerPage))
    const clampedPage = Math.min(currentPage, pages)
    const startIdx = (clampedPage - 1) * itemsPerPage
    const paginated = filtered.slice(startIdx, startIdx + itemsPerPage)

    const netQty = filtered.reduce((acc, row) => acc + Number(row.qty_delta || 0), 0)
    const qtyIn = filtered.reduce((acc, row) => acc + (row.qty_delta > 0 ? row.qty_delta : 0), 0)
    const qtyOut = filtered.reduce((acc, row) => acc + (row.qty_delta < 0 ? Math.abs(row.qty_delta) : 0), 0)

    return {
      filteredHistory: filtered,
      paginatedHistory: paginated,
      totalPages: pages,
      safePage: clampedPage,
      uniqueSuppliers: uSuppliers,
      hasNoSupplier: noSupp,
      uniqueUniforms: uUniforms,
      uniqueSizes: uSizes,
      historyMetrics: { netQty, qtyIn, qtyOut },
    }
  }, [historyData, filterSupplier, filterUniform, filterSize, filterTxnType, historySearch, currentPage])

  // Styling Tokens
  const redTone = getToneStyle('red', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const toastTone = notif.type === 'error' ? redTone : greenTone

  const secondaryBtnStyle = {
    background: theme.cardBg,
    color: theme.textPrimary,
    border: `1px solid ${theme.border}`,
    borderRadius: '6px',
    padding: '8px 14px',
    fontSize: '12px',
    fontWeight: 500,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    cursor: 'pointer',
  }

  return (
    <div className="p-4 sm:p-6 min-h-screen space-y-5" style={{ background: theme.pageBg }}>
      {/* Floating Toast */}
      {notif.show && (
        <div
          className="fixed top-4 right-4 z-[60] max-w-sm px-4 py-3 border text-xs flex items-center gap-2.5"
          style={{
            background: toastTone.bg,
            borderColor: toastTone.border,
            color: toastTone.text,
            borderRadius: '8px',
          }}
        >
          <FontAwesomeIcon
            icon={notif.type === 'error' ? faExclamationTriangle : faCheckCircle}
            className="text-sm shrink-0"
          />
          <span className="font-medium flex-1">{notif.message}</span>
          <button
            type="button"
            onClick={() => setNotif(prev => ({ ...prev, show: false }))}
            className="cursor-pointer hover:opacity-75"
          >
            <FontAwesomeIcon icon={faTimesCircle} />
          </button>
        </div>
      )}

      {/* Page Header */}
      <div className="pb-4 border-b flex flex-col md:flex-row md:items-end justify-between gap-4" style={{ borderColor: theme.border }}>
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg border flex items-center justify-center shrink-0"
            style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
          >
            <FontAwesomeIcon icon={faBoxes} className="text-base" />
          </div>
          <div>
            <h1
              className="text-xl font-semibold tracking-tight"
              style={{ color: theme.textPrimary, letterSpacing: '-0.02em', margin: 0 }}
            >
              Stok Seragam &amp; Saldo Awal
            </h1>
            <p className="text-xs mt-0.5" style={{ color: theme.textSecondary, margin: '2px 0 0 0' }}>
              Pantau ringkasan saldo stok berjalan, input stok awal, koreksi saldo, serta riwayat mutasi stok.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => router.push('/stock/uniform/audit')} style={secondaryBtnStyle}>
            <FontAwesomeIcon icon={faShieldAlt} className="text-xs" style={{ color: theme.textSecondary }} />
            <span>Audit &amp; Resolusi</span>
          </button>
          <button type="button" onClick={openExportModal} style={secondaryBtnStyle}>
            <FontAwesomeIcon icon={faFileExcel} className="text-xs" style={{ color: greenTone.text }} />
            <span>Export Laporan</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="cursor-pointer"
            style={{
              background: theme.textPrimary,
              color: theme.cardBg,
              borderRadius: '6px',
              padding: '8px 14px',
              fontSize: '12px',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              border: 'none',
            }}
          >
            <FontAwesomeIcon icon={faPlus} className="text-xs" />
            <span>Input Stock Awal</span>
          </button>
        </div>
      </div>

      {/* Global Error Banner */}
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
          <button type="button" onClick={() => setError('')} className="cursor-pointer hover:opacity-75">
            <FontAwesomeIcon icon={faTimesCircle} />
          </button>
        </div>
      )}

      {/* Staged Initial Stock Table (shown whenever items queued for batch submit) */}
      {initialStockItems.length > 0 && (
        <div
          className="border overflow-hidden"
          style={{ background: theme.cardBg, borderColor: yellowTone.border, borderRadius: '8px' }}
        >
          <div
            className="px-4 py-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{ background: yellowTone.bg, borderColor: yellowTone.border }}
          >
            <div className="text-xs space-y-0.5" style={{ color: yellowTone.text }}>
              <div className="font-semibold flex items-center gap-2">
                <FontAwesomeIcon icon={faLayerGroup} />
                <span>
                  Antrean Input Stock Awal: {initialStockItems.length} item ({stagedTotalQty} pcs) belum disimpan ke database
                </span>
              </div>
              <p className="opacity-90 text-[11px]">
                Periksa kembali kuantitas atau hapus baris sebelum klik &quot;Submit Semua&quot;.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setInitialStockItems([])}
                disabled={saving}
                className="px-3 py-1.5 text-xs font-medium cursor-pointer"
                style={{
                  background: theme.cardBg,
                  color: theme.textPrimary,
                  border: `1px solid ${theme.border}`,
                  borderRadius: '6px',
                }}
              >
                Kosongkan
              </button>
              <button
                type="button"
                onClick={submitInitialStock}
                disabled={saving}
                className="px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                style={{
                  background: greenTone.text,
                  color: '#FFFFFF',
                  borderRadius: '6px',
                  border: 'none',
                  opacity: saving ? 0.6 : 1,
                }}
              >
                <FontAwesomeIcon icon={saving ? faSpinner : faCheck} spin={saving} className="text-xs" />
                <span>{saving ? 'Menyimpan...' : `Submit Semua (${initialStockItems.length})`}</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead>
                <tr style={{ background: theme.cardBgAlt, borderBottom: `1px solid ${theme.border}`, color: theme.textSecondary }}>
                  <th className="py-2 px-3 text-left font-semibold">#</th>
                  <th className="py-2 px-3 text-left font-semibold">Unit / Kategori</th>
                  <th className="py-2 px-3 text-left font-semibold">Seragam</th>
                  <th className="py-2 px-3 text-left font-semibold">Ukuran</th>
                  <th className="py-2 px-3 text-left font-semibold">Supplier</th>
                  <th className="py-2 px-3 text-left font-semibold">Qty</th>
                  <th className="py-2 px-3 text-left font-semibold">Catatan</th>
                  <th className="py-2 px-3 text-center font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {initialStockItems.map((it, idx) => (
                  <tr
                    key={`${it.uniform_id}-${it.size_id}-${it.supplier_id || 'null'}-${idx}`}
                    style={{ borderBottom: idx < initialStockItems.length - 1 ? `1px solid ${theme.border}` : 'none' }}
                  >
                    <td className="py-2 px-3 font-mono" style={{ color: theme.textSecondary }}>{idx + 1}</td>
                    <td className="py-2 px-3" style={{ color: theme.textBody }}>{it.unit_name}</td>
                    <td className="py-2 px-3 font-semibold" style={{ color: theme.textPrimary }}>{it.uniform_name}</td>
                    <td className="py-2 px-3 font-mono" style={{ color: theme.textBody }}>{it.size_name}</td>
                    <td className="py-2 px-3" style={{ color: theme.textSecondary }}>{it.supplier_name}</td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={it.qty}
                        onChange={e => updateStagedQty(idx, e.target.value)}
                        className="font-mono font-semibold"
                        style={{
                          background: theme.inputBg,
                          border: `1px solid ${theme.border}`,
                          color: theme.textPrimary,
                          borderRadius: '6px',
                          padding: '4px 8px',
                          width: '74px',
                        }}
                      />
                    </td>
                    <td className="py-2 px-3" style={{ color: theme.textSecondary }}>{it.notes || '-'}</td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        className="px-2 py-1 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          background: redTone.bg,
                          color: redTone.text,
                          border: `1px solid ${redTone.border}`,
                          borderRadius: '6px',
                        }}
                      >
                        <FontAwesomeIcon icon={faTrash} className="text-[10px]" />
                        <span>Hapus</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bento Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 border" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: theme.textSecondary }}>
            Jenis Seragam
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-xl font-bold font-mono" style={{ color: theme.textPrimary }}>
              {groupedUniforms.length}
            </span>
            <span className="text-xs" style={{ color: theme.textSecondary }}>kategori</span>
          </div>
        </div>

        <div className="p-4 border" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: theme.textSecondary }}>
            Total Kuantitas Fisik
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-xl font-bold font-mono" style={{ color: blueTone.text }}>
              {totalSummaryStock}
            </span>
            <span className="text-xs" style={{ color: theme.textSecondary }}>pcs stok</span>
          </div>
        </div>

        <div className="p-4 border" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: theme.textSecondary }}>
            Total Varian SKU
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-xl font-bold font-mono" style={{ color: greenTone.text }}>
              {filteredSummaryData.length}
            </span>
            <span className="text-xs" style={{ color: theme.textSecondary }}>varian aktif</span>
          </div>
        </div>

        <div className="p-4 border" style={{ background: theme.cardBg, borderColor: theme.border, borderRadius: '8px' }}>
          <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: theme.textSecondary }}>
            Total Transaksi Log
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-xl font-bold font-mono" style={{ color: theme.textPrimary }}>
              {historyData.length}
            </span>
            <span className="text-xs" style={{ color: theme.textSecondary }}>mutasi</span>
          </div>
        </div>
      </div>

      {/* Underline Tabs */}
      <div className="flex flex-wrap items-center" style={{ borderBottom: `1px solid ${theme.border}`, gap: '24px' }}>
        <button
          type="button"
          onClick={() => setActiveTab('summary')}
          style={{
            padding: '10px 0',
            fontSize: '13px',
            fontWeight: activeTab === 'summary' ? 600 : 400,
            border: 'none',
            borderBottom: activeTab === 'summary' ? `2px solid ${theme.textPrimary}` : '2px solid transparent',
            background: 'none',
            cursor: 'pointer',
            color: activeTab === 'summary' ? theme.textPrimary : theme.textSecondary,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <FontAwesomeIcon icon={faBoxes} className="text-xs" />
          <span>Ringkasan Stok Seragam</span>
          <span
            className="text-[11px] px-2 py-0.5 rounded-full font-mono"
            style={{ background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}
          >
            {groupedUniforms.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          style={{
            padding: '10px 0',
            fontSize: '13px',
            fontWeight: activeTab === 'history' ? 600 : 400,
            border: 'none',
            borderBottom: activeTab === 'history' ? `2px solid ${theme.textPrimary}` : '2px solid transparent',
            background: 'none',
            cursor: 'pointer',
            color: activeTab === 'history' ? theme.textPrimary : theme.textSecondary,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <FontAwesomeIcon icon={faHistory} className="text-xs" />
          <span>Riwayat Mutasi &amp; Transaksi</span>
          <span
            className="text-[11px] px-2 py-0.5 rounded-full font-mono"
            style={{ background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }}
          >
            {filteredHistory.length}
          </span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'summary' ? (
        <InitialSummaryTab
          theme={theme}
          isDark={isDark}
          suppliers={allSuppliers}
          summarySupplierFilter={summarySupplierFilter}
          setSummarySupplierFilter={setSummarySupplierFilter}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          loadingSummary={loadingSummary}
          onRefresh={fetchStockData}
          groupedUniforms={groupedUniforms}
          filteredSummaryData={filteredSummaryData}
          totalSummaryStock={totalSummaryStock}
          expandedUniforms={expandedUniforms}
          onToggleExpand={uid => setExpandedUniforms(prev => ({ ...prev, [uid]: !prev[uid] }))}
          sortSizesHelper={sortSizesHelper}
          getSupplierLabel={getSupplierLabel}
        />
      ) : (
        <InitialHistoryTab
          theme={theme}
          isDark={isDark}
          loadingHistory={loadingHistory}
          onRefresh={fetchStockData}
          filterSupplier={filterSupplier}
          setFilterSupplier={val => { setFilterSupplier(val); setCurrentPage(1) }}
          filterUniform={filterUniform}
          setFilterUniform={val => { setFilterUniform(val); setCurrentPage(1) }}
          filterSize={filterSize}
          setFilterSize={val => { setFilterSize(val); setCurrentPage(1) }}
          filterTxnType={filterTxnType}
          setFilterTxnType={val => { setFilterTxnType(val); setCurrentPage(1) }}
          historySearch={historySearch}
          setHistorySearch={val => { setHistorySearch(val); setCurrentPage(1) }}
          uniqueSuppliers={uniqueSuppliers}
          hasNoSupplier={hasNoSupplier}
          uniqueUniforms={uniqueUniforms}
          uniqueSizes={uniqueSizes}
          filteredHistory={filteredHistory}
          paginatedHistory={paginatedHistory}
          historyMetrics={historyMetrics}
          safePage={safePage}
          totalPages={totalPages}
          setCurrentPage={setCurrentPage}
          onOpenAdjust={openAdjustModal}
          getSupplierLabel={getSupplierLabel}
        />
      )}

      {/* Modals */}
      <InitialStockModals
        theme={theme}
        isDark={isDark}
        showModal={showModal}
        onCloseModal={() => { setShowModal(false); setModalError('') }}
        units={units}
        uniformsFiltered={uniformsFiltered}
        sizes={sizes}
        activeSuppliers={activeSuppliers}
        formData={formData}
        setFormData={setFormData}
        itemAddedSuccess={itemAddedSuccess}
        modalError={modalError}
        onAddToList={addToList}
        showExportModal={showExportModal}
        onCloseExportModal={() => setShowExportModal(false)}
        exportYears={exportYears}
        selectedYearId={selectedYearId}
        onSelectExportYear={handleExportYearSelect}
        exportStartDate={exportStartDate}
        setExportStartDate={setExportStartDate}
        exportEndDate={exportEndDate}
        setExportEndDate={setExportEndDate}
        exportError={exportError}
        exporting={exporting}
        onExport={handleExportToExcel}
        adjustModal={adjustModal}
        onCloseAdjustModal={() => { if (!adjustSaving) setAdjustModal(prev => ({ ...prev, open: false })) }}
        adjustNewQty={adjustNewQty}
        setAdjustNewQty={setAdjustNewQty}
        adjustSaving={adjustSaving}
        adjustError={adjustError}
        onSaveAdjustInit={saveAdjustInit}
      />
    </div>
  )
}
