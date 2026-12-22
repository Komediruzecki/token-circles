import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  DepthTexture,
  DoubleSide,
  DynamicDrawUsage,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedMesh,
  LatheGeometry,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { CARD_PALETTES, hexToRgbTuple } from '../../whereItWent/tones'
import { COLUMN_PITCH_RAD, GLASS_INNER_RADIUS } from '../model'
import { buildDiscEngravingCanvas } from './engraving'
import { COL_WIN_BELOW_FOOT, COL_WIN_HALF_W, columnWindow } from './geometry'
import { buildCircleNoteCanvas } from './noteArt'
import { POUR_COIN_HEIGHT, POUR_COIN_RADIUS } from './pourData'
import {
  COIN_FRAGMENT_SHADER,
  COIN_VERTEX_SHADER,
  CORE_CYL_FRAGMENT_SHADER,
  CORE_CYL_VERTEX_SHADER,
  DISC_FRAGMENT_SHADER,
  DISC_VERTEX_SHADER,
  GLASS_FRAGMENT_SHADER,
  GLASS_VERTEX_SHADER,
  NOTE_FRAGMENT_SHADER,
  NOTE_VERTEX_SHADER,
} from './shaders'
import type { ThemePolarity } from '../../whereItWent/model'
import type { ColumnFrame, ColumnRenderer } from './types'

const MAX_COINS = 1400
const MAX_NOTES = 220
const MAX_DISCS = 8

function makeLinearColor(hex: string): Color {
  return new Color(hex)
}

function makeRawSrgbVec3(hex: string): Vector3 {
  const [r, g, b] = hexToRgbTuple(hex)
  return new Vector3(r / 255, g / 255, b / 255)
}

/** Struck coin lathe profile around local +Y axis: radius 16.5, thickness 3.6, raised rim. */
function buildStruckCoinGeo(): LatheGeometry {
  const r = POUR_COIN_RADIUS
  const hh = POUR_COIN_HEIGHT * 0.5
  const field = hh * 0.78
  const e = 0.02
  const pts = [
    new Vector2(0, -field),
    new Vector2(r * 0.8 - e, -field),
    new Vector2(r * 0.84, -hh),
    new Vector2(r * 0.94, -hh),
    new Vector2(r, -hh * 0.68),
    new Vector2(r, hh * 0.68),
    new Vector2(r * 0.94, hh),
    new Vector2(r * 0.84, hh),
    new Vector2(r * 0.8 - e, field),
    new Vector2(0, field),
  ]
  const geo = new LatheGeometry(pts, 20)
  geo.computeVertexNormals()
  return geo
}

/** Curved cotton-rag Circle note base plane (150 x 100 in X/Z, deformed in vertex shader). */
function buildCircleNoteGeo(): PlaneGeometry {
  const geo = new PlaneGeometry(150, 100, 10, 4)
  geo.rotateX(-Math.PI / 2)
  return geo
}

function themeUniforms(theme: ThemePolarity) {
  const pal = CARD_PALETTES[theme]
  const key = new Vector3(pal.keyLight[0], pal.keyLight[1], pal.keyLight[2]).normalize()
  const rimAngle = (52 * Math.PI) / 180
  const rim = new Vector3(Math.sin(rimAngle), 0.32, Math.cos(rimAngle)).normalize()
  return {
    copper: makeLinearColor(pal.metals[0]),
    bronze: makeLinearColor(pal.metals[3]),
    verdigris: makeLinearColor(pal.metals[9]),
    alloys: pal.metals.slice(0, 8).map(makeLinearColor),
    key,
    rim,
    ambient: pal.ambient,
    groundSrgb: makeRawSrgbVec3(pal.ground),
    isDark: theme === 'dark' ? 1.0 : 0.0,
  }
}

