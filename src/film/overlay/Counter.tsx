'use client'

import gsap from 'gsap'
import { useEffect, useRef, useState } from 'react'
import type { StoryJSON } from '@/src/story/types'
import { useFilmStore } from '../store'
import { getSceneById } from '../timeline'

export function Counter({ story }: { story: StoryJSON }) {
  const sceneId = useFilmStore(s => s.sceneId)
  const aspect = useFilmStore(s => s.aspect)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const sceneLocalTime = useFilmStore(s => s.sceneLocalTime)

  const entry = story.counters[sceneId]
  const sceneDef = getSceneById(sceneId)
  const isDarkSurface = sceneDef.isDark || (sceneId === 'report' && sceneLocalTime >= 10.5)

  const [displayNum, setDisplayNum] = useState<string>(
    entry.value !== null ? Math.round(entry.value).toLocaleString('en-US') : '\u2014',
  )
  const valRef = useRef<{ n: number }>({ n: entry.value ?? 0 })

  useEffect(() => {
    if (entry.value === null || reducedMotion) return
    const target = entry.value
    const tween = gsap.to(valRef.current, {
      n: target,
      duration: 0.65,
      ease: 'power2.out',
      onUpdate: () => {
        setDisplayNum(Math.round(valRef.current.n).toLocaleString('en-US'))
      },
      onComplete: () => {
        setDisplayNum(Math.round(target).toLocaleString('en-US'))
      },
    })
    return () => {
      tween.kill()
    }
  }, [entry.value, reducedMotion, sceneId, story.address])

  const renderedNum =
    entry.value === null
      ? '\u2014'
      : reducedMotion
        ? Math.round(entry.value).toLocaleString('en-US')
        : displayNum

  const posStyle = {
    bottom: aspect === '9:16' ? '4.5%' : '5.5%',
    right: aspect === '9:16' ? '7%' : '6.25%',
  }

  return (
    <div
      data-testid="film-counter"
      className="pointer-events-none absolute z-30 text-right transition-colors duration-400"
      style={{
        ...posStyle,
        color: isDarkSurface ? 'rgba(255,255,255,0.55)' : 'rgba(20,22,28,0.55)',
      }}
    >
      <div
        className="tabular-nums"
        style={{
          fontFamily: 'var(--font-mono)',
          fontWeight: 500,
          fontSize:
            aspect === '9:16'
              ? 'clamp(12px, calc(20 / 1080 * 100cqw), 20px)'
              : 'clamp(12px, calc(17 / 1920 * 100cqw), 20px)',
          lineHeight: 1,
        }}
      >
        {renderedNum}
      </div>
    </div>
  )
}
