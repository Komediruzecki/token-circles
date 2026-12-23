/**
 * The page's ground under a look, as one full-screen WebGL2 pass. Each look is a place with one
 * light: Dusk is the sky after sunset over a low, wide horizon; Patina is a struck copper coin raked
 * by light from the top right; Patina light is the same coin's plate mark on warm paper; Dark (night)
 * is an eclipse at the top right. Colours are mixed in OKLab, light falls off like light does, and a
 * triangular dither keeps the dark steps from banding.
 */

/** An sRGB hex colour as a GLSL OKLab literal, worked out once here rather than per pixel. */
function lab(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const lin = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const [r, g, b] = lin as [number, number, number]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return `vec3(${L.toFixed(5)}, ${A.toFixed(5)}, ${B.toFixed(5)})`
}

export const GROUND_VERTEX = /* glsl */ `#version 300 es
void main() {
  // One triangle that covers the screen, no buffers.
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`

export const GROUND_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform vec2 uRes;      // canvas size in device pixels
uniform float uDpr;     // device pixels per CSS pixel on the canvas
uniform int uLook;      // 0 night, 1 dusk, 2 patina, 3 patina light
uniform float uLight;   // first light, 0 to 1
uniform float uScroll;  // 0 to 1 down the page
uniform vec2 uPointer;  // -1 to 1, eased
uniform vec3 uFocus;    // a dialog's centre (0 to 1, y down) and how much the light narrows to it
uniform vec4 uLine;     // the month line in CSS px: its start x, its ends' y, its end x, today's x
uniform float uBand;    // how far above the line the open stage reaches, CSS px
uniform float uStageOn; // 1 on a page with a month line: the place is composed on it
uniform float uStageBlend; // how much of the stage composition shows: 0 off it, 1 on it

out vec4 outColor;

// ---- colour ---------------------------------------------------------------------------------
vec3 toSrgb(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 fromOklab(vec3 c) {
  vec3 lms = vec3(
    c.x + 0.3963377774 * c.y + 0.2158037573 * c.z,
    c.x - 0.1055613458 * c.y - 0.0638541728 * c.z,
    c.x - 0.0894841775 * c.y - 1.2914855480 * c.z);
  lms = lms * lms * lms;
  return vec3(
    4.0767416621 * lms.x - 3.3077115913 * lms.y + 0.2309699292 * lms.z,
    -1.2684380046 * lms.x + 2.6097574011 * lms.y - 0.3413193965 * lms.z,
    -0.0041960863 * lms.x - 0.7034186147 * lms.y + 1.7076147010 * lms.z);
}
// A ramp of OKLab stops at even steps, read at t in 0..1.
vec3 ramp5(vec3 a, vec3 b, vec3 c, vec3 d, vec3 e, float t) {
  t = clamp(t, 0.0, 1.0) * 4.0;
  vec3 r = mix(a, b, clamp(t, 0.0, 1.0));
  r = mix(r, c, clamp(t - 1.0, 0.0, 1.0));
  r = mix(r, d, clamp(t - 2.0, 0.0, 1.0));
  return mix(r, e, clamp(t - 3.0, 0.0, 1.0));
}

// ---- noise ----------------------------------------------------------------------------------
uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float hash(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)) + 65536);
  return float(pcg(q.x + pcg(q.y))) * (1.0 / 4294967295.0);
}
vec2 grad(vec2 i) {
  float a = hash(i) * 6.2831853;
  return vec2(cos(a), sin(a));
}
float gnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(grad(i), f), b = dot(grad(i + vec2(1, 0)), f - vec2(1, 0));
  float c = dot(grad(i + vec2(0, 1)), f - vec2(0, 1)), d = dot(grad(i + vec2(1, 1)), f - vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.4142;
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) { s += a * gnoise(p); p = r * p * 2.03 + 11.7; a *= 0.5; }
  return s;
}

