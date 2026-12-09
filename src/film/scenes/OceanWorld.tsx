'use client'

import { useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { COLORS } from '@/src/config/constants'
import type { StoryJSON } from '@/src/story/types'
import { applyCameraLife, io3, k, smoother } from '../ease'
import { FilmGrade, GRADES } from '../post/FilmGrade'
import { ALGAE_FRAGMENT, ALGAE_VERTEX } from '../shaders/algae.glsl'
import {
  BOAT_SEA_FRAGMENT,
  BOAT_SEA_VERTEX,
  BOAT_SKY_FRAGMENT,
  BOAT_SKY_VERTEX,
  evalBoatHeight,
} from '../shaders/boatSea.glsl'
import { CAUSTICS_FRAGMENT, CAUSTICS_VERTEX } from '../shaders/caustics.glsl'
import {
  evalGerstnerHeight,
  GERSTNER_OCEAN_FRAGMENT,
  GERSTNER_OCEAN_VERTEX,
} from '../shaders/gerstnerOcean.glsl'
import { GOD_RAYS_FRAGMENT, GOD_RAYS_VERTEX } from '../shaders/godRays.glsl'
import { OCEAN_SKY_FRAGMENT, OCEAN_SKY_VERTEX } from '../shaders/oceanSky.glsl'
import { PAGE_CURL_FRAGMENT, PAGE_CURL_VERTEX } from '../shaders/pageCurl.glsl'
import {
  UNDERWATER_SURFACE_FRAGMENT,
  UNDERWATER_SURFACE_VERTEX,
} from '../shaders/underwaterSurface.glsl'
import { useFilmStore } from '../store'
import { clamp01, lerp, projectWorldPointToStagePct } from '../utils/color'
import { drawAgendaChartSlide, resolveCssFontFamily } from './00-report/slideCanvas'
import { AnchorChain } from './02-boat/anchorChain'
import {
  createBoatCreaseGeometry,
  createFoldedSquareGeometry,
  createPaperBoatGeometry,
  createPaperNormalTexture,
  drawSailDecal,
} from './02-boat/boatGeometry'
import { mapBoatData } from './02-boat/mapping'
import { mapSurfaceData, type ProjectedSurfaceLabel } from './03-surface/mapping'
import { mapDeepData } from './04-deep/mapping'

export interface OceanHudSnapshot {
  waterlinePct: number
  labels: ProjectedSurfaceLabel[]
}

const hudListeners = new Set<(snap: OceanHudSnapshot) => void>()
export const oceanHudLatest: OceanHudSnapshot = { waterlinePct: 48, labels: [] }

export function subscribeOceanHud(fn: (snap: OceanHudSnapshot) => void): () => void {
  hudListeners.add(fn)
  fn(oceanHudLatest)
  return () => {
    hudListeners.delete(fn)
  }
}

function easeBackOut(t: number, overshoot = 1.4): number {
  const c1 = overshoot
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

function buildJitteredRockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453
    const j = 0.78 + (h - Math.floor(h)) * 0.44
    pos.setXYZ(i, x * j, y * (0.75 * j), z * j)
  }
  geo.computeVertexNormals()
  return geo
}

