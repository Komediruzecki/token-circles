/**
 * Separable 2D box blur over a single-channel Float32 buffer (`width x height`).
 * Hand-written in plain JS so Safari/WebKit renders identically without relying on `ctx.filter`.
 */
export function boxBlur2D(
  src: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  const r = Math.max(0, Math.round(radius))
  if (r === 0) return new Float32Array(src)
  const tmp = new Float32Array(width * height)
  const dst = new Float32Array(width * height)
  const win = r * 2 + 1

  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      let acc = 0
      for (let k = -r; k <= r; k++) {
        const sx = x + k < 0 ? 0 : x + k >= width ? width - 1 : x + k
        acc += src[row + sx]!
      }
      tmp[row + x] = acc / win
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let acc = 0
      for (let k = -r; k <= r; k++) {
        const sy = y + k < 0 ? 0 : y + k >= height ? height - 1 : y + k
        acc += tmp[sy * width + x]!
      }
      dst[y * width + x] = acc / win
    }
  }
  return dst
}
