import type { CSSProperties } from 'react'
import type { SceneId } from '@/src/story/types'

export type TransitionKind = 'fold' | 'curl' | 'dive' | 'sheet' | 'zoom' | 'slide'

export interface FilmTransition {
  from: SceneId
  to: SceneId
  kind: TransitionKind
  /** Smoothed 0..1 across the whole window, including the hidden warm-up. */
  p: number
  at: number
}

interface Spec {
  at: number
  from: SceneId
  to: SceneId
  kind: TransitionKind
  lead: number
  tail: number
}

// Windows are long enough for the incoming WebGL world to compile before it is revealed.
const SPECS: Spec[] = [
  { at: 12, from: 'report', to: 'tower', kind: 'fold', lead: 1.7, tail: 0.45 },
  { at: 28, from: 'tower', to: 'boat', kind: 'curl', lead: 1.85, tail: 0.95 },
  { at: 42, from: 'boat', to: 'surface', kind: 'dive', lead: 1.2, tail: 0.45 },
  { at: 54, from: 'surface', to: 'deep', kind: 'dive', lead: 1.2, tail: 0.4 },
  { at: 63, from: 'deep', to: 'gauge', kind: 'sheet', lead: 1.7, tail: 0.55 },
  { at: 75, from: 'gauge', to: 'gears', kind: 'zoom', lead: 1.45, tail: 0.2 },
  { at: 86, from: 'gears', to: 'swarm', kind: 'zoom', lead: 1.35, tail: 0.2 },
  { at: 96, from: 'swarm', to: 'signature', kind: 'slide', lead: 1.5, tail: 0.7 },
]

function smoother(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x * x * x * (x * (x * 6 - 15) + 10)
}

export function activeTransition(masterTime: number, reduced: boolean): FilmTransition | null {
  if (reduced) return null
  for (const spec of SPECS) {
    const start = spec.at - spec.lead
    const end = spec.at + spec.tail
    if (masterTime >= start && masterTime < end) {
      return {
        from: spec.from,
        to: spec.to,
        kind: spec.kind,
        at: spec.at,
        p: smoother((masterTime - start) / (end - start)),
      }
    }
  }
  return null
}

export function transitionStyles(tr: FilmTransition): { outStyle: CSSProperties; inStyle: CSSProperties } {
  const p = tr.p
  if (tr.kind === 'fold') {
    // Page lifts off its bottom edge. The tower chart is already behind it.
    const rot = -82 * p
    return {
      outStyle: {
        transform: `perspective(1600px) rotateX(${rot.toFixed(2)}deg) translateY(${(-4 * p).toFixed(2)}%)`,
        transformOrigin: '50% 108%',
        opacity: p > 0.86 ? 1 - (p - 0.86) / 0.14 : 1,
        zIndex: 30,
        pointerEvents: 'none',
      },
      inStyle: { zIndex: 12, pointerEvents: 'none' },
    }
  }
  if (tr.kind === 'curl') {
    // The chart itself folds in the sea. The tower headline just gets out of the way.
    const fade = smoother(Math.min(1, p / 0.42))
    const boatIn = smoother(Math.max(0, (p - 0.62) / 0.38))
    return {
      outStyle: { opacity: 1 - fade, zIndex: 20, pointerEvents: 'none' },
      inStyle: { opacity: boatIn, zIndex: 18, pointerEvents: 'none' },
    }
  }
  if (tr.kind === 'sheet') {
    // A full-frame square of water sits over the next plate, then thins out.
    const open = smoother(Math.max(0, (p - 0.28) / 0.72))
    return {
      outStyle: { opacity: 1 - open, zIndex: 12, pointerEvents: 'none' },
      inStyle: { zIndex: 8, pointerEvents: 'none' },
    }
  }
  if (tr.kind === 'slide') {
    const fade = smoother(Math.min(1, p / 0.5))
    return {
      outStyle: { opacity: 1 - fade, zIndex: 22, pointerEvents: 'none' },
      inStyle: { zIndex: 10, pointerEvents: 'none' },
    }
  }
  if (tr.kind === 'dive') {
    return {
      outStyle: { opacity: 1 - p, zIndex: 20, pointerEvents: 'none' },
      inStyle: { opacity: p, zIndex: 21, pointerEvents: 'none' },
    }
  }
  // Card-zoom reveals the next plate through a shrinking window while the dolly continues.
  const open = smoother(Math.max(0, (p - 0.08) / 0.92))
  const inset = ((1 - open) * 46).toFixed(2)
  const radius = ((1 - open) * 36 + 2).toFixed(1)
  return {
    outStyle: {
      zIndex: 12,
      transform: `scale(${(1 + open * 0.045).toFixed(3)})`,
      transformOrigin: '50% 58%',
      pointerEvents: 'none',
    },
    inStyle: {
      zIndex: 22,
      clipPath: `inset(${inset}% round ${radius}px)`,
      pointerEvents: 'none',
    },
  }
}
