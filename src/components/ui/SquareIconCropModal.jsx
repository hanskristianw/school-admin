'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import Cropper from 'react-easy-crop'
import Modal from '@/components/ui/modal'
import { useTheme } from '@/lib/theme'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCropSimple,
  faExpand,
  faSpinner,
  faCheck
} from '@fortawesome/free-solid-svg-icons'

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  )
}

function detectEdgeColor(img) {
  try {
    const c = document.createElement('canvas')
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    if (!w || !h) return '#FFFFFF'
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const pts = [
      [Math.min(2, w - 1), Math.min(2, h - 1)],
      [Math.max(0, w - 3), Math.min(2, h - 1)],
      [Math.min(2, w - 1), Math.max(0, h - 3)],
      [Math.max(0, w - 3), Math.max(0, h - 3)],
    ]
    let rSum = 0, gSum = 0, bSum = 0, count = 0
    for (const [x, y] of pts) {
      const d = ctx.getImageData(x, y, 1, 1).data
      if (d[3] > 20) {
        rSum += d[0]
        gSum += d[1]
        bSum += d[2]
        count++
      }
    }
    if (count === 0) return '#FFFFFF'
    return rgbToHex(rSum / count, gSum / count, bSum / count)
  } catch {
    return '#FFFFFF'
  }
}

async function renderCroppedSquareFile(imageSrc, pixelCrop, outputSize = 512) {
  const img = await loadImageElement(imageSrc)
  const canvas = document.createElement('canvas')
  canvas.width = outputSize
  canvas.height = outputSize
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    img,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    outputSize,
    outputSize
  )
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Failed to export cropped PNG'))), 'image/png', 1)
  )
  return new File([blob], `subject-icon-${Date.now()}.png`, { type: 'image/png' })
}

async function renderExtendedSquareFile(imageSrc, { paddingPct = 8, fillColor = null, outputSize = 512 }) {
  const img = await loadImageElement(imageSrc)
  const canvas = document.createElement('canvas')
  canvas.width = outputSize
  canvas.height = outputSize
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  if (fillColor) {
    ctx.fillStyle = fillColor
    ctx.fillRect(0, 0, outputSize, outputSize)
  }

  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const padPx = (outputSize * Math.max(0, Math.min(30, paddingPct))) / 100
  const maxDim = Math.max(1, outputSize - padPx * 2)
  const scale = Math.min(maxDim / w, maxDim / h)
  const drawW = w * scale
  const drawH = h * scale
  const dx = (outputSize - drawW) / 2
  const dy = (outputSize - drawH) / 2

  ctx.drawImage(img, dx, dy, drawW, drawH)

  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Failed to export extended PNG'))), 'image/png', 1)
  )
  return new File([blob], `subject-icon-${Date.now()}.png`, { type: 'image/png' })
}

/**
 * SquareIconCropModal — Reusable 1:1 Crop & Extend/Fit image processor modal.
 */
