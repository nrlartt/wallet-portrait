'use client'

import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

const LINK_COUNT = 26

/**
 * Procedural cast-iron ship's anchor + swaying linked chain hanging from the
 * hero paper boat down into the glowing caustic seabed during #surface and #deep.
 */
export function AnchorChain({
  masterTimeRef,
  reducedMotion,
  visible,
}: {
  masterTimeRef: React.MutableRefObject<number>
  reducedMotion: boolean
  visible: boolean
}) {
  const linksRef = useRef<THREE.InstancedMesh>(null)
  const anchorGroupRef = useRef<THREE.Group>(null)
  const dummyRef = useRef(new THREE.Object3D())

  const torusGeo = useMemo(() => new THREE.TorusGeometry(0.062, 0.016, 6, 12), [])
  const chainMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#6A7C82',
        roughness: 0.42,
        metalness: 0.62,
      }),
    [],
  )

  useEffect(() => {
    return () => {
      torusGeo.dispose()
      chainMat.dispose()
    }
  }, [torusGeo, chainMat])

  useFrame(() => {
    if (!visible) return
    const mesh = linksRef.current
    if (!mesh) return

    const t = reducedMotion ? 0 : masterTimeRef.current
    const topY = -0.42
    const bottomY = -5.85
    const dummy = dummyRef.current

    for (let i = 0; i < LINK_COUNT; i++) {
      const frac = i / (LINK_COUNT - 1)
      const y = topY + (bottomY - topY) * frac
      // Gentle underwater current bow + subtle boat tug sway near top
      const swayX = Math.sin(t * 0.9 - frac * 2.2) * (0.04 + 0.09 * Math.sin(frac * Math.PI))
      const bowX = -0.22 * Math.sin(frac * Math.PI * 0.85) + swayX
      const z = 0.08 * Math.cos(t * 0.7 - frac * 1.8)

      dummy.position.set(bowX, y, z)
      // Alternate orthogonal link rotation every link like a real stud chain
      dummy.rotation.set(0.08, i % 2 === 0 ? 0.15 : Math.PI * 0.5 + 0.15, 0.12)
      dummy.scale.set(0.85, 1.28, 0.85)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true

    if (anchorGroupRef.current) {
      const tipX = -0.22 * Math.sin(Math.PI * 0.85) + Math.sin(t * 0.9 - 2.2) * 0.04
      anchorGroupRef.current.position.set(tipX, -5.98, 0.02)
      anchorGroupRef.current.rotation.set(0.06, -0.25 + Math.sin(t * 0.45) * 0.05, 0.1)
    }
  })

  return (
    <group visible={visible}>
      <instancedMesh
        ref={linksRef}
        args={[torusGeo, chainMat, LINK_COUNT]}
        frustumCulled={false}
      />

      {/* Ship's Anchor at bottom of chain resting on seabed */}
      <group ref={anchorGroupRef} position={[-0.1, -5.98, 0.02]}>
        {/* Vertical shank */}
        <mesh position={[0, -0.18, 0]} material={chainMat}>
          <cylinderGeometry args={[0.036, 0.044, 0.66, 10]} />
        </mesh>
        {/* Ring shackle at top of anchor */}
        <mesh position={[0, 0.18, 0]} rotation={[0, Math.PI / 2, 0]} material={chainMat}>
          <torusGeometry args={[0.075, 0.022, 8, 16]} />
        </mesh>
        {/* Cross-stock bar + spherical weight caps */}
        <mesh position={[0, 0.02, 0]} rotation={[0, 0, Math.PI / 2]} material={chainMat}>
          <cylinderGeometry args={[0.026, 0.026, 0.78, 10]} />
        </mesh>
        <mesh position={[-0.4, 0.02, 0]} material={chainMat}>
          <sphereGeometry args={[0.055, 10, 10]} />
        </mesh>
        <mesh position={[0.4, 0.02, 0]} material={chainMat}>
          <sphereGeometry args={[0.055, 10, 10]} />
        </mesh>
        {/* Twin curved fluke arms */}
        <mesh position={[-0.18, -0.45, 0]} rotation={[0, 0, -0.78]} material={chainMat}>
          <cylinderGeometry args={[0.032, 0.045, 0.42, 8]} />
        </mesh>
        <mesh position={[0.18, -0.45, 0]} rotation={[0, 0, 0.78]} material={chainMat}>
          <cylinderGeometry args={[0.032, 0.045, 0.42, 8]} />
        </mesh>
        {/* Fluke tips */}
        <mesh position={[-0.34, -0.31, 0]} rotation={[0, 0, 0.2]} material={chainMat}>
          <coneGeometry args={[0.065, 0.14, 4]} />
        </mesh>
        <mesh position={[0.34, -0.31, 0]} rotation={[0, 0, -0.2]} material={chainMat}>
          <coneGeometry args={[0.065, 0.14, 4]} />
        </mesh>
      </group>
    </group>
  )
}
