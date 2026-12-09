'use client'

import { useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { StoryJSON } from '@/src/story/types'
import { TextCursor } from '../../overlay/TextCursor'
import { FilmGrade, GRADES } from '../../post/FilmGrade'
import { GRADIENT_SKY_FRAGMENT, GRADIENT_SKY_VERTEX } from '../../shaders/gradientSky.glsl'
import { useFilmStore } from '../../store'
import { useSceneLocal } from '../../useSceneLocal'
import { mapReportData } from './mapping'
import { drawReportSlide2, getSlide2Dimensions, resolveCssFontFamily } from './slideCanvas'
import { evalReportPhase } from './timeline'

const AGENDA_ITEMS = [
  '1. Total value & valuation history',
  '2. Primary anchor concentration',
  '3. Long-tail illiquidity breakdown',
  '4. 30-day transaction cadence',
  '5. Portfolio verdict',
]

export function ReportScene2D({
  story,
  masterTimeRef,
}: {
  story: StoryJSON
  masterTimeRef: React.MutableRefObject<number>
}) {
  const localTime = useSceneLocal('report')
  const sceneId = useFilmStore(s => s.sceneId)
  const aspect = useFilmStore(s => s.aspect)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const setSelectionBox = useFilmStore(s => s.setSelectionBox)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const slide2TitleRef = useRef<HTMLHeadingElement | null>(null)
  const slide3CanvasRef = useRef<HTMLCanvasElement | null>(null)
  const [fontsReady, setFontsReady] = useState(false)
  const slide3BoxRef = useRef({ x: 22, y: 28, w: 56, h: 44 })

  const data = useMemo(() => mapReportData(story), [story])
  const phase = evalReportPhase(localTime, reducedMotion)
  void masterTimeRef

  useEffect(() => {
    let alive = true
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(() => {
        if (alive) setFontsReady(true)
      })
    } else {
      const id = setTimeout(() => alive && setFontsReady(true), 0)
      return () => {
        clearTimeout(id)
        alive = false
      }
    }
    return () => {
      alive = false
    }
  }, [])

  // Render Slide 3 ("Boring.") onto canvas cleanly
  useEffect(() => {
    const canvas = slide3CanvasRef.current
    if (!canvas || !fontsReady) return
    const serif = resolveCssFontFamily('--font-serif', 'Georgia, serif')
    slide3BoxRef.current = drawReportSlide2(canvas, aspect, 1, serif)
  }, [aspect, fontsReady])

  // SelectionBox progression across editing Slide 2 (Agenda) -> Slide 3 ("Boring.")
  useEffect(() => {
    if (sceneId !== 'report') return
    if (localTime >= 10.6 || localTime < 4.2) {
      setSelectionBox(null)
      return
    }

    if (localTime < 7.5 && slide2TitleRef.current && stageRef.current) {
      const pr = stageRef.current.getBoundingClientRect()
      const er = slide2TitleRef.current.getBoundingClientRect()
      if (pr.width > 0 && pr.height > 0) {
        setSelectionBox({
          x: ((er.left - pr.left - 8) / pr.width) * 100,
          y: ((er.top - pr.top - 6) / pr.height) * 100,
          w: ((er.width + 16) / pr.width) * 100,
          h: ((er.height + 12) / pr.height) * 100,
          label: '',
          showLabel: false,
          fill: true,
          visible: true,
        })
      }
    } else if (localTime >= 8.3) {
      setSelectionBox({
        ...slide3BoxRef.current,
        label: '',
        showLabel: false,
        thickness: 3.4,
        visible: true,
      })
    } else {
      setSelectionBox(null)
    }
  }, [sceneId, localTime, aspect, setSelectionBox])

  const curvePts = story.curve30d.points ?? []
  const minUsd = curvePts.length > 0 ? Math.min(...curvePts.map(p => p.usd)) : 0
  const maxUsd = curvePts.length > 0 ? Math.max(...curvePts.map(p => p.usd), minUsd + 1) : 1
  const chartPath = curvePts
    .map((p, i) => {
      const x = 55 + (i / Math.max(1, curvePts.length - 1)) * 375
      const y = 215 - ((p.usd - minUsd) / (maxUsd - minUsd)) * 165
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  if (phase.is3dTakeover) {
    return <div ref={stageRef} className="pointer-events-none absolute inset-0" />
  }

  return (
    <div
      ref={stageRef}
      data-testid="scene-report-2d"
      className="absolute inset-0 overflow-hidden bg-white text-black"
      style={{ fontFamily: 'var(--font-boring)' }}
    >
      {/* Slide 1 — Deliberately boring default PowerPoint title slide (Arial) */}
      <div
        className="absolute inset-0 flex flex-col items-center justify-center bg-white text-center"
        style={{
          transform: `translateX(${-phase.slide2Push * 100}%)`,
          willChange: 'transform',
        }}
      >
        <h1
          style={{
            fontFamily: 'Arial, Helvetica, sans-serif',
            fontSize: aspect === '9:16' ? 'clamp(28px, 6cqw, 48px)' : 'clamp(32px, calc(54 / 1920 * 100cqw), 54px)',
            fontWeight: 400,
            color: '#000000',
            letterSpacing: '-0.01em',
          }}
        >
          Wallet Report
        </h1>
        <p
          style={{
            marginTop: '14px',
            fontFamily: 'Arial, Helvetica, sans-serif',
            fontSize: aspect === '9:16' ? 'clamp(14px, 3cqw, 22px)' : 'clamp(14px, calc(22 / 1920 * 100cqw), 22px)',
            color: '#595959',
          }}
        >
          An Overview of {data.addressShort}
        </p>

        <div
          className="absolute bottom-4 right-8"
          style={{ fontSize: '12px', color: '#595959', fontFamily: 'Arial, sans-serif' }}
        >
          1
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[6px] bg-[#2F5597]" />
      </div>

      {/* Slide 2 — Agenda + Excel-style #4472C4 chart */}
      <div
        className="absolute inset-0 bg-white"
        style={{
          transform: `translateX(${((1 - phase.slide2Push - phase.slide3Push) * 100).toFixed(2)}%)`,
          willChange: 'transform',
        }}
      >
        <div
          className="absolute"
          style={{
            top: aspect === '9:16' ? '14%' : '14%',
            left: '8%',
            right: '8%',
          }}
        >
          <h2
            ref={slide2TitleRef}
            className="inline-block"
            style={{
              fontFamily: 'Arial, Helvetica, sans-serif',
              fontSize: aspect === '9:16' ? 'clamp(22px, 4.5cqw, 36px)' : 'clamp(24px, calc(36 / 1920 * 100cqw), 36px)',
              fontWeight: 400,
              color: '#000000',
            }}
          >
            Agenda{localTime >= 4.4 && localTime < 7.2 && <TextCursor tone="light" typing={false} />}
          </h2>

          <div className={aspect === '9:16' ? 'mt-6 flex flex-col gap-6' : 'mt-8 grid grid-cols-2 items-center gap-10'}>
            <ul
              className="list-disc pl-6 text-[#222222]"
              style={{
                fontFamily: 'Arial, Helvetica, sans-serif',
                fontSize: 'clamp(13px, calc(18 / 1920 * 100cqw), 19px)',
                lineHeight: 2.1,
              }}
            >
              {AGENDA_ITEMS.map(item => (
                <li key={item}>{item}</li>
              ))}
            </ul>

            {/* Excel-style chart preview */}
            <div className="rounded border border-[#E3E5E8] bg-white p-3">
              <div
                className="mb-1 text-center text-[#595959]"
                style={{ fontFamily: 'Arial, sans-serif', fontSize: '12px' }}
              >
                30-Day Portfolio Value
              </div>
              <svg viewBox="0 0 450 245" className="h-auto w-full">
                {[45, 90, 135, 180, 220].map((y, idx) => (
                  <line key={idx} x1={50} y1={y} x2={435} y2={y} stroke="#E5E5E5" strokeWidth={1} />
                ))}
                <text x={42} y={48} textAnchor="end" fill="#595959" fontSize="11" fontFamily="Arial, sans-serif">
                  High
                </text>
                <text x={42} y={138} textAnchor="end" fill="#595959" fontSize="11" fontFamily="Arial, sans-serif">
                  Mid
                </text>
                <text x={42} y={222} textAnchor="end" fill="#595959" fontSize="11" fontFamily="Arial, sans-serif">
                  Low
                </text>
                {chartPath && (
                  <path
                    d={chartPath}
                    fill="none"
                    stroke="#4472C4"
                    strokeWidth={3.2}
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            </div>
          </div>
        </div>

        <div
          className="absolute bottom-4 right-8"
          style={{ fontSize: '12px', color: '#595959', fontFamily: 'Arial, sans-serif' }}
        >
          2
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[6px] bg-[#2F5597]" />
      </div>

      {/* Slide 3 — "Boring." punchline (pale blue #CFE0EE, Newsreader italic 330px navy) */}
      <div
        className="absolute inset-0 bg-[#CFE0EE]"
        style={{
          transform: `translateX(${((1 - phase.slide3Push) * 100).toFixed(2)}%)`,
          willChange: 'transform',
        }}
      >
        <canvas
          ref={slide3CanvasRef}
          aria-label="Boring."
          className="block h-full w-full"
        />
      </div>
    </div>
  )
}

export function ReportFall3D({
  masterTimeRef,
}: {
  masterTimeRef: React.MutableRefObject<number>
}) {
  const aspect = useFilmStore(s => s.aspect)
  const gpuTier = useFilmStore(s => s.gpuTier)
  const reducedMotion = useFilmStore(s => s.reducedMotion)

  const planeRef = useRef<THREE.Mesh>(null)
  const planeMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const skyMatRef = useRef<THREE.ShaderMaterial>(null)
  const texRef = useRef<{ canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } | null>(null)
  const skyUniforms = useMemo(
    () => ({
      uZenithColor: { value: new THREE.Color('#2F6BAD') },
      uHorizonColor: { value: new THREE.Color('#BECAD5') },
      uOpacity: { value: 0 },
    }),
    [],
  )

  useEffect(() => {
    let cancelled = false
    const canvas = document.createElement('canvas')
    const dims = getSlide2Dimensions(aspect)
    canvas.width = dims.width
    canvas.height = dims.height
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.minFilter = THREE.LinearFilter
    tex.magFilter = THREE.LinearFilter
    texRef.current = { canvas, tex }

    if (planeMatRef.current) {
      planeMatRef.current.map = tex
      planeMatRef.current.needsUpdate = true
    }

    const render = () => {
      if (cancelled || !texRef.current) return
      const serif = resolveCssFontFamily('--font-serif', 'Georgia, serif')
      drawReportSlide2(texRef.current.canvas, aspect, 1, serif)
      texRef.current.tex.needsUpdate = true
    }
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(render)
    } else {
      render()
    }
    return () => {
      cancelled = true
      tex.dispose()
      texRef.current = null
    }
  }, [aspect])

  useFrame(state => {
    const t = Math.max(0, Math.min(12, masterTimeRef.current))
    const phase = evalReportPhase(t, reducedMotion)
    const cam = state.camera as THREE.PerspectiveCamera
    const viewAspect = state.size.width / Math.max(1, state.size.height)

    const camZ = 5
    const vFov = 40
    if (Math.abs(cam.fov - vFov) > 0.01) {
      cam.fov = vFov
      cam.updateProjectionMatrix()
    }
    cam.position.set(0, 0, camZ)
    cam.rotation.set(phase.camPitchRad, 0, 0)

    const visH = 2 * camZ * Math.tan(THREE.MathUtils.degToRad(vFov) / 2)
    const visW = visH * viewAspect

    if (planeRef.current) {
      planeRef.current.scale.set(visW, visH, 1)
      planeRef.current.position.set(0, -3.2 * phase.foldProgress, -2.6 * phase.foldProgress)
      planeRef.current.rotation.set(-1.35 * phase.foldProgress, 0, 0.14 * phase.foldProgress)
    }
    if (skyMatRef.current) {
      skyMatRef.current.uniforms.uOpacity.value = phase.skyOpacity
    }
  })

  return (
    <>
      <color attach="background" args={['#CFE0EE']} />
      <mesh renderOrder={-1}>
        <sphereGeometry args={[500, 32, 24]} />
        <shaderMaterial
          ref={skyMatRef}
          side={THREE.BackSide}
          transparent
          depthWrite={false}
          uniforms={skyUniforms}
          vertexShader={GRADIENT_SKY_VERTEX}
          fragmentShader={GRADIENT_SKY_FRAGMENT}
        />
      </mesh>

      <mesh ref={planeRef}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial ref={planeMatRef} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>

      <EffectComposer multisampling={gpuTier === 'high' ? 4 : 0}>
        <Bloom intensity={0} luminanceThreshold={1.1} />
        <FilmGrade {...GRADES.report3d} />
      </EffectComposer>
    </>
  )
}
