export const JAR_LOOP_DURATION_MS = 8000

export interface JarGifFrameSpec {
  timeMs: number
  delayMs: number
}

/**
 * Deterministic 93-frame GIF schedule summing to exactly 8,000 ms:
 * 1200 ms rest hold, 10 x 60 ms leave (1200..1800), 300 ms empty glass hold (1800..2100),
 * 80 x 60 ms glass token pour & settle (2100..6900), 1100 ms settled hold (6900..8000).
 */
export function jarGifSchedule(): JarGifFrameSpec[] {
  const out: JarGifFrameSpec[] = []
  out.push({ timeMs: 0, delayMs: 1200 })
  for (let i = 0; i < 10; i++) {
    out.push({ timeMs: 1200 + i * 60, delayMs: 60 })
  }
  out.push({ timeMs: 1800, delayMs: 300 })
  for (let i = 0; i < 80; i++) {
    out.push({ timeMs: 2100 + i * 60, delayMs: 60 })
  }
  out.push({ timeMs: 6900, delayMs: 1100 })
  return out
}
