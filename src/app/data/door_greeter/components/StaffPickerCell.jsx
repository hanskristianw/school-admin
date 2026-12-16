'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faChevronDown, faSearch, faTimes, faCheck, faExclamationTriangle } from '@fortawesome/free-solid-svg-icons'

/**
 * Lightweight searchable staff combobox cell using a fixed React Portal
 * so long lists never bloat the table DOM or get clipped by sticky/scroll containers.
 */
export default function StaffPickerCell({
  value,
  onChange,
  staffOptions = [],
  fallbackUserMap = new Map(),
  hasConflict = false,
  conflictTitle = '',
  placeholder = '— Select staff —',
  disabled = false,
  theme,
  isDark,
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightIdx, setHighlightIdx] = useState(0)
  const [popoverRect, setPopoverRect] = useState(null)

  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const searchInputRef = useRef(null)

  const activeOption = useMemo(() => {
    if (!value) return null
    const numId = Number(value)
    return staffOptions.find((opt) => Number(opt.id) === numId) || null
  }, [value, staffOptions])

  const fallbackUser = useMemo(() => {
    if (!value || activeOption) return null
    return fallbackUserMap.get(Number(value)) || null
  }, [value, activeOption, fallbackUserMap])

  const selectedLabel = activeOption?.cleanName || fallbackUser?.cleanName || (value ? `User #${value}` : '')
  const isInactiveSelection = Boolean(value && !activeOption && fallbackUser)

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matches = q
      ? staffOptions.filter((opt) => {
          const haystack = `${opt.cleanName} ${opt.unitName} ${opt.roleName}`.toLowerCase()
          return haystack.includes(q)
        })
      : staffOptions

    const currentUnit = matches.filter((opt) => opt.isCurrentUnit)
    const otherUnits = matches.filter((opt) => !opt.isCurrentUnit)
    return {
      currentUnit,
      otherUnits,
      flat: [...currentUnit, ...otherUnits],
    }
  }, [staffOptions, query])

  const updatePosition = () => {
    if (!triggerRef.current || typeof window === 'undefined') return
    const rect = triggerRef.current.getBoundingClientRect()
    const popoverWidth = Math.max(rect.width, 260)
    const maxListHeight = 290
    const spaceBelow = window.innerHeight - rect.bottom
    const openUpward = spaceBelow < maxListHeight && rect.top > maxListHeight

    let left = rect.left
    if (left + popoverWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popoverWidth - 12)
    }

    setPopoverRect({
      left,
      width: popoverWidth,
      top: openUpward ? undefined : rect.bottom + 4,
      bottom: openUpward ? window.innerHeight - rect.top + 4 : undefined,
    })
  }

  useEffect(() => {
    if (!open) return
    updatePosition()
    setHighlightIdx(0)
    const focusTimer = setTimeout(() => {
      searchInputRef.current?.focus()
    }, 10)

    const handleOutsideClick = (e) => {
      if (triggerRef.current?.contains(e.target)) return
      if (popoverRef.current?.contains(e.target)) return
      setOpen(false)
    }

    const handleScroll = (e) => {
      if (popoverRef.current?.contains(e.target)) return
      setOpen(false)
    }

    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', updatePosition)
    document.addEventListener('keydown', handleKey)

    return () => {
      clearTimeout(focusTimer)
      document.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', updatePosition)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  const handleSelect = (newVal) => {
    onChange(newVal)
    setOpen(false)
    setQuery('')
  }

  const handleInputKeyDown = (e) => {
    const items = filteredGroups.flat
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightIdx((idx) => (items.length ? (idx + 1) % items.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightIdx((idx) => (items.length ? (idx - 1 + items.length) % items.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const target = items[highlightIdx]
      if (target) handleSelect(target.id)
    }
  }

  const buttonBg = hasConflict
    ? theme.redBg
    : value
      ? theme.inputBg
      : 'transparent'

  const buttonBorder = hasConflict
    ? `1px solid ${theme.redText}`
    : `1px solid ${open ? theme.textPrimary : theme.border}`

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        title={conflictTitle || (activeOption ? activeOption.name : selectedLabel || 'Select staff')}
        onClick={() => {
          if (disabled) return
          setQuery('')
          setOpen((prev) => !prev)
        }}
        className="w-full min-w-[164px] text-left text-xs py-1.5 px-2.5 rounded-md flex items-center justify-between gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        style={{
          background: buttonBg,
          border: buttonBorder,
          color: hasConflict
            ? theme.redText
            : selectedLabel
              ? theme.textPrimary
              : theme.textSecondary,
        }}
      >
        <span className="truncate flex items-center gap-1.5 min-w-0">
          {hasConflict && (
            <FontAwesomeIcon icon={faExclamationTriangle} className="text-[10px] shrink-0" />
          )}
          <span className={`truncate ${selectedLabel ? 'font-medium' : 'font-normal'}`}>
            {selectedLabel || placeholder}
          </span>
          {isInactiveSelection && (
            <span
              className="text-[9px] px-1 py-0.2 rounded uppercase tracking-wider shrink-0"
              style={{ background: theme.yellowBg, color: theme.yellowText }}
            >
              Inactive
            </span>
          )}
        </span>
        <FontAwesomeIcon
          icon={faChevronDown}
          className="text-[10px] shrink-0 opacity-60"
          style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 120ms ease' }}
        />
      </button>

      {open &&
        popoverRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[90] rounded-lg border shadow-xl overflow-hidden flex flex-col text-xs"
            style={{
              left: popoverRect.left,
              top: popoverRect.top,
              bottom: popoverRect.bottom,
              width: popoverRect.width,
              maxHeight: '300px',
              background: theme.cardBg,
              borderColor: theme.border,
              color: theme.textPrimary,
            }}
          >
            {/* Search Box */}
            <div className="p-2 border-b flex items-center gap-1.5" style={{ borderColor: theme.border, background: theme.subtleBg }}>
              <FontAwesomeIcon icon={faSearch} className="text-[11px] shrink-0" style={{ color: theme.textSecondary }} />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setHighlightIdx(0)
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="Search name, unit, or role..."
                className="w-full bg-transparent outline-none text-xs"
                style={{ color: theme.textPrimary }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="p-0.5 cursor-pointer opacity-70 hover:opacity-100"
                  style={{ color: theme.textSecondary }}
                >
                  <FontAwesomeIcon icon={faTimes} className="text-[10px]" />
                </button>
              )}
            </div>

            {/* Clear option */}
            {value && (
              <button
                type="button"
                onClick={() => handleSelect(null)}
                className="px-3 py-1.5 text-left text-[11px] font-medium border-b flex items-center gap-1.5 cursor-pointer transition-colors"
                style={{
                  borderColor: theme.border,
                  color: theme.redText,
                  background: isDark ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.05)',
                }}
              >
                <FontAwesomeIcon icon={faTimes} className="text-[10px]" />
                <span>Clear selection</span>
              </button>
            )}

            {/* Options List */}
            <div className="overflow-y-auto flex-1 py-1">
              {filteredGroups.flat.length === 0 ? (
                <div className="px-3 py-4 text-center text-[11px]" style={{ color: theme.textSecondary }}>
                  No matching staff found
                </div>
              ) : (
                <>
                  {filteredGroups.currentUnit.length > 0 && (
                    <div>
                      <div
                        className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider sticky top-0"
                        style={{ background: theme.subtleBg, color: theme.textSecondary }}
                      >
                        Current Unit
                      </div>
                      {filteredGroups.currentUnit.map((opt, idx) => {
                        const selected = Number(value) === Number(opt.id)
                        const highlighted = idx === highlightIdx
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onMouseEnter={() => setHighlightIdx(idx)}
                            onClick={() => handleSelect(opt.id)}
                            className="w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                            style={{
                              background: highlighted || selected ? theme.subtleBg : 'transparent',
                              color: theme.textPrimary,
                            }}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium text-xs">{opt.cleanName}</div>
                              {(opt.unitName || opt.roleName) && (
                                <div className="truncate text-[10px]" style={{ color: theme.textSecondary }}>
                                  {[opt.unitName, opt.roleName].filter(Boolean).join(' · ')}
                                </div>
                              )}
                            </div>
                            {selected && (
                              <FontAwesomeIcon icon={faCheck} className="text-[11px] shrink-0" style={{ color: theme.greenText }} />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {filteredGroups.otherUnits.length > 0 && (
                    <div>
                      <div
                        className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider sticky top-0"
                        style={{ background: theme.subtleBg, color: theme.textSecondary }}
                      >
                        Other Units
                      </div>
                      {filteredGroups.otherUnits.map((opt, rawIdx) => {
                        const idx = filteredGroups.currentUnit.length + rawIdx
                        const selected = Number(value) === Number(opt.id)
                        const highlighted = idx === highlightIdx
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onMouseEnter={() => setHighlightIdx(idx)}
                            onClick={() => handleSelect(opt.id)}
                            className="w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                            style={{
                              background: highlighted || selected ? theme.subtleBg : 'transparent',
                              color: theme.textPrimary,
                            }}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium text-xs">{opt.cleanName}</div>
                              {(opt.unitName || opt.roleName) && (
                                <div className="truncate text-[10px]" style={{ color: theme.textSecondary }}>
                                  {[opt.unitName, opt.roleName].filter(Boolean).join(' · ')}
                                </div>
                              )}
                            </div>
                            {selected && (
                              <FontAwesomeIcon icon={faCheck} className="text-[11px] shrink-0" style={{ color: theme.greenText }} />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
