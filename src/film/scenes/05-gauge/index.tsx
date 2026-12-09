'use client'

import { useEffect, useMemo } from 'react'
import type { StoryJSON } from '@/src/story/types'
import { smoother } from '../../ease'
import { useFilmStore } from '../../store'
import { useSceneLocal } from '../../useSceneLocal'
import { SCENES } from '../../timeline'
import { clamp01 } from '../../utils/color'
import { getPaperGrainDataUrl, PRINT_PALETTE } from '../../utils/paperGrain'
import { mapGaugeData } from './mapping'

const GAUGE_SCENE = SCENES[5] // 12s duration
const FAN_STRIPE_COUNT = 24

function easeBackOut(t: number, overshoot = 1.6): number {
  const c1 = overshoot
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

function easePower3Out(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const s = Math.PI + (Math.max(0, startDeg) * Math.PI) / 180
  const e = Math.PI + (Math.min(180, endDeg) * Math.PI) / 180
  const x0 = cx + r * Math.cos(s)
  const y0 = cy + r * Math.sin(s)
  const x1 = cx + r * Math.cos(e)
  const y1 = cy + r * Math.sin(e)
  const large = endDeg - startDeg > 180 ? 1 : 0
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

function describeSlice(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  if (endDeg - startDeg <= 0.1) return ''
  const s = Math.PI + (startDeg * Math.PI) / 180
  const e = Math.PI + (endDeg * Math.PI) / 180
  const x0 = cx + r * Math.cos(s)
  const y0 = cy + r * Math.sin(s)
  const x1 = cx + r * Math.cos(e)
  const y1 = cy + r * Math.sin(e)
  return `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`
}

function miniGearPath(cx: number, cy: number, r: number, teeth: number): string {
  const rRoot = r * 0.85
  const step = (Math.PI * 2) / teeth
  const pts: string[] = []
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step
    const a1 = a0 + step * 0.2
    const a2 = a0 + step * 0.45
    const a3 = a0 + step * 0.7
    pts.push(
      `${i === 0 ? 'M' : 'L'} ${(cx + rRoot * Math.cos(a0)).toFixed(1)} ${(cy + rRoot * Math.sin(a0)).toFixed(1)}`,
      `L ${(cx + r * Math.cos(a1)).toFixed(1)} ${(cy + r * Math.sin(a1)).toFixed(1)}`,
      `L ${(cx + r * Math.cos(a2)).toFixed(1)} ${(cy + r * Math.sin(a2)).toFixed(1)}`,
      `L ${(cx + rRoot * Math.cos(a3)).toFixed(1)} ${(cy + rRoot * Math.sin(a3)).toFixed(1)}`,
    )
  }
  return `${pts.join(' ')} Z`
}

export function GaugeScene2D({ story }: { story: StoryJSON }) {
  const sceneId = useFilmStore(s => s.sceneId)
  const localTime = useSceneLocal('gauge')
  const masterTime = useFilmStore(s => s.masterTime)
  const aspect = useFilmStore(s => s.aspect)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const setSelectionBox = useFilmStore(s => s.setSelectionBox)
  const setDebugMapping = useFilmStore(s => s.setDebugMapping)

  const mapped = useMemo(() => mapGaugeData(story), [story])
  const grainUrl = useMemo(() => getPaperGrainDataUrl(), [])

  useEffect(() => {
    setDebugMapping(mapped.debugText)
  }, [mapped.debugText, setDebugMapping])

  // Hand-authored Bauhaus viewBox geometry per aspect ratio
  const layout = useMemo(() => {
    if (aspect === '1:1') {
      return {
        vbW: 1080,
        vbH: 1080,
        pivotX: 520,
        pivotY: 790,
        radius: 360,
        headX: 72,
        headY: 120,
        headFs: 56,
        numberFs: 112,
        exclX: 72,
        exclTop: 320,
        exclH: 220,
        cardX: 720,
        cardY: 800,
        cardW: 300,
        cardH: 215,
      }
    }
    if (aspect === '9:16') {
      return {
        vbW: 1080,
        vbH: 1920,
        pivotX: 540,
        pivotY: 1240,
        radius: 410,
        headX: 72,
        headY: 220,
        headFs: 60,
        numberFs: 128,
        exclX: 72,
        exclTop: 520,
        exclH: 260,
        cardX: 660,
        cardY: 1470,
        cardW: 340,
        cardH: 245,
      }
    }
    // 16:9 hero stage: exact reference coordinates (900px diameter fan = r 520, card bottom-right x 1460..1880 y 700..1000)
    return {
      vbW: 1920,
      vbH: 1080,
      pivotX: 900,
      pivotY: 890,
      radius: 520,
      headX: 92,
      headY: 146,
      headFs: 80,
      numberFs: 150,
      exclX: 112,
      exclTop: 430,
      exclH: 310,
      cardX: 1460,
      cardY: 700,
      cardW: 420,
      cardH: 300,
    }
  }, [aspect])

  // Animation timings mapped cleanly across GAUGE_SCENE.duration (12.0s)
  const headSlideP = reducedMotion ? 1 : easePower3Out(clamp01((localTime - 0.15) / 0.85))
  const arcAP = reducedMotion ? 1 : easePower3Out(clamp01((localTime - 0.5) / 1.85))
  const arcBP = reducedMotion ? 1 : easePower3Out(clamp01((localTime - 1.35) / 1.5))

  const targetDegA = Math.max(12, Math.min(179.9, (mapped.countPctRaw / 100) * 180))
  const sweepA = mapped.variant === 'empty' ? 0 : targetDegA * arcAP
  const targetDegB = Math.max(4, Math.min(179.9, (mapped.valuePctRaw / 100) * 180))
  const sweepB = mapped.variant === 'empty' ? 0 : targetDegB * arcBP

  // 2.2s smoother dolly zoom into the bottom-right #gears preview card (t = 9.8s..12.0s)
  const zoomP = reducedMotion
    ? 0
    : smoother((localTime - (GAUGE_SCENE.duration - 2.2)) / 2.2)
  const svgScale = 1 + 4.8 * zoomP
  const cardCxPct = ((layout.cardX + layout.cardW * 0.5) / layout.vbW) * 100
  const cardCyPct = ((layout.cardY + layout.cardH * 0.5) / layout.vbH) * 100
  const zoomOrigin = `${cardCxPct.toFixed(2)}% ${cardCyPct.toFixed(2)}%`

  // Fan 24 alternating stripe wedges inside [0 .. sweepA]
  const stripes = useMemo(() => {
    const out: Array<{ d: string; fill: string }> = []
    if (sweepA <= 0.5) return out
    const step = 180 / FAN_STRIPE_COUNT
    for (let i = 0; i < FAN_STRIPE_COUNT; i++) {
      const s = i * step
      const e = Math.min(sweepA, (i + 1) * step)
      if (e <= s + 0.1) break
      const d = describeSlice(layout.pivotX, layout.pivotY, layout.radius, s, e)
      if (d) {
        out.push({
          d,
          fill: i % 2 === 0 ? PRINT_PALETTE.stripeBlueA : PRINT_PALETTE.stripeBlueB,
        })
      }
    }
    return out
  }, [layout.pivotX, layout.pivotY, layout.radius, sweepA])

  // Tick marks along outer blue dashed guide arc
  const outerGuideTicks = useMemo(() => {
    const ticks: Array<{ x0: number; y0: number; x1: number; y1: number }> = []
    const rGuide = layout.radius + 44
    for (let i = 0; i <= 12; i++) {
      const ang = Math.PI + (i / 12) * Math.PI
      ticks.push({
        x0: layout.pivotX + (rGuide - 10) * Math.cos(ang),
        y0: layout.pivotY + (rGuide - 10) * Math.sin(ang),
        x1: layout.pivotX + (rGuide + 10) * Math.cos(ang),
        y1: layout.pivotY + (rGuide + 10) * Math.sin(ang),
      })
    }
    return ticks
  }, [layout.pivotX, layout.pivotY, layout.radius])

  const exclEnter = reducedMotion ? 1 : easeBackOut(clamp01((localTime - 0.8) / 0.7), 1.4)
  const cardEnter = reducedMotion ? 1 : easeBackOut(clamp01((localTime - 4.2) / 0.8), 1.4)

  // Live animated gears inside the #gears preview card
  const miniRotA = ((masterTime * mapped.omegaA * 180) / Math.PI) % 360
  const miniRotB = ((-masterTime * mapped.omegaA * (22 / 14) * 180) / Math.PI) % 360

  // Selection box highlights the bottom-right #gears preview card cleanly (5.4s..9.6s) without covering "92%"
  useEffect(() => {
    if (sceneId !== 'gauge') return
    if (localTime >= 5.4 && localTime < 9.6) {
      setSelectionBox({
        x: (layout.cardX / layout.vbW) * 100 - 0.6,
        y: (layout.cardY / layout.vbH) * 100 - 0.8,
        w: (layout.cardW / layout.vbW) * 100 + 1.2,
        h: (layout.cardH / layout.vbH) * 100 + 1.6,
        label: '',
        showLabel: false,
        fill: false,
        thickness: 2.2,
        visible: true,
      })
    } else {
      setSelectionBox(null)
    }
    return () => setSelectionBox(null)
  }, [sceneId, localTime, layout, setSelectionBox])

  const hubR = Math.round(layout.radius * (110 / 520))

  return (
    <div
      data-testid="scene-gauge-2d"
      className="absolute inset-0 overflow-hidden select-none"
      style={{ backgroundColor: PRINT_PALETTE.salmon }}
    >
      <svg
        viewBox={`0 0 ${layout.vbW} ${layout.vbH}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full"
        style={{
          transformOrigin: zoomOrigin,
          transform: `scale(${svgScale.toFixed(4)})`,
          willChange: 'transform',
        }}
      >
        <defs>
          <filter id="gauge-print-filter" x="-4%" y="-4%" width="108%" height="108%">
            <feGaussianBlur stdDeviation="0.4" />
          </filter>
          <filter id="gauge-card-shadow" x="-15%" y="-15%" width="130%" height="140%">
            <feDropShadow dx="0" dy="14" stdDeviation="15" floodColor={PRINT_PALETTE.ink} floodOpacity="0.25" />
          </filter>
        </defs>

        <rect width={layout.vbW} height={layout.vbH} fill={PRINT_PALETTE.salmon} />

        {/* Main Bauhaus artwork with subtle print blur */}
        <g filter="url(#gauge-print-filter)">
          {/* Top-left Unbounded 300 blue headline */}
          <g
            transform={`translate(${layout.headX}, ${layout.headY + (1 - headSlideP) * 28})`}
            opacity={headSlideP}
          >
            <text
              x={0}
              y={0}
              fill={PRINT_PALETTE.headlineBlue}
              fontFamily="var(--font-display)"
              fontWeight={300}
              fontSize={layout.headFs}
              letterSpacing="-0.025em"
            >
              {mapped.variant === 'empty'
                ? 'Zero long-tail.'
                : `${mapped.countPctDisplay} of assets`}
            </text>
            {mapped.variant !== 'empty' && (
              <text
                x={0}
                y={layout.headFs * 1.15}
                fill={PRINT_PALETTE.headlineBlue}
                fontFamily="var(--font-display)"
                fontWeight={300}
                fontSize={layout.headFs}
                letterSpacing="-0.025em"
              >
                {`hold ${mapped.valuePctDisplay}.`}
              </text>
            )}
            <text
              x={0}
              y={layout.headFs * (mapped.variant === 'empty' ? 0.95 : 2.1)}
              fill={PRINT_PALETTE.headlineBlue}
              fontFamily="var(--font-sans)"
              fontWeight={500}
              fontSize={Math.round(layout.headFs * 0.28)}
              opacity={0.78}
            >
              {`Long-tail concentration · ${mapped.firstActivityLabel} · ${mapped.todayLabel}`}
            </text>
          </g>

          {/* Left bold red exclamation mark bar */}
          <g
            transform={`translate(${layout.exclX}, ${layout.exclTop}) scale(${exclEnter})`}
            opacity={exclEnter > 0.02 ? 1 : 0}
          >
            <rect
              x={0}
              y={0}
              width={42}
              height={layout.exclH}
              rx={21}
              fill={PRINT_PALETTE.red}
            />
            <circle cx={21} cy={layout.exclH + 54} r={22} fill={PRINT_PALETTE.red} />
          </g>

          {/* Dashed outer guide arc (14 / 10 dash pattern) */}
          <path
            d={describeArc(layout.pivotX, layout.pivotY, layout.radius + 44, 0, 180)}
            fill="none"
            stroke={PRINT_PALETTE.stripeBlueA}
            strokeWidth={5}
            strokeDasharray="14 10"
            opacity={0.85}
          />
          {outerGuideTicks.map((tk, i) => (
            <line
              key={i}
              x1={tk.x0}
              y1={tk.y0}
              x2={tk.x1}
              y2={tk.y1}
              stroke={PRINT_PALETTE.stripeBlueA}
              strokeWidth={3.5}
              opacity={0.75}
            />
          ))}

          {/* Empty subtle track across full semicircle */}
          <path
            d={describeSlice(layout.pivotX, layout.pivotY, layout.radius, 0, 180)}
            fill={PRINT_PALETTE.paper}
            opacity={0.28}
          />

          {/* 24-stripe alternating cobalt/indigo Bauhaus fan */}
          {stripes.map((s, idx) => (
            <path key={idx} d={s.d} fill={s.fill} />
          ))}

          {/* Value inner red sweep highlight */}
          {sweepB > 0.5 && (
            <path
              d={describeSlice(layout.pivotX, layout.pivotY, layout.radius * 0.34, 0, sweepB)}
              fill={PRINT_PALETTE.yellow}
              opacity={0.92}
            />
          )}

          {/* 14px yellow outer rim over active sweep */}
          {sweepA > 0.5 && (
            <path
              d={describeArc(layout.pivotX, layout.pivotY, layout.radius - 7, 0, sweepA)}
              fill="none"
              stroke={PRINT_PALETTE.yellow}
              strokeWidth={14}
              strokeLinecap="butt"
            />
          )}

          {/* Red pivot hub r=110 with cream paper quarter-cutout */}
          <g transform={`translate(${layout.pivotX}, ${layout.pivotY})`}>
            <circle cx={0} cy={0} r={hubR} fill={PRINT_PALETTE.red} />
            <path
              d={`M 0 0 L ${hubR} 0 A ${hubR} ${hubR} 0 0 0 0 ${-hubR} Z`}
              fill={PRINT_PALETTE.paper}
            />
            <circle cx={0} cy={0} r={Math.round(hubR * 0.24)} fill={PRINT_PALETTE.ink} />
          </g>

          {/* Huge Unbounded 800 150px paper cream percentage readout */}
          <text
            x={layout.pivotX}
            y={layout.pivotY - layout.radius * 0.44}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={PRINT_PALETTE.paper}
            fontFamily="var(--font-display)"
            fontWeight={800}
            fontSize={layout.numberFs}
            letterSpacing="-0.03em"
            opacity={clamp01((localTime - 0.9) / 0.6)}
          >
            {mapped.variant === 'empty' ? '0%' : mapped.countPctDisplay}
          </text>
        </g>

        {/* Bottom-right framed #gears preview card stack with live meshed gears */}
        {cardEnter > 0.02 && (
          <g
            transform={`translate(${layout.cardX + layout.cardW * 0.5}, ${layout.cardY + layout.cardH * 0.5}) scale(${cardEnter}) translate(${-(layout.cardX + layout.cardW * 0.5)}, ${-(layout.cardY + layout.cardH * 0.5)})`}
          >
            {/* 4 fanned Bauhaus backing cards fanning up-right behind the mint #gears card */}
            {[
              { fill: '#F0472B', deg: -22 },
              { fill: '#FEC312', deg: -15 },
              { fill: '#2896F0', deg: -8 },
              { fill: '#F3EEE2', deg: -3 },
            ].map((fc, idx) => (
              <rect
                key={idx}
                x={layout.cardX}
                y={layout.cardY}
                width={layout.cardW}
                height={layout.cardH}
                rx={16}
                fill={fc.fill}
                transform={`rotate(${fc.deg} ${layout.cardX + 12} ${layout.cardY + layout.cardH - 12})`}
                opacity={0.96}
              />
            ))}

            {/* Main #gears preview card */}
            <g filter="url(#gauge-card-shadow)">
              <rect
                x={layout.cardX}
                y={layout.cardY}
                width={layout.cardW}
                height={layout.cardH}
                rx={16}
                fill={PRINT_PALETTE.mint}
                stroke={PRINT_PALETTE.ink}
                strokeWidth={5}
              />
              <g transform={`translate(${layout.cardX + layout.cardW * 0.36}, ${layout.cardY + layout.cardH * 0.55}) rotate(${miniRotA})`}>
                <path d={miniGearPath(0, 0, layout.cardH * 0.31, 16)} fill={PRINT_PALETTE.ink} />
                <circle cx={0} cy={0} r={layout.cardH * 0.14} fill={PRINT_PALETTE.red} />
              </g>
              <g transform={`translate(${layout.cardX + layout.cardW * 0.67}, ${layout.cardY + layout.cardH * 0.42}) rotate(${miniRotB})`}>
                <path d={miniGearPath(0, 0, layout.cardH * 0.21, 11)} fill={PRINT_PALETTE.stripeBlueA} />
                <circle cx={0} cy={0} r={layout.cardH * 0.08} fill={PRINT_PALETTE.yellow} />
              </g>
              <text
                x={layout.cardX + 24}
                y={layout.cardY + 38}
                fill={PRINT_PALETTE.ink}
                fontFamily="var(--font-mono)"
                fontWeight={600}
                fontSize={16}
              >
                NEXT · MACHINE
              </text>
            </g>
          </g>
        )}
      </svg>

      {/* Multiplied paper grain stock overlay */}
      {grainUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `url(${grainUrl})`,
            backgroundRepeat: 'repeat',
            backgroundSize: '512px 512px',
            mixBlendMode: 'multiply',
            opacity: 0.15,
          }}
        />
      )}
    </div>
  )
}
