'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useTheme } from '@/lib/theme'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faBoxOpen, faCheckCircle, faClipboardList, faExclamationTriangle,
  faPlus, faSpinner, faTimesCircle, faTruck
} from '@fortawesome/free-solid-svg-icons'
import POModal from '@/components/POModal'
import { canVoidTransactions, getUserData } from '@/lib/permissions'
import {
  fetchAllRows,
  getLocalDateWIB,
  getToneStyle,
} from '@/app/sales/uniform/lib/uniformSalesHelpers'
import OrderWizardTab from './components/OrderWizardTab'
import PendingReceiveTab from './components/PendingReceiveTab'
import PurchaseHistoryTab from './components/PurchaseHistoryTab'
import PurchaseActionModals from './components/PurchaseActionModals'

export default function AddUniformStockPage() {
  const { theme, isDark } = useTheme()

  // ── Navigation & Global Feedback ───────────────────────────────────────────
  const [activeTab, setActiveTab] = useState('order') // 'order' | 'receive' | 'history'
  const [currentStep, setCurrentStep] = useState(1) // 1 | 2 | 3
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

  // ── Master Data ────────────────────────────────────────────────────────────
  const [units, setUnits] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [uniforms, setUniforms] = useState([]) // includes inactive for historical labels
  const [sizes, setSizes] = useState([])       // includes inactive for historical labels
  const [variants, setVariants] = useState([])
  const [loadingMaster, setLoadingMaster] = useState(true)

  // ── Auth / Permissions (SSR-safe) ──────────────────────────────────────────
  const [hasVoidPermission, setHasVoidPermission] = useState(false)
  useEffect(() => {
    setHasVoidPermission(canVoidTransactions(getUserData()))
  }, [])

  const activeUniforms = useMemo(() => uniforms.filter(u => u.is_active !== false), [uniforms])
  const activeSizes = useMemo(() => sizes.filter(s => s.is_active !== false), [sizes])

  // ── Create PO Form State ───────────────────────────────────────────────────
  const [supplierId, setSupplierId] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(() => getLocalDateWIB())
  const [invoiceNo, setInvoiceNo] = useState('')
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState([]) // {unit_id, uniform_id, size_id, qty, unit_cost}
  const [saving, setSaving] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  // Stock preview inside Add Item modal (protected against race conditions)
  const [currentStock, setCurrentStock] = useState([]) // [{ size_id, qty }]
  const [loadingStock, setLoadingStock] = useState(false)
  const stockReqIdRef = useRef(0)

  // ── Pending / History Lists ────────────────────────────────────────────────
  const [pending, setPending] = useState([])
  const [loadingPending, setLoadingPending] = useState(false)
  const [purchases, setPurchases] = useState([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  // ── Receive Goods State ────────────────────────────────────────────────────
  const [purchaseId, setPurchaseId] = useState(null)
  const [showReceive, setShowReceive] = useState(false)
  const [receiveRows, setReceiveRows] = useState([])
  const [receiptDate, setReceiptDate] = useState(() => getLocalDateWIB())
  const [receiptNotes, setReceiptNotes] = useState('')
  const [receipts, setReceipts] = useState([])
  const [receiveError, setReceiveError] = useState('')

  // ── History Detail State ───────────────────────────────────────────────────
  const [showHistory, setShowHistory] = useState(false)
  const [historyHeader, setHistoryHeader] = useState(null)
  const [historyItems, setHistoryItems] = useState([])
  const [historyReceipts, setHistoryReceipts] = useState([])

  // ── Edit Receipt State ─────────────────────────────────────────────────────
  const [editingReceipt, setEditingReceipt] = useState(null)
  const [editReceiptItems, setEditReceiptItems] = useState([])
  const [showEditReceiptModal, setShowEditReceiptModal] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [editReceiptError, setEditReceiptError] = useState('')

  // ── Delete Draft & Void PO State ───────────────────────────────────────────
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const [showVoidModal, setShowVoidModal] = useState(false)
  const [voidingPurchase, setVoidingPurchase] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidError, setVoidError] = useState('')
  const [voiding, setVoiding] = useState(false)

  // ── Print PO Modal State ───────────────────────────────────────────────────
  const [showPOModal, setShowPOModal] = useState(false)
  const [selectedPOForPrint, setSelectedPOForPrint] = useState(null)
  const [poItems, setPOItems] = useState([])

  // ── Load Master Data on Mount ──────────────────────────────────────────────
  useEffect(() => {
    const loadMaster = async () => {
      setLoadingMaster(true)
      try {
        const [unitRes, suppRes, uniRes, sizeRes, variantRows] = await Promise.all([
          supabase.from('unit').select('unit_id, unit_name, is_school').order('unit_name'),
          supabase
            .from('uniform_supplier')
            .select('supplier_id, supplier_name, supplier_code, is_active')
            .eq('is_active', true)
            .order('supplier_code'),
          supabase
            .from('uniform')
            .select('uniform_id, uniform_name, unit_id, is_universal, is_active, uniform_unit(unit_id)')
            .order('uniform_name'),
          supabase.from('uniform_size').select('*').order('display_order'),
          fetchAllRows((from, to) =>
            supabase
              .from('uniform_variant')
              .select('uniform_id, size_id, hpp, price')
              .order('variant_id')
              .range(from, to)
          ),
        ])

        if (unitRes.error) throw unitRes.error
        if (suppRes.error) throw suppRes.error
        if (uniRes.error) throw uniRes.error
        if (sizeRes.error) throw sizeRes.error

        setUnits((unitRes.data || []).filter(u => u.is_school))
        setSuppliers(suppRes.data || [])
        setUniforms(uniRes.data || [])
        setSizes(sizeRes.data || [])
        setVariants(variantRows || [])
      } catch (err) {
        console.error('Error loading master data:', err)
        setError('Gagal memuat data master: ' + err.message)
      } finally {
        setLoadingMaster(false)
      }
    }

    loadMaster()
  }, [])

  const loadPending = useCallback(async () => {
    setLoadingPending(true)
    try {
      const data = await fetchAllRows((from, to) =>
        supabase
          .from('uniform_purchase')
          .select(`
            purchase_id,
            po_number,
            purchase_date,
            invoice_no,
            status,
            supplier_id,
            supplier:uniform_supplier(supplier_name),
            items:uniform_purchase_item(unit_id, unit:unit(unit_name)),
            receipts:uniform_purchase_receipt(receipt_id)
          `)
          .eq('status', 'draft')
          .order('purchase_id', { ascending: false })
          .range(from, to)
      )
      setPending(data || [])
    } catch (err) {
      console.error('Error loading pending purchases:', err)
      setError('Gagal memuat daftar pending order: ' + err.message)
    } finally {
      setLoadingPending(false)
    }
  }, [])

  const loadHistoryList = useCallback(async () => {
    setLoadingHistory(true)
    try {
      const data = await fetchAllRows((from, to) =>
        supabase
          .from('uniform_purchase')
          .select(`
            purchase_id,
            po_number,
            purchase_date,
            invoice_no,
            status,
            is_voided,
            voided_at,
            void_reason,
            supplier_id,
            supplier:uniform_supplier(supplier_name),
            items:uniform_purchase_item(unit_id, unit:unit(unit_name))
          `)
          .eq('status', 'posted')
          .order('purchase_id', { ascending: false })
          .range(from, to)
      )
      setPurchases(data || [])
    } catch (err) {
      console.error('Error loading purchase history:', err)
      setError('Gagal memuat riwayat transaksi: ' + err.message)
    } finally {
      setLoadingHistory(false)
    }
  }, [])

  useEffect(() => {
    loadPending()
  }, [loadPending])

  useEffect(() => {
    if (activeTab === 'receive') {
      loadPending()
    } else if (activeTab === 'history') {
      loadHistoryList()
    }
  }, [activeTab, loadPending, loadHistoryList])

  // ── Stock Lookup (Race-Condition Safe + Paginated) ─────────────────────────
  const clearStock = useCallback(() => {
    stockReqIdRef.current += 1
    setCurrentStock([])
    setLoadingStock(false)
  }, [])

  const fetchStockForUniform = useCallback(async (uniformId) => {
    const reqId = ++stockReqIdRef.current
    if (!uniformId) {
      setCurrentStock([])
      setLoadingStock(false)
      return
    }
    setLoadingStock(true)
    try {
      const data = await fetchAllRows((from, to) =>
        supabase
          .from('uniform_stock_txn')
          .select('size_id, qty_delta')
          .eq('uniform_id', uniformId)
          .order('txn_id')
          .range(from, to)
      )

      if (stockReqIdRef.current !== reqId) return

      const stockMap = new Map()
      for (const row of data) {
        stockMap.set(row.size_id, (stockMap.get(row.size_id) || 0) + Number(row.qty_delta || 0))
      }

      const stockArray = Array.from(stockMap.entries()).map(([size_id, qty]) => ({
        size_id,
        qty: Math.max(0, qty),
      }))
      setCurrentStock(stockArray)
    } catch (e) {
      if (stockReqIdRef.current !== reqId) return
      console.error('Error fetching stock:', e)
      setCurrentStock([])
    } finally {
      if (stockReqIdRef.current === reqId) {
        setLoadingStock(false)
      }
    }
  }, [])

  // ── Wizard Helpers & O(1) Variant HPP ──────────────────────────────────────
  const variantHppMap = useMemo(() => {
    const map = new Map()
    for (const v of variants) {
      map.set(`${v.uniform_id}_${v.size_id}`, v.hpp || 0)
    }
    return map
  }, [variants])

  const uniformNameMap = useMemo(() => new Map(uniforms.map(u => [u.uniform_id, u.uniform_name])), [uniforms])
  const sizeNameMap = useMemo(() => new Map(sizes.map(s => [s.size_id, s.size_name])), [sizes])

  const getHpp = useCallback(
    (uid, sid) => variantHppMap.get(`${uid}_${sid}`) || 0,
    [variantHppMap]
  )

  const totals = useMemo(
    () => items.reduce((s, it) => s + Number(it.qty || 0) * Number(it.unit_cost || 0), 0),
    [items]
  )

  const handleAddOrMergeItem = useCallback((newItem) => {
    setItems(prev => {
      const existingIdx = prev.findIndex(
        item =>
          String(item.unit_id || '') === String(newItem.unit_id || '') &&
          item.uniform_id === newItem.uniform_id &&
          item.size_id === newItem.size_id
      )
      if (existingIdx !== -1) {
        return prev.map((item, idx) =>
          idx === existingIdx
            ? {
                ...item,
                qty: Number(item.qty) + Number(newItem.qty),
                unit_cost: Number(newItem.unit_cost) || Number(item.unit_cost),
              }
            : item
        )
      }
      return [...prev, newItem]
    })
    setError('')
  }, [])

  const validateStep = useCallback(
    (step) => {
      const missing = []
      if (step === 1) {
        if (!supplierId) missing.push('Supplier belum dipilih')
        if (!purchaseDate) missing.push('Tanggal order belum dipilih')
        return missing
      }
      if (step === 2) {
        if (!items.length) missing.push('Belum ada item yang ditambahkan')
        for (let i = 0; i < items.length; i++) {
          const it = items[i]
          const uniform = uniforms.find(u => u.uniform_id === it.uniform_id)
          if (!uniform?.is_universal && !it.unit_id) missing.push(`Item #${i + 1}: Unit belum dipilih`)
          if (!it.uniform_id) missing.push(`Item #${i + 1}: Seragam belum dipilih`)
          if (!it.size_id) missing.push(`Item #${i + 1}: Ukuran belum dipilih`)
          if (!Number(it.qty) || Number(it.qty) <= 0) missing.push(`Item #${i + 1}: Qty harus lebih dari 0`)
        }
        return missing
      }
      return missing
    },
    [supplierId, purchaseDate, items, uniforms]
  )

  const nextStep = () => {
    const missing = validateStep(currentStep)
    if (missing.length > 0) {
      setError(missing.join(', '))
      return
    }
    setError('')
    setCurrentStep(prev => Math.min(3, prev + 1))
  }

  const prevStep = () => {
    setError('')
    setCurrentStep(prev => Math.max(1, prev - 1))
  }

  const validateOrder = () => {
    const step1 = validateStep(1)
    if (step1.length > 0) return step1.join(', ')
    const step2 = validateStep(2)
    if (step2.length > 0) return step2.join(', ')
    return ''
  }

  const generatePONumber = async (poDate) => {
    const { data: settings, error: settingsErr } = await supabase
      .from('uniform_po_settings')
      .select('last_sequence, prefix')
      .eq('id', 1)
      .single()

    if (settingsErr) throw settingsErr

    const prevSequence = settings?.last_sequence ?? 0
    const newSequence = prevSequence + 1

    const monthRoman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']
    const parts = String(poDate || '').split('-').map(Number)
    const hasValidParts = parts.length === 3 && !Number.isNaN(parts[0]) && parts[1] >= 1 && parts[1] <= 12
    const yearNum = hasValidParts ? parts[0] : new Date().getFullYear()
    const monthIdx = hasValidParts ? parts[1] - 1 : new Date().getMonth()
    const month = monthRoman[monthIdx]
    const year = String(yearNum).slice(-2)
    const seq = String(newSequence).padStart(4, '0')
    const prefix = settings?.prefix || 'PO/CCS'

    return {
      poNumber: `${prefix}/${month}/${year}/${seq}`,
      sequence: newSequence,
      prevSequence,
    }
  }

  const handleResetOrder = () => {
    setItems([])
    setInvoiceNo('')
    setNotes('')
    setError('')
    setCurrentStep(1)
  }

  const save = async () => {
    const msg = validateOrder()
    if (msg) {
      setError(msg)
      return
    }
    setSaving(true)
    setError('')
    try {
      const headerUnitId = items.find(it => it.unit_id)?.unit_id || units[0]?.unit_id || null
      const userId = parseInt(localStorage.getItem('kr_id'), 10) || null

      let poResult = await generatePONumber(purchaseDate)
      let header = null
      for (let attempt = 0; attempt < 2; attempt++) {
        const { data: claimedSeq, error: seqErr } = await supabase
          .from('uniform_po_settings')
          .update({
            last_sequence: poResult.sequence,
            updated_at: new Date().toISOString(),
          })
          .eq('id', 1)
          .eq('last_sequence', poResult.prevSequence)
          .select('id')
          .maybeSingle()

        if (seqErr) throw seqErr
        if (!claimedSeq) {
          poResult = await generatePONumber(purchaseDate)
          continue
        }

        const { data: insertedHeader, error: herr } = await supabase
          .from('uniform_purchase')
          .insert([{
            unit_id: headerUnitId ? Number(headerUnitId) : null,
            supplier_id: Number(supplierId),
            purchase_date: purchaseDate,
            invoice_no: invoiceNo || null,
            notes: notes || null,
            status: 'draft',
            created_by: userId,
            po_number: poResult.poNumber,
          }])
          .select('purchase_id')
          .single()

        if (!herr) {
          header = insertedHeader
          break
        }
        if (herr.code === '23505' && attempt === 0) {
          poResult = await generatePONumber(purchaseDate)
          continue
        }
        throw herr
      }

      if (!header) {
        throw new Error('Gagal membuat PO karena bentrok nomor urut. Silakan coba lagi.')
      }

      const pid = header.purchase_id
      const payload = items.map(it => ({
        purchase_id: pid,
        unit_id: it.unit_id ? Number(it.unit_id) : null,
        uniform_id: it.uniform_id,
        size_id: it.size_id,
        qty: Number(it.qty),
        unit_cost: Number(it.unit_cost || 0),
      }))

      const { error: ierr } = await supabase.from('uniform_purchase_item').insert(payload)
      if (ierr) {
        await supabase.from('uniform_purchase').delete().eq('purchase_id', pid)
        throw ierr
      }

      handleResetOrder()
      await loadPending()
      setActiveTab('receive')
      setShowConfirm(true)
      showNotification(`PO ${poResult.poNumber} berhasil disimpan sebagai draft`, 'success')
    } catch (e) {
      setError('Gagal menyimpan PO: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  // ── Remaining Qty & Progress Helpers ───────────────────────────────────────
  const getRemainingMap = async (pid) => {
    const view = await supabase.from('v_uniform_purchase_item_progress').select('*').eq('purchase_id', pid)
    if (!view.error && Array.isArray(view.data)) {
      return new Map(view.data.map(x => [x.purchase_item_id, Number(x.qty_remaining || 0)]))
    }
    const [piRes, recRes] = await Promise.all([
      supabase.from('uniform_purchase_item').select('item_id, qty').eq('purchase_id', pid),
      supabase.from('uniform_purchase_receipt').select('receipt_id').eq('purchase_id', pid),
    ])
    const base = new Map((piRes.data || []).map(x => [x.item_id, Number(x.qty || 0)]))
    const ids = (recRes.data || []).map(r => r.receipt_id)
    if (!ids.length) return base
    const { data: ri } = await supabase
      .from('uniform_purchase_receipt_item')
      .select('purchase_item_id, qty_received, qty_rejected')
      .in('receipt_id', ids)
    const consumed = new Map()
    for (const row of ri || []) {
      const k = row.purchase_item_id
      consumed.set(k, (consumed.get(k) || 0) + Number(row.qty_received || 0) + Number(row.qty_rejected || 0))
    }
    const rem = new Map()
    for (const [k, q] of base.entries()) {
      rem.set(k, Math.max(0, q - (consumed.get(k) || 0)))
    }
    return rem
  }

  const loadProgress = async (pid) => {
    const [recRes, remMap] = await Promise.all([
      supabase
        .from('uniform_purchase_receipt')
        .select('receipt_id, receipt_date, notes, created_at')
        .eq('purchase_id', pid)
        .order('receipt_id', { ascending: false }),
      getRemainingMap(pid),
    ])
    if (!recRes.error) setReceipts(recRes.data || [])
    setReceiveRows(prev => prev.map(r => ({ ...r, qty_remaining: remMap.get(r.purchase_item_id) ?? r.qty_remaining })))
  }

  // ── Receive Goods ──────────────────────────────────────────────────────────
  const openReceive = async (pid) => {
    setPurchaseId(pid)
    setReceiveError('')
    setReceiptDate(getLocalDateWIB())
    setReceiptNotes('')
    try {
      const [piRes, recRes, progMap] = await Promise.all([
        supabase.from('uniform_purchase_item').select('item_id, uniform_id, size_id, unit_cost').eq('purchase_id', pid),
        supabase
          .from('uniform_purchase_receipt')
          .select('receipt_id, receipt_date, notes, created_at')
          .eq('purchase_id', pid)
          .order('receipt_id', { ascending: false }),
        getRemainingMap(pid),
      ])
      if (piRes.error) throw piRes.error
      if (recRes.error) throw recRes.error

      setReceiveRows(
        (piRes.data || []).map(r => ({
          purchase_item_id: r.item_id,
          uniform_id: r.uniform_id,
          size_id: r.size_id,
          qty_remaining: progMap.get(r.item_id) ?? 0,
          qty_receive: 0,
          qty_reject: 0,
          reject_reason: '',
          unit_cost: r.unit_cost,
          update_hpp: false,
        }))
      )
      setReceipts(recRes.data || [])
      setShowReceive(true)
    } catch (err) {
      setError('Gagal membuka form penerimaan: ' + err.message)
    }
  }

  const receiveAllForRow = (purchaseItemId) => {
    setReceiveRows(prev =>
      prev.map(x =>
        x.purchase_item_id === purchaseItemId
          ? { ...x, qty_receive: Number(x.qty_remaining || 0), qty_reject: 0, reject_reason: '' }
          : x
      )
    )
  }

  const receiveAllRows = () => {
    setReceiveRows(prev =>
      prev.map(x => ({
        ...x,
        qty_receive: Number(x.qty_remaining || 0),
        qty_reject: 0,
        reject_reason: '',
      }))
    )
  }

  const postReceipt = async () => {
    if (!purchaseId || saving) return
    setReceiveError('')
    const anyQty = receiveRows.some(r => Number(r.qty_receive) > 0 || Number(r.qty_reject) > 0)
    if (!anyQty) {
      setReceiveError('Isi jumlah diterima atau ditolak terlebih dahulu')
      return
    }
    for (const r of receiveRows) {
      const uName = uniformNameMap.get(r.uniform_id) || r.uniform_id
      const sName = sizeNameMap.get(r.size_id) || r.size_id
      if (Number(r.qty_reject) > 0 && !r.reject_reason?.trim()) {
        setReceiveError(`Alasan penolakan wajib diisi untuk: ${uName} (${sName})`)
        return
      }
      if (Number(r.qty_receive) + Number(r.qty_reject) > Number(r.qty_remaining)) {
        setReceiveError(`Diterima + Ditolak melebihi sisa untuk: ${uName} (${sName})`)
        return
      }
    }

    setSaving(true)
    try {
      const { data: purchaseHeader, error: phErr } = await supabase
        .from('uniform_purchase')
        .select('supplier_id, invoice_no')
        .eq('purchase_id', purchaseId)
        .single()
      if (phErr) throw phErr
      const poSupplierId = purchaseHeader?.supplier_id ?? null
      const poInvoiceNo = purchaseHeader?.invoice_no || ''
      const userId = parseInt(localStorage.getItem('kr_id'), 10) || null

      const { data: rec, error: rerr } = await supabase
        .from('uniform_purchase_receipt')
        .insert([{
          purchase_id: purchaseId,
          receipt_date: receiptDate || getLocalDateWIB(),
          notes: receiptNotes.trim() || null,
          received_by: userId,
        }])
        .select('receipt_id')
        .single()
      if (rerr) throw rerr
      const rid = rec.receipt_id

      const ritems = receiveRows
        .filter(r => Number(r.qty_receive) > 0 || Number(r.qty_reject) > 0)
        .map(r => ({
          receipt_id: rid,
          purchase_item_id: r.purchase_item_id,
          qty_received: Number(r.qty_receive) || 0,
          qty_rejected: Number(r.qty_reject) || 0,
          reject_reason: Number(r.qty_reject) > 0 ? r.reject_reason.trim() : null,
          unit_cost: Number(r.unit_cost || 0),
        }))
      const { error: rierr } = await supabase.from('uniform_purchase_receipt_item').insert(ritems)
      if (rierr) throw rierr

      const txnBatch = []
      const hppUpdates = []
      for (const ri of ritems) {
        if (Number(ri.qty_received) > 0) {
          const base = receiveRows.find(x => x.purchase_item_id === ri.purchase_item_id)
          if (!base) continue
          txnBatch.push({
            uniform_id: base.uniform_id,
            size_id: base.size_id,
            qty_delta: ri.qty_received,
            txn_type: 'purchase',
            ref_table: 'uniform_purchase_receipt',
            ref_id: rid,
            supplier_id: poSupplierId,
            created_by: userId,
            notes: poInvoiceNo ? `inv:${poInvoiceNo}` : 'purchase receipt',
          })
          if (base.update_hpp) {
            hppUpdates.push({ uniform_id: base.uniform_id, size_id: base.size_id, hpp: ri.unit_cost })
          }
        }
      }

      if (txnBatch.length > 0) {
        const { error: txnErr } = await supabase.from('uniform_stock_txn').insert(txnBatch)
        if (txnErr) throw txnErr
      }

      const appliedHpp = []
      for (const hu of hppUpdates) {
        const exists = variantHppMap.has(`${hu.uniform_id}_${hu.size_id}`)
        if (exists) {
          const { error: hppErr } = await supabase
            .from('uniform_variant')
            .update({ hpp: hu.hpp })
            .eq('uniform_id', hu.uniform_id)
            .eq('size_id', hu.size_id)
          if (!hppErr) appliedHpp.push(hu)
          else console.warn('Failed to update HPP:', hppErr)
        } else {
          const { error: hppErr } = await supabase
            .from('uniform_variant')
            .insert([{ uniform_id: hu.uniform_id, size_id: hu.size_id, hpp: hu.hpp, price: 0 }])
          if (!hppErr) appliedHpp.push(hu)
          else console.warn('Failed to insert variant HPP:', hppErr)
        }
      }

      if (appliedHpp.length > 0) {
        setVariants(prev => {
          const next = [...prev]
          for (const hu of appliedHpp) {
            const idx = next.findIndex(v => v.uniform_id === hu.uniform_id && v.size_id === hu.size_id)
            if (idx !== -1) next[idx] = { ...next[idx], hpp: hu.hpp }
            else next.push({ uniform_id: hu.uniform_id, size_id: hu.size_id, hpp: hu.hpp, price: 0 })
          }
          return next
        })
      }

      await loadProgress(purchaseId)
      const remMap = await getRemainingMap(purchaseId)
      const allZero = remMap.size > 0 && Array.from(remMap.values()).every(v => Number(v) === 0)
      if (allZero) {
        const { error: updErr } = await supabase
          .from('uniform_purchase')
          .update({ status: 'posted' })
          .eq('purchase_id', purchaseId)
        if (updErr) throw updErr
      }

      setReceiveRows(prev => prev.map(r => ({ ...r, qty_receive: 0, qty_reject: 0, reject_reason: '' })))
      await loadPending()
      if (allZero) await loadHistoryList()

      setReceiveError('')
      setShowReceive(false)
      showNotification(
        allZero ? 'Penerimaan berhasil disimpan. Purchase Order selesai!' : 'Penerimaan barang berhasil disimpan',
        'success'
      )
    } catch (e) {
      setReceiveError('Gagal menyimpan: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  // ── History Detail ─────────────────────────────────────────────────────────
  const openHistory = async (pid) => {
    try {
      const [hdrRes, piRes, progRes, recRes, remMap] = await Promise.all([
        supabase
          .from('uniform_purchase')
          .select('purchase_id, po_number, purchase_date, invoice_no, notes, status, is_voided, voided_at, void_reason, supplier:uniform_supplier(supplier_name)')
          .eq('purchase_id', pid)
          .single(),
        supabase
          .from('uniform_purchase_item')
          .select('item_id, uniform_id, size_id, qty, unit_cost')
          .eq('purchase_id', pid),
        supabase
          .from('v_uniform_purchase_item_progress')
          .select('purchase_item_id, qty_received, qty_rejected')
          .eq('purchase_id', pid),
        supabase
          .from('uniform_purchase_receipt')
          .select('receipt_id, receipt_date, notes, created_at')
          .eq('purchase_id', pid)
          .order('receipt_id', { ascending: false }),
        getRemainingMap(pid),
      ])

      if (hdrRes.error) throw hdrRes.error
      if (piRes.error) throw piRes.error
      if (recRes.error) throw recRes.error

      setHistoryHeader(hdrRes.data || null)
      const progByItemId = new Map((progRes.data || []).map(p => [p.purchase_item_id, p]))
      const computedItems = (piRes.data || []).map(x => {
        const prog = progByItemId.get(x.item_id)
        const rem = Number(remMap.get(x.item_id) || 0)
        return {
          purchase_item_id: x.item_id,
          uniform_id: x.uniform_id,
          size_id: x.size_id,
          qty_ordered: Number(x.qty || 0),
          qty_remaining: rem,
          qty_received: prog ? Number(prog.qty_received || 0) : Math.max(0, Number(x.qty || 0) - rem),
          qty_rejected: prog ? Number(prog.qty_rejected || 0) : 0,
          unit_cost: Number(x.unit_cost || 0),
        }
      })
      setHistoryItems(computedItems)
      setHistoryReceipts(recRes.data || [])
      setShowHistory(true)
    } catch (err) {
      showNotification('Gagal memuat detail transaksi: ' + err.message, 'error')
    }
  }

  // ── Edit Receipt ───────────────────────────────────────────────────────────
  const openEditReceipt = async (receipt) => {
    setEditReceiptError('')
    const { data: riData, error: riErr } = await supabase
      .from('uniform_purchase_receipt_item')
      .select(`
        receipt_item_id,
        purchase_item_id,
        qty_received,
        qty_rejected,
        reject_reason,
        unit_cost,
        purchase_item:uniform_purchase_item(uniform_id, size_id, qty)
      `)
      .eq('receipt_id', receipt.receipt_id)

    if (riErr) {
      showNotification('Gagal memuat data penerimaan: ' + riErr.message, 'error')
      return
    }

    setEditingReceipt({ ...receipt })
    setEditReceiptItems(
      (riData || []).map(r => ({
        receipt_item_id: r.receipt_item_id,
        purchase_item_id: r.purchase_item_id,
        uniform_id: r.purchase_item?.uniform_id,
        size_id: r.purchase_item?.size_id,
        qty_ordered: Number(r.purchase_item?.qty || 0),
        qty_received: Number(r.qty_received || 0),
        qty_received_orig: Number(r.qty_received || 0),
        qty_rejected: Number(r.qty_rejected || 0),
        qty_rejected_orig: Number(r.qty_rejected || 0),
        reject_reason: r.reject_reason || '',
        unit_cost: Number(r.unit_cost || 0),
      }))
    )
    setShowEditReceiptModal(true)
  }

  const saveEditReceipt = async () => {
    if (!editingReceipt || savingEdit) return
    setSavingEdit(true)
    setEditReceiptError('')
    let oldTxnsSnapshot = []
    let txnsDeleted = false
    let supplierIdForTxn = null
    const userId = parseInt(localStorage.getItem('kr_id'), 10) || null

    try {
      const rid = editingReceipt.receipt_id

      for (const row of editReceiptItems) {
        if (row.qty_received < 0) throw new Error('Qty diterima tidak boleh negatif')
        if ((row.qty_rejected ?? 0) < 0) throw new Error('Qty ditolak tidak boleh negatif')
        if (Number(row.qty_rejected || 0) > 0 && !String(row.reject_reason || '').trim()) {
          const uName = uniformNameMap.get(row.uniform_id) || row.uniform_id
          const sName = sizeNameMap.get(row.size_id) || row.size_id
          throw new Error(`Alasan penolakan wajib diisi untuk: ${uName} (${sName})`)
        }
      }

      const [phRes, piRes, otherRecRes] = await Promise.all([
        supabase
          .from('uniform_purchase')
          .select('supplier_id, is_voided')
          .eq('purchase_id', editingReceipt.purchase_id)
          .single(),
        supabase.from('uniform_purchase_item').select('item_id, qty').eq('purchase_id', editingReceipt.purchase_id),
        supabase.from('uniform_purchase_receipt').select('receipt_id').eq('purchase_id', editingReceipt.purchase_id).neq('receipt_id', rid),
      ])
      if (phRes.error) throw phRes.error
      if (phRes.data?.is_voided) throw new Error('PO yang sudah dibatalkan (void) tidak dapat diedit penerimaannya.')
      if (piRes.error) throw piRes.error
      if (otherRecRes.error) throw otherRecRes.error

      supplierIdForTxn = phRes.data?.supplier_id ?? null
      const orderedByItem = new Map((piRes.data || []).map(x => [x.item_id, Number(x.qty || 0)]))
      const otherIds = (otherRecRes.data || []).map(r => r.receipt_id)
      const otherConsumed = new Map()
      if (otherIds.length > 0) {
        const { data: otherRi, error: otherRiErr } = await supabase
          .from('uniform_purchase_receipt_item')
          .select('purchase_item_id, qty_received, qty_rejected')
          .in('receipt_id', otherIds)
        if (otherRiErr) throw otherRiErr
        for (const r of otherRi || []) {
          otherConsumed.set(
            r.purchase_item_id,
            (otherConsumed.get(r.purchase_item_id) || 0) + Number(r.qty_received || 0) + Number(r.qty_rejected || 0)
          )
        }
      }

      for (const row of editReceiptItems) {
        const ordered = orderedByItem.get(row.purchase_item_id) ?? Number(row.qty_ordered || 0)
        const totalAfterEdit =
          (otherConsumed.get(row.purchase_item_id) || 0) + Number(row.qty_received || 0) + Number(row.qty_rejected || 0)
        if (ordered > 0 && totalAfterEdit > ordered) {
          const uName = uniformNameMap.get(row.uniform_id) || row.uniform_id
          const sName = sizeNameMap.get(row.size_id) || row.size_id
          throw new Error(`Total diterima + ditolak (${totalAfterEdit}) melebihi qty pesanan (${ordered}) untuk: ${uName} (${sName})`)
        }
      }

      for (const row of editReceiptItems) {
        const delta = row.qty_received - row.qty_received_orig
        if (delta < 0) {
          const txnData = await fetchAllRows((from, to) => {
            let q = supabase
              .from('uniform_stock_txn')
              .select('qty_delta')
              .eq('uniform_id', row.uniform_id)
              .eq('size_id', row.size_id)
              .order('txn_id')
            q = supplierIdForTxn === null ? q.is('supplier_id', null) : q.eq('supplier_id', supplierIdForTxn)
            return q.range(from, to)
          })
          const currentSupplierStock = txnData.reduce((s, t) => s + Number(t.qty_delta || 0), 0)
          if (currentSupplierStock + delta < 0) {
            const uName = uniformNameMap.get(row.uniform_id) || row.uniform_id
            const sName = sizeNameMap.get(row.size_id) || row.size_id
            throw new Error(
              `Stok supplier tidak cukup untuk dikurangi: ${uName} (${sName}). ` +
                `Stok supplier saat ini: ${currentSupplierStock}, pengurangan: ${Math.abs(delta)}`
            )
          }
        }
      }

      const { data: existingTxns, error: snapErr } = await supabase
        .from('uniform_stock_txn')
        .select('uniform_id, size_id, qty_delta, txn_type, ref_table, ref_id, supplier_id, notes, created_by')
        .eq('ref_table', 'uniform_purchase_receipt')
        .eq('ref_id', rid)
      if (snapErr) throw snapErr
      oldTxnsSnapshot = existingTxns || []

      for (const row of editReceiptItems) {
        if (row.qty_received === 0 && (row.qty_rejected ?? 0) === 0) {
          const { error: delErr } = await supabase
            .from('uniform_purchase_receipt_item')
            .delete()
            .eq('receipt_item_id', row.receipt_item_id)
          if (delErr) throw delErr
        } else {
          const { error: updErr } = await supabase
            .from('uniform_purchase_receipt_item')
            .update({
              qty_received: row.qty_received,
              qty_rejected: row.qty_rejected ?? 0,
              reject_reason: row.qty_rejected > 0 ? String(row.reject_reason || '').trim() || null : null,
              unit_cost: row.unit_cost,
            })
            .eq('receipt_item_id', row.receipt_item_id)
          if (updErr) throw updErr
        }
      }

      const allItemsCleared = editReceiptItems.every(r => Number(r.qty_received) === 0 && Number(r.qty_rejected ?? 0) === 0)

      if (oldTxnsSnapshot.length > 0) {
        const { error: delTxnErr } = await supabase
          .from('uniform_stock_txn')
          .delete()
          .eq('ref_table', 'uniform_purchase_receipt')
          .eq('ref_id', rid)
        if (delTxnErr) throw delTxnErr
        txnsDeleted = true
      }

      if (allItemsCleared) {
        const { error: delRecErr } = await supabase
          .from('uniform_purchase_receipt')
          .delete()
          .eq('receipt_id', rid)
        if (delRecErr) throw delRecErr
      } else {
        const { error: recUpdErr } = await supabase
          .from('uniform_purchase_receipt')
          .update({ receipt_date: editingReceipt.receipt_date, notes: editingReceipt.notes || null })
          .eq('receipt_id', rid)
        if (recUpdErr) throw recUpdErr

        const newTxns = editReceiptItems
          .filter(r => r.qty_received > 0)
          .map(r => ({
            uniform_id: r.uniform_id,
            size_id: r.size_id,
            qty_delta: r.qty_received,
            txn_type: 'purchase',
            ref_table: 'uniform_purchase_receipt',
            ref_id: rid,
            supplier_id: supplierIdForTxn,
            created_by: userId,
            notes: 'purchase receipt (edited)',
          }))
        if (newTxns.length > 0) {
          const { error: txnInsErr } = await supabase.from('uniform_stock_txn').insert(newTxns)
          if (txnInsErr) throw txnInsErr
        }
      }

      const remMap = await getRemainingMap(editingReceipt.purchase_id)
      const allZero = remMap.size > 0 && Array.from(remMap.values()).every(v => Number(v) === 0)
      const { error: statusUpdErr } = await supabase
        .from('uniform_purchase')
        .update({ status: allZero ? 'posted' : 'draft' })
        .eq('purchase_id', editingReceipt.purchase_id)
      if (statusUpdErr) throw statusUpdErr

      if (purchaseId === editingReceipt.purchase_id) {
        await loadProgress(editingReceipt.purchase_id)
      }
      if (historyHeader?.purchase_id === editingReceipt.purchase_id) {
        await openHistory(editingReceipt.purchase_id)
      }
      await Promise.all([loadPending(), loadHistoryList()])

      setShowEditReceiptModal(false)
      setEditingReceipt(null)
      setEditReceiptItems([])
      showNotification(
        allItemsCleared
          ? 'Riwayat penerimaan kosong telah dihapus dan status PO diperbarui'
          : 'Riwayat penerimaan berhasil diperbarui',
        'success'
      )
    } catch (e) {
      if (txnsDeleted && oldTxnsSnapshot.length > 0) {
        try {
          await supabase.from('uniform_stock_txn').insert(oldTxnsSnapshot)
        } catch (restoreErr) {
          console.error('Failed to restore stock txns after edit receipt error:', restoreErr)
        }
      }
      setEditReceiptError(e.message)
    } finally {
      setSavingEdit(false)
    }
  }

  // ── Print PO ───────────────────────────────────────────────────────────────
  const handlePrintPO = async (purchase) => {
    try {
      const [purchaseRes, itemsRes] = await Promise.all([
        supabase
          .from('uniform_purchase')
          .select(`
            *,
            supplier:uniform_supplier(supplier_id, supplier_name, supplier_code, address, city, postal_code, province, phone, contact_person)
          `)
          .eq('purchase_id', purchase.purchase_id)
          .single(),
        supabase
          .from('uniform_purchase_item')
          .select('*, unit:unit(unit_id, unit_name)')
          .eq('purchase_id', purchase.purchase_id),
      ])

      if (purchaseRes.error) throw purchaseRes.error
      if (itemsRes.error) throw itemsRes.error

      setSelectedPOForPrint(purchaseRes.data)
      setPOItems(itemsRes.data || [])
      setShowPOModal(true)
    } catch (e) {
      console.error('Error loading PO data:', e)
      showNotification('Gagal memuat data PO: ' + e.message, 'error')
    }
  }

  // ── Delete Draft Purchase ──────────────────────────────────────────────────
  const confirmDeleteDraft = async () => {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    const pid = deleteTarget.purchase_id
    try {
      const { data: purchase, error: checkError } = await supabase
        .from('uniform_purchase')
        .select('status')
        .eq('purchase_id', pid)
        .single()
      if (checkError) throw checkError

      if (purchase.status !== 'draft') {
        setDeleteTarget(null)
        showNotification('Hanya pesanan draft yang bisa dihapus. Gunakan Batalkan untuk pesanan selesai.', 'error')
        return
      }

      const { count: recCount, error: recCountErr } = await supabase
        .from('uniform_purchase_receipt')
        .select('receipt_id', { count: 'exact', head: true })
        .eq('purchase_id', pid)
      if (recCountErr) throw recCountErr
      if ((recCount || 0) > 0) {
        setDeleteTarget(null)
        showNotification('Pesanan draft ini sudah memiliki riwayat penerimaan sebagian sehingga tidak dapat dihapus.', 'error')
        return
      }

      const { error: itemsError } = await supabase.from('uniform_purchase_item').delete().eq('purchase_id', pid)
      if (itemsError) throw itemsError

      const { error: deleteError } = await supabase.from('uniform_purchase').delete().eq('purchase_id', pid)
      if (deleteError) throw deleteError

      setDeleteTarget(null)
      await loadPending()
      showNotification(`Pesanan draft #${pid} berhasil dihapus`, 'success')
    } catch (err) {
      console.error('Error deleting purchase:', err)
      showNotification('Gagal menghapus pesanan: ' + err.message, 'error')
    } finally {
      setDeleting(false)
    }
  }

  // ── Void Posted Purchase ───────────────────────────────────────────────────
  const voidPurchase = async () => {
    if (voiding) return
    if (!voidingPurchase || !voidReason.trim()) {
      setVoidError('Alasan pembatalan harus diisi')
      return
    }

    setVoiding(true)
    setVoidError('')
    const userId = parseInt(localStorage.getItem('kr_id'), 10) || null

    try {
      const { data: purchase, error: checkError } = await supabase
        .from('uniform_purchase')
        .select('is_voided, status, supplier_id, po_number')
        .eq('purchase_id', voidingPurchase.purchase_id)
        .single()

      if (checkError) throw checkError
      if (purchase.is_voided) {
        setVoidError('Pesanan ini sudah dibatalkan')
        return
      }
      if (purchase.status === 'draft') {
        setVoidError('Pesanan draft sebaiknya dihapus, bukan dibatalkan')
        return
      }

      const poSupplierId = purchase.supplier_id ?? voidingPurchase.supplier_id ?? null

      const { data: poReceipts, error: receiptsError } = await supabase
        .from('uniform_purchase_receipt')
        .select('receipt_id')
        .eq('purchase_id', voidingPurchase.purchase_id)
      if (receiptsError) throw receiptsError

      if (!poReceipts || poReceipts.length === 0) {
        const { error: voidErrorRes } = await supabase
          .from('uniform_purchase')
          .update({
            is_voided: true,
            voided_at: new Date().toISOString(),
            voided_by: userId,
            void_reason: voidReason.trim(),
          })
          .eq('purchase_id', voidingPurchase.purchase_id)
          .eq('is_voided', false)
        if (voidErrorRes) throw voidErrorRes

        setShowVoidModal(false)
        setVoidingPurchase(null)
        setVoidReason('')
        await loadHistoryList()
        showNotification(`Pesanan #${voidingPurchase.purchase_id} berhasil dibatalkan`, 'success')
        return
      }

      const receiptIds = poReceipts.map(r => r.receipt_id)
      const { data: receiptItems, error: itemsError } = await supabase
        .from('uniform_purchase_receipt_item')
        .select(`
          qty_received,
          uniform_purchase_item!inner (
            uniform_id,
            size_id
          )
        `)
        .in('receipt_id', receiptIds)
      if (itemsError) throw itemsError

      const aggregatedMap = new Map()
      for (const item of receiptItems || []) {
        const qty = Number(item.qty_received || 0)
        if (qty <= 0) continue
        const uid = item.uniform_purchase_item.uniform_id
        const sid = item.uniform_purchase_item.size_id
        const key = `${uid}_${sid}`
        const existing = aggregatedMap.get(key)
        if (existing) {
          existing.qty_received += qty
        } else {
          aggregatedMap.set(key, { uniform_id: uid, size_id: sid, qty_received: qty })
        }
      }
      const flatItems = Array.from(aggregatedMap.values())

      const stockValidationErrors = []
      for (const item of flatItems) {
        const txnData = await fetchAllRows((from, to) => {
          let q = supabase
            .from('uniform_stock_txn')
            .select('qty_delta')
            .eq('uniform_id', item.uniform_id)
            .eq('size_id', item.size_id)
            .order('txn_id')
          q = poSupplierId === null ? q.is('supplier_id', null) : q.eq('supplier_id', poSupplierId)
          return q.range(from, to)
        })

        const stockNow = txnData.reduce((sum, txn) => sum + Number(txn.qty_delta || 0), 0)
        if (stockNow < item.qty_received) {
          stockValidationErrors.push({
            uniform_name: uniformNameMap.get(item.uniform_id) || `ID ${item.uniform_id}`,
            size_name: sizeNameMap.get(item.size_id) || `ID ${item.size_id}`,
            qty_to_reverse: item.qty_received,
            current_stock: stockNow,
            shortage: item.qty_received - stockNow,
          })
        }
      }

      if (stockValidationErrors.length > 0) {
        let errorMsg = 'TIDAK BISA VOID: Stok supplier tidak cukup untuk dikembalikan!\n\n'
        stockValidationErrors.forEach((err, idx) => {
          errorMsg += `${idx + 1}. ${err.uniform_name} (${err.size_name}): perlu balik ${err.qty_to_reverse} pcs, stok supplier ${err.current_stock} pcs (kurang ${err.shortage} pcs)\n`
        })
        errorMsg += '\nBarang dari supplier ini kemungkinan sudah terjual atau disesuaikan keluar.'
        setVoidError(errorMsg)
        return
      }

      const voidReversalTxns = flatItems.map(item => ({
        uniform_id: item.uniform_id,
        size_id: item.size_id,
        supplier_id: poSupplierId,
        qty_delta: -item.qty_received,
        txn_type: 'void',
        ref_table: 'uniform_purchase',
        ref_id: voidingPurchase.purchase_id,
        created_by: userId,
        notes: `VOID PO ${purchase.po_number || `#${voidingPurchase.purchase_id}`}: ${voidReason.trim()} (reversed ${item.qty_received} pcs)`,
      }))

      if (voidReversalTxns.length > 0) {
        const { error: historyError } = await supabase.from('uniform_stock_txn').insert(voidReversalTxns)
        if (historyError) throw historyError
      }

      const { error: voidUpdateErr } = await supabase
        .from('uniform_purchase')
        .update({
          is_voided: true,
          voided_at: new Date().toISOString(),
          voided_by: userId,
          void_reason: voidReason.trim(),
        })
        .eq('purchase_id', voidingPurchase.purchase_id)
        .eq('is_voided', false)
      if (voidUpdateErr) throw voidUpdateErr

      setShowVoidModal(false)
      setVoidingPurchase(null)
      setVoidReason('')
      await loadHistoryList()
      showNotification(`Pesanan #${voidingPurchase.purchase_id} berhasil dibatalkan dan stok disesuaikan`, 'success')
    } catch (err) {
      console.error('Error voiding purchase:', err)
      setVoidError('Gagal membatalkan pesanan: ' + (err.message || JSON.stringify(err)))
    } finally {
      setVoiding(false)
    }
  }

  // ── UI Styling Tokens ──────────────────────────────────────────────────────
  const redTone = getToneStyle('red', theme, isDark)
  const greenTone = getToneStyle('green', theme, isDark)
  const toastTone = notif.type === 'error' ? redTone : greenTone

  const navTabs = [
    { id: 'order', label: 'Buat Order Baru', icon: faPlus },
    { id: 'receive', label: 'Terima Barang', icon: faBoxOpen, badge: pending.length },
    { id: 'history', label: 'Riwayat Transaksi', icon: faClipboardList },
  ]

  return (
    <div className="p-4 sm:p-6 space-y-5" style={{ background: theme.pageBg, minHeight: '100%' }}>
      {/* Floating Toast Notification */}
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

      {/* Minimalist Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg border flex items-center justify-center shrink-0"
            style={{ background: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
          >
            <FontAwesomeIcon icon={faTruck} className="text-base" />
          </div>
          <div>
            <h1
              className="text-xl font-semibold tracking-tight"
              style={{ color: theme.textPrimary, letterSpacing: '-0.02em', margin: 0 }}
            >
              Purchase Order Seragam
            </h1>
            <p className="text-xs mt-0.5" style={{ color: theme.textSecondary, margin: '2px 0 0 0' }}>
              Buat PO supplier, cetak dokumen PO, catat penerimaan barang parsial, dan kelola riwayat stok masuk.
            </p>
          </div>
        </div>
      </div>

      {/* Global Inline Error Banner (visible across all tabs) */}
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

      {/* Underline Navigation Tabs */}
      <div className="flex flex-wrap items-center" style={{ borderBottom: `1px solid ${theme.border}`, gap: '24px' }}>
        {navTabs.map(tab => {
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id)
                setError('')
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
              }}
            >
              <FontAwesomeIcon icon={tab.icon} className="text-xs" />
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span
                  className="px-2 py-0.5 text-[10px] rounded-full font-semibold"
                  style={{
                    background: redTone.bg,
                    color: redTone.text,
                    border: `1px solid ${redTone.border}`,
                  }}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Main Content */}
      {loadingMaster && activeTab === 'order' ? (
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
          Memuat data supplier, seragam, dan ukuran...
        </div>
      ) : activeTab === 'order' ? (
        <OrderWizardTab
          theme={theme}
          isDark={isDark}
          units={units}
          suppliers={suppliers}
          uniforms={uniforms}
          activeUniforms={activeUniforms}
          sizes={sizes}
          activeSizes={activeSizes}
          supplierId={supplierId}
          setSupplierId={setSupplierId}
          purchaseDate={purchaseDate}
          setPurchaseDate={setPurchaseDate}
          invoiceNo={invoiceNo}
          setInvoiceNo={setInvoiceNo}
          notes={notes}
          setNotes={setNotes}
          items={items}
          setItems={setItems}
          totals={totals}
          currentStep={currentStep}
          setCurrentStep={setCurrentStep}
          saving={saving}
          onSave={save}
          onReset={handleResetOrder}
          getHpp={getHpp}
          currentStock={currentStock}
          loadingStock={loadingStock}
          onSelectUniformForStock={fetchStockForUniform}
          onClearStock={clearStock}
          error={error}
          setError={setError}
          validateStep={validateStep}
          nextStep={nextStep}
          prevStep={prevStep}
          onAddOrMergeItem={handleAddOrMergeItem}
        />
      ) : activeTab === 'receive' ? (
        <PendingReceiveTab
          theme={theme}
          isDark={isDark}
          pending={pending}
          loadingPending={loadingPending}
          hasVoidPermission={hasVoidPermission}
          onRefresh={loadPending}
          onOpenReceive={openReceive}
          onPrintPO={handlePrintPO}
          onRequestDelete={p => setDeleteTarget(p)}
        />
      ) : (
        <PurchaseHistoryTab
          theme={theme}
          isDark={isDark}
          purchases={purchases}
          loadingHistory={loadingHistory}
          hasVoidPermission={hasVoidPermission}
          onRefresh={loadHistoryList}
          onOpenHistory={openHistory}
          onPrintPO={handlePrintPO}
          onOpenVoid={p => {
            setVoidError('')
            setVoidReason('')
            setVoidingPurchase(p)
            setShowVoidModal(true)
          }}
        />
      )}

      {/* Action Modals */}
      <PurchaseActionModals
        theme={theme}
        isDark={isDark}
        uniforms={uniforms}
        sizes={sizes}
        showConfirm={showConfirm}
        setShowConfirm={setShowConfirm}
        onGoToReceiveTab={() => {
          setShowConfirm(false)
          setActiveTab('receive')
        }}
        showReceive={showReceive}
        onCloseReceive={() => {
          setShowReceive(false)
          setReceiveError('')
        }}
        purchaseId={purchaseId}
        receiveRows={receiveRows}
        setReceiveRows={setReceiveRows}
        receiptDate={receiptDate}
        setReceiptDate={setReceiptDate}
        receiptNotes={receiptNotes}
        setReceiptNotes={setReceiptNotes}
        receiveAllRows={receiveAllRows}
        receiveAllForRow={receiveAllForRow}
        postReceipt={postReceipt}
        saving={saving}
        receiveError={receiveError}
        receipts={receipts}
        onOpenEditReceipt={openEditReceipt}
        showHistory={showHistory}
        setShowHistory={setShowHistory}
        historyHeader={historyHeader}
        historyItems={historyItems}
        historyReceipts={historyReceipts}
        showEditReceiptModal={showEditReceiptModal}
        onCloseEditReceipt={() => {
          setShowEditReceiptModal(false)
          setEditingReceipt(null)
          setEditReceiptItems([])
          setEditReceiptError('')
        }}
        editingReceipt={editingReceipt}
        setEditingReceipt={setEditingReceipt}
        editReceiptItems={editReceiptItems}
        setEditReceiptItems={setEditReceiptItems}
        editReceiptError={editReceiptError}
        savingEdit={savingEdit}
        saveEditReceipt={saveEditReceipt}
        deleteTarget={deleteTarget}
        onCloseDeleteModal={() => setDeleteTarget(null)}
        onConfirmDeleteDraft={confirmDeleteDraft}
        deleting={deleting}
        showVoidModal={showVoidModal}
        onCloseVoidModal={() => {
          setShowVoidModal(false)
          setVoidingPurchase(null)
          setVoidReason('')
          setVoidError('')
        }}
        voidingPurchase={voidingPurchase}
        voidReason={voidReason}
        setVoidReason={setVoidReason}
        voidError={voidError}
        voiding={voiding}
        voidPurchase={voidPurchase}
      />

      {/* PO Print Modal */}
      <POModal
        isOpen={showPOModal}
        onClose={() => {
          setShowPOModal(false)
          setSelectedPOForPrint(null)
          setPOItems([])
        }}
        purchase={selectedPOForPrint}
        items={poItems}
        uniforms={uniforms}
        sizes={sizes}
        units={units}
      />
    </div>
  )
}
