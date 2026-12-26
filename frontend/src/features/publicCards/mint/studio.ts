import {
  BackSide,
  Color,
  DirectionalLight,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import { RUN_LOOKS } from '../../whereItWent/run/looks'
import { CARD_LOOKS } from '../cardLooks'
import type { Texture, WebGLRenderer } from 'three'
import type { ThemeId } from '../../../core/themes'

export interface MintStudioOptions {
  /** Shadow map resolution (default 2048; can drop to 1024 on slower mobile GPUs). */
  shadowMapSize?: number
  /** Orthographic shadow camera half-extent in scene units (default 380). */
  shadowExtent?: number
  /** Camera elevation hint (higher 58 deg light mode needs stronger overhead flag contrast). */
  steepCamera?: boolean
}

export interface MintStudio {
  readonly theme: ThemeId
  readonly envMap: Texture
  readonly keyLight: DirectionalLight
  readonly groundHex: string
  readonly groundColor: Color
  dispose(): void
}

const ENV_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const ENV_FRAGMENT = /* glsl */ `
varying vec3 vDir;

uniform float uIsLight;
uniform float uSteep;
uniform vec3 uTint;

float softCap(vec3 d, vec3 dir, float halfDeg, float featherDeg) {
  float ang = degrees(acos(clamp(dot(d, normalize(dir)), -1.0, 1.0)));
  return 1.0 - smoothstep(halfDeg - featherDeg * 0.5, halfDeg + featherDeg * 0.5, ang);
}

void main() {
  vec3 d = normalize(vDir);

  // Base studio fill + warm floor bounce in light mode (calibrated for NeutralToneMapping)
  vec3 col;
  if (uIsLight > 0.5) {
    float floorBounce = smoothstep(0.15, -0.55, d.y) * 0.18;
    col = vec3(0.38 + floorBounce) * vec3(1.0, 0.99, 0.965);
  } else {
    float horizonDip = mix(0.15, 0.045, smoothstep(0.25, -0.35, d.y));
    col = vec3(horizonDip) * vec3(1.0, 0.96, 0.91);
  }

  // 1. Large gradient scrim overhead back-left (-0.62, 0.70, -0.36), half 38 deg, feather 34 deg
  vec3 scrimDir = normalize(vec3(-0.62, 0.70, -0.36));
  float scrimMask = softCap(d, scrimDir, 38.0, 34.0);
  // True studio scrim luminance gradient across its face so reflections roll smoothly coin-to-coin
  vec3 scrimRight = normalize(cross(vec3(0.0, 1.0, 0.0), scrimDir));
  vec3 scrimUp = normalize(cross(scrimDir, scrimRight));
  float gradU = clamp(dot(d, scrimRight) * 1.45 + 0.5, 0.0, 1.0);
  float gradV = clamp(dot(d, scrimUp) * 1.45 + 0.5, 0.0, 1.0);
  float scrimGrad = mix(0.24, 1.0, gradU * 0.65 + gradV * 0.35);
  float scrimPeak = uIsLight > 0.5 ? 1.02 : 1.32;
  col += scrimMask * scrimGrad * scrimPeak * vec3(1.0, 0.95, 0.89);

  // 2. Narrow specular strip back-right (+0.62, 0.52, -0.58), half 13 deg, feather 11 deg
  vec3 stripDir = normalize(vec3(0.62, 0.52, -0.58));
  float stripMask = softCap(d, stripDir, 13.0, 11.0);
  float stripPeak = uIsLight > 0.5 ? 0.92 : 1.28;
  col += stripMask * stripPeak * vec3(0.96, 0.98, 1.03);

  // 3. Back card (dark: subtle silver kicker; light: gentle neutral fill so Bills/Loans lead coins match chips)
  vec3 backDir = normalize(vec3(-0.15, 0.25, -0.96));
  float backMask = softCap(d, backDir, 26.0, 22.0);
  if (uIsLight > 0.5) {
    col += backMask * 0.24 * vec3(1.0, 0.99, 0.97);
  } else {
    col += backMask * 0.72 * vec3(0.98, 0.94, 0.88);
  }

  // 4. Overhead black flag in light mode (tuned stronger for 58 deg phone/portrait camera)
  if (uIsLight > 0.5) {
    vec3 flagDir = normalize(vec3(0.12, 0.97, -0.20));
    float flagHalf = mix(24.0, 29.0, uSteep);
    float flagMask = softCap(d, flagDir, flagHalf, 20.0);
    float flagDepth = mix(0.82, 0.90, uSteep);
    col *= (1.0 - flagMask * flagDepth);

    // Secondary narrow dark side flag on right so light-mode metal keeps deep dark bands
    vec3 sideFlag = normalize(vec3(0.84, 0.30, 0.44));
    float sideMask = softCap(d, sideFlag, 22.0, 16.0);
    col *= (1.0 - sideMask * 0.74);
  } else {
    // Controlled negative-fill flag on front-right for crisp metallic contrast without blacking out Gunmetal/Health
    vec3 negDir = normalize(vec3(0.74, 0.16, 0.65));
    float negMask = softCap(d, negDir, 20.0, 16.0);
    col *= (1.0 - negMask * 0.56);
  }

  // 5. Warm front-left reflection catch keeping brass/gold rich while shadow key casts from lamp side
  vec3 keyDir = normalize(vec3(-0.50, 0.62, 0.60));
  float keyMask = softCap(d, keyDir, 11.0, 10.0);
  col += keyMask * (uIsLight > 0.5 ? 0.96 : 1.18) * vec3(1.0, 0.92, 0.80);

  // Subtle floor absorption below horizon so downward normals read rich and deep
  if (uIsLight < 0.5) {
    col *= mix(1.0, 0.20, smoothstep(0.0, -0.5, d.y));
    // Soft back-right studio fill card illuminating steep right-front fallen coins (Health / Lifestyle)
    vec3 backRightFill = normalize(vec3(0.44, -0.14, -0.89));
    float brMask = softCap(d, backRightFill, 14.0, 14.0);
    col += brMask * 0.62 * vec3(1.0, 0.96, 0.92);
  }

  gl_FragColor = vec4(col * uTint, 1.0);
}
`

function lampTint(theme: ThemeId): Color {
  const c = new Color(CARD_LOOKS[theme].lamp)
  const m = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722
  const s = RUN_LOOKS[theme].tint
  return new Color(1 + (c.r / m - 1) * s, 1 + (c.g / m - 1) * s, 1 + (c.b / m - 1) * s)
}

/**
 * Create a self-contained procedural photography studio (PMREM CubeUV environment +
 * lamp-tinted shadow-casting DirectionalLight from the lamp's side). Zero external HDR fetches.
 */
export function createMintStudio(
  renderer: WebGLRenderer,
  theme: ThemeId,
  opts?: MintStudioOptions
): MintStudio {
  const isLight = theme === 'light'
  const tint = lampTint(theme)

  const pmrem = new PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()

  const envScene = new Scene()
  const domeGeo = new SphereGeometry(20, 48, 32)
  const domeMat = new ShaderMaterial({
    vertexShader: ENV_VERTEX,
    fragmentShader: ENV_FRAGMENT,
    side: BackSide,
    depthWrite: false,
    uniforms: {
      uIsLight: { value: isLight ? 1.0 : 0.0 },
      uSteep: { value: opts?.steepCamera ? 1.0 : 0.0 },
      uTint: { value: tint },
    },
  })
  const dome = new Mesh(domeGeo, domeMat)
  envScene.add(dome)

  const envRT = pmrem.fromScene(envScene, 0.014)
  domeGeo.dispose()
  domeMat.dispose()
  pmrem.dispose()

  // Shadow key from the lamp's side, tinted by the look's lamp
  const keyColor = isLight ? 0xfff6ea : 0xffeede
  const keyIntensity = isLight ? 1.52 : 1.68
  const keyLight = new DirectionalLight(keyColor, keyIntensity)
  keyLight.color.multiply(tint)
  const keyDir = new Vector3(0.3, 0.62, 0.72).normalize()
  keyLight.position.copy(keyDir.multiplyScalar(900))
  keyLight.castShadow = true

  const mapSize = opts?.shadowMapSize ?? 2048
  const ext = opts?.shadowExtent ?? 380
  keyLight.shadow.mapSize.set(mapSize, mapSize)
  keyLight.shadow.camera.left = -ext
  keyLight.shadow.camera.right = ext
  keyLight.shadow.camera.top = ext
  keyLight.shadow.camera.bottom = -ext
  keyLight.shadow.camera.near = 150
  keyLight.shadow.camera.far = 1900
  keyLight.shadow.bias = -0.0004
  keyLight.shadow.normalBias = 0.9
  keyLight.shadow.radius = isLight ? 3.4 : 2.6

  const groundHex = CARD_LOOKS[theme].card
  const groundColor = new Color(groundHex)

  return {
    theme,
    envMap: envRT.texture,
    keyLight,
    groundHex,
    groundColor,
    dispose() {
      envRT.dispose()
      keyLight.shadow.map?.dispose()
      keyLight.dispose()
    },
  }
}
