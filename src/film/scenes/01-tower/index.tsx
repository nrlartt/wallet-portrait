'use client'

import { useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { formatUsd } from '@/src/story/format'
import type { StoryJSON } from '@/src/story/types'
import { aspectToNumber } from '../../camera/fitCamera'
import { applyCameraLife, clamp, lerp, smoother } from '../../ease'
import { FilmGrade, GRADES } from '../../post/FilmGrade'
import { GRADIENT_SKY_FRAGMENT, GRADIENT_SKY_VERTEX } from '../../shaders/gradientSky.glsl'
import { useFilmStore } from '../../store'
import { SCENES } from '../../timeline'
import { clamp01 } from '../../utils/color'
import { drawAgendaChartSlide, resolveCssFontFamily } from '../00-report/slideCanvas'
import { mapTowerData } from './mapping'

const PAGE_COUNT = 56
const TOWER_SCENE = SCENES[1]

/**
 * Generates a soft procedural billboard cloud alpha texture on a 512² canvas.
 */
function createCloudTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512)
    const puffs = [
      [175, 275, 125],
      [258, 225, 148],
      [345, 275, 118],
      [252, 295, 134],
    ]
    for (const [x, y, r] of puffs) {
      const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r)
      g.addColorStop(0, 'rgba(255, 255, 255, 0.9)')
      g.addColorStop(0.55, 'rgba(244, 247, 252, 0.42)')
      g.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Creates a crisp paper page front-edge / face strip texture showing "Day N · $val".
 */
