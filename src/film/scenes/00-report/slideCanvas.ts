'use client'

import type { AspectRatio } from '../../store'

export function getSlide2Dimensions(aspect: AspectRatio): { width: number; height: number } {
  if (aspect === '1:1') return { width: 1536, height: 1536 }
  if (aspect === '9:16') return { width: 1152, height: 2048 }
  return { width: 2048, height: 1152 }
}

export function resolveCssFontFamily(cssVar: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const probe = document.createElement('span')
  probe.style.fontFamily = `var(${cssVar}), ${fallback}`
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  document.body.appendChild(probe)
  const resolved = getComputedStyle(probe).fontFamily
  probe.remove()
  return resolved || fallback
}

export interface Slide2BoxNorm {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Renders the Slide 3 punchline slide ("Boring." in 330px Newsreader italic on pale #CFE0EE with
 * navy #0C2447 rules matching ref `office_b2_end`) onto canvas and returns SelectionBox coords.
 */
export function drawReportSlide2(
  canvas: HTMLCanvasElement,
  aspect: AspectRatio,
  underlineProgress: number,
  serifFamily: string,
): Slide2BoxNorm {
  void underlineProgress
  const { width, height } = getSlide2Dimensions(aspect)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) return { x: 22, y: 28, w: 56, h: 44 }

  // Ref office_b2 pale blue background #CFE0EE + navy #0C2447 rules
  ctx.fillStyle = '#CFE0EE'
  ctx.fillRect(0, 0, width, height)

  const scale = width / 1920
  const padX = Math.round(120 * scale)
  const ruleY1 = Math.round(height * 0.16)
  const ruleY2 = Math.round(height * 0.84)

  ctx.strokeStyle = '#0C2447'
  ctx.lineWidth = Math.max(2, Math.round(3 * scale))
  ctx.beginPath()
  ctx.moveTo(padX, ruleY1)
  ctx.lineTo(width - padX, ruleY1)
  ctx.moveTo(padX, ruleY2)
  ctx.lineTo(width - padX, ruleY2)
  ctx.stroke()

  const basePx = aspect === '9:16' ? 210 : aspect === '1:1' ? 250 : 330
  const fontPx = Math.round(basePx * scale)
  ctx.font = `italic 400 ${fontPx}px ${serifFamily}`
  ctx.fillStyle = '#0C2447'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'

  const word = 'Boring.'
  const cx = width * 0.5
  const cy = height * 0.5
  ctx.fillText(word, cx, cy)

  const wordW = ctx.measureText(word).width
  const boxPadX = fontPx * 0.18
  const boxPadY = fontPx * 0.22
  return {
    x: ((cx - wordW * 0.5 - boxPadX) / width) * 100,
    y: ((cy - fontPx * 0.5 - boxPadY) / height) * 100,
    w: ((wordW + boxPadX * 2) / width) * 100,
    h: ((fontPx + boxPadY * 2) / height) * 100,
  }
}

/**
 * Renders the Excel-style Slide 2 Agenda/Chart texture reused by both Slide 2 and the
 * base paper sheet in #tower so the chart physically continues across the scene transition.
 */
export function drawAgendaChartSlide(
  canvas: HTMLCanvasElement,
  curvePoints: Array<{ usd: number }>,
  sansFamily: string,
  mode: 'excel' | 'portrait' = 'excel',
): void {
  canvas.width = 1600
  canvas.height = 900
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  if (mode === 'portrait') {
    drawPortraitChart(ctx, curvePoints, sansFamily)
    return
  }

  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, 1600, 900)

  // Bottom PowerPoint corporate bar (#2F5597)
  ctx.fillStyle = '#2F5597'
  ctx.fillRect(0, 888, 1600, 12)

