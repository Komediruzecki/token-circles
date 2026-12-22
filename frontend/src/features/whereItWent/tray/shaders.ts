/**
 * GLSL shaders for the machined 10x10 token tray (SDF body, bezel, 100 carved wells, soft cell
 * shadows, Orbit Dark kept-token halos) and the 110 instanced bevelled tokens (exact flat-face
 * colour reproduction, Sobel engraved/inlaid icon relief, 3D Y-flip + Z-lift).
 */

export const TRAY_VERTEX_SHADER = /* glsl */ `
varying vec2 vWorld;

void main() {
  vWorld = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const TRAY_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec2 vWorld;

uniform vec3 uBodyColor;
uniform vec3 uBezelColor;
uniform vec3 uWellFloor;
uniform vec3 uWellRim;
uniform vec3 uShadowColor;
uniform vec3 uHaloColor;
uniform vec2 uShadowOffset;
uniform float uShadowBlur;
uniform float uShadowAlpha;
uniform float uHaloStrength;
uniform float uBezelWidth;
uniform float uIsDark;
uniform float uHasOverflow;
uniform sampler2D uCellState;

// Local world coordinates inside the 684 x 656 stamp centred at card (386, 500):
// Card tray rect: x [60..652] -> world x [-326..266], centre (-30, 0), half-size (296, 296).
// Card cell (col, row): card x = 104 + 56*col, card y = 248 + 56*row
// -> world x = -282 + 56*col, world y = 252 - 56*row (Y up in Three.js!).

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec2 cellWorldPos(float col, float row) {
  float x = (col > 9.5) ? 303.0 : (-282.0 + 56.0 * col);
  float y = 252.0 - 56.0 * row;
  return vec2(x, y);
}

void main() {
  vec2 trayCenter = vec2(-30.0, 0.0);
  vec2 pTray = vWorld - trayCenter;
  float dTray = sdRoundBox(pTray, vec2(296.0, 296.0), 20.0);

  // Outer drop shadow behind tray body
  vec2 pShadow = (vWorld - vec2(uShadowOffset.x * 1.6, -uShadowOffset.y * 1.6)) - trayCenter;
  float dOuterShadow = sdRoundBox(pShadow, vec2(296.0, 296.0), 20.0);
  float outerShadow = (1.0 - smoothstep(-2.0, uIsDark > 0.5 ? 14.0 : 20.0, dOuterShadow)) * (uIsDark > 0.5 ? 0.42 : 0.24);

  vec4 outCol = vec4(uShadowColor, outerShadow);

  // Inside tray body
  float trayMask = 1.0 - smoothstep(-0.7, 0.7, dTray);
  if (trayMask > 0.001) {
    // Slight directional bevel shading on tray body & lip
    float rimBand = smoothstep(-uBezelWidth - 1.0, -uBezelWidth + 0.8, dTray);
    float innerLip = smoothstep(-10.0, -uBezelWidth, dTray) * (1.0 - rimBand);
    vec2 lipGrad = normalize(pTray + vec2(0.0001));
    float lipLight = dot(lipGrad, normalize(vec2(-0.6, 0.7))) * 0.5 + 0.5;

    vec3 bodyCol = uBodyColor;
    if (uIsDark > 0.5) {
      bodyCol = mix(bodyCol, bodyCol * 1.12, innerLip * lipLight * 0.55);
      bodyCol = mix(bodyCol, uBezelColor * (0.40 + 0.80 * lipLight), rimBand);
    } else {
      bodyCol = mix(bodyCol, mix(uBodyColor, uWellFloor, 0.45), innerLip * (1.0 - lipLight) * 0.5);
      bodyCol = mix(bodyCol, uBezelColor, rimBand);
    }

    // Nearest 10x10 well signed distance
    float fCol = clamp(floor((vWorld.x + 282.0) / 56.0 + 0.5), 0.0, 9.0);
    float fRow = clamp(floor((252.0 - vWorld.y) / 56.0 + 0.5), 0.0, 9.0);
    vec2 wCenter = cellWorldPos(fCol, fRow);
    vec2 wRel = vWorld - wCenter;
    float wDist = length(wRel);

    // Carved shallow well (radius 26.5)
    float wellMask = 1.0 - smoothstep(25.8, 27.2, wDist);
    float wellRimMask = smoothstep(24.8, 26.2, wDist) * (1.0 - smoothstep(26.2, 27.6, wDist));
    float wellDir = dot(normalize(wRel + vec2(0.0001)), normalize(vec2(-0.6, 0.65)));
    vec3 carvedFloor = mix(uWellFloor, uBodyColor, smoothstep(0.0, 26.5, wDist) * 0.22);
    if (uIsDark > 0.5) {
      carvedFloor += vec3(0.03) * max(-wellDir, 0.0) * smoothstep(18.0, 26.5, wDist);
    } else {
      carvedFloor -= vec3(0.03, 0.035, 0.05) * max(wellDir, 0.0) * smoothstep(16.0, 26.5, wDist);
    }
    bodyCol = mix(bodyCol, carvedFloor, wellMask);
    bodyCol = mix(bodyCol, uWellRim, wellRimMask * (uIsDark > 0.5 ? 0.65 : 0.85));

    // Check 3x3 neighbourhood cells in DataTexture (11 x 10) for token shadow & Orbit Dark halo
    float shadowAcc = 0.0;
    float haloAcc = 0.0;
    for (int dr = -1; dr <= 1; dr++) {
      float rr = fRow + float(dr);
      if (rr < 0.0 || rr > 9.0) continue;
      for (int dc = -1; dc <= 1; dc++) {
        float cc = fCol + float(dc);
        if (cc < 0.0 || cc > 9.0) continue;
        vec2 uv = vec2((cc + 0.5) / 11.0, (rr + 0.5) / 10.0);
        vec4 st = texture2D(uCellState, uv);
        float vis = st.r;
        float widthScale = max(0.12, st.g);
        float lift = st.b * 26.0;
        float halo = st.a;

        if (vis > 0.05) {
          vec2 cPos = cellWorldPos(cc, rr);
          // Token drop shadow shifted down-right proportionally to lift
          vec2 sOff = vec2(uShadowOffset.x, -uShadowOffset.y) * (1.0 + lift * 0.045);
          vec2 sp = vWorld - (cPos + sOff);
          sp.x /= widthScale;
          float sDist = length(sp);
          float blur = uShadowBlur + lift * 0.16;
          float sVal = (1.0 - smoothstep(23.5 - blur * 0.4, 25.0 + blur, sDist)) * vis;
          shadowAcc = max(shadowAcc, sVal * uShadowAlpha * (1.0 - lift * 0.015));

          // Orbit Dark kept-token halo (strictly <= 5 units past token radius 25, quadratic falloff)
          if (uHaloStrength > 0.001 && halo > 0.05) {
            float hDist = length(vWorld - cPos);
            float f = 1.0 - smoothstep(24.0, 30.0, hDist);
            float hVal = f * f * halo * uHaloStrength;
            haloAcc = max(haloAcc, hVal);
          }
        }
      }
    }

    bodyCol = mix(bodyCol, uShadowColor, clamp(shadowAcc, 0.0, 0.72));
    // Clamp halo strictly inside bezel so light never spills onto ground
    float insideBezel = 1.0 - smoothstep(-8.0, -uBezelWidth, dTray);
    bodyCol += uHaloColor * haloAcc * insideBezel;

    outCol = vec4(mix(outCol.rgb, bodyCol, trayMask), max(outCol.a, trayMask));
  } else {
    // Outside tray: optional shallow machined rail behind copper overflow column (card x 658..720)
    if (uHasOverflow > 0.005) {
      vec2 pRail = vWorld - vec2(303.0, 0.0);
      float dRail = sdRoundBox(pRail, vec2(31.0, 296.0), 16.0);
      float railMask = (1.0 - smoothstep(-0.7, 0.7, dRail)) * uHasOverflow;
      if (railMask > 0.002) {
        float railRim = smoothstep(-2.0, -0.5, dRail);
        vec3 railFill = mix(uWellFloor, uBodyColor, uIsDark > 0.5 ? 0.38 : 0.45);
        vec3 railCol = mix(railFill, uWellRim, railRim * (uIsDark > 0.5 ? 0.55 : 0.75));
        outCol = vec4(mix(outCol.rgb, railCol, railMask), max(outCol.a, railMask * 0.92));
      }
    }

    // Cast subtle drop shadow for any visible copper overflow tokens in column 10
    float fRow = clamp(floor((252.0 - vWorld.y) / 56.0 + 0.5), 0.0, 9.0);
    float colShadow = 0.0;
    for (int dr = -1; dr <= 1; dr++) {
      float rr = fRow + float(dr);
      if (rr < 0.0 || rr > 9.0) continue;
      vec2 uv = vec2(10.5 / 11.0, (rr + 0.5) / 10.0);
      vec4 st = texture2D(uCellState, uv);
      if (st.r > 0.05) {
        vec2 cPos = cellWorldPos(10.0, rr);
        vec2 sOff = vec2(uShadowOffset.x, -uShadowOffset.y);
        float sDist = length(vWorld - (cPos + sOff));
        float sVal = (1.0 - smoothstep(22.0, 25.0 + uShadowBlur, sDist)) * st.r * uShadowAlpha;
        colShadow = max(colShadow, sVal);
      }
    }
    if (colShadow > 0.002) {
      outCol.rgb = mix(outCol.rgb, uShadowColor, clamp(colShadow, 0.0, 0.7));
      outCol.a = max(outCol.a, colShadow);
    }
  }

  if (outCol.a < 0.003) discard;
  gl_FragColor = outCol;
  #include <colorspace_fragment>
}
`

