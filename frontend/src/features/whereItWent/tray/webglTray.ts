import {
  Color,
  DataTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { cellCenter, STAMP_H, STAMP_W, STAMP_X, STAMP_Y, TOKEN_RADIUS } from '../card/geometry'
import { CARD_PALETTES } from '../tones'
import { buildIconAtlas } from './atlas'
import {
  TOKEN_FRAGMENT_SHADER,
  TOKEN_VERTEX_SHADER,
  TRAY_FRAGMENT_SHADER,
  TRAY_VERTEX_SHADER,
} from './shaders'
import type { CanvasTexture } from 'three'
import type { ThemePolarity } from '../model'
import type { TokenSide, TrayFrame, TrayRenderer } from './types'

const INSTANCE_COUNT = 110
const STAMP_CENTER_X = STAMP_X + STAMP_W / 2 // 386
const STAMP_CENTER_Y = STAMP_Y + STAMP_H / 2 // 500

function kindCode(side: TokenSide): number {
  if (side.kind === 'spent') return 1
  if (side.kind === 'kept') return 2
  if (side.kind === 'short') return 3
  return 0
}

/**
 * Bevelled cylinder disc profile (radius 25, thickness 7, bevel 2.2) rotated around Y then rotated
 * +90 deg on X so flat faces lie on +Z / -Z. Corner vertices sit 0.01 apart so face, bevel, and
 * side walls keep crisp split normals.
 */
function buildTokenGeometry(): LatheGeometry {
  const r = TOKEN_RADIUS
  const halfH = 3.5
  const bev = 2.2
  const eps = 0.01
  const pts = [
    new Vector2(0, -halfH),
    new Vector2(r - bev - eps, -halfH),
    new Vector2(r - bev, -halfH),
    new Vector2(r - bev + eps, -halfH + eps),
    new Vector2(r - eps, -halfH + bev - eps),
    new Vector2(r, -halfH + bev),
    new Vector2(r, halfH - bev),
    new Vector2(r - eps, halfH - bev + eps),
    new Vector2(r - bev + eps, halfH - eps),
    new Vector2(r - bev, halfH),
    new Vector2(r - bev - eps, halfH),
    new Vector2(0, halfH),
  ]
  const geo = new LatheGeometry(pts, 48)
  geo.rotateX(Math.PI / 2)
  geo.computeVertexNormals()
  return geo
}

function makeColor(hex: string): Color {
  return new Color(hex)
}

function themeUniforms(theme: ThemePolarity) {
  const pal = CARD_PALETTES[theme]
  const isDark = theme === 'dark'
  const key = (isDark ? new Vector3(-0.62, 0.58, 0.53) : new Vector3(-0.48, 0.56, 0.68)).normalize()
  const view = new Vector3(0, 0, 1)
  const half = key.clone().add(view).normalize()

  return {
    pal,
    isDark: isDark ? 1 : 0,
    key,
    half,
    ambient: isDark ? 0.18 : 0.62,
    edgeSpent: isDark ? 0.64 : 0.92,
    edgeKept: isDark ? 0.74 : 0.88,
    glossSpent: isDark ? 64 : 28,
    shineSpent: isDark ? 0.35 : 0.06,
    glossKept: isDark ? 64 : 90,
    shineKept: isDark ? 0.45 : 0.35,
    haloStrength: isDark ? 0.11 : 0,
    shadowOffset: isDark ? new Vector2(2, 3) : new Vector2(4, 5),
    shadowBlur: isDark ? 4 : 5,
    shadowAlpha: isDark ? 0.55 : 0.3,
    shadowColor: makeColor(isDark ? '#05070f' : '#7f93c4'),
    bezelWidth: 2,
  }
}

/**
 * Custom Three.js WebGL renderer for the 10x10 machined token tray.
 * Stamps synchronously in the same task so `preserveDrawingBuffer` stays false.
 */
export function createWebglTrayRenderer(
  initialTheme: ThemePolarity,
  onContextLost?: () => void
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

  const handleContextLost = (event: Event) => {
    event.preventDefault()
    onContextLost?.()
  }
  canvas.addEventListener('webglcontextlost', handleContextLost, false)

  const scene = new Scene()
  const camera = new OrthographicCamera(
    -STAMP_W / 2,
    STAMP_W / 2,
    STAMP_H / 2,
    -STAMP_H / 2,
    0.1,
    200
  )
  camera.position.set(0, 0, 100)
  camera.lookAt(0, 0, 0)

  // 11 x 10 RGBA Uint8 DataTexture encoding per-cell (visible, absCos, liftNorm, halo)
  const cellData = new Uint8Array(11 * 10 * 4)
  const cellTexture = new DataTexture(cellData, 11, 10, RGBAFormat, UnsignedByteType)
  cellTexture.minFilter = NearestFilter
  cellTexture.magFilter = NearestFilter
  cellTexture.needsUpdate = true

  let atlasTexture: CanvasTexture = buildIconAtlas([], renderer.capabilities.getMaxAnisotropy())
  let cfg = themeUniforms(initialTheme)

  // Tray SDF plane
  const trayGeo = new PlaneGeometry(STAMP_W, STAMP_H)
  const trayMat = new ShaderMaterial({
    vertexShader: TRAY_VERTEX_SHADER,
    fragmentShader: TRAY_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uBodyColor: { value: makeColor(cfg.pal.trayBody) },
      uBezelColor: { value: makeColor(cfg.pal.trayBezel) },
      uWellFloor: { value: makeColor(cfg.pal.wellFloor) },
      uWellRim: { value: makeColor(cfg.pal.wellRim) },
      uShadowColor: { value: cfg.shadowColor },
      uHaloColor: { value: makeColor(cfg.pal.kept) },
      uShadowOffset: { value: cfg.shadowOffset },
      uShadowBlur: { value: cfg.shadowBlur },
      uShadowAlpha: { value: cfg.shadowAlpha },
      uHaloStrength: { value: cfg.haloStrength },
      uBezelWidth: { value: cfg.bezelWidth },
      uIsDark: { value: cfg.isDark },
      uHasOverflow: { value: 0 },
      uCellState: { value: cellTexture },
    },
  })
  const trayMesh = new Mesh(trayGeo, trayMat)
  trayMesh.position.set(0, 0, 0)
  scene.add(trayMesh)

  // 110 instanced bevelled tokens
  const tokenGeo = buildTokenGeometry()
  const offsets = new Float32Array(INSTANCE_COUNT * 3)
  const fronts = new Float32Array(INSTANCE_COUNT * 3)
  const backs = new Float32Array(INSTANCE_COUNT * 3)
  const motions = new Float32Array(INSTANCE_COUNT * 3)

  const aOffset = new InstancedBufferAttribute(offsets, 3)
  const aFront = new InstancedBufferAttribute(fronts, 3)
  const aBack = new InstancedBufferAttribute(backs, 3)
  const aMotion = new InstancedBufferAttribute(motions, 3)
  aOffset.setUsage(DynamicDrawUsage)
  aFront.setUsage(DynamicDrawUsage)
  aBack.setUsage(DynamicDrawUsage)
  aMotion.setUsage(DynamicDrawUsage)

  tokenGeo.setAttribute('aOffset', aOffset)
  tokenGeo.setAttribute('aFront', aFront)
  tokenGeo.setAttribute('aBack', aBack)
  tokenGeo.setAttribute('aMotion', aMotion)

  const tokenMat = new ShaderMaterial({
    vertexShader: TOKEN_VERTEX_SHADER,
    fragmentShader: TOKEN_FRAGMENT_SHADER,
    uniforms: {
      uTones: { value: cfg.pal.tones.map(makeColor) },
      uKeptColor: { value: makeColor(cfg.pal.kept) },
      uShortColor: { value: makeColor(cfg.pal.short) },
      uBlankColor: { value: makeColor(cfg.pal.blankToken) },
      uInkColor: { value: makeColor(cfg.pal.icon) },
      uKeyDir: { value: cfg.key },
      uHalfDir: { value: cfg.half },
      uAmbient: { value: cfg.ambient },
      uEdgeSpent: { value: cfg.edgeSpent },
      uEdgeKept: { value: cfg.edgeKept },
      uGlossSpent: { value: cfg.glossSpent },
      uShineSpent: { value: cfg.shineSpent },
      uGlossKept: { value: cfg.glossKept },
      uShineKept: { value: cfg.shineKept },
      uIsDark: { value: cfg.isDark },
      uFaces: { value: atlasTexture },
    },
  })

  const tokensMesh = new InstancedMesh(tokenGeo, tokenMat, INSTANCE_COUNT)
  tokensMesh.frustumCulled = false
  scene.add(tokensMesh)

  let lastW = 0
  let lastH = 0
  let lastTheme: ThemePolarity = initialTheme
  let lastFacesKey = ''

  const applyThemeUniforms = (theme: ThemePolarity) => {
    if (theme === lastTheme) return
    lastTheme = theme
    cfg = themeUniforms(theme)
    const tu = trayMat.uniforms
    tu.uBodyColor!.value = makeColor(cfg.pal.trayBody)
    tu.uBezelColor!.value = makeColor(cfg.pal.trayBezel)
    tu.uWellFloor!.value = makeColor(cfg.pal.wellFloor)
    tu.uWellRim!.value = makeColor(cfg.pal.wellRim)
    tu.uShadowColor!.value = cfg.shadowColor
    tu.uHaloColor!.value = makeColor(cfg.pal.kept)
    tu.uShadowOffset!.value = cfg.shadowOffset
    tu.uShadowBlur!.value = cfg.shadowBlur
    tu.uShadowAlpha!.value = cfg.shadowAlpha
    tu.uHaloStrength!.value = cfg.haloStrength
    tu.uBezelWidth!.value = cfg.bezelWidth
    tu.uIsDark!.value = cfg.isDark

    const mu = tokenMat.uniforms
    mu.uTones!.value = cfg.pal.tones.map(makeColor)
    mu.uKeptColor!.value = makeColor(cfg.pal.kept)
    mu.uShortColor!.value = makeColor(cfg.pal.short)
    mu.uBlankColor!.value = makeColor(cfg.pal.blankToken)
    mu.uInkColor!.value = makeColor(cfg.pal.icon)
    mu.uKeyDir!.value = cfg.key
    mu.uHalfDir!.value = cfg.half
    mu.uAmbient!.value = cfg.ambient
    mu.uEdgeSpent!.value = cfg.edgeSpent
    mu.uEdgeKept!.value = cfg.edgeKept
    mu.uGlossSpent!.value = cfg.glossSpent
    mu.uShineSpent!.value = cfg.shineSpent
    mu.uGlossKept!.value = cfg.glossKept
    mu.uShineKept!.value = cfg.shineKept
    mu.uIsDark!.value = cfg.isDark
  }

  const draw = (frame: TrayFrame, pxPerUnit: number): CanvasImageSource => {
    const w = Math.max(1, Math.round(STAMP_W * pxPerUnit))
    const h = Math.max(1, Math.round(STAMP_H * pxPerUnit))
    if (w !== lastW || h !== lastH) {
      renderer.setSize(w, h, false)
      lastW = w
      lastH = h
    }

    cellData.fill(0)

    let overflowAlpha = frame.activeModel.overflowMore > 0 ? frame.claimAlpha : 0
    const count = Math.min(frame.tokens.length, INSTANCE_COUNT)
    for (let i = 0; i < INSTANCE_COUNT; i++) {
      const i3 = i * 3
      if (i >= count) {
        motions[i3 + 2] = 0
        continue
      }
      const pose = frame.tokens[i]!
      const pt = cellCenter(pose.col, pose.row)
      offsets[i3] = pt.x - STAMP_CENTER_X
      offsets[i3 + 1] = STAMP_CENTER_Y - pt.y
      offsets[i3 + 2] = 3.5

      fronts[i3] = pose.front.faceIndex
      fronts[i3 + 1] = kindCode(pose.front)
      fronts[i3 + 2] = pose.front.tone

      backs[i3] = pose.back.faceIndex
      backs[i3 + 1] = kindCode(pose.back)
      backs[i3 + 2] = pose.back.tone

      const pop = pose.visible ? pose.pop : 0
      if (pose.col === 10 && pop > overflowAlpha) overflowAlpha = pop
      motions[i3] = pose.turn
      motions[i3 + 1] = pose.dir
      motions[i3 + 2] = pop

      if (pose.col >= 0 && pose.col <= 10 && pose.row >= 0 && pose.row <= 9) {
        const texIdx = (pose.row * 11 + pose.col) * 4
        const angle = pose.turn * Math.PI
        const showingSide = pose.turn > 0.5 ? pose.back : pose.front
        const isKeptNow = showingSide.kind === 'kept' ? 1 : 0
        cellData[texIdx] = Math.round(pop * 255)
        cellData[texIdx + 1] = Math.round(Math.abs(Math.cos(angle)) * 255)
        cellData[texIdx + 2] = Math.round(Math.abs(Math.sin(angle)) * 255)
        cellData[texIdx + 3] = Math.round(isKeptNow * pop * 255)
      }
    }

    trayMat.uniforms.uHasOverflow!.value = overflowAlpha
    aOffset.needsUpdate = true
    aFront.needsUpdate = true
    aBack.needsUpdate = true
    aMotion.needsUpdate = true
    cellTexture.needsUpdate = true

    renderer.render(scene, camera)
    return canvas
  }

  return {
    kind: 'webgl',
    setTheme(next) {
      applyThemeUniforms(next)
    },
    setFaces(next) {
      const key = next.map((f) => `${f.id}:${f.fillPath ?? ''}:${f.strokePath ?? ''}`).join('|')
      if (key === lastFacesKey) return
      lastFacesKey = key
      const fresh = buildIconAtlas(next, renderer.capabilities.getMaxAnisotropy())
      atlasTexture.dispose()
      atlasTexture = fresh
      tokenMat.uniforms.uFaces!.value = atlasTexture
    },
    draw,
    dispose() {
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      trayGeo.dispose()
      trayMat.dispose()
      tokenGeo.dispose()
      tokenMat.dispose()
      cellTexture.dispose()
      atlasTexture.dispose()
      renderer.dispose()
    },
  }
}
