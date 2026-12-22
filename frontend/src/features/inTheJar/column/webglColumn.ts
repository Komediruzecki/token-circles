import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DepthTexture,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  NoToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  Quaternion,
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
import { BRASS_F0, resolveMetalPbr } from '../../publicCards/mint/alloys'
import { buildMintCoinGeometry } from '../../publicCards/mint/coinGeometry'
import {
  createMintCoinMaterial,
  onMintMapsReady,
  waitForMintMaps,
} from '../../publicCards/mint/coinMaterial'
import { createMintStudio } from '../../publicCards/mint/studio'
import { CARD_PALETTES, hexToRgbTuple } from '../../whereItWent/tones'
import { COLUMN_PITCH_RAD, DISC_HEIGHT_UNITS, GLASS_INNER_RADIUS } from '../model'
import { buildDiscEngravingTextures } from './engraving'
import { COL_WIN_BELOW_FOOT, COL_WIN_HALF_W, columnWindow } from './geometry'
import { buildCircleNoteCanvas } from './noteArt'
import { POUR_COIN_HEIGHT, POUR_COIN_RADIUS, POUR_NOTE_DEPTH, POUR_NOTE_WIDTH } from './pourData'
import { GLASS_FRAGMENT_SHADER, GLASS_VERTEX_SHADER } from './shaders'
import type { MintStudio } from '../../publicCards/mint/studio'
import type { ThemePolarity } from '../../whereItWent/model'
import type { ColumnFrame, ColumnRenderer } from './types'

const MAX_COINS = 1600
const MAX_NOTES = 240
const MAX_DISCS = 8

function makeRawSrgbVec3(hex: string): Vector3 {
  const [r, g, b] = hexToRgbTuple(hex)
  return new Vector3(r / 255, g / 255, b / 255)
}

/**
 * Build a turned brass separator ring geometry (`r = 93.5, h = 22`) with clean 1.4-unit 45-degree
 * top and bottom bevels (no knurling or beads).
 * Group 0 = outer cylindrical wall + bevels (planar cylindrical UV with u = 0.5 at +Z).
 * Group 1 = flat machined top and bottom caps.
 */
