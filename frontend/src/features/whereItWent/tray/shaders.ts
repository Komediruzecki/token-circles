/**
 * Patina GLSL shaders for the 100 milled coin wells (with no outer tray slab or halo) and the
 * 110 instanced struck metal coins (lathe rim, turned finish in the metal's own hue, Sobel icon
 * relief on first-of-group coins, struck ring on kept coins, and smooth ground dim).
 */

export const TRAY_VERTEX_SHADER = /* glsl */ `
uniform vec2 uWin;
varying vec2 vWorld;

void main() {
  vWorld = position.xy * uWin;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const TRAY_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec2 vWorld;

uniform vec2 uWin;
uniform float uPx;
uniform vec3 uWellFloor;
uniform vec3 uWellShade;
uniform vec3 uWellLit;
uniform vec3 uShadow;
uniform vec2 uShadowOffset;
uniform float uShadowAlpha;
uniform sampler2D uCellState;

void main() {
  vec2 p = vec2(vWorld.x + 0.5 * uWin.x, 0.5 * uWin.y - vWorld.y);
  bool over = max(p.x, p.y) > 560.0;
  vec2 cell = clamp(floor(p / 56.0), 0.0, 9.0);
  vec2 slot = cell;
  vec2 c = 28.0 + 56.0 * cell;
  if (over) {
    bool row = uWin.y > 560.5;
    slot = vec2(10.0, row ? 9.0 - cell.x : cell.y);
    c = row ? vec2(c.x, 604.0) : vec2(604.0, c.y);
  }
  vec4 s = texture2D(uCellState, (slot + 0.5) / vec2(11.0, 10.0));
  vec2 d = p - c;
  float dist = length(d);
  vec2 q = d - uShadowOffset * (1.0 + 0.8 * s.b);
  q.x /= max(0.12, s.g);
  float shadow =
    s.r * uShadowAlpha * (1.0 - 0.6 * s.a) * (1.0 - smoothstep(20.0, 27.0 + 6.0 * s.b, length(q)));
  vec3 wall = mix(uWellShade, uWellLit, smoothstep(-0.6, 0.6, dot(d / max(dist, 0.001), vec2(0.7071))));
  vec3 well = mix(uWellFloor, wall, smoothstep(22.5, 24.5, dist));
  float mask = clamp((25.5 - dist) / uPx + 0.5, 0.0, 1.0);
  vec4 outCol = over ? vec4(uShadow, shadow) : vec4(mix(well, uShadow, shadow), mask);
  if (outCol.a < 0.002) discard;
  gl_FragColor = outCol;
  #include <colorspace_fragment>
}
`

export const TOKEN_VERTEX_SHADER = /* glsl */ `
attribute vec3 aOffset;
attribute vec2 aFront;
attribute vec2 aBack;
attribute vec4 aMotion;

uniform vec3 uMetals[12];
uniform vec3 uInks[12];

varying vec3 vNormal;
varying vec2 vFaceUv;
varying vec3 vMetal;
varying vec3 vInk;
varying float vFace;
varying float vKept;
varying float vDim;
varying float vR;
varying vec2 vLocal;

vec3 pick12(vec3 arr[12], int idx) {
  if (idx == 0) return arr[0];
  if (idx == 1) return arr[1];
  if (idx == 2) return arr[2];
  if (idx == 3) return arr[3];
  if (idx == 4) return arr[4];
  if (idx == 5) return arr[5];
  if (idx == 6) return arr[6];
  if (idx == 7) return arr[7];
  if (idx == 8) return arr[8];
  if (idx == 9) return arr[9];
  if (idx == 10) return arr[10];
  return arr[11];
}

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

  bool isBack = normal.z < -0.9;
  bool isFront = normal.z > 0.9;
  bool showingBack = isBack || (!isFront && aMotion.x > 0.5);
  vec2 side = showingBack ? aBack : aFront;
  int m = int(side.y + 0.5);

  vNormal = rotatedNorm;
  vMetal = pick12(uMetals, m);
  vInk = pick12(uInks, m);
  vFace = abs(normal.z) > 0.9 ? side.x : -1.0;
  vKept = m == 9 ? 1.0 : 0.0;
  vDim = aMotion.w;
  vR = length(position.xy);
  vLocal = rotatedPos.xy;

  float u = (position.x / 46.0) + 0.5;
  float v = 0.5 - (position.y / 46.0);
  if (isBack) u = 1.0 - u;
  vFaceUv = vec2(u, v);

  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
}
`

export const TOKEN_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec3 vNormal;
varying vec2 vFaceUv;
varying vec3 vMetal;
varying vec3 vInk;
varying float vFace;
varying float vKept;
varying float vDim;
varying float vR;
varying vec2 vLocal;

uniform vec3 uKeyDir;
uniform float uAmbient;
uniform vec3 uGround;
uniform sampler2D uFaces;

void main() {
  vec3 n = normalize(vNormal);
  float icon = 0.0;
  if (vFace > -0.5 && vR < 18.6) {
    float f = floor(vFace + 0.5);
    vec4 a = texture2D(uFaces, (vec2(mod(f, 4.0), floor(f / 4.0)) + clamp(vFaceUv, 0.02, 0.98)) / 4.0);
    icon = a.r;
    n = normalize(n + vec3((a.gb - 0.5) * 0.35, 0.0));
  }
  vec2 u = vLocal / max(vR, 0.001);
  float ring = vKept * (smoothstep(10.8, 11.6, vR) - 2.0 * smoothstep(11.6, 12.4, vR) + smoothstep(12.4, 13.2, vR));
  n = normalize(n - vec3(u * ring * 0.5, 0.0));

  float shade = uAmbient + (1.0 - uAmbient) * max(dot(n, uKeyDir), 0.0) / uKeyDir.z;
  float turned = -0.1 * u.x * u.y * smoothstep(2.0, 9.0, vR);
  vec3 base = mix(vMetal, vInk, icon);
  vec3 lit = min(base * (shade + turned), base + (1.0 - base) * 0.45);
  gl_FragColor = vec4(lit, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uGround, 0.72 * vDim);
}
`