/**
 * Two-pass Three.js WebGL renderer for In the Jar: Core Sample.
 * Pass 1 renders coins, curved Circle notes, brass engraved year discs, and dark core cylinders
 * into a multisampled depth-buffered render target.
 * Pass 2 composites the borosilicate glass cylinder with exact Snell refraction, 12-tap depth
 * contact AO, Schlick Fresnel walls, dual studio softbox strips, and base crescent caustic.
 */
export function createWebglColumnRenderer(
  initialTheme: ThemePolarity,
  onContextLost?: () => void
): ColumnRenderer {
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

  const handleContextLost = (ev: Event) => {
    ev.preventDefault()
    onContextLost?.()
  }
  canvas.addEventListener('webglcontextlost', handleContextLost, false)

  const isWebGL2 = renderer.capabilities.isWebGL2
  const supportsHalfFloat = isWebGL2 || Boolean(renderer.extensions.get('OES_texture_half_float'))

  let rtW = 4
  let rtH = 4
  const createTarget = (w: number, h: number): WebGLRenderTarget => {
    const depthTexture = new DepthTexture(w, h)
    depthTexture.type = UnsignedIntType
    return new WebGLRenderTarget(w, h, {
      format: RGBAFormat,
      type: supportsHalfFloat ? HalfFloatType : UnsignedByteType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: true,
      depthTexture,
      samples: isWebGL2 && w >= 280 ? 4 : 0,
    })
  }
  let target = createTarget(rtW, rtH)

  // Pass 1: Contents scene & pitched orthographic camera
  const contentsScene = new Scene()
  let currentH = 556
  let win = columnWindow(currentH)
  const camera = new OrthographicCamera(
    -COL_WIN_HALF_W,
    COL_WIN_HALF_W,
    win.h * 0.5,
    -win.h * 0.5,
    10,
    1200
  )

  const updateCamera = (colH: number) => {
    currentH = colH
    win = columnWindow(colH)
    camera.left = -COL_WIN_HALF_W
    camera.right = COL_WIN_HALF_W
    camera.top = win.h * 0.5
    camera.bottom = -win.h * 0.5
    camera.updateProjectionMatrix()

    const centerScreenY = win.h * 0.5 - COL_WIN_BELOW_FOOT
    const centerWorldY = centerScreenY / Math.cos(COLUMN_PITCH_RAD)
    const dist = 520
    camera.position.set(
      0,
      centerWorldY + dist * Math.sin(COLUMN_PITCH_RAD),
      dist * Math.cos(COLUMN_PITCH_RAD)
    )
    camera.lookAt(0, centerWorldY, 0)
  }
  updateCamera(currentH)

  let cfg = themeUniforms(initialTheme)
  let currentTheme = initialTheme

  // Dark inner core cylinders (up to 8 layers)
  const coreGeo = new CylinderGeometry(54, 54, 1, 24, 1, false)
  const coreMeshes: Mesh[] = []
  const coreMats: ShaderMaterial[] = []
  for (let i = 0; i < MAX_DISCS; i++) {
    const mat = new ShaderMaterial({
      vertexShader: CORE_CYL_VERTEX_SHADER,
      fragmentShader: CORE_CYL_FRAGMENT_SHADER,
      uniforms: {
        uColor: { value: new Color('#1A1815') },
        uGround: { value: cfg.groundSrgb },
        uDim: { value: 0 },
        uClearY: { value: -1 },
      },
    })
    const m = new Mesh(coreGeo, mat)
    m.visible = false
    contentsScene.add(m)
    coreMeshes.push(m)
    coreMats.push(mat)
  }

  // Instanced struck coins (1,400 capacity)
  const coinGeo = buildStruckCoinGeo()
  const coinPosScale = new Float32Array(MAX_COINS * 4)
  const coinNormSeed = new Float32Array(MAX_COINS * 4)
  const coinMeta = new Float32Array(MAX_COINS * 4)

  const aPosScale = new InstancedBufferAttribute(coinPosScale, 4)
  const aNormSeed = new InstancedBufferAttribute(coinNormSeed, 4)
  const aMeta = new InstancedBufferAttribute(coinMeta, 4)
  aPosScale.setUsage(DynamicDrawUsage)
  aNormSeed.setUsage(DynamicDrawUsage)
  aMeta.setUsage(DynamicDrawUsage)
  coinGeo.setAttribute('aPosScale', aPosScale)
  coinGeo.setAttribute('aNormSeed', aNormSeed)
  coinGeo.setAttribute('aMeta', aMeta)

  const coinMat = new ShaderMaterial({
    vertexShader: COIN_VERTEX_SHADER,
    fragmentShader: COIN_FRAGMENT_SHADER,
    uniforms: {
      uCopper: { value: cfg.copper },
      uBronze: { value: cfg.bronze },
      uVerdigris: { value: cfg.verdigris },
      uAlloys: { value: cfg.alloys },
      uKeyDir: { value: cfg.key },
      uRimDir: { value: cfg.rim },
      uAmbient: { value: cfg.ambient },
      uGround: { value: cfg.groundSrgb },
      uClearY: { value: -1 },
    },
  })
  const coinsMesh = new InstancedMesh(coinGeo, coinMat, MAX_COINS)
  coinsMesh.frustumCulled = false
  contentsScene.add(coinsMesh)

  // Instanced curved Circle notes (220 capacity)
  const makeNoteTex = (theme: ThemePolarity): CanvasTexture => {
    const tex = new CanvasTexture(buildCircleNoteCanvas(theme))
    tex.colorSpace = SRGBColorSpace
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
    tex.needsUpdate = true
    return tex
  }
  let noteTex = makeNoteTex(initialTheme)

  const noteGeo = buildCircleNoteGeo()
  const notePosArr = new Float32Array(MAX_NOTES * 4)
  const noteRotArr = new Float32Array(MAX_NOTES * 4)
  const noteMetaArr = new Float32Array(MAX_NOTES * 2)

  const aNotePos = new InstancedBufferAttribute(notePosArr, 4)
  const aNoteRot = new InstancedBufferAttribute(noteRotArr, 4)
  const aNoteMeta = new InstancedBufferAttribute(noteMetaArr, 2)
  aNotePos.setUsage(DynamicDrawUsage)
  aNoteRot.setUsage(DynamicDrawUsage)
  aNoteMeta.setUsage(DynamicDrawUsage)
  noteGeo.setAttribute('aNotePos', aNotePos)
  noteGeo.setAttribute('aNoteRot', aNoteRot)
  noteGeo.setAttribute('aNoteMeta', aNoteMeta)

  const noteMat = new ShaderMaterial({
    vertexShader: NOTE_VERTEX_SHADER,
    fragmentShader: NOTE_FRAGMENT_SHADER,
    side: DoubleSide,
    uniforms: {
      uNoteTex: { value: noteTex },
      uKeyDir: { value: cfg.key },
      uRimDir: { value: cfg.rim },
      uAmbient: { value: cfg.ambient },
      uGround: { value: cfg.groundSrgb },
      uClearY: { value: -1 },
    },
  })
  const notesMesh = new InstancedMesh(noteGeo, noteMat, MAX_NOTES)
  notesMesh.frustumCulled = false
  contentsScene.add(notesMesh)

  // Brushed-brass engraved year discs (up to 8 layers)
  // Single closed CylinderGeometry avoids side/cap z-fighting: group 0 = engraved side, groups 1-2 = caps.
  // Rotating Math.PI around Y places u = 0.5 directly at +Z (facing camera left-to-right).
  const discGeo = new CylinderGeometry(
    GLASS_INNER_RADIUS - 0.5,
    GLASS_INNER_RADIUS - 0.5,
    22,
    64,
    1,
    false
  )
  discGeo.rotateY(Math.PI)

  const discTexCache = new Map<string, CanvasTexture>()
  const isJostLoaded = (): boolean => {
    try {
      return typeof document !== 'undefined' && (document.fonts?.check('600 16px Jost') ?? false)
    } catch {
      return true
    }
  }
  const getDiscTexture = (label: string, theme: ThemePolarity): CanvasTexture => {
    const key = `${theme}:${isJostLoaded() ? 1 : 0}:${label}`
    const hit = discTexCache.get(key)
    if (hit) return hit
    const tex = new CanvasTexture(buildDiscEngravingCanvas(label, theme))
    tex.colorSpace = SRGBColorSpace
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
    tex.needsUpdate = true
    if (discTexCache.size > 32) {
      for (const old of discTexCache.values()) old.dispose()
      discTexCache.clear()
    }
    discTexCache.set(key, tex)
    return tex
  }

  const discMeshes: Array<{ mesh: Mesh; sideMat: ShaderMaterial; capMat: ShaderMaterial }> = []
  const placeholderTex = getDiscTexture('', initialTheme)
  for (let i = 0; i < MAX_DISCS; i++) {
    const sideMat = new ShaderMaterial({
      vertexShader: DISC_VERTEX_SHADER,
      fragmentShader: DISC_FRAGMENT_SHADER,
      transparent: true,
      uniforms: {
        uDiscTex: { value: placeholderTex },
        uKeyDir: { value: cfg.key },
        uRimDir: { value: cfg.rim },
        uAmbient: { value: cfg.ambient },
        uGround: { value: cfg.groundSrgb },
        uDim: { value: 0 },
        uAlpha: { value: 1 },
        uClearY: { value: -1 },
        uIsCap: { value: 0 },
      },
    })
    const capMat = new ShaderMaterial({
      vertexShader: DISC_VERTEX_SHADER,
      fragmentShader: DISC_FRAGMENT_SHADER,
      transparent: true,
      uniforms: {
        uDiscTex: { value: placeholderTex },
        uKeyDir: { value: cfg.key },
        uRimDir: { value: cfg.rim },
        uAmbient: { value: cfg.ambient },
        uGround: { value: cfg.groundSrgb },
        uDim: { value: 0 },
        uAlpha: { value: 1 },
        uClearY: { value: -1 },
        uIsCap: { value: 1 },
      },
    })
    const mesh = new Mesh(discGeo, [sideMat, capMat, capMat])
    mesh.visible = false
    contentsScene.add(mesh)
    discMeshes.push({ mesh, sideMat, capMat })
  }

  // Pass 2: Fullscreen optical glass refraction & contact AO shader
  const glassScene = new Scene()
  const glassCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const glassGeo = new PlaneGeometry(2, 2)
  const glassMat = new ShaderMaterial({
    vertexShader: GLASS_VERTEX_SHADER,
    fragmentShader: GLASS_FRAGMENT_SHADER,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uContents: { value: target.texture },
      uDepth: { value: target.depthTexture },
      uWinSize: { value: new Vector2(win.w, win.h) },
      uColHeight: { value: currentH },
      uBelowFoot: { value: COL_WIN_BELOW_FOOT },
      uGround: { value: cfg.groundSrgb },
      uIsDark: { value: cfg.isDark },
      uSweep: { value: -1 },
      uGoalRingY: { value: -1 },
      uGoalRingAlpha: { value: 0 },
    },
  })
  const glassQuad = new Mesh(glassGeo, glassMat)
  glassScene.add(glassQuad)

  const syncTheme = (theme: ThemePolarity) => {
    if (theme === currentTheme) return
    currentTheme = theme
    cfg = themeUniforms(theme)

    const freshNote = makeNoteTex(theme)
    noteTex.dispose()
    noteTex = freshNote

    coinMat.uniforms.uCopper!.value = cfg.copper
    coinMat.uniforms.uBronze!.value = cfg.bronze
    coinMat.uniforms.uVerdigris!.value = cfg.verdigris
    coinMat.uniforms.uAlloys!.value = cfg.alloys
    coinMat.uniforms.uKeyDir!.value = cfg.key
    coinMat.uniforms.uRimDir!.value = cfg.rim
    coinMat.uniforms.uAmbient!.value = cfg.ambient
    coinMat.uniforms.uGround!.value = cfg.groundSrgb

    noteMat.uniforms.uNoteTex!.value = noteTex
    noteMat.uniforms.uKeyDir!.value = cfg.key
    noteMat.uniforms.uRimDir!.value = cfg.rim
    noteMat.uniforms.uAmbient!.value = cfg.ambient
    noteMat.uniforms.uGround!.value = cfg.groundSrgb

    for (const m of coreMats) {
      m.uniforms.uGround!.value = cfg.groundSrgb
    }
    for (const d of discMeshes) {
      for (const dm of [d.sideMat, d.capMat]) {
        dm.uniforms.uKeyDir!.value = cfg.key
        dm.uniforms.uRimDir!.value = cfg.rim
        dm.uniforms.uAmbient!.value = cfg.ambient
        dm.uniforms.uGround!.value = cfg.groundSrgb
      }
    }
    glassMat.uniforms.uGround!.value = cfg.groundSrgb
    glassMat.uniforms.uIsDark!.value = cfg.isDark
  }

  let lastW = 0
  let lastH = 0

  const draw = (frame: ColumnFrame, pxPerUnit: number): CanvasImageSource => {
    syncTheme(frame.theme)
    if (Math.abs(frame.columnHeight - currentH) > 0.5) {
      updateCamera(frame.columnHeight)
      ;(glassMat.uniforms.uWinSize!.value as Vector2).set(win.w, win.h)
      glassMat.uniforms.uColHeight!.value = currentH
    }

    const safePx = Math.max(0.15, pxPerUnit)
    const w = Math.max(1, Math.round(win.w * safePx))
    const h = Math.max(1, Math.round(win.h * safePx))

    if (w !== lastW || h !== lastH) {
      renderer.setSize(w, h, false)
      lastW = w
      lastH = h
    }
    if (w !== rtW || h !== rtH) {
      rtW = w
      rtH = h
      const nextTarget = createTarget(w, h)
      target.depthTexture?.dispose()
      target.dispose()
      target = nextTarget
      glassMat.uniforms.uContents!.value = target.texture
      glassMat.uniforms.uDepth!.value = target.depthTexture
    }

    const clearY = frame.clearLineY ?? -1
    coinMat.uniforms.uClearY!.value = clearY
    noteMat.uniforms.uClearY!.value = clearY

    // Update dark core cylinders
    for (let i = 0; i < MAX_DISCS; i++) {
      const m = coreMeshes[i]!
      const mat = coreMats[i]!
      const core = frame.cores[i]
      if (!core || core.top - core.bottom <= 2) {
        m.visible = false
        continue
      }
      const ch = core.top - core.bottom - 14
      if (ch <= 2) {
        m.visible = false
        continue
      }
      m.visible = true
      m.scale.set(1, ch, 1)
      m.position.set(0, core.bottom + ch * 0.5, -18)
      // Near-black interior shadow core prevents flat color slabs peeking through coin gaps
      const colHex =
        core.mix === 'notes'
          ? frame.theme === 'dark'
            ? '#1E1A14'
            : '#3D372C'
          : frame.theme === 'dark'
            ? '#0B0A08'
            : '#1C1A16'
      ;(mat.uniforms.uColor!.value as Color).set(colHex)
      mat.uniforms.uDim!.value = core.dim
      mat.uniforms.uClearY!.value = clearY
    }

    // Update instanced coins (draw only active instances)
    const cCount = Math.min(frame.coins.length, MAX_COINS)
    coinsMesh.count = cCount
    for (let i = 0; i < cCount; i++) {
      const i4 = i * 4
      const c = frame.coins[i]!
      coinPosScale[i4] = c.x
      coinPosScale[i4 + 1] = c.y
      coinPosScale[i4 + 2] = c.z
      coinPosScale[i4 + 3] = c.scale

      coinNormSeed[i4] = c.nx
      coinNormSeed[i4 + 1] = c.ny
      coinNormSeed[i4 + 2] = c.nz
      coinNormSeed[i4 + 3] = c.seed

      coinMeta[i4] = c.oxidation
      coinMeta[i4 + 1] = c.isYear ? -1 : c.alloyTone
      coinMeta[i4 + 2] = c.dim
      coinMeta[i4 + 3] = 0
    }
    aPosScale.needsUpdate = true
    aNormSeed.needsUpdate = true
    aMeta.needsUpdate = true

    // Update instanced curved Circle notes (draw only active instances)
    const nCount = Math.min(frame.notes.length, MAX_NOTES)
    notesMesh.count = nCount
    for (let i = 0; i < nCount; i++) {
      const i4 = i * 4
      const i2 = i * 2
      const nt = frame.notes[i]!
      notePosArr[i4] = nt.x
      notePosArr[i4 + 1] = nt.y
      notePosArr[i4 + 2] = nt.z
      notePosArr[i4 + 3] = nt.scale

      noteRotArr[i4] = nt.yaw
      noteRotArr[i4 + 1] = nt.pitch
      noteRotArr[i4 + 2] = nt.roll
      noteRotArr[i4 + 3] = nt.bend

      noteMetaArr[i2] = nt.dim
      noteMetaArr[i2 + 1] = nt.seed
    }
    aNotePos.needsUpdate = true
    aNoteRot.needsUpdate = true
    aNoteMeta.needsUpdate = true

    // Update engraved brass discs
    for (let i = 0; i < MAX_DISCS; i++) {
      const slot = discMeshes[i]!
      const disc = frame.discs[i]
      if (!disc || disc.alpha <= 0.01) {
        slot.mesh.visible = false
        continue
      }
      const tex = getDiscTexture(disc.label, frame.theme)
      slot.mesh.visible = true
      const cy = disc.y + 11
      slot.mesh.position.set(0, cy, 0)
      slot.sideMat.uniforms.uDiscTex!.value = tex
      for (const dm of [slot.sideMat, slot.capMat]) {
        dm.uniforms.uDim!.value = disc.dim
        dm.uniforms.uAlpha!.value = disc.alpha
        dm.uniforms.uClearY!.value = clearY
      }
    }

    // Pass 1: Render column contents to depth-enabled MSAA target
    renderer.setRenderTarget(target)
    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, true, false)
    renderer.render(contentsScene, camera)

    // Pass 2: Composite refracted glass cylinder + contact AO + goal ring to canvas
    glassMat.uniforms.uSweep!.value = frame.sweep ?? -1
    glassMat.uniforms.uGoalRingY!.value = frame.goalRingY ?? -1
    glassMat.uniforms.uGoalRingAlpha!.value = frame.goalRingAlpha

    renderer.setRenderTarget(null)
    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, false, false)
    renderer.render(glassScene, glassCamera)

    return canvas
  }

  return {
    kind: 'webgl',
    draw,
    dispose() {
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      target.depthTexture?.dispose()
      target.dispose()
      coreGeo.dispose()
      for (const m of coreMats) m.dispose()
      coinGeo.dispose()
      coinMat.dispose()
      noteGeo.dispose()
      noteMat.dispose()
      noteTex.dispose()
      discGeo.dispose()
      for (const d of discMeshes) {
        d.sideMat.dispose()
        d.capMat.dispose()
      }
      for (const tex of discTexCache.values()) tex.dispose()
      discTexCache.clear()
      glassGeo.dispose()
      glassMat.dispose()
      renderer.forceContextLoss()
      renderer.dispose()
    },
  }
}
