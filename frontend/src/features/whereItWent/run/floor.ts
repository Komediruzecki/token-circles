import {
  AddEquation,
  CanvasTexture,
  Color,
  CustomBlending,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  ShadowMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
} from 'three'
import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { COPPER_F0 } from '../../publicCards/mint/alloys'
import { RUN_LOOKS } from './looks'
import { BALL_R, INNER_RING_SCALE, RING_R } from './ringLayout'
import type { Group, WebGLRenderer } from 'three'
import type { ThemeId } from '../../../core/themes'
import type { Vec3Tuple } from './ringLayout'

export interface StillStandingFloor {
  readonly floorMesh: Mesh
  readonly inlayMesh: Mesh
  readonly ballMesh: Mesh
  setTheme(theme: ThemeId): void
  update(opts: {
    figure: number | null
    tone: 'kept' | 'short' | 'neutral'
    figureScale: number
    dualOrbit: boolean
    hasOverflow?: boolean
    ballPos: Vec3Tuple
    ballVisible: boolean
    /** Optional active highlight sector `(centerPhi, halfSpan, shadowFade, active)` for edit-sheet shadow dimming. */
    litArc?: readonly [number, number, number, number]
  }): void
  dispose(): void
}

const ATLAS_CELL = 256
const ATLAS_FONT = '600 184px Jost, "IBM Plex Sans", system-ui, sans-serif'
const INLAY_PLANE_W = 360
const INLAY_PLANE_H = 220

interface DigitAtlasBundle {
  texture: CanvasTexture
  /** Optical advance widths (in atlas cell pixels) measured from the active font for digits 0..9. */
  advances: number[]
}

