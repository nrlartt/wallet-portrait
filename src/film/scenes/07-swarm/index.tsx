'use client'

import { useEffect, useMemo } from 'react'
import type { StoryJSON } from '@/src/story/types'
import { smoother } from '../../ease'
import { type AspectRatio, useFilmStore } from '../../store'
import { SCENES } from '../../timeline'
import { getPaperGrainDataUrl, PRINT_PALETTE } from '../../utils/paperGrain'
import { solveThreeSegmentArm } from './ikArm'
import { mapSwarmData } from './mapping'

const SWARM_SCENE = SCENES[7] // 10s duration

interface SwarmAspectLayout {
  vw: number
  vh: number
  cx: number
  cy: number
  cardSize: number
  redArmBase: { x: number; y: number }
  yellowArmBase: { x: number; y: number }
}

function buildSwarmLayout(aspect: AspectRatio): SwarmAspectLayout {
  if (aspect === '9:16') {
    return {
      vw: 1080,
      vh: 1920,
      cx: 540,
      cy: 910,
      cardSize: 230,
      redArmBase: { x: 80, y: 1500 },
      yellowArmBase: { x: 1000, y: 240 },
    }
  }
  if (aspect === '1:1') {
    return {
      vw: 1080,
      vh: 1080,
      cx: 540,
      cy: 525,
      cardSize: 240,
      redArmBase: { x: 65, y: 880 },
      yellowArmBase: { x: 1015, y: 85 },
    }
  }
  return {
    vw: 1920,
    vh: 1080,
    cx: 960,
    cy: 525,
    cardSize: 260,
    redArmBase: { x: 96, y: 855 },
    yellowArmBase: { x: 1790, y: 74 },
  }
}

