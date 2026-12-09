'use client'

import { useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import type { StoryJSON } from '@/src/story/types'
import { aspectToNumber } from '../../camera/fitCamera'
import { applyCameraLife, clamp, lerp, smoother } from '../../ease'
import { FilmGrade, GRADES } from '../../post/FilmGrade'
import { useFilmStore } from '../../store'
import { SCENES } from '../../timeline'
import { resolveCssFontFamily } from '../00-report/slideCanvas'
import { mapSignatureData } from './mapping'
import { drawSignatureSlide, getSignatureCanvasDims } from './signatureCanvas'
import { evalSignaturePhase } from './timeline'

const SIGNATURE_SCENE = SCENES[8] // start 96, duration 16
let rectAreaInitDone = false

function ensureRectAreaLight(): void {
  if (rectAreaInitDone || typeof window === 'undefined') return
  RectAreaLightUniformsLib.init()
  rectAreaInitDone = true
}

/**
 * Generates distant low horizon ridge silhouette geometry catching the obsidian fog.
 */
function buildHorizonHillsGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = []
  const span = 52
  const segs = 48
  pts.push(new THREE.Vector2(-span, 0))
  for (let i = 0; i <= segs; i++) {
    const t = i / segs
    const x = lerp(-span, span, t)
    const h =
      0.55 +
      Math.sin(t * Math.PI * 3.1) * 0.42 +
      Math.cos(t * Math.PI * 6.7 + 0.4) * 0.22 +
      Math.sin(t * Math.PI * 1.3) * 0.3
    pts.push(new THREE.Vector2(x, Math.max(0.15, h)))
  }
  pts.push(new THREE.Vector2(span, 0))
  const shape = new THREE.Shape(pts)
  return new THREE.ShapeGeometry(shape)
}

