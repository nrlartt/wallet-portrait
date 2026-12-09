'use client'

import { COINGECKO_API_URL, GECKOTERMINAL_URL } from '@/src/config/constants'
import type { StoryJSON } from '@/src/story/types'
import { useFilmStore } from '../store'
import { getSceneById } from '../timeline'

export function Footer({ story }: { story: StoryJSON }) {
  const sceneId = useFilmStore(s => s.sceneId)
  const sceneLocalTime = useFilmStore(s => s.sceneLocalTime)
  const sceneDef = getSceneById(sceneId)

  // Attribution sits on the end screen only. Showing it on every pause painted a
  // dashboard line across the picture (and across every seek/screenshot).
  const onEndScreen = sceneId === 'signature' && sceneLocalTime >= 13.5
  const visible = onEndScreen
  const isDarkSurface = sceneDef.isDark || (sceneId === 'report' && sceneLocalTime >= 10.5)

  return (
    <div
      data-testid="film-footer"
      className="absolute z-30 flex items-center gap-3 transition-opacity duration-400"
      style={{
        left: '6.25%',
        bottom: '5.5%',
        opacity: visible ? 0.72 : 0,
        pointerEvents: visible ? 'auto' : 'none',
        color: isDarkSurface ? 'rgba(245,245,245,0.85)' : 'rgba(20,22,28,0.75)',
      }}
    >
      <div
        className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5"
        style={{
          fontSize: 'clamp(11px, calc(13 / 1920 * 100cqw), 13px)',
          lineHeight: 1.3,
        }}
      >
        <span>
          On-chain data:{' '}
          <a
            href={GECKOTERMINAL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-current/40 hover:decoration-current"
          >
            GeckoTerminal
          </a>{' '}
          &middot; Prices:{' '}
          <a
            href={COINGECKO_API_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-current/40 hover:decoration-current"
          >
            CoinGecko
          </a>
        </span>
        <span aria-hidden="true" className="opacity-40">
          |
        </span>
        <span style={{ fontFamily: 'var(--font-mono)' }}>{story.addressShort}</span>
      </div>
    </div>
  )
}
