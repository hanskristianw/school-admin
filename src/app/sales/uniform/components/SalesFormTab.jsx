'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faSearch, faTimes, faPlus, faTrash, faShoppingBag,
  faUpload, faCalendarAlt, faSpinner, faCheck, faGift, faTag
} from '@fortawesome/free-solid-svg-icons'
import { formatCurrency, toNumber } from '@/lib/utils'
import { getLocalDateWIB, getToneStyle, PAYMENT_METHOD_LABELS } from '../lib/uniformSalesHelpers'

export default function SalesFormTab({
  theme,
  isDark,
  allStudents,
  selectedStudent,
  onSelectStudent,
  onClearStudent,
  activeUniforms,
  activeSizes,
  variantMap,
  stockMap,
  suppliersByVariant,
  items,
  onAddItem,
  onUpdateItem,
  onRemoveItem,
  paymentMethod,
  setPaymentMethod,
  receiptFile,
  setReceiptFile,
  onReceiptError,
  pickupDate,
  setPickupDate,
  totals,
  saving,
  onCreateSale,
}) {
  const [searchStudent, setSearchStudent] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const searchBoxRef = useRef(null)

  useEffect(() => {
    if (!selectedStudent) {
      setSearchStudent('')
    } else {
      setSearchStudent(selectedStudent.user_name)
    }
  }, [selectedStudent])

  useEffect(() => {
    const handleOutside = (e) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) {
        setShowDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const filteredStudents = useMemo(() => {
    if (!searchStudent.trim()) return []
    const q = searchStudent.toLowerCase()
    return allStudents.filter((s) => s.user_name.toLowerCase().includes(q)).slice(0, 20)
  }, [allStudents, searchStudent])

  const availableUniforms = useMemo(() => {
    if (!selectedStudent) return []
    return activeUniforms.filter(
      (u) =>
        u.is_universal ||
        (u.uniform_unit || []).some((uu) => uu.unit_id === selectedStudent.user_unit_id)
    )
  }, [activeUniforms, selectedStudent])

  const uniformsWithStock = useMemo(() => {
    return availableUniforms.filter((u) =>
      activeSizes.some((sz) => (stockMap.get(`${u.uniform_id}_${sz.size_id}`) || 0) > 0)
    )
  }, [availableUniforms, activeSizes, stockMap])

  const sizesByUniformMap = useMemo(() => {
    const map = new Map()
    for (const u of availableUniforms) {
      map.set(
        u.uniform_id,
        activeSizes.filter((s) => (stockMap.get(`${u.uniform_id}_${s.size_id}`) || 0) > 0)
      )
    }
    return map
  }, [availableUniforms, activeSizes, stockMap])

  // Precompute per-row derived metadata once so Desktop & Mobile views share O(1) data
  const cartRowMeta = useMemo(() => {
    return items.map((it) => {
      const varKey = `${it.uniform_id}_${it.size_id}`
      const availSuppliers = suppliersByVariant.get(varKey) || []
      const selectedSupp =
        it.supplier_id !== undefined
          ? availSuppliers.find((s) => s.supplier_id === it.supplier_id)
          : availSuppliers[0]
      const stokSupplier = selectedSupp?.available || 0
      const stokTotal = stockMap.get(varKey) || 0
      const subtotal = Number(it.qty || 0) * Number(it.unit_price || 0)
      const availSizes = sizesByUniformMap.get(it.uniform_id) || []
      return {
        availSuppliers,
        stokSupplier,
        stokTotal,
        subtotal,
        availSizes,
      }
    })
  }, [items, suppliersByVariant, stockMap, sizesByUniformMap])

  const getPrice = (uid, sid) => variantMap.get(`${uid}_${sid}`)?.price || 0
  const getHpp = (uid, sid) => variantMap.get(`${uid}_${sid}`)?.hpp || 0

  const handleUniformSelect = (idx, uid) => {
    const availSizes = sizesByUniformMap.get(uid) || []
    const sid = availSizes[0]?.size_id || activeSizes[0]?.size_id
    const suppId = (suppliersByVariant.get(`${uid}_${sid}`) || [])[0]?.supplier_id ?? null
    onUpdateItem(idx, {
      uniform_id: uid,
      size_id: sid,
      supplier_id: suppId,
      unit_price: getPrice(uid, sid),
      unit_hpp: getHpp(uid, sid),
      qty: 1,
    })
  }

  const handleSizeSelect = (idx, uid, sid) => {
    const suppId = (suppliersByVariant.get(`${uid}_${sid}`) || [])[0]?.supplier_id ?? null
    onUpdateItem(idx, {
      size_id: sid,
      supplier_id: suppId,
      unit_price: getPrice(uid, sid),
      unit_hpp: getHpp(uid, sid),
      qty: 1,
    })
  }

  const handleAdd = () => {
    if (!uniformsWithStock.length || !activeSizes.length) return
    const uid = uniformsWithStock[0].uniform_id
    const availSizes = sizesByUniformMap.get(uid) || []
    const sid = availSizes[0]?.size_id || activeSizes[0].size_id
    const suppId = (suppliersByVariant.get(`${uid}_${sid}`) || [])[0]?.supplier_id ?? null
    onAddItem({
      uniform_id: uid,
      size_id: sid,
      qty: 1,
      unit_price: getPrice(uid, sid),
      unit_hpp: getHpp(uid, sid),
      supplier_id: suppId,
    })
  }

  const greenTone = getToneStyle('green', theme, isDark)
  const blueTone = getToneStyle('blue', theme, isDark)
  const redTone = getToneStyle('red', theme, isDark)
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

  const compactControlStyle = {
    width: '100%',
    background: theme.inputBg,
    border: `1px solid ${theme.border}`,
    color: theme.textPrimary,
    borderRadius: '6px',
    fontSize: '12px',
    padding: '6px 8px',
    outline: 'none',
  }

  const isFree = paymentMethod === 'free'
  const effectiveRevenue = isFree ? 0 : totals.amount
  const effectiveMargin = effectiveRevenue - totals.cost

  return (
    <div className="space-y-5">
      {/* Student Selector Card */}
      <div
        className="border"
        style={{
          background: theme.cardBg,
          borderColor: theme.border,
          borderRadius: '8px',
          padding: '18px 20px',
        }}
      >
        <label
          className="block text-xs font-medium mb-1.5"
          style={{ color: theme.textSecondary }}
        >
          Cari Siswa <span style={{ color: redTone.text }}>*</span>
        </label>

        <div className="relative" ref={searchBoxRef}>
          <div className="relative flex items-center">
            <FontAwesomeIcon
              icon={faSearch}
              className="absolute left-3 text-xs pointer-events-none"
              style={{ color: theme.textSecondary }}
            />
            <input
              type="text"
              placeholder="Ketik nama siswa untuk mencari..."
              value={searchStudent}
              onChange={(e) => {
                setSearchStudent(e.target.value)
                setShowDropdown(true)
              }}
              onFocus={() => setShowDropdown(true)}
              style={{
                ...controlStyle,
                paddingLeft: '32px',
                paddingRight: searchStudent ? '32px' : '12px',
              }}
            />
            {searchStudent && (
              <button
                type="button"
                onClick={() => {
                  setSearchStudent('')
                  onClearStudent()
                  setShowDropdown(false)
                }}
                className="absolute right-3 text-xs cursor-pointer hover:opacity-75"
                style={{ color: theme.textSecondary }}
                title="Bersihkan pencarian"
              >
                <FontAwesomeIcon icon={faTimes} />
              </button>
            )}
          </div>

          {showDropdown && searchStudent && (
            <div
              className="absolute z-20 w-full mt-1 border max-h-60 overflow-auto"
              style={{
                background: theme.cardBg,
                borderColor: theme.border,
                borderRadius: '8px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
              }}
            >
              {filteredStudents.length > 0 ? (
                filteredStudents.map((s, idx) => (
                  <button
                    key={s.user_id}
                    type="button"
                    onClick={() => {
                      onSelectStudent(s)
                      setSearchStudent(s.user_name)
                      setShowDropdown(false)
                    }}
                    className="w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer"
                    style={{
                      borderBottom:
                        idx < filteredStudents.length - 1 ? `1px solid ${theme.border}` : 'none',
                      color: theme.textPrimary,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = theme.subtleBg
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                    }}
                  >
                    <div className="font-medium text-sm">{s.user_name}</div>
                    <div className="text-[11px] font-mono mt-0.5" style={{ color: theme.textSecondary }}>
                      ID: {s.user_id} · {s.user_unit_name}
                    </div>
                  </button>
                ))
              ) : (
                <div className="p-4 text-xs text-center" style={{ color: theme.textSecondary }}>
                  Tidak ditemukan siswa
                </div>
              )}
            </div>
          )}
        </div>

        {/* Selected Student Summary Card (Flat Monochrome) */}
        {selectedStudent && (
          <div
            className="mt-4 border flex items-center gap-4"
            style={{
              background: theme.cardBgAlt,
              borderColor: theme.border,
              borderRadius: '8px',
              padding: '14px 16px',
            }}
          >
            <div className="flex-shrink-0">
              {selectedStudent.user_photo ? (
                <img
                  src={selectedStudent.user_photo}
                  alt={selectedStudent.user_name}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-full object-cover"
                  style={{ border: `1px solid ${theme.border}` }}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none'
                    if (e.currentTarget.nextSibling) {
                      e.currentTarget.nextSibling.style.display = 'flex'
                    }
                  }}
                />
              ) : null}
              <div
                className="w-14 h-14 rounded-full items-center justify-center text-lg font-semibold"
                style={{
                  display: selectedStudent.user_photo ? 'none' : 'flex',
                  background: theme.subtleBg,
                  color: theme.textPrimary,
                  border: `1px solid ${theme.border}`,
                }}
              >
                {selectedStudent.user_nama_depan?.charAt(0) || 'S'}
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold truncate" style={{ color: theme.textPrimary }}>
                    {selectedStudent.user_name}
                  </h3>
                  <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                    <span
                      className="rounded-full text-[10px] font-mono font-semibold px-2 py-0.5 uppercase"
                      style={{
                        background: neutralTone.bg,
                        color: theme.textSecondary,
                        border: `1px solid ${neutralTone.border}`,
                      }}
                    >
                      ID: {selectedStudent.user_id}
                    </span>
                    <span
                      className="rounded-full text-[10px] font-semibold px-2 py-0.5 uppercase tracking-wide"
                      style={{
                        background: blueTone.bg,
                        color: blueTone.text,
                        border: `1px solid ${blueTone.border}`,
                      }}
                    >
                      {selectedStudent.user_unit_name}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchStudent('')
                    onClearStudent()
                  }}
                  className="p-1.5 rounded-md cursor-pointer transition-opacity hover:opacity-75"
                  style={{ color: theme.textSecondary }}
                  title="Ganti siswa"
                >
                  <FontAwesomeIcon icon={faTimes} className="text-sm" />
                </button>
              </div>
              <p className="text-xs mt-2 flex items-center gap-1.5" style={{ color: greenTone.text }}>
                <FontAwesomeIcon icon={faCheck} className="text-[11px]" />
                <span>Siswa terpilih untuk transaksi penjualan</span>
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Cart & Checkout Card */}
      {selectedStudent && (
        <div
          className="border space-y-5"
          style={{
            background: theme.cardBg,
            borderColor: theme.border,
            borderRadius: '8px',
            padding: '18px 20px',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                Daftar Item Seragam
              </h2>
              <p className="text-xs mt-0.5" style={{ color: theme.textSecondary }}>
                Pilih seragam, ukuran, dan sumber stok supplier.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAdd}
              disabled={!uniformsWithStock.length || !activeSizes.length}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-40 cursor-pointer"
              style={{
                background: theme.textPrimary,
                color: theme.cardBg,
              }}
            >
              <FontAwesomeIcon icon={faPlus} />
              <span>Tambah Item</span>
            </button>
          </div>

          {items.length === 0 ? (
            <div
              className="text-center py-10 border border-dashed"
              style={{
                borderColor: theme.border,
                borderRadius: '8px',
                background: theme.cardBgAlt,
              }}
            >
              <FontAwesomeIcon
                icon={faShoppingBag}
                className="text-xl mb-2.5 block mx-auto"
                style={{ color: theme.textSecondary }}
              />
              <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                {uniformsWithStock.length === 0
                  ? 'Tidak ada seragam dengan stok tersedia untuk unit siswa ini.'
                  : 'Belum ada item. Klik "Tambah Item" untuk mulai.'}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div
                className="hidden md:block overflow-x-auto border"
                style={{ borderColor: theme.border, borderRadius: '8px' }}
              >
                <table className="min-w-full text-xs border-collapse">
                  <thead>
                    <tr
                      className="text-left uppercase tracking-wider text-[10px]"
                      style={{
                        background: theme.subtleBg,
                        color: theme.textSecondary,
                        borderBottom: `1px solid ${theme.border}`,
                      }}
                    >
                      <th className="py-2.5 px-3 font-semibold">Seragam</th>
                      <th className="py-2.5 px-3 font-semibold">Ukuran</th>
                      <th className="py-2.5 px-3 font-semibold">Supplier</th>
                      <th className="py-2.5 px-3 font-semibold">Stok</th>
                      <th className="py-2.5 px-3 font-semibold">Qty</th>
                      <th className="py-2.5 px-3 font-semibold">Harga</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Subtotal</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, idx) => {
                      const meta = cartRowMeta[idx]
                      return (
                        <tr
                          key={idx}
                          style={{
                            borderBottom:
                              idx < items.length - 1 ? `1px solid ${theme.border}` : 'none',
                          }}
                        >
                          <td className="py-2.5 px-3 min-w-[170px]">
                            <select
                              style={compactControlStyle}
                              value={it.uniform_id}
                              onChange={(e) => handleUniformSelect(idx, Number(e.target.value))}
                            >
                              {uniformsWithStock.map((u) => (
                                <option key={u.uniform_id} value={u.uniform_id}>
                                  {u.uniform_name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 min-w-[95px]">
                            <select
                              style={compactControlStyle}
                              value={it.size_id}
                              onChange={(e) =>
                                handleSizeSelect(idx, it.uniform_id, Number(e.target.value))
                              }
                            >
                              {meta.availSizes.map((s) => (
                                <option key={s.size_id} value={s.size_id}>
                                  {s.size_name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 min-w-[170px]">
                            <select
                              style={compactControlStyle}
                              value={it.supplier_id === null ? 'null' : it.supplier_id || 'null'}
                              onChange={(e) => {
                                const val = e.target.value
                                onUpdateItem(idx, {
                                  supplier_id: val === 'null' ? null : Number(val),
                                })
                              }}
                            >
                              {meta.availSuppliers.length === 0 && (
                                <option value="">Stok Habis</option>
                              )}
                              {meta.availSuppliers.map((s, i) => (
                                <option
                                  key={i}
                                  value={s.supplier_id === null ? 'null' : s.supplier_id}
                                >
                                  {s.supplier_name} ({s.available})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono">
                            <div className="font-semibold" style={{ color: blueTone.text }}>
                              {meta.stokSupplier} pcs
                            </div>
                            <div className="text-[11px]" style={{ color: theme.textSecondary }}>
                              Tot: {meta.stokTotal}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min="1"
                              max={meta.stokSupplier}
                              inputMode="numeric"
                              value={it.qty}
                              onChange={(e) => {
                                const q = Math.max(
                                  0,
                                  Math.min(meta.stokSupplier, toNumber(e.target.value))
                                )
                                onUpdateItem(idx, { qty: q })
                              }}
                              style={{ ...compactControlStyle, width: '72px' }}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min="0"
                              inputMode="numeric"
                              value={it.unit_price}
                              disabled={isFree}
                              onChange={(e) =>
                                onUpdateItem(idx, { unit_price: toNumber(e.target.value) })
                              }
                              style={{
                                ...compactControlStyle,
                                width: '112px',
                                opacity: isFree ? 0.5 : 1,
                              }}
                            />
                          </td>
                          <td
                            className="py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap"
                            style={{ color: theme.textPrimary }}
                          >
                            {isFree ? 'Rp 0' : formatCurrency(meta.subtotal)}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => onRemoveItem(idx)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-opacity hover:opacity-80 cursor-pointer"
                              style={{
                                background: redTone.bg,
                                color: redTone.text,
                                borderColor: redTone.border,
                              }}
                              title="Hapus baris"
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

              {/* Mobile Cards */}
              <div className="md:hidden space-y-3">
                {items.map((it, idx) => {
                  const meta = cartRowMeta[idx]
                  return (
                    <div
                      key={idx}
                      className="border p-4 space-y-3"
                      style={{
                        background: theme.cardBgAlt,
                        borderColor: theme.border,
                        borderRadius: '8px',
                      }}
                    >
                      <div>
                        <label
                          className="block text-[11px] font-medium mb-1"
                          style={{ color: theme.textSecondary }}
                        >
                          Seragam
                        </label>
                        <select
                          style={compactControlStyle}
                          value={it.uniform_id}
                          onChange={(e) => handleUniformSelect(idx, Number(e.target.value))}
                        >
                          {uniformsWithStock.map((u) => (
                            <option key={u.uniform_id} value={u.uniform_id}>
                              {u.uniform_name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label
                            className="block text-[11px] font-medium mb-1"
                            style={{ color: theme.textSecondary }}
                          >
                            Ukuran
                          </label>
                          <select
                            style={compactControlStyle}
                            value={it.size_id}
                            onChange={(e) =>
                              handleSizeSelect(idx, it.uniform_id, Number(e.target.value))
                            }
                          >
                            {meta.availSizes.map((s) => (
                              <option key={s.size_id} value={s.size_id}>
                                {s.size_name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            className="block text-[11px] font-medium mb-1"
                            style={{ color: theme.textSecondary }}
                          >
                            Qty
                          </label>
                          <input
                            type="number"
                            min="1"
                            max={meta.stokSupplier}
                            inputMode="numeric"
                            value={it.qty}
                            onChange={(e) => {
                              const q = Math.max(
                                0,
                                Math.min(meta.stokSupplier, toNumber(e.target.value))
                              )
                              onUpdateItem(idx, { qty: q })
                            }}
                            style={compactControlStyle}
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          className="block text-[11px] font-medium mb-1"
                          style={{ color: theme.textSecondary }}
                        >
                          Supplier
                        </label>
                        <select
                          style={compactControlStyle}
                          value={it.supplier_id === null ? 'null' : it.supplier_id || 'null'}
                          onChange={(e) => {
                            const val = e.target.value
                            onUpdateItem(idx, {
                              supplier_id: val === 'null' ? null : Number(val),
                            })
                          }}
                        >
                          {meta.availSuppliers.length === 0 && (
                            <option value="">Stok Habis</option>
                          )}
                          {meta.availSuppliers.map((s, i) => (
                            <option
                              key={i}
                              value={s.supplier_id === null ? 'null' : s.supplier_id}
                            >
                              {s.supplier_name} ({s.available})
                            </option>
                          ))}
                        </select>
                        <div className="text-[11px] mt-1 font-mono" style={{ color: theme.textSecondary }}>
                          Stok supplier:{' '}
                          <span className="font-semibold" style={{ color: blueTone.text }}>
                            {meta.stokSupplier}
                          </span>{' '}
                          · Total: {meta.stokTotal}
                        </div>
                      </div>

                      <div>
                        <label
                          className="block text-[11px] font-medium mb-1"
                          style={{ color: theme.textSecondary }}
                        >
                          Harga Satuan
                        </label>
                        <input
                          type="number"
                          min="0"
                          inputMode="numeric"
                          value={it.unit_price}
                          disabled={isFree}
                          onChange={(e) =>
                            onUpdateItem(idx, { unit_price: toNumber(e.target.value) })
                          }
                          style={{ ...compactControlStyle, opacity: isFree ? 0.5 : 1 }}
                        />
                      </div>

                      <div
                        className="flex justify-between items-center pt-3 border-t"
                        style={{ borderColor: theme.border }}
                      >
                        <div>
                          <div className="text-[11px]" style={{ color: theme.textSecondary }}>
                            Subtotal
                          </div>
                          <div className="font-mono font-semibold text-sm" style={{ color: theme.textPrimary }}>
                            {isFree ? 'Rp 0' : formatCurrency(meta.subtotal)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(idx)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer"
                          style={{
                            background: redTone.bg,
                            color: redTone.text,
                            borderColor: redTone.border,
                          }}
                        >
                          <FontAwesomeIcon icon={faTrash} className="text-[10px]" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Payment & Pickup Details */}
              <div
                className="pt-5 border-t space-y-4"
                style={{ borderColor: theme.border }}
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Payment Method */}
                  <div>
                    <label
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: theme.textSecondary }}
                    >
                      Metode Pembayaran <span style={{ color: redTone.text }}>*</span>
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="cursor-pointer"
                      style={controlStyle}
                    >
                      <option value="transfer">{PAYMENT_METHOD_LABELS.transfer}</option>
                      <option value="cash">{PAYMENT_METHOD_LABELS.cash}</option>
                      <option value="credit_card">{PAYMENT_METHOD_LABELS.credit_card}</option>
                      <option value="debit_card">{PAYMENT_METHOD_LABELS.debit_card}</option>
                      <option value="free">{PAYMENT_METHOD_LABELS.free}</option>
                    </select>

                    {isFree && (
                      <div
                        className="mt-2.5 flex items-start gap-2.5 p-3 border text-xs"
                        style={{
                          background: greenTone.bg,
                          borderColor: greenTone.border,
                          color: greenTone.text,
                          borderRadius: '6px',
                        }}
                      >
                        <FontAwesomeIcon icon={faGift} className="mt-0.5" />
                        <div>
                          <p className="font-semibold">Promo Free Seragam</p>
                          <p className="mt-0.5 opacity-90">
                            Harga seluruh item otomatis Rp 0. Transaksi langsung berstatus Lunas dan memotong stok.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Pickup Date */}
                  <div>
                    <label
                      className="flex items-center gap-1.5 text-xs font-medium mb-1.5"
                      style={{ color: theme.textSecondary }}
                    >
                      <FontAwesomeIcon icon={faCalendarAlt} />
                      <span>Tanggal Pengambilan</span>
                    </label>
                    <div className="space-y-2">
                      <input
                        type="date"
                        value={pickupDate}
                        onChange={(e) => setPickupDate(e.target.value)}
                        style={controlStyle}
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: 'Hari Ini', offset: 0 },
                          { label: '+3 Hari', offset: 3 },
                          { label: '+7 Hari', offset: 7 },
                          { label: '+14 Hari', offset: 14 },
                        ].map((preset) => (
                          <button
                            key={preset.offset}
                            type="button"
                            onClick={() => setPickupDate(getLocalDateWIB(preset.offset))}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-md border transition-opacity hover:opacity-80 cursor-pointer"
                            style={{
                              background: theme.subtleBg,
                              color: theme.textPrimary,
                              borderColor: theme.border,
                            }}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="text-[11px] mt-1" style={{ color: theme.textSecondary }}>
                      Default hari ini (WIB). Dapat dijadwalkan untuk pengambilan mendatang.
                    </p>
                  </div>
                </div>

                {/* Receipt Upload for Transfer */}
                {paymentMethod === 'transfer' && (
                  <div>
                    <label
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: theme.textSecondary }}
                    >
                      Bukti Transfer (Opsional)
                    </label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <label
                        className="inline-flex items-center gap-2 px-3.5 py-2 border text-xs font-medium rounded-md cursor-pointer transition-opacity hover:opacity-85"
                        style={{
                          background: theme.cardBgAlt,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                      >
                        <FontAwesomeIcon icon={faUpload} />
                        <span>{receiptFile ? 'Ganti File' : 'Pilih File Bukti'}</span>
                        <input
                          type="file"
                          accept="image/*,.pdf"
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            if (file) {
                              if (file.size > 5 * 1024 * 1024) {
                                onReceiptError?.('Ukuran file terlalu besar. Maksimal 5MB.')
                                e.target.value = ''
                                return
                              }
                              setReceiptFile(file)
                            }
                          }}
                          className="hidden"
                        />
                      </label>

                      {receiptFile && (
                        <div
                          className="inline-flex items-center gap-2 px-3 py-1.5 border text-xs rounded-md"
                          style={{
                            background: greenTone.bg,
                            borderColor: greenTone.border,
                            color: greenTone.text,
                          }}
                        >
                          <FontAwesomeIcon icon={faCheck} className="text-[10px]" />
                          <span className="truncate max-w-[220px]">{receiptFile.name}</span>
                          <button
                            type="button"
                            onClick={() => setReceiptFile(null)}
                            className="ml-1 cursor-pointer hover:opacity-75"
                            title="Hapus file"
                          >
                            <FontAwesomeIcon icon={faTimes} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Flat Monochrome Summary Card */}
                <div
                  className="border p-4 space-y-2"
                  style={{
                    background: theme.cardBgAlt,
                    borderColor: theme.border,
                    borderRadius: '8px',
                  }}
                >
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                      Total Harga
                    </span>
                    <span
                      className={`text-lg font-mono font-semibold ${isFree ? 'line-through' : ''}`}
                      style={{ color: isFree ? theme.textSecondary : theme.textPrimary }}
                    >
                      {formatCurrency(totals.amount)}
                    </span>
                  </div>

                  {isFree && (
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                        Total Setelah Promo
                      </span>
                      <span className="text-lg font-mono font-semibold" style={{ color: greenTone.text }}>
                        Rp 0
                      </span>
                    </div>
                  )}

                  <div
                    className="flex justify-between items-center text-xs pt-2 border-t"
                    style={{ borderColor: theme.border }}
                  >
                    <span style={{ color: theme.textSecondary }}>Perkiraan HPP</span>
                    <span className="font-mono" style={{ color: theme.textPrimary }}>
                      {formatCurrency(totals.cost)}
                    </span>
                  </div>

                  <div className="flex justify-between items-center text-xs">
                    <span style={{ color: theme.textSecondary }}>Margin</span>
                    <span
                      className="font-mono font-semibold"
                      style={{
                        color:
                          effectiveMargin < 0
                            ? redTone.text
                            : effectiveMargin > 0
                            ? greenTone.text
                            : theme.textPrimary,
                      }}
                    >
                      {formatCurrency(effectiveMargin)}
                    </span>
                  </div>
                </div>

                {/* Primary CTA */}
                <button
                  type="button"
                  onClick={onCreateSale}
                  disabled={saving || items.length === 0}
                  className="w-full py-2.5 px-4 text-sm font-medium rounded-md flex items-center justify-center gap-2 transition-opacity hover:opacity-90 active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                  style={{
                    background: theme.textPrimary,
                    color: theme.cardBg,
                  }}
                >
                  {saving ? (
                    <>
                      <FontAwesomeIcon icon={faSpinner} spin />
                      <span>Menyimpan transaksi...</span>
                    </>
                  ) : isFree ? (
                    <>
                      <FontAwesomeIcon icon={faTag} />
                      <span>Proses Promo Free Seragam</span>
                    </>
                  ) : (
                    <>
                      <FontAwesomeIcon icon={faCheck} />
                      <span>Simpan Transaksi (Pending)</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