// ---- the stage: the month line, where the place meets the page --------------------------------
float cssH() { return uRes.y / uDpr; }
// Where a bright line may stand: the open band above the month line, never left of its start.
// Off the stage (and on pages without one) bright lines are not drawn at all: nothing bright ever
// passes behind text.
bool ST = false;       // set by main(): this evaluation composes on the stage
float cssW() { return uRes.x / uDpr; }
// Off the stage a bright line may stand only where no text stands: the right gutter on a wide
// screen, the top bar's right end on a phone.
float offStage(vec2 p) {
  vec2 q = p * cssH();
  float W = cssW();
  if (W >= 1100.0) return smoothstep(W - 112.0, W - 96.0, q.x);
  if (W < 600.0) return (1.0 - smoothstep(40.0, 52.0, q.y)) * smoothstep(W * 0.55, W * 0.62, q.x);
  return 0.0;
}
// The same gutter for broad light, which has no line to keep off the text: it grows over 250 px,
// so the metal has no seam where the page's column ends.
float gutter(vec2 p) {
  float W = cssW();
  return W >= 1100.0 ? smoothstep(W - 310.0, W - 60.0, p.x * cssH()) : offStage(p);
}
// On the stage, bright lines stand in the open band above the month line, never left of its
// start, and keep clear of the month's coin.
float stageMask(vec2 p) {
  if (!ST) return offStage(p);
  vec2 q = p * cssH();
  float top = uLine.y - uBand;
  float bottom = uLine.y + 10.0;
  float my = smoothstep(top, top + 26.0, q.y) * (1.0 - smoothstep(bottom - 8.0, bottom + 6.0, q.y));
  float mx = smoothstep(uLine.x - 4.0, uLine.x + 30.0, q.x);
  float coin = smoothstep(24.0, 42.0, length(q - vec2(uLine.w, uLine.y - 19.0)));
  return my * mx * coin;
}

// ---- places ---------------------------------------------------------------------------------
// Each returns OKLab; p is in view units (the viewport's height is 1, y runs down).

// Dark: an eclipse. A huge dark disc at the top right, a thin blue-white rim, its corona falling off.
vec3 night(vec2 p, float aspect, float px, float L) {
  float big = clamp(aspect, 0.55, 1.0);
  float a = 0.52 * big;
  vec2 C = vec2(aspect + a, -a) + uPointer * vec2(0.006, 0.004) + vec2(0.0, -0.05 * uScroll);
  // Off the stage the eclipse keeps to the corner: its edge stays right of the content's text
  // (x 1350 at 1440: W - 0.1 of the height) and above the title on a phone.
  float R = length(vec2(a + 0.1 * big, a));
  float faceAt = 2.36;
  if (ST) {
    // The disc stands up and to the right of today; its rim meets the month line there.
    float H = cssH();
    float Rp = max(420.0, 0.40 * aspect * H);
    vec2 dir = normalize(vec2(0.62, -0.78));
    C = (vec2(uLine.w + 40.0, uLine.y) + dir * Rp) / H + uPointer * vec2(0.004, 0.003);
    R = Rp / H;
    faceAt = atan(-dir.y, -dir.x);
    big = Rp / H / 0.75;
  }
  vec2 d = p - C;
  float r = length(d);
  float e = r - R;                                   // distance outside the rim
  float th = atan(d.y, d.x);
  // The rim is brightest where it faces the page: down and to the left.
  float face = max(cos(th - faceAt - uPointer.x * 0.06), 0.0);
  float bead = pow(face, 18.0);
  float eo = max(e, 0.0);
  // Streamers: the corona is not a smooth halo.
  float ray = 0.70 + 0.22 * gnoise(vec2(th * 11.0, 2.3)) + 0.12 * gnoise(vec2(th * 37.0, 8.1 + eo * 3.0));
  float inner = ST ? 1.0 : 0.3 + 0.7 * offStage(p);
  float corona = L * (0.46 * inner * exp(-eo / (0.018 * big)) * (0.45 + 0.55 * face)
                    + 0.26 * exp(-eo / (0.10 * big)) * ray * (0.35 + 0.65 * face)
                    + 0.12 * exp(-eo / (0.48 * big)) * (0.4 + 0.6 * face));
  float rim = L * exp(-abs(e - 0.4 * px) / (0.55 * px)) * (0.18 + 0.55 * face + 1.2 * bead) * stageMask(p);
  float sky = 0.055 + 0.035 * p.y;
  float t = clamp(sky + corona, 0.0, 1.0);
  vec3 col = ramp5(${lab('#04060f')}, ${lab('#0a1230')}, ${lab('#1a3373')}, ${lab('#6b95e0')}, ${lab('#e8f0ff')}, t);
  // The disc's own face: darker than the sky; a breath of light at its limb.
  float inside = smoothstep(0.6 * px, -0.6 * px, e);
  vec3 face0 = mix(${lab('#020308')}, ${lab('#0b1230')}, exp(min(e, 0.0) / (0.012 * big)) * 0.7 * L * (0.4 + 0.6 * face));
  col = mix(col, face0, inside);
  col = mix(col, ${lab('#f6f9ff')}, clamp(rim, 0.0, 1.0));
  return col;
}

