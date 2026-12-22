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
import { trayPoint, trayWindow } from '../card/geometry'
import { CARD_PALETTES, hexToRgbTuple, metalOfKind } from '../tones'
import { buildIconAtlas } from './atlas'
import {
  TOKEN_FRAGMENT_SHADER,
  TOKEN_VERTEX_SHADER,
  TRAY_FRAGMENT_SHADER,
  TRAY_VERTEX_SHADER,
} from './shaders'
import type { CanvasTexture } from 'three'
import type { Axis } from '../card/geometry'
import type { ThemePolarity } from '../model'
import type { TrayFrame, TrayRenderer } from './types'

const INSTANCE_COUNT = 110
const COIN_HALF_Z = 3.8

/**
 * Struck coin lathe profile (r, z) mirrored for front and back, with 0.01 split corners so the
 * recessed center field, inner rim bevel, raised crest, outer bevel, and coin edge keep sharp normals:
 * (0, 3), (18.6, 3), (19.6, 3.8), (21.8, 3.8), (23, 2.6).
 */
function buildTokenGeometry(): LatheGeometry {
  const e = 0.01
  const pts = [
    // Back face (-Z), outward from centre
    new Vector2(0, -3.0),
    new Vector2(18.6 - e, -3.0),
    new Vector2(18.6, -3.0),
    new Vector2(18.6 + e, -3.0 - e),
    new Vector2(19.6 - e, -3.8 + e),
    new Vector2(19.6, -3.8),
    new Vector2(19.6 + e, -3.8),
    new Vector2(21.8 - e, -3.8),
    new Vector2(21.8, -3.8),
    new Vector2(21.8 + e, -3.8 + e),
    new Vector2(23.0 - e, -2.6 - e),
    new Vector2(23.0, -2.6),
    new Vector2(23.0, -2.6 + e),
    // Side wall
    new Vector2(23.0, 2.6 - e),
    new Vector2(23.0, 2.6),
    // Front face (+Z), inward to centre
    new Vector2(23.0 - e, 2.6 + e),
    new Vector2(21.8 + e, 3.8 - e),
    new Vector2(21.8, 3.8),
    new Vector2(21.8 - e, 3.8),
    new Vector2(19.6 + e, 3.8),
    new Vector2(19.6, 3.8),
    new Vector2(19.6 - e, 3.8 - e),
    new Vector2(18.6 + e, 3.0 + e),
    new Vector2(18.6, 3.0),
    new Vector2(18.6 - e, 3.0),
    new Vector2(0, 3.0),
  ]
  const geo = new LatheGeometry(pts, 48)
  geo.rotateX(Math.PI / 2)
  geo.computeVertexNormals()
  return geo
}

function makeLinearColor(hex: string): Color {
  return new Color(hex)
}

function makeRawSrgbVec3(hex: string): Vector3 {
  const [r, g, b] = hexToRgbTuple(hex)
  return new Vector3(r / 255, g / 255, b / 255)
}

function themeUniforms(theme: ThemePolarity) {
  const pal = CARD_PALETTES[theme]
  const key = new Vector3(pal.keyLight[0], pal.keyLight[1], pal.keyLight[2]).normalize()
  return {
    pal,
    key,
    metals: pal.metals.map(makeLinearColor),
    inks: pal.inks.map(makeLinearColor),
    wellFloor: makeLinearColor(pal.wellFloor),
    wellShade: makeLinearColor(pal.wellShade),
    wellLit: makeLinearColor(pal.wellLit),
    shadow: makeLinearColor(pal.shadow),
    shadowOffset: new Vector2(pal.shadowOffset[0], pal.shadowOffset[1]),
    shadowAlpha: pal.shadowAlpha,
    ambient: pal.ambient,
    groundSrgb: makeRawSrgbVec3(pal.ground),
  }
}

