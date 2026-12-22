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
import type { Texture, WebGLRenderer } from 'three'
import type { ThemePolarity } from '../../whereItWent/model'

export interface MintStudioOptions {
  /** Shadow map resolution (default 2048; can drop to 1024 on slower mobile GPUs). */
  shadowMapSize?: number
  /** Orthographic shadow camera half-extent in scene units (default 380). */
  shadowExtent?: number
  /** Camera elevation hint (higher 58 deg light mode needs stronger overhead flag contrast). */
  steepCamera?: boolean
  /** Front-lit studio configuration for horizontal-camera cylindrical subjects (In the Jar). */
  jarCamera?: boolean
}

export interface MintStudio {
  readonly theme: ThemePolarity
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
uniform float uJarCam;

float softCap(vec3 d, vec3 dir, float halfDeg, float featherDeg) {
  float ang = degrees(acos(clamp(dot(d, normalize(dir)), -1.0, 1.0)));
  return 1.0 - smoothstep(halfDeg - featherDeg * 0.5, halfDeg + featherDeg * 0.5, ang);
}

void main() {
  vec3 d = normalize(vDir);

  // Horizontal-camera product-photography studio for cylindrical metal & glass (In the Jar):
  // calibrated for Khronos PBR Neutral tone mapping so warm softboxes and crisp black flags
  // keep copper rich & saturated (~0.55) while carving deep crevices (p2 < 20) and glints (p98 > 205).
  if (uJarCam > 0.5) {
    vec3 col;
    if (uIsLight > 0.5) {
      float floorBounce = smoothstep(0.15, -0.55, d.y) * 0.035;
      col = vec3(0.085 + floorBounce) * vec3(1.0, 0.985, 0.955);
    } else {
      float baseFill = mix(0.10, 0.035, smoothstep(0.25, -0.45, d.y));
      col = vec3(baseFill) * vec3(1.0, 0.95, 0.88);
    }

    // 1. Primary warm front-left gradient softbox (-0.64, 0.34, +0.69)
    vec3 leftBox = normalize(vec3(-0.64, 0.34, 0.69));
    float leftMask = softCap(d, leftBox, 36.0, 26.0);
    float leftGrad = mix(0.32, 1.0, clamp(dot(d, normalize(vec3(0.5, 0.8, 0.3))) * 0.7 + 0.5, 0.0, 1.0));
    col += leftMask * leftGrad * (uIsLight > 0.5 ? 2.42 : 2.55) * vec3(1.0, 0.94, 0.85);

    // 2. Crisp narrow specular kicker strip on front-right (+0.74, 0.24, +0.63)
    vec3 rightStrip = normalize(vec3(0.74, 0.24, 0.63));
    float rightMask = softCap(d, rightStrip, 13.0, 9.0);
    col += rightMask * (uIsLight > 0.5 ? 2.10 : 2.18) * vec3(0.97, 0.98, 1.03);

    // 3. High front-top fill softbox (-0.16, 0.84, +0.52) for upward-tilted coins
    vec3 topBox = normalize(vec3(-0.16, 0.84, 0.52));
    float topMask = softCap(d, topBox, 32.0, 24.0);
    col += topMask * (uIsLight > 0.5 ? 1.28 : 1.42) * vec3(1.0, 0.95, 0.88);

    // 4. Crisp vertical black flag right of lens (+0.26, 0.04, +0.96) -> razor metallic contrast
    //    on turned brass rings (sd 55+) and tumbled coin faces (p2 < 20, p98 > 205)
    vec3 lensFlag = normalize(vec3(0.26, 0.04, 0.96));
    float lensFlagMask = softCap(d, lensFlag, 21.0, 12.0);
    col *= (1.0 - lensFlagMask * (uIsLight > 0.5 ? 0.985 : 0.96));

    // 5. Far-right negative-fill black flag (+0.94, -0.04, +0.34)
    vec3 farFlag = normalize(vec3(0.94, -0.04, 0.34));
    float farFlagMask = softCap(d, farFlag, 26.0, 16.0);
    col *= (1.0 - farFlagMask * (uIsLight > 0.5 ? 0.97 : 0.93));

    // 6. Far-left dark edge wrap (-0.96, 0.0, +0.26) so brass ring left silhouette stays sculptural
    vec3 leftWrap = normalize(vec3(-0.96, 0.0, 0.26));
    float leftWrapMask = softCap(d, leftWrap, 22.0, 14.0);
    col *= (1.0 - leftWrapMask * (uIsLight > 0.5 ? 0.90 : 0.84));

    if (uIsLight < 0.5) {
      col *= mix(1.0, 0.18, smoothstep(0.0, -0.45, d.y));
    } else {
      col *= mix(1.0, 0.45, smoothstep(-0.05, -0.55, d.y));
    }
    gl_FragColor = vec4(col, 1.0);
    return;
  }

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

  // 5. Warm front-left reflection catch matching the shadow key direction (-0.50, 0.62, 0.60)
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

  gl_FragColor = vec4(col, 1.0);
}
`

/**
 * Create a self-contained procedural photography studio (PMREM CubeUV environment +
 * single warm front-left shadow-casting DirectionalLight). Zero external HDR network fetches.
 */
export function createMintStudio(
  renderer: WebGLRenderer,
  theme: ThemePolarity,
  opts?: MintStudioOptions
): MintStudio {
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
      uIsLight: { value: theme === 'light' ? 1.0 : 0.0 },
      uSteep: { value: opts?.steepCamera ? 1.0 : 0.0 },
      uJarCam: { value: opts?.jarCamera ? 1.0 : 0.0 },
    },
  })
  const dome = new Mesh(domeGeo, domeMat)
  envScene.add(dome)

  const envRT = pmrem.fromScene(envScene, 0.014)
  domeGeo.dispose()
  domeMat.dispose()
  pmrem.dispose()

  // Warm front-left shadow key calibrated for NeutralToneMapping
  const keyColor = theme === 'dark' ? 0xffeede : 0xfff6ea
  const keyIntensity = opts?.jarCamera
    ? theme === 'dark'
      ? 1.75
      : 1.58
    : theme === 'dark'
      ? 1.68
      : 1.52
  const keyLight = new DirectionalLight(keyColor, keyIntensity)
  const keyDir = opts?.jarCamera
    ? new Vector3(-0.54, 0.4, 0.74).normalize()
    : new Vector3(-0.5, 0.62, 0.6).normalize()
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
  keyLight.shadow.radius = theme === 'dark' ? 2.6 : 3.4

  const groundHex = theme === 'dark' ? '#100F0D' : '#F0EFEB'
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