export const TOKEN_VERTEX_SHADER = /* glsl */ `
attribute vec3 aOffset;       // (worldX, worldY, baseZ)
attribute vec3 aFront;        // (faceIdx, kindCode 0=blank 1=spent 2=kept 3=short, toneIdx 0..3)
attribute vec3 aBack;         // same for back side
attribute vec3 aMotion;       // (turn 0..1, dir +1/-1, pop 0..1)

varying vec3 vNormal;
varying vec2 vFaceUv;
varying float vRadius;
varying float vFaceSide;      // +1 front face, -1 back face, 0 bevel/rim
varying vec3 vSideData;       // active side (faceIdx, kindCode, toneIdx)

void main() {
  float pop = aMotion.z;
  if (pop <= 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float angle = aMotion.x * 3.14159265359 * aMotion.y;
  float c = cos(angle);
  float s = sin(angle);
  float lift = 26.0 * abs(sin(aMotion.x * 3.14159265359));

  vec3 localPos = position * pop;
  vec3 rotatedPos = vec3(
    localPos.x * c + localPos.z * s,
    localPos.y,
    -localPos.x * s + localPos.z * c
  );

  vec3 rotatedNorm = normalize(vec3(
    normal.x * c + normal.z * s,
    normal.y,
    -normal.x * s + normal.z * c
  ));

  vec3 worldPos = rotatedPos + vec3(aOffset.x, aOffset.y, aOffset.z + lift);

  vNormal = rotatedNorm;
  vRadius = length(position.xy) / 25.0;

  // Flat front face has normal.z ≈ +1, flat back face ≈ -1; 45 deg bevel (~0.707) stays rim (0.0)
  bool isBack = normal.z < -0.9;
  bool isFront = normal.z > 0.9;
  vFaceSide = isFront ? 1.0 : (isBack ? -1.0 : 0.0);

  // Choose front vs back data cleanly based on face side (and during flip, whichever side faces viewer)
  bool showingBack = isBack || (!isFront && aMotion.x > 0.5);
  vSideData = showingBack ? aBack : aFront;

  // Map local xy [-25..25] to [0..1] inside the face cell; mirror X on back face so upright when turned!
  float u = (position.x / 50.0) + 0.5;
  float v = 0.5 - (position.y / 50.0);
  if (isBack) u = 1.0 - u;
  vFaceUv = vec2(u, v);

  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
}
`