function createPageLabelTexture(label: string, sansFamily: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 128
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#F7F4EC'
    ctx.fillRect(0, 0, 1024, 128)
    ctx.strokeStyle = 'rgba(58, 68, 86, 0.22)'
    ctx.lineWidth = 3
    ctx.strokeRect(2, 2, 1020, 124)

    ctx.fillStyle = '#3A4456'
    ctx.font = `500 38px ${sansFamily}`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillText(label, 38, 66)

    // Subtle right-aligned rule accent
    ctx.fillStyle = '#D9DEE7'
    ctx.fillRect(720, 58, 250, 10)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function createUnavailablePaperTexture(text: string, serifFamily: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 576
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#F7F4EC'
    ctx.fillRect(0, 0, 1024, 576)
    ctx.strokeStyle = 'rgba(58, 68, 86, 0.18)'
    ctx.lineWidth = 4
    ctx.strokeRect(8, 8, 1008, 560)
    ctx.fillStyle = '#6A7485'
    ctx.font = `400 44px ${serifFamily}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 512, 288)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Computes stack page twist & position deterministically so pages look physically stacked.
 */
function buildPageConfigs(
  heightMeters: number,
  story: StoryJSON,
  seed: number,
): Array<{ y: number; rotY: number; offsetX: number; label: string; labelSlot: number }> {
  const pts = story.curve30d.points
  const configs: Array<{ y: number; rotY: number; offsetX: number; label: string; labelSlot: number }> = []
  const maxTwist = (3.5 * Math.PI) / 180
  const yStart = 0.08
  const ySpan = Math.max(2.4, heightMeters - yStart)

  for (let i = 0; i < PAGE_COUNT; i++) {
    const t = i / (PAGE_COUNT - 1)
    const h = Math.sin((i + 1) * 12.9898 + seed * 0.13) * 43758.5453
    const frac = h - Math.floor(h)
    const rotY = (frac * 2 - 1) * maxTwist
    const offsetX = Math.sin(i * 0.65 + seed * 0.05) * 0.055

    const dayNum = Math.max(1, Math.min(30, Math.round(lerp(1, 30, t))))
    let label = `Day ${dayNum}`
    if (pts && pts.length > 0) {
      const ptIdx = Math.min(pts.length - 1, Math.round(t * (pts.length - 1)))
      label = `Day ${dayNum} · ${formatUsd(pts[ptIdx].usd)}`
    } else if (story.totals.totalUsd.raw === 0) {
      label = `Day ${dayNum} · $0`
    }

    configs.push({
      y: yStart + t * ySpan,
      rotY,
      offsetX,
      label,
      labelSlot: i % 7,
    })
  }
  return configs
}

export function TowerScene3D({
  story,
  masterTimeRef,
}: {
  story: StoryJSON
  masterTimeRef: React.MutableRefObject<number>
}) {
  const gpuTier = useFilmStore(s => s.gpuTier)
  const aspect = useFilmStore(s => s.aspect)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const setSelectionBox = useFilmStore(s => s.setSelectionBox)
  const setDebugMapping = useFilmStore(s => s.setDebugMapping)

  const mapped = useMemo(() => mapTowerData(story), [story])

  useEffect(() => {
    setDebugMapping(mapped.debugText)
  }, [mapped.debugText, setDebugMapping])
  const pages = useMemo(
    () => buildPageConfigs(mapped.heightMeters, story, story.seed || 1),
    [mapped.heightMeters, story],
  )

  const tubeRef = useRef<THREE.Mesh>(null)
  const tipDotRef = useRef<THREE.Mesh>(null)
  const cloudGroupRef = useRef<THREE.Group>(null)
  const dirLightRef = useRef<THREE.DirectionalLight>(null)
  const heroGroupRef = useRef<THREE.Group>(null)
  const stackGroupRef = useRef<THREE.Group>(null)
  const curveGroupRef = useRef<THREE.Group>(null)

  // Sky uniforms held cleanly via state so useFrame never mutates a useMemo output
  const [skyUniforms] = useState(() => ({
    uZenithColor: { value: new THREE.Color('#2F6EBE') },
    uHorizonColor: { value: new THREE.Color('#F3D2AE') },
  }))

  // Reusable camera look target & scratch Box3 (zero per-frame allocations)
  const lookTargetRef = useRef(new THREE.Vector3(0, 1.4, 0))
  const clearedBoxRef = useRef(false)

  // Build standing Agenda/Excel base slide CanvasTexture (continuity with #report Slide 2)
  const baseSlideTex = useMemo(() => {
    if (typeof document === 'undefined') return null
    const sans = resolveCssFontFamily('--font-sans', 'sans-serif')
    const c = document.createElement('canvas')
    const pts = story.curve30d.points ?? [{ usd: 100 }, { usd: 140 }, { usd: 210 }]
    drawAgendaChartSlide(c, pts, sans, 'portrait')
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    return tex
  }, [story.curve30d.points])

  // Build 7 sampled "Day N · $val" strip textures reused across the 28 sheets
  const labelTextures = useMemo(() => {
    if (typeof document === 'undefined') return []
    const sans = resolveCssFontFamily('--font-sans', 'sans-serif')
    const indices = [0, 4, 9, 14, 18, 23, 27]
    return indices.map(idx => {
      const cfg = pages[Math.min(pages.length - 1, idx)]
      return createPageLabelTexture(cfg?.label ?? 'Day 1', sans)
    })
  }, [pages])

  const unavailableTex = useMemo(() => {
    if (typeof document === 'undefined' || mapped.variant === 'normal') return null
    const serif = resolveCssFontFamily('--font-serif', 'Georgia, serif')
    return createUnavailablePaperTexture(
      mapped.curveNote ?? 'History unavailable',
      serif,
    )
  }, [mapped.variant, mapped.curveNote])

  const cloudTex = useMemo(() => {
    if (typeof document === 'undefined') return null
    return createCloudTexture()
  }, [])

  // Build glowing crimson 3D curve TubeGeometry along front face of stacked pages
  const curveResources = useMemo(() => {
    if (mapped.chartLocalPoints.length < 2) return null
    const stackOffsetX = aspect === '9:16' ? 0.24 : 0.72
    const worldPts = mapped.chartLocalPoints.map(pt => {
      const wx = stackOffsetX + clamp((pt.x / 1.2) * 0.78, -0.78, 0.78)
      const wy = mapped.faceCenterY + pt.y * 0.84 + 0.25
      const wz = 0.51
      return new THREE.Vector3(wx, Math.max(0.35, Math.min(mapped.heightMeters * 0.9, wy)), wz)
    })

    const spline = new THREE.CatmullRomCurve3(worldPts, false, 'centripetal', 0.5)
    const tubularSegments = 96
    const geo = new THREE.TubeGeometry(spline, tubularSegments, 0.018, 10, false)
    const indexCount = geo.index ? geo.index.count : geo.attributes.position.count
    return {
      geo,
      spline,
      indexCount,
      endPoint: worldPts[worldPts.length - 1],
    }
  }, [mapped, aspect])

  useEffect(() => {
    return () => {
      baseSlideTex?.dispose()
      for (const t of labelTextures) t.dispose()
      unavailableTex?.dispose()
      cloudTex?.dispose()
      curveResources?.geo.dispose()
    }
  }, [baseSlideTex, labelTextures, unavailableTex, cloudTex, curveResources])

  // Pre-seed soft billboard clouds encircling middle/upper stack
  const cloudNodes = useMemo(() => {
    const seeds = mapped.cloudSeeds
    const items: Array<{ pos: [number, number, number]; scale: number; opacity: number; speed: number }> = []
    const baseY = 1.15
    for (let i = 0; i < 18; i++) {
      const angle = (i / 18) * Math.PI * 2 + seeds[i % 3] * 1.1
      const radius = 7.5 + (i % 5) * 2.4
      const y = baseY + ((i % 5) - 2) * 0.28
      items.push({
        pos: [Math.cos(angle) * radius, y, Math.sin(angle) * radius - 4.5],
        scale: 6.2 + (i % 3) * 2.4,
        opacity: 0.42 + (i % 3) * 0.12,
        speed: (i % 2 === 0 ? 1 : -1) * (0.04 + (i % 4) * 0.015),
      })
    }
    return items
  }, [mapped.heightMeters, mapped.cloudSeeds])

  useFrame(({ camera, clock }) => {
    const cam = camera as THREE.PerspectiveCamera
    const t = clamp(masterTimeRef.current - TOWER_SCENE.start, 0, TOWER_SCENE.duration)
    const aspectRatio = aspectToNumber(aspect)
    const portraitZoom = aspectRatio < 0.7 ? 1.88 : aspectRatio < 1.1 ? 1.25 : 1.0
    const H = mapped.heightMeters

    // 0..4.5s close on the chart plate, 4.5..9.5s pull back over the wet plain,
    // 9.5..16s the plate grows into a page stack above the cloud sea.
    let camX = 0.35
    let camY = 1.15
    let camZ = 5.6
    let lookX = 0.85
    let lookY = 2.05
    let fov = 30

    if (t < 4.5) {
      const k0 = smoother(t / 4.5)
      camX = lerp(1.7, 0.4, k0)
      camY = lerp(1.25, 1.4, k0)
      camZ = lerp(4.6, 6.4, k0) * portraitZoom
      lookX = lerp(2.15, 2.2, k0)
      lookY = lerp(1.85, 1.75, k0)
      fov = lerp(30, 33, k0)
    } else if (t < 9.5) {
      const k1 = smoother((t - 4.5) / 5.0)
      camX = lerp(0.2, -3.6, k1)
      camY = lerp(1.4, 1.85, k1)
      camZ = lerp(6.4, 10.4, k1) * portraitZoom
      lookX = lerp(2.6, 3.4, k1)
      lookY = lerp(1.75, 1.65, k1)
      fov = lerp(33, 36, k1)
    } else {
      const k2 = smoother((t - 9.5) / 6.5)
      camX = lerp(-2.4, 0.8, k2)
      camY = lerp(1.7, H * 0.55 + 1.2, k2)
      camZ = lerp(9.6, 8.2, k2) * portraitZoom
      lookX = lerp(2.35, 2.1, k2)
      lookY = lerp(1.65, H * 0.42 + 1.8, k2)
      fov = lerp(36, 42, k2)
    }

    const stackK = smoother(clamp((t - 9.0) / 6.0, 0, 1))
    if (stackGroupRef.current) {
      stackGroupRef.current.visible = stackK > 0.03
      // Match the chart plate width; grow upward from its top edge.
      stackGroupRef.current.scale.set(3.7, Math.max(0.001, stackK), 1.15)
    }
    if (curveGroupRef.current) {
      curveGroupRef.current.visible = stackK > 0.18
    }
    if (heroGroupRef.current) {
      const peel = smoother(clamp((t - 10.5) / 4.5, 0, 1))
      heroGroupRef.current.rotation.x = lerp(0.02, -0.22, peel)
    }

    cam.position.set(camX, camY, camZ)
    if (cam instanceof THREE.PerspectiveCamera) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    lookTargetRef.current.set(lookX, lookY, 0)
    cam.lookAt(lookTargetRef.current)
    if (cam instanceof THREE.PerspectiveCamera) {
      applyCameraLife(cam, clock.getElapsedTime(), reducedMotion)
    }

    // Progressive curve reveal via setDrawRange (t = 1.6s -> 10.6s)
    if (tubeRef.current && curveResources) {
      const curveK = smoother((t - 1.6) / 9.0)
      const count = Math.max(0, Math.floor(curveResources.indexCount * curveK))
      curveResources.geo.setDrawRange(0, count)

      if (tipDotRef.current) {
        if (curveK > 0.02) {
          const tipPos = curveResources.spline.getPointAt(Math.min(1, curveK))
          tipDotRef.current.position.copy(tipPos)
          tipDotRef.current.visible = true
        } else {
          tipDotRef.current.visible = false
        }
      }
    }

    // Slow horizontal drift on billboard clouds
    if (cloudGroupRef.current && !reducedMotion) {
      const children = cloudGroupRef.current.children
      for (let i = 0; i < children.length; i++) {
        const node = cloudNodes[i]
        if (node) {
          children[i].position.x = node.pos[0] + Math.sin(t * node.speed * 4.0 + i) * 0.45
          children[i].lookAt(cam.position)
        }
      }
    }

    if (!clearedBoxRef.current) {
      clearedBoxRef.current = true
      setSelectionBox(null)
    }
  })

  const skyGeo = useMemo(() => new THREE.SphereGeometry(68, 28, 20), [])
  const pageGeo = useMemo(() => new THREE.BoxGeometry(1.6, 0.085, 0.9), [])

  useEffect(() => {
    return () => {
      skyGeo.dispose()
      pageGeo.dispose()
    }
  }, [skyGeo, pageGeo])

  return (
    <>
      <fog attach="fog" args={['#E7D3BE', 70, 220]} />

      {/* Sky dome: zenith #2F6BAD -> horizon #BECAD5 */}
      <mesh geometry={skyGeo}>
        <shaderMaterial
          side={THREE.BackSide}
          depthWrite={false}
          vertexShader={GRADIENT_SKY_VERTEX}
          fragmentShader={GRADIENT_SKY_FRAGMENT}
          uniforms={skyUniforms}
        />
      </mesh>

      {/* Sunrise illumination */}
      <ambientLight intensity={0.28} color="#DCE7F3" />
      <hemisphereLight args={['#B9D3EE', '#8A8178', 0.34]} />
      <directionalLight
        ref={dirLightRef}
        position={[7, mapped.heightMeters + 6, 8]}
        intensity={2.1}
        color="#FFF0D6"
        castShadow={gpuTier !== 'low'}
        shadow-mapSize={[1024, 1024]}
      />

      {/* Wet reflective sunrise ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[90, 90]} />
        {/* A real mirror pass was blowing the plain out to white on the film grade.
            A wet stone material keeps the sunrise ground readable. */}
        <meshStandardMaterial color="#C4B5A4" roughness={0.32} metalness={0.28} />
      </mesh>

      {/* Large chart plate — the same curve, standing on the wet plain like the reference. */}
      {baseSlideTex && (
        <group ref={heroGroupRef} position={[3.15, 1.78, 0]}>
          <mesh position={[0, 0, -0.03]} castShadow>
            <boxGeometry args={[6.05, 3.46, 0.06]} />
            <meshStandardMaterial color="#E4DDD2" roughness={0.72} metalness={0.02} />
          </mesh>
          <mesh position={[0, 0, 0.02]}>
            <planeGeometry args={[5.9, 3.32]} />
            <meshBasicMaterial map={baseSlideTex} toneMapped={false} />
          </mesh>
        </group>
      )}

      {/* Tiny human silhouette for scale on the reflective plain. */}
      <group position={[-4.8, 0, 11]}>
        <mesh position={[0, 0.28, 0]}>
          <capsuleGeometry args={[0.07, 0.28, 3, 6]} />
          <meshBasicMaterial color="#1A1C22" />
        </mesh>
      </group>

      {/* Page stack grows out of the top of the chart after the pullback. */}
      <group ref={stackGroupRef} position={[3.15, 3.5, -0.4]} visible={false}>
        {pages.map((p, idx) => {
          const isTop = idx === pages.length - 1
          const edgeTex = labelTextures[p.labelSlot]
          return (
            <group key={idx} position={[p.offsetX, p.y, 0]} rotation={[0, p.rotY, 0]}>
              <mesh geometry={pageGeo} castShadow={idx % 3 === 0} receiveShadow>
                <meshStandardMaterial color="#F5F2EA" roughness={0.78} metalness={0.02} />
              </mesh>
              {/* Crisp front edge label plate ("Day N · $val" in Geist 500 #3A4456) */}
              {edgeTex && idx % 6 === 0 && (
                <mesh position={[0, 0.002, 0.452]}>
                  <planeGeometry args={[1.56, 0.075]} />
                  <meshBasicMaterial map={edgeTex} />
                </mesh>
              )}
              {isTop && unavailableTex && (
                <mesh position={[0, 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[1.56, 0.86]} />
                  <meshStandardMaterial map={unavailableTex} roughness={0.82} />
                </mesh>
              )}
            </group>
          )
        })}
      </group>

      {/* Glowing crimson 3D curve climbing the stack once the pages have risen. */}
      {curveResources && (
        <group ref={curveGroupRef} position={[0.4, 3.5, -0.15]} visible={false}>
          <mesh ref={tubeRef} geometry={curveResources.geo}>
            <meshStandardMaterial
              color="#E5372A"
              emissive="#E5372A"
              emissiveIntensity={1.6}
              roughness={0.28}
              toneMapped={false}
            />
          </mesh>
          <mesh ref={tipDotRef} visible={false}>
            <sphereGeometry args={[0.048, 16, 16]} />
            <meshStandardMaterial
              color="#FF6B5B"
              emissive="#E5372A"
              emissiveIntensity={2.1}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* Billboard cloud sea encircling mid/upper stack */}
      {cloudTex && (
        <group ref={cloudGroupRef}>
          {cloudNodes.map((c, idx) => (
            <mesh key={idx} position={c.pos}>
              <planeGeometry args={[c.scale, c.scale * 0.62]} />
              <meshBasicMaterial
                map={cloudTex}
                transparent
                opacity={c.opacity}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      )}

      <EffectComposer multisampling={0}>
        <Bloom
          intensity={gpuTier === 'low' ? 0 : 0.38}
          luminanceThreshold={1.1}
          luminanceSmoothing={0.25}
          mipmapBlur
        />
        <FilmGrade {...GRADES.tower} />
      </EffectComposer>
    </>
  )
}

/**
 * Pure G2 Unbounded 300 white headline + concise subline overlay over the rising stack,
 * with zero blurred cards or translucent dark scrims.
 */
export function TowerOverlay2D({ story }: { story: StoryJSON }) {
  const localTime = useFilmStore(s => s.sceneLocalTime)
  const aspect = useFilmStore(s => s.aspect)
  const setSelectionBox = useFilmStore(s => s.setSelectionBox)

  const mapped = useMemo(() => mapTowerData(story), [story])

  // Format rolling USD counter up during climb (2.5s..10.5s)
  const countK = smoother((localTime - 2.2) / 8.0)
  const shownUsd =
    mapped.variant === 'empty'
      ? '$0'
      : mapped.totalUsdRaw > 0
        ? formatUsd(mapped.totalUsdRaw * lerp(0.18, 1.0, countK))
        : mapped.totalUsdDisplay

  const sceneDuration = TOWER_SCENE.duration
  const headlineOpacity = clamp01((localTime - 1.4) / 0.9) * (1 - clamp01((localTime - (sceneDuration - 0.9)) / 0.7))
  const flashAlpha = clamp01((localTime - (sceneDuration - 0.65)) / 0.65)

  useEffect(() => {
    return () => setSelectionBox(null)
  }, [setSelectionBox])

  const secondaryLine =
    mapped.variant === 'normal' && mapped.change30dRaw !== null
      ? `30d ${mapped.change30dDisplay}.`
      : mapped.curveNote
        ? `${mapped.curveNote}.`
        : 'Current net balance.'

  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none overflow-hidden">
      {/* Pure G2 top-left headline directly on sky/cloud plate — zero backdrop-blur or card box */}
      <div
        className="absolute"
        style={{
          left: aspect === '9:16' ? '7%' : '6%',
          top: aspect === '9:16' ? '5%' : '9%',
          maxWidth: aspect === '9:16' ? '86%' : '46%',
          opacity: headlineOpacity,
          transform: `translateY(${(1 - clamp01((localTime - 1.4) / 0.9)) * 18}px)`,
        }}
      >
        <h2
          className="font-light tracking-[-0.025em] text-white tabular-nums"
          style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 300,
            fontSize:
              aspect === '9:16'
                ? 'clamp(28px, calc(64 / 1080 * 100cqw), 64px)'
                : 'clamp(32px, calc(80 / 1920 * 100cqw), 80px)',
            lineHeight: 1.05,
            textShadow: '0 2px 24px rgba(14, 26, 46, 0.42)',
          }}
        >
          {shownUsd}.
          <br />
          {secondaryLine}
        </h2>

        <p
          className="mt-3 text-white/85"
          style={{
            fontFamily: 'var(--font-sans)',
            fontWeight: 400,
            fontSize:
              aspect === '9:16'
                ? 'clamp(14px, calc(24 / 1080 * 100cqw), 24px)'
                : 'clamp(14px, calc(22 / 1920 * 100cqw), 22px)',
            lineHeight: 1.4,
            textShadow: '0 1px 12px rgba(14, 26, 46, 0.45)',
          }}
        >
          Today&apos;s holdings priced across 30 days.
        </p>
      </div>

      {/* Short warm dip into the boat horizon. A full beige wash used to hide the cut. */}
      {flashAlpha > 0 && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-30"
          style={{
            opacity: flashAlpha * 0.35,
            background: 'linear-gradient(to bottom, rgba(20,28,40,0) 20%, rgba(243,210,174,0.55) 100%)',
          }}
        />
      )}
    </div>
  )
}
