export const JAR_LOOP_DURATION_MS = 8000

export interface JarGifFrameSpec {
  timeMs: number
  delayMs: number
}

/**
 * Deterministic 109-frame GIF schedule summing to exactly 8,000 ms:
 * 1200ms hold, 18x50ms physics rewind (1200..2100), 300ms empty glass (2100..2400),
 * 88x50ms physics pour + Euler's-disk spin-down (2400..6800), 1200ms hold.
 */
export function jarGifSchedule(): JarGifFrameSpec[] {
  const out: JarGifFrameSpec[] = []
  out.push({ timeMs: 0, delayMs: 1200 })
  for (let i = 0; i < 18; i++) {
    out.push({ timeMs: 1200 + i * 50, delayMs: 50 })
  }
  out.push({ timeMs: 2100, delayMs: 300 })
  for (let i = 0; i < 88; i++) {
    out.push({ timeMs: 2400 + i * 50, delayMs: 50 })
  }
  out.push({ timeMs: 6800, delayMs: 1200 })
  return out
}
