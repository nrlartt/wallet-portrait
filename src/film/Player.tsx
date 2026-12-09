'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { COLORS } from '@/src/config/constants'
import type { SceneId, StoryJSON } from '@/src/story/types'
import { EndScreen } from '@/src/ui/EndScreen'
import { getInitialMutedState, WalletSoundEngine } from './audio/soundEngine'
import { filmMouse } from './ease'
import { exportStagePng } from './export/exportPng'
import { Caption } from './overlay/Caption'
import { Counter } from './overlay/Counter'
import { Footer } from './overlay/Footer'
import { SceneTransition } from './overlay/SceneTransition'
import { activeTransition, transitionStyles, washLipTopPct } from './transitions'
import { SelectionBox } from './overlay/SelectionBox'
import { ReportScene2D } from './scenes/00-report'
import { TowerOverlay2D } from './scenes/01-tower'
import { BoatOverlay2D } from './scenes/02-boat'
import { SurfaceOverlay2D } from './scenes/03-surface'
import { DeepOverlay2D } from './scenes/04-deep'
import { GaugeScene2D } from './scenes/05-gauge'
import { GearsScene2D } from './scenes/06-gears'
import { SwarmScene2D } from './scenes/07-swarm'
import { evalSignaturePhase } from './scenes/08-signature/timeline'
import {
  type AspectRatio,
  detectDefaultAspect,
  initGpuAndPreferences,
  type QualityOverride,
  useFilmStore,
} from './store'
import {
  getSceneAtTime,
  getSceneById,
  isSceneId,
  MasterTimelineController,
  SCENES,
  TOTAL_DURATION,
} from './timeline'

const Stage3D = dynamic(() => import('./Stage3D'), { ssr: false })

declare global {
  interface Window {
    __WP_DEBUG__?: {
      seek: (t: number) => void
      seekScene: (id: SceneId, instant?: boolean) => void
      setAspect: (a: AspectRatio) => void
      setChromeVisible: (v: boolean) => void
      pause: () => void
      play: () => void
      exportPng: () => Promise<{ width: number; height: number; fileName: string }>
      getState: () => {
        sceneId: SceneId
        sceneIndex: number
        masterTime: number
        sceneLocalTime: number
        aspect: AspectRatio
        playing: boolean
      }
    }
  }
}