// Dusk: the sky after sunset, night overhead, a few stars, the last light on a low wide horizon.
vec3 dusk(vec2 p, float aspect, float px, float L) {
  float wide = max(aspect, 1.0);
  // Off the stage the horizon lies on the screen's bottom edge: its light is a low band under
  // the page, not behind text that scrolls past.
  float yH = 1.0 - 0.012 * uScroll;
  float R = 2.6 * wide;
  vec2 C = vec2(aspect * 0.60 + uPointer.x * 0.012 * wide, yH + R);
  vec2 d = p - C;
  float h = length(d) - R;                           // height above the horizon
  float ang = atan(d.x, -d.y);
  float s = (ang - 0.11 - uPointer.x * 0.01) * R;    // along the horizon from where the sun went
  float soft = 0.6 * px;
  if (ST) {
    // The month line is the horizon: a circle through its ends and its crown (9 px above them).
    float H = cssH();
    float c = 0.5 * (uLine.z - uLine.x);
    float Rp = (c * c + 81.0) / 18.0;
    vec2 Cp = vec2(0.5 * (uLine.x + uLine.z), uLine.y - 9.0 + Rp);
    d = p - Cp / H;
    h = length(d) - Rp / H;
    s = p.x - (uLine.w / H + uPointer.x * 0.006);
    // The page's own line is the bright edge; the ground's edge stays soft under it.
    soft = 3.0 * px;
  }
  float hp = max(h, 0.0);
  float near = 1.0 / (1.0 + pow(s / (0.40 * wide), 2.0));
  float broad = 1.0 / (1.0 + pow(s / (1.30 * wide), 2.0));
  float glow = L * (0.7 * exp(-hp / 0.03) * near + 0.16 * exp(-hp / 0.12) * broad);
  if (ST) {
    // The sunset grows over a third of the page's width from where the line starts (260 px on a
    // phone), and the violet over it spans the page: the sky has no edge beside the month's name.
    float x = p.x * cssH();
    float warm = 0.62 * exp(-hp / 0.070) * near;
    float violet = 0.36 * exp(-hp / 0.26) * broad + 0.14 * exp(-hp / 0.80);
    warm *= smoothstep(uLine.x - 30.0, uLine.x - 30.0 + max(0.36 * cssW(), 260.0), x);
    violet *= mix(0.45, 1.0, smoothstep(0.0, uLine.x + 0.45 * cssW(), x));
    glow = L * (warm + violet);
  }
  float base = 0.10 * exp(-hp / 0.55);
  float t = clamp(base + glow, 0.0, 1.0);
  vec3 sky = ramp5(${lab('#080b26')}, ${lab('#1b1b4c')}, ${lab('#4a2c68')}, ${lab('#bd5e74')}, ${lab('#ffbf86')}, t);
  // Stars, high up only, fixed in the sky.
  vec2 sp = (p + vec2(0.0, 0.03 * uScroll)) * uRes.y / uDpr / 46.0;
  vec2 cell = floor(sp);
  float hs = hash(cell * 1.31 + 7.0);
  if (hs > 0.86) {
    vec2 at = cell + 0.2 + 0.6 * vec2(hash(cell + 3.1), hash(cell + 9.7));
    float dd = length(sp - at) * 46.0;               // CSS px from the star
    float size = 0.55 + 0.9 * hash(cell + 5.3);
    float b = exp(-dd * dd / (size * size)) * pow(hash(cell + 1.9), 2.0);
    float high = ST ? smoothstep(0.004, 0.05, h) : smoothstep(0.46, 0.06, p.y);
    sky = mix(sky, ${lab('#fff4e8')}, clamp(b * high * (0.25 + 0.75 * L) * (1.0 - 1.4 * t), 0.0, 1.0));
  }
  // The land below the horizon: dark, a little warmth along its edge near the sun.
  float under = smoothstep(-soft, soft, -h);
  vec3 land = mix(${lab('#07081a')}, ${lab('#3a2338')}, L * near * exp(min(h, 0.0) / 0.018) * 0.9);
  vec3 col = mix(sky, land, under);
  float limb = L * exp(-abs(h) / (1.2 * px)) * near * 0.85 * stageMask(p) * (ST ? 0.0 : 1.0);
  col = mix(col, ${lab('#ffd6a8')}, clamp(limb, 0.0, 1.0));
  return col;
}