/**
 * Custom Three.js WebGL renderer for the Patina 100-coin tray.
 * Supports `'none'`, `'column'`, and `'row'` overflow axes in one shared tray coordinate space.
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
  let currentAxis: Axis = 'column'
  let win = trayWindow(currentAxis)

  const camera = new OrthographicCamera(-win.w / 2, win.w / 2, win.h / 2, -win.h / 2, 0.1, 200)
  camera.position.set(0, 0, 100)
  camera.lookAt(0, 0, 0)

  // 11 x 10 RGBA Uint8 DataTexture encoding per-cell (visible, |cos turn|, lift, dim)
  const cellData = new Uint8Array(11 * 10 * 4)
  const cellTexture = new DataTexture(cellData, 11, 10, RGBAFormat, UnsignedByteType)
  cellTexture.minFilter = NearestFilter
  cellTexture.magFilter = NearestFilter
  cellTexture.needsUpdate = true

  let atlasTexture: CanvasTexture = buildIconAtlas([], renderer.capabilities.getMaxAnisotropy())
  let cfg = themeUniforms(initialTheme)

  // Unit plane scaled to trayWindow(axis) so changing axis never reallocates geometry.
  const trayGeo = new PlaneGeometry(1, 1)
  const trayMat = new ShaderMaterial({
    vertexShader: TRAY_VERTEX_SHADER,
    fragmentShader: TRAY_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uWin: { value: new Vector2(win.w, win.h) },
      uPx: { value: 1 },
      uWellFloor: { value: cfg.wellFloor },
      uWellShade: { value: cfg.wellShade },
      uWellLit: { value: cfg.wellLit },
      uShadow: { value: cfg.shadow },
      uShadowOffset: { value: cfg.shadowOffset },
      uShadowAlpha: { value: cfg.shadowAlpha },
      uCellState: { value: cellTexture },
    },
  })
  const trayMesh = new Mesh(trayGeo, trayMat)
  trayMesh.scale.set(win.w, win.h, 1)
  trayMesh.position.set(0, 0, 0)
  scene.add(trayMesh)

  // 110 instanced struck metal coins
  const tokenGeo = buildTokenGeometry()
  const offsets = new Float32Array(INSTANCE_COUNT * 3)
  const fronts = new Float32Array(INSTANCE_COUNT * 2)
  const backs = new Float32Array(INSTANCE_COUNT * 2)
  const motions = new Float32Array(INSTANCE_COUNT * 4)

  const aOffset = new InstancedBufferAttribute(offsets, 3)
  const aFront = new InstancedBufferAttribute(fronts, 2)
  const aBack = new InstancedBufferAttribute(backs, 2)
  const aMotion = new InstancedBufferAttribute(motions, 4)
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
      uMetals: { value: cfg.metals },
      uInks: { value: cfg.inks },
      uKeyDir: { value: cfg.key },
      uAmbient: { value: cfg.ambient },
      uGround: { value: cfg.groundSrgb },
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
    tu.uWellFloor!.value = cfg.wellFloor
    tu.uWellShade!.value = cfg.wellShade
    tu.uWellLit!.value = cfg.wellLit
    tu.uShadow!.value = cfg.shadow
    tu.uShadowOffset!.value = cfg.shadowOffset
    tu.uShadowAlpha!.value = cfg.shadowAlpha

    const mu = tokenMat.uniforms
    mu.uMetals!.value = cfg.metals
    mu.uInks!.value = cfg.inks
    mu.uKeyDir!.value = cfg.key
    mu.uAmbient!.value = cfg.ambient
    mu.uGround!.value = cfg.groundSrgb
  }

  const draw = (frame: TrayFrame, pxPerUnit: number, axis: Axis = 'column'): CanvasImageSource => {
    if (axis !== currentAxis) {
      currentAxis = axis
      win = trayWindow(axis)
      camera.left = -win.w / 2
      camera.right = win.w / 2
      camera.top = win.h / 2
      camera.bottom = -win.h / 2
      camera.updateProjectionMatrix()
      trayMesh.scale.set(win.w, win.h, 1)
      ;(trayMat.uniforms.uWin!.value as Vector2).set(win.w, win.h)
    }

    const safePx = Math.max(0.1, pxPerUnit)
    const w = Math.max(1, Math.round(win.w * safePx))
    const h = Math.max(1, Math.round(win.h * safePx))
    if (w !== lastW || h !== lastH) {
      renderer.setSize(w, h, false)
      lastW = w
      lastH = h
    }
    trayMat.uniforms.uPx!.value = 1 / safePx

    cellData.fill(0)

    const count = Math.min(frame.tokens.length, INSTANCE_COUNT)
    const halfW = win.w * 0.5
    const halfH = win.h * 0.5

    for (let i = 0; i < INSTANCE_COUNT; i++) {
      const i2 = i * 2
      const i3 = i * 3
      const i4 = i * 4
      if (i >= count) {
        motions[i4 + 2] = 0
        continue
      }
      const pose = frame.tokens[i]!
      const pt = trayPoint(pose.col, pose.row, axis)
      offsets[i3] = pt.x - halfW
      offsets[i3 + 1] = halfH - pt.y
      offsets[i3 + 2] = COIN_HALF_Z

      fronts[i2] = pose.front.faceIndex
      fronts[i2 + 1] = metalOfKind(pose.front.kind, pose.front.tone)

      backs[i2] = pose.back.faceIndex
      backs[i2 + 1] = metalOfKind(pose.back.kind, pose.back.tone)

      const pop = pose.visible ? pose.pop : 0
      const dim = frame.dim?.[i] ?? 0
      motions[i4] = pose.turn
      motions[i4 + 1] = pose.dir
      motions[i4 + 2] = pop
      motions[i4 + 3] = dim

      if (pose.col >= 0 && pose.col <= 10 && pose.row >= 0 && pose.row <= 9) {
        const texIdx = (pose.row * 11 + pose.col) * 4
        const angle = pose.turn * Math.PI
        cellData[texIdx] = Math.round(pop * 255)
        cellData[texIdx + 1] = Math.round(Math.abs(Math.cos(angle)) * 255)
        cellData[texIdx + 2] = Math.round(Math.abs(Math.sin(angle)) * 255)
        cellData[texIdx + 3] = Math.round(Math.max(0, Math.min(1, dim)) * 255)
      }
    }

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
      renderer.forceContextLoss()
      renderer.dispose()
    },
  }
}