function buildEmptySignTexture(serifFamily: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 512
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#081E22'
    ctx.fillRect(0, 0, 1024, 512)
    ctx.strokeStyle = COLORS.foam
    ctx.lineWidth = 6
    ctx.strokeRect(18, 18, 988, 476)
    ctx.fillStyle = '#E6FAFA'
    ctx.font = `400 66px ${serifFamily}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('Nothing down here.', 512, 215)
    ctx.fillText('Clean wallet.', 512, 305)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function OceanWorld({
  story,
  masterTimeRef,
}: {
  story: StoryJSON
  masterTimeRef: React.MutableRefObject<number>
}) {
  const sceneId = useFilmStore(s => s.sceneId)
  const aspect = useFilmStore(s => s.aspect)
  const gpuTier = useFilmStore(s => s.gpuTier)
  const reducedMotion = useFilmStore(s => s.reducedMotion)
  const setSelectionBox = useFilmStore(s => s.setSelectionBox)
  const setDebugMapping = useFilmStore(s => s.setDebugMapping)

  const { gl } = useThree()

  const boatMap = useMemo(() => mapBoatData(story), [story])
  const surfMap = useMemo(() => mapSurfaceData(story), [story])
  const deepMap = useMemo(() => mapDeepData(story), [story])

  useEffect(() => {
    if (sceneId === 'boat') setDebugMapping(boatMap.debugText)
    else if (sceneId === 'surface') setDebugMapping(surfMap.debugText)
    else if (sceneId === 'deep') setDebugMapping(deepMap.debugText)
  }, [sceneId, boatMap.debugText, surfMap.debugText, deepMap.debugText, setDebugMapping])

  // Low sun, left of the boat, so the glitter path sits in the left half of frame.
  // Wallet 24h change still moves the disc, but it stays on the horizon.
  const sunDirVec = useMemo(() => {
    const elevDeg = Math.min(3.4, Math.max(2.4, boatMap.sunElevDeg * 0.03 + 2.6))
    const elev = THREE.MathUtils.degToRad(elevDeg)
    const azim = THREE.MathUtils.degToRad(-174)
    return new THREE.Vector3(
      Math.cos(elev) * Math.sin(azim),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(azim),
    ).normalize()
  }, [boatMap.sunElevDeg])

  // Chart page that folds into the paper boat across the tower -> boat boundary.
  const curlPage = useMemo(() => {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    const pts = story.curve30d.points ?? []
    const sans = resolveCssFontFamily('--font-sans', 'sans-serif')
    drawAgendaChartSlide(canvas, pts.length > 1 ? pts : [{ usd: 1 }, { usd: 1 }], sans, 'portrait')
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    const geo = new THREE.PlaneGeometry(3.7, 2.2, 72, 48)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uFold: { value: 0 },
        uMap: { value: tex },
      },
      vertexShader: PAGE_CURL_VERTEX,
      fragmentShader: PAGE_CURL_FRAGMENT,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    return { geo, mat, tex }
  }, [story])

  useEffect(() => {
    return () => {
      curlPage?.geo.dispose()
      curlPage?.mat.dispose()
      curlPage?.tex.dispose()
    }
  }, [curlPage])

  // Refs for mutable Three.js objects & instanced meshes
  const waterGroupRef = useRef<THREE.Group>(null)
  const seabedMeshRef = useRef<THREE.Mesh>(null)
  const gerstnerMeshRef = useRef<THREE.Mesh | null>(null)
  const gerstnerMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const boatGroupRef = useRef<THREE.Group>(null)
  const curlMeshRef = useRef<THREE.Mesh>(null)
  const chainAnchorRef = useRef<THREE.Group>(null)
  const ladderGroupRef = useRef<THREE.Group>(null)
  const flagMeshRef = useRef<THREE.Mesh>(null)
  const surfaceFleetRef = useRef<THREE.Group>(null)
  const surfaceBoatRefs = useRef<Array<THREE.Group | null>>([])
  const shallowsRefs = useRef<Array<THREE.Mesh | null>>([])
  const algaeMeshRef = useRef<THREE.InstancedMesh>(null)
  const rockMeshRef = useRef<THREE.InstancedMesh>(null)
  const snowPointsRef = useRef<THREE.Points>(null)
  const splashPointsRef = useRef<THREE.Points>(null)
  const skyMatRef = useRef<THREE.ShaderMaterial>(null)
  const legacySkyRef = useRef<THREE.Mesh>(null)
  const boatSkyRef = useRef<THREE.Mesh>(null)
  const boatSeaRef = useRef<THREE.Mesh>(null)
  const bowChainRef = useRef<THREE.InstancedMesh>(null)
  const bowDummyRef = useRef(new THREE.Object3D())
  const keyLightRef = useRef<THREE.DirectionalLight>(null)
  const hemiRef = useRef<THREE.HemisphereLight>(null)
  const underSurfaceMatRef = useRef<THREE.ShaderMaterial>(null)
  const causticsMatRef = useRef<THREE.ShaderMaterial>(null)
  const underWaterMeshRef = useRef<THREE.Mesh>(null)
  const underwaterCurtainRef = useRef<THREE.Mesh>(null)
  const sunShaftsGroupRef = useRef<THREE.Group>(null)
  const godRayMatRefs = useRef<Array<THREE.ShaderMaterial | null>>([])
  const bubblesMeshRef = useRef<THREE.InstancedMesh>(null)
  const buoysGroupRef = useRef<THREE.Group>(null)

  const boatHullMatRef = useRef<THREE.MeshPhysicalMaterial>(null)
  const sailDecalMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const creaseLineRef = useRef<THREE.LineSegments>(null)
  const emptySignMatRef = useRef<THREE.MeshBasicMaterial>(null)

  const boatGeoRef = useRef<THREE.BufferGeometry | null>(null)
  const squareGeoRef = useRef<THREE.BufferGeometry | null>(null)
  const algaeGeoRef = useRef<THREE.BufferGeometry | null>(null)
  const algaeMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const rockGeoRef = useRef<THREE.BufferGeometry | null>(null)

  // Persistent particle simulation states (deterministic or frame-stepped safely)
  const splashStateRef = useRef({
    positions: new Float32Array(220 * 3),
    velocities: new Float32Array(220 * 3),
    ages: new Float32Array(220).fill(99),
    cursor: 0,
    prevVelY: 0,
  })
  const snowStateRef = useRef({
    basePos: new Float32Array(600 * 3),
  })
  const lastSelKeyRef = useRef('')
  const lastHudEmitRef = useRef(0)
  const bubbleDummyRef = useRef(new THREE.Object3D())

  const skyUniforms = useMemo(
    () => ({
      uSunDir: { value: sunDirVec.clone() },
      uTime: { value: 0 },
    }),
    [sunDirVec],
  )
  // Boat chapter only. Restored to the legacy sun once the surface handoff begins.
  // Inside the cream band, right of the 16:9 headline and left of the boat.
  const boatSun = useMemo(() => new THREE.Vector3(-0.05, 0.030, -0.998).normalize(), [])
  // Portrait frame is narrow, so the disc sits left of the sail inside the cream band.
  const boatSunPort = useMemo(() => new THREE.Vector3(-0.09, 0.044, -0.995).normalize(), [])
  const horizonFog = useMemo(() => new THREE.Color('#E6D3B6'), [])
  const deepFog = useMemo(() => new THREE.Color(COLORS.tealDeep), [])
  const boatKeyColor = useMemo(() => new THREE.Color('#FFD7A2'), [])
  const legacyKeyColor = useMemo(() => new THREE.Color('#F3E6CC'), [])
  const hemiSky = useMemo(() => new THREE.Color('#8EA4B8'), [])
  const hemiGround = useMemo(() => new THREE.Color('#0B3A3E'), [])
  const boatHemiSky = useMemo(() => new THREE.Color('#C9D6E2'), [])
  const boatHemiGround = useMemo(() => new THREE.Color('#16383C'), [])
  const paperColor = useMemo(() => new THREE.Color('#FFFCF7'), [])
  const paperEmissive = useMemo(() => new THREE.Color('#F3EDE4'), [])
  const paperSheen = useMemo(() => new THREE.Color('#FFF4E4'), [])
  const hullColor = useMemo(() => new THREE.Color('#F4F1EA'), [])
  const hullEmissive = useMemo(() => new THREE.Color('#FFF1D8'), [])
  const boatSkyUniforms = useMemo(
    () => ({
      uSunDir: { value: boatSun.clone() },
      uTime: { value: 0 },
    }),
    [boatSun],
  )
  const boatSeaUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSunDir: { value: boatSun.clone() },
      uCam: { value: new THREE.Vector3() },
      uBoatXZ: { value: new THREE.Vector2() },
      uHullR: { value: 0.8 },
    }),
    [boatSun],
  )
  const bowGeo = useMemo(() => new THREE.TorusGeometry(0.034, 0.009, 6, 12), [])
  const bowMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#6E6258', roughness: 0.28, metalness: 0.86 }),
    [],
  )
  const causticsUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uCausticIntensity: { value: 0.6 },
      uCamPos: { value: new THREE.Vector3() },
    }),
    [],
  )
  const underSurfaceUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uSunDir: { value: sunDirVec.clone() },
    }),
    [sunDirVec],
  )
  const godRayUniformsList = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => ({
        uTime: { value: i * 0.7 },
        uOpacity: { value: 0.24 },
        uColor: { value: new THREE.Color('#6AF2EE') },
      })),
    [],
  )

  // 1. Setup Three.js procedural boat geometries, paper normal map, sail decal, and PMREM environment
  useEffect(() => {
    let alive = true
    const boatGeo = createPaperBoatGeometry()
    const creaseGeo = createBoatCreaseGeometry()
    const squareGeo = createFoldedSquareGeometry()
    const paperNormal = createPaperNormalTexture()
    const sailCanvas = document.createElement('canvas')
    const sailTex = new THREE.CanvasTexture(sailCanvas)
    sailTex.colorSpace = THREE.SRGBColorSpace

    boatGeoRef.current = boatGeo
    squareGeoRef.current = squareGeo

    if (boatGroupRef.current) {
      boatGroupRef.current.traverse(obj => {
        const m = obj as THREE.Mesh
        if (m.isMesh && (m.name === 'hull' || m.name === 'hull-reflection')) {
          m.geometry = boatGeo
        }
      })
    }
    if (surfaceFleetRef.current) {
      surfaceFleetRef.current.traverse(obj => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        if (mesh.name === 'mini-boat-hull') mesh.geometry = boatGeo
        else if (mesh.name === 'shallows-sq') mesh.geometry = squareGeo
      })
    }
    if (creaseLineRef.current) {
      creaseLineRef.current.geometry = creaseGeo
    }
    if (boatHullMatRef.current) {
      const hullMat = boatHullMatRef.current
      hullMat.normalMap = paperNormal
      hullMat.onBeforeCompile = shader => {
        shader.uniforms.uBoatRim = { value: 0 }
        shader.uniforms.uBoatSunView = { value: new THREE.Vector3(0, 1, 0) }
        shader.fragmentShader =
          'uniform float uBoatRim;\nuniform vec3 uBoatSunView;\n' + shader.fragmentShader
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          /* glsl */ `
            float sunNd = clamp(dot(normalize(normal), normalize(uBoatSunView)), 0.0, 1.0);
            float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
            float edge = pow(1.0 - facing, 1.8);
            outgoingLight += vec3(0.14, 0.15, 0.16) * uBoatRim;
            outgoingLight += vec3(1.7, 0.78, 0.22) * pow(sunNd, 0.4) * uBoatRim;
            outgoingLight += vec3(3.4, 1.5, 0.42) * edge * sunNd * uBoatRim;
            #include <opaque_fragment>
          `,
        )
        hullMat.userData.shader = shader
      }
      hullMat.needsUpdate = true
    }

    const paintSail = () => {
      if (!alive || boatMap.variant === 'empty') return
      const inter = resolveCssFontFamily('--font-inter', 'system-ui, sans-serif')
      const serif = resolveCssFontFamily('--font-serif', 'Georgia, serif')
      drawSailDecal(sailCanvas, boatMap.symbol, boatMap.shareDisplay, inter, serif)
      sailTex.needsUpdate = true
      if (sailDecalMatRef.current) {
        sailDecalMatRef.current.map = sailTex
        sailDecalMatRef.current.needsUpdate = true
      }
    }
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(paintSail)
    } else {
      paintSail()
    }

    // Generate single PMREM environment from sky dome for paper & water reflections
    let rootScene: THREE.Scene | null = null
    let cur: THREE.Object3D | null = waterGroupRef.current
    while (cur) {
      if ((cur as THREE.Scene).isScene) {
        rootScene = cur as THREE.Scene
        break
      }
      cur = cur.parent
    }
    const pmremGen = new THREE.PMREMGenerator(gl)
    const pmremScene = new THREE.Scene()
    const pmremSphere = new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          uSunDir: { value: sunDirVec.clone() },
          uTime: { value: 0 },
        },
        vertexShader: OCEAN_SKY_VERTEX,
        fragmentShader: OCEAN_SKY_FRAGMENT,
      }),
    )
    pmremScene.add(pmremSphere)
    const envTarget = pmremGen.fromScene(pmremScene, 0.04)
    const prevEnv = rootScene ? rootScene.environment : null
    if (rootScene) rootScene.environment = envTarget.texture
    pmremSphere.geometry.dispose()
    ;(pmremSphere.material as THREE.ShaderMaterial).dispose()
    pmremGen.dispose()

    // Empty sign canvas texture when no long-tail tokens exist
    let signTex: THREE.CanvasTexture | null = null
    if (surfMap.belowCount === 0) {
      const renderSign = () => {
        if (!alive) return
        const serif = resolveCssFontFamily('--font-serif', 'Georgia, serif')
        signTex = buildEmptySignTexture(serif)
        if (emptySignMatRef.current) {
          emptySignMatRef.current.map = signTex
          emptySignMatRef.current.needsUpdate = true
        }
      }
      if (typeof document !== 'undefined' && document.fonts) document.fonts.ready.then(renderSign)
      else renderSign()
    }

    return () => {
      alive = false
      if (rootScene) rootScene.environment = prevEnv
      envTarget.dispose()
      boatGeo.dispose()
      creaseGeo.dispose()
      squareGeo.dispose()
      paperNormal.dispose()
      sailTex.dispose()
      signTex?.dispose()
    }
  }, [boatMap.symbol, boatMap.shareDisplay, boatMap.variant, gl, sunDirVec, surfMap.belowCount])

  // 2. Mount Custom Gerstner Ocean on ALL tiers (192x192 High/Medium, 64x64 Low)
  useEffect(() => {
    const group = waterGroupRef.current
    if (!group) return

    const loader = new THREE.TextureLoader()
    const normalsTex = loader.load('/textures/waternormals.jpg', t => {
      t.wrapS = THREE.RepeatWrapping
      t.wrapT = THREE.RepeatWrapping
    })
    normalsTex.wrapS = THREE.RepeatWrapping
    normalsTex.wrapT = THREE.RepeatWrapping

    const segs = gpuTier === 'low' ? 64 : 192
    const geo = new THREE.PlaneGeometry(180, 180, segs, segs)
    geo.rotateX(-Math.PI / 2)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSeverity: { value: 0.2 },
        uSunDir: { value: sunDirVec.clone() },
        uCamPos: { value: new THREE.Vector3(0, 1, 10) },
        uBoatXZ: { value: new THREE.Vector2(1.5, 0.2) },
        uWakeDir: { value: new THREE.Vector2(0, -1) },
        uHullR: { value: 1.4 },
        uNormalMap: { value: normalsTex },
      },
      vertexShader: GERSTNER_OCEAN_VERTEX,
      fragmentShader: GERSTNER_OCEAN_FRAGMENT,
    })
    const mesh = new THREE.Mesh(geo, mat)
    group.add(mesh)
    gerstnerMeshRef.current = mesh
    gerstnerMatRef.current = mat

    return () => {
      group.remove(mesh)
      gerstnerMeshRef.current = null
      gerstnerMatRef.current = null
      geo.dispose()
      mat.dispose()
      normalsTex.dispose()
    }
  }, [gpuTier, sunDirVec])

  // 3. Populate Instanced Algae, Instanced Seabed Rocks, Marine Snow, & Sediment Points
  useEffect(() => {
    // 3a. Algae InstancedMesh
    const algaeGeo = new THREE.PlaneGeometry(0.14, 1, 1, 12)
    algaeGeo.translate(0, 0.5, 0) // anchor root at y = 0 -> tip y = 1
    algaeGeoRef.current = algaeGeo

    const algaeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
      },
      vertexShader: ALGAE_VERTEX,
      fragmentShader: ALGAE_FRAGMENT,
      side: THREE.DoubleSide,
    })
    algaeMatRef.current = algaeMat

    const countA = Math.max(1, surfMap.algae.length)
    const colArr = new Float32Array(countA * 3)
    const emArr = new Float32Array(countA)
    const seedArr = new Float32Array(countA)
    const dummy = new THREE.Object3D()

    if (algaeMeshRef.current && surfMap.algae.length > 0) {
      algaeMeshRef.current.geometry.dispose()
      algaeMeshRef.current.geometry = algaeGeo
      algaeMeshRef.current.material = algaeMat

      surfMap.algae.forEach((a, i) => {
        const clampedH = Math.min(a.height, Math.max(0.4, -0.55 - a.y))
        dummy.position.set(a.x, a.y, a.z)
        dummy.rotation.set(0, a.rotY, 0)
        dummy.scale.set(1, clampedH, 1)
        dummy.updateMatrix()
        algaeMeshRef.current!.setMatrixAt(i, dummy.matrix)
        colArr[i * 3] = a.colorRgb[0]
        colArr[i * 3 + 1] = a.colorRgb[1]
        colArr[i * 3 + 2] = a.colorRgb[2]
        emArr[i] = a.emissive
        seedArr[i] = a.seed
      })
      algaeGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colArr, 3))
      algaeGeo.setAttribute('aEmissive', new THREE.InstancedBufferAttribute(emArr, 1))
      algaeGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedArr, 1))
      algaeMeshRef.current.count = surfMap.algae.length
      algaeMeshRef.current.instanceMatrix.needsUpdate = true
    }

    // 3b. Seabed Rocks InstancedMesh
    const rockGeo = buildJitteredRockGeometry()
    rockGeoRef.current = rockGeo
    if (rockMeshRef.current && surfMap.rocks.length > 0) {
      rockMeshRef.current.geometry.dispose()
      rockMeshRef.current.geometry = rockGeo
      const color = new THREE.Color()
      surfMap.rocks.forEach((r, i) => {
        dummy.position.set(r.x, r.y, r.z)
        dummy.rotation.set(r.seed * 0.4, r.seed * 1.1, r.seed * 0.2)
        dummy.scale.setScalar(r.scale)
        dummy.updateMatrix()
        rockMeshRef.current!.setMatrixAt(i, dummy.matrix)
        color.setRGB(r.colorRgb[0], r.colorRgb[1], r.colorRgb[2])
        rockMeshRef.current!.setColorAt(i, color)
      })
      rockMeshRef.current.count = surfMap.rocks.length
      rockMeshRef.current.instanceMatrix.needsUpdate = true
      if (rockMeshRef.current.instanceColor) rockMeshRef.current.instanceColor.needsUpdate = true
    }

    // 3c. Marine snow deterministic field
    const snowCount = gpuTier === 'high' ? 600 : gpuTier === 'medium' ? 300 : 150
    const snowPos = new Float32Array(snowCount * 3)
    for (let i = 0; i < snowCount; i++) {
      const h1 = Math.sin(i * 19.31 + story.seed) * 43758.5453
      const h2 = Math.sin(i * 73.17 + story.seed * 2) * 43758.5453
      const h3 = Math.sin(i * 41.93 + story.seed * 3) * 43758.5453
      const rx = h1 - Math.floor(h1)
      const ry = h2 - Math.floor(h2)
      const rz = h3 - Math.floor(h3)
      snowPos[i * 3] = (rx - 0.5) * 18
      snowPos[i * 3 + 1] = -6.3 + ry * 6.1
      snowPos[i * 3 + 2] = (rz - 0.5) * 18
    }
    snowStateRef.current.basePos = new Float32Array(snowPos)
    if (snowPointsRef.current) {
      snowPointsRef.current.geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(snowPos, 3),
      )
    }

    // 3d. Splash geometry buffer
    if (splashPointsRef.current) {
      splashPointsRef.current.geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(splashStateRef.current.positions, 3),
      )
    }

    return () => {
      algaeGeo.dispose()
      algaeMat.dispose()
      rockGeo.dispose()
    }
  }, [surfMap.algae, surfMap.rocks, gpuTier, story.seed])

  useEffect(() => {
    return () => {
      bowGeo.dispose()
      bowMat.dispose()
    }
  }, [bowGeo, bowMat])

  // Aspect-fitted camera solver anchors per chapter
  const _lookVec = useMemo(() => new THREE.Vector3(), [])
  const _rimSun = useMemo(() => new THREE.Vector3(), [])
  const _bow = useMemo(() => new THREE.Vector3(), [])
  const _fwd = useMemo(() => new THREE.Vector3(), [])
  const _toCam = useMemo(() => new THREE.Vector3(), [])

  // Per-frame deterministic world + camera orchestration across 28.0s -> 63.0s
  useFrame((state, delta) => {
    const tMaster = masterTimeRef.current
    const cam = state.camera as THREE.PerspectiveCamera
    const isPortrait = aspect === '9:16'
    const isSquare = aspect === '1:1'

    const boatLocal = Math.max(0, tMaster - 28)
    const targetSeverity = Math.max(0.22, Math.min(1.0, boatMap.waterSpeed * 0.42 + 0.35))
    const waveSeverity =
      reducedMotion || tMaster < 28
        ? targetSeverity
        : tMaster < 42
          ? lerp(0.18, targetSeverity, k(boatLocal, 5.5, 8.5, io3))
          : targetSeverity

    // 1. Update Sky, Gerstner Ocean & Shader uniforms from master time
    if (gerstnerMatRef.current) {
      gerstnerMatRef.current.uniforms.uTime.value = tMaster * (0.75 + boatMap.waterSpeed * 0.35)
      gerstnerMatRef.current.uniforms.uSeverity.value = waveSeverity
      gerstnerMatRef.current.uniforms.uSunDir.value.copy(sunDirVec)
      gerstnerMatRef.current.uniforms.uCamPos.value.copy(cam.position)
    }
    if (gerstnerMeshRef.current) {
      gerstnerMeshRef.current.position.set(
        Math.round(cam.position.x * 4) / 4,
        0,
        Math.round(cam.position.z * 4) / 4,
      )
    }
    const boatLook = tMaster < 41.15
    const fog = state.scene.fog as THREE.FogExp2 | null
    if (fog && 'density' in fog) {
      if (boatLook) {
        fog.color.copy(horizonFog)
        // Aerial perspective is in the sea shader. Scene fog would wash the storm sky.
        fog.density = 0.00012
      } else {
        fog.color.copy(deepFog)
        const dive = smoother(clamp01((tMaster - 40.2) / 2.6))
        const sink = smoother(clamp01((tMaster - 52.4) / 1.8))
        fog.density = lerp(0.0004, 0.016, dive) * (1 - sink) + 0.085 * sink
      }
    }
    if (skyMatRef.current) {
      skyMatRef.current.uniforms.uTime.value = tMaster
      skyMatRef.current.uniforms.uSunDir.value.copy(sunDirVec)
    }
    const activeSun = boatLook ? (isPortrait ? boatSunPort : boatSun) : sunDirVec
    if (boatLook) {
      boatSkyUniforms.uSunDir.value.copy(activeSun)
      boatSeaUniforms.uSunDir.value.copy(activeSun)
    }
    if (keyLightRef.current) {
      const liftY = boatLook ? activeSun.y : Math.max(0.4, activeSun.y)
      keyLightRef.current.position.set(activeSun.x * 40, liftY * 40, activeSun.z * 40)
      keyLightRef.current.intensity = boatLook ? 9.5 : 3.1
      keyLightRef.current.color.copy(boatLook ? boatKeyColor : legacyKeyColor)
    }
    if (hemiRef.current) {
      hemiRef.current.color.copy(boatLook ? boatHemiSky : hemiSky)
      hemiRef.current.groundColor.copy(boatLook ? boatHemiGround : hemiGround)
      hemiRef.current.intensity = boatLook ? 1.25 : 0.42
    }
    if (legacySkyRef.current) legacySkyRef.current.visible = !boatLook
    if (boatSkyRef.current) {
      boatSkyRef.current.visible = boatLook
      boatSkyRef.current.position.copy(cam.position)
    }
    boatSkyUniforms.uTime.value = tMaster
    if (boatSeaRef.current) boatSeaRef.current.visible = boatLook
    boatSeaUniforms.uTime.value = tMaster * 0.35
    boatSeaUniforms.uCam.value.copy(cam.position)
    if (algaeMatRef.current) {
      algaeMatRef.current.uniforms.uTime.value = tMaster
      algaeMatRef.current.uniforms.uCamPos.value.copy(cam.position)
    }
    if (causticsMatRef.current) {
      causticsMatRef.current.uniforms.uTime.value = tMaster
      causticsMatRef.current.uniforms.uCamPos.value.copy(cam.position)
      causticsMatRef.current.uniforms.uCausticIntensity.value = tMaster >= 54 ? 0.65 : 0.6
    }
    if (underSurfaceMatRef.current) {
      underSurfaceMatRef.current.uniforms.uTime.value = tMaster
      underSurfaceMatRef.current.uniforms.uCamPos.value.copy(cam.position)
      underSurfaceMatRef.current.uniforms.uSunDir.value.copy(sunDirVec)
    }

    // 2. Hero Anchor Boat 4-point wave height buoyancy solver (bow/stern/port/starboard) + Splash + Ladder / Flag
    const waveT = tMaster * (0.75 + boatMap.waterSpeed * 0.35)
    let bobY = 0
    let bobVelY = 0
    let pitchRad = 0
    let rollRad = 0
    if (!reducedMotion) {
      const hBow = evalGerstnerHeight(1.15, 0, waveT, waveSeverity)
      const hStern = evalGerstnerHeight(-1.15, 0, waveT, waveSeverity)
      const hPort = evalGerstnerHeight(0, 0.55, waveT, waveSeverity)
      const hStbd = evalGerstnerHeight(0, -0.55, waveT, waveSeverity)
      const hPrev = evalGerstnerHeight(0, 0, waveT - 0.05, waveSeverity)
      bobY = (hBow + hStern + hPort + hStbd) * 0.25 + 0.08
      bobVelY = (bobY - hPrev) / 0.05
      pitchRad = Math.atan2(hBow - hStern, 2.3) * 0.85
      rollRad = Math.atan2(hPort - hStbd, 1.1) * 0.7
    }

    const boatWorldVisible = boatMap.variant !== 'empty' || tMaster >= 42
    const curlActive = !reducedMotion && tMaster >= 26.15 && tMaster <= 28.95
    const boatReveal = reducedMotion ? 1 : smoother(clamp01((tMaster - 28.35) / 0.5))
    const showBoatMesh = boatWorldVisible && (!curlActive || boatReveal > 0.08)
    if (boatGroupRef.current) {
      boatGroupRef.current.visible = showBoatMesh
      // Right third while the boat chapter is up. The last 1.4s eases back to the
      // surface pose (x 0.25, scale 1.05, yaw 0.2) so that handoff stays put.
      const diveK = smoother(clamp01((tMaster - 40.6) / 1.4))
      // Between the round-5 and round-6 hero poses. diveK still lands on the surface handoff.
      const boatX = isPortrait ? lerp(0.28, 0.15, diveK) : lerp(1.9, 0.25, diveK)
      const boatScale = isPortrait ? lerp(0.92, 1.45, diveK) : lerp(1.62, 1.05, diveK)
      const boatZ = isPortrait ? lerp(-0.15, 0.35, diveK) : lerp(0.42, 0, diveK)
      const yaw = isPortrait ? lerp(Math.PI - 0.55, 0.12, diveK) : lerp(Math.PI - 0.38, 0.2, diveK)
      const waveTBoat = tMaster * 0.35
      const waveHere = boatLook ? evalBoatHeight(boatX, boatZ, waveTBoat) : bobY
      // Local waterline near y=0.16: keel and lower hull under the surface, brim still visible.
      const sink = boatLook ? 0.16 * boatScale * (1 - diveK) : 0
      const sitY = (boatLook ? waveHere : bobY) - sink
      let sitPitch = pitchRad * 0.65
      let sitRoll = rollRad * 0.65
      if (boatLook && !reducedMotion) {
        const fx = Math.cos(yaw)
        const fz = Math.sin(yaw)
        const hF = evalBoatHeight(boatX + fx * 0.7, boatZ + fz * 0.7, waveTBoat)
        const hB = evalBoatHeight(boatX - fx * 0.7, boatZ - fz * 0.7, waveTBoat)
        const rx = -fz
        const rz = fx
        const hR = evalBoatHeight(boatX + rx * 0.35, boatZ + rz * 0.35, waveTBoat)
        const hL = evalBoatHeight(boatX - rx * 0.35, boatZ - rz * 0.35, waveTBoat)
        sitPitch = Math.atan2(hF - hB, 1.4) * 0.75
        sitRoll = Math.atan2(hR - hL, 0.7) * 0.65
      }
      boatGroupRef.current.position.set(boatX, sitY, boatZ)
      boatGroupRef.current.scale.setScalar(boatScale)
      boatGroupRef.current.rotation.set(sitPitch, yaw, sitRoll)
      if (chainAnchorRef.current) {
        chainAnchorRef.current.visible = showBoatMesh && tMaster >= 28.4 && !boatLook
        chainAnchorRef.current.position.set(boatX - 0.15, 0, boatZ + 1.15)
      }
      if (gerstnerMatRef.current) {
        const boatU = gerstnerMatRef.current.uniforms
        ;(boatU.uBoatXZ.value as THREE.Vector2).set(boatX, boatZ)
        // Stern points away from the camera so the wake trails behind the bow.
        ;(boatU.uWakeDir.value as THREE.Vector2).set(-Math.sin(yaw), -Math.cos(yaw))
        boatU.uHullR.value = showBoatMesh ? 0.32 * boatScale : 0
      }
      boatSeaUniforms.uBoatXZ.value.set(boatX, boatZ)
      boatSeaUniforms.uHullR.value = showBoatMesh ? 0.42 * boatScale : 0
      const bow = bowChainRef.current
      if (bow) {
        bow.visible = showBoatMesh && boatLook && tMaster >= 28.45
        boatGroupRef.current.updateMatrixWorld()
        _bow.set(0.8, 0.32, 0).applyMatrix4(boatGroupRef.current.matrixWorld)
        _fwd.set(1, 0, 0).transformDirection(boatGroupRef.current.matrixWorld)
        _toCam.set(cam.position.x - _bow.x, 0, cam.position.z - _bow.z)
        const camLen = Math.hypot(_toCam.x, _toCam.z) || 1
        _toCam.x /= camLen
        _toCam.z /= camLen
        const dummy = bowDummyRef.current
        const links = 28
        const visibleLinks = 8
        const waterY = evalBoatHeight(_bow.x, _bow.z, waveTBoat)
        const intoWater = Math.max(0.55, _bow.y - waterY + 0.3)
        for (let i = 0; i < links; i++) {
          if (i >= visibleLinks) {
            dummy.position.copy(_bow)
            dummy.rotation.set(0, 0, 0)
            dummy.scale.setScalar(0)
            dummy.updateMatrix()
            bow.setMatrixAt(i, dummy.matrix)
            continue
          }
          const f = i / (visibleLinks - 1)
          const drop = intoWater * f * f
          const sway = 0.05 + f * 0.18
          dummy.position.set(
            _bow.x + _fwd.x * sway * 0.35 + _toCam.x * sway,
            _bow.y - drop,
            _bow.z + _fwd.z * sway * 0.35 + _toCam.z * sway,
          )
          dummy.rotation.set(i % 2 === 0 ? 0.2 : Math.PI / 2, 0.15, f * 0.2)
          const depth = waterY - dummy.position.y
          const fade = depth <= 0.02 ? 1 : Math.max(0, 1 - (depth - 0.02) / 0.2)
          dummy.scale.setScalar(fade)
          dummy.updateMatrix()
          bow.setMatrixAt(i, dummy.matrix)
        }
        bow.instanceMatrix.needsUpdate = true
      }
    }
    if (curlMeshRef.current && curlPage) {
      curlMeshRef.current.visible = curlActive
      if (curlActive) {
        const kCurl = clamp01((tMaster - 26.15) / 2.7)
        const fold = smoother(clamp01(kCurl / 0.66))
        const settle = smoother(clamp01((kCurl - 0.48) / 0.52))
        curlPage.mat.uniforms.uFold.value = fold
        const endX = isPortrait ? 0.15 : 1.55
        const endZ = isPortrait ? 0.35 : 0.15
        curlMeshRef.current.position.set(
          lerp(isPortrait ? 0.0 : 0.1, endX, settle),
          lerp(isPortrait ? 1.15 : 1.32, bobY + 0.18, settle),
          lerp(isPortrait ? 1.15 : 2.15, endZ + 0.15, settle),
        )
        curlMeshRef.current.rotation.set(
          lerp(-0.48, 0.04, settle),
          lerp(isPortrait ? -0.15 : -0.55, isPortrait ? 0.12 : 0.5, settle),
          lerp(0.18, 0.0, settle),
        )
        curlMeshRef.current.scale.setScalar(lerp(isPortrait ? 0.72 : 1.22, 0.34, settle))
      }
    }
    if (boatHullMatRef.current) {
      const mat = boatHullMatRef.current
      if (boatLook) {
        mat.color.copy(paperColor)
        mat.emissive.copy(paperEmissive)
        mat.emissiveIntensity = 0.24
        mat.roughness = 0.55
        mat.sheen = 1
        mat.sheenRoughness = 0.22
        mat.sheenColor.copy(paperSheen)
        mat.normalScale.set(0.9, 0.9)
      } else {
        const sunFacing = Math.max(0, sunDirVec.dot(cam.getWorldDirection(_lookVec).negate()))
        mat.color.copy(hullColor)
        mat.emissive.copy(hullEmissive)
        mat.emissiveIntensity = 0.14 + 0.12 * sunFacing
        mat.roughness = 0.82
        mat.sheen = 0.35
        mat.sheenRoughness = 0.6
        mat.normalScale.set(0.25, 0.25)
      }
    }

    // Ladder unfurls smoothly around boat beat 2 -> #surface boundary
    const ladderUnfurl =
      boatMap.hasLongTail && boatMap.variant !== 'empty'
        ? reducedMotion
          ? tMaster >= 37.5
            ? 1
            : 0
          : clamp01((tMaster - 40.85) / 1.0)
        : 0
    if (ladderGroupRef.current) {
      ladderGroupRef.current.visible = ladderUnfurl > 0.01
      ladderGroupRef.current.scale.set(1, easeBackOut(ladderUnfurl, 1.4), 1)
    }
    if (flagMeshRef.current) {
      const showFlag = !boatMap.hasLongTail && boatMap.variant !== 'empty'
      flagMeshRef.current.visible = showFlag
      const flagP = reducedMotion ? 1 : clamp01((tMaster - 30.0) / 0.6)
      flagMeshRef.current.scale.setScalar(easeBackOut(flagP, 2.0))
    }

    const P = boatMap.bobPeriod
    const A = boatMap.bobAmplitude

    // Splash particles (triggered on downward wave crest velocity)
    if (splashPointsRef.current && boatWorldVisible && !reducedMotion) {
      const st = splashStateRef.current
      const maxSplash = gpuTier === 'low' ? 80 : 220
      const thresh = (-0.6 * A) / P
      if (st.prevVelY >= thresh && bobVelY < thresh) {
        for (let k = 0; k < 12; k++) {
          const idx = st.cursor % maxSplash
          st.cursor++
          const seedK = (k * 37 + Math.floor(tMaster * 10)) % 99
          const side = k % 2 === 0 ? 1 : -1
          st.positions[idx * 3] = ((seedK % 15) / 15 - 0.5) * 1.1
          st.positions[idx * 3 + 1] = 0.03
          st.positions[idx * 3 + 2] = side * 0.28
          st.velocities[idx * 3] = ((seedK % 9) / 9 - 0.5) * 0.8
          st.velocities[idx * 3 + 1] = 0.6 + ((seedK % 7) / 7) * 0.6
          st.velocities[idx * 3 + 2] = side * (0.2 + ((seedK % 5) / 5) * 0.35)
          st.ages[idx] = 0
        }
      }
      st.prevVelY = bobVelY

      const dt = Math.min(0.05, Math.max(0.001, delta))
      for (let i = 0; i < 220; i++) {
        if (st.ages[i] < 0.8) {
          st.ages[i] += dt
          st.velocities[i * 3 + 1] -= 3.2 * dt
          st.positions[i * 3] += st.velocities[i * 3] * dt
          st.positions[i * 3 + 1] += st.velocities[i * 3 + 1] * dt
          st.positions[i * 3 + 2] += st.velocities[i * 3 + 2] * dt
        } else {
          st.positions[i * 3 + 1] = -50 // hide inactive particle
        }
      }
      const attr = splashPointsRef.current.geometry.attributes.position as THREE.BufferAttribute
      if (attr) attr.needsUpdate = true
    }

    // 3. Above-water surface fleet & Shallows octagons bobbing
    const showFleet = tMaster >= 41.2
    if (surfaceFleetRef.current) {
      surfaceFleetRef.current.visible = showFleet
    }
    if (showFleet) {
      surfMap.surfaceBoats.forEach((b, idx) => {
        const g = surfaceBoatRefs.current[idx]
        if (!g) return
        const y = reducedMotion ? 0 : Math.sin(tMaster * 1.6 + b.phase) * 0.045
        g.position.set(b.x, -0.02 + y, b.z)
        g.rotation.set(Math.sin(tMaster + b.phase) * 0.04, b.rotY, 0)
      })
      surfMap.shallowsSquares.forEach((sq, idx) => {
        const m = shallowsRefs.current[idx]
        if (!m) return
        const y = reducedMotion ? -0.05 : -0.05 + Math.sin(tMaster * 1.9 + sq.phase) * 0.03
        m.position.set(sq.x, y, sq.z)
      })
    }

    // 4. Marine snow rising drift when camera dips near/below surface
    if (snowPointsRef.current) {
      const snowAttr = snowPointsRef.current.geometry.attributes.position as THREE.BufferAttribute
      const base = snowStateRef.current.basePos
      if (snowAttr && base.length > 0 && !reducedMotion) {
        const arr = snowAttr.array as Float32Array
        const count = arr.length / 3
        for (let i = 0; i < count; i++) {
          const yOffset = ((tMaster * 0.05 + (i % 17) * 0.35) % 6.1)
          let y = base[i * 3 + 1] + yOffset
          if (y > -0.15) y -= 6.1
          arr[i * 3] = base[i * 3] + Math.sin(tMaster * 0.4 + i) * 0.12
          arr[i * 3 + 1] = y
        }
        snowAttr.needsUpdate = true
      }
    }

    // 4b. Volumetric feathered GLSL sun shafts & ascending micro-bubbles underwater
    const showShafts = tMaster >= 41.5
    if (sunShaftsGroupRef.current) {
      sunShaftsGroupRef.current.visible = showShafts
      if (showShafts) {
        const op = tMaster >= 54 ? 0.22 : 0.15
        godRayMatRefs.current.forEach((mat, idx) => {
          if (!mat) return
          mat.uniforms.uTime.value = (reducedMotion ? 0 : tMaster) + idx * 0.7
          mat.uniforms.uOpacity.value = op
        })
        if (!reducedMotion) {
          sunShaftsGroupRef.current.children.forEach((child, idx) => {
            child.rotation.z = Math.sin(tMaster * 0.32 + idx * 1.1) * 0.04 - 0.16
          })
        }
      }
    }

    if (bubblesMeshRef.current && showShafts) {
      const bubbleCount = gpuTier === 'high' ? 84 : 36
      const dummyObj = bubbleDummyRef.current
      for (let i = 0; i < bubbleCount; i++) {
        const bx = ((i * 73) % 100) / 100 * 14 - 7
        const bz = (((i * 41) % 100) / 100) * 10 - 6.5
        const speed = 0.28 + ((i % 7) * 0.08)
        const baseY = -6.3 + (((reducedMotion ? 0 : tMaster) * speed + i * 0.67) % 6.1)
        const r = 0.02 + (i % 4) * 0.008
        dummyObj.position.set(bx + Math.sin(tMaster * 1.4 + i) * 0.09, baseY, bz)
        dummyObj.scale.setScalar(r)
        dummyObj.updateMatrix()
        bubblesMeshRef.current.setMatrixAt(i, dummyObj.matrix)
      }
      bubblesMeshRef.current.instanceMatrix.needsUpdate = true
    }

    // 5. Continuous Camera Choreography across Boat (28-42) -> Surface (42-54) -> Deep (54-63)
    let cx = 0
    let cy = 1.0
    let cz = 10.2
    let lx = 0
    let ly = 1.1
    let lz = 0
    let fov = 32
    let rollCam = 0

    if (tMaster < 42) {
      // #boat: low eye, horizon near 40% from the top. Last 1.4s reaches the
      // surface camera so the dive handoff does not jump.
      const local = Math.max(0, tMaster - 28)
      const seaY = boatLook ? evalBoatHeight(0, 0, tMaster * 0.35) : 0
      if (local < 12.6) {
        const p2 = reducedMotion ? 0 : smoother(clamp01((local - 8.5) / 4.0))
        fov = isPortrait ? lerp(42, 46, p2) : lerp(34, 38, p2)
        cx = isPortrait ? 0.05 : -0.15
        cy = seaY + (isPortrait ? lerp(0.66, 0.52, p2) : lerp(0.58, 0.5, p2))
        cz = isPortrait ? lerp(6.4, 4.8, p2) : lerp(6.8, 4.4, p2)
        lx = isPortrait ? 0.35 : 0.9
        ly = seaY + 0.06
        lz = isPortrait ? 0.1 : -0.2
      } else {
        const p = smoother(clamp01((local - 12.6) / 1.4))
        const fromFov = isPortrait ? 46 : 38
        const fromCy = seaY + (isPortrait ? 0.52 : 0.5)
        const fromCz = isPortrait ? 4.8 : 4.4
        cx = lerp(isPortrait ? 0.05 : -0.15, 0.4, p)
        cy = lerp(fromCy, -0.55, p)
        cz = lerp(fromCz, isPortrait ? 8.2 : 6.6, p)
        lx = lerp(isPortrait ? 0.35 : 0.9, -0.1, p)
        ly = lerp(seaY + 0.06, -0.6, p)
        lz = lerp(isPortrait ? 0.1 : -0.2, 0, p)
        fov = lerp(fromFov, isPortrait ? 52 : 38, p)
      }
    } else if (tMaster < 54) {
      // #surface (local 0..12s): waterline near 38% from top
      const local = tMaster - 42
      fov = isPortrait ? 52 : isSquare ? 42 : 38
      if (local < 10.4) {
        const p = reducedMotion ? 0.5 : smoother(clamp01(local / 10.4))
        cx = lerp(0.4, isPortrait ? 0.5 : 0.85, p)
        cy = lerp(-0.55, -0.78, p)
        cz = lerp(isPortrait ? 8.2 : 6.6, isPortrait ? 7.6 : 6.0, p)
        lx = lerp(-0.1, 0.15, p)
        ly = lerp(-0.6, -1.05, p)
        lz = 0
      } else {
        // 10.4 -> 12.0s dive to seabed looking up off-centre into #deep
        const p = smoother(clamp01((local - 10.4) / 1.6))
        cx = lerp(0.85, 1.35, p)
        cy = lerp(-0.78, -5.3, p)
        cz = lerp(6.0, 2.2, p)
        lx = lerp(0.15, -0.35, p)
        ly = lerp(-1.05, -5.3 + Math.tan(THREE.MathUtils.degToRad(58)) * 9, p)
        lz = lerp(0, -8.0, p)
        fov = lerp(fov, isPortrait ? 58 : 48, p)
      }
    } else {
      // #deep (local 0..9s): seabed looking up through Snell's window, chain off-centre & compact
      const local = Math.max(0, Math.min(9, tMaster - 54))
      const p = reducedMotion ? 0 : smoother(clamp01(local / 8.0))
      fov = isPortrait ? 58 : 48
      cx = lerp(1.35, 1.65, p)
      cy = lerp(-5.3, -4.95, p)
      cz = lerp(2.2, 2.6, p)
      lx = -0.35
      ly = cy + Math.tan(THREE.MathUtils.degToRad(58)) * 9
      lz = -8.0
      rollCam = reducedMotion ? 0 : THREE.MathUtils.degToRad(4) * Math.sin(p * Math.PI)
    }

    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    cam.position.set(cx, cy, cz)
    applyCameraLife(cam, tMaster, reducedMotion)
    _lookVec.set(lx, ly, lz)
    cam.lookAt(_lookVec)
    if (rollCam !== 0) cam.rotation.z += rollCam
    cam.updateMatrixWorld()
    const hullShader = boatHullMatRef.current?.userData.shader as
      | { uniforms: { uBoatRim: { value: number }; uBoatSunView: { value: THREE.Vector3 } } }
      | undefined
    if (hullShader) {
      hullShader.uniforms.uBoatRim.value = boatLook ? 1 : 0
      if (boatLook) {
        _rimSun.copy(isPortrait ? boatSunPort : boatSun).transformDirection(cam.matrixWorldInverse)
        hullShader.uniforms.uBoatSunView.value.copy(_rimSun)
      }
    }

    if (buoysGroupRef.current) {
      buoysGroupRef.current.visible = tMaster >= 41.5
    }

    // Toggle cutaway cross-section water during #surface, full sea in #boat, hidden in #deep
    const showUnderwater = tMaster >= 41.2
    if (algaeMeshRef.current) algaeMeshRef.current.visible = showUnderwater
    if (rockMeshRef.current) rockMeshRef.current.visible = showUnderwater
    if (snowPointsRef.current) snowPointsRef.current.visible = showUnderwater
    if (seabedMeshRef.current) seabedMeshRef.current.visible = showUnderwater

    if (waterGroupRef.current) {
      if (tMaster < 41.15) {
        waterGroupRef.current.visible = false
        waterGroupRef.current.position.set(0, 0, 0)
      } else if (tMaster < 41.2) {
        waterGroupRef.current.visible = true
        waterGroupRef.current.position.set(0, 0, 0)
      } else if (tMaster < 53.0) {
        waterGroupRef.current.visible = true
        const slideP = clamp01((tMaster - 41.2) / 0.8)
        waterGroupRef.current.position.set(0, 0, lerp(0, -89.4, slideP))
      } else {
        waterGroupRef.current.visible = false
      }
    }

    // Underwater visibility & Snell's window rendering order
    const underwaterCurtainOpacity = clamp01(-cam.position.y * 1.4)
    if (underWaterMeshRef.current) {
      underWaterMeshRef.current.visible = showUnderwater && (tMaster >= 52.5 || cam.position.y < 0.1)
    }
    if (underwaterCurtainRef.current) {
      underwaterCurtainRef.current.visible = showUnderwater && tMaster < 53.0 && cam.position.y < 0.85
      const mat = underwaterCurtainRef.current.material as THREE.MeshBasicMaterial
      mat.opacity = 0.38 + underwaterCurtainOpacity * 0.25
    }

    // 6. Project Surface HUD waterline (38% from top target) & top <= 5 Geist Mono labels
    const nowMs = performance.now()
    if (tMaster >= 41.8 && tMaster < 54.2 && nowMs - lastHudEmitRef.current > 45) {
      lastHudEmitRef.current = nowMs
      const wl = projectWorldPointToStagePct([cam.position.x * 0.4, 0, -2], cam)
      const waterlinePct = wl ? Math.max(24, Math.min(54, wl.y)) : 38

      const projected: ProjectedSurfaceLabel[] = []
      for (const target of surfMap.labelTargets) {
        if (projected.length >= 5) break
        const pt = projectWorldPointToStagePct(target.worldPos, cam)
        if (!pt || pt.y < waterlinePct + 8 || pt.y > 88) continue
        const collides = projected.some(
          p => Math.abs(p.xPct - pt.x) < 18 && Math.abs(p.yPct - pt.y) < 9,
        )
        if (!collides) {
          projected.push({ ...target, xPct: pt.x, yPct: pt.y })
        }
      }
      oceanHudLatest.waterlinePct = waterlinePct
      oceanHudLatest.labels = projected
      hudListeners.forEach(fn => fn({ waterlinePct, labels: projected }))
    }

    // 7. Keep picture completely clean in #boat / #surface / #deep (no floating editor boxes)
    if (lastSelKeyRef.current !== '') {
      lastSelKeyRef.current = ''
      setSelectionBox(null)
    }
  })

  const ladderRungOffsets = useMemo(
    () => Array.from({ length: boatMap.ladderRungs }, (_, i) => -0.07 * (i + 1)),
    [boatMap.ladderRungs],
  )

  return (
    <>
      <color attach="background" args={[sceneId === 'deep' ? '#0B3D4A' : '#07141C']} />
      {/* Fog on the boat washes the paper hull. Keep it for the underwater chapters only. */}
      <fogExp2
        attach="fog"
        args={[COLORS.tealDeep, sceneId === 'boat' ? 0.0001 : sceneId === 'deep' ? 0.09 : 0.018]}
      />

      {/* Legacy sky, used from the surface handoff onward. */}
      <mesh ref={legacySkyRef} renderOrder={-3}>
        <sphereGeometry args={[500, 96, 64]} />
        <shaderMaterial
          ref={skyMatRef}
          side={THREE.BackSide}
          depthWrite={false}
          uniforms={skyUniforms}
          vertexShader={OCEAN_SKY_VERTEX}
          fragmentShader={OCEAN_SKY_FRAGMENT}
        />
      </mesh>

      {/* Boat sky: sphere follows the camera, direction is the view ray. */}
      <mesh ref={boatSkyRef} renderOrder={-3}>
        <sphereGeometry args={[400, 64, 40]} />
        <shaderMaterial
          side={THREE.BackSide}
          depthWrite={false}
          uniforms={boatSkyUniforms}
          vertexShader={BOAT_SKY_VERTEX}
          fragmentShader={BOAT_SKY_FRAGMENT}
        />
      </mesh>

      {/* Single sun key light + cool-teal ocean hemisphere bounce */}
      <directionalLight
        ref={keyLightRef}
        color="#F3E6CC"
        intensity={3.1}
        position={[sunDirVec.x * 40, sunDirVec.y * 40, sunDirVec.z * 40]}
      />
      <hemisphereLight ref={hemiRef} args={['#8EA4B8', '#0B3A3E', 0.42]} />

      {/* Three.js Water container (surface slide and deep). Hidden during the boat chapter. */}
      <group ref={waterGroupRef} />

      <mesh ref={boatSeaRef} frustumCulled={false}>
        <planeGeometry args={[240, 240, 180, 180]} />
        <shaderMaterial
          side={THREE.FrontSide}
          uniforms={boatSeaUniforms}
          vertexShader={BOAT_SEA_VERTEX}
          fragmentShader={BOAT_SEA_FRAGMENT}
        />
      </mesh>

      <instancedMesh ref={bowChainRef} args={[bowGeo, bowMat, 28]} frustumCulled={false} />

      {curlPage && (
        <mesh
          ref={curlMeshRef}
          geometry={curlPage.geo}
          material={curlPage.mat}
          visible={false}
          frustumCulled={false}
        />
      )}

      {/* Underside of water with Snell's Window & shimmering TIR */}
      <mesh ref={underWaterMeshRef} position={[0, -0.002, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={2}>
        <planeGeometry args={[120, 120]} />
        <shaderMaterial
          ref={underSurfaceMatRef}
          side={THREE.DoubleSide}
          transparent
          depthWrite={false}
          uniforms={underSurfaceUniforms}
          vertexShader={UNDERWATER_SURFACE_VERTEX}
          fragmentShader={UNDERWATER_SURFACE_FRAGMENT}
        />
      </mesh>

      {/* Underwater teal enclosure volume (disabled in #deep so Snell's Window shines cleanly overhead) */}
      <mesh ref={underwaterCurtainRef} position={[0, -3.5, 0]} renderOrder={-1}>
        <boxGeometry args={[120, 7.0, 120]} />
        <meshBasicMaterial color={COLORS.tealDeep} side={THREE.BackSide} transparent opacity={0.42} depthWrite={false} />
      </mesh>

      {/* Seabed at y = -6.5 with animated Voronoi caustics */}
      <mesh ref={seabedMeshRef} position={[0, -6.5, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[60, 60]} />
        <shaderMaterial
          ref={causticsMatRef}
          uniforms={causticsUniforms}
          vertexShader={CAUSTICS_VERTEX}
          fragmentShader={CAUSTICS_FRAGMENT}
        />
      </mesh>

      {/* Empty Long Tail seabed notice */}
      {surfMap.belowCount === 0 && (
        <mesh position={[0, -6.38, -2.5]} rotation={[-Math.PI / 3.2, 0, 0]}>
          <planeGeometry args={[2.8, 1.4]} />
          <meshBasicMaterial ref={emptySignMatRef} />
        </mesh>
      )}

      {/* Hero Paper Boat */}
      <group ref={boatGroupRef} name="hero-boat">
        <mesh name="hull" castShadow={false}>
          <bufferGeometry />
          <meshPhysicalMaterial
            ref={boatHullMatRef}
            color="#F4F1EA"
            roughness={0.82}
            sheen={0.35}
            sheenRoughness={0.6}
            sheenColor="#FFFFFF"
            clearcoat={0}
            emissive="#FFF1D8"
            emissiveIntensity={0.16}
            normalScale={new THREE.Vector2(0.25, 0.25)}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Translucent inverted reflection under the waterline during #surface */}
        <mesh
          name="hull-reflection"
          position={[0, -0.02, 0]}
          scale={[1, -0.72, 1]}
          visible={sceneId === 'surface'}
        >
          <bufferGeometry />
          <meshBasicMaterial
            color="#D9F3F5"
            transparent
            opacity={0.22}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineSegments ref={creaseLineRef}>
          <bufferGeometry />
          <lineBasicMaterial color="#C9C2B4" transparent opacity={0.6} />
        </lineSegments>

        {/* Short stern chain dropping through the waterline. */}
        <group position={[-0.02, 0.04, 0.62]}>
          {[0, 1, 2, 3, 4, 5].map(i => (
            <mesh
              key={`stern-link-${i}`}
              position={[0.01 * (i % 2), -0.055 * i, 0.03 * i]}
              rotation={[0.5, i % 2 === 0 ? 0.2 : Math.PI / 2, 0.15]}
            >
              <torusGeometry args={[0.028, 0.007, 6, 10]} />
              <meshStandardMaterial color="#9AA6AA" metalness={0.72} roughness={0.32} />
            </mesh>
          ))}
        </group>

        {/* Sail Decal on starboard side of central fin */}
        {boatMap.variant !== 'empty' && (
          <mesh position={[0.02, 0.41, 0.068]} rotation={[-0.22, 0.02, 0]}>
            <planeGeometry args={[0.42, 0.42]} />
            <meshBasicMaterial ref={sailDecalMatRef} transparent depthWrite={false} />
          </mesh>
        )}

        {/* Tiny blue #2B66FA flag when no long tail */}
        <mesh ref={flagMeshRef} position={[-0.02, 0.86, 0]} visible={false}>
          <coneGeometry args={[0.06, 0.18, 3]} />
          <meshStandardMaterial color={COLORS.primaryBlue} roughness={0.6} />
        </mesh>

        {/* Starboard Rope Ladder descending from gunwale */}
        <group ref={ladderGroupRef} position={[0.08, 0.22, 0.31]} visible={false}>
          <mesh position={[-0.12, -0.45, 0]}>
            <cylinderGeometry args={[0.008, 0.008, 0.9, 6]} />
            <meshStandardMaterial color="#8A5A3B" roughness={0.9} />
          </mesh>
          <mesh position={[0.12, -0.45, 0]}>
            <cylinderGeometry args={[0.008, 0.008, 0.9, 6]} />
            <meshStandardMaterial color="#8A5A3B" roughness={0.9} />
          </mesh>
          {ladderRungOffsets.map((ry, idx) => (
            <mesh key={idx} position={[0, ry, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.006, 0.006, 0.25, 6]} />
              <meshStandardMaterial color="#8A5A3B" roughness={0.9} />
            </mesh>
          ))}
        </group>
      </group>

      {/* Splash droplet Points */}
      <points ref={splashPointsRef}>
        <bufferGeometry />
        <pointsMaterial color="#FFFFFF" size={0.045} sizeAttenuation transparent opacity={0.85} />
      </points>

      {/* Above-water Surface mini boats & Shallows squares */}
      <group ref={surfaceFleetRef}>
        {surfMap.surfaceBoats.map((b, i) => (
          <group
            key={b.mint}
            ref={el => {
              surfaceBoatRefs.current[i] = el
            }}
            position={[b.x, -0.02, b.z]}
            rotation={[0, b.rotY, 0]}
            scale={b.scale}
          >
            <mesh name="mini-boat-hull">
              <bufferGeometry />
              <meshStandardMaterial color={b.tintHex} roughness={0.88} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ))}

        {surfMap.shallowsSquares.map((sq, i) => (
          <mesh
            key={sq.mint}
            name="shallows-sq"
            ref={el => {
              shallowsRefs.current[i] = el
            }}
            position={[sq.x, -0.05, sq.z]}
            rotation={[0, sq.rotY, 0]}
            scale={sq.scale}
          >
            <bufferGeometry />
            <meshStandardMaterial color="#F2EDE3" roughness={0.92} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>

      {/* Instanced Deep Algae Ribbons */}
      {surfMap.algae.length > 0 && (
        <instancedMesh ref={algaeMeshRef} args={[undefined, undefined, surfMap.algae.length]} />
      )}

      {/* Authority risk warning buoys (#E5484D) over flagged algae tips */}
      <group ref={buoysGroupRef} visible={false}>
        {surfMap.algae
          .filter(a => a.hasAuthorityFlag)
          .slice(0, 24)
          .map(a => (
            <mesh key={`buoy-${a.mint}`} position={[a.x, a.y + a.height + 0.14, a.z]}>
              <sphereGeometry args={[0.055, 8, 8]} />
              <meshStandardMaterial
                color={COLORS.red}
                emissive={COLORS.red}
                emissiveIntensity={1.4}
                toneMapped={false}
              />
            </mesh>
          ))}
      </group>

      {/* Instanced Abyss Rocks on seabed */}
      {surfMap.rocks.length > 0 && (
        <instancedMesh ref={rockMeshRef} args={[undefined, undefined, surfMap.rocks.length]}>
          <bufferGeometry />
          <meshStandardMaterial flatShading roughness={0.85} />
        </instancedMesh>
      )}

      {/* Marine Snow rising underwater */}
      <points ref={snowPointsRef}>
        <bufferGeometry />
        <pointsMaterial
          color={COLORS.caustic}
          size={0.035}
          sizeAttenuation
          transparent
          opacity={0.52}
        />
      </points>

      {/* Cast-iron Anchor & swaying stud chain descending from the hero boat during #surface / #deep */}
      <group ref={chainAnchorRef}>
        <AnchorChain
          masterTimeRef={masterTimeRef}
          reducedMotion={reducedMotion}
          visible
        />
      </group>

      {/* Volumetric Feathered GLSL Sun Shafts cleanly below y = 0 */}
      <group ref={sunShaftsGroupRef} visible={false}>
        {[
          [-3.8, -3.4, -2.2, 1.8],
          [-2.1, -3.5, -3.8, 2.3],
          [-0.4, -3.45, -2.6, 2.6],
          [1.3, -3.55, -4.6, 2.1],
          [3.1, -3.45, -2.9, 1.9],
          [4.6, -3.5, -5.2, 2.2],
          [-1.2, -3.6, -6.2, 2.5],
          [2.2, -3.55, -6.8, 2.3],
        ].map(([x, y, z, w], i) => (
          <mesh key={`shaft-${i}`} position={[x, y, z]} rotation={[0, 0, -0.16]} renderOrder={1}>
            <planeGeometry args={[w, 6.4]} />
            <shaderMaterial
              ref={el => {
                godRayMatRefs.current[i] = el
              }}
              vertexShader={GOD_RAYS_VERTEX}
              fragmentShader={GOD_RAYS_FRAGMENT}
              uniforms={godRayUniformsList[i]}
              transparent
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        ))}
      </group>

      {/* Ascending underwater micro-bubbles */}
      <instancedMesh
        ref={bubblesMeshRef}
        args={[undefined, undefined, gpuTier === 'high' ? 84 : 36]}
        visible={sceneId === 'surface' || sceneId === 'deep'}
      >
        <sphereGeometry args={[1, 6, 6]} />
        <meshBasicMaterial color={COLORS.caustic} transparent opacity={0.48} />
      </instancedMesh>

      <EffectComposer multisampling={gpuTier === 'high' ? 4 : 0}>
        <Bloom
          intensity={gpuTier === 'low' ? 0 : sceneId === 'boat' || sceneId === 'tower' ? 0.36 : 0.35}
          luminanceThreshold={sceneId === 'boat' || sceneId === 'tower' ? 1.05 : 1.1}
          luminanceSmoothing={0.3}
          mipmapBlur
        />
        <FilmGrade
          {...(sceneId === 'deep'
            ? GRADES.deep
            : sceneId === 'surface'
              ? GRADES.surface
              : GRADES.boat)}
        />
      </EffectComposer>
    </>
  )
}
