/**
 * Three.js WebGL renderer for In the Jar: ray-traced luminous glass tokens in a clear borosilicate cylinder.
 * Ported line by line from the validated round-1 reference (`REF/glass.js`).
 * One instanced draw for the tokens, 5 draw calls total, zero textures, zero environment map.
 */
import {
  BackSide,
  BufferGeometry,
  Color,
  CustomBlending,
  Euler,
  Float32BufferAttribute,
  FrontSide,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  Quaternion,
  Scene,
  ShaderMaterial,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from 'three'
import { GLASS_LOOKS, oklabMixLinear } from './looks'
import { JAR, JAR_COS, JAR_SIN, JAR_WIN, MAX_JAR_TOKENS } from './plan'
import type { ThemeId } from '../../../core/themes'
import type { LinearRgb3 } from './looks'
import type { ColumnFrame, ColumnRenderer } from './types'

const MAX_ORBITS = 10

function lin(hex: string): Vector3 {
  const c = new Color(hex)
  return new Vector3(c.r, c.g, c.b)
}

function toTuple(v: Vector3): LinearRgb3 {
  return [v.x, v.y, v.z]
}

const ROOM = /* glsl */ `
uniform vec3 uV, uL, uLamp, uSky, uFloor; uniform float uWall, uStrip, uLight, uCard;
float lampAt(vec3 d, vec3 c, vec2 h, vec2 f) {
  vec3 x = normalize(cross(vec3(0.0, 1.0, 0.0), c)), y = cross(c, x);
  vec2 a = smoothstep(h + f, h - f, abs(vec2(dot(d, x), dot(d, y))));
  return a.x * a.y * step(0.0, dot(d, c));
}
vec3 room(vec3 d, float s) {
  float k = sign(uL.x);
  vec3 c = mix(uFloor, uSky, smoothstep(-0.5, 0.8, d.y));
  c += uLamp * 5.6 / (1.0 + s * 9.0) * lampAt(d, uL, vec2(0.17, 0.52) + s * 0.5, vec2(0.06, 0.16) + s);
  c += uLamp * uStrip / (1.0 + s * 2.2) * lampAt(d, normalize(vec3(0.86 * k, 0.16, -0.48)), vec2(0.22, 0.9), vec2(0.12, 0.3) + s);
  c += uLamp * uStrip * 0.34 / (1.0 + s * 2.2) * lampAt(d, normalize(vec3(-0.90 * k, 0.10, -0.40)), vec2(0.13, 0.9), vec2(0.10, 0.3) + s);
  c += uLamp * uWall * exp(-pow((d.x - 0.30 * k) / 0.36, 2.0)) * smoothstep(-0.02, 0.12, d.y) * smoothstep(0.8, 0.15, d.y) * step(d.z, 0.0);
  c *= 1.0 - uCard * max(lampAt(d, normalize(vec3(0.97, 0.05, -0.25)), vec2(0.30, 1.2), vec2(0.22, 0.4) + s), lampAt(d, normalize(vec3(-0.97, 0.05, -0.25)), vec2(0.30, 1.2), vec2(0.22, 0.4) + s));
  return max(c, 0.0);
}
vec3 screen(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  if (m > 0.86) { float k = 0.86 + 0.14 * (1.0 - exp(-(m - 0.86) / 0.45)); c = mix(c * (k / m), vec3(k), clamp((m - 1.0) * 0.22, 0.0, 0.75)); }
  return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
`

const TOKEN_V = /* glsl */ `
attribute vec3 aCore, aDeep; attribute vec4 aLit;
varying vec3 vN, vO; flat varying vec3 vX, vY, vZ, vCore, vDeep; flat varying vec4 vLit;
void main() {
  mat3 m = mat3(instanceMatrix); vX = m[0]; vY = m[1]; vZ = m[2];
  vO = position; vN = normal; vCore = aCore; vDeep = aDeep; vLit = aLit;
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}
`

const TOKEN_F = /* glsl */ `
precision highp float;
${ROOM}
uniform float uR, uH, uSigma, uHold, uSee, uUnder, uGlow; uniform vec3 uWarm;
varying vec3 vN, vO; flat varying vec3 vX, vY, vZ, vCore, vDeep; flat varying vec4 vLit;
float ring(float r, float at, float w) { return smoothstep(w, w * 0.45, abs(r - at)); }
float mark(vec2 q, float w) {
  float r = length(q), a = atan(q.y, q.x);
  float open = smoothstep(0.0, 0.06, abs(mod(a + 1.4224 + 3.14159, 6.28318) - 3.14159) - 0.56);
  float m = max(ring(r, 0.80, 0.030 + w), ring(r, 0.5405, 0.039 + w) * open);
  m = max(m, smoothstep(0.237 + w, 0.217 - w * 0.4, r));
  return max(m, smoothstep(0.107 + w, 0.090 - w * 0.4, length(q - vec2(0.562, -0.584))));
}
vec3 trace(vec3 p, vec3 n, float px, float wm) {
  mat3 M = mat3(vX, vY, vZ);
  vec3 v = uV * M, l = uL * M;
  float nv = max(dot(v, n), 0.0), face = step(0.5, n.y) * step(length(p.xz), uR * 0.985);
  float F0 = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  vec3 d = refract(-v, n, 1.0 / 1.5), o = p - n * 0.02, sum = vec3(0.0);
  vec3 sig = -log(max(vCore, vec3(0.02))) * uSigma / uR;
  float len = 0.0, T = 1.0, etched = 0.0;
  for (int i = 0; i < 7; i++) {
    float A = dot(d.xz, d.xz), B = dot(o.xz, d.xz), C = min(0.0, dot(o.xz, o.xz) - uR * uR);
    float tw = A > 1e-5 ? (-B + sqrt(max(0.0, B * B - A * C))) / A : 1e5;
    float tf = abs(d.y) > 1e-4 ? max((sign(d.y) * uH - o.y) / d.y, 0.0) : 1e5;
    bool wall = tw < tf; float t = min(tw, tf);
    vec2 g = (o.xz + d.xz * t * 0.5) / uR + normalize(l.xz) * 0.42;
    vec3 held = vCore * uHold * vLit.x * (0.30 + 2.6 * exp(-dot(g, g) * 5.0)) + uWarm * vLit.y * (0.5 + 0.5 * exp(-dot(o.xz, o.xz) / (uR * uR) * 1.5));
    sum += T * exp(-sig * len) * held * (1.0 - exp(-t / uR * 1.35));
    len += t; o += d * t;
    vec3 k = wall ? -vec3(o.x, 0.0, o.z) / uR : vec3(0.0, -sign(d.y), 0.0);
    if (i == 0 && !wall && face > 0.5) etched = mark(o.xz / uR * 1.05, wm) * vLit.w;
    vec3 outside = refract(d, k, 1.5); float ci = max(dot(-d, k), 0.0);
    float F = dot(outside, outside) < 1e-4 ? 1.0 : 0.04 + 0.96 * pow(1.0 - sqrt(max(0.0, 1.0 - 2.25 * (1.0 - ci * ci))), 5.0);
    if (F < 0.999) sum += T * (1.0 - F) * exp(-sig * len) * (wall ? room(M * outside, 0.05 + px) * uSee : (vDeep * 1.2 + vCore * uUnder) * (1.0 + face * uGlow * (1.7 * exp(-dot(g, g) * 1.7) - 0.6)));
    T *= F; if (T < 0.02) break;
    d = reflect(d, k);
  }
  if (face > 0.5) sum = mix(sum, uLight > 0.5 ? sum * 0.42 : sum * 1.9 + vCore * 0.5, etched * 0.92);
  else sum *= mix(0.55, 1.0, smoothstep(-1.0, -0.70, p.y / uH));
  return screen(sum + room(M * reflect(-v, n), 0.015 + px) * F0 * (face > 0.5 ? 0.6 : 1.0));
}
void main() {
  vec3 nx = dFdx(vN), ny = dFdy(vN), ox = dFdx(vO), oy = dFdy(vO);
  float bend = length(nx) + length(ny), wm = fwidth(length(vO.xz) / uR) * 0.9;
  vec3 c = vec3(0.0);
  if (bend < 0.04) c = trace(vO, normalize(vN), 0.0, wm);
  else {
    float px = min(1.0, bend * 0.35);
    c += trace(vO + ox * 0.125 + oy * 0.375, normalize(vN + nx * 0.125 + ny * 0.375), px, wm);
    c += trace(vO - ox * 0.125 - oy * 0.375, normalize(vN - nx * 0.125 - ny * 0.375), px, wm);
    c += trace(vO + ox * 0.375 - oy * 0.125, normalize(vN + nx * 0.375 - ny * 0.125), px, wm);
    c += trace(vO - ox * 0.375 + oy * 0.125, normalize(vN - nx * 0.375 + ny * 0.125), px, wm);
    c *= 0.25;
  }
  gl_FragColor = vec4(c, 1.0) * vLit.z;
}
`

const PLAIN_V = /* glsl */ `
varying vec3 vN, vW;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

const WALL_F = /* glsl */ `
precision highp float;
${ROOM}
varying vec3 vN, vW; uniform float uInside, uTop, uWin; uniform vec3 uTint;
void main() {
  vec3 n = normalize(vN) * (uInside > 0.5 ? -1.0 : 1.0); float nv = clamp(dot(n, uV), 0.0, 1.0);
  float az = atan(n.x, n.z) * sign(uL.x), w = max(fwidth(az), 0.004);
  float win = smoothstep(0.055 + w, 0.055 - w - 0.018, abs(az - 0.62)) * 0.17 + smoothstep(0.011 + w, 0.011 - w * 0.5, abs(az - 0.76)) * 0.10 + smoothstep(0.021 + w, 0.021 - w - 0.006, abs(az + 0.98)) * 0.09;
  win *= smoothstep(8.0, 70.0, vW.y) * smoothstep(uTop - 4.0, uTop - 60.0, vW.y) * uWin * (uInside > 0.5 ? 0.25 : 1.0);
  float edge = pow(1.0 - nv, 4.0) * (uLight > 0.5 ? 0.24 : 0.20);
  vec3 c = screen(uLamp * (win + pow(1.0 - nv, 6.0) * (uLight > 0.5 ? 0.0 : 0.16)));
  gl_FragColor = vec4(c + uTint * edge * 0.6, max(edge, max(c.r, max(c.g, c.b)) * 0.9));
}
`

const ORBIT_V = /* glsl */ `
attribute vec3 aGo; varying vec3 vP; flat varying vec3 vGo;
void main() {
  vP = position; vGo = aGo;
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}
`

const ORBIT_F = /* glsl */ `
precision highp float;
${ROOM}
varying vec3 vP; flat varying vec3 vGo; uniform vec3 uInk, uGoalInk;
void main() {
  float to = acos(clamp(dot(normalize(vP.xz), normalize(uL.xz)), -1.0, 1.0)) / 3.14159;
  float isGoalLight = step(0.5, vGo.z) * step(0.5, uLight);
  vec3 ink = mix(uInk, uGoalInk, isGoalLight);
  float aNorm = clamp(0.35 + 0.9 * pow(max(0.0, 1.0 - to * 2.0), 1.5), 0.0, 1.0) * (uLight > 0.5 ? 0.75 : 0.95);
  float aGoal = clamp(0.86 + 0.14 * pow(max(0.0, 1.0 - to * 1.6), 1.2), 0.0, 1.0);
  float a = mix(aNorm, aGoal, isGoalLight) * smoothstep(vGo.x * 1.08, vGo.x * 1.08 - 0.08, to) * vGo.y;
  gl_FragColor = vec4(screen(ink) * a, a);
}
`

/** A disc turned on a lathe: two flat faces, a wall, and both edges rounded with radius `f`. */
function buildTokenDisc(R: number, half: number, f: number, seg = 160, steps = 6): BufferGeometry {
  const pr: [number, number, number, number][] = [0, 0.3, 0.6, 0.85, 1].map((r) => [
    r * (R - f),
    half,
    0,
    1,
  ])
  for (let i = 1; i <= steps; i++) {
    const a = ((i / steps) * Math.PI) / 2
    pr.push([R - f + Math.sin(a) * f, half - f + Math.cos(a) * f, Math.sin(a), Math.cos(a)])
  }
  for (let i = 0; i <= steps; i++) {
    const a = ((i / steps) * Math.PI) / 2
    pr.push([R - f + Math.cos(a) * f, -half + f - Math.sin(a) * f, Math.cos(a), -Math.sin(a)])
  }
  const pos: number[] = []
  const nor: number[] = []
  const idx: number[] = []
  for (const [r, y, nr, ny] of pr) {
    for (let s = 0; s <= seg; s++) {
      const t = (s / seg) * Math.PI * 2
      pos.push(r * Math.cos(t), y, r * Math.sin(t))
      nor.push(nr * Math.cos(t), ny, nr * Math.sin(t))
    }
  }
  for (let i = 0; i < pr.length - 1; i++) {
    for (let s = 0; s < seg; s++) {
      const a = i * (seg + 1) + s
      const b = a + seg + 1
      idx.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  g.setIndex(idx)
  return g
}

/** Seamless closed open-ended cylinder (y in [0..1]) so no duplicated UV seam runs down x = 0. */
function buildSmoothTube(radius: number, seg = 160): BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const idx: number[] = []
  for (let row = 0; row < 2; row++) {
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2
      const nx = Math.sin(a)
      const nz = Math.cos(a)
      pos.push(radius * nx, row, radius * nz)
      nor.push(nx, 0, nz)
    }
  }
  for (let s = 0; s < seg; s++) {
    const s1 = (s + 1) % seg
    const b0 = s
    const b1 = s1
    const t0 = seg + s
    const t1 = seg + s1
    idx.push(b0, b1, t0, b1, t1, t0)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  g.setIndex(idx)
  return g
}

interface GlassMeshAttrs {
  core: InstancedBufferAttribute
  deep: InstancedBufferAttribute
  lit: InstancedBufferAttribute
}

export function createWebglColumnRenderer(
  initialTheme: ThemeId,
  onContextLost?: () => void,
  _onAssetsReady?: () => void,
  onContextRestored?: () => void
): ColumnRenderer {
  const canvas = document.createElement('canvas')
  const ren = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  })
  ren.outputColorSpace = LinearSRGBColorSpace
  ren.setClearColor(0, 0)
  ren.setPixelRatio(1)

  const handleLost = (ev: Event) => {
    ev.preventDefault()
    onContextLost?.()
  }
  const handleRestored = () => {
    onContextRestored?.()
  }
  canvas.addEventListener('webglcontextlost', handleLost, false)
  canvas.addEventListener('webglcontextrestored', handleRestored, false)

  const scene = new Scene()
  const cam = new OrthographicCamera(-JAR_WIN.w / 2, JAR_WIN.w / 2, 1, 0, 1, 4000)
  const V = new Vector3(0, JAR_SIN, JAR_COS)

  const shared = {
    uV: { value: V },
    uL: { value: new Vector3() },
    uLamp: { value: new Vector3() },
    uWall: { value: 0 },
    uStrip: { value: 0 },
    uCard: { value: 0 },
    uLight: { value: 0 },
    uSky: { value: new Vector3() },
    uFloor: { value: new Vector3() },
  }

  const glassUniforms = {
    uSigma: { value: 0.55 },
    uHold: { value: 0.26 },
    uSee: { value: 1.0 },
    uUnder: { value: 0.1 },
    uGlow: { value: 0.55 },
    uWarm: { value: new Vector3() },
  }

  const over1 = {
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  }

  const makeGlassMesh = (R: number, half: number, capacity: number) => {
    const mat = new ShaderMaterial({
      vertexShader: TOKEN_V,
      fragmentShader: TOKEN_F,
      ...over1,
      depthWrite: true,
      uniforms: {
        ...shared,
        ...glassUniforms,
        uR: { value: R },
        uH: { value: half },
      },
    })
    const mesh = new InstancedMesh(new BufferGeometry(), mat, capacity)
    mesh.frustumCulled = false
    const attrs: GlassMeshAttrs = {
      core: new InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
      deep: new InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
      lit: new InstancedBufferAttribute(new Float32Array(capacity * 4), 4),
    }
    scene.add(mesh)
    return { mesh, mat, attrs }
  }

  const setDiscShape = (
    item: { mesh: InstancedMesh; mat: ShaderMaterial; attrs: GlassMeshAttrs },
    R: number,
    half: number,
    fillet: number
  ) => {
    const g = buildTokenDisc(R, half, fillet)
    g.setAttribute('aCore', item.attrs.core)
    g.setAttribute('aDeep', item.attrs.deep)
    g.setAttribute('aLit', item.attrs.lit)
    item.mesh.geometry.dispose()
    item.mesh.geometry = g
    item.mat.uniforms.uH!.value = half
  }

  const tokensObj = makeGlassMesh(JAR.tokenR, 4, MAX_JAR_TOKENS)
  tokensObj.mesh.renderOrder = 2

  const footObj = makeGlassMesh(JAR.footR, 5, 1)
  footObj.mesh.renderOrder = 1
  setDiscShape(footObj, JAR.footR, 5, 3.2)
  footObj.mesh.setMatrixAt(0, new Matrix4().makeTranslation(0, 6.5, 0))
  footObj.mesh.instanceMatrix.needsUpdate = true

  const wallU = {
    ...shared,
    uTop: { value: JAR.h as number },
    uWin: { value: 1.0 },
    uTint: { value: new Vector3() },
  }
  const makeWallMat = (inside: boolean, depthTest: boolean) =>
    new ShaderMaterial({
      vertexShader: PLAIN_V,
      fragmentShader: WALL_F,
      uniforms: { ...wallU, uInside: { value: inside ? 1 : 0 } },
      side: inside ? BackSide : FrontSide,
      ...over1,
      depthWrite: false,
      depthTest,
    })

  const tube = buildSmoothTube(JAR.r, 160)
  const backMat = makeWallMat(true, true)
  const frontMat = makeWallMat(false, false)
  const back = new Mesh(tube, backMat)
  const front = new Mesh(tube, frontMat)
  back.renderOrder = 0
  front.renderOrder = 5
  scene.add(back, front)

  const orbitGeo = new TorusGeometry(JAR.orbitR, 0.62, 8, 240)
  orbitGeo.rotateX(Math.PI / 2)
  const orbitGo = new InstancedBufferAttribute(new Float32Array(MAX_ORBITS * 3), 3)
  orbitGeo.setAttribute('aGo', orbitGo)
  const lightGoalInk = lin('#645343')
  const orbitMat = new ShaderMaterial({
    vertexShader: ORBIT_V,
    fragmentShader: ORBIT_F,
    uniforms: { ...shared, uInk: shared.uLamp, uGoalInk: { value: lightGoalInk } },
    ...over1,
    depthWrite: false,
  })
  const orbits = new InstancedMesh(orbitGeo, orbitMat, MAX_ORBITS)
  orbits.frustumCulled = false
  orbits.renderOrder = 4
  scene.add(orbits)

  let currentLook: ThemeId = initialTheme
  let G = GLASS_LOOKS[initialTheme]
  let youngTuple: LinearRgb3 = [0, 0, 0]
  let oldTuple: LinearRgb3 = [0, 0, 0]
  let warmTuple: LinearRgb3 = [0, 0, 0]

  const applyLook = (lookId: ThemeId) => {
    currentLook = lookId
    G = GLASS_LOOKS[lookId]
    const lamp = lin(G.lamp)
    const card = lin(G.card)
    const warm = lin(G.warm)
    const young = lin(G.young)
    const old = lin(G.old)

    youngTuple = toTuple(young)
    oldTuple = toTuple(old)
    warmTuple = toTuple(warm)

    shared.uL.value.set(G.toward[0], G.toward[1], G.toward[2]).normalize()
    shared.uLamp.value.copy(lamp)
    shared.uWall.value = G.wall
    shared.uStrip.value = G.strip
    shared.uCard.value = G.cards
    shared.uLight.value = G.light ? 1 : 0
    if (G.light) {
      shared.uSky.value.set(0.96, 0.92, 0.85)
      shared.uFloor.value.set(0.7, 0.62, 0.52)
    } else {
      shared.uSky.value.copy(card).multiplyScalar(1.1).addScaledVector(lamp, 0.03)
      shared.uFloor.value.copy(card).multiplyScalar(0.25)
    }

    glassUniforms.uSigma.value = G.sigma
    glassUniforms.uHold.value = G.hold
    glassUniforms.uSee.value = G.see
    glassUniforms.uUnder.value = G.under
    glassUniforms.uGlow.value = G.glow
    glassUniforms.uWarm.value.copy(warm)

    wallU.uWin.value = G.win
    wallU.uTint.value.copy(lin(G.light ? '#8d7f6c' : G.card))

    // Update glass foot base attributes for the active look
    const clear = G.light ? lin('#e9e2d4') : lamp.clone().multiplyScalar(0.92)
    const footDeep = G.light ? clear.clone().multiplyScalar(0.8) : card.clone().multiplyScalar(0.8)
    clear.toArray(footObj.attrs.core.array)
    footDeep.toArray(footObj.attrs.deep.array)
    footObj.attrs.lit.array.set([G.light ? 0.4 : 0.1, 0, 1, 0])
    footObj.attrs.core.needsUpdate = true
    footObj.attrs.deep.needsUpdate = true
    footObj.attrs.lit.needsUpdate = true
  }

  applyLook(initialTheme)

  const mat4 = new Matrix4()
  const quat = new Quaternion()
  const euler = new Euler()
  const pos = new Vector3()
  const one = new Vector3(1, 1, 1)
  let currentThick = 0

  const draw = (frame: ColumnFrame, pxPerUnit: number): CanvasImageSource => {
    if (frame.look !== currentLook) {
      applyLook(frame.look)
    }
    const pose = frame.pose
    const safePx = Math.max(0.2, pxPerUnit)
    const H = JAR_WIN.h(pose.h)
    const w = Math.max(1, Math.round(JAR_WIN.w * safePx))
    const h = Math.max(1, Math.round(H * safePx))
    if (canvas.width !== w || canvas.height !== h) {
      ren.setSize(w, h, false)
    }

    cam.top = H
    cam.position.copy(V).multiplyScalar(1500)
    cam.position.y -= JAR_WIN.below / JAR_COS
    cam.lookAt(0, -JAR_WIN.below / JAR_COS, 0)
    cam.updateProjectionMatrix()

    if (Math.abs(currentThick - pose.thick) > 1e-4) {
      currentThick = pose.thick
      setDiscShape(
        tokensObj,
        JAR.tokenR,
        (currentThick * 0.88) / 2,
        Math.min(currentThick * 0.88 * 0.32, 6)
      )
    }

    // Draw opaque tokens front-to-back first so early-Z rejects occluded glass underneath,
    // then draw any translucent tokens (entering/leaving above the solid stack) back-to-front.
    const list = pose.tokens.filter((t) => t.alpha > 0.004)
    list.sort((a, b) => {
      const aFade = a.alpha < 0.996
      const bFade = b.alpha < 0.996
      if (aFade !== bFade) return aFade ? 1 : -1
      return aFade ? a.y - b.y : b.y - a.y
    })

    const count = Math.min(list.length, MAX_JAR_TOKENS)
    const { core, deep, lit } = tokensObj.attrs
    const coreArr = core.array as Float32Array
    const deepArr = deep.array as Float32Array
    const litArr = lit.array as Float32Array
    const deepBase = G.light ? 0.35 : 0.12

    for (let i = 0; i < count; i++) {
      const t = list[i]!
      const yearRgb = oklabMixLinear(youngTuple, oldTuple, Math.pow(t.age, 0.75))
      const c = t.warm > 0.001 ? oklabMixLinear(yearRgb, warmTuple, t.warm) : yearRgb
      const deepScale = deepBase + (G.deepWarm - deepBase) * t.warm
      const i3 = i * 3
      coreArr[i3] = c[0]
      coreArr[i3 + 1] = c[1]
      coreArr[i3 + 2] = c[2]
      deepArr[i3] = c[0] * deepScale
      deepArr[i3 + 1] = c[1] * deepScale
      deepArr[i3 + 2] = c[2] * deepScale

      const holdBase = G.holdOld + (G.holdYoung - G.holdOld) * (1 - t.age)
      const i4 = i * 4
      litArr[i4] = (holdBase + (G.holdWarm - holdBase) * t.warm) * t.hold
      litArr[i4 + 1] = t.spill * G.spill
      litArr[i4 + 2] = t.alpha
      litArr[i4 + 3] = t.etched

      mat4.compose(
        pos.set(t.x, t.y, t.z),
        quat.setFromEuler(
          euler.set(t.tilt * Math.cos(t.turn), t.turn, t.tilt * Math.sin(t.turn), 'YXZ')
        ),
        one
      )
      tokensObj.mesh.setMatrixAt(i, mat4)
    }

    tokensObj.mesh.count = count
    tokensObj.mesh.instanceMatrix.needsUpdate = true
    core.needsUpdate = true
    deep.needsUpdate = true
    lit.needsUpdate = true

    const orbitCount = Math.min(pose.orbits.length, MAX_ORBITS)
    const goArr = orbitGo.array as Float32Array
    for (let i = 0; i < orbitCount; i++) {
      const o = pose.orbits[i]!
      goArr[i * 3] = o.go
      goArr[i * 3 + 1] = o.alpha
      goArr[i * 3 + 2] = o.isGoal ? 1 : 0
      orbits.setMatrixAt(i, mat4.makeTranslation(0, o.y, 0))
    }
    orbits.count = orbitCount
    orbits.instanceMatrix.needsUpdate = true
    orbitGo.needsUpdate = true

    wallU.uTop.value = pose.h
    back.scale.y = pose.h
    front.scale.y = pose.h

    ren.render(scene, cam)
    return canvas
  }

  return {
    kind: 'webgl',
    draw,
    setLook(look: ThemeId) {
      if (look !== currentLook) applyLook(look)
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', handleLost)
      canvas.removeEventListener('webglcontextrestored', handleRestored)
      tokensObj.mesh.geometry.dispose()
      tokensObj.mat.dispose()
      footObj.mesh.geometry.dispose()
      footObj.mat.dispose()
      tube.dispose()
      backMat.dispose()
      frontMat.dispose()
      orbitGeo.dispose()
      orbitMat.dispose()
      ren.dispose()
      ren.forceContextLoss()
    },
  }
}
