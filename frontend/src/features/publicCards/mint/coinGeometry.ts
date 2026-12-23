import { BufferAttribute, BufferGeometry } from 'three'

export type CoinLod = 96 | 64 | 28

/**
 * Build a struck metal coin geometry centered at the origin with face normal along local `+Y`,
 * radius `radius`, and thickness `thickness`.
 *
 * Profile includes:
 * - recessed flat field with subtle relief step
 * - crisp raised outer bevel rim on both faces
 * - milled reeded outer edge (subtle radial fluting + encoded rim flag)
 *
 * Vertex attributes:
 * - `position`, `normal`, `uv` (planar coin-face UV in [0..1]x[0..1] for normal/cavity/patina/icon maps)
 * - `aCoinFace` (`vec2`: x = +1 top face / -1 bottom face / 0 outer reeded edge, y = normalized radius rho in [0..1])
 */
export function buildMintCoinGeometry(
  radius: number,
  thickness: number,
  segments: CoinLod = 64
): BufferGeometry {
  const hh = thickness * 0.5
  const fieldY = hh * 0.77
  // Clean circular precision lathe silhouette (no coarse gear-tooth polygons); crisp 72-groove
  // milled reeding normals, cavities, and bare-metal flute peaks are computed analytically in shader.
  const reedFreq = 72
  const reedAmp = 0

  // Profile rings from top center -> top rim -> outer edge -> bottom rim -> bottom center
  // Each band is emitted with crisp split-edge normals where the struck bevel turns sharply
  interface RingSpec {
    r: number
    y: number
    faceSign: number // +1 top, -1 bottom, 0 rim edge
    reeded?: boolean
  }

  const bands: Array<readonly [RingSpec, RingSpec]> = [
    // Top flat field
    [
      { r: 0, y: fieldY, faceSign: 1 },
      { r: radius * 0.805, y: fieldY, faceSign: 1 },
    ],
    // Top inner bevel wall rising to rim
    [
      { r: radius * 0.805, y: fieldY, faceSign: 1 },
      { r: radius * 0.845, y: hh, faceSign: 1 },
    ],
    // Top raised rim plateau
    [
      { r: radius * 0.845, y: hh, faceSign: 1 },
      { r: radius * 0.952, y: hh, faceSign: 1 },
    ],
    // Top outer chamfer bevel
    [
      { r: radius * 0.952, y: hh, faceSign: 0 },
      { r: radius, y: hh * 0.72, faceSign: 0, reeded: true },
    ],
    // Outer reeded edge wall
    [
      { r: radius, y: hh * 0.72, faceSign: 0, reeded: true },
      { r: radius, y: -hh * 0.72, faceSign: 0, reeded: true },
    ],
    // Bottom outer chamfer bevel
    [
      { r: radius, y: -hh * 0.72, faceSign: 0, reeded: true },
      { r: radius * 0.952, y: -hh, faceSign: 0 },
    ],
    // Bottom raised rim plateau
    [
      { r: radius * 0.952, y: -hh, faceSign: -1 },
      { r: radius * 0.845, y: -hh, faceSign: -1 },
    ],
    // Bottom inner bevel wall
    [
      { r: radius * 0.845, y: -hh, faceSign: -1 },
      { r: radius * 0.805, y: -fieldY, faceSign: -1 },
    ],
    // Bottom flat field
    [
      { r: radius * 0.805, y: -fieldY, faceSign: -1 },
      { r: 0, y: -fieldY, faceSign: -1 },
    ],
  ]

  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const coinFace: number[] = []
  const indices: number[] = []

  const inv2R = 1 / (2 * radius)
  const invR = 1 / radius

  for (const [a, b] of bands) {
    // Compute band slope normal in (r, y) plane
    const dr = b.r - a.r
    const dy = b.y - a.y
    const len = Math.hypot(dr, dy) || 1
    // Outward normal for clockwise traversal from top center around +r down to bottom center:
    // tangent along profile is (dr, dy), outward normal is (-dy, dr)
    const nrBase = -dy / len
    const nyBase = dr / len

    const baseVert = positions.length / 3
    const rowStride = segments + 1

    for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
      const spec = ringIdx === 0 ? a : b
      for (let s = 0; s <= segments; s++) {
        const frac = s / segments
        const theta = frac * Math.PI * 2
        const cosT = Math.cos(theta)
        const sinT = Math.sin(theta)

        const rEff = spec.reeded ? spec.r + reedAmp * Math.sin(theta * reedFreq) : spec.r
        const x = rEff * cosT
        const z = rEff * sinT
        const y = spec.y

        positions.push(x, y, z)

        // Slight tangential normal modulation on reeded edge so light glints off every groove
        let nx = nrBase * cosT
        let nz = nrBase * sinT
        let ny = nyBase
        if (spec.reeded) {
          const slope = 0.24 * Math.cos(theta * reedFreq)
          nx += -sinT * slope
          nz += cosT * slope
          const nLen = Math.hypot(nx, ny, nz) || 1
          nx /= nLen
          ny /= nLen
          nz /= nLen
        }
        normals.push(nx, ny, nz)

        // Planar face UV so maps & struck icons have zero distortion on top/bottom faces
        // On top face (+Y), x right -> u+, z toward viewer (+Z) -> v+ (matching Canvas2D y-down!)
        const u = spec.faceSign < 0 ? 0.5 - x * inv2R : 0.5 + x * inv2R
        const v = 0.5 + z * inv2R
        uvs.push(u, v)

        const rho = Math.min(1, spec.r * invR)
        coinFace.push(spec.faceSign, rho)
      }
    }

    for (let s = 0; s < segments; s++) {
      const i0 = baseVert + s
      const i1 = baseVert + s + 1
      const i2 = baseVert + rowStride + s
      const i3 = baseVert + rowStride + s + 1
      // Counter-clockwise winding viewed from outside
      indices.push(i0, i1, i2)
      indices.push(i1, i3, i2)
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geo.setAttribute('aCoinFace', new BufferAttribute(new Float32Array(coinFace), 2))
  geo.setIndex(indices)
  geo.computeBoundingSphere()
  return geo
}