function buildTurnedBrassRingGeo(): BufferGeometry {
  const R = GLASS_INNER_RADIUS - 0.5 // 93.5
  const hh = DISC_HEIGHT_UNITS * 0.5 // 11.0
  const bev = 1.4
  const segs = 64

  interface BandSpec {
    r0: number
    y0: number
    v0: number
    r1: number
    y1: number
    v1: number
    group: number
  }

  const bands: readonly BandSpec[] = [
    // Group 0: outer wall + 1.4u top/bottom bevels (mapped continuously over v in [0..1])
    {
      r0: R - bev,
      y0: hh,
      v0: 1.0,
      r1: R,
      y1: hh - bev,
      v1: 1.0 - bev / DISC_HEIGHT_UNITS,
      group: 0,
    },
    {
      r0: R,
      y0: hh - bev,
      v0: 1.0 - bev / DISC_HEIGHT_UNITS,
      r1: R,
      y1: -hh + bev,
      v1: bev / DISC_HEIGHT_UNITS,
      group: 0,
    },
    { r0: R, y0: -hh + bev, v0: bev / DISC_HEIGHT_UNITS, r1: R - bev, y1: -hh, v1: 0.0, group: 0 },
    // Group 1: flat top and bottom machined caps
    { r0: 0, y0: hh, v0: 0.5, r1: R - bev, y1: hh, v1: 0.5, group: 1 },
    { r0: R - bev, y0: -hh, v0: 0.5, r1: 0, y1: -hh, v1: 0.5, group: 1 },
  ]

  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const idx0: number[] = []
  const idx1: number[] = []

  for (const b of bands) {
    const dr = b.r1 - b.r0
    const dy = b.y1 - b.y0
    const len = Math.hypot(dr, dy) || 1
    // Clockwise from top center outward -> outward normal is (-dy, dr)
    const nr = -dy / len
    const ny = dr / len

    const baseVert = positions.length / 3
    const stride = segs + 1

    for (let ring = 0; ring < 2; ring++) {
      const r = ring === 0 ? b.r0 : b.r1
      const y = ring === 0 ? b.y0 : b.y1
      const v = ring === 0 ? b.v0 : b.v1
      for (let s = 0; s <= segs; s++) {
        // u = 0 at -Z, u = 0.25 at -X (left), u = 0.5 at +Z (front center), u = 0.75 at +X (right)
        // As u goes 0.25 -> 0.5 -> 0.75, x goes -R -> 0 -> +R so engraved text reads left-to-right!
        const u = s / segs
        const phi = u * Math.PI * 2
        const sinP = Math.sin(phi)
        const cosP = Math.cos(phi)
        const x = -sinP * r
        const z = -cosP * r
        positions.push(x, y, z)
        normals.push(-sinP * nr, ny, -cosP * nr)
        uvs.push(u, v)
      }
    }

    const target = b.group === 0 ? idx0 : idx1
    for (let s = 0; s < segs; s++) {
      const i0 = baseVert + s
      const i1 = baseVert + s + 1
      const i2 = baseVert + stride + s
      const i3 = baseVert + stride + s + 1
      // Outward CCW winding when viewed from outside (+Z)
      target.push(i0, i2, i1)
      target.push(i1, i2, i3)
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geo.setIndex([...idx0, ...idx1])
  geo.clearGroups()
  geo.addGroup(0, idx0.length, 0)
  geo.addGroup(idx0.length, idx1.length, 1)
  geo.computeBoundingSphere()
  return geo
}

/**
 * Procedural cotton-rag fibre and handling-crease tangent-space normal map (`688 x 320`, matching
 * the `168 x 78` 3D note aspect ratio) for Circle notes.
 */
function buildNoteNormalCanvas(): HTMLCanvasElement {
  const w = 688
  const h = 320
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  // Paint grayscale height field (soft creases + fine cotton rag grain)
  const hCanvas = document.createElement('canvas')
  hCanvas.width = w
  hCanvas.height = h
  const hctx = hCanvas.getContext('2d')
  if (!hctx) return canvas

  hctx.fillStyle = '#808080'
  hctx.fillRect(0, 0, w, h)

  // Soft fold creases across the cotton sheet
  let seed = 0x51a7b3c9
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < 14; i++) {
    const x0 = rand() * w
    const y0 = rand() * h
    const ang = (rand() - 0.5) * Math.PI
    const len = 90 + rand() * 190
    hctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)'
    hctx.lineWidth = 6 + rand() * 10
    hctx.lineCap = 'round'
    hctx.beginPath()
    hctx.moveTo(x0, y0)
    hctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len)
    hctx.stroke()
  }

  // Fine cotton rag fibre micro-relief
  hctx.lineWidth = 1.2
  for (let i = 0; i < 900; i++) {
    const x = rand() * w
    const y = rand() * h
    const ang = rand() * Math.PI * 2
    const len = 4 + rand() * 10
    hctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)'
    hctx.beginPath()
    hctx.moveTo(x, y)
    hctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    hctx.stroke()
  }

  const src = hctx.getImageData(0, 0, w, h).data
  const dst = ctx.createImageData(w, h)
  const out = dst.data
  const hAt = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(w - 1, x))
    const cy = Math.max(0, Math.min(h - 1, y))
    return (src[(cy * w + cx) * 4] ?? 128) / 255
  }

  const strength = 2.2
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength
      const nx = -dx
      const ny = dy
      const nz = 1.0
      const len = Math.hypot(nx, ny, nz) || 1
      const idx = (y * w + x) * 4
      out[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255)
      out[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255)
      out[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255)
      out[idx + 3] = 255
    }
  }
  ctx.putImageData(dst, 0, 0)
  return canvas
}

/** Curved cotton-rag Circle note base plane (`168 x 78` in X/Z, smoothly curled in vertex shader). */
function buildCircleNoteGeo(): PlaneGeometry {
  const geo = new PlaneGeometry(POUR_NOTE_WIDTH, POUR_NOTE_DEPTH, 16, 6)
  geo.rotateX(-Math.PI / 2)
  return geo
}

interface DiscTexBundle {
  albedo: CanvasTexture
  normal: CanvasTexture
  roughness: CanvasTexture
}

/**
 * Two-pass PBR Three.js WebGL renderer for In the Jar: Core Sample.
 * Pass 1 renders struck PBR coins (shared `publicCards/mint/`), curved cotton Circle notes, and
 * anisotropic turned brass year rings with real directional shadow maps into a linear HDR HalfFloat
 * MSAA + depth render target (zero dark core cylinders).
 * Pass 2 applies Snell cylindrical refraction, 12-tap depth contact AO, Khronos PBR Neutral tone
 * mapping + sRGB encoding, studio softbox reflections, and a clean optical base (never mirroring contents).
 */
