import {
  CanvasTexture,
  Color,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import { COPPER_F0 } from '../../publicCards/mint/alloys'
import { BALL_R, INNER_RING_SCALE, RING_R } from './ringLayout'
import type { Group, WebGLRenderer } from 'three'
import type { ThemePolarity } from '../model'
import type { Vec3Tuple } from './ringLayout'

export interface StillStandingFloor {
  readonly floorMesh: Mesh
  readonly inlayMesh: Mesh
  readonly ballMesh: Mesh
  setTheme(theme: ThemePolarity): void
  update(opts: {
    figure: number | null
    tone: 'kept' | 'short' | 'neutral'
    figureScale: number
    dualOrbit: boolean
    hasOverflow?: boolean
    ballPos: Vec3Tuple
    ballVisible: boolean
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
        // Tight optical kerning: ink width + 14px breathing room inside 256px cell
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
uniform float uTone; // 0 = kept verdigris, 1 = short cuprite, 2 = neutral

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
  // Strictly clamp inside generous blank cell margin so adjacent digits can never bleed ticks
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

  // Mottled patinated verdigris metal inlay in sRGB space (ShaderMaterial writes directly to output)
  vec2 p = vWorldPos.xz * 0.020;
  float n = noise2d(p) * 0.58 + noise2d(p * 2.5 + 4.3) * 0.42;
  // Directional studio light falloff across the flat stone plane (brighter front-left)
  float lightGrad = clamp(0.88 - vWorldPos.x * 0.0008 - vWorldPos.z * 0.0007, 0.64, 1.12);

  vec3 metalA;
  vec3 metalB;
  if (uTone > 1.5) {
    metalA = uIsLight > 0.5 ? vec3(0.38, 0.36, 0.33) : vec3(0.46, 0.44, 0.40);
    metalB = uIsLight > 0.5 ? vec3(0.52, 0.50, 0.46) : vec3(0.64, 0.62, 0.57);
  } else if (uTone > 0.5) {
    metalA = uIsLight > 0.5 ? vec3(0.58, 0.20, 0.14) : vec3(0.70, 0.30, 0.22);
    metalB = uIsLight > 0.5 ? vec3(0.74, 0.30, 0.22) : vec3(0.88, 0.48, 0.38);
  } else {
    // Rich mottled verdigris metal matching #6FB39A / #86C2AB on dark and #2F8068 on light
    metalA = uIsLight > 0.5 ? vec3(0.16, 0.44, 0.36) : vec3(0.32, 0.58, 0.50);
    metalB = uIsLight > 0.5 ? vec3(0.28, 0.58, 0.48) : vec3(0.56, 0.78, 0.70);
  }

  vec3 inlayCol = mix(metalA, metalB, n) * lightGrad;
  // Delicate warm bare-copper glint along the inlaid perimeter bevel
  float edgeRim = seamMask * (1.0 - fillMask);
  vec3 seamCol = uIsLight > 0.5 ? vec3(0.56, 0.53, 0.48) : vec3(0.11, 0.09, 0.07);
  vec3 outCol = mix(seamCol, inlayCol, fillMask);
  outCol += vec3(0.10, 0.06, 0.03) * edgeRim * (uIsLight > 0.5 ? 0.35 : 0.65);

  gl_FragColor = vec4(outCol, seamMask);
}
`

/**
 * Create the honed basalt / limestone floor (receiving real PCFSoft shadows, melting seamlessly
 * in BOTH radial world space and screen-space NDC into exact `#100F0D` / `#F0EFEB` well inside
 * the canvas boundary so zero rectangle seam can ever appear), the turned circular coin groove,
 * the flat inlaid center figure driven by 3 uniforms, and the polished copper satellite ball.
 */
export function createStillStandingFloor(
  renderer: WebGLRenderer,
  parent: Group,
  initialTheme: ThemePolarity,
  onAssetsReady?: () => void
): StillStandingFloor {
  const groundDark = new Color('#100F0D')
  const groundLight = new Color('#F0EFEB')
  let disposed = false

  const floorUniforms = {
    uGroundLin: { value: (initialTheme === 'dark' ? groundDark : groundLight).clone() },
    uIsLight: { value: initialTheme === 'light' ? 1.0 : 0.0 },
    uDualOrbit: { value: 0.0 },
    uHasOverflow: { value: 0.0 },
    uRingR: { value: RING_R },
    uInnerR: { value: RING_R * INNER_RING_SCALE },
  }

  const floorMat = new MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: initialTheme === 'dark' ? 0.84 : 0.92,
    metalness: 0.02,
    envMapIntensity: initialTheme === 'dark' ? 0.22 : 0.08,
    transparent: true,
    depthWrite: true,
  })
  floorMat.customProgramCacheKey = () => 'tc-still-standing-floor-v4'
  floorMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundLin = floorUniforms.uGroundLin
    shader.uniforms.uIsLight = floorUniforms.uIsLight
    shader.uniforms.uDualOrbit = floorUniforms.uDualOrbit
    shader.uniforms.uHasOverflow = floorUniforms.uHasOverflow
    shader.uniforms.uRingR = floorUniforms.uRingR
    shader.uniforms.uInnerR = floorUniforms.uInnerR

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
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vFloorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        vFloorClip = gl_Position;
        `
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uGroundLin;
        uniform float uIsLight;
        uniform float uDualOrbit;
        uniform float uHasOverflow;
        uniform float uRingR;
        uniform float uInnerR;
        varying vec3 vFloorWorld;
        varying vec4 vFloorClip;
        float vFloorGrain = 0.5;
        float vFloorGroove = 0.0;
        float vFloorGrooveLip = 0.0;
        float vFloorShadowVis = 1.0;

        float floorHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        float floorNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(floorHash(i), floorHash(i + vec2(1.0, 0.0)), f.x),
            mix(floorHash(i + vec2(0.0, 1.0)), floorHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float dist = length(vFloorWorld.xz);
        // Honed basalt / limestone mineral grain with multi-octave fine speckle
        float grain =
          floorNoise(vFloorWorld.xz * 0.085) * 0.45 +
          floorNoise(vFloorWorld.xz * 0.34) * 0.35 +
          floorNoise(vFloorWorld.xz * 1.45) * 0.20;
        float stoneMod = mix(0.78, 1.22, grain);
        vFloorGrain = grain;

        // Precision circular lathe groove turned into the stone floor at R = 288 (and optional inner orbit)
        float gDist = abs(dist - uRingR);
        float groove = 1.0 - smoothstep(2.8, 7.2, gDist);
        float grooveLip = smoothstep(5.5, 8.2, gDist) * (1.0 - smoothstep(8.2, 12.2, gDist));

        if (uDualOrbit > 0.5) {
          float gIn = abs(dist - uInnerR);
          groove = max(groove, 1.0 - smoothstep(2.2, 5.2, gIn));
          grooveLip = max(grooveLip, smoothstep(4.2, 6.2, gIn) * (1.0 - smoothstep(6.2, 9.2, gIn)));
        }
        vFloorGroove = groove;
        vFloorGrooveLip = grooveLip;

        // Warm studio light pool centered on the ring, tapering softly before the outer shadow fade
        float poolDist = length(vFloorWorld.xz - vec2(-28.0, -14.0));
        float poolOuter = mix(355.0, 420.0, uHasOverflow);
        float pool = 1.0 - smoothstep(85.0, poolOuter, poolDist);

        if (uIsLight > 0.5) {
          vec3 limestone = uGroundLin * mix(0.985, 1.012, grain);
          limestone *= (1.0 - groove * 0.16);
          limestone += vec3(0.015) * grooveLip;
          diffuseColor.rgb = limestone;
        } else {
          // Honed matte dark basalt table with visible warm studio pool (sRGB luma ~52-72 inside ring)
          vec3 basaltBase = vec3(0.118, 0.113, 0.106);
          vec3 basalt = mix(uGroundLin, basaltBase, 0.16 + 0.84 * pool) * stoneMod;
          basalt *= (1.0 - groove * 0.58);
          basalt += vec3(0.014, 0.013, 0.011) * grooveLip * (0.35 + 0.65 * pool);
          diffuseColor.rgb = basalt;
        }
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        if (uIsLight > 0.5) {
          // Exact PCF shadow visibility on horizontal plane (calibrated to unshadowed directDiffuse.g = 0.252)
          vFloorShadowVis = clamp(reflectedLight.directDiffuse.g / max(1e-4, diffuseColor.g * 0.252), 0.0, 1.0);
        }
        `
      )
      .replace(
        '#include <dithering_fragment>',
        /* glsl */ `
        // Smooth radial + screen-space NDC dissolve outside ALL ring & overspent shadows so no coin
        // floats and the floor melts invisibly into #100F0D / #F0EFEB with zero visible rectangle!
        float edgeR = length(vFloorWorld.xz);
        float fadeStart = mix(336.0, 392.0, uHasOverflow);
        float fadeEnd = mix(398.0, 456.0, uHasOverflow);
        float radialFade = smoothstep(fadeStart, fadeEnd, edgeR);
        vec2 floorNdc = vFloorClip.xy / max(vFloorClip.w, 1e-4);
        float ndcMax = max(abs(floorNdc.x), abs(floorNdc.y));
        float screenFade = smoothstep(0.84, 0.96, ndcMax);
        float fadeOut = clamp(max(radialFade, screenFade), 0.0, 1.0);

        vec3 exactGroundSrgb = uIsLight > 0.5
          ? vec3(240.0 / 255.0, 239.0 / 255.0, 235.0 / 255.0)
          : vec3(16.0 / 255.0, 15.0 / 255.0, 13.0 / 255.0);

        if (uIsLight > 0.5) {
          // Unshadowed limestone matches exact #F0EFEB (zero grey disc) while real PCF shadows ground every coin!
          vec3 limestoneSrgb =
            exactGroundSrgb * mix(0.988, 1.008, vFloorGrain) * (1.0 - vFloorGroove * 0.14) +
            vec3(0.012) * vFloorGrooveLip;
          limestoneSrgb *= mix(0.64, 1.0, vFloorShadowVis);
          gl_FragColor.rgb = mix(limestoneSrgb, exactGroundSrgb, fadeOut);
        } else {
          gl_FragColor.rgb = mix(gl_FragColor.rgb, exactGroundSrgb, fadeOut);
        }

        // Static triangular-PDF blue-noise dither eliminates 8-bit dark gradient banding
        float d1 = floorHash(gl_FragCoord.xy + vec2(17.1, 31.7));
        float d2 = floorHash(gl_FragCoord.xy + vec2(59.3, 11.9));
        gl_FragColor.rgb += (d1 - d2) * (1.0 / 255.0) * (1.0 - fadeOut);
        gl_FragColor.a = 1.0 - fadeOut;
        #include <dithering_fragment>
        `
      )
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
  // Exact 1.20x Z-stretch: u/px in Z = 220/256; u/px in X = (220/256)/1.20; cell world width = 220/1.20 = 183.33u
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

    // Place each digit center using its real measured optical width (in plane UV units)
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

  // Rebuild digit atlas cleanly once Jost 600 finishes loading so center numeral never sticks in fallback font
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
    envMapIntensity: initialTheme === 'dark' ? 1.1 : 0.96,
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
    setTheme(theme: ThemePolarity) {
      const isLight = theme === 'light'
      floorUniforms.uGroundLin.value.copy(isLight ? groundLight : groundDark)
      floorUniforms.uIsLight.value = isLight ? 1.0 : 0.0
      floorMat.color.set('#FFFFFF')
      floorMat.roughness = isLight ? 0.92 : 0.84
      floorMat.envMapIntensity = isLight ? 0.08 : 0.22
      inlayMat.uniforms.uIsLight!.value = isLight ? 1.0 : 0.0
      ballMat.envMapIntensity = isLight ? 0.96 : 1.1
    },
    update({ figure, tone, figureScale, dualOrbit, hasOverflow, ballPos, ballVisible }) {
      floorUniforms.uDualOrbit.value = dualOrbit ? 1.0 : 0.0
      floorUniforms.uHasOverflow.value = hasOverflow ? 1.0 : 0.0
      ballMesh.visible = ballVisible
      ballMesh.position.set(ballPos.x, ballPos.y, ballPos.z)

      syncDigitLayout(figure)
      if (figure === null || !Number.isFinite(figure)) return
      // Slightly scale 3-digit numbers (e.g. "100") so they fit comfortably inside the ring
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
