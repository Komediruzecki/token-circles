/**
 * Custom GLSL shaders for In the Jar: Core Sample.
 * All comments follow repo product voice guardrails (no em dashes or banned words).
 */

const LINEAR_TO_SRGB_GLSL = /* glsl */ `
vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
`

export const CORE_CYL_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

export const CORE_CYL_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform vec3 uGround;
uniform float uDim;
uniform float uClearY;

varying vec3 vWorld;
varying vec3 vNormal;

${LINEAR_TO_SRGB_GLSL}

void main() {
  if (uClearY >= 0.0 && vWorld.y > uClearY) discard;
  vec3 n = normalize(vNormal);
  float shade = 0.16 + 0.24 * max(n.z, 0.0);
  vec3 srgb = linearToSrgb(uColor * shade);
  vec3 col = mix(srgb, uGround, 0.62 * uDim);
  gl_FragColor = vec4(col, 1.0);
}
`

export const COIN_VERTEX_SHADER = /* glsl */ `
attribute vec4 aPosScale;   // xyz position, w uniform scale
attribute vec4 aNormSeed;   // xyz coin face normal (+Y axis), w deterministic seed
attribute vec4 aMeta;       // x oxidation (0..1), y alloy index (0..7 or -1 for year stack), z dim, w recess hint

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vRight;
varying vec3 vFwd;
varying float vOx;
varying float vAlloy;
varying float vSeed;
varying float vDim;