// The coin under Patina and Patina light: its centre off the top right, its rim crossing the corner.
struct Coin { float r; float R; float u; vec2 rad; float lit; float edge; };
Coin coin(vec2 p, float aspect) {
  float big = clamp(aspect, 0.55, 1.05);
  float a = 0.60 * big;
  vec2 C = vec2(aspect + a, -a) + uPointer * vec2(0.004, 0.003) + vec2(0.0, -0.04 * uScroll);
  Coin c;
  c.R = length(vec2(a + 0.70 * big, a));
  if (ST) {
    // The coin stands up and to the right of today; its rim meets the month line there.
    float H = cssH();
    float Rp = max(520.0, 0.50 * aspect * H);
    vec2 dir = normalize(vec2(0.60, -0.80));
    C = (vec2(uLine.w + 40.0, uLine.y + 2.0) + dir * Rp) / H + uPointer * vec2(0.003, 0.002);
    c.R = Rp / H;
  }
  vec2 d = p - C;
  c.r = length(d);
  c.rad = d / max(c.r, 1e-4);
  c.edge = c.r - c.R;
  c.u = 0.0;
  // How much light reaches here: it stands off the top right corner and falls off with distance.
  vec2 lp = vec2(aspect + 0.10, -0.14) + uPointer * vec2(0.02, 0.015);
  float ld = length((p - lp) / vec2(max(aspect, 1.0), 1.0));
  c.lit = 1.0 / (1.0 + pow(ld / 0.60, 2.0));
  return c;
}

// Raking light from the top right, low over the metal (y runs down on the page).
const vec3 RAKE = normalize(vec3(0.70, -0.56, 0.44));