export const TOKEN_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec3 vNormal;
varying vec2 vFaceUv;
varying float vRadius;
varying float vFaceSide;
varying vec3 vSideData;

uniform vec3 uTones[4];
uniform vec3 uKeptColor;
uniform vec3 uShortColor;
uniform vec3 uBlankColor;
uniform vec3 uInkColor;
uniform vec3 uKeyDir;
uniform vec3 uHalfDir;
uniform float uAmbient;
uniform float uEdgeSpent;
uniform float uEdgeKept;
uniform float uGlossSpent;
uniform float uShineSpent;
uniform float uGlossKept;
uniform float uShineKept;
uniform float uIsDark;
uniform sampler2D uFaces;

vec3 pickToneColor(float toneIdx) {
  if (toneIdx < 0.5) return uTones[0];
  if (toneIdx < 1.5) return uTones[1];
  if (toneIdx < 2.5) return uTones[2];
  return uTones[3];
}

void main() {
  float faceIdx = floor(vSideData.x + 0.5);
  float kindCode = floor(vSideData.y + 0.5);
  float toneIdx = floor(vSideData.z + 0.5);

  bool isKept = (kindCode > 1.5 && kindCode < 2.5);
  bool isSpentOrShort = (kindCode > 0.5 && kindCode < 1.5) || (kindCode > 2.5);

  vec3 baseColor = uBlankColor;
  if (kindCode > 0.5 && kindCode < 1.5) {
    baseColor = pickToneColor(toneIdx);
  } else if (isKept) {
    baseColor = uKeptColor;
  } else if (kindCode > 2.5) {
    baseColor = uShortColor;
  }

  vec3 n = normalize(vNormal);
  float iconMask = 0.0;

  if (isSpentOrShort && faceIdx >= 0.0 && abs(vFaceSide) > 0.5 && vRadius < 0.86) {
    float col = mod(faceIdx, 4.0);
    float row = floor(faceIdx / 4.0);
    // Keep strictly inside the 256px cell with a tiny inset to avoid bleeding across atlas borders
    vec2 cellUv = (vec2(col, row) + clamp(vFaceUv, 0.02, 0.98)) / 4.0;
    vec4 atlasSample = texture2D(uFaces, cellUv);
    iconMask = atlasSample.r;
    // Perturb face normal subtly with Sobel relief from atlas G/B channels
    vec2 relief = (atlasSample.gb - vec2(0.5)) * (uIsDark > 0.5 ? 0.55 : 0.35);
    n = normalize(n + vec3(relief.x, relief.y, 0.0));
  }

  // Exact flat-face normalization so the flat disc face prints its exact hex with zero darkening
  vec3 flatN = vec3(0.0, 0.0, 1.0);
  float flatKey = uAmbient + (1.0 - uAmbient) * max(dot(flatN, uKeyDir), 0.0);
  float glossExp = isKept ? uGlossKept : uGlossSpent;
  float shine = isKept ? uShineKept : uShineSpent;
  float flatGloss = pow(max(dot(flatN, uHalfDir), 0.0), glossExp);

  float edgeTarget = isKept ? uEdgeKept : uEdgeSpent;
  // Darken only outside 0.55 radius so centre stays exact hex
  float fall = mix(1.0, edgeTarget, smoothstep(0.55, 1.0, clamp(vRadius, 0.0, 1.0)));

  // Rim / bevel side uses real 3D lighting; flat face normalized by flatKey
  float rawKey = uAmbient + (1.0 - uAmbient) * max(dot(n, uKeyDir), 0.0);
  float key = rawKey / max(flatKey, 0.001);
  float gloss = max(pow(max(dot(n, uHalfDir), 0.0), glossExp) - flatGloss, 0.0) * shine;

  // Kept token inner luminance accent in Orbit Dark (subtle cool-mint bevel sheen)
  vec3 faceColor = mix(baseColor, uInkColor, iconMask);
  vec3 lit = faceColor * fall * key + vec3(gloss);

  // Subtle rim specular highlight around upper-left bevel
  if (vRadius > 0.80 && abs(vFaceSide) < 0.5) {
    float rimSpec = pow(max(dot(n, uHalfDir), 0.0), 24.0) * (uIsDark > 0.5 ? 0.42 : 0.32);
    lit += vec3(rimSpec);
  }

  gl_FragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
  #include <colorspace_fragment>
}
`