function renderArcSegment(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const s = (startDeg * Math.PI) / 180
  const e = (endDeg * Math.PI) / 180
  const x1 = cx + Math.cos(s) * r
  const y1 = cy + Math.sin(s) * r
  const x2 = cx + Math.cos(e) * r
  const y2 = cy + Math.sin(e) * r
  const diff = (((endDeg - startDeg) % 360) + 360) % 360
  const largeArc = diff > 180 ? 1 : 0
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`
}

function renderSignatureGlyph(
  cellValue: number,
  col: number,
  row: number,
  cellSize: number,
  palette: string[],
) {
  const glyph = (cellValue >> 4) & 7
  if (glyph === 0) return null
  const rot = ((cellValue >> 2) & 3) * 90
  const color = palette[cellValue & 3] ?? PRINT_PALETTE.ink

  const x = col * cellSize
  const y = row * cellSize
  const cx = x + cellSize * 0.5
  const cy = y + cellSize * 0.5
  const s = cellSize * 0.82
  const hs = s * 0.5

  let shape: React.ReactNode = null
  if (glyph === 1) {
    shape = (
      <path
        d={`M ${-hs} ${-hs} L ${hs} ${-hs} A ${s} ${s} 0 0 1 ${-hs} ${hs} Z`}
        fill={color}
      />
    )
  } else if (glyph === 2) {
    shape = <path d={`M ${-hs} 0 A ${hs} ${hs} 0 0 1 ${hs} 0 Z`} fill={color} />
  } else if (glyph === 3) {
    shape = <circle cx={0} cy={0} r={hs * 0.88} fill={color} />
  } else if (glyph === 4) {
    shape = <rect x={-hs * 0.86} y={-hs * 0.86} width={s * 0.86} height={s * 0.86} fill={color} />
  } else {
    shape = (
      <polygon
        points={`0,${(-hs * 0.9).toFixed(1)} ${(hs * 0.9).toFixed(1)},${(hs * 0.9).toFixed(1)} ${(-hs * 0.9).toFixed(1)},${(hs * 0.9).toFixed(1)}`}
        fill={color}
      />
    )
  }

  return (
    <g key={`${row}-${col}`} transform={`translate(${cx.toFixed(2)}, ${cy.toFixed(2)}) rotate(${rot})`}>
      {shape}
    </g>
  )
}

function backOut(t: number, overshoot = 1.4): number {
  const u = Math.max(0, Math.min(1, t))
  const c3 = overshoot + 1
  return 1 + c3 * Math.pow(u - 1, 3) + overshoot * Math.pow(u - 1, 2)
}

function expoOut(t: number): number {
  const u = Math.max(0, Math.min(1, t))
  return u === 1 ? 1 : 1 - Math.pow(2, -10 * u)
}

function sineInOut(t: number): number {
  const u = Math.max(0, Math.min(1, t))
  return -(Math.cos(Math.PI * u) - 1) / 2
}

const TILE_PALETTE = [
  PRINT_PALETTE.stripeBlueA,
  PRINT_PALETTE.yellow,
  PRINT_PALETTE.red,
  PRINT_PALETTE.ink,
  PRINT_PALETTE.mint,
]

export function SwarmScene2D({ story }: { story: StoryJSON }) {
  const aspect = useFilmStore(s => s.aspect)
  const localT = useFilmStore(s => s.sceneLocalTime)
  const masterTime = useFilmStore(s => s.masterTime)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const setSelectionBox = useFilmStore(s => s.setSelectionBox)
  const setDebugMapping = useFilmStore(s => s.setDebugMapping)

  const layout = useMemo(() => buildSwarmLayout(aspect), [aspect])
  const mapping = useMemo(
    () => mapSwarmData(story, aspect, layout.cx, layout.cy),
    [story, aspect, layout.cx, layout.cy],
  )
  const grainUrl = useMemo(() => getPaperGrainDataUrl(), [])

  // Deterministic dense Bauhaus outer pattern tile field framing the central rings & 260x260 card
  const bauhausTiles = useMemo(() => {
    const step = 120
    const cols = Math.ceil(layout.vw / step)
    const rows = Math.ceil(layout.vh / step)
    const out: Array<{
      x: number
      y: number
      kind: number
      rot: number
      color: string
    }> = []
    const seed = story.seed || 7
    const clearRadius = layout.cardSize * 1.42

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tx = c * step + step * 0.5
        const ty = r * step + step * 0.5
        const dist = Math.hypot(tx - layout.cx, ty - layout.cy)
        if (dist < clearRadius) continue
        const h = Math.abs(Math.sin((r * 31 + c * 17 + seed) * 0.71))
        out.push({
          x: tx,
          y: ty,
          kind: (r + c + Math.floor(h * 10)) % 4,
          rot: ((r * 3 + c) % 4) * 90,
          color: TILE_PALETTE[(r * 5 + c + Math.floor(h * 7)) % TILE_PALETTE.length],
        })
      }
    }
    return out
  }, [layout.vw, layout.vh, layout.cx, layout.cy, layout.cardSize, story.seed])

  useEffect(() => {
    setDebugMapping(mapping.debugText)
  }, [mapping.debugText, setDebugMapping])

  // SelectionBox around 260x260 centre card across 2.5s..7.7s
  useEffect(() => {
    if (localT >= 2.5 && localT < SWARM_SCENE.duration - 2.3) {
      const wPct = ((layout.cardSize + 18) / layout.vw) * 100
      const hPct = ((layout.cardSize + 18) / layout.vh) * 100
      setSelectionBox({
        label: 'Signature 1',
        x: (layout.cx / layout.vw) * 100 - wPct * 0.5,
        y: (layout.cy / layout.vh) * 100 - hPct * 0.5,
        w: wPct,
        h: hPct,
        visible: true,
      })
    } else {
      setSelectionBox(null)
    }
    return () => setSelectionBox(null)
  }, [localT, layout, setSelectionBox])

  const cardEnterP = reducedMotion ? 1 : Math.max(0, Math.min(1, (localT - 1.5) / 0.85))
  const cardFlipDeg = cardEnterP <= 0 ? 90 : (1 - backOut(cardEnterP, 1.4)) * 90
  const cardScaleX = Math.max(0.001, Math.cos((cardFlipDeg * Math.PI) / 180))

  // Transition over final 2.2s of 10s duration (7.8s..10.0s): smoother zoom & fade into #signature #0B0D0E
  const exitP = reducedMotion
    ? 0
    : smoother((localT - (SWARM_SCENE.duration - 2.2)) / 2.2)
  const exitCardScale = 1 + exitP * 1.15
  const exitCardLiftY = -exitP * 40
  const fadeDarkAlpha = reducedMotion
    ? 0
    : smoother((localT - (SWARM_SCENE.duration - 1.1)) / 1.05)

  const tMotion = reducedMotion ? 0 : masterTime
  const segIndex = Math.floor(localT / 2.2)
  const segT = sineInOut((localT % 2.2) / 2.2)

  const anchorA0 = mapping.labels[0]
    ? { x: mapping.labels[0].anchorX, y: mapping.labels[0].anchorY }
    : { x: layout.cx - 210, y: layout.cy + 80 }
  const anchorA1 = mapping.labels[2]
    ? { x: mapping.labels[2].anchorX, y: mapping.labels[2].anchorY }
    : { x: layout.cx - 170, y: layout.cy - 110 }

  const anchorB0 = mapping.labels[1]
    ? { x: mapping.labels[1].anchorX, y: mapping.labels[1].anchorY }
    : { x: layout.cx + 210, y: layout.cy - 90 }
  const anchorB1 = mapping.labels[3]
    ? { x: mapping.labels[3].anchorX, y: mapping.labels[3].anchorY }
    : { x: layout.cx + 180, y: layout.cy + 100 }

  const redStart = segIndex % 2 === 0 ? anchorA0 : anchorA1
  const redEnd = segIndex % 2 === 0 ? anchorA1 : anchorA0
  const redTarget = {
    x: redStart.x + (redEnd.x - redStart.x) * segT,
    y: redStart.y + (redEnd.y - redStart.y) * segT,
  }

  const yellowStart = segIndex % 2 === 0 ? anchorB0 : anchorB1
  const yellowEnd = segIndex % 2 === 0 ? anchorB1 : anchorB0
  const yellowTarget = {
    x: yellowStart.x + (yellowEnd.x - yellowStart.x) * segT,
    y: yellowStart.y + (yellowEnd.y - yellowStart.y) * segT,
  }

  const redArm = solveThreeSegmentArm(layout.redArmBase, redTarget, -1)
  const yellowArm = solveThreeSegmentArm(layout.yellowArmBase, yellowTarget, 1)

  const gridPad = 16
  const cellSize = (layout.cardSize - gridPad * 2) / mapping.cols

  return (
    <div
      data-testid="scene-swarm-2d"
      className="absolute inset-0 overflow-hidden select-none"
      style={{ backgroundColor: PRINT_PALETTE.paper }}
    >
      <svg
        viewBox={`0 0 ${layout.vw} ${layout.vh}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        style={{ display: 'block' }}
      >
        <defs>
          <filter id="swarm-print-filter" x="-4%" y="-4%" width="108%" height="108%">
            <feGaussianBlur stdDeviation="0.35" />
          </filter>
          <filter id="swarm-card-shadow" x="-18%" y="-18%" width="136%" height="145%">
            <feDropShadow dx="0" dy="16" stdDeviation="16" floodColor={PRINT_PALETTE.ink} floodOpacity="0.24" />
          </filter>
        </defs>

        <rect width={layout.vw} height={layout.vh} fill={PRINT_PALETTE.paper} />

        {/* Peripheral dense geometric Bauhaus tile field framing the central rings */}
        <g aria-hidden="true" opacity={0.18}>
          {bauhausTiles.map((tile, idx) => (
            <g key={idx} transform={`translate(${tile.x}, ${tile.y}) rotate(${tile.rot})`}>
              {tile.kind === 0 && <circle cx={0} cy={0} r={34} fill={tile.color} />}
              {tile.kind === 1 && <path d="M -36 -36 L 36 -36 A 72 72 0 0 1 -36 36 Z" fill={tile.color} />}
              {tile.kind === 2 && <rect x={-28} y={-28} width={56} height={56} fill={tile.color} />}
              {tile.kind === 3 && <polygon points="0,-34 34,30 -34,30" fill={tile.color} />}
            </g>
          ))}
        </g>

        <g filter="url(#swarm-print-filter)">
          {mapping.variant === 'empty' && (
            <circle
              cx={layout.cx}
              cy={layout.cy}
              r={255}
              fill="none"
              stroke={PRINT_PALETTE.ink}
              strokeWidth={3}
              strokeDasharray="10 10"
              opacity={0.45}
            />
          )}

          {/* Concentric notched rings */}
          {mapping.rings.map(ring => {
            const delay = ring.drawOrderIndex * 0.07 + 0.15
            const p = reducedMotion ? 1 : expoOut((localT - delay) / 0.9)
            if (p <= 0.001) return null

            const rotDeg = ((ring.startAngleRad + ring.speedRadPerSec * tMotion) * 180) / Math.PI
            const [n1, n2Raw] = ring.notchAnglesDeg
            const n2 = n2Raw <= n1 ? n2Raw + 360 : n2Raw
            const gapHalf = 4
            const seg1 = renderArcSegment(layout.cx, layout.cy, ring.radius, n1 + gapHalf, n2 - gapHalf)
            const seg2 = renderArcSegment(
              layout.cx,
              layout.cy,
              ring.radius,
              n2 + gapHalf,
              n1 + 360 - gapHalf,
            )

            const span1Deg = Math.max(10, n2 - n1 - 8)
            const span2Deg = Math.max(10, 360 - (n2 - n1) - 8)
            const len1 = (ring.radius * span1Deg * Math.PI) / 180
            const len2 = (ring.radius * span2Deg * Math.PI) / 180

            return (
              <g key={ring.id} transform={`rotate(${rotDeg.toFixed(2)} ${layout.cx} ${layout.cy})`}>
                {ring.hasOutline && (
                  <>
                    <path
                      d={seg1}
                      fill="none"
                      stroke={PRINT_PALETTE.ink}
                      strokeWidth={ring.thickness + 3}
                      strokeDasharray={len1}
                      strokeDashoffset={len1 * (1 - p)}
                    />
                    <path
                      d={seg2}
                      fill="none"
                      stroke={PRINT_PALETTE.ink}
                      strokeWidth={ring.thickness + 3}
                      strokeDasharray={len2}
                      strokeDashoffset={len2 * (1 - p)}
                    />
                  </>
                )}
                <path
                  d={seg1}
                  fill="none"
                  stroke={ring.fill}
                  strokeWidth={ring.thickness}
                  strokeDasharray={len1}
                  strokeDashoffset={len1 * (1 - p)}
                />
                <path
                  d={seg2}
                  fill="none"
                  stroke={ring.fill}
                  strokeWidth={ring.thickness}
                  strokeDasharray={len2}
                  strokeDashoffset={len2 * (1 - p)}
                />
              </g>
            )
          })}

          {/* Crisp leader callouts */}
          {localT >= 0.7 &&
            mapping.labels.map(lbl => (
              <g key={lbl.id} opacity={Math.min(1, (localT - 0.7) / 0.5)}>
                <polyline
                  points={`${lbl.anchorX.toFixed(1)},${lbl.anchorY.toFixed(1)} ${lbl.elbowX.toFixed(1)},${lbl.elbowY.toFixed(1)} ${lbl.labelX.toFixed(1)},${lbl.labelY.toFixed(1)}`}
                  fill="none"
                  stroke={PRINT_PALETTE.ink}
                  strokeWidth={1.5}
                />
                <circle cx={lbl.anchorX} cy={lbl.anchorY} r={3.5} fill={PRINT_PALETTE.ink} />
                <text
                  x={lbl.side === 'left' ? lbl.labelX - 8 : lbl.labelX + 8}
                  y={lbl.labelY + 4}
                  textAnchor={lbl.side === 'left' ? 'end' : 'start'}
                  fill={PRINT_PALETTE.ink}
                  fontFamily="var(--font-mono)"
                  fontSize={14}
                  fontWeight={600}
                >
                  {`${lbl.symbol.length > 14 ? `${lbl.symbol.slice(0, 12)}…` : lbl.symbol} ${lbl.shareLabel}`}
                </text>
              </g>
            ))}

          {/* Two mechanical 3-segment IK arms */}
          {[
            { pose: redArm, color: PRINT_PALETTE.red },
            { pose: yellowArm, color: PRINT_PALETTE.yellow },
          ].map(({ pose, color }, idx) => {
            const deg = (pose.gripperAngleRad * 180) / Math.PI
            return (
              <g key={idx}>
                <line
                  x1={pose.base.x}
                  y1={pose.base.y}
                  x2={pose.elbow.x}
                  y2={pose.elbow.y}
                  stroke={color}
                  strokeWidth={22}
                  strokeLinecap="round"
                />
                <line
                  x1={pose.elbow.x}
                  y1={pose.elbow.y}
                  x2={pose.wrist.x}
                  y2={pose.wrist.y}
                  stroke={color}
                  strokeWidth={22}
                  strokeLinecap="round"
                />
                <line
                  x1={pose.wrist.x}
                  y1={pose.wrist.y}
                  x2={pose.tip.x}
                  y2={pose.tip.y}
                  stroke={color}
                  strokeWidth={22}
                  strokeLinecap="round"
                />
                <circle cx={pose.base.x} cy={pose.base.y} r={14} fill={PRINT_PALETTE.ink} />
                <circle cx={pose.elbow.x} cy={pose.elbow.y} r={14} fill={PRINT_PALETTE.ink} />
                <circle cx={pose.wrist.x} cy={pose.wrist.y} r={14} fill={PRINT_PALETTE.ink} />
                <g
                  transform={`translate(${pose.tip.x.toFixed(1)}, ${pose.tip.y.toFixed(1)}) rotate(${deg.toFixed(1)})`}
                >
                  <path
                    d="M 0 -10 L 18 -14 L 26 -6 M 0 10 L 18 14 L 26 6"
                    fill="none"
                    stroke={PRINT_PALETTE.ink}
                    strokeWidth={6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              </g>
            )
          })}

          {/* 260x260 Centre Signature Card with drop-shadow */}
          {cardEnterP > 0.01 && (
            <g
              filter="url(#swarm-card-shadow)"
              transform={`translate(${layout.cx}, ${layout.cy + exitCardLiftY}) scale(${(cardScaleX * exitCardScale).toFixed(4)}, ${exitCardScale.toFixed(4)})`}
            >
              <rect
                x={-layout.cardSize * 0.5}
                y={-layout.cardSize * 0.5}
                width={layout.cardSize}
                height={layout.cardSize}
                rx={12}
                fill={PRINT_PALETTE.paper}
                stroke={PRINT_PALETTE.ink}
                strokeWidth={2.5}
              />
              <g
                transform={`translate(${-layout.cardSize * 0.5 + gridPad}, ${-layout.cardSize * 0.5 + gridPad})`}
              >
                {mapping.patternCells.map((cell, idx) => {
                  const row = Math.floor(idx / mapping.cols)
                  const col = idx % mapping.cols
                  return renderSignatureGlyph(cell, col, row, cellSize, TILE_PALETTE)
                })}
              </g>
              <rect
                x={-115}
                y={layout.cardSize * 0.5 + 16}
                width={230}
                height={22}
                rx={4}
                fill={PRINT_PALETTE.paper}
                opacity={0.95}
              />
              <text
                x={0}
                y={layout.cardSize * 0.5 + 31}
                textAnchor="middle"
                fill={PRINT_PALETTE.ink}
                fontFamily="var(--font-mono)"
                fontSize={12}
                fontWeight={600}
              >
                {mapping.cardCaption}
              </text>
              {mapping.singleRingCaption && (
                <text
                  x={0}
                  y={layout.cardSize * 0.5 + 50}
                  textAnchor="middle"
                  fill={PRINT_PALETTE.ink}
                  fontFamily="var(--font-sans)"
                  fontSize={16}
                  fontWeight={600}
                >
                  {mapping.singleRingCaption}
                </text>
              )}
            </g>
          )}
        </g>

        {/* Crossfade into #signature obsidian #0B0D0E stage */}
        {fadeDarkAlpha > 0 && (
          <rect
            x={0}
            y={0}
            width={layout.vw}
            height={layout.vh}
            fill="#0B0D0E"
            opacity={fadeDarkAlpha}
          />
        )}
      </svg>

      {grainUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `url(${grainUrl})`,
            backgroundRepeat: 'repeat',
            backgroundSize: '512px 512px',
            mixBlendMode: 'multiply',
            opacity: 0.14,
          }}
        />
      )}
    </div>
  )
}
