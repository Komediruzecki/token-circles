import {
  Color,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three'
import { RUN_LOOKS } from '../../whereItWent/run/looks'
import { CARD_LOOKS } from '../cardLooks'
import coinNormalUrl from './maps/coin-normal.webp'
import coinOrmUrl from './maps/coin-orm-cavity.webp'
import coinPatinaUrl from './maps/coin-patina.webp'
import type { Texture, WebGLRenderer } from 'three'
import type { ThemeId } from '../../../core/themes'

export interface MintCoinMaterialOptions {
  theme: ThemeId
  /** Background surface behind the coins: `'card'` on desktop/exports, `'page'` on live phones. */
  surface?: 'card' | 'page'
  iconAtlas?: Texture | null
  /** Optional clip plane Y below which fragments discard (unused by default, -1e6). */
  envMapIntensity?: number
  /** Custom shader cache key suffix when features differ. */
  cacheKey?: string
}

interface SharedCoinMaps {
  normal: Texture
  orm: Texture
  patina: Texture
}

let cachedMaps: SharedCoinMaps | null = null
let mapsLoadedCount = 0
const mapLoadListeners = new Set<() => void>()

function loadDataTexture(url: string, repeat = false): Texture {
  const loader = new TextureLoader()
  const tex = loader.load(url, () => {
    tex.needsUpdate = true
    mapsLoadedCount = Math.min(3, mapsLoadedCount + 1)
    for (const cb of mapLoadListeners) cb()
  })
  tex.colorSpace = NoColorSpace
  tex.flipY = false
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.wrapS = repeat ? RepeatWrapping : tex.wrapS
  tex.wrapT = repeat ? RepeatWrapping : tex.wrapT
  return tex
}

/** True once all three 512px Cycles coin PBR WebP maps have finished decoding. */
export function areMintMapsReady(): boolean {
  return cachedMaps !== null && mapsLoadedCount >= 3
}

/** Await full decoding of the shared coin PBR maps (bounded by `timeoutMs`) before export/snapshot. */
export function waitForMintMaps(timeoutMs = 5000): Promise<boolean> {
  if (!cachedMaps) {
    getSharedCoinMaps()
  }
  if (areMintMapsReady()) return Promise.resolve(true)
  return new Promise<boolean>((resolve) => {
    let settled = false
    const done = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      unsub()
      resolve(ok)
    }
    const unsub = onMintMapsReady(() => {
      if (areMintMapsReady()) done(true)
    })
    const timer = setTimeout(() => {
      done(areMintMapsReady())
    }, timeoutMs)
  })
}

/** Subscribe to be re-rendered once the 512px Cycles coin PBR WebP maps finish decoding. */
export function onMintMapsReady(cb: () => void): () => void {
  mapLoadListeners.add(cb)
  return () => {
    mapLoadListeners.delete(cb)
  }
}

export function getSharedCoinMaps(renderer?: WebGLRenderer): SharedCoinMaps {
  if (!cachedMaps) {
    cachedMaps = {
      normal: loadDataTexture(coinNormalUrl, false),
      orm: loadDataTexture(coinOrmUrl, false),
      patina: loadDataTexture(coinPatinaUrl, true),
    }
  }
  if (renderer) {
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    cachedMaps.normal.anisotropy = aniso
    cachedMaps.orm.anisotropy = aniso
    cachedMaps.patina.anisotropy = aniso
  }
  return cachedMaps
}

export interface MintCoinMaterialHandle {
  material: MeshStandardMaterial
  setTheme(theme: ThemeId, surface?: 'card' | 'page'): void
  setIconAtlas(atlas: Texture | null): void
  setClearY(y: number): void
  dispose(): void
}

/**
 * Shared PBR metal coin material (`MeshStandardMaterial` + `onBeforeCompile`) used by
 * Where It Went: Still Standing.
 *
 * Expects per-instance attributes on the instanced geometry:
 * - `aAlloy` (`vec3`): linear F0 reflectance RGB
 * - `aPatina` (`vec4`): x = patina growth g [0..1], y = seed [0..1], z = baked visibility [0..1], w = dim [0..1]
 * - `aIcon` (`float`): icon index into 4x4 atlas [0..15], or -1.0 when none
 */
