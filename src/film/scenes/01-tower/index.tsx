'use client'

import { useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { formatUsd } from '@/src/story/format'
import type { StoryJSON } from '@/src/story/types'
import { aspectToNumber } from '../../camera/fitCamera'
import { applyCameraLife, clamp, lerp, smoother } from '../../ease'
import { FilmGrade, GRADES } from '../../post/FilmGrade'
import { SALT_FLAT_FRAGMENT, SALT_FLAT_VERTEX, TOWER_SKY_FRAGMENT, TOWER_SKY_VERTEX } from '../../shaders/towerPlain.glsl'
import { useFilmStore } from '../../store'
import { useSceneLocal } from '../../useSceneLocal'
import { SCENES } from '../../timeline'
import { clamp01 } from '../../utils/color'
import { resolveCssFontFamily } from '../00-report/slideCanvas'
import { mapTowerData } from './mapping'

const TOWER_SCENE = SCENES[1]

function drawTowerPage(
  canvas: HTMLCanvasElement,
  points: Array<{ usd: number }> | null,
  note: string | null,
  sans: string,
): void {
  canvas.width = 1024
  canvas.height = 1408
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#F4F0E8'
  ctx.fillRect(0, 0, 1024, 1408)

  ctx.fillStyle = '#1C1E24'
  ctx.font = `500 54px ${sans}, Arial, sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText('30-day value', 78, 86)

  ctx.fillStyle = '#8A8175'
  ctx.font = `400 24px ${sans}, Arial, sans-serif`
  ctx.fillText(note ?? 'Priced holdings, linear scale', 78, 156)

  const pts = points && points.length >= 2 ? points : null
  if (!pts) {
    ctx.fillStyle = '#6A7485'
    ctx.font = `400 36px ${sans}, Arial, sans-serif`
    ctx.textAlign = 'center'
    ctx.fillText(note ?? 'History unavailable', 512, 700)
  } else {
    const px = 110
    const py = 250
    const pw = 800
    const ph = 920
    ctx.strokeStyle = 'rgba(26, 28, 34, 0.10)'
    ctx.lineWidth = 2
    for (let i = 0; i <= 4; i++) {
      const gy = py + (i / 4) * ph
      ctx.beginPath()
      ctx.moveTo(px, gy)
      ctx.lineTo(px + pw, gy)
      ctx.stroke()
    }
    const minV = Math.min(...pts.map(p => p.usd))
    const maxV = Math.max(...pts.map(p => p.usd), minV + 1)
    const label = (v: number) => (Math.abs(v) >= 1000 ? `$${Math.round(v).toLocaleString('en-US')}` : `$${v.toFixed(0)}`)
    ctx.fillStyle = '#8A8175'
    ctx.font = '400 22px Arial, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(label(maxV), px - 14, py - 6)
    ctx.fillText(label(minV), px - 14, py + ph - 6)

    ctx.strokeStyle = '#E5372A'
    ctx.lineWidth = 7
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.beginPath()
    let lastX = px
    let lastY = py + ph
    pts.forEach((p, i) => {
      const x = px + (i / (pts.length - 1)) * pw
      const y = py + ph - ((p.usd - minV) / (maxV - minV)) * ph * 0.88 - ph * 0.05
      lastX = x
      lastY = y
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.stroke()
    ctx.fillStyle = '#E5372A'
    ctx.beginPath()
    ctx.arc(lastX, lastY, 9, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.fillStyle = '#9A9186'
  ctx.font = '400 22px Arial, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText('30', 960, 1348)
}

function drawFlap(canvas: HTMLCanvasElement, sans: string): void {
  canvas.width = 1024
  canvas.height = 420
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#F7F3EB'
  ctx.fillRect(0, 0, 1024, 420)
  ctx.strokeStyle = 'rgba(26, 28, 34, 0.08)'
  ctx.lineWidth = 2
  for (let i = 1; i <= 3; i++) {
    const y = 70 + i * 80
    ctx.beginPath()
    ctx.moveTo(78, y)
    ctx.lineTo(940, y)
    ctx.stroke()
  }
  ctx.fillStyle = '#C5BEB4'
  ctx.font = `400 28px ${sans}, Arial, sans-serif`
  ctx.textAlign = 'left'
  ctx.fillText('30-day value', 78, 64)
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
  const setDebugMapping = useFilmStore(s => s.setDebugMapping)
  const { gl, scene } = useThree()

  const mapped = useMemo(() => mapTowerData(story), [story])
  useEffect(() => {
    setDebugMapping(mapped.debugText)
  }, [mapped.debugText, setDebugMapping])

  const portrait = aspect === '9:16'
  const pageW = portrait ? 2.7 : 3.7
  const pageH = portrait ? 4.15 : 4.55
  const pageX = portrait ? 0.05 : 1.7

  const pageTex = useMemo(() => {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    const sans = resolveCssFontFamily('--font-sans', 'sans-serif')
    drawTowerPage(canvas, story.curve30d.points, mapped.curveNote, sans)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    return tex
  }, [mapped.curveNote, story.curve30d.points])

  const flapTex = useMemo(() => {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    const sans = resolveCssFontFamily('--font-sans', 'sans-serif')
    drawFlap(canvas, sans)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }, [])

  const refl = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(512, 288, { depthBuffer: true, samples: 0 })
    rt.texture.minFilter = THREE.LinearFilter
    rt.texture.magFilter = THREE.LinearFilter
    rt.texture.generateMipmaps = false
    const cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 400)
    const proj = new THREE.Matrix4()
    const scratch = {
      camPos: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      up: new THREE.Vector3(),
      look: new THREE.Vector3(),
      reflPos: new THREE.Vector3(),
      rot: new THREE.Matrix4(),
    }
    return { rt, cam, proj, scratch }
  }, [])

  const sunDir = useMemo(() => new THREE.Vector3(0.72, 0.16, -0.28).normalize(), [])
  const skyUniforms = useMemo(() => ({ uTime: { value: 0 }, uSunDir: { value: sunDir } }), [sunDir])
  const floorUniforms = useMemo(
    () => ({
      uRefl: { value: refl.rt.texture },
      uReflProj: { value: refl.proj },
      uCam: { value: new THREE.Vector3() },
    }),
    [refl],
  )

  const skyRef = useRef<THREE.Mesh>(null)
  const floorRef = useRef<THREE.Mesh>(null)
  const lookRef = useRef(new THREE.Vector3())
  const clearedRef = useRef(false)

  useEffect(() => {
    return () => {
      pageTex?.dispose()
      flapTex?.dispose()
      refl.rt.dispose()
    }
  }, [flapTex, pageTex, refl])

  useFrame(({ camera }) => {
    const cam = camera as THREE.PerspectiveCamera
    const t = clamp(masterTimeRef.current - TOWER_SCENE.start, 0, TOWER_SCENE.duration)
    const portraitNow = aspectToNumber(aspect) < 0.7
    skyUniforms.uTime.value = reducedMotion ? 0 : t

    let cx = portraitNow ? 0.05 : -5.2
    let cy = portraitNow ? 1.7 : 1.45
    let cz = portraitNow ? 8.6 : 9.4
    let lx = pageX
    let ly = portraitNow ? 2.15 : 2.35
    let fov = portraitNow ? 36 : 30

    if (reducedMotion) {
      cx = portraitNow ? 0.0 : -4.6
      cy = portraitNow ? 2.15 : 2.05
      cz = portraitNow ? 9.2 : 11.2
      ly = portraitNow ? 1.85 : 1.65
    } else if (t < 5) {
      const k0 = smoother(t / 5)
      cx = portraitNow ? lerp(0.15, 0.02, k0) : lerp(-1.6, -3.4, k0)
      cy = portraitNow ? lerp(2.55, 2.25, k0) : lerp(2.7, 2.25, k0)
      cz = portraitNow ? lerp(6.8, 8.2, k0) : lerp(7.2, 9.4, k0)
      ly = portraitNow ? 2.15 : lerp(2.35, 1.9, k0)
      fov = portraitNow ? lerp(34, 36, k0) : lerp(28, 31, k0)
    } else if (t < 11) {
      const k1 = smoother((t - 5) / 6)
      cx = portraitNow ? lerp(0.02, -0.05, k1) : lerp(-3.4, -4.8, k1)
      cy = portraitNow ? lerp(2.25, 2.05, k1) : lerp(2.25, 2.0, k1)
      cz = portraitNow ? lerp(8.2, 9.4, k1) : lerp(9.4, 11.4, k1)
      ly = portraitNow ? lerp(2.15, 1.8, k1) : lerp(1.9, 1.6, k1)
      fov = portraitNow ? lerp(36, 38, k1) : lerp(31, 33, k1)
    } else {
      const k2 = smoother((t - 11) / 5)
      cx = portraitNow ? lerp(-0.05, 0.15, k2) : lerp(-4.8, -0.8, k2)
      cy = portraitNow ? lerp(2.05, 2.4, k2) : lerp(2.0, 2.55, k2)
      cz = portraitNow ? lerp(9.4, 6.6, k2) : lerp(11.4, 6.4, k2)
      lx = portraitNow ? pageX : lerp(pageX, pageX + 0.35, k2)
      ly = portraitNow ? lerp(1.8, 2.3, k2) : lerp(1.6, 2.35, k2)
      fov = portraitNow ? lerp(38, 36, k2) : lerp(33, 30, k2)
    }

    cam.position.set(cx, cy, cz)
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    lookRef.current.set(lx, ly, 0)
    cam.lookAt(lookRef.current)
    applyCameraLife(cam, t, reducedMotion)
    cam.updateMatrixWorld()
    if (skyRef.current) skyRef.current.position.copy(cam.position)

    const floor = floorRef.current
    if (floor && skyRef.current) {
      floor.visible = false
      const s = refl.scratch
      cam.getWorldPosition(s.camPos)
      s.rot.extractRotation(cam.matrixWorld)
      s.dir.set(0, 0, -1).applyMatrix4(s.rot)
      s.up.set(0, 1, 0).applyMatrix4(s.rot)
      s.reflPos.copy(s.camPos)
      s.reflPos.y = -s.camPos.y
      s.dir.y = -s.dir.y
      s.up.y = -s.up.y
      s.look.copy(s.reflPos).add(s.dir)
      refl.cam.fov = cam.fov
      refl.cam.aspect = cam.aspect
      refl.cam.near = cam.near
      refl.cam.far = cam.far
      refl.cam.position.copy(s.reflPos)
      refl.cam.up.copy(s.up)
      refl.cam.lookAt(s.look)
      refl.cam.updateProjectionMatrix()
      refl.cam.updateMatrixWorld()
      refl.proj.multiplyMatrices(refl.cam.projectionMatrix, refl.cam.matrixWorldInverse)
      skyRef.current.position.copy(refl.cam.position)
      const prev = gl.getRenderTarget()
      gl.setRenderTarget(refl.rt)
      gl.clear()
      gl.render(scene, refl.cam)
      gl.setRenderTarget(prev)
      skyRef.current.position.copy(cam.position)
      floor.visible = true
      floorUniforms.uCam.value.copy(s.camPos)
    }

    if (!clearedRef.current) clearedRef.current = true
  })

  const birds = useMemo(
    () => [
      [-7.2, 4.4, -14],
      [-6.2, 4.7, -16],
      [-8.4, 4.1, -12],
      [-5.4, 4.9, -18],
      [-7.8, 5.1, -17],
    ],
    [],
  )

  return (
    <>
      <color attach="background" args={['#8EBFDF']} />
      <mesh ref={skyRef}>
        <sphereGeometry args={[180, 48, 32]} />
        <shaderMaterial
          side={THREE.BackSide}
          depthWrite={false}
          vertexShader={TOWER_SKY_VERTEX}
          fragmentShader={TOWER_SKY_FRAGMENT}
          uniforms={skyUniforms}
        />
      </mesh>

      <ambientLight intensity={0.35} color="#D5E4F2" />
      <hemisphereLight args={['#9EC0DE', '#CDB8A2', 0.35]} />
      <directionalLight position={[sunDir.x * 30, sunDir.y * 30, sunDir.z * 30]} intensity={1.15} color="#FFF4E6" />

      <mesh ref={floorRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[400, 400]} />
        <shaderMaterial
          vertexShader={SALT_FLAT_VERTEX}
          fragmentShader={SALT_FLAT_FRAGMENT}
          uniforms={floorUniforms}
        />
      </mesh>

      {pageTex && flapTex && (
        <group position={[pageX, pageH, 0]} rotation={[0, portrait ? -0.06 : -0.16, 0]}>
          <mesh position={[0, -pageH / 2, 0]}>
            <planeGeometry args={[pageW, pageH]} />
            <meshBasicMaterial map={pageTex} toneMapped />
          </mesh>
          <mesh position={[pageW / 2, -pageH / 2, -0.01]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[0.02, pageH]} />
            <meshBasicMaterial color="#E7E0D4" />
          </mesh>
          <group rotation={[-1.08, 0.02, 0.03]}>
            <mesh position={[0, 0.72, 0]}>
              <planeGeometry args={[pageW, 1.44]} />
              <meshBasicMaterial map={flapTex} side={THREE.DoubleSide} />
            </mesh>
          </group>
        </group>
      )}

      <group position={[portrait ? -1.35 : -5.2, 0, portrait ? 4.6 : 7.2]} scale={0.28}>
        <mesh position={[0, 0.55, 0]}>
          <capsuleGeometry args={[0.16, 0.55, 3, 6]} />
          <meshBasicMaterial color="#1A1C22" />
        </mesh>
      </group>

      {birds.map((p, i) => (
        <mesh key={i} position={p as [number, number, number]} rotation={[0, 0.4, 0]} scale={0.16}>
          <planeGeometry args={[1.1, 0.18]} />
          <meshBasicMaterial color="#2A3340" side={THREE.DoubleSide} />
        </mesh>
      ))}

      <EffectComposer multisampling={0}>
        <Bloom intensity={gpuTier === 'low' ? 0 : 0.05} luminanceThreshold={1.05} luminanceSmoothing={0.3} mipmapBlur />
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
  const localTime = useSceneLocal('tower')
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
          left: aspect === '9:16' ? '7%' : '5%',
          top: aspect === '9:16' ? '4.5%' : '8%',
          maxWidth: aspect === '9:16' ? '84%' : '34%',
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
                : 'clamp(28px, calc(64 / 1920 * 100cqw), 64px)',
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
    </div>
  )
}
