'use client'

import { useEffect, useMemo } from 'react'
import type { StoryJSON } from '@/src/story/types'
import { smoother } from '../../ease'
import { type AspectRatio, useFilmStore } from '../../store'
import { useSceneLocal } from '../../useSceneLocal'
import { SCENES } from '../../timeline'
import { getPaperGrainDataUrl, PRINT_PALETTE } from '../../utils/paperGrain'
import { buildGearPath, solveMeshedRotation } from './gearPath'
import { mapGearsData } from './mapping'

const GEARS_SCENE = SCENES[6] // 11s duration

interface MonitorLayout {
  x: number
  y: number
  w: number
  h: number
}

interface GearsAspectLayout {
  vw: number
  vh: number
  headlineX: number
  headlineY: number
  headlineSize: number
  headlineMaxCharsPerLine: number
  statsX: number
  statsY: number
  statsSize: number
  gearACenter: [number, number]
  gearAngleAB: number
  gearAngleBC: number
  gearScale: number
  monitor: MonitorLayout
  beltY: number
  beltX: number
  beltW: number
  selectionHeadline: { x: number; y: number; w: number; h: number }
  selectionMonitor: { x: number; y: number; w: number; h: number }
}

// Center-to-center mesh distances for rA=300 (22t), rB=168 (14t), rC=115 (10t)
const DIST_AB = (300 + 168) * 0.955 // 446.94
const DIST_BC = (168 + 115) * 0.955 // 270.26

function buildLayout(aspect: AspectRatio): GearsAspectLayout {
  if (aspect === '9:16') {
    const aX = 430
    const aY = 760
    return {
      vw: 1080,
      vh: 1920,
      headlineX: 72,
      headlineY: 220,
      headlineSize: 58,
      headlineMaxCharsPerLine: 20,
      statsX: 72,
      statsY: 380,
      statsSize: 22,
      gearACenter: [aX, aY],
      gearAngleAB: -0.35,
      gearAngleBC: 0.65,
      gearScale: 0.66,
      monitor: { x: 380, y: 1120, w: 320, h: 215 },
      beltY: 1490,
      beltX: 60,
      beltW: 960,
      selectionHeadline: { x: 5.5, y: 9.2, w: 89, h: 9.5 },
      selectionMonitor: { x: 34.8, y: 58.0, w: 30.2, h: 11.6 },
    }
  }

  if (aspect === '1:1') {
    const aX = 345
    const aY = 545
    return {
      vw: 1080,
      vh: 1080,
      headlineX: 70,
      headlineY: 138,
      headlineSize: 58,
      headlineMaxCharsPerLine: 26,
      statsX: 70,
      statsY: 220,
      statsSize: 19,
      gearACenter: [aX, aY],
      gearAngleAB: -0.38,
      gearAngleBC: 0.72,
      gearScale: 0.7,
      monitor: { x: 690, y: 540, w: 315, h: 210 },
      beltY: 865,
      beltX: 65,
      beltW: 950,
      selectionHeadline: { x: 5.5, y: 8.2, w: 86, h: 8.5 },
      selectionMonitor: { x: 63.4, y: 49.5, w: 30.0, h: 20.2 },
    }
  }

  // 16:9 hero stage
  const aX = 520
  const aY = 560
  return {
    vw: 1920,
    vh: 1080,
    headlineX: 92,
    headlineY: 148,
    headlineSize: 72,
    headlineMaxCharsPerLine: 44,
    statsX: 92,
    statsY: 212,
    statsSize: 21,
    gearACenter: [aX, aY],
    gearAngleAB: -0.26,
    gearAngleBC: 0.62,
    gearScale: 0.88,
    monitor: { x: 1465, y: 470, w: 335, h: 225 },
    beltY: 890,
    beltX: 92,
    beltW: 1736,
    selectionHeadline: { x: 4.5, y: 7.4, w: 66, h: 9.8 },
    selectionMonitor: { x: 76.0, y: 43.2, w: 18.0, h: 21.5 },
  }
}