export function createWebglColumnRenderer(
  initialTheme: ThemePolarity,
  onContextLost?: () => void,
  onMapsReady?: () => void,
  onContextRestored?: () => void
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
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = NoToneMapping // Pass 2 applies Khronos PBR Neutral + linearToSrgb after contactAO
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

  const unsubMaps = onMapsReady ? onMintMapsReady(onMapsReady) : null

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

  // Pass 1: PBR Contents scene & pitched orthographic camera
  const contentsScene = new Scene()
  let currentH = 556
  let win = columnWindow(currentH)
  const camera = new OrthographicCamera(
    -COL_WIN_HALF_W,
    COL_WIN_HALF_W,
    win.h * 0.5,
    -win.h * 0.5,
    10,
    1400
  )

  let currentTheme: ThemePolarity = initialTheme
  const buildStudio = (theme: ThemePolarity): MintStudio => {
    const st = createMintStudio(renderer, theme, {
      shadowMapSize: 2048,
      shadowExtent: 360,
      jarCamera: true,
    })
    return st
  }
  let studio: MintStudio = buildStudio(initialTheme)
  const keyDirNorm = new Vector3(-0.54, 0.4, 0.74).normalize()

  const syncLightAndCamera = (colH: number) => {
    currentH = colH
    win = columnWindow(colH)
    camera.left = -COL_WIN_HALF_W
    camera.right = COL_WIN_HALF_W
    camera.top = win.h * 0.5
    camera.bottom = -win.h * 0.5
    camera.updateProjectionMatrix()

    const centerScreenY = win.h * 0.5 - COL_WIN_BELOW_FOOT
    const centerWorldY = centerScreenY / Math.cos(COLUMN_PITCH_RAD)
    const dist = 540
    camera.position.set(
      0,
      centerWorldY + dist * Math.sin(COLUMN_PITCH_RAD),
      dist * Math.cos(COLUMN_PITCH_RAD)
    )
    camera.lookAt(0, centerWorldY, 0)

    // Center shadow frustum vertically on the column so brass rings cast shadows across all layers
    const midY = colH * 0.5
    studio.keyLight.target.position.set(0, midY, 0)
    studio.keyLight.position.set(keyDirNorm.x * 900, midY + keyDirNorm.y * 900, keyDirNorm.z * 900)
    studio.keyLight.target.updateMatrixWorld()
  }

  contentsScene.environment = studio.envMap
  contentsScene.add(studio.keyLight)
  contentsScene.add(studio.keyLight.target)
  syncLightAndCamera(currentH)

  const groundLinearDark = new Color('#100F0D')
  const groundLinearLight = new Color('#F0EFEB')
  const activeGroundLinear = (): Color =>
    currentTheme === 'dark' ? groundLinearDark : groundLinearLight

  // 1. Instanced struck PBR coins (28-seg LOD, shared publicCards/mint/ engine)
  const coinGeo = buildMintCoinGeometry(POUR_COIN_RADIUS, POUR_COIN_HEIGHT, 28)
  const coinAlloyArr = new Float32Array(MAX_COINS * 3)
  const coinPatinaArr = new Float32Array(MAX_COINS * 4)
  const coinIconArr = new Float32Array(MAX_COINS)
  coinIconArr.fill(-1)

  const aAlloy = new InstancedBufferAttribute(coinAlloyArr, 3)
  const aPatina = new InstancedBufferAttribute(coinPatinaArr, 4)
  const aIcon = new InstancedBufferAttribute(coinIconArr, 1)
  aAlloy.setUsage(DynamicDrawUsage)
  aPatina.setUsage(DynamicDrawUsage)
  coinGeo.setAttribute('aAlloy', aAlloy)
  coinGeo.setAttribute('aPatina', aPatina)
  coinGeo.setAttribute('aIcon', aIcon)

  const coinMatHandle = createMintCoinMaterial(renderer, {
    theme: initialTheme,
    cacheKey: 'jar',
    envMapIntensity: initialTheme === 'dark' ? 1.18 : 1.1,
  })
  const coinsMesh = new InstancedMesh(coinGeo, coinMatHandle.material, MAX_COINS)
  coinsMesh.castShadow = true
  coinsMesh.receiveShadow = true
  coinsMesh.frustumCulled = false
  coinsMesh.instanceMatrix.setUsage(DynamicDrawUsage)
  contentsScene.add(coinsMesh)

  // 2. Instanced crinkled cotton Circle notes (168 x 78, PBR albedo + fibre/crease normal + curl)
  const makeNoteAlbedoTex = (theme: ThemePolarity): CanvasTexture => {
    const tex = new CanvasTexture(buildCircleNoteCanvas(theme))
    tex.colorSpace = SRGBColorSpace
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
    tex.needsUpdate = true
    return tex
  }
  let noteAlbedoTex = makeNoteAlbedoTex(initialTheme)
  const noteNormalTex = new CanvasTexture(buildNoteNormalCanvas())
  noteNormalTex.colorSpace = NoColorSpace
  noteNormalTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  noteNormalTex.needsUpdate = true

  const noteGeo = buildCircleNoteGeo()
  const noteExtraArr = new Float32Array(MAX_NOTES * 4) // bend, dim, seed, vis
  const aNoteExtra = new InstancedBufferAttribute(noteExtraArr, 4)
  aNoteExtra.setUsage(DynamicDrawUsage)
  noteGeo.setAttribute('aNoteExtra', aNoteExtra)

  const noteUniforms = {
    uGround: { value: activeGroundLinear().clone() },
    uIsDark: { value: initialTheme === 'dark' ? 1.0 : 0.0 },
  }
  const noteMat = new MeshStandardMaterial({
    color: 0xffffff,
    map: noteAlbedoTex,
    normalMap: noteNormalTex,
    normalScale: new Vector2(0.75, 0.75),
    roughness: 0.9,
    metalness: 0.0,
    side: DoubleSide,
    envMapIntensity: initialTheme === 'dark' ? 0.26 : 0.34,
  })
  noteMat.customProgramCacheKey = () => 'tc-jar-note-pbr-v3'
  noteMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGround = noteUniforms.uGround
    shader.uniforms.uIsDark = noteUniforms.uIsDark
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute vec4 aNoteExtra; // x=bend, y=dim, z=seed, w=vis
        varying vec4 vNoteExtra;
        varying vec2 vNoteUv;
        `
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        #include <beginnormal_vertex>
        vNoteExtra = aNoteExtra;
        vNoteUv = uv;
        float nBend = aNoteExtra.x;
        float nSeed = aNoteExtra.z;
        float nxu = position.x / 84.0;
        float nzv = position.z / 39.0;
        float dydx = (-nBend * 19.0 * nxu + nBend * 4.2 * 2.5 * cos(nxu * 2.5 + nSeed * 6.28318)) / 84.0;
        objectNormal = normalize(vec3(-dydx, 1.0, 0.0));
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float arch = nBend * 9.5 * (1.0 - nxu * nxu)
                   + nBend * 4.2 * sin(nxu * 2.5 + nSeed * 6.28318) * (0.4 + 0.6 * abs(nzv));
        transformed.y += arch;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        // Softly curl outer paper edges against the inner glass cylinder (r <= 93.4) without pinched shards
        float nRad = length(mvPosition.xz);
        if (nRad > 74.0) {
          float over = nRad - 74.0;
          float clampedR = 74.0 + 19.3 * tanh(over / 24.0);
          mvPosition.xz *= clampedR / nRad;
          mvPosition.y += over * 0.20;
        }
        vec4 noteWorld = modelMatrix * mvPosition;
        mvPosition = viewMatrix * noteWorld;
        gl_Position = projectionMatrix * mvPosition;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
          vec4 worldPosition = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            worldPosition = instanceMatrix * worldPosition;
          #endif
          float nwRad = length(worldPosition.xz);
          if (nwRad > 74.0) {
            float nOver = nwRad - 74.0;
            float nClamped = 74.0 + 19.3 * tanh(nOver / 24.0);
            worldPosition.xz *= nClamped / nwRad;
            worldPosition.y += nOver * 0.20;
          }
          worldPosition = modelMatrix * worldPosition;
        #endif
        `
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uGround;
        uniform float uIsDark;
        varying vec4 vNoteExtra;
        varying vec2 vNoteUv;
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        // Crisp deckle-edge separation shadow + gentle per-sheet linen tone variation
        float edge = min(min(vNoteUv.x, 1.0 - vNoteUv.x), min(vNoteUv.y, 1.0 - vNoteUv.y));
        float edgeAO = smoothstep(0.0, 0.055, edge) * 0.24 + 0.76;
        float toneShift = 0.89 + 0.16 * fract(vNoteExtra.z * 13.7);
        diffuseColor.rgb *= edgeAO * toneShift * mix(0.78, 1.0, clamp(vNoteExtra.w, 0.1, 1.0));
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        // Restrained cotton paper fill so emerald intaglio ink stays rich and stacked crevices stay crisp
        vec3 paperBounce = uIsDark > 0.5 ? vec3(0.06, 0.068, 0.06) : vec3(0.05, 0.055, 0.05);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * paperBounce;
        `
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        float nDim = clamp(vNoteExtra.y, 0.0, 1.0);
        if (nDim > 0.001) {
          outgoingLight = mix(outgoingLight, uGround, nDim * 0.72);
        }
        #include <opaque_fragment>
        `
      )
  }

  const notesMesh = new InstancedMesh(noteGeo, noteMat, MAX_NOTES)
  notesMesh.castShadow = true
  notesMesh.receiveShadow = true
  notesMesh.frustumCulled = false
  notesMesh.instanceMatrix.setUsage(DynamicDrawUsage)
  contentsScene.add(notesMesh)

  // 3. Turned anisotropic brass separator rings (LatheGeometry with 1.4u bevels, Sobel engraving)
  const discGeo = buildTurnedBrassRingGeo()
  const discTexCache = new Map<string, DiscTexBundle>()
  const isJostLoaded = (): boolean => {
    try {
      return typeof document !== 'undefined' && (document.fonts?.check('600 16px Jost') ?? false)
    } catch {
      return true
    }
  }
  const getDiscTextures = (label: string, theme: ThemePolarity): DiscTexBundle => {
    const key = `${theme}:${isJostLoaded() ? 1 : 0}:${label}`
    const hit = discTexCache.get(key)
    if (hit) return hit
    const canvases = buildDiscEngravingTextures(label, theme)
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())

    const albedo = new CanvasTexture(canvases.albedoCanvas)
    albedo.colorSpace = SRGBColorSpace
    albedo.anisotropy = aniso
    albedo.needsUpdate = true

    const normal = new CanvasTexture(canvases.normalCanvas)
    normal.colorSpace = NoColorSpace
    normal.anisotropy = aniso
    normal.needsUpdate = true

    const roughness = new CanvasTexture(canvases.roughnessCanvas)
    roughness.colorSpace = NoColorSpace
    roughness.anisotropy = aniso
    roughness.needsUpdate = true

    if (discTexCache.size > 32) {
      for (const old of discTexCache.values()) {
        old.albedo.dispose()
        old.normal.dispose()
        old.roughness.dispose()
      }
      discTexCache.clear()
    }
    const bundle = { albedo, normal, roughness }
    discTexCache.set(key, bundle)
    return bundle
  }

  const brassColor = new Color().setRGB(BRASS_F0[0], BRASS_F0[1], BRASS_F0[2], LinearSRGBColorSpace)
  const brassCapColor = new Color().setRGB(
    BRASS_F0[0] * 0.72,
    BRASS_F0[1] * 0.72,
    BRASS_F0[2] * 0.72,
    LinearSRGBColorSpace
  )

  interface DiscSlot {
    mesh: Mesh
    sideMat: MeshPhysicalMaterial
    capMat: MeshPhysicalMaterial
    uDim: { value: number }
    uGround: { value: Color }
  }

  const attachDimPatch = (
    mat: MeshPhysicalMaterial,
    uDim: { value: number },
    uGround: { value: Color },
    key: string
  ) => {
    mat.customProgramCacheKey = () => key
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDim = uDim
      shader.uniforms.uGround = uGround
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nuniform float uDim;\nuniform vec3 uGround;\n`
        )
        .replace(
          '#include <opaque_fragment>',
          `if (uDim > 0.001) { outgoingLight = mix(outgoingLight, uGround, uDim * 0.72); }\n#include <opaque_fragment>`
        )
    }
  }

  const placeholderBundle = getDiscTextures('', initialTheme)
  const discSlots: DiscSlot[] = []
  for (let i = 0; i < MAX_DISCS; i++) {
    const uDim = { value: 0 }
    const uGround = { value: activeGroundLinear().clone() }
    const sideMat = new MeshPhysicalMaterial({
      color: brassColor.clone(),
      map: placeholderBundle.albedo,
      normalMap: placeholderBundle.normal,
      normalScale: new Vector2(1.15, 1.15),
      roughnessMap: placeholderBundle.roughness,
      roughness: 1.0,
      metalness: 1.0,
      anisotropy: 0.6,
      anisotropyRotation: 0,
      envMapIntensity: initialTheme === 'dark' ? 1.48 : 1.38,
      transparent: true,
    })
    attachDimPatch(sideMat, uDim, uGround, 'tc-jar-brass-side-v1')

    // No anisotropy on flat caps (caps have constant UVs; anisotropy blows up tangent derivatives!)
    const capMat = new MeshPhysicalMaterial({
      color: brassCapColor.clone(),
      roughness: 0.38,
      metalness: 1.0,
      envMapIntensity: initialTheme === 'dark' ? 0.78 : 0.68,
      transparent: true,
    })
    attachDimPatch(capMat, uDim, uGround, 'tc-jar-brass-cap-v2')

    const mesh = new Mesh(discGeo, [sideMat, capMat])
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.visible = false
    contentsScene.add(mesh)
    discSlots.push({ mesh, sideMat, capMat, uDim, uGround })
  }

  // Pass 2: Fullscreen optical borosilicate glass composite + Khronos PBR Neutral tone mapping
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
      uGround: { value: makeRawSrgbVec3(CARD_PALETTES[initialTheme].ground) },
      uIsDark: { value: initialTheme === 'dark' ? 1.0 : 0.0 },
      uSweep: { value: -1 },
      uGoalRingY: { value: -1 },
      uGoalRingAlpha: { value: 0 },
      uToneExposure: { value: initialTheme === 'dark' ? 1.14 : 1.08 },
    },
  })
  const glassQuad = new Mesh(glassGeo, glassMat)
  glassScene.add(glassQuad)

  const syncTheme = (theme: ThemePolarity) => {
    if (theme === currentTheme) return
    currentTheme = theme

    // Rebuild PMREM studio & directional shadow key for new polarity
    contentsScene.remove(studio.keyLight)
    contentsScene.remove(studio.keyLight.target)
    studio.dispose()
    studio = buildStudio(theme)
    contentsScene.environment = studio.envMap
    contentsScene.add(studio.keyLight)
    contentsScene.add(studio.keyLight.target)
    syncLightAndCamera(currentH)

    coinMatHandle.setTheme(theme)
    coinMatHandle.material.envMapIntensity = theme === 'dark' ? 1.18 : 1.1

    const freshNote = makeNoteAlbedoTex(theme)
    noteAlbedoTex.dispose()
    noteAlbedoTex = freshNote
    noteMat.map = noteAlbedoTex
    noteMat.envMapIntensity = theme === 'dark' ? 0.26 : 0.34
    noteMat.needsUpdate = true
    noteUniforms.uGround.value.copy(activeGroundLinear())
    noteUniforms.uIsDark.value = theme === 'dark' ? 1.0 : 0.0

    for (const slot of discSlots) {
      slot.uGround.value.copy(activeGroundLinear())
      slot.sideMat.envMapIntensity = theme === 'dark' ? 1.48 : 1.38
      slot.capMat.envMapIntensity = theme === 'dark' ? 0.78 : 0.68
    }

    glassMat.uniforms.uGround!.value = makeRawSrgbVec3(CARD_PALETTES[theme].ground)
    glassMat.uniforms.uIsDark!.value = theme === 'dark' ? 1.0 : 0.0
    glassMat.uniforms.uToneExposure!.value = theme === 'dark' ? 1.14 : 1.08
  }

  // Reusable scratch objects (zero per-frame GC allocation)
  const tmpMat = new Matrix4()
  const tmpPos = new Vector3()
  const tmpQuat = new Quaternion()
  const tmpEuler = new Euler(0, 0, 0, 'YXZ')
  const tmpScale = new Vector3()

  let lastW = 0
  let lastH = 0

  const draw = (frame: ColumnFrame, pxPerUnit: number): CanvasImageSource => {
    syncTheme(frame.theme)
    if (Math.abs(frame.columnHeight - currentH) > 0.5) {
      syncLightAndCamera(frame.columnHeight)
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

    // 1. Update instanced PBR coins
    const cCount = Math.min(frame.coins.length, MAX_COINS)
    coinsMesh.count = cCount
    for (let i = 0; i < cCount; i++) {
      const c = frame.coins[i]!
      tmpPos.set(c.x, c.y, c.z)
      tmpQuat.set(c.qx, c.qy, c.qz, c.qw)
      tmpScale.set(c.scale, c.scale, c.scale)
      tmpMat.compose(tmpPos, tmpQuat, tmpScale)
      coinsMesh.setMatrixAt(i, tmpMat)

      const metalIdx = c.isYear ? 0 : c.alloyTone
      const pbr = resolveMetalPbr(metalIdx, frame.theme, c.seed, 0.06)
      const i3 = i * 3
      coinAlloyArr[i3] = pbr.f0[0]
      coinAlloyArr[i3 + 1] = pbr.f0[1]
      coinAlloyArr[i3 + 2] = pbr.f0[2]

      const i4 = i * 4
      coinPatinaArr[i4] = c.isYear ? c.patina : 0
      coinPatinaArr[i4 + 1] = c.seed
      coinPatinaArr[i4 + 2] = c.vis
      coinPatinaArr[i4 + 3] = c.dim
    }
    coinsMesh.instanceMatrix.needsUpdate = true
    aAlloy.needsUpdate = true
    aPatina.needsUpdate = true

    // 2. Update instanced curved Circle notes
    const nCount = Math.min(frame.notes.length, MAX_NOTES)
    notesMesh.count = nCount
    for (let i = 0; i < nCount; i++) {
      const nt = frame.notes[i]!
      tmpPos.set(nt.x, nt.y, nt.z)
      tmpEuler.set(nt.pitch, nt.yaw, nt.roll, 'YXZ')
      tmpQuat.setFromEuler(tmpEuler)
      tmpScale.set(nt.scale, nt.scale, nt.scale)
      tmpMat.compose(tmpPos, tmpQuat, tmpScale)
      notesMesh.setMatrixAt(i, tmpMat)

      const i4 = i * 4
      noteExtraArr[i4] = nt.bend
      noteExtraArr[i4 + 1] = nt.dim
      noteExtraArr[i4 + 2] = nt.seed
      noteExtraArr[i4 + 3] = nt.vis
    }
    notesMesh.instanceMatrix.needsUpdate = true
    aNoteExtra.needsUpdate = true

    // 3. Update turned anisotropic brass rings
    for (let i = 0; i < MAX_DISCS; i++) {
      const slot = discSlots[i]!
      const disc = frame.discs[i]
      if (!disc || disc.alpha <= 0.01) {
        slot.mesh.visible = false
        continue
      }
      const bundle = getDiscTextures(disc.label, frame.theme)
      slot.mesh.visible = true
      slot.mesh.position.set(0, disc.y + DISC_HEIGHT_UNITS * 0.5, 0)
      if (slot.sideMat.map !== bundle.albedo) {
        slot.sideMat.map = bundle.albedo
        slot.sideMat.normalMap = bundle.normal
        slot.sideMat.roughnessMap = bundle.roughness
        slot.sideMat.needsUpdate = true
      }
      slot.sideMat.opacity = disc.alpha
      slot.capMat.opacity = disc.alpha
      slot.uDim.value = disc.dim
    }

    // Pass 1: Render linear HDR contents with real shadow maps to MSAA + depth target
    renderer.setRenderTarget(target)
    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, true, false)
    renderer.render(contentsScene, camera)

    // Pass 2: Composite refracted glass cylinder + contact AO + Khronos PBR Neutral + goal ring to canvas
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
    async waitReady() {
      await waitForMintMaps(5000)
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      canvas.removeEventListener('webglcontextrestored', handleContextRestored)
      unsubMaps?.()
      target.depthTexture?.dispose()
      target.dispose()
      studio.dispose()
      coinGeo.dispose()
      coinMatHandle.dispose()
      noteGeo.dispose()
      noteMat.dispose()
      noteAlbedoTex.dispose()
      noteNormalTex.dispose()
      discGeo.dispose()
      for (const s of discSlots) {
        s.sideMat.dispose()
        s.capMat.dispose()
      }
      for (const b of discTexCache.values()) {
        b.albedo.dispose()
        b.normal.dispose()
        b.roughness.dispose()
      }
      discTexCache.clear()
      glassGeo.dispose()
      glassMat.dispose()
      renderer.forceContextLoss()
      renderer.dispose()
    },
  }
}
