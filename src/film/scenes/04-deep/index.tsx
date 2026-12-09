'use client'

import { useMemo } from 'react'
import type { StoryJSON } from '@/src/story/types'
import { k, out3 } from '../../ease'
import { useFilmStore } from '../../store'
import { useSceneLocal } from '../../useSceneLocal'
import { mapDeepData } from './mapping'

/**
 * Pure G2 light display headline + single Geist 400 subline directly over underwater
 * Snell's window & caustics (no glass card or blur), with a portal-in salmon reveal at 7.4..9.0s.
 */
export function DeepOverlay2D({ story }: { story: StoryJSON }) {
  const localTime = useSceneLocal('deep')
  const aspect = useFilmStore(s => s.aspect)
  const reducedMotion = useFilmStore(s => s.reducedMotion)

  const mapped = useMemo(() => mapDeepData(story), [story])

  const enterP = reducedMotion ? 1 : k(localTime, 0.4, 1.3, out3)
  const subP = reducedMotion ? 1 : k(localTime, 2.2, 3.1, out3)

  const fadeText = 1

  const headSize =
    aspect === '9:16'
      ? 'clamp(26px, calc(60 / 1080 * 100cqw), 58px)'
      : 'clamp(28px, calc(80 / 1920 * 100cqw), 80px)'

  const subSize =
    aspect === '9:16'
      ? 'clamp(13px, calc(24 / 1080 * 100cqw), 24px)'
      : 'clamp(14px, calc(26 / 1920 * 100cqw), 26px)'

  const subParts: string[] = []
  if (mapped.under1kCount > 0) {
    subParts.push(`${mapped.under1kCount} under $1k liquidity`)
  }
  if (mapped.oldestSymbol && mapped.oldestLastTrade) {
    subParts.push(`oldest forgotten: ${mapped.oldestSymbol} (${mapped.oldestLastTrade})`)
  } else if (mapped.oldestSymbol) {
    subParts.push(`oldest forgotten: ${mapped.oldestSymbol}`)
  }

  return (
    <div data-testid="scene-deep-2d" className="pointer-events-none absolute inset-0 z-20">
      <div
        className="absolute"
        style={{
          top: aspect === '9:16' ? '15%' : '18.5%',
          left: '6.25%',
          right: aspect === '9:16' ? '6.25%' : 'auto',
          maxWidth: aspect === '9:16' ? 'none' : '64%',
          opacity: enterP * fadeText,
          transform: `translateY(${((1 - enterP) * 18).toFixed(1)}px)`,
          color: '#FFFFFF',
          textShadow: '0 2px 24px rgba(0, 14, 18, 0.38)',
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
              0% of your tokens
              <br />
              live below the surface.
            </>
          ) : (
            <>
              {mapped.longTailPctDisplay} of your tokens
              <br />
              live below the surface.
            </>
          )}
        </h2>

        {mapped.variant === 'normal' && subParts.length > 0 && (
          <p
            style={{
              marginTop: '22px',
              fontFamily: 'var(--font-sans)',
              fontWeight: 400,
              fontSize: subSize,
              color: 'rgba(255, 255, 255, 0.78)',
              opacity: subP,
            }}
          >
            {subParts.join(' \u00B7 ')}
          </p>
        )}
      </div>

    </div>
  )
}
