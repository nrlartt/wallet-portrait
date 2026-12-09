'use client'

import { useEffect, useMemo, useState } from 'react'
import { COLORS } from '@/src/config/constants'
import type { StoryJSON } from '@/src/story/types'
import { k, out3 } from '../../ease'
import { useFilmStore } from '../../store'
import { useSceneLocal } from '../../useSceneLocal'
import { oceanHudLatest, subscribeOceanHud, type OceanHudSnapshot } from '../OceanWorld'
import { mapSurfaceData } from './mapping'

function clipLabel(value: string, max: number): string {
  const clean = value.trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, max - 1)}…`
}

/**
 * Pure G2 light display headlines directly on the picture (no dark boxes or blur scrims),
 * 3 px cyan meniscus line near 38% from top, and <= 5 boxless Geist Mono 14 px labels.
 */
export function SurfaceOverlay2D({ story }: { story: StoryJSON }) {
  const localTime = useSceneLocal('surface')
  const aspect = useFilmStore(s => s.aspect)
  const reducedMotion = useFilmStore(s => s.reducedMotion)

  const mapped = useMemo(() => mapSurfaceData(story), [story])
  const [hud, setHud] = useState<OceanHudSnapshot>(() => oceanHudLatest)

  useEffect(() => {
    return subscribeOceanHud(snap => setHud(snap))
  }, [])

  const hasLongTail = mapped.belowCount > 0

  const line1In = reducedMotion ? 1 : k(localTime, 0.4, 1.2, out3)
  const line2In = reducedMotion ? 1 : k(localTime, 5.2, 6.1, out3)

  const headSize =
    aspect === '9:16'
      ? 'clamp(26px, calc(58 / 1080 * 100cqw), 56px)'
      : 'clamp(28px, calc(80 / 1920 * 100cqw), 80px)'

  return (
    <div data-testid="scene-surface-2d" className="pointer-events-none absolute inset-0 z-20">
      {/* 3 px crisp glowing cyan-white waterline meniscus strip */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0"
        style={{
          top: `${hud.waterlinePct}%`,
          height: '3px',
          transform: 'translateY(-50%)',
          background:
            'linear-gradient(90deg, rgba(148,239,242,0.55) 0%, rgba(236,252,255,0.95) 50%, rgba(148,239,242,0.55) 100%)',
          boxShadow: '0 0 14px rgba(191, 233, 240, 0.55)',
          opacity: localTime > 10.4 ? Math.max(0, 1 - (localTime - 10.4) / 0.9) : 0.9,
        }}
      />

      {/* Two-beat light display headline top-left (zero scrim, zero box) */}
      <div
        className="absolute"
        style={{
          top: aspect === '9:16' ? '13%' : '16%',
          left: '6.25%',
          right: aspect === '9:16' ? '6.25%' : 'auto',
          maxWidth: aspect === '9:16' ? 'none' : '64%',
          color: '#FFFFFF',
          textShadow: '0 2px 24px rgba(0, 16, 22, 0.35)',
        }}
      >
        <h2
          style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 300,
            fontSize: headSize,
            lineHeight: 1.2,
            letterSpacing: '-0.01em',
          }}
        >
          <span
            className="block"
            style={{
              opacity: line1In,
              transform: `translateY(${((1 - line1In) * 18).toFixed(1)}px)`,
            }}
          >
            Above: {mapped.aboveCount} you can sell.
          </span>
          <span
            className="block"
            style={{
              opacity: line2In,
              transform: `translateY(${((1 - line2In) * 18).toFixed(1)}px)`,
            }}
          >
            Below: {mapped.belowCount} you probably can&apos;t.
          </span>
        </h2>
      </div>

      {/* Projected boxless Geist Mono 14 px labels (<= 5, 80% white, no boxes) */}
      {hasLongTail &&
        hud.labels.slice(0, 5).map(lbl => (
          <div
            key={lbl.mint}
            className="absolute -translate-x-1/2 -translate-y-full"
            style={{
              left: `${lbl.xPct}%`,
              top: `${lbl.yPct}%`,
            }}
          >
            <div
              className="whitespace-nowrap"
              style={{
                fontFamily: 'var(--font-mono)',
                fontWeight: 500,
                fontSize: 'clamp(11px, calc(14 / 1920 * 100cqw), 14px)',
                color: 'rgba(255, 255, 255, 0.80)',
                textShadow: '0 1px 10px rgba(0, 12, 16, 0.65)',
              }}
            >
              {clipLabel(lbl.symbol, 12)} {lbl.valueDisplay}
            </div>
            <div
              className="mx-auto"
              style={{
                width: '1px',
                height: '14px',
                backgroundColor: COLORS.foam,
                opacity: 0.55,
              }}
            />
          </div>
        ))}
    </div>
  )
}
