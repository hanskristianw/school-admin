'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCalendarCheck,
  faChevronLeft,
  faChevronRight,
  faCheck,
  faFileExcel,
  faSearch,
  faSpinner,
  faTimes,
  faTrash,
  faInbox
} from '@fortawesome/free-solid-svg-icons'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { PYP_ATTENDANCE_STATUS_OPTIONS } from '../lib/pypAttendanceHelper'

function shiftIsoDate(isoDate, deltaDays) {
  const parts = String(isoDate || '').split('-').map(Number)
  if (parts.length !== 3 || parts.some(isNaN)) {
    return new Date().toLocaleDateString('en-CA')
  }
  const d = new Date(parts[0], parts[1] - 1, parts[2])
  d.setDate(d.getDate() + deltaDays)
  return d.toLocaleDateString('en-CA')
}

export default function PypDailyAttendanceTab({
  isDark,
  colors,
  pypClasses = [],
  selectedClassId,
  onSelectClass,
  selectedYear,
  currentUid,
  onShowNotif
}) {
  const { cardBg, borderColor, textPrimary, textSecondary } = colors
  const todayIso = new Date().toLocaleDateString('en-CA')

  const [attendanceDate, setAttendanceDate] = useState(todayIso)
  const [searchQuery, setSearchQuery] = useState('')
  const [students, setStudents] = useState([])
  const [records, setRecords] = useState({})
  const [statsMap, setStatsMap] = useState({})
  const [loading, setLoading] = useState(false)
  const [savingStudentId, setSavingStudentId] = useState(null)
  const [bulkActionLoading, setBulkActionLoading] = useState(false)
  const [downloadingExcel, setDownloadingExcel] = useState(false)
  const [clearModalOpen, setClearModalOpen] = useState(false)

  const fetchSeqRef = useRef(0)

  const subtleBg = isDark ? '#18181B' : '#F7F6F3'
  const inputBg = isDark ? '#0F0F12' : '#FFFFFF'

  const fetchDailyAttendance = useCallback(async (kelasId, date) => {
    if (!kelasId || !date) {
      setStudents([])
      setRecords({})
      setStatsMap({})
      return
    }
    const seq = ++fetchSeqRef.current
    setLoading(true)
    try {
      const res = await fetch(`/api/kelas-attendance?kelas_id=${kelasId}&tanggal=${date}`)
      if (!res.ok) throw new Error(await res.text())
      const payload = await res.json()
      if (seq !== fetchSeqRef.current) return
      const sorted = [...(payload.students || [])].sort((a, b) =>
        (a.nama || '').localeCompare(b.nama || '')
      )
      setStudents(sorted)
      setRecords(payload.records || {})
      setStatsMap(payload.summary || {})
    } catch (err) {
      if (seq !== fetchSeqRef.current) return
      console.error('[PYP attendance] fetch error:', err)
      onShowNotif?.({
        title: 'Failed to Load Attendance',
        message: err.message || 'Could not load daily attendance records.',
        type: 'error'
      })
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false)
      }
    }
  }, [onShowNotif])

  useEffect(() => {
    fetchDailyAttendance(selectedClassId, attendanceDate)
  }, [selectedClassId, attendanceDate, fetchDailyAttendance])

  const displayedStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return students
    return students.filter(s => (s.nama || '').toLowerCase().includes(q))
  }, [students, searchQuery])

  // Daily counters for the selected date across all loaded active students
  const dailySummary = useMemo(() => {
    const counts = { hadir: 0, tidak_hadir: 0, terlambat: 0, ijin: 0, unmarked: 0 }
    for (const s of students) {
      const st = records[s.detail_siswa_id]?.status
      if (st === 'hadir') counts.hadir++
      else if (st === 'tidak_hadir') counts.tidak_hadir++
      else if (st === 'terlambat') counts.terlambat++
      else if (st === 'ijin') counts.ijin++
      else counts.unmarked++
    }
    return counts
  }, [students, records])

  const saveSingleAttendance = useCallback(async (detailSiswaId, status, keterangan) => {
    if (!selectedClassId || !attendanceDate || !detailSiswaId) return
    setSavingStudentId(detailSiswaId)
    try {
      const existing = records[detailSiswaId]
      const res = await fetch('/api/kelas-attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kelas_id: parseInt(selectedClassId, 10),
          detail_siswa_id: detailSiswaId,
          tanggal: attendanceDate,
          status,
          keterangan: keterangan || '',
          created_by: currentUid || null,
          existing_id: existing?.id || null
        })
      })
      if (!res.ok) throw new Error(await res.text())
      const saved = await res.json()
      setRecords(prev => ({
        ...prev,
        [detailSiswaId]: {
          id: saved.id,
          status: saved.status,
          keterangan: saved.keterangan || ''
        }
      }))
      if (saved.summary) {
        setStatsMap(saved.summary)
      }
    } catch (err) {
      console.error('[PYP attendance] saveSingle error:', err)
      onShowNotif?.({
        title: 'Save Failed',
        message: err.message || 'Could not save student attendance.',
        type: 'error'
      })
    } finally {
      setSavingStudentId(null)
    }
  }, [selectedClassId, attendanceDate, records, currentUid, onShowNotif])

  const handleMarkAllPresent = useCallback(async () => {
    if (!selectedClassId || !attendanceDate || displayedStudents.length === 0) return
    setBulkActionLoading(true)
    try {
      const recordsToSave = displayedStudents.map(s => ({
        detail_siswa_id: s.detail_siswa_id,
        status: 'hadir',
        keterangan: records[s.detail_siswa_id]?.keterangan || ''
      }))
      const res = await fetch('/api/kelas-attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kelas_id: parseInt(selectedClassId, 10),
          tanggal: attendanceDate,
          records: recordsToSave,
          created_by: currentUid || null
        })
      })
      if (!res.ok) throw new Error(await res.text())
      const savedResult = await res.json()
      setRecords(prev => {
        const next = { ...prev }
        for (const item of (savedResult.saved || [])) {
          next[item.detail_siswa_id] = {
            id: item.id,
            status: item.status,
            keterangan: item.keterangan || ''
          }
        }
        return next
      })
      if (savedResult.summary) {
        setStatsMap(savedResult.summary)
      }
    } catch (err) {
      console.error('[PYP attendance] markAllPresent error:', err)
      onShowNotif?.({
        title: 'Batch Update Failed',
        message: err.message || 'Could not mark all students as Present.',
        type: 'error'
      })
    } finally {
      setBulkActionLoading(false)
    }
  }, [selectedClassId, attendanceDate, displayedStudents, records, currentUid, onShowNotif])

  const handleConfirmClearDate = useCallback(async () => {
    if (!selectedClassId || !attendanceDate) return
    setBulkActionLoading(true)
    try {
      const res = await fetch(`/api/kelas-attendance?kelas_id=${selectedClassId}&tanggal=${attendanceDate}`, {
        method: 'DELETE'
      })
      if (!res.ok) throw new Error(await res.text())
      const delRes = await res.json()
      setRecords({})
      if (delRes.summary) {
        setStatsMap(delRes.summary)
      }
      setClearModalOpen(false)
    } catch (err) {
      console.error('[PYP attendance] clearDate error:', err)
      onShowNotif?.({
        title: 'Clear Failed',
        message: err.message || 'Could not clear attendance records for this date.',
        type: 'error'
      })
    } finally {
      setBulkActionLoading(false)
    }
  }, [selectedClassId, attendanceDate, onShowNotif])

  // Export multi-tab monthly PYP Excel workbook (strictly 4 PYP report categories)
  const handleDownloadExcel = useCallback(async () => {
    if (!selectedClassId) {
      onShowNotif?.({
        title: 'Class Required',
        message: 'Please select a PYP class first.',
        type: 'warning'
      })
      return
    }
    setDownloadingExcel(true)
    try {
      const res = await fetch(`/api/kelas-attendance?kelas_id=${selectedClassId}&mode=export`)
      if (!res.ok) throw new Error(await res.text())
      const data = await res.json()
      const { kelas, students: exportStudents, records: exportRecords, dates } = data

      if (!exportStudents || exportStudents.length === 0) {
        onShowNotif?.({
          title: 'No Students',
          message: 'There are no enrolled students in this class.',
          type: 'warning'
        })
        return
      }
      if (!exportRecords || exportRecords.length === 0) {
        onShowNotif?.({
          title: 'No Attendance Records',
          message: 'No daily attendance records have been saved for this class yet.',
          type: 'warning'
        })
        return
      }

      const ExcelJS = (await import('exceljs')).default
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'School Admin PYP'
      workbook.created = new Date()

      const MONTH_NAMES = {
        '01': 'January', '02': 'February', '03': 'March', '04': 'April',
        '05': 'May', '06': 'June', '07': 'July', '08': 'August',
        '09': 'September', '10': 'October', '11': 'November', '12': 'December'
      }

      // Strictly 4 PYP status codes matching PYP report card categories
      const PYP_EXCEL_STATUS = {
        hadir:       { code: 'P', bg: 'FFDCFCE7', text: 'FF15803D' },
        terlambat:   { code: 'L', bg: 'FFFEF3C7', text: 'FFB45309' },
        ijin:        { code: 'E', bg: 'FFE0E7FF', text: 'FF4338CA' },
        tidak_hadir: { code: 'A', bg: 'FFFEE2E2', text: 'FFB91C1C' }
      }

      const recordsByStudentDate = {}
      const datesByMonth = {}
      const allDatesSorted = [...new Set(dates || [])].sort()

      for (const r of exportRecords) {
        if (!recordsByStudentDate[r.detail_siswa_id]) recordsByStudentDate[r.detail_siswa_id] = {}
        recordsByStudentDate[r.detail_siswa_id][r.tanggal] = r
        const ym = String(r.tanggal).slice(0, 7)
        if (!datesByMonth[ym]) datesByMonth[ym] = new Set()
        datesByMonth[ym].add(r.tanggal)
      }

      const kelasTitle = kelas?.kelas_nama || `Class ${selectedClassId}`

      // TAB 1: Cumulative Summary (4 PYP categories: Present, Late, Excused, Absent)
      const wsSummary = workbook.addWorksheet('Summary', {
        views: [{ state: 'frozen', xSplit: 2, ySplit: 4, showGridLines: true }]
      })

      wsSummary.mergeCells(1, 1, 1, 10)
      const titleCell = wsSummary.getCell(1, 1)
      titleCell.value = `PYP ATTENDANCE SUMMARY - ${kelasTitle.toUpperCase()}${selectedYear ? ` (${selectedYear})` : ''}`
      titleCell.font = { size: 13, bold: true, color: { argb: 'FF18181B' } }

      wsSummary.mergeCells(2, 1, 2, 10)
      const subCell = wsSummary.getCell(2, 1)
      subCell.value = `Effective Days: ${allDatesSorted.length}  |  Students: ${exportStudents.length}  |  Formula: Total Present = On-Time (P) + Late (L); Excused (E) excluded  |  Exported: ${todayIso}`
      subCell.font = { size: 9.5, italic: true, color: { argb: 'FF64748B' } }

      const sumHeaders = [
        'No',
        'Student Name',
        'On-Time (P)',
        'Late (L)',
        'Total Present',
        'Excused (E)',
        'Absent (A)',
        'Effective Days',
        '% Attendance',
        'Category'
      ]
      const headerRow = wsSummary.getRow(4)
      headerRow.values = sumHeaders
      headerRow.height = 24
      sumHeaders.forEach((_, idx) => {
        const cell = headerRow.getCell(idx + 1)
        cell.font = { bold: true, size: 9.5, color: { argb: 'FFFFFFFF' } }
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx < 2 ? 'FF18181B' : 'FF0F766E' } }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
        }
      })

      exportStudents.forEach((student, idx) => {
        const sMap = recordsByStudentDate[student.detail_siswa_id] || {}
        let onTime = 0
        let late = 0
        let excused = 0
        let absent = 0
        for (const d of allDatesSorted) {
          if (student.resign_date && d > student.resign_date) continue
          const st = sMap[d]?.status
          if (st === 'hadir') onTime++
          else if (st === 'terlambat') late++
          else if (st === 'ijin' || st === 'sakit') excused++
          else if (st === 'tidak_hadir') absent++
          else if (st === 'pulang_cepat') onTime++
        }
        const totalPresent = onTime + late
        const effectiveDays = student.resign_date
          ? allDatesSorted.filter(d => d <= student.resign_date).length
          : allDatesSorted.length
        const pct = effectiveDays > 0 ? Math.round((totalPresent / effectiveDays) * 100) : 0
        const category = pct >= 95 ? 'Excellent' : pct >= 85 ? 'Good' : pct >= 75 ? 'Fair' : 'Needs Attention'

        const row = wsSummary.getRow(5 + idx)
        row.values = [
          idx + 1,
          student.nama,
          onTime,
          late,
          totalPresent,
          excused,
          absent,
          effectiveDays,
          effectiveDays > 0 ? pct / 100 : 0,
          category
        ]
        row.height = 20
        row.eachCell((cell, colNum) => {
          cell.font = { size: 9.5, color: { argb: 'FF1E293B' }, bold: colNum === 2 || colNum === 5 }
          cell.alignment = {
            horizontal: colNum === 2 ? 'left' : 'center',
            vertical: 'middle'
          }
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
          }
          if (colNum === 9) {
            cell.numFmt = '0%'
          }
        })
      })

      wsSummary.columns = [
        { width: 6 },
        { width: 32 },
        { width: 13 },
        { width: 11 },
        { width: 14 },
        { width: 13 },
        { width: 12 },
        { width: 14 },
        { width: 13 },
        { width: 18 }
      ]

      // TAB 2+: Monthly Detail Sheets
      const sortedMonths = Object.keys(datesByMonth).sort()
      for (const ym of sortedMonths) {
        const [yr, mo] = ym.split('-')
        const monthDates = Array.from(datesByMonth[ym]).sort()
        const sheetName = `${MONTH_NAMES[mo] || mo} ${yr}`.slice(0, 31)
        const wsMonth = workbook.addWorksheet(sheetName, {
          views: [{ state: 'frozen', xSplit: 2, ySplit: 4, showGridLines: true }]
        })

        const totalCols = 2 + monthDates.length + 5
        wsMonth.mergeCells(1, 1, 1, totalCols)
        const mTitle = wsMonth.getCell(1, 1)
        mTitle.value = `${kelasTitle.toUpperCase()} — ${MONTH_NAMES[mo] || mo} ${yr}`
        mTitle.font = { size: 12, bold: true, color: { argb: 'FF18181B' } }

        wsMonth.mergeCells(2, 1, 2, totalCols)
        const mSub = wsMonth.getCell(2, 1)
        mSub.value = 'Legend: P = Present (On-Time) | L = Late (Counts as Present) | E = Excused | A = Absent'
        mSub.font = { size: 9, italic: true, color: { argb: 'FF64748B' } }

        const mHeaders = [
          'No',
          'Student Name',
          ...monthDates.map(d => d.slice(8, 10)),
          'Present (P+L)',
          'Late (L)',
          'Excused (E)',
          'Absent (A)',
          'Notes'
        ]
        const mHeadRow = wsMonth.getRow(4)
        mHeadRow.values = mHeaders
        mHeadRow.height = 22
        mHeaders.forEach((_, idx) => {
          const cell = mHeadRow.getCell(idx + 1)
          cell.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } }
          cell.alignment = { horizontal: 'center', vertical: 'middle' }
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx < 2 ? 'FF18181B' : 'FF334155' } }
        })

        exportStudents.forEach((student, idx) => {
          const sMap = recordsByStudentDate[student.detail_siswa_id] || {}
          let mPresent = 0
          let mLate = 0
          let mExcused = 0
          let mAbsent = 0
          const notes = []

          const dateCodes = monthDates.map(d => {
            if (student.resign_date && d > student.resign_date) return '—'
            const rec = sMap[d]
            if (!rec) return ''
            if (rec.keterangan) notes.push(`${d.slice(8, 10)}/${mo}: ${rec.keterangan}`)
            if (rec.status === 'hadir') { mPresent++; return 'P' }
            if (rec.status === 'terlambat') { mPresent++; mLate++; return 'L' }
            if (rec.status === 'ijin' || rec.status === 'sakit') { mExcused++; return 'E' }
            if (rec.status === 'tidak_hadir') { mAbsent++; return 'A' }
            if (rec.status === 'pulang_cepat') { mPresent++; return 'P' }
            return ''
          })

          const row = wsMonth.getRow(5 + idx)
          row.values = [
            idx + 1,
            student.nama,
            ...dateCodes,
            mPresent,
            mLate,
            mExcused,
            mAbsent,
            notes.join('; ')
          ]
          row.height = 19

          row.eachCell((cell, colNum) => {
            cell.font = { size: 9, color: { argb: 'FF1E293B' } }
            cell.alignment = { horizontal: colNum === 2 || colNum === mHeaders.length ? 'left' : 'center', vertical: 'middle' }
            cell.border = {
              top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
            }
            if (colNum >= 3 && colNum < 3 + monthDates.length) {
              const code = cell.value
              const matchCfg = Object.values(PYP_EXCEL_STATUS).find(c => c.code === code)
              if (matchCfg) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: matchCfg.bg } }
                cell.font = { size: 9, bold: true, color: { argb: matchCfg.text } }
              }
            }
          })
        })

        wsMonth.columns = [
          { width: 5 },
          { width: 28 },
          ...monthDates.map(() => ({ width: 4.5 })),
          { width: 12 },
          { width: 9 },
          { width: 10 },
          { width: 10 },
          { width: 32 }
        ]
      }

      const buf = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      })
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const safeName = kelasTitle.replace(/[^a-z0-9-_]+/gi, '_')
      a.download = `PYP_Attendance_${safeName}_${todayIso}.xlsx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)
    } catch (err) {
      console.error('[PYP attendance] excel export error:', err)
      onShowNotif?.({
        title: 'Export Failed',
        message: err.message || 'Could not export attendance Excel file.',
        type: 'error'
      })
    } finally {
      setDownloadingExcel(false)
    }
  }, [selectedClassId, selectedYear, todayIso, onShowNotif])

  const selectStyle = {
    background: inputBg,
    border: `1px solid ${borderColor}`,
    color: textPrimary,
    borderRadius: '6px',
    fontSize: '13px',
    outline: 'none'
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Header & Filters Card */}
      <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '22px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '14px', marginBottom: '18px' }}>
          <div>
            <h3 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 4px 0', color: textPrimary, letterSpacing: '-0.01em', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FontAwesomeIcon icon={faCalendarCheck} style={{ color: textSecondary, fontSize: '14px' }} />
              PYP Daily Attendance
            </h3>
            <p style={{ fontSize: '12.5px', color: textSecondary, margin: 0, lineHeight: 1.5 }}>
              Record daily attendance using the 4 PYP report card categories (Present, Absent, Late, Excused). Automatic report card totals take effect in Semester 2 (2026/2027), while Semester 1 remains manual.
            </p>
          </div>
        </div>

        {/* Class & Search Toolbar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', paddingTop: '16px', borderTop: `1px solid ${borderColor}` }}>
          <div>
            <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
              1. PYP Class ({pypClasses.length})
            </Label>
            <select
              value={selectedClassId || ''}
              onChange={(e) => onSelectClass?.(e.target.value)}
              style={{ ...selectStyle, width: '100%', padding: '8px 12px', fontWeight: 600, cursor: 'pointer' }}
            >
              {pypClasses.length === 0 ? (
                <option value="">No PYP classes available</option>
              ) : (
                pypClasses.map(cls => (
                  <option key={cls.kelas_id} value={cls.kelas_id.toString()}>
                    {cls.kelas_nama}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <Label style={{ fontSize: '11px', fontWeight: 600, color: textSecondary, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px', display: 'block' }}>
              2. Search Student ({displayedStudents.length}/{students.length})
            </Label>
            <div style={{ position: 'relative' }}>
              <FontAwesomeIcon
                icon={faSearch}
                style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: textSecondary, fontSize: '12px', pointerEvents: 'none' }}
              />
              <Input
                type="text"
                placeholder="Search student name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  ...selectStyle,
                  width: '100%',
                  paddingLeft: '30px',
                  paddingRight: searchQuery ? '28px' : '10px',
                  height: '36px',
                  fontSize: '12.5px'
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear student search"
                  style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: textSecondary, cursor: 'pointer', padding: '4px' }}
                >
                  <FontAwesomeIcon icon={faTimes} style={{ fontSize: '11px' }} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {!selectedClassId ? (
        <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '44px 20px', textAlign: 'center', color: textSecondary }}>
          <FontAwesomeIcon icon={faCalendarCheck} style={{ fontSize: '24px', opacity: 0.35, marginBottom: '10px' }} />
          <p style={{ margin: 0, fontSize: '13px', fontWeight: 500 }}>Select a PYP class to record daily attendance.</p>
        </div>
      ) : (
        <>
          {/* Date Navigation & Actions Bar */}
          <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '14px 18px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setAttendanceDate(prev => shiftIsoDate(prev, -1))}
                style={{ padding: '6px 10px', fontSize: '12px', fontWeight: 500, borderRadius: '6px', background: subtleBg, border: `1px solid ${borderColor}`, color: textPrimary, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <FontAwesomeIcon icon={faChevronLeft} style={{ fontSize: '10px' }} />
                <span>Yesterday</span>
              </button>

              <input
                type="date"
                value={attendanceDate}
                onChange={(e) => {
                  if (e.target.value) setAttendanceDate(e.target.value)
                }}
                style={{ padding: '5px 10px', fontSize: '12.5px', fontWeight: 700, borderRadius: '6px', background: inputBg, border: `1px solid ${borderColor}`, color: textPrimary, outline: 'none' }}
              />

              <button
                type="button"
                onClick={() => setAttendanceDate(prev => shiftIsoDate(prev, 1))}
                style={{ padding: '6px 10px', fontSize: '12px', fontWeight: 500, borderRadius: '6px', background: subtleBg, border: `1px solid ${borderColor}`, color: textPrimary, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <span>Tomorrow</span>
                <FontAwesomeIcon icon={faChevronRight} style={{ fontSize: '10px' }} />
              </button>

              {attendanceDate !== todayIso && (
                <button
                  type="button"
                  onClick={() => setAttendanceDate(todayIso)}
                  style={{ padding: '6px 10px', fontSize: '11.5px', fontWeight: 600, borderRadius: '6px', background: 'transparent', border: `1px solid ${borderColor}`, color: textSecondary, cursor: 'pointer' }}
                >
                  Today
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleDownloadExcel}
                disabled={downloadingExcel || !selectedClassId}
                style={{
                  padding: '7px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: '6px',
                  background: isDark ? 'rgba(34, 197, 94, 0.16)' : '#DCFCE7',
                  border: `1px solid ${isDark ? '#22C55E' : '#86EFAC'}`,
                  color: isDark ? '#4ADE80' : '#15803D',
                  cursor: downloadingExcel ? 'not-allowed' : 'pointer',
                  opacity: downloadingExcel ? 0.6 : 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FontAwesomeIcon icon={downloadingExcel ? faSpinner : faFileExcel} spin={downloadingExcel} style={{ fontSize: '12px' }} />
                <span>{downloadingExcel ? 'Exporting...' : 'Download Excel'}</span>
              </button>

              <button
                type="button"
                onClick={() => setClearModalOpen(true)}
                disabled={loading || bulkActionLoading || Object.keys(records).length === 0}
                style={{
                  padding: '7px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: '6px',
                  background: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEE2E2',
                  border: `1px solid ${isDark ? 'rgba(248, 113, 113, 0.35)' : '#FCA5A5'}`,
                  color: isDark ? '#F87171' : '#DC2626',
                  cursor: (loading || bulkActionLoading || Object.keys(records).length === 0) ? 'not-allowed' : 'pointer',
                  opacity: (loading || bulkActionLoading || Object.keys(records).length === 0) ? 0.45 : 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FontAwesomeIcon icon={faTrash} style={{ fontSize: '11px' }} />
                <span>Clear Date</span>
              </button>

              <button
                type="button"
                onClick={handleMarkAllPresent}
                disabled={loading || bulkActionLoading || displayedStudents.length === 0}
                style={{
                  padding: '7px 14px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: '6px',
                  background: isDark ? '#FFFFFF' : '#18181B',
                  color: isDark ? '#09090B' : '#FFFFFF',
                  border: 'none',
                  cursor: (loading || bulkActionLoading || displayedStudents.length === 0) ? 'not-allowed' : 'pointer',
                  opacity: (loading || bulkActionLoading || displayedStudents.length === 0) ? 0.45 : 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FontAwesomeIcon icon={bulkActionLoading ? faSpinner : faCheck} spin={bulkActionLoading} style={{ fontSize: '11px' }} />
                <span>All Present</span>
              </button>
            </div>
          </div>

          {/* Live Daily Summary Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
            {[
              { label: 'Present (On-Time)', val: dailySummary.hadir, color: isDark ? '#4ADE80' : '#15803D', bg: isDark ? 'rgba(34, 197, 94, 0.12)' : '#F0FDF4', bd: isDark ? 'rgba(34, 197, 94, 0.3)' : '#BBF7D0' },
              { label: 'Late (Counted Present)', val: dailySummary.terlambat, color: isDark ? '#FACC15' : '#CA8A04', bg: isDark ? 'rgba(234, 179, 8, 0.12)' : '#FEFCE8', bd: isDark ? 'rgba(234, 179, 8, 0.3)' : '#FEF08A' },
              { label: 'Excused', val: dailySummary.ijin, color: isDark ? '#818CF8' : '#4F46E5', bg: isDark ? 'rgba(99, 102, 241, 0.12)' : '#EEF2FF', bd: isDark ? 'rgba(99, 102, 241, 0.3)' : '#C7D2FE' },
              { label: 'Absent', val: dailySummary.tidak_hadir, color: isDark ? '#F87171' : '#DC2626', bg: isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2', bd: isDark ? 'rgba(239, 68, 68, 0.3)' : '#FECACA' },
              { label: 'Unmarked', val: dailySummary.unmarked, color: textSecondary, bg: cardBg, bd: borderColor }
            ].map(stat => (
              <div
                key={stat.label}
                style={{ background: stat.bg, border: `1px solid ${stat.bd}`, borderRadius: '8px', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span style={{ fontSize: '11px', fontWeight: 600, color: stat.color }}>{stat.label}</span>
                <span style={{ fontSize: '16px', fontWeight: 700, fontFamily: 'monospace', color: stat.color }}>{stat.val}</span>
              </div>
            ))}
          </div>

          {/* Student Attendance Roster Table */}
          {loading ? (
            <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', padding: '44px 20px', textAlign: 'center', color: textSecondary }}>
              <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '22px', marginBottom: '10px' }} />
              <p style={{ margin: 0, fontSize: '13px' }}>Loading attendance roster...</p>
            </div>
          ) : displayedStudents.length === 0 ? (
            <div style={{ background: cardBg, border: `1px dashed ${borderColor}`, borderRadius: '8px', padding: '44px 20px', textAlign: 'center', color: textSecondary }}>
              <FontAwesomeIcon icon={faInbox} style={{ fontSize: '22px', opacity: 0.45, marginBottom: '10px' }} />
              <p style={{ margin: 0, fontSize: '13px', fontWeight: 600, color: textPrimary }}>
                {students.length === 0 ? 'No active students found for this date.' : 'No students match your search.'}
              </p>
            </div>
          ) : (
            <div style={{ background: cardBg, border: `1px solid ${borderColor}`, borderRadius: '8px', overflow: 'hidden' }}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', minWidth: '760px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: subtleBg, borderBottom: `1px solid ${borderColor}`, color: textSecondary, fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      <th style={{ padding: '11px 12px', width: '48px', textAlign: 'center' }}>#</th>
                      <th style={{ padding: '11px 14px', minWidth: '190px' }}>Student Name</th>
                      <th style={{ padding: '11px 14px', minWidth: '300px', textAlign: 'center' }}>Status (PYP Report)</th>
                      <th style={{ padding: '11px 14px', minWidth: '270px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <span>Note / Details</span>
                          <span style={{ fontSize: '9.5px', fontWeight: 500, opacity: 0.8 }}>Cumulative Present</span>
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedStudents.map((student, idx) => {
                      const rec = records[student.detail_siswa_id]
                      const currentStatus = rec?.status || ''
                      const isSaving = savingStudentId === student.detail_siswa_id
                      const stats = statsMap[student.detail_siswa_id] || {
                        hadir: 0,
                        terlambat: 0,
                        ijin: 0,
                        tidak_hadir: 0,
                        total_masuk: 0,
                        total_hari: 0,
                        persentase: 0
                      }
                      const totalMasuk = stats.total_masuk || 0
                      const totalHari = stats.total_hari || 0
                      const isAlwaysPresent = totalHari > 0 && totalMasuk === totalHari

                      return (
                        <tr
                          key={student.detail_siswa_id}
                          style={{ borderBottom: `1px solid ${borderColor}` }}
                        >
                          <td style={{ padding: '10px 12px', textAlign: 'center', fontSize: '11px', fontFamily: 'monospace', color: textSecondary }}>
                            {String(idx + 1).padStart(2, '0')}
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, color: textPrimary }}>
                              <span>{student.nama}</span>
                              {isSaving && (
                                <FontAwesomeIcon icon={faSpinner} spin style={{ fontSize: '11px', color: textSecondary }} />
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'nowrap' }}>
                              {PYP_ATTENDANCE_STATUS_OPTIONS.map(opt => {
                                const isSelected = currentStatus === opt.value
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => saveSingleAttendance(student.detail_siswa_id, opt.value, rec?.keterangan || '')}
                                    style={{
                                      padding: '5px 10px',
                                      fontSize: '10.5px',
                                      fontWeight: 700,
                                      textTransform: 'uppercase',
                                      letterSpacing: '0.02em',
                                      borderRadius: '5px',
                                      cursor: isSaving ? 'not-allowed' : 'pointer',
                                      background: isSelected ? (isDark ? opt.darkBg : opt.lightBg) : subtleBg,
                                      color: isSelected ? (isDark ? opt.darkText : opt.lightText) : textSecondary,
                                      border: `1px solid ${isSelected ? (isDark ? opt.darkBorder : opt.lightBorder) : borderColor}`,
                                      opacity: isSaving ? 0.6 : 1,
                                      transition: 'all 0.12s ease'
                                    }}
                                  >
                                    {opt.label}
                                  </button>
                                )
                              })}
                            </div>
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <input
                                type="text"
                                value={rec?.keterangan || ''}
                                placeholder="Optional note..."
                                onChange={(e) => {
                                  const val = e.target.value
                                  setRecords(prev => ({
                                    ...prev,
                                    [student.detail_siswa_id]: {
                                      ...(prev[student.detail_siswa_id] || {}),
                                      keterangan: val
                                    }
                                  }))
                                }}
                                onBlur={(e) => {
                                  if (currentStatus) {
                                    saveSingleAttendance(student.detail_siswa_id, currentStatus, e.target.value)
                                  }
                                }}
                                style={{
                                  flex: 1,
                                  minWidth: '120px',
                                  padding: '5px 9px',
                                  fontSize: '12px',
                                  borderRadius: '5px',
                                  background: inputBg,
                                  border: `1px solid ${borderColor}`,
                                  color: textPrimary,
                                  outline: 'none'
                                }}
                              />

                              {totalHari > 0 ? (
                                <div
                                  title={`Present Total: ${totalMasuk}/${totalHari} days (${stats.persentase}%)\nBreakdown:\n• Present (On-Time): ${stats.hadir || 0}\n• Late (Counts as Present): ${stats.terlambat || 0}\n• Excused: ${stats.ijin || 0}\n• Absent: ${stats.tidak_hadir || 0}`}
                                  style={{
                                    flexShrink: 0,
                                    padding: '3px 8px',
                                    borderRadius: '5px',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    cursor: 'help',
                                    background: isAlwaysPresent
                                      ? (isDark ? 'rgba(34, 197, 94, 0.16)' : '#DCFCE7')
                                      : stats.persentase >= 80
                                        ? (isDark ? 'rgba(59, 130, 246, 0.16)' : '#DBEAFE')
                                        : (isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEE2E2'),
                                    color: isAlwaysPresent
                                      ? (isDark ? '#4ADE80' : '#15803D')
                                      : stats.persentase >= 80
                                        ? (isDark ? '#60A5FA' : '#2563EB')
                                        : (isDark ? '#F87171' : '#DC2626'),
                                    border: `1px solid ${
                                      isAlwaysPresent
                                        ? (isDark ? '#22C55E' : '#86EFAC')
                                        : stats.persentase >= 80
                                          ? (isDark ? 'rgba(96, 165, 250, 0.4)' : '#93C5FD')
                                          : (isDark ? 'rgba(248, 113, 113, 0.4)' : '#FCA5A5')
                                    }`
                                  }}
                                >
                                  {totalMasuk}/{totalHari} ({stats.persentase}%)
                                </div>
                              ) : (
                                <span style={{ fontSize: '11px', color: textSecondary, opacity: 0.5, flexShrink: 0 }}>
                                  0 days
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Clear Date Confirmation Modal */}
      <Modal
        isOpen={clearModalOpen}
        onClose={() => !bulkActionLoading && setClearModalOpen(false)}
        title="Clear Attendance Records"
        size="sm"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <p style={{ margin: 0, fontSize: '13px', color: textPrimary, lineHeight: 1.5 }}>
            Remove all saved attendance records for <strong>{attendanceDate}</strong> in this class?
          </p>
          <p style={{ margin: 0, fontSize: '12px', color: textSecondary }}>
            This action cannot be undone. You can re-mark students afterwards if needed.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px' }}>
            <Button
              type="button"
              variant="outline"
              onClick={() => setClearModalOpen(false)}
              disabled={bulkActionLoading}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmClearDate}
              disabled={bulkActionLoading}
              style={{
                background: '#DC2626',
                color: '#FFFFFF',
                border: 'none'
              }}
            >
              {bulkActionLoading ? 'Clearing...' : 'Yes, Clear Date'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