function srgbVec(hex: string): Vector3 {
  const n = Number.parseInt(hex.slice(1), 16)
  return new Vector3((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

function setSrgbVec(target: Vector3, hex: string): void {
  const n = Number.parseInt(hex.slice(1), 16)
  target.set((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/**
 * Build a 10-digit Jost 600 horizontal atlas (`0`..`9`, 2560x256, 256x256 square cells).
 * Uses `generateMipmaps = false` + `LinearFilter` and >= 64px blank gutter per cell so adjacent
 * digits never bleed vertical ticks in light or dark mode, and measures real glyph advance widths
 * for tight optical kerning at an exact 1.20x Z/X floor aspect ratio.
 */
function buildDigitAtlas(maxAnisotropy: number): DigitAtlasBundle {
  const cell = ATLAS_CELL
  const w = cell * 10
  const h = cell
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const advances = [112, 82, 108, 108, 112, 108, 110, 104, 112, 110]

  if (ctx) {
    ctx.clearRect(0, 0, w, h)
    const seamCanvas = document.createElement('canvas')
    seamCanvas.width = w
    seamCanvas.height = h
    const sctx = seamCanvas.getContext('2d')

    const fillCanvas = document.createElement('canvas')
    fillCanvas.width = w
    fillCanvas.height = h
    const fctx = fillCanvas.getContext('2d')

    if (sctx && fctx) {
      sctx.font = ATLAS_FONT
      sctx.textAlign = 'center'
      sctx.textBaseline = 'middle'
      sctx.lineJoin = 'round'
      sctx.lineWidth = 3.2
      sctx.strokeStyle = '#ffffff'
      sctx.fillStyle = '#ffffff'

      fctx.font = ATLAS_FONT
      fctx.textAlign = 'center'
      fctx.textBaseline = 'middle'
      fctx.fillStyle = '#ffffff'

      for (let d = 0; d < 10; d++) {
        const ch = String(d)
        const m = fctx.measureText(ch)
        const tightW =
          m.actualBoundingBoxLeft !== undefined && m.actualBoundingBoxRight !== undefined
            ? m.actualBoundingBoxLeft + m.actualBoundingBoxRight
            : m.width
        advances[d] = Math.max(70, Math.min(136, (tightW || m.width || 108) + 14))
        const cx = d * cell + cell * 0.5
        const cy = cell * 0.52
        sctx.strokeText(ch, cx, cy)
        sctx.fillText(ch, cx, cy)
        fctx.fillText(ch, cx, cy)
      }

      const sData = sctx.getImageData(0, 0, w, h).data
      const fData = fctx.getImageData(0, 0, w, h).data
      const out = ctx.createImageData(w, h)
      for (let i = 0; i < w * h; i++) {
        const p = i * 4
        out.data[p] = fData[p + 3] ?? 0
        out.data[p + 1] = sData[p + 3] ?? 0
        out.data[p + 2] = 0
        out.data[p + 3] = 255
      }
      ctx.putImageData(out, 0, 0)
    }
  }

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = NoColorSpace
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.anisotropy = Math.min(4, maxAnisotropy)
  texture.flipY = false
  texture.needsUpdate = true
  return { texture, advances }
}

const INLAY_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const INLAY_FRAGMENT = /* glsl */ `
uniform sampler2D uDigitAtlas;
uniform vec3 uDigits;
uniform vec3 uCenters;   // per-digit horizontal center in plane UV [0..1]
uniform float uCellUvW;  // single 256px atlas cell width in plane UV (yields exact 1.20x Z/X aspect)
uniform float uDigitCount;
uniform float uIsLight;
uniform float uTone; // 0 = kept, 1 = short, 2 = neutral
uniform vec3 uInkA;
uniform vec3 uInkB;
uniform vec3 uShortInkA;
uniform vec3 uShortInkB;

varying vec2 vUv;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2d(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec2 sampleDigitSlot(float digit, float centerU) {
  float localU = 0.5 + (vUv.x - centerU) / uCellUvW;
  if (localU < 0.06 || localU > 0.94) return vec2(0.0);
  vec2 atlasUv = vec2((digit + localU) / 10.0, 1.0 - vUv.y);
  return texture2D(uDigitAtlas, atlasUv).rg;
}

void main() {
  if (uDigitCount < 0.5) discard;

  vec2 sampleRG = sampleDigitSlot(uDigits.x, uCenters.x);
  if (uDigitCount > 1.5) {
    sampleRG = max(sampleRG, sampleDigitSlot(uDigits.y, uCenters.y));
  }
  if (uDigitCount > 2.5) {
    sampleRG = max(sampleRG, sampleDigitSlot(uDigits.z, uCenters.z));
  }

  float fillMask = smoothstep(0.38, 0.64, sampleRG.r);
  float seamMask = smoothstep(0.32, 0.62, sampleRG.g);
  if (seamMask < 0.01) discard;

  vec2 p = vWorldPos.xz * 0.020;
  float n = noise2d(p) * 0.58 + noise2d(p * 2.5 + 4.3) * 0.42;
  // Brighter toward the lamp's side (+X, -Z)
  float lightGrad = clamp(0.88 + vWorldPos.x * 0.0008 - vWorldPos.z * 0.0007, 0.64, 1.12);

  vec3 metalA;
  vec3 metalB;
  if (uTone > 1.5) {
    metalA = uIsLight > 0.5 ? vec3(0.38, 0.36, 0.33) : vec3(0.46, 0.44, 0.40);
    metalB = uIsLight > 0.5 ? vec3(0.52, 0.50, 0.46) : vec3(0.64, 0.62, 0.57);
  } else if (uTone > 0.5) {
    metalA = uShortInkA;
    metalB = uShortInkB;
  } else {
    metalA = uInkA;
    metalB = uInkB;
  }

  vec3 inlayCol = mix(metalA, metalB, n) * lightGrad;
  vec3 seamCol = inlayCol * 0.45;
  vec3 outCol = mix(seamCol, inlayCol, fillMask);

  gl_FragColor = vec4(outCol, seamMask);
}
`

/**
 * Create the transparent shadow/groove/light-pool floor that rests directly over the card's
 * ground (no stone slab), the inlaid center figure tinted per look, and the polished copper ball.
 */
export function createStillStandingFloor(
  renderer: WebGLRenderer,
  parent: Group,
  initialTheme: ThemeId,
  onAssetsReady?: () => void
): StillStandingFloor {
  const initLook = RUN_LOOKS[initialTheme]
  let disposed = false

  const floorUniforms = {
    uDualOrbit: { value: 0.0 },
    uHasOverflow: { value: 0.0 },
    uRingR: { value: RING_R },
    uInnerR: { value: RING_R * INNER_RING_SCALE },
    uShade: { value: srgbVec(initLook.shade) },
    uLamp: { value: srgbVec(CARD_LOOKS[initialTheme].lamp) },
    uAmount: { value: new Vector3(initLook.shadeA, initLook.groove, initLook.lip) },
    uPool: { value: initLook.pool },
    uLitArc: { value: new Vector4(0, 0, 0, 0) },
  }

  const floorMat = new ShadowMaterial({ transparent: true, depthWrite: false })
  floorMat.blending = CustomBlending
  floorMat.blendEquation = AddEquation
  floorMat.blendSrc = OneFactor
  floorMat.blendDst = OneMinusSrcAlphaFactor
  floorMat.customProgramCacheKey = () => 'tc-still-standing-card-floor-v2'
  floorMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, floorUniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vFloorWorld;
        varying vec4 vFloorClip;
        `
      )
      .replace(
        '#include <fog_vertex>',
        /* glsl */ `
        #include <fog_vertex>
        vFloorWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vFloorClip = gl_Position;
        `
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uShade;
        uniform vec3 uLamp;
        uniform vec3 uAmount;
        uniform float uPool;
        uniform float uDualOrbit;
        uniform float uHasOverflow;
        uniform float uRingR;
        uniform float uInnerR;
        uniform vec4 uLitArc;
        varying vec3 vFloorWorld;
        varying vec4 vFloorClip;
        float grain(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        `
      )
      .replace(
        /gl_FragColor = vec4\( color[^;]*;/,
        /* glsl */ `
        float dist = length(vFloorWorld.xz);
        float g = abs(dist - uRingR);
        float groove = 1.0 - smoothstep(2.8, 7.2, g);
        float lip = smoothstep(5.5, 8.2, g) * (1.0 - smoothstep(8.2, 12.2, g));
        if (uDualOrbit > 0.5) {
          float gi = abs(dist - uInnerR);
          groove = max(groove, 1.0 - smoothstep(2.2, 5.2, gi));
          lip = max(lip, smoothstep(4.2, 6.2, gi) * (1.0 - smoothstep(6.2, 9.2, gi)));
        }
        float pool = 1.0 - smoothstep(0.0, mix(380.0, 440.0, uHasOverflow), length(vFloorWorld.xz - vec2(28.0, -14.0)));
        pool *= pool;
        vec2 ndc = abs(vFloorClip.xy / max(vFloorClip.w, 1e-4));
        float keep =
          (1.0 - smoothstep(mix(336.0, 392.0, uHasOverflow), mix(398.0, 456.0, uHasOverflow), dist)) *
          (1.0 - smoothstep(0.84, 0.96, max(ndc.x, ndc.y)));
        float shadowScale = 1.0;
        float grooveScale = 1.0;
        if (uLitArc.w > 0.5) {
          // Shift slightly back toward the shadow-casting key light so each shadow tracks its coin
          vec2 shadowSrc = vFloorWorld.xz + vec2(8.7, 20.9);
          float litMask = 0.0;
          if (uLitArc.y < 0.0) {
            litMask = smoothstep(uRingR + 18.0, uRingR + 48.0, length(shadowSrc));
          } else {
            float phi = mod(atan(-shadowSrc.x, shadowSrc.y), 6.2831853);
            float dPhi = abs(mod(phi - uLitArc.x + 3.14159265, 6.2831853) - 3.14159265);
            litMask = 1.0 - smoothstep(uLitArc.y, uLitArc.y + 0.14, dPhi);
          }
          shadowScale = mix(1.0 - uLitArc.z, 1.0, litMask);
          grooveScale = mix(0.48, 1.0, litMask);
        }
        float dark = 1.0 - (1.0 - uAmount.x * shadowScale * (1.0 - getShadowMask())) * (1.0 - uAmount.y * grooveScale * groove);
        float lit = (uPool * pool + uAmount.z * lip * (0.35 + 0.65 * pool)) * (1.0 - dark);
        float n = (grain(gl_FragCoord.xy + 17.1) - grain(gl_FragCoord.xy + 59.3)) / 255.0;
        gl_FragColor = vec4((uShade * dark + uLamp * lit + n * lit * 8.0) * keep, dark * keep);
        `
      )
      .replace('#include <tonemapping_fragment>', '')
      .replace('#include <colorspace_fragment>', '')
  }

  const floorGeo = new PlaneGeometry(1600, 1600, 1, 1)
  floorGeo.rotateX(-Math.PI / 2)
  const floorMesh = new Mesh(floorGeo, floorMat)
  floorMesh.position.set(0, 0, 0)
  floorMesh.receiveShadow = true
  parent.add(floorMesh)

  // Center inlaid figure ("35"): exact 1.20x Z/X aspect ratio on 360x220 plane with measured Jost kerning
  const maxAniso = renderer.capabilities.getMaxAnisotropy()
  let digitBundle = buildDigitAtlas(maxAniso)
  const cellWorldW = INLAY_PLANE_H / 1.2
  const cellUvW = cellWorldW / INLAY_PLANE_W

  const inlayGeo = new PlaneGeometry(INLAY_PLANE_W, INLAY_PLANE_H, 1, 1)
  inlayGeo.rotateX(-Math.PI / 2)
  const inlayMat = new ShaderMaterial({
    vertexShader: INLAY_VERTEX,
    fragmentShader: INLAY_FRAGMENT,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uDigitAtlas: { value: digitBundle.texture },
      uDigits: { value: new Vector3(3, 5, 0) },
      uCenters: { value: new Vector3(0.4, 0.6, 0.5) },
      uCellUvW: { value: cellUvW },
      uDigitCount: { value: 2 },
      uIsLight: { value: initialTheme === 'light' ? 1.0 : 0.0 },
      uTone: { value: 0 },
      uInkA: { value: srgbVec(initLook.inkA) },
      uInkB: { value: srgbVec(initLook.inkB) },
      uShortInkA: { value: srgbVec(initLook.shortInkA) },
      uShortInkB: { value: srgbVec(initLook.shortInkB) },
    },
  })
  const inlayMesh = new Mesh(inlayGeo, inlayMat)
  inlayMesh.position.set(0, 0.35, 8)
  parent.add(inlayMesh)

  let lastFigure: number | null = 35
  const syncDigitLayout = (figure: number | null) => {
    lastFigure = figure
    if (figure === null || !Number.isFinite(figure)) {
      inlayMesh.visible = false
      inlayMat.uniforms.uDigitCount!.value = 0
      return
    }
    inlayMesh.visible = true
    const val = Math.max(0, Math.min(999, Math.round(figure)))
    const str = String(val)
    const digits = [Number(str[0] ?? 0), Number(str[1] ?? 0), Number(str[2] ?? 0)]
    const count = str.length

    const uvPerPx = cellUvW / ATLAS_CELL
    const advU = [
      (digitBundle.advances[digits[0]!] ?? 108) * uvPerPx,
      (digitBundle.advances[digits[1]!] ?? 108) * uvPerPx,
      (digitBundle.advances[digits[2]!] ?? 108) * uvPerPx,
    ]
    let totalU = 0
    for (let i = 0; i < count; i++) totalU += advU[i]!

    let cursor = 0.5 - totalU * 0.5
    const centers = [0.5, 0.5, 0.5]
    for (let i = 0; i < count; i++) {
      centers[i] = cursor + advU[i]! * 0.5
      cursor += advU[i]!
    }

    ;(inlayMat.uniforms.uDigits!.value as Vector3).set(digits[0]!, digits[1]!, digits[2]!)
    ;(inlayMat.uniforms.uCenters!.value as Vector3).set(centers[0]!, centers[1]!, centers[2]!)
    inlayMat.uniforms.uDigitCount!.value = count
  }

  if (typeof document !== 'undefined' && document.fonts) {
    const jostReady = document.fonts.check('600 16px Jost')
    if (!jostReady) {
      void document.fonts
        .load('600 184px Jost', '0123456789')
        .then(() => document.fonts.ready)
        .then(() => {
          if (disposed) return
          const fresh = buildDigitAtlas(maxAniso)
          digitBundle.texture.dispose()
          digitBundle = fresh
          inlayMat.uniforms.uDigitAtlas!.value = fresh.texture
          syncDigitLayout(lastFigure)
          onAssetsReady?.()
        })
        .catch(() => {
          // Keep initial atlas if font load is unavailable
        })
    }
  }

  // Polished copper satellite ball (r = 11) resting in the front groove
  const ballGeo = new SphereGeometry(BALL_R, 36, 24)
  const ballMat = new MeshStandardMaterial({
    color: new Color().setRGB(COPPER_F0[0], COPPER_F0[1], COPPER_F0[2]),
    metalness: 1.0,
    roughness: 0.14,
    envMapIntensity: initialTheme === 'light' ? 0.96 : 1.1,
  })
  const ballMesh = new Mesh(ballGeo, ballMat)
  ballMesh.position.set(0, BALL_R, RING_R)
  ballMesh.castShadow = true
  ballMesh.receiveShadow = true
  parent.add(ballMesh)

  return {
    floorMesh,
    inlayMesh,
    ballMesh,
    setTheme(theme: ThemeId) {
      const look = RUN_LOOKS[theme]
      const isLight = theme === 'light'
      setSrgbVec(floorUniforms.uShade.value, look.shade)
      setSrgbVec(floorUniforms.uLamp.value, CARD_LOOKS[theme].lamp)
      floorUniforms.uAmount.value.set(look.shadeA, look.groove, look.lip)
      floorUniforms.uPool.value = look.pool
      inlayMat.uniforms.uIsLight!.value = isLight ? 1.0 : 0.0
      setSrgbVec(inlayMat.uniforms.uInkA!.value as Vector3, look.inkA)
      setSrgbVec(inlayMat.uniforms.uInkB!.value as Vector3, look.inkB)
      setSrgbVec(inlayMat.uniforms.uShortInkA!.value as Vector3, look.shortInkA)
      setSrgbVec(inlayMat.uniforms.uShortInkB!.value as Vector3, look.shortInkB)
      ballMat.envMapIntensity = isLight ? 0.96 : 1.1
    },
    update({ figure, tone, figureScale, dualOrbit, hasOverflow, ballPos, ballVisible, litArc }) {
      floorUniforms.uDualOrbit.value = dualOrbit ? 1.0 : 0.0
      floorUniforms.uHasOverflow.value = hasOverflow ? 1.0 : 0.0
      if (litArc) {
        floorUniforms.uLitArc.value.set(litArc[0], litArc[1], litArc[2], litArc[3])
      } else {
        floorUniforms.uLitArc.value.set(0, 0, 0, 0)
      }
      ballMesh.visible = ballVisible
      ballMesh.position.set(ballPos.x, ballPos.y, ballPos.z)

      syncDigitLayout(figure)
      if (figure === null || !Number.isFinite(figure)) return
      const digitsScale = Math.round(figure) >= 100 ? 0.88 : 1.0
      const sc = figureScale * digitsScale
      inlayMesh.scale.set(sc, 1, sc)
      inlayMat.uniforms.uTone!.value = tone === 'short' ? 1 : tone === 'neutral' ? 2 : 0
    },
    dispose() {
      disposed = true
      floorGeo.dispose()
      floorMat.dispose()
      inlayGeo.dispose()
      inlayMat.dispose()
      digitBundle.texture.dispose()
      ballGeo.dispose()
      ballMat.dispose()
    },
  }
}
