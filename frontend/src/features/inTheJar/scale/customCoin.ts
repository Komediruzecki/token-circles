import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  NoColorSpace,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { BRASS_F0, COPPER_F0 } from '../../publicCards/mint/alloys'
import { boxBlur2D } from '../../publicCards/mint/boxBlur'
import { paintMintChip } from '../../publicCards/mint/chips'
import { buildMintCoinGeometry } from '../../publicCards/mint/coinGeometry'
import { createMintCoinMaterial, waitForMintMaps } from '../../publicCards/mint/coinMaterial'
import { createMintStudio } from '../../publicCards/mint/studio'
import type { MintStudio } from '../../publicCards/mint/studio'
import type { ThemePolarity } from '../../whereItWent/model'

const BITMAP_W = 640
const BITMAP_H = 512
const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'

/**
 * Shared single offscreen WebGLRenderer reused across all custom initial renders so typing never
 * opens new WebGL contexts or leaks shared mint textures across disposed contexts.
 */
interface SharedCoinContext {
  glCanvas: HTMLCanvasElement
  renderer: WebGLRenderer
  studios: Partial<Record<ThemePolarity, MintStudio>>
}

let sharedCtx: SharedCoinContext | null = null

function getSharedCoinContext(): SharedCoinContext {
  if (sharedCtx) return sharedCtx
  const glCanvas = document.createElement('canvas')
  glCanvas.width = BITMAP_W
  glCanvas.height = BITMAP_H
  const renderer = new WebGLRenderer({
    canvas: glCanvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  })
  renderer.setSize(BITMAP_W, BITMAP_H, false)
  renderer.setPixelRatio(1)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  sharedCtx = { glCanvas, renderer, studios: {} }
  return sharedCtx
}

function getStudioForTheme(ctx: SharedCoinContext, theme: ThemePolarity): MintStudio {
  const hit = ctx.studios[theme]
  if (hit) return hit
  const built = createMintStudio(ctx.renderer, theme, {
    shadowMapSize: 1024,
    shadowExtent: 220,
    jarCamera: true,
  })
  ctx.studios[theme] = built
  return built
}

/**
 * Build a 512x512 single-slot 4x4 icon atlas (`R = relief mask`, `G/B = Sobel bevel normal`)
 * for the user's custom initial struck in Jost 600 at exact 46% of coin diameter with crisp 1.6u
 * relief, using Safari-safe pure-JS `boxBlur2D` (zero `ctx.filter`).
 */
function buildInitialAtlasCanvas(initial: string): HTMLCanvasElement {
  const size = 512
  const cell = 128 // slot 0 in 4x4 atlas
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  ctx.fillStyle = 'rgb(0, 128, 128)'
  ctx.fillRect(0, 0, size, size)

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = cell
  maskCanvas.height = cell
  const mctx = maskCanvas.getContext('2d')
  if (!mctx) return canvas

  mctx.fillStyle = '#000000'
  mctx.fillRect(0, 0, cell, cell)

  // Three crisp concentric rings at the coin border framing the central initial
  const cx = cell * 0.5
  const cy = cell * 0.5
  mctx.strokeStyle = '#FFFFFF'
  mctx.lineWidth = 1.6
  for (const r of [cell * 0.475, cell * 0.44, cell * 0.405]) {
    mctx.beginPath()
    mctx.arc(cx, cy, r, 0, Math.PI * 2)
    mctx.stroke()
  }

  // Measure real glyph cap height so rendered initial spans exact 46% of coin diameter
  // (coinMaterial maps 0.76 of coin diameter onto the 128px cell -> target capH = 0.46 / 0.76 * 128 = 77.5px)
  const ch = (initial.trim().slice(0, 1) || 'I').toUpperCase()
  const targetCapPx = (0.46 / 0.76) * cell
  let fontSize = Math.round(targetCapPx / 0.71)
  mctx.font = `600 ${fontSize}px ${DISPLAY_FONT}`
  const m = mctx.measureText(ch)
  const measuredCap =
    m.actualBoundingBoxAscent !== undefined && m.actualBoundingBoxDescent !== undefined
      ? m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
      : fontSize * 0.71
  if (measuredCap > 10) {
    fontSize = Math.max(54, Math.min(116, Math.round((fontSize * targetCapPx) / measuredCap)))
  }
  mctx.font = `600 ${fontSize}px ${DISPLAY_FONT}`
  mctx.textAlign = 'center'
  mctx.textBaseline = 'middle'
  mctx.fillStyle = '#FFFFFF'
  mctx.fillText(ch, cx, cy + 2)

  // Safari-safe 1px pure-JS box blur for crisp bevel Sobel gradient (zero ctx.filter)
  const raw = mctx.getImageData(0, 0, cell, cell).data
  const maskBuf = new Float32Array(cell * cell)
  for (let i = 0; i < cell * cell; i++) {
    maskBuf[i] = (raw[i * 4] ?? 0) / 255
  }
  const blurred = boxBlur2D(maskBuf, cell, cell, 1)

  const outImg = ctx.createImageData(cell, cell)
  const out = outImg.data
  const bAt = (x: number, y: number): number => {
    const cx2 = Math.max(0, Math.min(cell - 1, x))
    const cy2 = Math.max(0, Math.min(cell - 1, y))
    return blurred[cy2 * cell + cx2] ?? 0
  }

  for (let y = 0; y < cell; y++) {
    for (let x = 0; x < cell; x++) {
      const idx = (y * cell + x) * 4
      const maskVal = raw[idx] ?? 0
      const gx = (bAt(x + 1, y) - bAt(x - 1, y)) * 1.5
      const gy = (bAt(x, y + 1) - bAt(x, y - 1)) * 1.5
      out[idx] = maskVal
      out[idx + 1] = Math.max(0, Math.min(255, Math.round((gx * 0.5 + 0.5) * 255)))
      out[idx + 2] = Math.max(0, Math.min(255, Math.round((gy * 0.5 + 0.5) * 255)))
      out[idx + 3] = 255
    }
  }
  ctx.putImageData(outImg, 0, 0)
  return canvas
}

