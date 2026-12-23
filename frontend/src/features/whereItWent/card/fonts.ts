/**
 * Warm up the self-hosted Jost and IBM Plex Sans faces before painting or exporting the canvas.
 * Passing exact card text forces Latin Extended subsets (e.g. č ć ž š đ, € £ ¥) to load too.
 */
export async function ensureCardFonts(sampleText: string): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return
  const text = sampleText || 'Where my €4,600 went 0123456789'
  try {
    await Promise.all([
      document.fonts.load('600 60px Jost', text),
      document.fonts.load('400 24px "IBM Plex Sans"', text),
      document.fonts.load('500 38px "IBM Plex Sans"', text),
      document.fonts.load('600 38px "IBM Plex Sans"', text),
    ])
    await document.fonts.ready
  } catch {
    // Non-browser or mocked font set: continue with fallback sans.
  }
}
