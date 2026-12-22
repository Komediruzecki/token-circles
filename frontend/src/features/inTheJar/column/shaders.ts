/**
 * Pass 2 optical borosilicate glass composite shader for In the Jar: Core Sample.
 * Pass 1 renders PBR coins, curved cotton notes, and turned brass rings into a linear HDR
 * HalfFloat MSAA + depth render target; Pass 2 refracts, applies 12-tap depth contact AO,
 * Khronos PBR Neutral tone mapping + sRGB encoding, studio reflections, and a clean optical glass
 * base (refracting ground + softbox only, never mirroring contents).
 */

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
uniform vec3 uGround;         // raw sRGB ground color (#100F0D or #F0EFEB)
uniform float uIsDark;        // 1.0 dark, 0.0 light
uniform float uSweep;         // -1.0 inactive, 0..1 glass specular sweep
uniform float uGoalRingY;     // -1.0 inactive, else height in column units
uniform float uGoalRingAlpha;
uniform float uToneExposure;  // Khronos PBR Neutral exposure matching Still Standing (0.96 dark / 0.92 light)

varying vec2 vUv;

const float R_OUT = 100.0;
const float R_IN = 94.0;
const float BASE_H = 34.0;
const float SIN_P = 0.095846;
const float COS_P = 0.995396;

vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