/** 2D fallback using shared `paintMintChip` when WebGL is unavailable. */
function renderCustomCoinFallback(initial: string, theme: ThemePolarity): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = BITMAP_W
  out.height = BITMAP_H
  const ctx = out.getContext('2d')
  if (!ctx) return out

  const cx = BITMAP_W * 0.406
  const cy = BITMAP_H * 0.5
  const r = 186
  paintMintChip(ctx, cx, cy, r, 0, theme)

  // Low turned brass cradle band
  ctx.fillStyle = theme === 'dark' ? '#9B7634' : '#856224'
  ctx.fillRect(cx - 82, cy + r - 18, 164, 24)

  const ch = (initial.trim().slice(0, 1) || 'I').toUpperCase()
  ctx.font = `600 ${Math.round(r * 0.92)}px ${DISPLAY_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = theme === 'dark' ? 'rgba(255, 232, 198, 0.55)' : 'rgba(255, 244, 224, 0.65)'
  ctx.fillText(ch, cx, cy + 3)
  ctx.fillStyle = '#2B180B'
  ctx.fillText(ch, cx, cy)
  return out
}

/**
 * Render a live 96-segment struck copper coin (`150u` wide -> ~375 px on the 2400x1800 card inside
 * a 640x512 bitmap, leaning back `12 deg` on a turned brass cradle with unclipped shadow, three
 * border rings, typed initial struck in Jost 600 at exact 46% diameter) after awaiting Jost font
 * & Cycles coin PBR maps.
 */
export async function renderCustomScaleCoinAsync(
  initial: string,
  theme: ThemePolarity
): Promise<HTMLCanvasElement> {
  const ch = (initial.trim().slice(0, 1) || 'I').toUpperCase()

  // Await Jost 600 and shared coin PBR maps before rendering so half-loaded coins are never cached
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.load('600 96px Jost', ch)
    } catch {
      // Proceed with fallback font if network font load fails
    }
  }
  await waitForMintMaps(5000)

  try {
    const shared = getSharedCoinContext()
    const { renderer, glCanvas } = shared
    renderer.toneMappingExposure = theme === 'dark' ? 1.08 : 1.02

    const studio = getStudioForTheme(shared, theme)
    const scene = new Scene()
    scene.environment = studio.envMap
    scene.add(studio.keyLight)
    scene.add(studio.keyLight.target)
    studio.keyLight.target.position.set(0, 60, 0)
    studio.keyLight.position.set(-200, 440, 340)
    studio.keyLight.target.updateMatrixWorld()

    // Wide 640x512 aspect (1.25) looking slightly right (+20u) keeps the entire cast shadow well
    // inside the right bitmap border AND keeps the full turned brass cradle above row 484 of 512!
    const camera = new PerspectiveCamera(22, BITMAP_W / BITMAP_H, 10, 2000)
    const camDist = 492
    const pitch = (10 * Math.PI) / 180
    const lookX = 20
    const lookY = 72
    camera.position.set(lookX, lookY + camDist * Math.sin(pitch), camDist * Math.cos(pitch))
    camera.lookAt(lookX, lookY, 0)

    // Wide ground shadow catcher plane at y = 0 so cast shadow never clips against geometry bounds
    const shadowGeo = new PlaneGeometry(760, 760)
    const shadowMat = new ShadowMaterial({ opacity: theme === 'dark' ? 0.52 : 0.24 })
    const shadowPlane = new Mesh(shadowGeo, shadowMat)
    shadowPlane.rotation.x = -Math.PI / 2
    shadowPlane.receiveShadow = true
    scene.add(shadowPlane)

    // Low turned brass cradle resting at y = 0 (no anisotropy -> never blows out to white!)
    const cradleGeo = new CylinderGeometry(44, 52, 14, 48)
    const cradleMat = new MeshStandardMaterial({
      color: new Color().setRGB(
        BRASS_F0[0] * 0.78,
        BRASS_F0[1] * 0.78,
        BRASS_F0[2] * 0.78,
        LinearSRGBColorSpace
      ),
      metalness: 1.0,
      roughness: 0.3,
      envMapIntensity: theme === 'dark' ? 0.96 : 0.86,
    })
    const cradle = new Mesh(cradleGeo, cradleMat)
    cradle.position.set(0, 7, -4)
    cradle.castShadow = true
    cradle.receiveShadow = true
    scene.add(cradle)

    // 96-segment copper coin (150u diameter -> radius 75, thickness 13.5), leaning back 12 degrees
    const coinGeo = buildMintCoinGeometry(75, 13.5, 96)
    coinGeo.setAttribute(
      'aAlloy',
      new InstancedBufferAttribute(new Float32Array([COPPER_F0[0], COPPER_F0[1], COPPER_F0[2]]), 3)
    )
    coinGeo.setAttribute(
      'aPatina',
      new InstancedBufferAttribute(new Float32Array([0.04, 0.37, 1.0, 0.0]), 4)
    )
    coinGeo.setAttribute('aIcon', new InstancedBufferAttribute(new Float32Array([0]), 1))

    const atlasTex = new CanvasTexture(buildInitialAtlasCanvas(ch))
    atlasTex.colorSpace = NoColorSpace
    atlasTex.flipY = false
    atlasTex.minFilter = LinearFilter
    atlasTex.magFilter = LinearFilter
    atlasTex.needsUpdate = true

    const coinMatHandle = createMintCoinMaterial(renderer, {
      theme,
      iconAtlas: atlasTex,
      cacheKey: 'custom-scale-coin',
      envMapIntensity: theme === 'dark' ? 1.16 : 1.06,
    })

    const coinMesh = new InstancedMesh(coinGeo, coinMatHandle.material, 1)
    coinMesh.castShadow = true
    coinMesh.receiveShadow = true

    // Local +Y face tilted forward to face camera (+Z), then leaned back 12 deg (90 - 12 = 78 deg around X)
    const leanRad = ((90 - 12) * Math.PI) / 180
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), leanRad)
    const m = new Matrix4().compose(new Vector3(0, 81, 2), q, new Vector3(1, 1, 1))
    coinMesh.setMatrixAt(0, m)
    coinMesh.instanceMatrix.needsUpdate = true
    scene.add(coinMesh)

    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, true, false)
    renderer.render(scene, camera)

    // Snapshot to a plain 2D canvas and dispose per-render geometry/textures (keeping shared renderer alive!)
    const out = document.createElement('canvas')
    out.width = BITMAP_W
    out.height = BITMAP_H
    const octx = out.getContext('2d')
    octx?.drawImage(glCanvas, 0, 0)

    scene.remove(studio.keyLight)
    scene.remove(studio.keyLight.target)
    atlasTex.dispose()
    coinGeo.dispose()
    coinMatHandle.dispose()
    cradleGeo.dispose()
    cradleMat.dispose()
    shadowGeo.dispose()
    shadowMat.dispose()
    return out
  } catch {
    return renderCustomCoinFallback(ch, theme)
  }
}