export function GearsScene2D({ story }: { story: StoryJSON }) {
  const aspect = useFilmStore(s => s.aspect)
  const localT = useSceneLocal('gears')
  const masterTime = useFilmStore(s => s.masterTime)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const setSelectionBox = useFilmStore(s => s.setSelectionBox)
  const setDebugMapping = useFilmStore(s => s.setDebugMapping)

  const mapping = useMemo(() => mapGearsData(story), [story])
  const layout = useMemo(() => buildLayout(aspect), [aspect])
  const grainUrl = useMemo(() => getPaperGrainDataUrl(), [])

  // Precompute crisp Bauhaus spur tooth paths (22t r=300, 14t r=168, 10t r=115)
  const gearPaths = useMemo(
    () => ({
      a: buildGearPath({ radius: 300, teeth: 22 }),
      b: buildGearPath({ radius: 168, teeth: 14 }),
      c: buildGearPath({ radius: 115, teeth: 10 }),
    }),
    [],
  )

  const boltsA = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI * 2) / 8
        return { cx: Math.cos(a) * 162, cy: Math.sin(a) * 162 }
      }),
    [],
  )

  useEffect(() => {
    setDebugMapping(mapping.debugText)
  }, [mapping.debugText, setDebugMapping])

  // Selection box highlights headline then monitor before 2.2s dolly zoom
  useEffect(() => {
    if (localT >= GEARS_SCENE.duration - 2.3) {
      setSelectionBox(null)
    } else if (localT >= 5.2) {
      setSelectionBox({
        label: 'Monitor 1',
        x: layout.selectionMonitor.x,
        y: layout.selectionMonitor.y,
        w: layout.selectionMonitor.w,
        h: layout.selectionMonitor.h,
        visible: true,
      })
    } else if (localT >= 0.35) {
      setSelectionBox({
        label: 'Headline',
        x: layout.selectionHeadline.x,
        y: layout.selectionHeadline.y,
        w: layout.selectionHeadline.w,
        h: layout.selectionHeadline.h,
        visible: true,
      })
    } else {
      setSelectionBox(null)
    }
    return () => setSelectionBox(null)
  }, [localT, layout, setSelectionBox])

  // Typing animation: 42 ms per char starting at t=0.25s
  const typedCount = reducedMotion
    ? mapping.headlineText.length
    : Math.max(0, Math.min(mapping.headlineText.length, Math.floor((localT - 0.25) / 0.042)))
  const visibleHeadline = mapping.headlineText.slice(0, typedCount)
  const isTyping = typedCount < mapping.headlineText.length
  const cursorVisible = isTyping || Math.floor(localT * 2) % 2 === 0

  const headlineLines = useMemo(() => {
    if (visibleHeadline.length <= layout.headlineMaxCharsPerLine) return [visibleHeadline]
    const splitAt = mapping.headlineText.indexOf('wallet ') + 7
    if (splitAt > 0 && visibleHeadline.length > splitAt) {
      return [visibleHeadline.slice(0, splitAt).trimEnd(), visibleHeadline.slice(splitAt)]
    }
    return [visibleHeadline]
  }, [visibleHeadline, mapping.headlineText, layout.headlineMaxCharsPerLine])

  // Meshed rotations
  const tMotion = reducedMotion ? 0 : masterTime
  const rotA = mapping.startPhaseA + mapping.omegaA * tMotion
  const rotB = solveMeshedRotation(rotA, 22, 14, layout.gearAngleAB)
  const rotC = solveMeshedRotation(rotB, 14, 10, layout.gearAngleBC)

  const [ax, ay] = layout.gearACenter
  const bx = ax + Math.cos(layout.gearAngleAB) * DIST_AB
  const by = ay + Math.sin(layout.gearAngleAB) * DIST_AB
  const cx = bx + Math.cos(layout.gearAngleBC) * DIST_BC
  const cy = by + Math.sin(layout.gearAngleBC) * DIST_BC

  // Motion blur angular ghost trail when |omega| > 1.0 rad/s
  const showMotionGhosts = !reducedMotion && Math.abs(mapping.omegaA) > 1.0
  const omegaB = -mapping.omegaA * (22 / 14)

  // Final 2.2s smoother dolly zoom into cream-bezel monitor (t = 8.8s .. 11.0s)
  const monCenterX = layout.monitor.x + layout.monitor.w * 0.5
  const monCenterY = layout.monitor.y + layout.monitor.h * 0.5
  const zoomP = reducedMotion
    ? 0
    : smoother((localT - (GEARS_SCENE.duration - 2.2)) / 2.2)
  const stageScale = 1 + 5.6 * zoomP

  // Conveyor belt tokens
  const beltSpacing = 96
  const beltTravel = mapping.beltSpeedPx * tMotion
  const rollerStep = 128
  const rollerCount = Math.ceil(layout.beltW / rollerStep) + 1
  const beltOffset = beltTravel % (beltSpacing * Math.max(1, mapping.beltItems.length))

  const barReveal = Math.max(0, Math.min(1, (localT - 0.8) / 1.4))

  return (
    <div
      data-testid="scene-gears-2d"
      className="absolute inset-0 overflow-hidden select-none"
      style={{ backgroundColor: PRINT_PALETTE.mint }}
    >
      <svg
        viewBox={`0 0 ${layout.vw} ${layout.vh}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        style={{
          display: 'block',
          transform: `scale(${stageScale.toFixed(4)})`,
          transformOrigin: `${((monCenterX / layout.vw) * 100).toFixed(2)}% ${((monCenterY / layout.vh) * 100).toFixed(2)}%`,
          willChange: 'transform',
        }}
      >
        <defs>
          <filter id="gears-print-filter" x="-4%" y="-4%" width="108%" height="108%">
            <feGaussianBlur stdDeviation="0.4" />
          </filter>
          <clipPath id="gears-belt-clip">
            <rect
              x={layout.beltX}
              y={layout.beltY - 64}
              width={layout.beltW}
              height={132}
              rx={16}
            />
          </clipPath>
          <clipPath id="gears-monitor-screen">
            <rect
              x={layout.monitor.x + 18}
              y={layout.monitor.y + 18}
              width={layout.monitor.w - 36}
              height={layout.monitor.h - 36}
              rx={8}
            />
          </clipPath>
        </defs>

        <rect width={layout.vw} height={layout.vh} fill={PRINT_PALETTE.mint} />

        <g filter="url(#gears-print-filter)">
          {/* Typing Unbounded headline + cobalt cursor */}
          <g>
            {headlineLines.map((line, idx) => (
              <text
                key={idx}
                x={layout.headlineX}
                y={layout.headlineY + idx * (layout.headlineSize * 1.15)}
                fill={PRINT_PALETTE.ink}
                fontFamily="var(--font-display)"
                fontWeight={300}
                fontSize={layout.headlineSize}
                letterSpacing="-0.025em"
              >
                {line}
                {idx === headlineLines.length - 1 && cursorVisible && (
                  <tspan fill={PRINT_PALETTE.stripeBlueA} fontWeight={400}>
                    |
                  </tspan>
                )}
              </text>
            ))}
          </g>

          {/* Stats strip */}
          <text
            x={layout.statsX}
            y={layout.statsY}
            fill={PRINT_PALETTE.ink}
            fontFamily="var(--font-sans)"
            fontWeight={500}
            fontSize={layout.statsSize}
            opacity={localT >= 0.9 ? 0.88 : 0}
          >
            {mapping.statsStripText}
          </text>

          {/* Meshed Spur Gears */}
          <g
            transform={`translate(${ax}, ${ay}) scale(${layout.gearScale}) translate(${-ax}, ${-ay})`}
            style={mapping.isStatic ? { filter: 'saturate(0.3)' } : undefined}
          >
            {/* Optional 3-sample angular motion blur ghosts when |omega| > 1 rad/s */}
            {showMotionGhosts &&
              [1, 2, 3].map(step => {
                const ghostRotA = rotA - Math.sign(mapping.omegaA) * step * 0.055
                const ghostRotB = rotB - Math.sign(omegaB) * step * 0.085
                const ghostOp = 0.16 - step * 0.04
                return (
                  <g key={step} opacity={ghostOp}>
                    <path
                      d={gearPaths.a}
                      fill={PRINT_PALETTE.ink}
                      transform={`translate(${ax}, ${ay}) rotate(${(ghostRotA * 180) / Math.PI})`}
                    />
                    <path
                      d={gearPaths.b}
                      fill={PRINT_PALETTE.stripeBlueA}
                      transform={`translate(${bx}, ${by}) rotate(${(ghostRotB * 180) / Math.PI})`}
                    />
                  </g>
                )
              })}

            {/* Hero Gear A: 22t r=300 #161412 + #F3EEE2 face + #F0472B half + 8 #FEC312 bolts */}
            <g transform={`translate(${ax}, ${ay}) rotate(${(rotA * 180) / Math.PI})`}>
              <path d={gearPaths.a} fill={PRINT_PALETTE.ink} />
              <circle cx={0} cy={0} r={206} fill={PRINT_PALETTE.paper} />
              <path d="M -206 0 A 206 206 0 0 1 206 0 Z" fill={PRINT_PALETTE.red} />
              {boltsA.map((b, i) => (
                <circle key={i} cx={b.cx} cy={b.cy} r={14} fill={PRINT_PALETTE.yellow} />
              ))}
              <circle cx={0} cy={0} r={42} fill={PRINT_PALETTE.ink} />
              <circle cx={0} cy={0} r={14} fill={PRINT_PALETTE.paper} />
            </g>

            {/* Gear B: 14t r=168 #3242CC blue */}
            <g transform={`translate(${bx}, ${by}) rotate(${(rotB * 180) / Math.PI})`}>
              <path d={gearPaths.b} fill={PRINT_PALETTE.stripeBlueA} />
              <circle cx={0} cy={0} r={82} fill={PRINT_PALETTE.paper} />
              <circle cx={0} cy={0} r={42} fill={PRINT_PALETTE.yellow} />
              <circle cx={0} cy={0} r={14} fill={PRINT_PALETTE.ink} />
            </g>

            {/* Gear C: 10t r=115 #FEC312 yellow + red center */}
            <g transform={`translate(${cx}, ${cy}) rotate(${(rotC * 180) / Math.PI})`}>
              <path d={gearPaths.c} fill={PRINT_PALETTE.yellow} />
              <circle cx={0} cy={0} r={42} fill={PRINT_PALETTE.red} />
              <circle cx={0} cy={0} r={12} fill={PRINT_PALETTE.ink} />
            </g>
          </g>

          {/* Cream-bezel monitor with 8px #161412 outline */}
          <g>
            <rect
              x={layout.monitor.x}
              y={layout.monitor.y}
              width={layout.monitor.w}
              height={layout.monitor.h}
              rx={18}
              fill={PRINT_PALETTE.paper}
              stroke={PRINT_PALETTE.ink}
              strokeWidth={8}
            />
            <rect
              x={layout.monitor.x + 16}
              y={layout.monitor.y + 16}
              width={layout.monitor.w - 32}
              height={layout.monitor.h - 32}
              rx={8}
              fill="#0E1014"
            />

            <g clipPath="url(#gears-monitor-screen)">
              <text
                x={layout.monitor.x + 28}
                y={layout.monitor.y + 44}
                fill={PRINT_PALETTE.paper}
                fontFamily="var(--font-mono)"
                fontSize={14}
                fontWeight={600}
              >
                {mapping.busiestUtcLabel}
              </text>
              {mapping.busiestLocalLabel && (
                <text
                  x={layout.monitor.x + 28}
                  y={layout.monitor.y + 62}
                  fill={PRINT_PALETTE.mint}
                  fontFamily="var(--font-mono)"
                  fontSize={12}
                  opacity={0.9}
                >
                  {mapping.busiestLocalLabel}
                </text>
              )}

              {/* 24-hour UTC bars */}
              {mapping.histogramNorm.map((val, hr) => {
                const plotX = layout.monitor.x + 28
                const plotBaseY = layout.monitor.y + layout.monitor.h - 46
                const maxH = 92
                const barW = 8
                const barGap = 3.5
                const bxPos = plotX + hr * (barW + barGap)
                const h = Math.max(3, val * maxH * barReveal)
                const isPeak = mapping.busiestUtcHour === hr && val > 0
                return (
                  <rect
                    key={hr}
                    x={bxPos}
                    y={plotBaseY - h}
                    width={barW}
                    height={h}
                    rx={1.5}
                    fill={isPeak ? PRINT_PALETTE.yellow : PRINT_PALETTE.mint}
                    opacity={val > 0 ? 0.96 : 0.26}
                  />
                )
              })}

              {[0, 6, 12, 18].map(tick => {
                const tickX = layout.monitor.x + 28 + tick * 11.5
                return (
                  <text
                    key={tick}
                    x={tickX}
                    y={layout.monitor.y + layout.monitor.h - 26}
                    fill={PRINT_PALETTE.paper}
                    fontFamily="var(--font-mono)"
                    fontSize={10}
                    opacity={0.68}
                  >
                    {tick}
                  </text>
                )
              })}
            </g>
          </g>

          {/* Conveyor belt + #161412 dial tokens */}
          <g style={mapping.isStatic ? { filter: 'saturate(0.3)' } : undefined}>
            <rect
              x={layout.beltX}
              y={layout.beltY}
              width={layout.beltW}
              height={46}
              rx={23}
              fill={PRINT_PALETTE.ink}
            />

            {Array.from({ length: rollerCount }, (_, i) => {
              const rx = layout.beltX + 38 + i * rollerStep
              if (rx > layout.beltX + layout.beltW - 38) return null
              const rollerRotDeg = ((beltTravel / 14) * 180) / Math.PI
              return (
                <g
                  key={i}
                  transform={`translate(${rx}, ${layout.beltY + 23}) rotate(${rollerRotDeg})`}
                >
                  <circle cx={0} cy={0} r={14} fill={PRINT_PALETTE.paper} />
                  <line x1={-8} y1={0} x2={8} y2={0} stroke={PRINT_PALETTE.ink} strokeWidth={2.5} />
                </g>
              )
            })}

            {mapping.swapsUnavailable || mapping.beltItems.length === 0 ? (
              <text
                x={layout.beltX + layout.beltW / 2}
                y={layout.beltY - 18}
                textAnchor="middle"
                fill={PRINT_PALETTE.ink}
                fontFamily="var(--font-mono)"
                fontSize={16}
                fontWeight={600}
                opacity={0.78}
              >
                {mapping.isStatic
                  ? 'Belt stopped · no transactions in 30 days'
                  : 'Swap history unavailable for this wallet.'}
              </text>
            ) : (
              <g clipPath="url(#gears-belt-clip)">
                {mapping.beltItems.map((item, idx) => {
                  const cycleW = beltSpacing * mapping.beltItems.length
                  const rawX =
                    (((idx * beltSpacing - beltOffset) % cycleW) + cycleW) % cycleW
                  const drawX = layout.beltX + rawX - 40
                  if (drawX < layout.beltX - 40 || drawX > layout.beltX + layout.beltW + 40) {
                    return null
                  }
                  const wedgeFill =
                    idx % 3 === 0
                      ? PRINT_PALETTE.yellow
                      : idx % 3 === 1
                        ? PRINT_PALETTE.red
                        : PRINT_PALETTE.stripeBlueA
                  return (
                    <g key={idx} transform={`translate(${drawX}, ${layout.beltY - 30})`}>
                      {/* #161412 dial token body + colored wedge accent */}
                      <circle
                        cx={0}
                        cy={0}
                        r={28}
                        fill={PRINT_PALETTE.ink}
                        stroke={PRINT_PALETTE.paper}
                        strokeWidth={2}
                      />
                      <path d="M 0 0 L 24 0 A 24 24 0 0 0 0 -24 Z" fill={wedgeFill} />
                      <text
                        x={0}
                        y={6}
                        textAnchor="middle"
                        fill={PRINT_PALETTE.paper}
                        fontFamily="var(--font-mono)"
                        fontWeight={600}
                        fontSize={11}
                      >
                        {item.symbol.length > 4 ? item.symbol.slice(0, 4) : item.symbol}
                      </text>
                    </g>
                  )
                })}
              </g>
            )}
          </g>
        </g>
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