// Khronos PBR Neutral tone mapping matching Three.js NeutralToneMapping (preserves copper/brass hue & saturation)
vec3 neutralToneMapping(vec3 color) {
  const float StartCompression = 0.8 - 0.04;
  const float Desaturation = 0.15;
  color *= uToneExposure;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < StartCompression) return max(color, vec3(0.0));
  const float d = 1.0 - StartCompression;
  float newPeak = 1.0 - d * d / (peak + d - StartCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (Desaturation * (peak - newPeak) + 1.0);
  return clamp(mix(color, vec3(newPeak), g), 0.0, 1.0);
}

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
  return 1.0 - clamp(occ / 12.0, 0.0, 1.0) * 0.24;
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
        vec3 brass = uIsDark > 0.5 ? vec3(0.86, 0.70, 0.38) : vec3(0.72, 0.51, 0.14);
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

  // Sample Pass 1 linear HDR contents and tone-map to sRGB
  vec2 sampleUv = worldToUv(mix(x, xRefr, insideWall), y);
  vec4 rawContent = texture2D(uContents, clamp(sampleUv, 0.001, 0.999));
  float hasContent = rawContent.a * insideWall;

  float ao = hasContent > 0.05 ? contactAO(clamp(sampleUv, 0.001, 0.999), px) : 1.0;
  // Un-premultiply linear RGB before tone mapping so anti-aliased silhouettes stay clean
  vec3 linearRgb = rawContent.a > 0.005 ? rawContent.rgb / max(rawContent.a, 0.005) : vec3(0.0);
  vec3 contentSrgb = linearToSrgb(neutralToneMapping(linearRgb * ao));

  // Solid cast borosilicate base following the pitched 5.5-degree foot curve.
  // Refracts ground + studio softbox ONLY (never mirrors Pass 1 contents).
  float bx = clamp(x / R_IN, -1.0, 1.0);
  float baseFront = BASE_H - R_IN * (SIN_P / COS_P) * sqrt(max(0.0, 1.0 - bx * bx));
  float inBase = 1.0 - smoothstep(baseFront - 3.5, baseFront - 0.5, y);

  // Studio-aligned reflections and Fresnel walls
  float cosT = sqrt(max(0.0, 1.0 - min(1.0, absS * absS)));
  float fresnel = pow(1.0 - cosT, 4.4);
  float edgeGlow = clamp(fresnel * 1.28, 0.0, 0.78);
  float innerWallLine = exp(-pow((absS - 0.938) / 0.013, 2.0));

  float endFade = smoothstep(footY + 10.0, footY + 32.0, y) * (1.0 - smoothstep(rimFrontY - 24.0, rimFrontY - 3.0, y));
  // Left softbox reflection (matches studio.ts key/scrim on left) + narrow right strip
  float stripLeft = exp(-pow((s + 0.78) / 0.048, 2.0)) * endFade;
  float stripRight = exp(-pow((s - 0.84) / 0.030, 2.0)) * endFade;
  float echoLeft = exp(-pow((s + 0.64) / 0.022, 2.0)) * endFade * 0.16;
  float echoRight = exp(-pow((s - 0.72) / 0.018, 2.0)) * endFade * 0.14;
  float strips = stripLeft * 0.30 + stripRight * 0.22 + echoLeft + echoRight;

  if (uSweep >= 0.0 && uSweep <= 1.0) {
    float sweepS = mix(-1.15, 1.15, uSweep);
    float sweepBand = exp(-pow((s - sweepS) / 0.14, 2.0)) * endFade;
    strips += sweepBand * 0.22;
  }

  // Crisp top beveled glass lip ellipse (back and front rim)
  float dRimFront = abs(y - rimFrontY);
  float dRimBack = abs(y - rimBackY);
  float rimFrontBead = exp(-dRimFront * dRimFront * 0.16) * maskX;
  float rimBackBead = exp(-dRimBack * dRimBack * 0.20) * maskX * 0.55;
  float rimTotal = clamp(rimFrontBead + rimBackBead, 0.0, 1.0);

  vec3 glassRimCol = uIsDark > 0.5 ? vec3(0.86, 0.88, 0.88) : vec3(0.99, 0.99, 1.0);
  vec3 specCol = uIsDark > 0.5 ? vec3(0.96, 0.97, 0.96) : vec3(1.0, 1.0, 1.0);
  vec3 rimBeadCol = uIsDark > 0.5 ? vec3(0.78, 0.80, 0.79) : vec3(0.64, 0.65, 0.63);

  // Base optical colour (ground refraction + cast meniscus + dark internal band + foot crescent caustic)
  vec3 baseCol = uIsDark > 0.5
    ? mix(uGround, vec3(0.115, 0.122, 0.126), 0.38)
    : mix(uGround, vec3(0.84, 0.845, 0.835), 0.44);
  if (inBase > 0.005) {
    float baseRim = smoothstep(0.76, 0.97, absS);
    baseCol = mix(baseCol, uIsDark > 0.5 ? vec3(0.26, 0.27, 0.27) : vec3(0.72, 0.73, 0.72), baseRim * 0.48);
    float dDarkBand = abs(y - (footY + 11.0));
    float darkBand = exp(-dDarkBand * dDarkBand * 0.05) * (1.0 - smoothstep(0.75, 0.98, absS));
    baseCol *= 1.0 - darkBand * (uIsDark > 0.5 ? 0.38 : 0.12);
    // Warm studio softbox glow refracted gently through the thick foot
    float footSoft = exp(-pow((s + 0.35) / 0.45, 2.0)) * (1.0 - smoothstep(footY + 2.0, baseFront - 1.0, y));
    baseCol += (uIsDark > 0.5 ? vec3(0.11, 0.105, 0.095) : vec3(0.08, 0.08, 0.075)) * footSoft;
    float dCrescent = abs(y - (footY + 5.5));
    float crescent = exp(-dCrescent * dCrescent * 0.14) * (1.0 - smoothstep(0.18, 0.92, absS));
    vec3 causticTint = uIsDark > 0.5 ? vec3(0.88, 0.87, 0.83) : vec3(1.0, 0.995, 0.98);
    baseCol += causticTint * crescent * (uIsDark > 0.5 ? 0.26 : 0.28);
  }

  // Empty-glass interior stays genuinely translucent (zero opaque pixels between base and rim!)
  // while solid contents (hasContent) and solid cast base (inBase) carry physical optical density.
  vec3 emptyTint = uIsDark > 0.5
    ? mix(uGround, vec3(0.14, 0.15, 0.155), 0.25)
    : mix(uGround, vec3(0.88, 0.885, 0.875), 0.25);

  // Subtle translucent glass body alpha when empty: rises along walls, softbox strips, and rim
  float outerInk = uIsDark < 0.5 ? smoothstep(0.955, 0.998, absS) : 0.0;
  float glassShellAlpha = clamp(
    0.05 +
    edgeGlow * (uIsDark > 0.5 ? 0.48 : 0.56) +
    innerWallLine * (uIsDark > 0.5 ? 0.42 : 0.24) +
    clamp(strips, 0.0, 0.52) * 0.85 +
    rimTotal * 0.52 +
    outerInk * 0.46,
    0.0,
    0.78
  );
  float baseAlpha = inBase * 0.88;
  float bodyAlpha = max(hasContent, max(baseAlpha, glassShellAlpha));

  // Blend contents -> base -> glass reflections
  vec3 bodyCol = mix(emptyTint, contentSrgb, hasContent);
  bodyCol = mix(bodyCol, baseCol, inBase * (1.0 - hasContent * 0.05));
  bodyCol *= 1.0 - innerWallLine * (uIsDark > 0.5 ? 0.44 : 0.20);
  bodyCol = mix(bodyCol, glassRimCol, edgeGlow * (uIsDark > 0.5 ? 0.42 : 0.52));
  if (uIsDark < 0.5) {
    bodyCol = mix(bodyCol, vec3(0.56, 0.57, 0.55), outerInk * 0.48);
  }
  bodyCol = mix(bodyCol, specCol, clamp(strips, 0.0, 0.52));
  bodyCol = mix(bodyCol, rimBeadCol, rimTotal * (uIsDark > 0.5 ? 0.44 : 0.36));

  // Composite optional outer brass goal ring in front of glass
  vec3 finalCol = mix(bodyCol, goalOut.rgb, goalOut.a);
  float finalAlpha = max(glassMask * bodyAlpha, goalOut.a);

  gl_FragColor = vec4(finalCol, finalAlpha);
}
`