  // Header
  ctx.fillStyle = '#111111'
  ctx.font = `700 48px Arial, ${sansFamily}, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText('30-Day Portfolio Projection', 100, 74)

  // Excel plot area
  const px = 140
  const py = 180
  const pw = 1320
  const ph = 580

  ctx.strokeStyle = '#D9D9D9'
  ctx.lineWidth = 2
  for (let i = 0; i <= 4; i++) {
    const gy = py + (i / 4) * ph
    ctx.beginPath()
    ctx.moveTo(px, gy)
    ctx.lineTo(px + pw, gy)
    ctx.stroke()
  }

  // Axis labels (Arial 18 px on 1600w ≈ 11 px @1000)
  ctx.fillStyle = '#595959'
  ctx.font = '400 20px Arial, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText('100%', px - 18, py - 10)
  ctx.fillText('50%', px - 18, py + ph * 0.5 - 10)
  ctx.fillText('0%', px - 18, py + ph - 10)

  const pts = curvePoints.length >= 2 ? curvePoints : [{ usd: 1 }, { usd: 1 }]
  const minV = Math.min(...pts.map(p => p.usd))
  const maxV = Math.max(...pts.map(p => p.usd), minV + 1)

  ctx.strokeStyle = '#4472C4'
  ctx.lineWidth = 7
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  pts.forEach((p, i) => {
    const x = px + (i / (pts.length - 1)) * pw
    const y = py + ph - ((p.usd - minV) / (maxV - minV)) * ph * 0.85 - ph * 0.06
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.stroke()
}

/**
 * Clean white chart printed on the tower slide: hairline grid, red 30-day curve.
 * Same numbers as the Excel slide, drawn like the sunrise reference plate.
 */
function drawPortraitChart(
  ctx: CanvasRenderingContext2D,
  curvePoints: Array<{ usd: number }>,
  sansFamily: string,
): void {
  ctx.fillStyle = '#F7F4EE'
  ctx.fillRect(0, 0, 1600, 900)

  ctx.fillStyle = '#1A1C22'
  ctx.font = `500 54px ${sansFamily}, Arial, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText('30-day value', 120, 78)

  ctx.fillStyle = '#8A8175'
  ctx.font = `400 26px ${sansFamily}, Arial, sans-serif`
  ctx.fillText('Priced holdings · linear scale', 120, 148)

  const px = 150
  const py = 230
  const pw = 1280
  const ph = 520

  ctx.strokeStyle = 'rgba(26, 28, 34, 0.10)'
  ctx.lineWidth = 2
  for (let i = 0; i <= 4; i++) {
    const gy = py + (i / 4) * ph
    ctx.beginPath()
    ctx.moveTo(px, gy)
    ctx.lineTo(px + pw, gy)
    ctx.stroke()
  }

  const pts = curvePoints.length >= 2 ? curvePoints : [{ usd: 1 }, { usd: 1 }]
  const minV = Math.min(...pts.map(p => p.usd))
  const maxV = Math.max(...pts.map(p => p.usd), minV + 1)

  ctx.fillStyle = '#8A8175'
  ctx.font = '400 22px Arial, sans-serif'
  ctx.textAlign = 'right'
  const topLabel = maxV >= 1000 ? `$${Math.round(maxV).toLocaleString('en-US')}` : `$${maxV.toFixed(0)}`
  const botLabel = minV >= 1000 ? `$${Math.round(minV).toLocaleString('en-US')}` : `$${minV.toFixed(0)}`
  ctx.fillText(topLabel, px - 16, py - 8)
  ctx.fillText(botLabel, px - 16, py + ph - 8)

  ctx.strokeStyle = '#E5372A'
  ctx.lineWidth = 8
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  const coords: Array<{ x: number; y: number }> = []
  pts.forEach((p, i) => {
    const x = px + (i / (pts.length - 1)) * pw
    const y = py + ph - ((p.usd - minV) / (maxV - minV)) * ph * 0.86 - ph * 0.06
    coords.push({ x, y })
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.stroke()

  const last = coords[coords.length - 1]
  if (last) {
    ctx.fillStyle = '#E5372A'
    ctx.beginPath()
    ctx.arc(last.x, last.y, 10, 0, Math.PI * 2)
    ctx.fill()
  }
}