vec3 patina(vec2 p, float aspect, float px, float L) {
  Coin c = coin(p, aspect);
  float rw = 30.0 * px;                              // the rim's width
  float inner = c.R - rw;
  float th = atan(c.rad.y, c.rad.x);
  float cssR = c.r / px;
  float n1 = fbm(p * 2.6);
  // Feathered regions (1.5 px): no stepped edges along the circles.
  float aa = 1.5 * px;
  float field = 1.0 - smoothstep(inner - aa, inner + aa, c.r);
  float outside = smoothstep(c.R - aa, c.R + aa, c.r);
  float inRim = max(0.0, 1.0 - field - outside);
  float sm = stageMask(p);
  float lit = L * c.lit;
  // Turning marks: rings round the centre, their spacing uneven, a function of radius only.
  float g = 0.55 * gnoise(vec2(cssR / 2.3, 0.37)) + 0.30 * gnoise(vec2(cssR / 7.0, 5.1)) + 0.15 * gnoise(vec2(cssR / 31.0, 9.3));
  // The turned field lights in a band along the radius that points at the light.
  vec3 H = normalize(RAKE + vec3(0.0, 0.0, 1.0));
  vec2 T = vec2(-c.rad.y, c.rad.x);
  float ht = dot(H.xy, T);
  float band = exp(-ht * ht / 0.010) + 0.35 * exp(-ht * ht / 0.06);
  float tField = 0.045 + lit * (0.10 + 0.52 * band * (0.72 + 0.45 * g)) * (0.92 + 0.16 * n1);
  // The rim: a rounded band, up on the side toward the centre, down on the outer side.
  float u = clamp((c.r - inner) / rw, 0.0, 1.0);
  float slope = cos(3.14159 * u) * 1.6;
  vec3 n = normalize(vec3(-c.rad * slope, 1.0));
  float diff = max(dot(n, RAKE), 0.0);
  float spec = pow(max(dot(n, H), 0.0), 40.0);
  float tRim = 0.05 + lit * (0.30 * diff + 0.75 * spec) * (0.85 + 0.3 * band);
  // Off the stage the rim is metal in shade, never a bright line.
  float open = ST ? sm : gutter(p);
  tRim = mix(0.05 + lit * 0.09, tRim, open);
  // Outside the coin: the dark struck plate, barely touched by the light.
  float tOut = 0.035 + lit * 0.10 * (0.9 + 0.2 * n1);
  // Behind text the metal's shade is whole and its lit marks are held back: a soft knee, never a
  // flat cut.
  if (!ST) {
    float knee = mix(0.22, 0.50, open);
    float room = mix(0.20, 0.35, open);
    if (tField > knee) tField = knee + room * (1.0 - exp((knee - tField) / room));
  }
  float t = field * tField + inRim * tRim + outside * tOut;
  // The field's foot sits in a little shadow where it meets the rim; a shadow falls beyond the rim.
  t *= mix(1.0, 0.5, field * exp(-(inner - c.r) / (6.0 * px)));
  t *= mix(1.0, 0.62, outside * exp(-max(c.r - c.R, 0.0) / (90.0 * px)));
  vec3 col = ramp5(${lab('#0b0908')}, ${lab('#24160e')}, ${lab('#64351e')}, ${lab('#b86f40')}, ${lab('#fcd2a8')}, t);
  // Verdigris settles in the recesses: the rim's foot and an engraved groove, broken by wear.
  float groove = exp(-pow((c.r - (inner - 58.0 * px)) / (1.6 * px), 2.0));
  float foot = field * exp(-(inner - c.r) / (3.0 * px));
  float worn = smoothstep(-0.2, 0.3, n1 + 0.45 * gnoise(vec2(th * c.R / px / 60.0, 1.7)));
  float verd = clamp((groove * 0.95 + foot * 0.7) * worn, 0.0, 1.0) * (ST ? sm : open * open * open);
  vec3 green = mix(${lab('#14342c')}, ${lab('#4a9c83')}, clamp(0.2 + 1.4 * lit, 0.0, 1.0));
  col = mix(col, green, verd * (0.3 + 0.6 * L));
  return col;
}