export default function SquareIconCropModal({
  isOpen,
  onClose,
  imageSrc,
  onApply,
  title = 'Atur Ikon (1:1)',
  outputSize = 512,
}) {
  const { isDark } = useTheme()
  const borderColor = isDark ? '#27272A' : '#E5E7EB'
  const cardBg = isDark ? '#18181B' : '#FFFFFF'
  const subtleBg = isDark ? '#27272A' : '#F4F4F5'
  const textPrimary = isDark ? '#F4F4F5' : '#111827'
  const textSecondary = isDark ? '#A1A1AA' : '#6B7280'

  const [mode, setMode] = useState('crop') // 'crop' | 'extend'
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null)

  const [imgMeta, setImgMeta] = useState({ width: 0, height: 0 })
  const [paddingPct, setPaddingPct] = useState(8)
  const [bgMode, setBgMode] = useState('transparent') // 'transparent' | 'white' | 'auto' | 'custom'
  const [autoEdgeColor, setAutoEdgeColor] = useState('#FFFFFF')
  const [customColor, setCustomColor] = useState('#FFFFFF')
  const [processing, setProcessing] = useState(false)

  const extendCanvasRef = useRef(null)
  const loadedImgRef = useRef(null)

  // Inspect incoming image when opened
  useEffect(() => {
    if (!isOpen || !imageSrc) return
    let active = true
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setPaddingPct(8)
    setBgMode('transparent')
    setCroppedAreaPixels(null)

    loadImageElement(imageSrc)
      .then(img => {
        if (!active) return
        loadedImgRef.current = img
        const w = img.naturalWidth || img.width
        const h = img.naturalHeight || img.height
        setImgMeta({ width: w, height: h })
        const edge = detectEdgeColor(img)
        setAutoEdgeColor(edge)
        setCustomColor(edge)

        // Default to 'extend' when image is noticeably non-square so logos aren't clipped
        const isNonSquare = w > 0 && h > 0 && Math.abs(w - h) / Math.max(w, h) > 0.05
        setMode(isNonSquare ? 'extend' : 'crop')
      })
      .catch(err => {
        console.error('Error loading image in SquareIconCropModal:', err)
      })

    return () => {
      active = false
    }
  }, [isOpen, imageSrc])

  const resolvedFillColor =
    bgMode === 'transparent'
      ? null
      : bgMode === 'white'
      ? '#FFFFFF'
      : bgMode === 'auto'
      ? autoEdgeColor
      : customColor

  // Render live Extend / Fit 1:1 preview canvas
  useEffect(() => {
    if (!isOpen || mode !== 'extend' || !imageSrc) return
    const canvas = extendCanvasRef.current
    const img = loadedImgRef.current
    if (!canvas || !img) return

    const size = 260
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, size, size)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    if (resolvedFillColor) {
      ctx.fillStyle = resolvedFillColor
      ctx.fillRect(0, 0, size, size)
    }

    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    if (!w || !h) return
    const padPx = (size * paddingPct) / 100
    const maxDim = Math.max(1, size - padPx * 2)
    const scale = Math.min(maxDim / w, maxDim / h)
    const drawW = w * scale
    const drawH = h * scale
    ctx.drawImage(img, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH)
  }, [isOpen, mode, imageSrc, paddingPct, resolvedFillColor, imgMeta])

  const onCropComplete = useCallback((_, pixels) => {
    setCroppedAreaPixels(pixels)
  }, [])

  const handleConfirm = async () => {
    if (!imageSrc) return
    try {
      setProcessing(true)
      let outFile = null
      if (mode === 'crop') {
        if (!croppedAreaPixels) {
          setProcessing(false)
          return
        }
        outFile = await renderCroppedSquareFile(imageSrc, croppedAreaPixels, outputSize)
      } else {
        outFile = await renderExtendedSquareFile(imageSrc, {
          paddingPct,
          fillColor: resolvedFillColor,
          outputSize,
        })
      }
      onApply?.(outFile)
    } catch (err) {
      console.error('Error processing icon image:', err)
    } finally {
      setProcessing(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!processing) onClose?.()
      }}
      title={title}
      size="md"
      disableBackdropClose={true}
      containerStyle={{ background: cardBg, borderColor }}
      titleStyle={{ color: textPrimary }}
    >
      <div className="space-y-4 text-xs">
        {/* Top Mode Switcher + Resolution Badge */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex p-1 rounded-lg border"
            style={{ background: subtleBg, borderColor }}
          >
            <button
              type="button"
              onClick={() => setMode('crop')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold transition-all cursor-pointer"
              style={{
                background: mode === 'crop' ? cardBg : 'transparent',
                color: mode === 'crop' ? textPrimary : textSecondary,
                boxShadow: mode === 'crop' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              <FontAwesomeIcon icon={faCropSimple} className="text-[11px]" />
              <span>Crop (Potong 1:1)</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('extend')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold transition-all cursor-pointer"
              style={{
                background: mode === 'extend' ? cardBg : 'transparent',
                color: mode === 'extend' ? textPrimary : textSecondary,
                boxShadow: mode === 'extend' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              <FontAwesomeIcon icon={faExpand} className="text-[11px]" />
              <span>Extend / Fit (1:1)</span>
            </button>
          </div>

          {imgMeta.width > 0 && (
            <span
              className="px-2 py-1 rounded text-[11px] font-mono border"
              style={{ background: subtleBg, borderColor, color: textSecondary }}
            >
              {imgMeta.width}×{imgMeta.height} → {outputSize}×{outputSize} PNG
            </span>
          )}
        </div>

        {/* Mode 1: Interactive 1:1 Cropper */}
        {mode === 'crop' && (
          <div className="space-y-3">
            <div
              className="relative rounded-lg overflow-hidden border"
              style={{ height: 300, background: '#111827', borderColor }}
            >
              {imageSrc && (
                <Cropper
                  image={imageSrc}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  restrictPosition={true}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={onCropComplete}
                />
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-[11px] font-medium w-10" style={{ color: textSecondary }}>
                Zoom
              </span>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <span className="text-[11px] font-mono w-10 text-right" style={{ color: textPrimary }}>
                {zoom.toFixed(1)}×
              </span>
            </div>

            <p className="text-[11px] m-0" style={{ color: textSecondary }}>
              Geser gambar &amp; atur zoom untuk memotong ke kotak 1:1. Jika gambar terpotong karena tidak kotak, pindah ke tab <strong>Extend / Fit (1:1)</strong>.
            </p>
          </div>
        )}

        {/* Mode 2: Extend / Fit 1:1 without clipping */}
        {mode === 'extend' && (
          <div className="space-y-4">
            <div className="flex justify-center py-2">
              <div
                className="rounded-lg border overflow-hidden shadow-xs"
                style={{
                  width: 260,
                  height: 260,
                  borderColor,
                  backgroundImage:
                    'linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                  backgroundColor: '#f9fafb',
                }}
              >
                <canvas ref={extendCanvasRef} width={260} height={260} className="w-full h-full block" />
              </div>
            </div>

            {/* Padding Slider */}
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-medium w-16" style={{ color: textSecondary }}>
                Padding
              </span>
              <input
                type="range"
                min={0}
                max={25}
                step={1}
                value={paddingPct}
                onChange={(e) => setPaddingPct(Number(e.target.value))}
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <span className="text-[11px] font-mono w-10 text-right" style={{ color: textPrimary }}>
                {paddingPct}%
              </span>
            </div>

            {/* Background Fill Options */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium block" style={{ color: textSecondary }}>
                Warna Latar Perluasan (Extend Background)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'transparent', label: 'Transparan' },
                  { id: 'white', label: 'Putih', swatch: '#FFFFFF' },
                  { id: 'auto', label: 'Auto Tepi', swatch: autoEdgeColor },
                  { id: 'custom', label: 'Kustom', swatch: customColor },
                ].map(opt => {
                  const active = bgMode === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBgMode(opt.id)}
                      className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded border text-xs font-medium cursor-pointer transition-all"
                      style={{
                        background: active ? (isDark ? 'rgba(59,130,246,0.18)' : '#EFF6FF') : subtleBg,
                        borderColor: active ? '#2563EB' : borderColor,
                        color: textPrimary,
                      }}
                    >
                      {opt.swatch && (
                        <span
                          className="w-3.5 h-3.5 rounded-sm border shrink-0"
                          style={{ background: opt.swatch, borderColor: '#9CA3AF' }}
                        />
                      )}
                      <span>{opt.label}</span>
                    </button>
                  )
                })}
              </div>

              {bgMode === 'custom' && (
                <div className="flex items-center gap-2.5 pt-1">
                  <input
                    type="color"
                    value={customColor}
                    onChange={(e) => setCustomColor(e.target.value)}
                    className="w-8 h-7 p-0 border rounded cursor-pointer"
                    style={{ borderColor }}
                  />
                  <span className="text-[11px] font-mono uppercase" style={{ color: textSecondary }}>
                    {customColor}
                  </span>
                </div>
              )}
            </div>

            <p className="text-[11px] m-0" style={{ color: textSecondary }}>
              Seluruh gambar tetap utuh tanpa terpotong dan otomatis diperluas menjadi kotak 1:1.
            </p>
          </div>
        )}

        {/* Footer */}
        <div
          className="flex items-center justify-end gap-2 pt-3 border-t"
          style={{ borderColor }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={processing}
            className="px-4 py-1.5 rounded text-xs font-medium border cursor-pointer"
            style={{ background: subtleBg, color: textSecondary, borderColor }}
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={processing}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{
              background: isDark ? '#F4F4F5' : '#111111',
              color: isDark ? '#111111' : '#FFFFFF',
            }}
          >
            <FontAwesomeIcon icon={processing ? faSpinner : faCheck} spin={processing} className="text-[11px]" />
            <span>{processing ? 'Memproses...' : 'Terapkan Ikon'}</span>
          </button>
        </div>
      </div>
    </Modal>
  )
}