export function Player({ story }: { story: StoryJSON }) {
  const sceneId = useFilmStore(s => s.sceneId)
  const sceneIndex = useFilmStore(s => s.sceneIndex)
  const masterTime = useFilmStore(s => s.masterTime)
  const sceneLocalTime = useFilmStore(s => s.sceneLocalTime)
  const playing = useFilmStore(s => s.playing)
  const aspect = useFilmStore(s => s.aspect)
  const qualityOverride = useFilmStore(s => s.qualityOverride)
  const gpuTier = useFilmStore(s => s.gpuTier)
  const muted = useFilmStore(s => s.muted)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const chromeVisible = useFilmStore(s => s.chromeVisible)
  const debug = useFilmStore(s => s.debug)
  const debugMapping = useFilmStore(s => s.debugMapping)
  const helpOpen = useFilmStore(s => s.helpOpen)
  const perfStats = useFilmStore(s => s.perfStats)

  const setTimeState = useFilmStore(s => s.setTimeState)
  const setPlaying = useFilmStore(s => s.setPlaying)
  const setAspect = useFilmStore(s => s.setAspect)
  const setQualityOverride = useFilmStore(s => s.setQualityOverride)
  const setMuted = useFilmStore(s => s.setMuted)
  const setSealedSig = useFilmStore(s => s.setSealedSig)
  const setReducedMotion = useFilmStore(s => s.setReducedMotion)
  const setChromeVisible = useFilmStore(s => s.setChromeVisible)
  const setDebug = useFilmStore(s => s.setDebug)
  const setHelpOpen = useFilmStore(s => s.setHelpOpen)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const controllerRef = useRef<MasterTimelineController | null>(null)
  const soundEngineRef = useRef<WalletSoundEngine | null>(null)
  const masterTimeRef = useRef<number>(0)
  const lastUiSyncMs = useRef<number>(0)
  const lastHashScene = useRef<SceneId>('report')
  const chromeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null)

  const [viewportSize, setViewportSize] = useState({ w: 1280, h: 720 })
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Compute exact letterbox dimensions so stage keeps clean aspect ratio inside viewport
  const stageBox = useMemo(() => {
    const padW = 16
    const padH = 16
    const maxW = Math.max(240, viewportSize.w - padW)
    const maxH = Math.max(240, viewportSize.h - padH)
    const targetRatio = aspect === '1:1' ? 1 : aspect === '9:16' ? 9 / 16 : 16 / 9
    if (maxW / maxH > targetRatio) {
      const h = Math.floor(maxH)
      return { width: Math.floor(h * targetRatio), height: h }
    }
    const w = Math.floor(maxW)
    return { width: w, height: Math.floor(w / targetRatio) }
  }, [aspect, viewportSize])

  const revealChrome = useCallback(() => {
    setChromeVisible(true)
    if (chromeTimerRef.current) clearTimeout(chromeTimerRef.current)
    chromeTimerRef.current = setTimeout(() => {
      if (useFilmStore.getState().playing && !useFilmStore.getState().helpOpen) {
        setChromeVisible(false)
      }
    }, 2500)
  }, [setChromeVisible])

  const goToScene = useCallback(
    (id: SceneId, instant = false) => {
      const ctrl = controllerRef.current
      if (!ctrl) return
      const rm = useFilmStore.getState().reducedMotion
      ctrl.seekToScene(id, { instant, reducedMotion: rm, resumeAfter: !rm && useFilmStore.getState().playing })
      revealChrome()
    },
    [revealChrome],
  )

  const stepScene = useCallback(
    (delta: number) => {
      const curIdx = useFilmStore.getState().sceneIndex
      const nextIdx = Math.max(0, Math.min(SCENES.length - 1, curIdx + delta))
      goToScene(SCENES[nextIdx].id, false)
    },
    [goToScene],
  )

  const togglePlay = useCallback(() => {
    const ctrl = controllerRef.current
    if (!ctrl) return
    if (useFilmStore.getState().playing) {
      ctrl.pause()
      setPlaying(false)
      setChromeVisible(true)
    } else {
      ctrl.play()
      setPlaying(true)
      revealChrome()
    }
  }, [revealChrome, setChromeVisible, setPlaying])

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {})
    } else {
      document.exitFullscreen?.().catch(() => {})
    }
  }, [])

  // Initialize GPU tier, reduced motion, aspect default, debug query param, and master GSAP timeline
  useEffect(() => {
    initGpuAndPreferences()

    const params = new URLSearchParams(window.location.search)
    setDebug(params.get('debug') === '1')

    // Check URL ?seal=...&cluster=... or cached localStorage seal for shared badges
    const sealParam = params.get('seal')
    const clusterParam = params.get('cluster') === 'mainnet-beta' ? 'mainnet-beta' : 'devnet'
    if (sealParam) {
      fetch(
        `/api/seal/verify?sig=${encodeURIComponent(sealParam)}&cluster=${encodeURIComponent(clusterParam)}&hash=${encodeURIComponent(story.hash)}&address=${encodeURIComponent(story.address)}`,
      )
        .then(r => r.json())
        .then((res: { verified?: boolean }) => {
          if (res.verified) setSealedSig(sealParam)
        })
        .catch(() => {})
    } else {
      try {
        const storedSeal = window.localStorage.getItem(`wp:seal:${story.address}`)
        if (storedSeal) {
          const parsed = JSON.parse(storedSeal) as { sig?: string }
          if (parsed?.sig) setSealedSig(parsed.sig)
        }
      } catch {
        // ignore storage errors
      }
    }

    // Tone.js generative soundtrack (muted by default, unlocked on first unmute click)
    const soundEngine = new WalletSoundEngine(story)
    soundEngineRef.current = soundEngine
    const initMuted = getInitialMutedState()
    setMuted(initMuted)

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (mq.matches) {
      setReducedMotion(true)
      setPlaying(false)
    }

    const updateSize = () => {
      setViewportSize({ w: window.innerWidth, h: window.innerHeight })
    }
    updateSize()
    setAspect(detectDefaultAspect(window.innerWidth, window.innerHeight))

    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement))
    window.addEventListener('resize', updateSize)
    document.addEventListener('fullscreenchange', onFs)

    const ctrl = new MasterTimelineController({
      onTick: t => {
        masterTimeRef.current = t
        const { scene, localTime } = getSceneAtTime(t)
        soundEngine.update(scene.id, localTime, useFilmStore.getState().playing)
        const now = performance.now()
        // Sync React state immediately on scene switch or ~30fps for smooth 2D timelines
        if (scene.id !== lastHashScene.current || now - lastUiSyncMs.current >= 28) {
          lastUiSyncMs.current = now
          setTimeState(scene.id, scene.index, t, localTime)
        }
        if (scene.id !== lastHashScene.current) {
          lastHashScene.current = scene.id
          try {
            window.history.replaceState(null, '', `#${scene.id}`)
          } catch {
            // ignore
          }
        }
      },
      onComplete: () => {
        setPlaying(false)
        setChromeVisible(true)
      },
    })
    controllerRef.current = ctrl

    // URL hash seek on load
    const rawHash = window.location.hash.replace('#', '')
    if (isSceneId(rawHash)) {
      const def = getSceneById(rawHash)
      lastHashScene.current = def.id
      ctrl.seekTime(def.start)
      masterTimeRef.current = def.start
      setTimeState(def.id, def.index, def.start, 0)
    }

    if (!mq.matches) {
      ctrl.play()
      setPlaying(true)
    } else {
      ctrl.pause()
      setPlaying(false)
    }

    window.__WP_DEBUG__ = {
      seek: t => {
        ctrl.pause()
        setPlaying(false)
        ctrl.seekTime(t)
        const { scene, localTime } = getSceneAtTime(t)
        setTimeState(scene.id, scene.index, t, localTime)
      },
      seekScene: (id, instant = true) => {
        const def = getSceneById(id)
        if (instant) {
          ctrl.seekTime(def.start)
          setTimeState(def.id, def.index, def.start, 0)
        } else {
          goToScene(id, false)
        }
      },
      setAspect: a => setAspect(a),
      setChromeVisible: v => setChromeVisible(v),
      pause: () => {
        ctrl.pause()
        setPlaying(false)
      },
      play: () => {
        ctrl.play()
        setPlaying(true)
      },
      exportPng: async () => {
        const res = await exportStagePng(story, { download: false })
        return { width: res.width, height: res.height, fileName: res.fileName }
      },
      getState: () => {
        const st = useFilmStore.getState()
        return {
          sceneId: st.sceneId,
          sceneIndex: st.sceneIndex,
          masterTime: masterTimeRef.current,
          sceneLocalTime: st.sceneLocalTime,
          aspect: st.aspect,
          playing: st.playing,
        }
      },
    }

    revealChrome()

    return () => {
      delete window.__WP_DEBUG__
      window.removeEventListener('resize', updateSize)
      document.removeEventListener('fullscreenchange', onFs)
      if (chromeTimerRef.current) clearTimeout(chromeTimerRef.current)
      soundEngine.dispose()
      soundEngineRef.current = null
      ctrl.dispose()
      controllerRef.current = null
    }
  }, [goToScene, revealChrome, setAspect, setChromeVisible, setDebug, setMuted, setPlaying, setReducedMotion, setSealedSig, setTimeState, story])

  // Sync mute toggles from chrome button or M shortcut cleanly to Tone.js engine
  useEffect(() => {
    void soundEngineRef.current?.setMuted(muted)
  }, [muted])

  // Keyboard navigation (§9.3)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault()
        setHelpOpen(!useFilmStore.getState().helpOpen)
        setChromeVisible(true)
        return
      }
      if (e.key === 'Escape') {
        if (useFilmStore.getState().helpOpen) setHelpOpen(false)
        return
      }
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault()
        stepScene(1)
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        stepScene(-1)
      } else if (e.key === 'Home') {
        e.preventDefault()
        goToScene('report')
      } else if (e.key === 'End') {
        e.preventDefault()
        goToScene('signature')
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault()
        togglePlay()
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault()
        setMuted(!useFilmStore.getState().muted)
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault()
        toggleFullscreen()
      } else if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1
        if (SCENES[idx]) {
          e.preventDefault()
          goToScene(SCENES[idx].id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [goToScene, setChromeVisible, setHelpOpen, setMuted, stepScene, toggleFullscreen, togglePlay])

  const sigPhase =
    sceneId === 'signature'
      ? evalSignaturePhase(sceneLocalTime, story.verdict.line.length, reducedMotion)
      : null

  return (
    <div
      ref={containerRef}
      onMouseMove={e => {
        revealChrome()
        const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1
        const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1
        filmMouse.x = nx
        filmMouse.y = -ny
      }}
      className="relative flex h-screen w-screen select-none items-center justify-center overflow-hidden bg-[#0A0A0A]"
    >
      {/* Letterboxed Aspect Stage */}
      <div
        data-testid="film-stage"
        data-aspect={aspect}
        className="stage-frame shadow-2xl ring-1 ring-white/10"
        style={{
          width: `${stageBox.width}px`,
          height: `${stageBox.height}px`,
        }}
        onClick={e => {
          if ((e.target as HTMLElement).closest('button, a, select')) return
          revealChrome()
          stepScene(1)
        }}
        onTouchStart={e => {
          const t = e.touches[0]
          if (t) touchStartRef.current = { x: t.clientX, y: t.clientY, t: performance.now() }
        }}
        onTouchEnd={e => {
          const start = touchStartRef.current
          const t = e.changedTouches[0]
          touchStartRef.current = null
          if (!start || !t) return
          const dx = t.clientX - start.x
          const dy = t.clientY - start.y
          const dt = performance.now() - start.t
          if (dt < 400 && Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)) {
            stepScene(dx < 0 ? 1 : -1)
          } else {
            revealChrome()
          }
        }}
      >
        {/* Scene plates. Incoming and outgoing stay mounted across each boundary. */}
        {(() => {
          const trans = activeTransition(masterTime, reducedMotion)
          const styles = trans ? transitionStyles(trans) : null
          const show = (id: SceneId) =>
            trans ? trans.from === id || trans.to === id : sceneId === id
          const plate = (id: SceneId): CSSProperties | undefined => {
            if (!trans || !styles) return undefined
            if (trans.from === id) return styles.outStyle
            if (trans.to === id) return styles.inStyle
            return undefined
          }
          const showTowerWorld =
            masterTime >= 9.3 && masterTime < (trans?.kind === 'wash' ? 28.4 : 28)
          const showOceanWorld = masterTime >= (reducedMotion ? 28 : 25) && masterTime < 63.45
          const showSignatureWorld = masterTime >= (reducedMotion ? 96 : 94.5)
          const lip = washLipTopPct(trans)
          return (
            <>
              {showOceanWorld && (
                <div className="pointer-events-none absolute inset-0 z-10">
                  <Stage3D story={story} masterTimeRef={masterTimeRef} world="ocean" />
                </div>
              )}
              {showSignatureWorld && (
                <div className="pointer-events-none absolute inset-0 z-10">
                  <Stage3D story={story} masterTimeRef={masterTimeRef} world="signature" />
                </div>
              )}
              {showTowerWorld && (
                <div className="pointer-events-none absolute inset-0 z-[15]" style={trans?.kind === 'wash' ? styles?.outStyle : undefined}>
                  <Stage3D story={story} masterTimeRef={masterTimeRef} world="tower" />
                </div>
              )}
              {show('report') && (
                <div className="absolute inset-0" style={plate('report')}>
                  <ReportScene2D story={story} masterTimeRef={masterTimeRef} />
                </div>
              )}
              {show('tower') && (
                <div className="absolute inset-0" style={plate('tower')}>
                  <TowerOverlay2D story={story} />
                </div>
              )}
              {show('boat') && (
                <div className="absolute inset-0" style={plate('boat')}>
                  <BoatOverlay2D story={story} />
                </div>
              )}
              {show('surface') && (
                <div className="absolute inset-0" style={plate('surface')}>
                  <SurfaceOverlay2D story={story} />
                </div>
              )}
              {show('deep') && (
                <div className="absolute inset-0" style={plate('deep')}>
                  <DeepOverlay2D story={story} />
                </div>
              )}
              {show('gauge') && (
                <div className="absolute inset-0" style={plate('gauge')}>
                  <GaugeScene2D story={story} />
                </div>
              )}
              {show('gears') && (
                <div className="absolute inset-0" style={plate('gears')}>
                  <GearsScene2D story={story} />
                </div>
              )}
              {show('swarm') && (
                <div className="absolute inset-0" style={plate('swarm')}>
                  <SwarmScene2D story={story} />
                </div>
              )}
              {lip !== null && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 z-30 h-8"
                  style={{
                    top: `${lip}%`,
                    background:
                      'linear-gradient(to bottom, rgba(186, 230, 224, 0), rgba(232, 248, 244, 0.92) 45%, rgba(8, 40, 46, 0))',
                  }}
                />
              )}
            </>
          )
        })()}

        {/* Director Match-Cut Transitions */}
        <SceneTransition />

        {/* Global Overlays */}
        <SelectionBox />
        <Counter story={story} />
        <Footer story={story} />
        <Caption story={story} />

        {/* End Screen overlaid on #signature >= 8.5s */}
        {sigPhase && sigPhase.endScreenVisible && (
          <EndScreen
            story={story}
            opacity={sigPhase.endScreenOpacity}
            seekMaster={t => {
              controllerRef.current?.seekTime(t)
              const { scene, localTime } = getSceneAtTime(t)
              masterTimeRef.current = t
              setTimeState(scene.id, scene.index, t, localTime)
            }}
            getAudioStream={() => soundEngineRef.current?.getAudioStream() ?? null}
            onReplay={() => {
              controllerRef.current?.seekTime(0)
              controllerRef.current?.play()
              setPlaying(true)
            }}
          />
        )}

        {/* ?debug=1 Telemetry HUD (§9.3) */}
        {debug && (
          <div
            data-testid="debug-hud"
            className="pointer-events-none absolute left-1/2 top-2 z-40 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/80 px-3 py-1.5 text-center font-mono text-[10px] text-[#A8E6CF]"
          >
            <div>
              scene={sceneId} ({sceneIndex + 1}/9) t={masterTime.toFixed(2)}s local=
              {sceneLocalTime.toFixed(2)}s
            </div>
            <div>
              aspect={aspect} tier={gpuTier} fps={perfStats.fps} calls={perfStats.drawCalls} tris=
              {perfStats.triangles} tex={perfStats.textures}
            </div>
            {debugMapping && <div className="mt-0.5 text-[#FFC93C]">{debugMapping}</div>}
          </div>
        )}
      </div>

      {/* Bottom Auto-Hiding Player Chrome (§9.3) */}
      <div
        data-testid="player-chrome"
        className={`fixed bottom-3 left-1/2 z-40 flex w-[min(96vw,980px)] -translate-x-1/2 flex-col gap-2 rounded-2xl border border-white/10 bg-[#121214]/88 px-3.5 py-2.5 text-xs text-white backdrop-blur-md transition-opacity duration-300 ${
          chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {/* 9 segment progress pills */}
        <div className="grid grid-cols-9 gap-1.5" role="navigation" aria-label="Film chapters">
          {SCENES.map(s => {
            const isActive = s.id === sceneId
            const pillPct =
              sceneIndex > s.index
                ? 100
                : sceneIndex === s.index
                  ? Math.min(100, Math.max(0, (sceneLocalTime / s.duration) * 100))
                  : 0
            return (
              <button
                key={s.id}
                type="button"
                aria-label={`Go to scene ${s.index + 1}: ${s.title}`}
                onClick={() => goToScene(s.id)}
                className="group relative h-2 overflow-hidden rounded-full bg-white/15 transition hover:bg-white/25"
                title={`${s.index + 1}. ${s.title}`}
              >
                <span
                  className="block h-full transition-all duration-75"
                  style={{
                    width: `${pillPct}%`,
                    backgroundColor: isActive ? COLORS.primaryBlue : 'rgba(255,255,255,0.75)',
                  }}
                />
              </button>
            )
          })}
        </div>

        {/* Transport & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? 'Pause film' : 'Play film'}
              className="rounded-lg bg-white/10 px-2.5 py-1.5 font-medium hover:bg-white/20"
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => setMuted(!muted)}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/20"
            >
              {muted ? 'Muted' : 'Sound on'}
            </button>
            <button
              type="button"
              onClick={() => setReducedMotion(!reducedMotion)}
              aria-pressed={reducedMotion}
              className={`rounded-lg px-2.5 py-1.5 ${
                reducedMotion ? 'bg-[#2B66FA] text-white' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              {reducedMotion ? 'Motion: Reduced' : 'Reduce motion'}
            </button>
            <span className="hidden font-mono text-[11px] text-white/70 sm:inline">
              {Math.floor(masterTime)}s / {TOTAL_DURATION}s &middot; {SCENES[sceneIndex]?.title}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Aspect Switcher */}
            <div className="flex rounded-lg bg-white/10 p-0.5" role="group" aria-label="Aspect ratio">
              {(['16:9', '1:1', '9:16'] as AspectRatio[]).map(a => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAspect(a)}
                  aria-pressed={aspect === a}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] ${
                    aspect === a ? 'bg-[#2B66FA] text-white' : 'text-white/75 hover:text-white'
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>

            {/* Quality selector */}
            <select
              aria-label="Render quality"
              value={qualityOverride}
              onChange={e => setQualityOverride(e.target.value as QualityOverride)}
              className="rounded-lg bg-white/10 px-2 py-1 text-white outline-none hover:bg-white/20"
            >
              <option value="auto" className="bg-[#121214]">
                Quality: Auto ({gpuTier})
              </option>
              <option value="high" className="bg-[#121214]">
                Quality: High
              </option>
              <option value="low" className="bg-[#121214]">
                Quality: Low
              </option>
            </select>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/20"
            >
              {isFullscreen ? 'Exit FS' : 'Fullscreen'}
            </button>

            <button
              type="button"
              onClick={() => {
                controllerRef.current?.seekTime(88.6)
                controllerRef.current?.pause()
                setPlaying(false)
                setTimeState('signature', 8, 88.6, 8.6)
              }}
              className="rounded-lg bg-[#2B66FA] px-2.5 py-1.5 font-medium text-white hover:opacity-90"
            >
              Skip to end
            </button>

            <button
              type="button"
              aria-label="Keyboard shortcuts"
              onClick={() => setHelpOpen(!helpOpen)}
              className="rounded-lg bg-white/10 px-2 py-1.5 font-mono hover:bg-white/20"
            >
              ?
            </button>
          </div>
        </div>
      </div>

      {/* Keyboard Shortcuts Help Modal (§12.4) */}
      {helpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#121214] p-6 text-sm text-white shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold">Keyboard Shortcuts</h2>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded-md px-2 py-1 text-white/70 hover:bg-white/10 hover:text-white"
              >
                Esc
              </button>
            </div>
            <ul className="space-y-2 text-white/85">
              <li className="flex justify-between">
                <span>Next scene</span>
                <kbd className="font-mono text-white">Space / &rarr; / Click</kbd>
              </li>
              <li className="flex justify-between">
                <span>Previous scene</span>
                <kbd className="font-mono text-white">&larr; / PageUp</kbd>
              </li>
              <li className="flex justify-between">
                <span>Jump to scene 1&ndash;9</span>
                <kbd className="font-mono text-white">1 &ndash; 9</kbd>
              </li>
              <li className="flex justify-between">
                <span>Play / Pause</span>
                <kbd className="font-mono text-white">P</kbd>
              </li>
              <li className="flex justify-between">
                <span>Mute / Unmute</span>
                <kbd className="font-mono text-white">M</kbd>
              </li>
              <li className="flex justify-between">
                <span>Fullscreen</span>
                <kbd className="font-mono text-white">F</kbd>
              </li>
              <li className="flex justify-between">
                <span>Start / End</span>
                <kbd className="font-mono text-white">Home / End</kbd>
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}