vec3 paper(vec2 p, float aspect, float px, float L) {
  Coin c = coin(p, aspect);
  // The plate's fine lines keep to the page's gutter. Beside the month's coin only a piece of each
  // fitted, and it read as a scratch.
  float sm = ST ? 0.0 : stageMask(p);
  vec2 q = p / px;                                   // CSS pixels
  // Paper: long soft fibres and a little tooth.
  float fib = gnoise(vec2(q.x * 0.03, q.y * 0.10)) * 0.6 + gnoise(q * 0.23) * 0.4;
  float day = L * c.lit;
  float t = 0.50 + 0.34 * day + 0.010 * fib;
  vec3 col = ramp5(${lab('#cdbfa8')}, ${lab('#e4d9c7')}, ${lab('#f0e9dd')}, ${lab('#f8f3ea')}, ${lab('#fffaf1')}, t);
  // Inside the plate mark the paper keeps a faint warm plate tone.
  float inPlate = smoothstep(18.0 * px, -18.0 * px, c.edge);
  col = mix(col, ${lab('#e9cfae')}, inPlate * (0.10 + 0.10 * day) * L);
  // The plate's edge pressed into the paper: lit on the side toward the light, shaded beyond.
  float e = c.edge / px;
  float lip = exp(-pow((e + 1.2) / 1.1, 2.0));
  float shade = exp(-pow((e - 1.6) / 1.8, 2.0));
  col = mix(col, ${lab('#fffdf8')}, lip * 0.85 * L * sm);
  col = mix(col, ${lab('#a9927a')}, shade * 0.38 * L * sm);
  // A beaded border printed in sepia, like the coin's own: fine dots on a ring inside the edge.
  float ringR = c.R - 30.0 * px;
  float th = atan(c.rad.y, c.rad.x);
  float step_ = 7.0 * px / ringR;                    // one bead every 7 CSS px
  float k = th / step_;
  float along = (fract(k) - 0.5) * 7.0;
  float across = (c.r - ringR) / px;
  float bead = smoothstep(1.55, 0.85, length(vec2(along, across)));
  col = mix(col, ${lab('#9b6c49')}, bead * 0.55 * L * sm);
  float line = exp(-pow((c.r - (ringR - 6.0 * px)) / (0.55 * px), 2.0));
  col = mix(col, ${lab('#9b6c49')}, line * 0.40 * L * sm);
  return col;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  float aspect = uRes.x / uRes.y;
  vec2 uv = vec2(frag.x / uRes.x, 1.0 - frag.y / uRes.y);
  vec2 p = vec2(uv.x * aspect, uv.y);
  float px = 1.0 / uRes.y * uDpr;                     // one CSS pixel in view units
  float L = clamp(uLight, 0.0, 1.0);
  vec3 lab;
  vec3 onStage = vec3(0.0);
  vec3 offIt = vec3(0.0);
  float blend = uStageOn > 0.5 ? clamp(uStageBlend, 0.0, 1.0) : 0.0;
  if (blend > 0.001) {
    ST = true;
    if (uLook == 1) onStage = dusk(p, aspect, px, L);
    else if (uLook == 2) onStage = patina(p, aspect, px, L);
    else if (uLook == 3) onStage = paper(p, aspect, px, L);
    else onStage = night(p, aspect, px, L);
  }
  if (blend < 0.999) {
    ST = false;
    if (uLook == 1) offIt = dusk(p, aspect, px, L);
    else if (uLook == 2) offIt = patina(p, aspect, px, L);
    else if (uLook == 3) offIt = paper(p, aspect, px, L);
    else offIt = night(p, aspect, px, L);
  }
  lab = blend >= 0.999 ? onStage : blend <= 0.001 ? offIt : mix(offIt, onStage, blend);
  // A dialog: the light narrows toward it.
  if (uFocus.z > 0.0) {
    vec2 f = vec2(uFocus.x * aspect, uFocus.y);
    float k = exp(-dot(p - f, p - f) / 0.22);
    lab.x *= mix(1.0, 0.72 + 0.28 * k, uFocus.z * (uLook == 3 ? 0.35 : 1.0));
  }
  vec3 c = toSrgb(fromOklab(lab));
  // Triangular dither, one step of 8 bits: no bands in the dark.
  float n = hash(frag) + hash(frag + 91.7) - 1.0;
  outColor = vec4(c + n / 255.0, 1.0);
}
`