export function SignatureScene3D({
  story,
  masterTimeRef,
}: {
  story: StoryJSON
  masterTimeRef: React.MutableRefObject<number>
}) {
  const aspect = useFilmStore(s => s.aspect)
  const gpuTier = useFilmStore(s => s.gpuTier)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const sealedSig = useFilmStore(s => s.sealedSig)
  const setDebugMapping = useFilmStore(s => s.setDebugMapping)
  const setSelectionBox = useFilmStore(s => s.setSelectionBox)

  const mapped = useMemo(() => mapSignatureData(story), [story])

  useEffect(() => {
    setDebugMapping(`signature ${mapped.addressShort} | "${mapped.verdictLine}"`)
  }, [mapped.addressShort, mapped.verdictLine, setDebugMapping])

  ensureRectAreaLight()

  useEffect(() => {
    return () => setSelectionBox(null)
  }, [setSelectionBox])

  const slideMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const reflectionMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const slideGroupRef = useRef<THREE.Group>(null)
  const mirrorGroupRef = useRef<THREE.Group>(null)
  const slideTexRef = useRef<THREE.CanvasTexture | null>(null)
  const slideCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const fontsRef = useRef<{ inter: string; serif: string; mono: string } | null>(null)

  const hillsGeo = useMemo(() => buildHorizonHillsGeometry(), [])

  useEffect(() => {
    if (typeof document === 'undefined') return
    const dims = getSignatureCanvasDims(aspect)
    const canvas = document.createElement('canvas')
    canvas.width = dims.width
    canvas.height = dims.height
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    slideCanvasRef.current = canvas
    slideTexRef.current = tex
    if (!fontsRef.current) {
      fontsRef.current = {
        inter: resolveCssFontFamily('--font-sans', 'sans-serif'),
        serif: resolveCssFontFamily('--font-serif', 'Georgia, serif'),
        mono: resolveCssFontFamily('--font-mono', 'monospace'),
      }
    }
    if (slideMatRef.current) {
      slideMatRef.current.map = tex
      slideMatRef.current.needsUpdate = true
    }

    return () => {
      tex.dispose()
      if (slideTexRef.current === tex) slideTexRef.current = null
    }
  }, [aspect])

  useEffect(() => {
    return () => {
      hillsGeo.dispose()
    }
  }, [hillsGeo])

  const lookTargetRef = useRef(new THREE.Vector3(0.15, 0.62, 0))
  const lastDrawKeyRef = useRef('')
  const lastBoxKeyRef = useRef('')
  const reflection = useMemo(() => {
    if (typeof document === 'undefined') return null
    const c = document.createElement('canvas')
    c.width = 768
    c.height = 512
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return { canvas: c, tex }
  }, [])

  // Slide fills roughly half the frame at the start and most of it by the dolly-in.
  const slideDims = useMemo(() => {
    // Bottom edge sits on the floor so the mirror reads as a contact reflection.
    if (aspect === '9:16') return { w: 0.86, h: 1.48, x: 0, y: 0.76, rotY: -0.04 }
    if (aspect === '1:1') return { w: 1.85, h: 1.55, x: 0.12, y: 0.795, rotY: -0.16 }
    return { w: 2.35, h: 1.32, x: 0.18, y: 0.68, rotY: -0.16 }
  }, [aspect])

  useFrame(({ camera, clock }) => {
    const cam = camera as THREE.PerspectiveCamera
    const localTime = clamp(masterTimeRef.current - SIGNATURE_SCENE.start, 0, SIGNATURE_SCENE.duration)
    const phase = evalSignaturePhase(localTime, mapped.verdictLine.length, reducedMotion)

    // Wide enough to keep the whole plate, the floor smear and the hills in frame.
    const camK = smoother(localTime / 12)
    const ar = aspectToNumber(aspect)
    const portrait = ar < 0.7
    const zMul = portrait ? 1 : ar < 1.1 ? 1.1 : 1.0
    const raw = masterTimeRef.current - SIGNATURE_SCENE.start
    const slideIn = reducedMotion ? 1 : smoother(clamp((raw + 1.15) / 1.9, 0, 1))
    const slideX = lerp(portrait ? 1.35 : 3.45, slideDims.x, slideIn)
    if (slideGroupRef.current) slideGroupRef.current.position.set(slideX, slideDims.y, 0)
    if (mirrorGroupRef.current) mirrorGroupRef.current.position.set(slideX, 0.02, 0)
    cam.position.set(
      lerp(portrait ? 0.02 : -1.05, portrait ? 0.0 : -0.55, camK),
      lerp(portrait ? 1.22 : 0.52, portrait ? 1.28 : 0.6, camK),
      lerp(portrait ? 8.2 : 5.8, portrait ? 7.2 : 4.2, camK) * zMul,
    )
    if (cam instanceof THREE.PerspectiveCamera) {
      cam.fov = portrait ? 33 : 34
      cam.updateProjectionMatrix()
    }
    lookTargetRef.current.set(slideX * 0.45, portrait ? 0.58 : slideDims.y * 0.35, portrait ? 0.25 : 0.15)
    cam.lookAt(lookTargetRef.current)
    applyCameraLife(cam, clock.getElapsedTime(), reducedMotion)

    if (lastBoxKeyRef.current !== 'cleared') {
      lastBoxKeyRef.current = 'cleared'
      setSelectionBox(null)
    }

    // Redraw glowing slide CanvasTexture only when typed chars, blink state, or seal changes
    const canvas = slideCanvasRef.current
    const tex = slideTexRef.current
    const fonts = fontsRef.current
    if (reflection && reflectionMatRef.current && reflectionMatRef.current.map !== reflection.tex) {
      reflectionMatRef.current.map = reflection.tex
      reflectionMatRef.current.needsUpdate = true
    }
    if (canvas && tex && fonts) {
      const cursorOn = Math.floor(localTime * 2) % 2 === 0 || phase.typingActive
      const sealed = Boolean(sealedSig)
      const key = `${tex.uuid}:${aspect}:${phase.typedCount}:${cursorOn}:${sealed}`
      if (key !== lastDrawKeyRef.current) {
        lastDrawKeyRef.current = key
        drawSignatureSlide(canvas, {
          aspect,
          addressShort: mapped.addressShort,
          verdictLine: mapped.verdictLine,
          typedCount: phase.typedCount,
          cursorVisible: cursorOn,
          dateDisplay: mapped.dateDisplay,
          sealed,
          pattern: story.signaturePattern,
          interFamily: fonts.inter,
          serifFamily: fonts.serif,
          monoFamily: fonts.mono,
        })
        tex.needsUpdate = true
        const mirror = reflection
        if (mirror) {
          const ctx = mirror.canvas.getContext('2d')
          if (ctx) {
            const w = mirror.canvas.width
            const h = mirror.canvas.height
            ctx.clearRect(0, 0, w, h)
            ctx.save()
            // Flip so the slide's bottom edge sits against the card, then smear it into streaks.
            ctx.filter = 'blur(9px)'
            ctx.translate(0, h * 0.7)
            ctx.scale(1, -1.05)
            ctx.globalAlpha = 0.8
            ctx.drawImage(canvas, 0, 0, w, h * 0.66)
            ctx.restore()
            ctx.save()
            ctx.filter = 'blur(14px)'
            for (let i = 1; i <= 7; i++) {
              ctx.globalAlpha = 0.12 * (1 - i / 8)
              ctx.translate(0, h * 0.62)
              ctx.scale(1, -1.15)
              ctx.drawImage(canvas, 0, i * (h / 12), w, h * 0.55)
              ctx.setTransform(1, 0, 0, 1, 0, 0)
            }
            ctx.restore()
            ctx.globalAlpha = 1
            ctx.globalCompositeOperation = 'source-atop'
            ctx.fillStyle = 'rgba(50, 58, 66, 0.18)'
            ctx.fillRect(0, 0, w, h)
            ctx.globalCompositeOperation = 'destination-in'
            const fade = ctx.createLinearGradient(0, 0, 0, h)
            fade.addColorStop(0, 'rgba(0,0,0,0.78)')
            fade.addColorStop(0.4, 'rgba(0,0,0,0.42)')
            fade.addColorStop(0.72, 'rgba(0,0,0,0.14)')
            fade.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = fade
            ctx.fillRect(0, 0, w, h)
            const sides = ctx.createLinearGradient(0, 0, w, 0)
            sides.addColorStop(0, 'rgba(0,0,0,0)')
            sides.addColorStop(0.08, 'rgba(0,0,0,1)')
            sides.addColorStop(0.92, 'rgba(0,0,0,1)')
            sides.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = sides
            ctx.fillRect(0, 0, w, h)
            ctx.globalCompositeOperation = 'source-over'
            mirror.tex.needsUpdate = true
          }
        }
      }
    }
  })

  return (
    <>
      <color attach="background" args={['#0B0D0E']} />
      <fogExp2 attach="fog" args={['#1A1E22', 0.02]} />

      {/* Ultra-minimal ambient so the glowing slide RectAreaLight rules the mirror reflection */}
      <ambientLight intensity={0.08} color="#DCE4EC" />

      {/* Single RectAreaLight aligned with the glowing emissive slide */}
      <rectAreaLight
        color="#FFF6E8"
        intensity={6}
        width={slideDims.w}
        height={slideDims.h}
        position={[slideDims.x, slideDims.y, 0.04]}
        rotation={[0, slideDims.rotY, 0]}
      />

      {/* Horizon band so the void reads as a dark landscape, not an empty clear color. */}
      <mesh position={[0, 1.6, -9]} renderOrder={-2}>
        <planeGeometry args={[48, 10]} />
        <meshBasicMaterial color="#1A1F26" />
      </mesh>
      <mesh geometry={hillsGeo} position={[0, 0.15, -7.2]} scale={[1.1, 1.6, 1]}>
        <meshBasicMaterial color="#0C0E12" side={THREE.DoubleSide} />
      </mesh>

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial color="#101216" roughness={0.72} metalness={0.18} />
      </mesh>

      {/* Emissive glowing slide standing right-of-centre */}
      <group ref={slideGroupRef} rotation={[0, slideDims.rotY, 0]}>
        <mesh position={[0, 0, -0.015]}>
          <boxGeometry args={[slideDims.w + 0.03, slideDims.h + 0.03, 0.02]} />
          <meshStandardMaterial color="#191B20" roughness={0.65} metalness={0.2} />
        </mesh>
        <mesh position={[0, 0, 0.002]}>
          <planeGeometry args={[slideDims.w, slideDims.h]} />
          <meshBasicMaterial
            ref={slideMatRef}
            color={[1.22, 1.22, 1.22]}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Floor mirror: a blurred smear lying on the ground, sharpest where it meets the slide. */}
      <group ref={mirrorGroupRef} rotation={[0, slideDims.rotY, 0]}>
      <mesh
        position={[0, 0, slideDims.h * 0.68]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={4}
      >
        <planeGeometry args={[slideDims.w * 1.4, slideDims.h * 1.5]} />
        <meshBasicMaterial
          ref={reflectionMatRef}
          transparent
          opacity={1}
          depthWrite={false}
          toneMapped={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      </group>

      <EffectComposer multisampling={0}>
        <Bloom
          intensity={gpuTier === 'low' ? 0 : 0.45}
          luminanceThreshold={1.0}
          luminanceSmoothing={0.25}
          mipmapBlur
        />
        <FilmGrade {...GRADES.signature} />
      </EffectComposer>
    </>
  )
}
