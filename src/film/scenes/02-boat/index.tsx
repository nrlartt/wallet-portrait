'use client'

import { useMemo } from 'react'
import type { StoryJSON } from '@/src/story/types'
import { k, out3, in2 } from '../../ease'
import { useFilmStore } from '../../store'
import { useSceneLocal } from '../../useSceneLocal'
import { mapBoatData } from './mapping'

function fitSymbol(symbol: string): string {
  const clean = symbol.trim()
  if (clean.length <= 16) return clean
  return `${clean.slice(0, 14)}…`
}

/**
 * Pure G2 light display typography directly on the picture (Unbounded 300 80 px @1920),
 * ZERO blurred scrims, boxes, or dashboard stat strips.
 */
export function BoatOverlay2D({ story }: { story: StoryJSON }) {
  const aspect = useFilmStore(s => s.aspect)
  const localTime = useSceneLocal('boat')
  const reducedMotion = useFilmStore(s => s.reducedMotion)

  const mapped = useMemo(() => mapBoatData(story), [story])

  // Two calm beats across 14 s: Beat 1 (0..6.2s) -> Beat 2 (6.5..14s)
  const b1In = reducedMotion ? 1 : k(localTime, 0.3, 1.1, out3)
  const b1Out = reducedMotion ? 1 : 1 - k(localTime, 5.7, 6.2, in2)
  const b1Alpha = localTime < 6.4 ? b1In * b1Out : 0

  const b2In = reducedMotion ? 1 : k(localTime, 6.5, 7.4, out3)
  const b2Alpha = localTime >= 6.4 ? b2In : 0

  const b1Offset = reducedMotion ? 0 : (1 - b1In) * 18
  const b2Offset = reducedMotion ? 0 : (1 - b2In) * 18

  const headSize =
    aspect === '9:16'
      ? 'clamp(28px, calc(62 / 1080 * 100cqw), 62px)'
      : 'clamp(28px, calc(80 / 1920 * 100cqw), 80px)'

  const subSize =
    aspect === '9:16'
      ? 'clamp(13px, calc(24 / 1080 * 100cqw), 24px)'
      : 'clamp(14px, calc(26 / 1920 * 100cqw), 26px)'

  return (
    <div data-testid="scene-boat-2d" className="pointer-events-none absolute inset-0 z-20">
      {/* Beat 1 Headline */}
      <div
        className="absolute"
        style={{
          top: aspect === '9:16' ? '14%' : '18.5%',
          left: '6.25%',
          right: aspect === '9:16' ? '6.25%' : 'auto',
          maxWidth: aspect === '9:16' ? 'none' : '58%',
          opacity: b1Alpha,
          transform: `translateY(${b1Offset.toFixed(1)}px)`,
          color: '#FFFFFF',
          textShadow: '0 2px 24px rgba(0, 0, 0, 0.28)',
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
          {mapped.variant === 'empty' ? (
            <>
              No anchor.
              <br />
              The sea is all yours.
            </>
          ) : (
            <>
              Your anchor is
              <br />
              {fitSymbol(mapped.symbol)}.
            </>
          )}
        </h2>
      </div>

      {/* Beat 2 Headline + Clean Single Subline */}
      <div
        className="absolute"
        style={{
          top: aspect === '9:16' ? '14%' : '18.5%',
          left: '6.25%',
          right: aspect === '9:16' ? '6.25%' : 'auto',
          maxWidth: aspect === '9:16' ? 'none' : '58%',
          opacity: b2Alpha,
          transform: `translateY(${b2Offset.toFixed(1)}px)`,
          color: '#FFFFFF',
          textShadow: '0 2px 24px rgba(0, 0, 0, 0.28)',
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
          {mapped.variant === 'empty' ? (
            <>
              Nothing large enough
              <br />
              to rock the boat.
            </>
          ) : (
            <>
              {mapped.shareDisplay} of everything
              <br />
              you hold rides on it.
            </>
          )}
        </h2>

        {mapped.variant !== 'empty' && (
          <p
            style={{
              marginTop: '22px',
              fontFamily: 'var(--font-sans)',
              fontWeight: 400,
              fontSize: subSize,
              color: 'rgba(255, 255, 255, 0.78)',
            }}
          >
            {mapped.valueDisplay} &middot; 7-day swing {mapped.volDisplay}
          </p>
        )}
      </div>
    </div>
  )
}
