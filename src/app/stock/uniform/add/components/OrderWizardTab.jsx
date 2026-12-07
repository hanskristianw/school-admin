'use client'

import { useState } from 'react'
import Modal from '@/components/ui/modal'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck, faExclamationTriangle, faArrowRight, faArrowLeft,
  faPlus, faTrash, faPenToSquare, faGlobe, faInfoCircle,
  faRotateLeft, faSpinner
} from '@fortawesome/free-solid-svg-icons'
import { formatCurrency, toNumber } from '@/lib/utils'
import { getToneStyle } from '@/app/sales/uniform/lib/uniformSalesHelpers'

const UNIVERSAL_UNIT_OPTION = '__universal__'

export default function OrderWizardTab({
  theme,
  isDark,
  units,
  suppliers,
  uniforms,
  activeUniforms,
  sizes,
  activeSizes,
  supplierId,
  setSupplierId,
  purchaseDate,
  setPurchaseDate,
  invoiceNo,
  setInvoiceNo,
  notes,
  setNotes,
  items,
  setItems,
  totals,
  currentStep,
  setCurrentStep,
  saving,
  onSave,
  onReset,
  getHpp,
  currentStock,
  loadingStock,
  onSelectUniformForStock,
  onClearStock,
  error,
  setError,
  validateStep,
  nextStep,
  prevStep,
  onAddOrMergeItem,
}) {
  const [showAddItemModal, setShowAddItemModal] = useState(false)
  const [showItemAddedConfirm, setShowItemAddedConfirm] = useState(false)
  const [modalError, setModalError] = useState('')
  const [newItem, setNewItem] = useState({
    unit_id: '',
    uniform_id: '',
    size_id: '',
    qty: 1,
    unit_cost: 0,
  })

  const greenTone = getToneStyle('green', theme, isDark)
  const yellowTone = getToneStyle('yellow', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const redTone = getToneStyle('red', theme, isDark)
  const neutralTone = getToneStyle('neutral', theme, isDark)

  const uniformMap = new Map(uniforms.map(u => [u.uniform_id, u]))
  const sizeMap = new Map(sizes.map(s => [s.size_id, s]))
  const unitMap = new Map(units.map(u => [u.unit_id, u.unit_name]))

  const inputStyle = {
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    padding: '8px 12px',
    fontSize: '13px',
    width: '100%',
    outline: 'none',
  }

  const cardStyle = {
    background: theme.cardBg,
    border: `1px solid ${theme.border}`,
    borderRadius: '8px',
  }

  const primaryBtnStyle = {
    background: theme.textPrimary,
    color: theme.cardBg,
    borderRadius: '6px',
    padding: '8px 16px',
    fontSize: '13px',
    fontWeight: 600,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    cursor: 'pointer',
    border: 'none',
  }

  const secondaryBtnStyle = {
    background: 'transparent',
    color: theme.textPrimary,
    border: `1px solid ${theme.border}`,
    borderRadius: '6px',
    padding: '8px 16px',
    fontSize: '13px',
    fontWeight: 500,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    cursor: 'pointer',
  }

  const openAddItem = () => {
    if (items.length >= 100) return
    setModalError('')
    onClearStock()
    setNewItem({ unit_id: '', uniform_id: '', size_id: '', qty: 1, unit_cost: 0 })
    setShowAddItemModal(true)
  }

  const closeAddItemModal = () => {
    setShowAddItemModal(false)
    setModalError('')
    onClearStock()
    setNewItem({ unit_id: '', uniform_id: '', size_id: '', qty: 1, unit_cost: 0 })
  }

  const handleConfirmAddItem = () => {
    const isUniversalSelection = newItem.unit_id === UNIVERSAL_UNIT_OPTION
    const selectedUniform = uniformMap.get(newItem.uniform_id)
    const isUniversalUniform = Boolean(selectedUniform?.is_universal)

    if (!newItem.unit_id) {
      setModalError('Pilih Unit atau Universal terlebih dahulu')
      return
    }
    if (isUniversalSelection && !isUniversalUniform) {
      setModalError('Item yang dipilih bukan item Universal')
      return
    }
    if (!newItem.uniform_id || !newItem.size_id || !Number(newItem.qty) || Number(newItem.qty) <= 0) {
      setModalError('Lengkapi seragam, ukuran, dan quantity (> 0)')
      return
    }

    const normalizedUnitId = isUniversalSelection ? '' : String(newItem.unit_id)
    onAddOrMergeItem({
      unit_id: normalizedUnitId,
      uniform_id: Number(newItem.uniform_id),
      size_id: Number(newItem.size_id),
      qty: Math.max(1, Number(newItem.qty)),
      unit_cost: Math.max(0, Number(newItem.unit_cost || 0)),
    })

    setModalError('')
    setShowItemAddedConfirm(true)
  }

  const continueAddingItems = () => {
    const keepUnit = newItem.unit_id
    onClearStock()
    setNewItem({ unit_id: keepUnit, uniform_id: '', size_id: '', qty: 1, unit_cost: 0 })
    setModalError('')
    setShowItemAddedConfirm(false)
  }

  const finishAddingItems = () => {
    setShowItemAddedConfirm(false)
    closeAddItemModal()
  }

  const handleInlineItemChange = (idx, field, rawValue) => {
    setItems(prev =>
      prev.map((it, i) => {
        if (i !== idx) return it
        if (field === 'qty') {
          return { ...it, qty: Math.max(1, toNumber(rawValue)) }
        }
        if (field === 'unit_cost') {
          return { ...it, unit_cost: Math.max(0, toNumber(rawValue)) }
        }
        return it
      })
    )
  }

  const step1Missing = validateStep(1)
  const step2Missing = validateStep(2)
  const selectedSupplier = suppliers.find(s => String(s.supplier_id) === String(supplierId))
  const totalQty = items.reduce((sum, it) => sum + Number(it.qty || 0), 0)

  const renderUnitBadge = (it, uniform) => {
    const isUniversal = Boolean(uniform?.is_universal)
    const unitName = it.unit_id ? unitMap.get(Number(it.unit_id)) : null

    if (unitName) {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="text-xs px-2 py-0.5 rounded-full font-medium"
            style={{ background: blueTone.bg, color: blueTone.text, border: `1px solid ${blueTone.border}` }}
          >
            {unitName}
          </span>
          {isUniversal && (
            <span
              className="text-[11px] px-1.5 py-0.5 rounded-full font-medium inline-flex items-center gap-1"
              style={{ background: neutralTone.bg, color: neutralTone.text, border: `1px solid ${neutralTone.border}` }}
            >
              <FontAwesomeIcon icon={faGlobe} className="text-[9px]" />
              Universal
            </span>
          )}
        </div>
      )
    }

    if (isUniversal) {
      return (
        <span
          className="text-xs px-2 py-0.5 rounded-full font-medium inline-flex items-center gap-1"
          style={{ background: yellowTone.bg, color: yellowTone.text, border: `1px solid ${yellowTone.border}` }}
        >
          <FontAwesomeIcon icon={faGlobe} className="text-[10px]" />
          Universal
        </span>
      )
    }

    return <span style={{ color: theme.textSecondary }}>-</span>
  }

  return (
    <div className="space-y-4">
      {/* Wizard Progress Indicator */}
      <div className="p-4 sm:p-5" style={cardStyle}>
        <div className="flex items-center justify-between">
          {[1, 2, 3].map((step) => {
            const isActive = currentStep === step
            const isCompleted = currentStep > step
            const circleStyle = isCompleted
              ? { background: greenTone.bg, color: greenTone.text, border: `1px solid ${greenTone.border}` }
              : isActive
              ? { background: theme.textPrimary, color: theme.cardBg, border: `1px solid ${theme.textPrimary}` }
              : { background: theme.subtleBg, color: theme.textSecondary, border: `1px solid ${theme.border}` }

            return (
              <div key={step} className="flex items-center flex-1">
                <div className="flex flex-col items-center flex-1">
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold transition-colors"
                    style={circleStyle}
                  >
                    {isCompleted ? <FontAwesomeIcon icon={faCheck} /> : step}
                  </div>
                  <div
                    className="mt-2 text-xs font-medium text-center"
                    style={{
                      color: isActive
                        ? theme.textPrimary
                        : isCompleted
                        ? greenTone.text
                        : theme.textSecondary,
                      fontWeight: isActive ? 600 : 500,
                    }}
                  >
                    {step === 1 && 'Info Pembelian'}
                    {step === 2 && 'Pilih Item'}
                    {step === 3 && 'Review & Simpan'}
                  </div>
                </div>
                {step < 3 && (
                  <div
                    className="flex-1 h-px mx-2 sm:mx-4"
                    style={{ background: isCompleted ? greenTone.border : theme.border }}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Step 1: Info Pembelian */}
      {currentStep === 1 && (
        <div className="p-4 sm:p-6 space-y-5" style={cardStyle}>
          <div className="flex items-center gap-2.5 pb-3 border-b" style={{ borderColor: theme.border }}>
            <span
              className="w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center"
              style={{ background: theme.subtleBg, color: theme.textPrimary, border: `1px solid ${theme.border}` }}
            >
              1
            </span>
            <h2 className="text-base font-semibold" style={{ color: theme.textPrimary }}>
              Informasi Pembelian
            </h2>
          </div>

          {step1Missing.length > 0 && (
            <div
              className="p-3.5 rounded-lg border text-xs flex items-start gap-2.5"
              style={{ background: yellowTone.bg, borderColor: yellowTone.border, color: yellowTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold mb-1">Lengkapi informasi berikut untuk melanjutkan:</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {step1Missing.map((msg, idx) => (
                    <li key={idx}>{msg}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-2" style={{ color: theme.textPrimary }}>
              Supplier <span style={{ color: redTone.text }}>*</span>
            </label>
            {suppliers.length === 0 ? (
              <div
                className="p-4 rounded-lg border text-xs"
                style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
              >
                Belum ada supplier aktif. Tambahkan supplier di menu Master Data Supplier terlebih dahulu.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {suppliers.map(s => {
                  const selected = String(supplierId) === String(s.supplier_id)
                  return (
                    <button
                      key={s.supplier_id}
                      type="button"
                      onClick={() => setSupplierId(String(s.supplier_id))}
                      className="p-3.5 text-left transition-colors cursor-pointer"
                      style={{
                        borderRadius: '8px',
                        background: selected ? theme.subtleBg : theme.cardBg,
                        border: selected
                          ? `1.5px solid ${theme.textPrimary}`
                          : `1px solid ${theme.border}`,
                        color: theme.textPrimary,
                      }}
                    >
                      <div className="flex items-start gap-2.5">
                        <div
                          className="w-4 h-4 rounded-full mt-0.5 flex items-center justify-center shrink-0"
                          style={{
                            border: `1.5px solid ${selected ? theme.textPrimary : theme.borderHover}`,
                            background: selected ? theme.textPrimary : 'transparent',
                            color: theme.cardBg,
                          }}
                        >
                          {selected && <FontAwesomeIcon icon={faCheck} className="text-[9px]" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold truncate">{s.supplier_name}</div>
                          {s.supplier_code && (
                            <div
                              className="text-[11px] font-mono mt-0.5"
                              style={{ color: theme.textSecondary }}
                            >
                              {s.supplier_code}
                            </div>
                          )}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                Tanggal Order <span style={{ color: redTone.text }}>*</span>
              </label>
              <input
                type="date"
                value={purchaseDate}
                onChange={e => setPurchaseDate(e.target.value)}
                style={{
                  ...inputStyle,
                  borderColor: !purchaseDate ? redTone.border : theme.border,
                }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                No. Invoice / Referensi
              </label>
              <input
                type="text"
                value={invoiceNo}
                onChange={e => setInvoiceNo(e.target.value)}
                placeholder="Opsional"
                style={inputStyle}
              />
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={nextStep} style={primaryBtnStyle}>
              <span>Lanjut ke Item</span>
              {step1Missing.length > 0 && (
                <span
                  className="px-1.5 py-0.5 text-[10px] rounded-full"
                  style={{ background: redTone.bg, color: redTone.text }}
                >
                  {step1Missing.length}
                </span>
              )}
              <FontAwesomeIcon icon={faArrowRight} className="text-xs" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Pilih Item */}
      {currentStep === 2 && (
        <div className="p-4 sm:p-6 space-y-4" style={cardStyle}>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: theme.border }}>
            <div className="flex items-center gap-2.5">
              <span
                className="w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center"
                style={{ background: theme.subtleBg, color: theme.textPrimary, border: `1px solid ${theme.border}` }}
              >
                2
              </span>
              <h2 className="text-base font-semibold" style={{ color: theme.textPrimary }}>
                Item yang Dipesan
              </h2>
              {items.length > 0 && (
                <span className="text-xs font-mono" style={{ color: theme.textSecondary }}>
                  ({items.length}/100)
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={openAddItem}
              disabled={items.length >= 100}
              title={items.length >= 100 ? 'Maksimal 100 item' : 'Tambah item baru'}
              style={{
                ...primaryBtnStyle,
                opacity: items.length >= 100 ? 0.5 : 1,
                cursor: items.length >= 100 ? 'not-allowed' : 'pointer',
              }}
            >
              <FontAwesomeIcon icon={faPlus} className="text-xs" />
              <span>Tambah Item</span>
            </button>
          </div>

          {step2Missing.length > 0 && items.length > 0 && (
            <div
              className="p-3.5 rounded-lg border text-xs flex items-start gap-2.5"
              style={{ background: yellowTone.bg, borderColor: yellowTone.border, color: yellowTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold mb-1">Perbaiki item berikut untuk melanjutkan:</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {step2Missing.map((msg, idx) => (
                    <li key={idx}>{msg}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div
            className="p-3.5 rounded-lg border text-xs flex items-start gap-2.5"
            style={{ background: blueTone.bg, borderColor: blueTone.border, color: blueTone.text }}
          >
            <FontAwesomeIcon icon={faInfoCircle} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Multi-Unit &amp; Koreksi Langsung</p>
              <p className="mt-0.5 opacity-90">
                Setiap item dapat ditujukan untuk unit tertentu atau Universal. Quantity dan harga beli per unit dapat langsung diubah di tabel.
              </p>
            </div>
          </div>

          {items.length === 0 ? (
            <div
              className="text-center py-12 px-4 rounded-lg border border-dashed"
              style={{ background: theme.subtleBg, borderColor: theme.border, color: theme.textSecondary }}
            >
              <p className="text-sm font-medium mb-1" style={{ color: theme.textPrimary }}>
                Belum ada item pesanan
              </p>
              <p className="text-xs">Klik tombol &quot;Tambah Item&quot; untuk menambahkan seragam ke PO ini.</p>
            </div>
          ) : (
            <div className="overflow-x-auto border rounded-lg" style={{ borderColor: theme.border }}>
              <table className="min-w-full text-xs">
                <thead>
                  <tr style={{ background: theme.cardBgAlt, borderBottom: `1px solid ${theme.border}` }}>
                    <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>No</th>
                    <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Unit</th>
                    <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Seragam</th>
                    <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Ukuran</th>
                    <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Qty</th>
                    <th className="py-2.5 px-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Harga/Unit</th>
                    <th className="py-2.5 px-3 text-right font-semibold" style={{ color: theme.textSecondary }}>Subtotal</th>
                    <th className="py-2.5 px-3 text-center font-semibold" style={{ color: theme.textSecondary }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => {
                    const subtotal = Number(it.qty || 0) * Number(it.unit_cost || 0)
                    const uniform = uniformMap.get(it.uniform_id) || null
                    const size = sizeMap.get(it.size_id) || null
                    return (
                      <tr
                        key={`${it.unit_id || 'u'}-${it.uniform_id}-${it.size_id}-${idx}`}
                        style={{ borderBottom: idx < items.length - 1 ? `1px solid ${theme.border}` : 'none' }}
                      >
                        <td className="py-2.5 px-3 font-mono" style={{ color: theme.textSecondary }}>
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3">{renderUnitBadge(it, uniform)}</td>
                        <td className="py-2.5 px-3 font-medium" style={{ color: theme.textPrimary }}>
                          {uniform?.uniform_name || '-'}
                        </td>
                        <td className="py-2.5 px-3" style={{ color: theme.textBody }}>
                          {size?.size_name || '-'}
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            min={1}
                            value={it.qty}
                            onChange={e => handleInlineItemChange(idx, 'qty', e.target.value)}
                            style={{ ...inputStyle, width: '76px', padding: '4px 8px', fontSize: '12px' }}
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            min={0}
                            value={it.unit_cost}
                            onChange={e => handleInlineItemChange(idx, 'unit_cost', e.target.value)}
                            style={{ ...inputStyle, width: '116px', padding: '4px 8px', fontSize: '12px' }}
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold font-mono" style={{ color: theme.textPrimary }}>
                          {formatCurrency(subtotal)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                            title="Hapus baris item"
                            className="px-2.5 py-1 rounded text-xs cursor-pointer transition-opacity hover:opacity-80 inline-flex items-center gap-1"
                            style={{
                              background: redTone.bg,
                              color: redTone.text,
                              border: `1px solid ${redTone.border}`,
                            }}
                          >
                            <FontAwesomeIcon icon={faTrash} className="text-[10px]" />
                            <span>Hapus</span>
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-between gap-3 pt-4 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={prevStep} style={secondaryBtnStyle}>
              <FontAwesomeIcon icon={faArrowLeft} className="text-xs" />
              <span>Kembali</span>
            </button>
            <button
              type="button"
              onClick={nextStep}
              disabled={items.length === 0}
              style={{
                ...primaryBtnStyle,
                opacity: items.length === 0 ? 0.5 : 1,
                cursor: items.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              <span>Lanjut ke Review</span>
              {step2Missing.length > 0 && items.length > 0 && (
                <span
                  className="px-1.5 py-0.5 text-[10px] rounded-full"
                  style={{ background: redTone.bg, color: redTone.text }}
                >
                  {step2Missing.length}
                </span>
              )}
              <FontAwesomeIcon icon={faArrowRight} className="text-xs" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Review & Simpan */}
      {currentStep === 3 && (
        <div className="p-4 sm:p-6 space-y-5" style={cardStyle}>
          <div className="flex items-center gap-2.5 pb-3 border-b" style={{ borderColor: theme.border }}>
            <span
              className="w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center"
              style={{ background: theme.subtleBg, color: theme.textPrimary, border: `1px solid ${theme.border}` }}
            >
              3
            </span>
            <h2 className="text-base font-semibold" style={{ color: theme.textPrimary }}>
              Review &amp; Konfirmasi Order
            </h2>
          </div>

          <div className="p-4 rounded-lg border" style={{ background: theme.cardBgAlt, borderColor: theme.border }}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: theme.textSecondary }}>
                Informasi Pembelian
              </h3>
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:underline"
                style={{ color: blueTone.text }}
              >
                <FontAwesomeIcon icon={faPenToSquare} className="text-[11px]" />
                <span>Edit</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span style={{ color: theme.textSecondary }}>Supplier</span>
                <p className="font-semibold mt-0.5" style={{ color: theme.textPrimary }}>
                  {selectedSupplier?.supplier_name || '-'}
                </p>
              </div>
              <div>
                <span style={{ color: theme.textSecondary }}>Tanggal Order</span>
                <p className="font-semibold font-mono mt-0.5" style={{ color: theme.textPrimary }}>
                  {purchaseDate}
                </p>
              </div>
              <div>
                <span style={{ color: theme.textSecondary }}>No. Invoice</span>
                <p className="font-semibold font-mono mt-0.5" style={{ color: theme.textPrimary }}>
                  {invoiceNo || '-'}
                </p>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-lg border" style={{ background: theme.cardBgAlt, borderColor: theme.border }}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: theme.textSecondary }}>
                Item yang Dipesan ({items.length} item)
              </h3>
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:underline"
                style={{ color: blueTone.text }}
              >
                <FontAwesomeIcon icon={faPenToSquare} className="text-[11px]" />
                <span>Edit</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${theme.border}` }}>
                    <th className="py-2 pr-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Unit</th>
                    <th className="py-2 pr-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Seragam</th>
                    <th className="py-2 pr-3 text-left font-semibold" style={{ color: theme.textSecondary }}>Ukuran</th>
                    <th className="py-2 pr-3 text-right font-semibold" style={{ color: theme.textSecondary }}>Qty</th>
                    <th className="py-2 pr-3 text-right font-semibold" style={{ color: theme.textSecondary }}>Harga</th>
                    <th className="py-2 text-right font-semibold" style={{ color: theme.textSecondary }}>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => {
                    const uniform = uniformMap.get(it.uniform_id) || null
                    const size = sizeMap.get(it.size_id) || null
                    const subtotal = Number(it.qty || 0) * Number(it.unit_cost || 0)
                    return (
                      <tr
                        key={`${it.unit_id || 'u'}-${it.uniform_id}-${it.size_id}-${idx}`}
                        style={{ borderBottom: idx < items.length - 1 ? `1px solid ${theme.border}` : 'none' }}
                      >
                        <td className="py-2 pr-3">{renderUnitBadge(it, uniform)}</td>
                        <td className="py-2 pr-3 font-medium" style={{ color: theme.textPrimary }}>
                          {uniform?.uniform_name || '-'}
                        </td>
                        <td className="py-2 pr-3" style={{ color: theme.textBody }}>
                          {size?.size_name || '-'}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono" style={{ color: theme.textPrimary }}>
                          {it.qty}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono" style={{ color: theme.textBody }}>
                          {formatCurrency(it.unit_cost)}
                        </td>
                        <td className="py-2 text-right font-semibold font-mono" style={{ color: theme.textPrimary }}>
                          {formatCurrency(subtotal)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                Catatan Tambahan
              </label>
              <input
                type="text"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Catatan opsional untuk order ini..."
                style={inputStyle}
              />
            </div>
            <div className="p-4 rounded-lg border space-y-2 text-xs" style={{ background: theme.subtleBg, borderColor: theme.border }}>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Total Items</span>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>{items.length} item</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: theme.textSecondary }}>Total Qty</span>
                <span className="font-semibold font-mono" style={{ color: theme.textPrimary }}>{totalQty} pcs</span>
              </div>
              <div className="flex justify-between pt-2 border-t text-sm" style={{ borderColor: theme.border }}>
                <span className="font-semibold" style={{ color: theme.textPrimary }}>Total Nilai PO</span>
                <span className="font-bold font-mono" style={{ color: theme.textPrimary }}>
                  {formatCurrency(totals)}
                </span>
              </div>
            </div>
          </div>

          <div
            className="p-3 rounded-lg border text-xs flex items-start gap-2"
            style={{ background: blueTone.bg, borderColor: blueTone.border, color: blueTone.text }}
          >
            <FontAwesomeIcon icon={faInfoCircle} className="mt-0.5 shrink-0" />
            <span>
              Order akan disimpan sebagai <strong>draft</strong>. Stok baru akan bertambah setelah proses penerimaan barang di tab <strong>Terima Barang</strong>.
            </span>
          </div>

          {error && (
            <div
              className="p-3 rounded-lg border text-xs flex items-center gap-2"
              style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
            >
              <FontAwesomeIcon icon={faExclamationTriangle} />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-3 pt-4 border-t" style={{ borderColor: theme.border }}>
            <button type="button" onClick={prevStep} style={secondaryBtnStyle}>
              <FontAwesomeIcon icon={faArrowLeft} className="text-xs" />
              <span>Kembali ke Item</span>
            </button>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onReset}
                disabled={saving}
                style={{
                  ...secondaryBtnStyle,
                  opacity: saving ? 0.5 : 1,
                  cursor: saving ? 'not-allowed' : 'pointer',
                }}
              >
                <FontAwesomeIcon icon={faRotateLeft} className="text-xs" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={onSave}
                disabled={saving || items.length === 0 || !supplierId}
                style={{
                  ...primaryBtnStyle,
                  opacity: saving || items.length === 0 || !supplierId ? 0.5 : 1,
                  cursor: saving || items.length === 0 || !supplierId ? 'not-allowed' : 'pointer',
                }}
              >
                {saving ? (
                  <>
                    <FontAwesomeIcon icon={faSpinner} spin className="text-xs" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faCheck} className="text-xs" />
                    <span>Simpan Order</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Tambah Item */}
      <Modal isOpen={showAddItemModal} onClose={closeAddItemModal} title="Tambah Item Baru" size="md">
        {(() => {
          const isUniversalMode = newItem.unit_id === UNIVERSAL_UNIT_OPTION
          const selectedUid = !isUniversalMode && newItem.unit_id ? Number(newItem.unit_id) : null
          const currentUniforms = !newItem.unit_id
            ? []
            : isUniversalMode
            ? activeUniforms.filter(u => u.is_universal)
            : activeUniforms.filter(
                u =>
                  u.is_universal ||
                  Number(u.unit_id) === selectedUid ||
                  (Array.isArray(u.uniform_unit) && u.uniform_unit.some(uu => Number(uu.unit_id) === selectedUid))
              )
          const selectedUniform = uniformMap.get(newItem.uniform_id) || null
          const isUniversalUniform = Boolean(selectedUniform?.is_universal)

          return (
            <div className="space-y-4">
              {isUniversalUniform && (
                <div
                  className="p-3 rounded-lg border text-xs flex items-start gap-2.5"
                  style={{ background: blueTone.bg, borderColor: blueTone.border, color: blueTone.text }}
                >
                  <FontAwesomeIcon icon={faGlobe} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">Item Universal</p>
                    <p className="opacity-90">Item ini dapat dibeli oleh siswa dari unit manapun.</p>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-2" style={{ color: theme.textPrimary }}>
                  Unit Tujuan <span style={{ color: redTone.text }}>*</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClearStock()
                      setModalError('')
                      setNewItem({ unit_id: UNIVERSAL_UNIT_OPTION, uniform_id: '', size_id: '', qty: 1, unit_cost: 0 })
                    }}
                    className="px-3.5 py-2.5 text-left text-xs transition-colors cursor-pointer col-span-2"
                    style={{
                      borderRadius: '8px',
                      background: isUniversalMode ? theme.subtleBg : theme.cardBg,
                      border: isUniversalMode ? `1.5px solid ${theme.textPrimary}` : `1px solid ${theme.border}`,
                      color: theme.textPrimary,
                      fontWeight: isUniversalMode ? 600 : 500,
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <FontAwesomeIcon icon={faGlobe} className="text-xs" style={{ color: theme.textSecondary }} />
                      <span>Universal (Semua Unit)</span>
                    </div>
                  </button>

                  {units.map(u => {
                    const active = newItem.unit_id === String(u.unit_id)
                    return (
                      <button
                        key={u.unit_id}
                        type="button"
                        onClick={() => {
                          onClearStock()
                          setModalError('')
                          setNewItem({ unit_id: String(u.unit_id), uniform_id: '', size_id: '', qty: 1, unit_cost: 0 })
                        }}
                        className="px-3.5 py-2.5 text-left text-xs transition-colors cursor-pointer"
                        style={{
                          borderRadius: '8px',
                          background: active ? theme.subtleBg : theme.cardBg,
                          border: active ? `1.5px solid ${theme.textPrimary}` : `1px solid ${theme.border}`,
                          color: theme.textPrimary,
                          fontWeight: active ? 600 : 500,
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0"
                            style={{
                              border: `1.5px solid ${active ? theme.textPrimary : theme.borderHover}`,
                              background: active ? theme.textPrimary : 'transparent',
                            }}
                          >
                            {active && (
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: theme.cardBg }}
                              />
                            )}
                          </span>
                          <span className="truncate">{u.unit_name}</span>
                        </div>
                      </button>
                    )
                  })}
                </div>
                {!newItem.unit_id && (
                  <p className="text-[11px] mt-1.5" style={{ color: theme.textSecondary }}>
                    Pilih salah satu unit atau &quot;Universal (Semua Unit)&quot; terlebih dahulu.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                  Seragam <span style={{ color: redTone.text }}>*</span>
                </label>
                <select
                  value={newItem.uniform_id}
                  disabled={!newItem.unit_id}
                  onChange={e => {
                    const uid = Number(e.target.value)
                    if (!uid) {
                      onClearStock()
                      setNewItem(prev => ({ ...prev, uniform_id: '', size_id: '', unit_cost: 0 }))
                      return
                    }
                    const sid = activeSizes[0]?.size_id || ''
                    setNewItem(prev => ({
                      ...prev,
                      uniform_id: uid,
                      size_id: sid,
                      unit_cost: sid ? getHpp(uid, Number(sid)) : 0,
                    }))
                    onSelectUniformForStock(uid)
                  }}
                  style={{
                    ...inputStyle,
                    opacity: !newItem.unit_id ? 0.6 : 1,
                    borderColor: !newItem.uniform_id && newItem.unit_id ? redTone.border : theme.border,
                  }}
                >
                  <option value="">-- Pilih Seragam --</option>
                  {currentUniforms.map(u => (
                    <option key={u.uniform_id} value={u.uniform_id}>
                      {u.uniform_name}{u.is_universal ? ' (Universal)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium" style={{ color: theme.textPrimary }}>
                    Ukuran <span style={{ color: redTone.text }}>*</span>
                  </label>
                  {loadingStock && (
                    <span className="text-[11px] inline-flex items-center gap-1" style={{ color: theme.textSecondary }}>
                      <FontAwesomeIcon icon={faSpinner} spin className="text-[10px]" />
                      Memuat stok...
                    </span>
                  )}
                </div>
                <select
                  value={newItem.size_id}
                  disabled={!newItem.uniform_id}
                  onChange={e => {
                    const sid = Number(e.target.value)
                    setNewItem(prev => ({
                      ...prev,
                      size_id: sid || '',
                      unit_cost: sid ? getHpp(Number(prev.uniform_id), sid) : 0,
                    }))
                  }}
                  style={{
                    ...inputStyle,
                    opacity: !newItem.uniform_id ? 0.6 : 1,
                    borderColor: !newItem.size_id && newItem.uniform_id ? redTone.border : theme.border,
                  }}
                >
                  <option value="">-- Pilih Ukuran --</option>
                  {activeSizes.map(s => {
                    const stock = currentStock.find(st => st.size_id === s.size_id)
                    const stockQty = stock ? stock.qty : 0
                    return (
                      <option key={s.size_id} value={s.size_id}>
                        {s.size_name} (Stok: {stockQty})
                      </option>
                    )
                  })}
                </select>
                <p className="text-[11px] mt-1" style={{ color: theme.textSecondary }}>
                  Daftar ukuran berlaku universal untuk seluruh unit.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                    Quantity <span style={{ color: redTone.text }}>*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={newItem.qty}
                    onChange={e => setNewItem(prev => ({ ...prev, qty: Math.max(1, toNumber(e.target.value)) }))}
                    style={{
                      ...inputStyle,
                      borderColor: Number(newItem.qty) <= 0 ? redTone.border : theme.border,
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: theme.textPrimary }}>
                    Harga/Unit (HPP)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={newItem.unit_cost}
                    onChange={e => setNewItem(prev => ({ ...prev, unit_cost: Math.max(0, toNumber(e.target.value)) }))}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div
                className="p-3 rounded-lg border flex justify-between items-center text-xs"
                style={{ background: theme.subtleBg, borderColor: theme.border }}
              >
                <span style={{ color: theme.textSecondary }}>Subtotal Estimasi</span>
                <span className="font-bold font-mono text-sm" style={{ color: theme.textPrimary }}>
                  {formatCurrency(Number(newItem.qty || 0) * Number(newItem.unit_cost || 0))}
                </span>
              </div>

              {modalError && (
                <div
                  className="p-3 rounded-lg border text-xs flex items-center gap-2"
                  style={{ background: redTone.bg, borderColor: redTone.border, color: redTone.text }}
                >
                  <FontAwesomeIcon icon={faExclamationTriangle} />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="flex gap-2.5 justify-end pt-3 border-t" style={{ borderColor: theme.border }}>
                <button type="button" onClick={closeAddItemModal} style={secondaryBtnStyle}>
                  {items.length > 0 ? 'Selesai' : 'Batal'}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmAddItem}
                  disabled={!newItem.unit_id || !newItem.uniform_id || !newItem.size_id || Number(newItem.qty) <= 0}
                  style={{
                    ...primaryBtnStyle,
                    opacity: !newItem.unit_id || !newItem.uniform_id || !newItem.size_id || Number(newItem.qty) <= 0 ? 0.5 : 1,
                    cursor: !newItem.unit_id || !newItem.uniform_id || !newItem.size_id || Number(newItem.qty) <= 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  <FontAwesomeIcon icon={faPlus} className="text-xs" />
                  <span>Tambahkan</span>
                </button>
              </div>
            </div>
          )
        })()}
      </Modal>

      {/* Modal: Item Berhasil Ditambahkan */}
      <Modal isOpen={showItemAddedConfirm} onClose={finishAddingItems} title="Item Berhasil Ditambahkan" size="sm">
        <div className="text-center py-3 space-y-4">
          <div
            className="w-11 h-11 rounded-full mx-auto flex items-center justify-center"
            style={{ background: greenTone.bg, color: greenTone.text, border: `1px solid ${greenTone.border}` }}
          >
            <FontAwesomeIcon icon={faCheck} className="text-base" />
          </div>
          <div>
            <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
              Item berhasil ditambahkan ke daftar PO
            </p>
            <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>
              Apakah Anda ingin menambahkan item lagi?
            </p>
          </div>
          <div className="flex gap-2.5 justify-center pt-2">
            <button type="button" onClick={continueAddingItems} style={primaryBtnStyle}>
              <FontAwesomeIcon icon={faPlus} className="text-xs" />
              <span>Tambah Item Lagi</span>
            </button>
            <button type="button" onClick={finishAddingItems} style={secondaryBtnStyle}>
              <FontAwesomeIcon icon={faCheck} className="text-xs" />
              <span>Selesai</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
