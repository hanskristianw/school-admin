"use client"

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Modal from '@/components/ui/modal'

export default function UniformPage() {
  const [units, setUnits] = useState([])
  const [unitId, setUnitId] = useState('')
  const [sizes, setSizes] = useState([])
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [searchTerm, setSearchTerm] = useState('')
  const [filterGender, setFilterGender] = useState('all')
  const [filterStatus, setFilterStatus] = useState('all')

  const [selectedUnits, setSelectedUnits] = useState([]) // unit_ids for form (non-universal)

  const [form, setForm] = useState({ uniform_code: '', uniform_name: '', gender: 'unisex', image_url: '', notes: '', is_active: true, is_universal: false })
  const [variants, setVariants] = useState([]) // {size_id, hpp, price}
  const [editing, setEditing] = useState(null)
  const [showUniformModal, setShowUniformModal] = useState(false)
  const [showVariantModal, setShowVariantModal] = useState(false)

  // load units
  useEffect(() => {
    const loadUnits = async () => {
      setLoading(true)
      try {
        const { data, error } = await supabase
          .from('unit')
          .select('unit_id, unit_name, is_school')
          .order('unit_name')
        if (error) throw error
        const schools = (data || []).filter(u => u.is_school)
        setUnits(schools)
        if (schools.length && !unitId) setUnitId(String(schools[0].unit_id))
      } catch (e) { setError(e.message) } finally { setLoading(false) }
    }
    loadUnits()
  }, [])

  // Helper: load all uniforms with their unit assignments, filtered for current unit
  const loadUniforms = async (currentUnitId) => {
    const { data, error } = await supabase
      .from('uniform')
      .select('*, uniform_unit(unit_id)')
      .order('is_universal', { ascending: false })
      .order('uniform_name')
    if (error) throw error
    return (data || []).filter(row =>
      row.is_universal ||
      (row.uniform_unit || []).some(uu => String(uu.unit_id) === String(currentUnitId))
    )
  }

  // load sizes and uniforms for unit
  useEffect(() => {
    if (!unitId) return
    const load = async () => {
      setLoading(true)
      try {
        const [{ data: s }, filtered] = await Promise.all([
          supabase.from('uniform_size').select('*').eq('is_active', true).order('display_order'),
          loadUniforms(unitId)
        ])
        setSizes(s || [])
        setRows(filtered)
      } catch (e) { setError(e.message) } finally { setLoading(false) }
    }
    load()
  }, [unitId])

  const startCreate = () => {
    setEditing(null)
    setForm({ uniform_code: '', uniform_name: '', gender: 'unisex', image_url: '', notes: '', is_active: true, is_universal: false })
    setSelectedUnits(unitId ? [Number(unitId)] : [])
    setVariants((sizes || []).map(sz => ({ size_id: sz.size_id, hpp: '', price: '' })))
    setShowUniformModal(true)
  }

  const loadVariants = async (uniform_id) => {
    const { data, error } = await supabase
      .from('uniform_variant')
      .select('size_id, hpp, price')
      .eq('uniform_id', uniform_id)
    if (error) throw error
    // ensure all sizes present
    const map = new Map((data || []).map(v => [v.size_id, v]))
    return (sizes || []).map(sz => ({ size_id: sz.size_id, hpp: map.get(sz.size_id)?.hpp ?? '', price: map.get(sz.size_id)?.price ?? '' }))
  }

  const openEditUniform = async (row) => {
    setEditing(row)
    setForm({
      uniform_code: row.uniform_code || '',
      uniform_name: row.uniform_name || '',
      gender: row.gender || 'unisex',
      image_url: row.image_url || '',
      notes: row.notes || '',
      is_active: !!row.is_active,
      is_universal: !!row.is_universal
    })
    // uniform_unit already embedded from load query
    const assignedUnits = (row.uniform_unit || []).map(uu => Number(uu.unit_id))
    setSelectedUnits(assignedUnits.length ? assignedUnits : (unitId ? [Number(unitId)] : []))
    setShowUniformModal(true)
  }

  const openEditVariants = async (row) => {
    setEditing(row)
    try {
      const v = await loadVariants(row.uniform_id)
      setVariants(v)
      setShowVariantModal(true)
    } catch (e) { setError(e.message) }
  }

  const upsertUniformUnits = async (uniform_id, unitIds) => {
    const { error: delErr } = await supabase.from('uniform_unit').delete().eq('uniform_id', uniform_id)
    if (delErr) throw delErr
    if (unitIds.length) {
      const { error } = await supabase.from('uniform_unit').insert(unitIds.map(uid => ({ uniform_id, unit_id: uid })))
      if (error) throw error
    }
  }

  const upsertVariants = async (uniform_id) => {
    // Load existing variants so inactive sizes and sku/barcode columns are preserved
    const { data: existingRows, error: exErr } = await supabase
      .from('uniform_variant')
      .select('variant_id, size_id')
      .eq('uniform_id', uniform_id)
    if (exErr) throw exErr

    const existingBySize = new Map((existingRows || []).map(r => [Number(r.size_id), r.variant_id]))
    const activeSizeIds = new Set((sizes || []).map(s => Number(s.size_id)))
    const toInsert = []
    const toUpdate = []
    const toDeleteIds = []

    for (const v of variants) {
      if (!activeSizeIds.has(Number(v.size_id))) continue
      const existingId = existingBySize.get(Number(v.size_id))
      const isEmpty = (v.hpp === '' || v.hpp === null || v.hpp === undefined) &&
        (v.price === '' || v.price === null || v.price === undefined)

      if (isEmpty) {
        if (existingId) toDeleteIds.push(existingId)
      } else if (existingId) {
        toUpdate.push({
          variant_id: existingId,
          hpp: Number(v.hpp || 0),
          price: Number(v.price || 0),
        })
      } else {
        toInsert.push({
          uniform_id,
          size_id: v.size_id,
          hpp: Number(v.hpp || 0),
          price: Number(v.price || 0),
        })
      }
    }

    if (toDeleteIds.length > 0) {
      const { error: delErr } = await supabase
        .from('uniform_variant')
        .delete()
        .in('variant_id', toDeleteIds)
      if (delErr) throw delErr
    }

    for (const row of toUpdate) {
      const { error: updErr } = await supabase
        .from('uniform_variant')
        .update({ hpp: row.hpp, price: row.price })
        .eq('variant_id', row.variant_id)
      if (updErr) throw updErr
    }

    if (toInsert.length > 0) {
      const { error: insErr } = await supabase.from('uniform_variant').insert(toInsert)
      if (insErr) throw insErr
    }
  }

  const onSubmitUniform = async () => {
    if (!unitId) return
    if (!form.is_universal && selectedUnits.length === 0) { setError('Pilih minimal 1 unit'); return }
    const payload = {
      unit_id: null, // unit assignments now live in uniform_unit junction table
      uniform_code: (form.uniform_code || '').trim() || null,
      uniform_name: (form.uniform_name || '').trim(),
      gender: form.gender || null,
      image_url: (form.image_url || '').trim() || null,
      notes: (form.notes || '').trim() || null,
      is_active: !!form.is_active,
      is_universal: !!form.is_universal
    }
    if (!payload.uniform_name) { setError('Nama seragam wajib'); return }
    setSaving(true)
    try {
      let uniformId
      if (editing) {
        const { error } = await supabase.from('uniform').update(payload).eq('uniform_id', editing.uniform_id)
        if (error) throw error
        uniformId = editing.uniform_id
      } else {
        const { data, error } = await supabase.from('uniform').insert([payload]).select('uniform_id').single()
        if (error) throw error
        uniformId = data.uniform_id
      }
      // Sync junction table
      if (form.is_universal) {
        const { error: delUnitErr } = await supabase.from('uniform_unit').delete().eq('uniform_id', uniformId)
        if (delUnitErr) throw delUnitErr
      } else {
        await upsertUniformUnits(uniformId, selectedUnits)
      }
      const refreshed = await loadUniforms(unitId)
      setRows(refreshed)
      setForm({ uniform_code: '', uniform_name: '', gender: 'unisex', image_url: '', notes: '', is_active: true, is_universal: false })
      setSelectedUnits([])
      setEditing(null)
      setError('')
      setShowUniformModal(false)
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }

  const onSubmitVariants = async () => {
    if (!editing) return
    setSaving(true)
    try {
      await upsertVariants(editing.uniform_id)
      setShowVariantModal(false)
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }

  const onDelete = async (row) => {
    if (!confirm('Hapus seragam ini?')) return
    setError('')
    try {
      const { error } = await supabase.from('uniform').delete().eq('uniform_id', row.uniform_id)
      if (error) throw error
      setRows(prev => prev.filter(r => r.uniform_id !== row.uniform_id))
    } catch (e) {
      const msg = e?.message?.includes('violates foreign key')
        ? 'Seragam ini sudah memiliki riwayat stok/penjualan/PO sehingga tidak dapat dihapus. Nonaktifkan status Aktif sebagai gantinya.'
        : (e.message || 'Gagal menghapus seragam.')
      setError(msg)
    }
  }

  const filteredRows = useMemo(() => {
    return rows.filter(r => {
      const matchSearch = !searchTerm || 
        r.uniform_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        r.uniform_code?.toLowerCase().includes(searchTerm.toLowerCase())
      const matchGender = filterGender === 'all' || r.gender === filterGender
      const matchStatus = filterStatus === 'all' || 
        (filterStatus === 'active' && r.is_active) ||
        (filterStatus === 'inactive' && !r.is_active)
      return matchSearch && matchGender && matchStatus
    })
  }, [rows, searchTerm, filterGender, filterStatus])

  return (
    <div className="p-3 md:p-6 space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <h1 className="text-xl md:text-2xl font-semibold">Master Seragam</h1>
        <Button onClick={startCreate} className="bg-blue-600 hover:bg-blue-700 text-white w-full sm:w-auto">+ Seragam Baru</Button>
      </div>

      {error && !showUniformModal && !showVariantModal && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded text-sm">
          {error}
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-6">
        {/* Mobile Unit Selector */}
        <div className="md:hidden">
          <Label>Unit Sekolah</Label>
          <select
            className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white"
            value={unitId}
            onChange={e => setUnitId(e.target.value)}
          >
            {units.map(u => (
              <option key={u.unit_id} value={String(u.unit_id)}>
                {u.unit_name}
              </option>
            ))}
          </select>
        </div>

        {/* Left Sidebar - Unit Tabs (Desktop only) */}
        <Card className="hidden md:block p-4 w-64 flex-shrink-0 h-fit">
          <h3 className="font-semibold mb-3 text-sm text-gray-700">Unit</h3>
          <div className="space-y-1">
            {units.map(u => (
              <button
                key={u.unit_id}
                onClick={() => setUnitId(String(u.unit_id))}
                className={`w-full text-left px-4 py-2 rounded transition-colors ${
                  String(unitId) === String(u.unit_id)
                    ? 'bg-blue-600 text-white font-medium'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                }`}
              >
                {u.unit_name}
              </button>
            ))}
          </div>
        </Card>

        {/* Main Content */}
        <div className="flex-1 space-y-3 md:space-y-4">
          {/* Search & Filter */}
          <Card className="p-3 md:p-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
              <div>
                <Label>Cari Seragam</Label>
                <Input 
                  placeholder="Nama atau kode seragam..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label>Filter Gender</Label>
                <select 
                  className="mt-1 w-full border rounded px-2 py-2"
                  value={filterGender}
                  onChange={e => setFilterGender(e.target.value)}
                >
                  <option value="all">Semua</option>
                  <option value="unisex">Unisex</option>
                  <option value="boy">Putra</option>
                  <option value="girl">Putri</option>
                </select>
              </div>
              <div>
                <Label>Filter Status</Label>
                <select 
                  className="mt-1 w-full border rounded px-2 py-2"
                  value={filterStatus}
                  onChange={e => setFilterStatus(e.target.value)}
                >
                  <option value="all">Semua</option>
                  <option value="active">Aktif</option>
                  <option value="inactive">Tidak Aktif</option>
                </select>
              </div>
            </div>
          </Card>

          {/* Data Table */}
          <Card className="p-3 md:p-4">
            {filteredRows.length === 0 ? (
              <div className="text-center py-8 text-gray-500 text-sm md:text-base">
                {rows.length === 0 ? 'Tidak ada data seragam' : 'Tidak ada data yang sesuai dengan filter'}
              </div>
            ) : (
              <>
                {/* Mobile Card Layout */}
                <div className="md:hidden space-y-3">
                  {filteredRows.map(r => (
                    <div key={r.uniform_id} className="border rounded-lg p-3 space-y-2 bg-white hover:bg-gray-50">
                      <div className="flex justify-between items-start">
                        <div>
                          <h3 className="font-semibold text-sm">{r.uniform_name}</h3>
                          <p className="text-xs text-gray-500">Kode: {r.uniform_code || '-'}</p>
                        </div>
                        <div className="flex flex-col gap-1 items-end">
                          <span className={`text-xs px-2 py-1 rounded ${
                            r.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
                          }`}>
                            {r.is_active ? 'Aktif' : 'Tidak Aktif'}
                          </span>
                          {r.is_universal ? (
                            <span className="bg-blue-100 text-blue-800 text-xs px-2 py-1 rounded">Universal</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {(r.uniform_unit || []).map(uu => {
                                const u = units.find(x => x.unit_id === uu.unit_id)
                                return u ? <span key={uu.unit_id} className="bg-gray-100 text-gray-600 text-xs px-1.5 py-0.5 rounded">{u.unit_name}</span> : null
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="text-xs text-gray-600">
                        Gender: <span className="font-medium">{r.gender === 'boy' ? 'Putra' : r.gender === 'girl' ? 'Putri' : r.gender || '-'}</span>
                      </div>
                      <div className="flex flex-col gap-2 pt-2">
                        <Button 
                          onClick={() => openEditUniform(r)} 
                          className="bg-amber-500 hover:bg-amber-600 text-white py-2 text-xs rounded-md font-medium transition-colors w-full"
                        >
                          Edit
                        </Button>
                        <div className="grid grid-cols-2 gap-2">
                          <Button 
                            onClick={() => openEditVariants(r)} 
                            className="bg-green-600 hover:bg-green-700 text-white py-2 text-xs rounded-md font-medium transition-colors"
                          >
                            Harga/HPP
                          </Button>
                          <Button 
                            onClick={() => onDelete(r)} 
                            className="bg-red-600 hover:bg-red-700 text-white py-2 text-xs rounded-md font-medium transition-colors"
                          >
                            Hapus
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table Layout */}
                <div className="hidden md:block overflow-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="text-left border-b">
                        <th className="py-2 pr-4">Nama</th>
                        <th className="py-2 pr-4">Kode</th>
                        <th className="py-2 pr-4">Gender</th>
                        <th className="py-2 pr-4">Scope</th>
                        <th className="py-2 pr-4">Aktif</th>
                        <th className="py-2 pr-4">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map(r => (
                        <tr key={r.uniform_id} className="border-b hover:bg-gray-50">
                          <td className="py-3 pr-4">{r.uniform_name}</td>
                          <td className="py-3 pr-4">{r.uniform_code || '-'}</td>
                          <td className="py-3 pr-4 capitalize">{r.gender === 'boy' ? 'Putra' : r.gender === 'girl' ? 'Putri' : r.gender || '-'}</td>
                          <td className="py-3 pr-4">
                            {r.is_universal ? (
                              <span className="bg-blue-100 text-blue-800 text-xs px-2 py-1 rounded">Universal</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {(r.uniform_unit || []).map(uu => {
                                  const u = units.find(x => x.unit_id === uu.unit_id)
                                  return u ? <span key={uu.unit_id} className="bg-gray-100 text-gray-600 text-xs px-2 py-1 rounded">{u.unit_name}</span> : null
                                })}
                                {(r.uniform_unit || []).length === 0 && <span className="text-xs text-gray-400 italic">-</span>}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-4">{r.is_active ? 'Ya' : 'Tidak'}</td>
                          <td className="py-3 pr-4">
                            <div className="flex gap-2">
                              <Button 
                                onClick={() => openEditUniform(r)} 
                                className="bg-amber-500 hover:bg-amber-600 text-white px-4 py-1.5 text-xs rounded-md font-medium transition-colors"
                              >
                                Edit
                              </Button>
                              <Button 
                                onClick={() => openEditVariants(r)} 
                                className="bg-green-600 hover:bg-green-700 text-white px-4 py-1.5 text-xs rounded-md font-medium transition-colors"
                              >
                                Harga/HPP
                              </Button>
                              <Button 
                                onClick={() => onDelete(r)} 
                                className="bg-red-600 hover:bg-red-700 text-white px-4 py-1.5 text-xs rounded-md font-medium transition-colors"
                              >
                                Hapus
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </div>
      </div>

      {/* Uniform Modal */}
      <Modal isOpen={showUniformModal} onClose={() => setShowUniformModal(false)} title={editing ? 'Edit Seragam' : 'Seragam Baru'} size="lg">
        <div className="grid gap-4 grid-cols-1 md:grid-cols-3">
          <div>
            <Label>Nama</Label>
            <Input value={form.uniform_name} onChange={e => setForm({ ...form, uniform_name: e.target.value })} />
          </div>
          <div>
            <Label>Kode (opsional)</Label>
            <Input value={form.uniform_code} onChange={e => setForm({ ...form, uniform_code: e.target.value })} />
          </div>
          <div>
            <Label>Gender</Label>
            <select className="mt-1 w-full border rounded px-2 py-2" value={form.gender} onChange={e => setForm({ ...form, gender: e.target.value })}>
              <option value="unisex">Unisex</option>
              <option value="boy">Putra</option>
              <option value="girl">Putri</option>
            </select>
          </div>
          <div>
            <Label>Gambar (URL)</Label>
            <Input value={form.image_url} onChange={e => setForm({ ...form, image_url: e.target.value })} placeholder="https://..." />
          </div>
          <div className="md:col-span-2">
            <Label>Catatan</Label>
            <Input value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
          </div>
          <div className="flex items-center gap-2">
            <input id="active2" type="checkbox" checked={form.is_active} onChange={e => setForm({ ...form, is_active: e.target.checked })} />
            <Label htmlFor="active2">Aktif</Label>
          </div>
          <div className="flex items-center gap-2">
            <input id="universal" type="checkbox" checked={form.is_universal} onChange={e => setForm({ ...form, is_universal: e.target.checked })} />
            <Label htmlFor="universal" className="cursor-pointer">
              <span className="font-semibold">Universal (Semua Unit)</span>
              <span className="block text-xs text-gray-500 mt-0.5">Item bisa dibeli oleh siswa dari unit manapun</span>
            </Label>
          </div>
          {!form.is_universal && (
            <div className="md:col-span-3">
              <Label>Unit yang Menggunakan <span className="text-red-500">*</span></Label>
              <div className="mt-2 flex flex-wrap gap-2">
                {units.map(u => (
                  <label key={u.unit_id} className={`flex items-center gap-2 cursor-pointer px-3 py-2 border rounded-lg transition-colors ${
                    selectedUnits.includes(u.unit_id) ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'
                  }`}>
                    <input
                      type="checkbox"
                      className="accent-blue-600"
                      checked={selectedUnits.includes(u.unit_id)}
                      onChange={e => setSelectedUnits(prev =>
                        e.target.checked ? [...prev, u.unit_id] : prev.filter(id => id !== u.unit_id)
                      )}
                    />
                    <span className="text-sm font-medium">{u.unit_name}</span>
                  </label>
                ))}
              </div>
              {selectedUnits.length === 0 && <p className="text-xs text-red-500 mt-1">Pilih minimal 1 unit</p>}
            </div>
          )}
        </div>
        {error && <div className="text-sm text-red-600 mt-2">{error}</div>}
        <div className="mt-4 flex gap-2 justify-end">
          <Button onClick={onSubmitUniform} disabled={saving} className="bg-green-600 hover:bg-green-700 text-white">Simpan</Button>
        </div>
      </Modal>

      {/* Variants Modal */}
      <Modal isOpen={showVariantModal} onClose={() => setShowVariantModal(false)} title={`Harga/HPP: ${editing?.uniform_name || ''}`} size="md">
        <div className="overflow-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left border-b">
                <th className="py-2 pr-4">Ukuran</th>
                <th className="py-2 pr-4">HPP</th>
                <th className="py-2 pr-4">Harga</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v, idx) => (
                <tr key={v.size_id} className="border-b">
                  <td className="py-2 pr-4">{sizes.find(s => s.size_id === v.size_id)?.size_name}</td>
                  <td className="py-2 pr-4">
                    <Input inputMode="numeric" value={v.hpp} onChange={e => {
                      const nv = [...variants]; nv[idx] = { ...nv[idx], hpp: e.target.value }; setVariants(nv)
                    }} />
                  </td>
                  <td className="py-2 pr-4">
                    <Input inputMode="numeric" value={v.price} onChange={e => {
                      const nv = [...variants]; nv[idx] = { ...nv[idx], price: e.target.value }; setVariants(nv)
                    }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && <div className="text-sm text-red-600 mt-2">{error}</div>}
        <div className="mt-4 flex gap-2 justify-end">
          <Button onClick={onSubmitVariants} disabled={saving} className="bg-green-600 hover:bg-green-700 text-white">Simpan Harga/HPP</Button>
        </div>
      </Modal>
    </div>
  )
}