void main() {
  float sc = aPosScale.w;
  if (sc <= 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  // Orthonormal frame where local +Y aligns with coin face normal aNormSeed.xyz
  vec3 up = normalize(aNormSeed.xyz);
  vec3 refAxis = abs(up.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 right = normalize(cross(refAxis, up));
  vec3 fwd = cross(up, right);

  // Spin around coin axis by seed so relief orientation varies naturally
  float spin = aNormSeed.w * 6.2831853;
  float cs = cos(spin);
  float sn = sin(spin);
  vec3 rSpin = right * cs + fwd * sn;
  vec3 fSpin = -right * sn + fwd * cs;

  vec3 lp = position * sc;
  vec3 worldOffset = rSpin * lp.x + up * lp.y + fSpin * lp.z;
  vec3 worldPos = aPosScale.xyz + worldOffset;
  vec3 worldNorm = normalize(rSpin * normal.x + up * normal.y + fSpin * normal.z);

  vNormal = worldNorm;
  vWorld = worldPos;
  vLocal = position;
  vRight = rSpin;
  vFwd = fSpin;
  vOx = aMeta.x;
  vAlloy = aMeta.y;
  vSeed = aNormSeed.w;
  vDim = aMeta.z;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`

export const COIN_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec3 uCopper;
uniform vec3 uBronze;
uniform vec3 uVerdigris;
uniform vec3 uAlloys[8];
uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform float uAmbient;
uniform vec3 uGround;
uniform float uClearY;

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vRight;
varying vec3 vFwd;
varying float vOx;
varying float vAlloy;
varying float vSeed;
varying float vDim;

${LINEAR_TO_SRGB_GLSL}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    v += amp * noise2(p);
    p = p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}

vec3 pickAlloy(int idx) {
  if (idx == 0) return uAlloys[0];
  if (idx == 1) return uAlloys[1];
  if (idx == 2) return uAlloys[2];
  if (idx == 3) return uAlloys[3];
  if (idx == 4) return uAlloys[4];
  if (idx == 5) return uAlloys[5];
  if (idx == 6) return uAlloys[6];
  return uAlloys[7];
}

void main() {
  if (uClearY >= 0.0 && vWorld.y > uClearY) discard;

  vec3 n = normalize(vNormal);
  vec2 p = vLocal.xz;
  float r = length(p);
  float isFace = smoothstep(0.55, 0.85, abs(vLocal.y) / 1.8);

  // Struck raised outer coin rim + concentric Token Circles relief in coin local tangent space
  float rimStep = smoothstep(12.6, 13.8, r) - 2.0 * smoothstep(14.6, 15.8, r);
  float ring1 = smoothstep(5.3, 6.1, r) - 2.0 * smoothstep(6.1, 6.9, r) + smoothstep(6.9, 7.7, r);
  float ring2 = smoothstep(9.5, 10.3, r) - 2.0 * smoothstep(10.3, 11.1, r) + smoothstep(11.1, 11.9, r);
  float reliefSlope = isFace * (rimStep * 0.85 + ring1 * 0.52 + ring2 * 0.68);
  vec2 rad2 = p / max(r, 0.001);
  vec3 worldRad = vRight * rad2.x + vFwd * rad2.y;
  vec3 worldTan = -vRight * rad2.y + vFwd * rad2.x;

  // Fine vertical coin reeding flutes around the milled edge catch crisp horizontal glints
  float ang = atan(p.y, p.x);
  float reeding = (1.0 - isFace) * sin(ang * 44.0) * 0.32;
  float microGrain = (fbm(p * 0.85 + vec2(vSeed * 11.0, vSeed * 5.0)) - 0.5) * 0.16;
  n = normalize(n + worldRad * (reliefSlope + microGrain) + worldTan * reeding);

  // Subtle recessed stamp darkening along inner rim shoulder and concentric grooves
  float rimShadow = isFace * exp(-pow((r - 12.8) / 0.9, 2.0)) * 0.24;
  float ringGroove = isFace * (exp(-pow((r - 6.1) / 0.55, 2.0)) + exp(-pow((r - 10.3) / 0.55, 2.0))) * 0.14;
  float stampAO = 1.0 - rimShadow - ringGroove;

  // Recess mask: 0 on raised worn outer rim and milled edge, 1 inside recessed coin field
  float recess = isFace * (1.0 - smoothstep(11.6, 14.2, r));
  float rimHighlight = (1.0 - isFace) * 0.65 + isFace * smoothstep(13.2, 15.8, r) * 0.55;

  vec3 base;
  float metalness = 0.86;
  float rough = 0.30;

  if (vAlloy < -0.5) {
    // Year stack ageing: struck rose-copper -> dark bronze -> mottled crystalline verdigris in recesses with worn bronze rims
    float j = clamp(vOx + (hash11(vSeed * 19.3) - 0.5) * 0.52 * (1.0 - abs(2.0 * vOx - 1.0)), 0.0, 1.0);
    float finePit = fbm(p * 1.45 + vec2(vSeed * 17.3, 4.1));
    float patField = 0.48 * fbm(p * 0.13 + vec2(vSeed * 7.3, vSeed * 3.1))
                   + 0.24 * fbm(p * 0.50 + vec2(vSeed * 2.9, 1.4))
                   + 0.18 * finePit
                   + 0.34 * recess
                   - 0.28 * (1.0 - isFace);
    float thresh = mix(1.18, 0.14, j);
    float cover = smoothstep(thresh - 0.09, thresh + 0.09, patField);
    // Keep worn tarnished bronze highlights along raised outer coin rims even on oldest coins
    cover *= mix(0.46, 1.0, recess);

    // Struck warm rose-copper transitioning to deep antique bronze
    vec3 brightCopper = mix(uCopper, vec3(0.84, 0.40, 0.18), 0.42);
    vec3 warmBronze = mix(uBronze, vec3(0.32, 0.17, 0.08), 0.42);
    vec3 metal = mix(brightCopper, warmBronze, smoothstep(0.0, 0.55, j));
    // Distinct per-coin tone shift so stacked coins separate cleanly
    metal *= 0.74 + 0.52 * hash11(vSeed * 5.7);

    // Chalky pale-mint to deep oxidized copper carbonate crust with crystalline speckling
    float chalk = fbm(p * 0.85 + vec2(vSeed * 4.1, 2.3));
    vec3 patCol = mix(uVerdigris * 0.58, uVerdigris * 1.52 + vec3(0.04, 0.07, 0.06), chalk * 0.7 + finePit * 0.3);
    base = mix(metal, patCol, cover);
    metalness = mix(0.92, 0.06, cover);
    rough = mix(0.22, 0.82, cover);
  } else {
    base = pickAlloy(int(vAlloy + 0.5)) * (0.78 + 0.44 * hash11(vSeed * 5.7));
    metalness = 0.88;
    rough = 0.25;
  }

  // Studio softbox lighting: top-left key + subtle right strip + crisp specular reflection bands
  vec3 viewDir = normalize(vec3(0.0, 0.096, 0.995));
  vec3 fillDir = normalize(vec3(0.18, -0.35, 0.92));
  float ndlKey = max(dot(n, uKeyDir), 0.0);
  float ndlRim = max(dot(n, uRimDir), 0.0);
  float ndlFill = max(dot(n, fillDir), 0.0);
  float ndv = max(dot(n, viewDir), 0.0);

  vec3 hKey = normalize(uKeyDir + viewDir);
  vec3 hRim = normalize(uRimDir + viewDir);
  vec3 hFront = normalize(vec3(-0.22, 0.44, 0.87));

  // True conductor Schlick Fresnel tinted by alloy color (metals read via sharp specular, not flat diffuse)
  vec3 f0 = mix(vec3(0.04), mix(base, vec3(1.0, 0.88, 0.74), 0.36), metalness);
  vec3 fres = f0 + (1.0 - f0) * pow(1.0 - ndv, 4.0);

  float sharpPow = mix(48.0, 10.0, rough);
  float broadPow = mix(10.0, 4.0, rough);
  float specSharp = pow(max(dot(n, hKey), 0.0), sharpPow) * mix(2.65, 0.14, rough);
  float specBroad = pow(max(dot(n, hFront), 0.0), broadPow) * mix(0.92, 0.10, rough);
  float specRim = pow(max(dot(n, hRim), 0.0), 22.0) * mix(1.15, 0.08, rough);

  // Deep interior contrast so front coins gleam cleanly off shaded recesses behind them
  float depthShade = smoothstep(-62.0, 86.0, vWorld.z) * 0.72 + 0.28;
  // Crisp rim catchlight separates stacked coins
  float edgeCatch = rimHighlight * (0.28 + 0.68 * ndlKey + 0.44 * ndlRim) * mix(0.22, 1.0, metalness);

  vec3 diffAlbedo = base * mix(1.0, 0.26, metalness);
  vec3 diffLight = diffAlbedo * (uAmbient * 0.38 + ndlKey * 0.95 + ndlRim * 0.28 + ndlFill * 0.14);
  vec3 specLight = fres * (specSharp + specBroad + specRim + edgeCatch * 0.65);
  // Directional studio softbox reflection band for struck metal planes
  vec3 reflDir = reflect(-viewDir, n);
  float softbox = smoothstep(0.18, 0.86, dot(reflDir, normalize(vec3(-0.48, 0.62, 0.62))));
  vec3 envMetal = base * metalness * (0.08 + 0.52 * softbox);

  vec3 lit = (diffLight + specLight + envMetal) * depthShade * stampAO;
  // Soft filmic highlight rolloff so gleaming copper highlights sparkle cleanly
  lit = lit / (vec3(1.0) + lit * 0.24);

  vec3 srgb = linearToSrgb(lit);
  gl_FragColor = vec4(mix(srgb, uGround, 0.60 * vDim), 1.0);
}
`

export const NOTE_VERTEX_SHADER = /* glsl */ `
attribute vec4 aNotePos;    // x, y, z, scale
attribute vec4 aNoteRot;    // yaw, pitch, roll, bend
attribute vec2 aNoteMeta;   // dim, seed

varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vDim;
varying float vSeed;

mat3 rotY(float a) {
  float c = cos(a); float s = sin(a);
  return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
}
mat3 rotX(float a) {
  float c = cos(a); float s = sin(a);
  return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
}
mat3 rotZ(float a) {
  float c = cos(a); float s = sin(a);
  return mat3(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0);
}

void main() {
  float sc = aNotePos.w;
  if (sc <= 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  // Curved cotton sheet: local geometry lies on X (-75..75) x Z (-50..50), bowed along X and Z
  vec3 lp = position;
  float bend = aNoteRot.w;
  float nxu = lp.x / 75.0;
  float nzv = lp.z / 50.0;
  float arch = bend * 14.0 * (1.0 - nxu * nxu) + bend * 6.0 * sin(nxu * 2.4 + aNoteMeta.y * 6.0) * (0.4 + 0.6 * abs(nzv));
  lp.y += arch;

  // Approximate curved surface normal
  float dydx = -bend * 28.0 * nxu / 75.0 + bend * 6.0 * 2.4 * cos(nxu * 2.4 + aNoteMeta.y * 6.0) / 75.0;
  vec3 ln = normalize(vec3(-dydx, 1.0, 0.0));

  mat3 R = rotY(aNoteRot.x) * rotX(aNoteRot.y) * rotZ(aNoteRot.z);
  vec3 worldPos = aNotePos.xyz + R * (lp * sc);
  vec3 worldNorm = normalize(R * ln);

  // Pull back gently if near inner wall so curved corners never pierce the glass
  float rad = length(worldPos.xz);
  if (rad > 92.0) {
    worldPos.xz *= 92.0 / rad;
  }

  vUv = uv;
  vNormal = worldNorm;
  vWorld = worldPos;
  vDim = aNoteMeta.x;
  vSeed = aNoteMeta.y;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`

export const NOTE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uNoteTex;
uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform float uAmbient;
uniform vec3 uGround;
uniform float uClearY;

varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vDim;
varying float vSeed;

${LINEAR_TO_SRGB_GLSL}

void main() {
  if (uClearY >= 0.0 && vWorld.y > uClearY) discard;
  if (length(vWorld.xz) > 93.2) discard;

  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;

  vec3 tex = texture2D(uNoteTex, vUv).rgb;
  // Crisp paper-edge thickness shadow so stacked cotton sheets read as distinct layered paper
  float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float edgeAO = smoothstep(0.0, 0.055, edge) * 0.26 + 0.74;

  float ndlKey = max(dot(n, uKeyDir), 0.0);
  float ndlRim = max(dot(n, uRimDir), 0.0);
  float depthShade = smoothstep(-52.0, 82.0, vWorld.z) * 0.42 + 0.58;
  float toneShift = 0.82 + 0.28 * fract(vSeed * 13.7);
  float diffuse = uAmbient * 0.55 + (1.0 - uAmbient * 0.55) * (ndlKey * 0.85 + ndlRim * 0.28 + 0.12);

  vec3 col = tex * diffuse * edgeAO * depthShade * toneShift;
  vec3 srgb = linearToSrgb(col);
  gl_FragColor = vec4(mix(srgb, uGround, 0.60 * vDim), 1.0);
}
`

export const DISC_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

export const DISC_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uDiscTex;
uniform vec3 uKeyDir;
uniform vec3 uRimDir;
uniform float uAmbient;
uniform vec3 uGround;
uniform float uDim;
uniform float uAlpha;
uniform float uClearY;
uniform float uIsCap;

varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;

${LINEAR_TO_SRGB_GLSL}

void main() {
  if (uAlpha <= 0.01) discard;
  if (uClearY >= 0.0 && vWorld.y > uClearY) discard;

  vec3 n = normalize(vNormal);
  vec3 base = uIsCap > 0.5
    ? vec3(0.32, 0.23, 0.09)
    : texture2D(uDiscTex, vUv).rgb;

  vec3 viewDir = normalize(vec3(0.0, 0.096, 0.995));
  float ndlKey = max(dot(n, uKeyDir), 0.0);
  float ndlRim = max(dot(n, uRimDir), 0.0);
  vec3 hKey = normalize(uKeyDir + viewDir);
  vec3 hRim = normalize(uRimDir + viewDir);
  vec3 hFront = normalize(vec3(-0.12, 0.25, 0.96));

  // Brushed satin brass anisotropic sheen + rich cylindrical edge wrap (bright center, warm antique sides)
  float specKey = pow(max(dot(n, hKey), 0.0), 18.0) * 0.42;
  float specFront = pow(max(dot(n, hFront), 0.0), 7.0) * 0.22;
  float specRim = pow(max(dot(n, hRim), 0.0), 14.0) * 0.24;
  float cylWrap = smoothstep(0.0, 0.92, max(n.z, 0.0)) * 0.56 + 0.44;

  // Keep dark struck engraved numerals crisp (suppress specular inside dark recessed grooves)
  float luma = dot(base, vec3(0.299, 0.587, 0.114));
  float grooveMask = smoothstep(0.04, 0.14, luma);

  float diff = uAmbient * 0.58 + (1.0 - uAmbient * 0.58) * (ndlKey * 0.78 + ndlRim * 0.30 + 0.18);
  vec3 specTint = mix(base, vec3(1.0, 0.93, 0.74), 0.55);
  vec3 lit = (base * diff + specTint * (specKey + specFront + specRim) * grooveMask) * cylWrap;
  lit = lit / (vec3(1.0) + lit * 0.22);

  vec3 srgb = linearToSrgb(lit);
  gl_FragColor = vec4(mix(srgb, uGround, 0.60 * uDim), uAlpha);
}
`

export const GLASS_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

export const GLASS_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uContents;
uniform sampler2D uDepth;
uniform vec2 uWinSize;        // (224.0, H + 60.0)
uniform float uColHeight;     // H
uniform float uBelowFoot;     // 14.0
uniform vec3 uGround;         // raw sRGB ground color
uniform float uIsDark;        // 1.0 dark, 0.0 light
uniform float uSweep;         // -1.0 inactive, 0..1 glass specular sweep
uniform float uGoalRingY;     // -1.0 inactive, else height in column units
uniform float uGoalRingAlpha;

varying vec2 vUv;

const float R_OUT = 100.0;
const float R_IN = 94.0;
const float BASE_H = 34.0;
const float SIN_P = 0.095846;
const float COS_P = 0.995396;

vec2 worldToUv(float x, float y) {
  // Orthographic camera pitched 5.5 deg around column center
  float u = (x + uWinSize.x * 0.5) / uWinSize.x;
  float v = (y * COS_P + uBelowFoot) / uWinSize.y;
  return vec2(u, v);
}

// 12-tap depth contact shading darkens crevices between packed coins and notes
float contactAO(vec2 uv, vec2 px) {
  float d0 = texture2D(uDepth, uv).r;
  if (d0 >= 0.9999) return 1.0;
  float occ = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5235988;
    float r = (mod(float(i), 2.0) < 0.5) ? 2.2 : 4.2;
    vec2 off = vec2(cos(a), sin(a)) * px * r;
    float ds = texture2D(uDepth, clamp(uv + off, 0.002, 0.998)).r;
    float diff = d0 - ds;
    occ += smoothstep(0.0014, 0.024, diff);
  }
  return 1.0 - clamp(occ / 12.0, 0.0, 1.0) * 0.55;
}

void main() {
  // Map screen UV back to orthographic glass coordinates
  float x = (vUv.x - 0.5) * uWinSize.x;
  float yScreen = vUv.y * uWinSize.y - uBelowFoot;
  float y = yScreen / COS_P;

  float s = x / R_OUT;
  float absS = abs(s);

  // Outer cylindrical silhouette with elliptical 5.5-degree foot and top rim
  float cylHalf = sqrt(max(0.0, 1.0 - min(1.0, absS * absS)));
  float footY = -R_OUT * SIN_P * cylHalf;
  float rimBackY = uColHeight + R_OUT * SIN_P * cylHalf;
  float rimFrontY = uColHeight - R_OUT * SIN_P * cylHalf;

  // Optional outer brass goal ring around cylinder outside glass
  vec4 goalOut = vec4(0.0);
  if (uGoalRingY > 0.0 && uGoalRingAlpha > 0.01) {
    float rRing = 104.0;
    float sr = x / rRing;
    if (abs(sr) <= 1.0) {
      float ringHalf = sqrt(max(0.0, 1.0 - sr * sr));
      float ringFrontY = uGoalRingY - rRing * SIN_P * ringHalf;
      float dRing = abs(y - ringFrontY);
      float maskRing = 1.0 - smoothstep(2.0, 3.6, dRing);
      if (maskRing > 0.01) {
        vec3 brass = uIsDark > 0.5 ? vec3(0.84, 0.69, 0.37) : vec3(0.72, 0.51, 0.14);
        float shadeR = 0.65 + 0.55 * sqrt(max(0.0, 1.0 - sr * sr)) * (0.7 - 0.3 * sr);
        goalOut = vec4(brass * shadeR, maskRing * uGoalRingAlpha);
      }
    }
  }

  // Smooth anti-aliased outer mask for the glass body
  float aa = uWinSize.x / 520.0;
  float maskX = 1.0 - smoothstep(R_OUT - aa, R_OUT + aa, abs(x));
  float maskBot = smoothstep(footY - aa, footY + aa, y);
  float maskTop = 1.0 - smoothstep(rimBackY - aa, rimBackY + aa, y);
  float glassMask = maskX * maskBot * maskTop;

  if (glassMask < 0.004 && goalOut.a < 0.004) {
    discard;
  }

  vec2 px = vec2(1.0 / 640.0, 1.0 / (640.0 * uWinSize.y / uWinSize.x));

  // Snell refraction through cylindrical borosilicate wall (n = 1.5, inner radius 94)
  float insideWall = 1.0 - smoothstep(0.934, 0.948, absS);
  float sClamp = clamp(s, -0.94, 0.94);
  float th = asin(sClamp) + asin(sClamp / (1.5 * 0.94)) - asin(sClamp / 1.5);
  float xRefr = R_IN * sin(th);

  // Sample Pass 1 contents (already encoded in sRGB)
  vec2 sampleUv = worldToUv(mix(x, xRefr, insideWall), y);
  vec4 rawContent = texture2D(uContents, clamp(sampleUv, 0.001, 0.999));

  // Contact AO only where interior contents are visible
  float ao = rawContent.a > 0.05 ? contactAO(clamp(sampleUv, 0.001, 0.999), px) : 1.0;

  // Interior glass backdrop when empty (clean optical tint over ground)
  vec3 emptyTint = uIsDark > 0.5
    ? mix(uGround, vec3(0.11, 0.115, 0.12), 0.30)
    : mix(uGround, vec3(0.90, 0.905, 0.895), 0.36);

  vec3 bodyCol = mix(emptyTint, rawContent.rgb * ao, rawContent.a * insideWall);

  // Solid cast borosilicate glass base following the pitched 5.5-degree front curve of the lowest brass disc
  float bx = clamp(x / R_IN, -1.0, 1.0);
  float baseFront = BASE_H - R_IN * (SIN_P / COS_P) * sqrt(max(0.0, 1.0 - bx * bx));
  float inBase = 1.0 - smoothstep(baseFront - 3.5, baseFront - 0.5, y);
  if (inBase > 0.005) {
    float mirrorY = baseFront + 14.0 + (baseFront - y) * 1.05;
    vec2 mirrorUv = worldToUv(x * 0.88, mirrorY);
    vec4 mirrored = texture2D(uContents, clamp(mirrorUv, 0.001, 0.999));
    float reflFade = smoothstep(footY + 4.0, baseFront - 2.0, y);
    vec3 baseGlass = uIsDark > 0.5 ? vec3(0.105, 0.11, 0.115) : vec3(0.885, 0.89, 0.88);
    vec3 baseFill = mix(baseGlass, mirrored.rgb * 0.42, mirrored.a * reflFade * (uIsDark > 0.5 ? 0.22 : 0.14));
    // Thick cast-glass base refraction meniscus near outer foot corner
    float baseRim = smoothstep(0.78, 0.97, absS);
    baseFill = mix(baseFill, uIsDark > 0.5 ? vec3(0.24, 0.25, 0.25) : vec3(0.75, 0.76, 0.75), baseRim * 0.42);
    // Crisp dark internal total-reflection band right above bottom edge
    float dDarkBand = abs(y - (footY + 11.0));
    float darkBand = exp(-dDarkBand * dDarkBand * 0.05) * (1.0 - smoothstep(0.75, 0.98, absS));
    baseFill *= 1.0 - darkBand * (uIsDark > 0.5 ? 0.32 : 0.10);
    // Thin bright internal crescent caustic hugging the lower foot curve
    float dCrescent = abs(y - (footY + 5.5));
    float crescent = exp(-dCrescent * dCrescent * 0.14) * (1.0 - smoothstep(0.20, 0.92, absS));
    vec3 causticTint = uIsDark > 0.5 ? vec3(0.86, 0.85, 0.82) : vec3(1.0, 0.995, 0.98);
    baseFill += causticTint * crescent * (uIsDark > 0.5 ? 0.24 : 0.26);
    bodyCol = mix(bodyCol, baseFill, inBase * (1.0 - rawContent.a * 0.06));
  }

  // Thick borosilicate glass walls (0.94..1.0) with crisp inner total-internal-reflection line
  float innerWallLine = exp(-pow((absS - 0.938) / 0.013, 2.0));
  bodyCol *= 1.0 - innerWallLine * (uIsDark > 0.5 ? 0.46 : 0.20);

  // Schlick Fresnel along outer borosilicate cylindrical wall (crystal-clear center, crisp specular rims)
  float cosT = sqrt(max(0.0, 1.0 - min(1.0, absS * absS)));
  float fresnel = pow(1.0 - cosT, 4.5);
  float edgeGlow = clamp(fresnel * 1.25, 0.0, 0.76);
  vec3 glassRimCol = uIsDark > 0.5 ? vec3(0.86, 0.88, 0.88) : vec3(0.99, 0.99, 1.0);
  bodyCol = mix(bodyCol, glassRimCol, edgeGlow * (uIsDark > 0.5 ? 0.42 : 0.52));

  // Delicate outer optical ink rim on light ground for clear glass silhouette
  if (uIsDark < 0.5) {
    float outerInk = smoothstep(0.955, 0.998, absS);
    bodyCol = mix(bodyCol, vec3(0.56, 0.57, 0.55), outerInk * 0.48);
  }

  // Two crisp studio softbox specular strips hugging left & right walls (keeping center crystal clear)
  float endFade = smoothstep(footY + 10.0, footY + 32.0, y) * (1.0 - smoothstep(rimFrontY - 24.0, rimFrontY - 3.0, y));
  float stripLeft = exp(-pow((s + 0.78) / 0.045, 2.0)) * endFade;
  float stripRight = exp(-pow((s - 0.84) / 0.030, 2.0)) * endFade;
  float echoLeft = exp(-pow((s + 0.64) / 0.020, 2.0)) * endFade * 0.18;
  float echoRight = exp(-pow((s - 0.72) / 0.018, 2.0)) * endFade * 0.14;
  float strips = stripLeft * 0.28 + stripRight * 0.20 + echoLeft + echoRight;

  // Optional animated sweep gleam across glass front
  if (uSweep >= 0.0 && uSweep <= 1.0) {
    float sweepS = mix(-1.15, 1.15, uSweep);
    float sweepBand = exp(-pow((s - sweepS) / 0.14, 2.0)) * endFade;
    strips += sweepBand * 0.22;
  }
  vec3 specCol = uIsDark > 0.5 ? vec3(0.96, 0.97, 0.96) : vec3(1.0, 1.0, 1.0);
  bodyCol = mix(bodyCol, specCol, clamp(strips, 0.0, 0.52));

  // Crisp top beveled glass lip ellipse (back and front rim)
  float dRimFront = abs(y - rimFrontY);
  float dRimBack = abs(y - rimBackY);
  float rimFrontBead = exp(-dRimFront * dRimFront * 0.16) * maskX;
  float rimBackBead = exp(-dRimBack * dRimBack * 0.20) * maskX * 0.55;
  float rimTotal = clamp(rimFrontBead + rimBackBead, 0.0, 1.0);
  vec3 rimBeadCol = uIsDark > 0.5 ? vec3(0.78, 0.80, 0.79) : vec3(0.68, 0.69, 0.67);
  bodyCol = mix(bodyCol, rimBeadCol, rimTotal * (uIsDark > 0.5 ? 0.44 : 0.36));

  // Composite optional outer brass goal ring in front of glass
  vec3 finalCol = mix(bodyCol, goalOut.rgb, goalOut.a);
  float finalAlpha = max(glassMask, goalOut.a);

  gl_FragColor = vec4(finalCol, finalAlpha);
}
`