export function createMintCoinMaterial(
  renderer: WebGLRenderer,
  opts: MintCoinMaterialOptions
): MintCoinMaterialHandle {
  const maps = getSharedCoinMaps(renderer)
  const initialLook = RUN_LOOKS[opts.theme]

  let currentSurface: 'card' | 'page' = opts.surface ?? 'card'
  const setDimGround = (target: Color, theme: ThemeId, surface: 'card' | 'page'): Color => {
    target.set(surface === 'page' ? CARD_LOOKS[theme].ground : CARD_LOOKS[theme].card)
    // In Patina light on phones, open bottom sheets dim the Ground canvas behind the ring;
    // scaling linear ground slightly darker ensures dimmed coins never glow brighter than the page.
    if (theme === 'light' && surface === 'page') {
      target.multiplyScalar(0.72)
    }
    return target
  }

  const uniforms = {
    uOrmMap: { value: maps.orm },
    uPatinaMap: { value: maps.patina },
    uIconAtlas: { value: opts.iconAtlas ?? maps.orm },
    uHasIconAtlas: { value: opts.iconAtlas ? 1.0 : 0.0 },
    uGround: { value: setDimGround(new Color(), opts.theme, currentSurface) },
    uDimMax: { value: opts.theme === 'light' ? 0.48 : 0.72 },
    uDimCap: { value: opts.theme === 'light' ? 1.0 : 0.0 },
    uClearY: { value: -1e6 },
    uCrustA: {
      value: new Vector3(initialLook.crustA[0], initialLook.crustA[1], initialLook.crustA[2]),
    },
    uCrustB: {
      value: new Vector3(initialLook.crustB[0], initialLook.crustB[1], initialLook.crustB[2]),
    },
  }

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    metalness: 1.0,
    roughness: 0.24,
    normalMap: maps.normal,
    normalScale: new Vector2(0.75, 0.75),
    envMapIntensity: opts.envMapIntensity ?? (opts.theme === 'light' ? 0.92 : 1.02),
  })

  material.customProgramCacheKey = () => `tc-mint-coin-v5-${opts.cacheKey ?? 'std'}`

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOrmMap = uniforms.uOrmMap
    shader.uniforms.uPatinaMap = uniforms.uPatinaMap
    shader.uniforms.uIconAtlas = uniforms.uIconAtlas
    shader.uniforms.uHasIconAtlas = uniforms.uHasIconAtlas
    shader.uniforms.uGround = uniforms.uGround
    shader.uniforms.uDimMax = uniforms.uDimMax
    shader.uniforms.uDimCap = uniforms.uDimCap
    shader.uniforms.uClearY = uniforms.uClearY
    shader.uniforms.uCrustA = uniforms.uCrustA
    shader.uniforms.uCrustB = uniforms.uCrustB

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute vec2 aCoinFace;
        attribute vec3 aAlloy;
        attribute vec4 aPatina;
        attribute float aIcon;

        varying vec2 vCoinUv;
        varying vec2 vCoinFace;
        varying vec2 vLocalXZ;
        varying vec3 vRimTangent;
        varying vec3 vAlloy;
        varying vec4 vPatina;
        varying float vIcon;
        varying float vWorldY;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vCoinUv = uv;
        vCoinFace = aCoinFace;
        vLocalXZ = position.xz;
        vec3 localRimTan = normalize(vec3(-position.z, 0.0, position.x + 1e-6));
        #ifdef USE_INSTANCING
          vRimTangent = normalize((modelViewMatrix * instanceMatrix * vec4(localRimTan, 0.0)).xyz);
        #else
          vRimTangent = normalize((modelViewMatrix * vec4(localRimTan, 0.0)).xyz);
        #endif
        vAlloy = aAlloy;
        vPatina = aPatina;
        vIcon = aIcon;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 mintWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mintWp = instanceMatrix * mintWp;
        #endif
        mintWp = modelMatrix * mintWp;
        vWorldY = mintWp.y;
        `
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uOrmMap;
        uniform sampler2D uPatinaMap;
        uniform sampler2D uIconAtlas;
        uniform float uHasIconAtlas;
        uniform vec3 uGround;
        uniform float uDimMax;
        uniform float uDimCap;
        uniform float uClearY;
        uniform vec3 uCrustA;
        uniform vec3 uCrustB;

        varying vec2 vCoinUv;
        varying vec2 vCoinFace;
        varying vec2 vLocalXZ;
        varying vec3 vRimTangent;
        varying vec3 vAlloy;
        varying vec4 vPatina;
        varying float vIcon;
        varying float vWorldY;
        `
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        if (uClearY > -99999.0 && vWorldY > uClearY) discard;

        float rho = vCoinFace.y;
        float isFace = abs(vCoinFace.x);
        float seed = vPatina.y;
        float g = clamp(vPatina.x, 0.0, 1.0);
        float rimAngle = atan(vLocalXZ.y, vLocalXZ.x);

        // Rotate patina sampling per coin by seed so no two coins share identical patina blotches
        float ang = seed * 6.2831853;
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 pCentered = vCoinUv - 0.5;
        vec2 patUv = vec2(ca * pCentered.x - sa * pCentered.y, sa * pCentered.x + ca * pCentered.y) + 0.5;
        patUv += vec2(fract(seed * 13.37), fract(seed * 29.71));

        vec3 ormSample = texture2D(uOrmMap, vCoinUv).rgb;
        vec3 patSample = texture2D(uPatinaMap, patUv).rgb;
        float cav = isFace > 0.5 ? ormSample.r : 0.12;
        float n = patSample.r * 0.65 + patSample.g * 0.35;

        // Natural mineral malachite-verdigris settling in die-struck recesses while worn rims stay bare copper
        float patSignal = 0.50 * n + 0.50 * cav;
        float thr = mix(1.04, 0.28, pow(g, 1.05));
        float cover = smoothstep(thr - 0.085, thr + 0.085, patSignal);
        // Keep the raised outer rim plateau (rho > 0.83) worn bare burnished copper at EVERY patina level
        float wornLip = smoothstep(0.815, 0.875, rho) * (0.88 + 0.12 * patSample.b);
        cover *= (1.0 - wornLip);

        float grooveDepth = 1.0;
        if (isFace < 0.5) {
          // Continuous cylindrical verdigris in recessed 72-flute troughs; chamfer bevels & flute peaks stay bare copper!
          vec2 edgeUv = vec2(rimAngle * 0.15915494 + fract(seed * 7.13), vCoinUv.y * 0.45 + fract(seed * 19.3));
          vec3 edgePat = texture2D(uPatinaMap, edgeUv).rgb;
          float edgeN = edgePat.r * 0.65 + edgePat.g * 0.35;
          float grooveSin = sin(rimAngle * 72.0);
          grooveDepth = 0.5 + 0.5 * grooveSin;
          float onWall = smoothstep(0.976, 0.994, rho);
          float inTrough = 1.0 - smoothstep(0.26, 0.58, grooveDepth);
          float edgeThr = mix(1.04, 0.24, pow(g, 1.05));
          float edgePatMask = smoothstep(edgeThr - 0.09, edgeThr + 0.09, edgeN);
          cover = edgePatMask * onWall * inTrough;
        }

        // Subtle warm tarnished bronze rim halo strictly outside the mineral crust
        float tarnish = smoothstep(0.0, 0.55, g) * (0.14 + 0.24 * (1.0 - n));
        vec3 baseMetal = mix(vAlloy, vAlloy * vec3(0.56, 0.44, 0.34), tarnish * (1.0 - cover));

        // Per-look mineral oxide crust linear diffuse reflectance
        vec3 crust = mix(
          uCrustA,
          uCrustB,
          clamp(n * 1.15 - 0.06, 0.0, 1.0)
        );

        vec3 coinBase = mix(baseMetal, crust, cover);

        // Cavity darkening in die-struck recesses + milled rim flute troughs
        coinBase *= mix(1.0, 0.76, cav * (1.0 - cover * 0.45) * 0.55);
        if (isFace < 0.5) {
          coinBase *= mix(0.78, 1.05, grooveDepth);
        }

        // Optional struck relief icon on top face (Where It Went group lead coins)
        float iconMask = 0.0;
        vec2 iconGrad = vec2(0.0);
        float hasIconFace = (uHasIconAtlas > 0.5 && vIcon >= -0.5 && vCoinFace.x > 0.5 && rho < 0.78) ? 1.0 : 0.0;
        if (hasIconFace > 0.5) {
          // Clean struck medallion inside outer rim border
          cav *= smoothstep(0.68, 0.80, rho);
          float idx = floor(vIcon + 0.5);
          float col = mod(idx, 4.0);
          float row = floor(idx / 4.0);
          vec2 localUv = clamp((vCoinUv - 0.5) / 0.76 + 0.5, 0.0, 1.0);
          vec2 atlasUv = (vec2(col, row) + localUv) / 4.0;
          vec4 ic = texture2D(uIconAtlas, atlasUv);
          iconMask = smoothstep(0.18, 0.72, ic.r);
          iconGrad = (ic.gb * 2.0 - 1.0);
          // Solid readable medallion strike: deep burnished intaglio on bright alloys,
          // bright satin raised strike on dark alloys (gunmetal / iron) so every glyph reads at feed size
          float alloyLuma = dot(vAlloy, vec3(0.2126, 0.7152, 0.0722));
          if (alloyLuma < 0.30) {
            coinBase = mix(coinBase, vAlloy * 2.25 + vec3(0.24, 0.25, 0.27), iconMask * 0.92);
          } else {
            coinBase = mix(coinBase, coinBase * 0.26, iconMask * 0.92);
          }
        }

        diffuseColor.rgb = coinBase;
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float baseRough = mix(0.19, 0.32, ormSample.g * 0.55 + patSample.g * 0.45);
        // Slightly satin field on icon, polished raised rim
        baseRough = mix(baseRough, max(0.13, baseRough - 0.06), smoothstep(0.82, 0.94, rho));
        if (iconMask > 0.05) {
          baseRough = mix(baseRough, 0.42, iconMask * 0.75);
        }
        roughnessFactor = mix(baseRough, 0.84, cover);
        `
      )
      .replace(
        '#include <metalnessmap_fragment>',
        /* glsl */ `
        #include <metalnessmap_fragment>
        metalnessFactor = clamp(1.0 - cover, 0.0, 1.0);
        `
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        if (isFace < 0.5) {
          // Analytical 72-groove milled reeding normal perturbation matching trough patina frequency
          float grooveSlope = cos(rimAngle * 72.0);
          normal = normalize(normalize(vNormal) + normalize(vRimTangent) * (grooveSlope * 0.38));
        } else if (hasIconFace > 0.5) {
          // Crisp flat die field inside icon medallion + refined struck bevel normal
          float ringKeep = smoothstep(0.68, 0.80, rho);
          normal = normalize(mix(normalize(vNormal), normal, ringKeep));
          vec3 q0 = dFdx( - vViewPosition.xyz );
          vec3 q1 = dFdy( - vViewPosition.xyz );
          vec2 st0 = dFdx( vCoinUv );
          vec2 st1 = dFdy( vCoinUv );
          float det = st0.x * st1.y - st1.x * st0.y;
          if (abs(det) > 1e-8) {
            vec3 S = normalize( ( q0 * st1.y - q1 * st0.y ) * sign(det) );
            vec3 T = normalize( ( -q0 * st1.x + q1 * st0.x ) * sign(det) );
            normal = normalize( normal + (S * iconGrad.x + T * iconGrad.y) * 0.72 );
          }
        }
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        // Lagarde specular occlusion from baked 64-ray visibility + subtle inter-reflection
        // yields rich metallic crevices (p2 < 20) and sharp specular contrast (sd 60+)
        float rawVis = clamp(vPatina.z, 0.04, 1.0);
        float vis = mix(0.08, 1.0, rawVis);
        float NoV = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
        float so = clamp(pow(NoV + vis, exp2(-16.0 * roughnessFactor - 1.0)) - 1.0 + vis, 0.0, 1.0);
        reflectedLight.indirectSpecular *= so;
        reflectedLight.indirectDiffuse *= mix(0.18, 1.0, rawVis);
        reflectedLight.indirectDiffuse += baseMetal * (1.0 - rawVis) * 0.020;
        `
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        // Optional per-instance dim toward the surface behind the coins (card or phone page).
        // In Patina light, cap dimmed speculars below the page ground before mixing at <= 50%
        // so unselected coins never wash out brighter than the page behind them.
        float dimAmt = clamp(vPatina.w, 0.0, 1.0);
        if (dimAmt > 0.001) {
          float capMix = smoothstep(0.0, 0.35, dimAmt) * uDimCap;
          vec3 muted = mix(outgoingLight, min(outgoingLight, uGround * 0.92), capMix);
          outgoingLight = mix(muted, uGround, dimAmt * uDimMax);
        }
        #include <opaque_fragment>
        `
      )
  }

  return {
    material,
    setTheme(theme: ThemeId, surface?: 'card' | 'page') {
      if (surface) currentSurface = surface
      const look = RUN_LOOKS[theme]
      setDimGround(uniforms.uGround.value, theme, currentSurface)
      uniforms.uDimMax.value = theme === 'light' ? 0.48 : 0.72
      uniforms.uDimCap.value = theme === 'light' ? 1.0 : 0.0
      uniforms.uCrustA.value.set(look.crustA[0], look.crustA[1], look.crustA[2])
      uniforms.uCrustB.value.set(look.crustB[0], look.crustB[1], look.crustB[2])
      material.envMapIntensity = theme === 'light' ? 0.92 : 1.02
    },
    setIconAtlas(atlas: Texture | null) {
      uniforms.uIconAtlas.value = atlas ?? maps.orm
      uniforms.uHasIconAtlas.value = atlas ? 1.0 : 0.0
    },
    setClearY(y: number) {
      uniforms.uClearY.value = y
    },
    dispose() {
      material.dispose()
    },
  }
}
