import type { CSSProperties } from 'react'
import type { SceneId } from '@/src/story/types'

export type TransitionKind = 'fold' | 'wash' | 'dive' | 'portal' | 'zoom'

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
  { at: 28, from: 'tower', to: 'boat', kind: 'wash', lead: 1.55, tail: 0.4 },
  { at: 42, from: 'boat', to: 'surface', kind: 'dive', lead: 1.2, tail: 0.45 },
  { at: 54, from: 'surface', to: 'deep', kind: 'dive', lead: 1.2, tail: 0.4 },
  { at: 63, from: 'deep', to: 'gauge', kind: 'portal', lead: 1.35, tail: 0.25 },
  { at: 75, from: 'gauge', to: 'gears', kind: 'zoom', lead: 1.45, tail: 0.2 },
  { at: 86, from: 'gears', to: 'swarm', kind: 'zoom', lead: 1.35, tail: 0.2 },
  { at: 96, from: 'swarm', to: 'signature', kind: 'portal', lead: 1.35, tail: 0.3 },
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
  if (tr.kind === 'wash') {
    // Hold the tower sheet over a warming ocean, then let the sea eat it from the bottom.
    const wipe = smoother(Math.max(0, (p - 0.16) / 0.84))
    const eaten = (wipe * 100).toFixed(2)
    return {
      outStyle: {
        clipPath: `inset(0 0 ${eaten}% 0)`,
        zIndex: 16,
        pointerEvents: 'none',
      },
      inStyle: {
        clipPath: `inset(${(100 - wipe * 100).toFixed(2)}% 0 0 0)`,
        zIndex: 18,
        pointerEvents: 'none',
      },
    }
  }
  if (tr.kind === 'dive') {
    return {
      outStyle: { opacity: 1 - p, zIndex: 20, pointerEvents: 'none' },
      inStyle: { opacity: p, zIndex: 21, pointerEvents: 'none' },
    }
  }
  if (tr.kind === 'portal' && tr.to === 'signature') {
    const hole = (smoother(Math.max(0, (p - 0.12) / 0.88)) * 78).toFixed(2)
    const mask = `radial-gradient(circle at 50% 46%, transparent ${hole}%, #000 calc(${hole}% + 1.4%))`
    return {
      outStyle: {
        zIndex: 24,
        maskImage: mask,
        WebkitMaskImage: mask,
        pointerEvents: 'none',
      },
      inStyle: { zIndex: 10, pointerEvents: 'none' },
    }
  }
  // Portal and card-zoom both reveal the next plate through a shrinking rounded window.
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

/** Screen Y, in percent, of the wash lip. Null when the wash is not the active transition. */
export function washLipTopPct(tr: FilmTransition | null): number | null {
  if (!tr || tr.kind !== 'wash') return null
  const wipe = smoother(Math.max(0, (tr.p - 0.16) / 0.84))
  return (1 - wipe) * 100
}
