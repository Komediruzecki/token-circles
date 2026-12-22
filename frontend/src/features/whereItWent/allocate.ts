/**
 * Largest-remainder (Hamilton) token allocation and 10x10 boustrophedon snake layout.
 * Guarantees integer counts sum exactly to `tokens` and neighbouring tokens stay contiguous.
 */
export function largestRemainder(values: readonly number[], tokens: number): number[] {
  if (tokens <= 0) return values.map(() => 0)
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0)
  if (total <= 0) return values.map(() => 0)
  const exact = values.map((v) => (Math.max(0, v) * tokens) / total)
  const counts = exact.map((x) => Math.floor(x + 1e-9))
  const rest = exact.map((x, i) => Math.round((x - counts[i]!) * 1e9))
  const left = tokens - counts.reduce((sum, n) => sum + n, 0)
  const order = values.map((_, i) => i).sort((a, b) => rest[b]! - rest[a]! || a - b)
  for (const i of order.slice(0, Math.max(0, left))) {
    counts[i] = (counts[i] ?? 0) + 1
  }
  return counts
}

/** Coordinates of token index `i` (0..99) in the 10x10 boustrophedon snake tray. */
export function snakeCell(i: number): { col: number; row: number } {
  const row = Math.floor(i / 10)
  return { row, col: row % 2 === 0 ? i % 10 : 9 - (i % 10) }
}
