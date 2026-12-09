'use client'

import { useCallback, useEffect, useState } from 'react'
import { Player } from '@/src/film/Player'
import type { StoryJSON, StreamEvent } from '@/src/story/types'
import { LoadingStage, type LoadingErrorState } from './LoadingStage'

export function WalletFilmClient({
  address,
  initialStory,
}: {
  address: string
  initialStory: StoryJSON | null
}) {
  const [story, setStory] = useState<StoryJSON | null>(initialStory)
  const [revealReady, setRevealReady] = useState(Boolean(initialStory))
  const [stage, setStage] = useState<'reading' | 'pricing' | 'directing'>('reading')
  const [pct, setPct] = useState(5)
  const [partialSummary, setPartialSummary] = useState<{ tokens?: number; signatures?: number }>({})
  const [error, setError] = useState<LoadingErrorState | null>(null)
  const [attempt, setAttempt] = useState(0)

  const retry = useCallback(() => {
    setError(null)
    setStage('reading')
    setPct(5)
    setPartialSummary({})
    setAttempt(a => a + 1)
  }, [])

  useEffect(() => {
    if (story) return
    const ac = new AbortController()
    let finished = false

    async function runStream() {
      try {
        const res = await fetch(`/api/story/${encodeURIComponent(address)}`, {
          signal: ac.signal,
        })

        if (!res.ok) {
          let payload: { code?: LoadingErrorState['code']; message?: string; retryAfterSec?: number } =
            {}
          try {
            payload = await res.json()
          } catch {
            // ignore non-json
          }
          if (!ac.signal.aborted) {
            setError({
              code: payload.code ?? (res.status === 400 ? 'INVALID_ADDRESS' : 'UPSTREAM_DOWN'),
              message:
                payload.message ?? 'The data source is catching its breath. Try again in a minute.',
              retryAfterSec: payload.retryAfterSec,
            })
          }
          return
        }

        if (!res.body) {
          throw new Error('Missing stream body')
        }

        const reader = res.body.getReader()
        const dec = new TextDecoder()
        let buf = ''

        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let nl: number
          while ((nl = buf.indexOf('\n')) !== -1) {
            const line = buf.slice(0, nl).trim()
            buf = buf.slice(nl + 1)
            if (!line) continue
            const ev = JSON.parse(line) as StreamEvent
            if (ac.signal.aborted) return
            if (ev.type === 'progress') {
              setStage(ev.stage)
              setPct(ev.pct)
            } else if (ev.type === 'partial') {
              setPartialSummary(prev => ({ ...prev, ...ev.summary }))
            } else if (ev.type === 'error') {
              finished = true
              setError({
                code: ev.code,
                message: ev.message,
                retryAfterSec: ev.retryAfterSec,
              })
            } else if (ev.type === 'story') {
              finished = true
              setPct(100)
              setStage('directing')
              setStory(ev.story)
              setTimeout(() => setRevealReady(true), 60)
            }
          }
        }

        if (!finished && !ac.signal.aborted) {
          setError({
            code: 'UPSTREAM_DOWN',
            message: 'The data source is catching its breath. Try again in a minute.',
          })
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError' || ac.signal.aborted) return
        setError({
          code: 'UPSTREAM_DOWN',
          message: 'The data source is catching its breath. Try again in a minute.',
        })
      }
    }

    runStream()
    return () => {
      ac.abort()
    }
  }, [address, attempt, story])

  if (!story) {
    return (
      <LoadingStage
        address={address}
        stage={stage}
        pct={pct}
        partialSummary={partialSummary}
        error={error}
        onRetry={retry}
      />
    )
  }

  const sampleMismatch = story.address !== address

  return (
    <div
      className="transition-opacity duration-400"
      style={{ opacity: revealReady ? 1 : 0 }}
    >
      <Player story={story} />
      {sampleMismatch && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-[11px] tracking-wide text-white/90">
          Sample data · recorded wallet {story.address.slice(0, 4)}…{story.address.slice(-4)} · no live CoinGecko key
        </div>
      )}
    </div>
  )
}
