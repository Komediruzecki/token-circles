import {
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three'
import { resolveMetalPbr } from '../../publicCards/mint/alloys'
import { buildMintCoinGeometry } from '../../publicCards/mint/coinGeometry'
import {
  createMintCoinMaterial,
  onMintMapsReady,
  waitForMintMaps,
} from '../../publicCards/mint/coinMaterial'
import { createMintStudio } from '../../publicCards/mint/studio'
import { trayWindow } from '../card/geometry'
import { buildIconAtlas } from '../tray/atlas'
import { createStillStandingFloor } from './floor'
import { ringCameraParams } from './pick'
import { COIN_R, COIN_T } from './ringLayout'
import { buildRestingRunPose } from './timeline'
import type { CanvasTexture } from 'three'
import type { ThemeId } from '../../../core/themes'
import type { MintStudio } from '../../publicCards/mint/studio'
import type { Axis } from '../card/geometry'
import type { TokenFaceSpec } from '../faces'
import type { TrayFrame, TrayRenderer } from '../tray/types'

const MAX_COINS = 220

function buildRingCamera(
  aspect: number,
  axis: Axis,
  hasOverflowArc: boolean | number
): PerspectiveCamera {
  const p = ringCameraParams(aspect, axis, hasOverflowArc)
  const cam = new PerspectiveCamera(p.fovDeg, Math.max(0.2, aspect), 120, 4800)
  const elev = (p.elevDeg * Math.PI) / 180
  cam.position.set(0, p.targetY + p.dist * Math.sin(elev), p.targetZ + p.dist * Math.cos(elev))
  cam.lookAt(0, p.targetY, p.targetZ)
  cam.updateMatrixWorld(true)
  cam.updateProjectionMatrix()
  return cam
}

/**
 * Three.js PBR WebGL renderer for Where It Went: "Still Standing".
 * Uses the shared Token Circles mint engine (PMREM softbox/flag studio, 2048 PCFSoft shadow map,
 * 64-segment struck lathe coin geometry, Cycles-baked 512px WebP PBR normal/ORM/patina maps,
 * basalt/limestone circular groove floor, inlaid 3-uniform figure, and polished copper ball).
 */
export function createWebglRunRenderer(
  initialTheme: ThemeId,
  onContextLost?: () => void,
  onAssetsReady?: () => void,
  onContextRestored?: () => void
): TrayRenderer {
  const canvas = document.createElement('canvas')
  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  })
  renderer.setClearColor(0x000000, 0)
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = NeutralToneMapping
  renderer.toneMappingExposure = initialTheme === 'light' ? 0.92 : 0.96
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  const handleContextLost = (ev: Event) => {
    ev.preventDefault()
    onContextLost?.()
  }
  const handleContextRestored = () => {
    onContextRestored?.()
  }
  canvas.addEventListener('webglcontextlost', handleContextLost, false)
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false)

  const scene = new Scene()
  const root = new Group()
  scene.add(root)

  let currentTheme: ThemeId = initialTheme
  let currentSteep = false
  let studio: MintStudio = createMintStudio(renderer, initialTheme, {
    shadowMapSize: 2048,
    shadowExtent: 430,
    steepCamera: false,
  })
  scene.environment = studio.envMap
  scene.background = null
  scene.add(studio.keyLight)
  scene.add(studio.keyLight.target)

  const floor = createStillStandingFloor(renderer, root, initialTheme, onAssetsReady)

  // Shared 64-segment struck coin geometry + per-instance PBR attributes
  const coinGeo = buildMintCoinGeometry(COIN_R, COIN_T, 64)
  const alloyArr = new Float32Array(MAX_COINS * 3)
  const patinaArr = new Float32Array(MAX_COINS * 4)
  const iconArr = new Float32Array(MAX_COINS)

  const aAlloy = new InstancedBufferAttribute(alloyArr, 3)
  const aPatina = new InstancedBufferAttribute(patinaArr, 4)
  const aIcon = new InstancedBufferAttribute(iconArr, 1)
  aAlloy.setUsage(DynamicDrawUsage)
  aPatina.setUsage(DynamicDrawUsage)
  aIcon.setUsage(DynamicDrawUsage)

  coinGeo.setAttribute('aAlloy', aAlloy)
  coinGeo.setAttribute('aPatina', aPatina)
  coinGeo.setAttribute('aIcon', aIcon)

  const coinMatHandle = createMintCoinMaterial(renderer, {
    theme: initialTheme,
    envMapIntensity: initialTheme === 'light' ? 0.92 : 1.02,
    cacheKey: 'still-standing',
  })

  const coinsMesh = new InstancedMesh(coinGeo, coinMatHandle.material, MAX_COINS)
  coinsMesh.castShadow = true
  coinsMesh.receiveShadow = true
  coinsMesh.frustumCulled = false
  root.add(coinsMesh)

  const unsubMaps = onMintMapsReady(() => {
    onAssetsReady?.()
  })

  let iconAtlas: CanvasTexture | null = null
  let facesSig = ''
  let lastW = 0
  let lastH = 0
  const tmpMat = new Matrix4()

  const rebuildStudio = (theme: ThemeId, steep: boolean) => {
    scene.remove(studio.keyLight)
    scene.remove(studio.keyLight.target)
    studio.dispose()
    studio = createMintStudio(renderer, theme, {
      shadowMapSize: 2048,
      shadowExtent: 430,
      steepCamera: steep,
    })
    scene.environment = studio.envMap
    scene.background = null
    scene.add(studio.keyLight)
    scene.add(studio.keyLight.target)
    currentTheme = theme
    currentSteep = steep
    floor.setTheme(theme)
    coinMatHandle.setTheme(theme, steep ? 'page' : 'card')
    renderer.toneMappingExposure = theme === 'light' ? 0.92 : 0.96
  }

  const setTheme = (theme: ThemeId) => {
    if (theme === currentTheme) return
    rebuildStudio(theme, currentSteep)
  }

  const setFaces = (faces: readonly TokenFaceSpec[]) => {
    const sig = faces.map((f) => f.id).join('|')
    if (sig === facesSig && iconAtlas) return
    facesSig = sig
    const next = buildIconAtlas(faces, renderer.capabilities.getMaxAnisotropy())
    iconAtlas?.dispose()
    iconAtlas = next
    coinMatHandle.setIconAtlas(next)
  }

  const draw = (frame: TrayFrame, pxPerUnit: number, axis: Axis = 'none'): CanvasImageSource => {
    const steep = axis !== 'column'
    if (steep !== currentSteep) {
      rebuildStudio(currentTheme, steep)
    }

    const win = trayWindow(axis)
    const safePx = Math.max(0.25, pxPerUnit)
    const w = Math.max(1, Math.round(win.w * safePx))
    const h = Math.max(1, Math.round(win.h * safePx))
    if (w !== lastW || h !== lastH) {
      renderer.setSize(w, h, false)
      lastW = w
      lastH = h
    }

    const run = frame.run ?? buildRestingRunPose(frame.activeModel, () => -1, frame.dim, null)
    const count = Math.min(run.coins.length, MAX_COINS)
    coinsMesh.count = count
    const e = tmpMat.elements

    let maxDim = 0
    let ring2LitCount = 0
    const litPhis: number[] = []

    for (let i = 0; i < count; i++) {
      const c = run.coins[i]!
      const p = c.pose
      const rScale = (c.coinRadius / COIN_R) * p.scale
      const tScale = (c.coinThickness / COIN_T) * p.scale

      // Column-major 4x4 matrix with right-handed basis (X, Y, Z) and per-axis radius/thickness scale
      e[0] = p.xx * rScale
      e[1] = p.xy * rScale
      e[2] = p.xz * rScale
      e[3] = 0
      e[4] = p.yx * tScale
      e[5] = p.yy * tScale
      e[6] = p.yz * tScale
      e[7] = 0
      e[8] = p.zx * rScale
      e[9] = p.zy * rScale
      e[10] = p.zz * rScale
      e[11] = 0
      e[12] = p.cx
      e[13] = p.cy
      e[14] = p.cz
      e[15] = 1
      coinsMesh.setMatrixAt(i, tmpMat)

      const toPbr = resolveMetalPbr(c.metal, currentTheme, c.seed, 0.06)
      let f0r = toPbr.f0[0]
      let f0g = toPbr.f0[1]
      let f0b = toPbr.f0[2]
      if (c.metalBlend < 0.999 && c.fromMetal !== c.metal) {
        const fromPbr = resolveMetalPbr(c.fromMetal, currentTheme, c.seed, 0.06)
        const b = c.metalBlend
        f0r = fromPbr.f0[0] + (f0r - fromPbr.f0[0]) * b
        f0g = fromPbr.f0[1] + (f0g - fromPbr.f0[1]) * b
        f0b = fromPbr.f0[2] + (f0b - fromPbr.f0[2]) * b
      }

      const i3 = i * 3
      alloyArr[i3] = f0r
      alloyArr[i3 + 1] = f0g
      alloyArr[i3 + 2] = f0b

      const coinDim = frame.dim?.[c.slotIndex] ?? c.dim
      if (coinDim > maxDim) maxDim = coinDim
      if (coinDim < 0.15) {
        if (c.ringId === 0) {
          let phi = Math.atan2(-p.cx, p.cz)
          if (phi < 0) phi += Math.PI * 2
          litPhis.push(phi)
        } else if (c.ringId === 2) {
          ring2LitCount += 1
        }
      }

      const i4 = i * 4
      patinaArr[i4] = c.patina
      patinaArr[i4 + 1] = c.seed
      patinaArr[i4 + 2] = c.visibility
      patinaArr[i4 + 3] = coinDim

      iconArr[i] = c.faceIndex
    }

    let litArc: readonly [number, number, number, number] = [0, 0, 0, 0]
    if (maxDim > 0.005) {
      const fade = maxDim * (currentTheme === 'light' ? 0.72 : 0.6)
      if (litPhis.length > 0) {
        litPhis.sort((a, b) => a - b)
        let bestGap = -1
        let gapAfterIdx = 0
        for (let k = 0; k < litPhis.length; k++) {
          const a = litPhis[k]!
          const b = k + 1 < litPhis.length ? litPhis[k + 1]! : litPhis[0]! + Math.PI * 2
          const gap = b - a
          if (gap > bestGap) {
            bestGap = gap
            gapAfterIdx = k
          }
        }
        const arcStart = litPhis[(gapAfterIdx + 1) % litPhis.length]!
        const arcSpan = Math.max(0, Math.PI * 2 - bestGap)
        const centerPhi = (arcStart + arcSpan * 0.5) % (Math.PI * 2)
        const halfSpan = arcSpan * 0.5 + 0.14
        litArc = [centerPhi, halfSpan, fade, 1]
      } else if (ring2LitCount > 0) {
        litArc = [0, -1, fade, 1]
      } else {
        litArc = [0, 0, fade, 1]
      }
    }

    floor.update({
      figure: run.floorFigure,
      tone: run.floorTone,
      figureScale: run.floorFigureScale,
      dualOrbit: run.dualOrbit,
      hasOverflow: run.hasOverflowArc,
      ballPos: run.ballPos,
      ballVisible: run.ballVisible,
      litArc,
    })

    coinsMesh.instanceMatrix.needsUpdate = true
    aAlloy.needsUpdate = true
    aPatina.needsUpdate = true
    aIcon.needsUpdate = true

    const camera = buildRingCamera(
      w / h,
      axis,
      run.overflowCameraBlend ?? (run.hasOverflowArc ? 1 : 0)
    )
    renderer.render(scene, camera)
    return canvas
  }

  return {
    kind: 'webgl',
    setTheme,
    setFaces,
    draw,
    async waitReady() {
      await waitForMintMaps(5000)
    },
    dispose() {
      unsubMaps()
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      canvas.removeEventListener('webglcontextrestored', handleContextRestored)
      iconAtlas?.dispose()
      floor.dispose()
      coinGeo.dispose()
      coinMatHandle.dispose()
      studio.dispose()
      renderer.forceContextLoss()
      renderer.dispose()
    },
  }
}
