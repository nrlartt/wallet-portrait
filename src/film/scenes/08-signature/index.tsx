'use client'

import { MeshReflectorMaterial } from '@react-three/drei'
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
    if (reflectionMatRef.current) {
      reflectionMatRef.current.map = tex
      reflectionMatRef.current.needsUpdate = true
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

  // Slide fills roughly half the frame at the start and most of it by the dolly-in.
  const slideDims = useMemo(() => {
    if (aspect === '9:16') return { w: 1.35, h: 2.15, x: 0.05, y: 1.25, rotY: -0.12 }
    if (aspect === '1:1') return { w: 1.85, h: 1.55, x: 0.12, y: 0.95, rotY: -0.16 }
    return { w: 2.35, h: 1.32, x: 0.18, y: 0.92, rotY: -0.16 }
  }, [aspect])

  useFrame(({ camera, clock }) => {
    const cam = camera as THREE.PerspectiveCamera
    const localTime = clamp(masterTimeRef.current - SIGNATURE_SCENE.start, 0, SIGNATURE_SCENE.duration)
    const phase = evalSignaturePhase(localTime, mapped.verdictLine.length, reducedMotion)

    // Wide enough to keep the whole plate, the floor smear and the hills in frame.
    const camK = smoother(localTime / 12)
    const ar = aspectToNumber(aspect)
    const zMul = ar < 0.7 ? 1.22 : ar < 1.1 ? 1.1 : 1.0
    cam.position.set(
      lerp(ar < 0.7 ? -0.45 : -1.25, ar < 0.7 ? -0.2 : -0.72, camK),
      lerp(0.72, 0.8, camK),
      lerp(5.6, 4.05, camK) * zMul,
    )
    if (cam instanceof THREE.PerspectiveCamera) {
      cam.fov = ar < 0.7 ? 40 : 34
      cam.updateProjectionMatrix()
    }
    lookTargetRef.current.set(slideDims.x * 0.45, slideDims.y * 0.62, 0)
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
    if (tex && reflectionMatRef.current && reflectionMatRef.current.map !== tex) {
      reflectionMatRef.current.map = tex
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
      }
    }
  })

  return (
    <>
      <color attach="background" args={['#0B0D0E']} />
      <fogExp2 attach="fog" args={['#2A2C2C', 0.045]} />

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

      {/* Blurred mirror obsidian floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[120, 120]} />
        {gpuTier === 'low' ? (
          <meshStandardMaterial color="#0E0E0E" roughness={0.22} metalness={0.75} />
        ) : (
          <MeshReflectorMaterial
            blur={[600, 140]}
            resolution={gpuTier === 'high' ? 1024 : 512}
            mixBlur={1.35}
            mixStrength={3.4}
            roughness={0.28}
            depthScale={0.5}
            minDepthThreshold={0.4}
            maxDepthThreshold={1.4}
            color="#161616"
            metalness={0.55}
            mirror={0.92}
          />
        )}
      </mesh>

      {/* Emissive glowing slide standing right-of-centre */}
      <group position={[slideDims.x, slideDims.y, 0]} rotation={[0, slideDims.rotY, 0]}>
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

      {/* Floor smear in front of the plate. A vertical mirror sits under the floor and never shows. */}
      <mesh position={[slideDims.x, 0.012, 0.85]} rotation={[-Math.PI / 2, 0, slideDims.rotY]} renderOrder={3}>
        <planeGeometry args={[slideDims.w * 0.92, slideDims.h * 0.7]} />
        <meshBasicMaterial
          ref={reflectionMatRef}
          transparent
          opacity={0.28}
          color="#B7C0CA"
          depthWrite={false}
        />
      </mesh>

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
