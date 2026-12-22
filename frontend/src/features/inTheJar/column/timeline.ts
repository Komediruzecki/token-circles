export const JAR_LOOP_DURATION_MS = 8000

export interface JarGifFrameSpec {
  timeMs: number
  delayMs: number
}

/**
 * Deterministic 109-frame GIF schedule summing to exactly 8,000 ms:
 * 1200ms hold, 16x50ms clear sweep, 300ms empty glass, 90x50ms pour+settle+count, 1200ms hold.
 */
export function jarGifSchedule(): JarGifFrameSpec[] {
  const out: JarGifFrameSpec[] = []
  out.push({ timeMs: 0, delayMs: 1200 })
  for (let i = 0; i < 16; i++) {
    out.push({ timeMs: 1200 + i * 50, delayMs: 50 })
  }
  out.push({ timeMs: 2000, delayMs: 300 })
  for (let i = 0; i < 90; i++) {
    out.push({ timeMs: 2300 + i * 50, delayMs: 50 })
  }
  out.push({ timeMs: 6800, delayMs: 1200 })
  return out
}
