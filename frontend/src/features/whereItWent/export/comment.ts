import { buildRedditComment } from '../copy'
import type { CardInput, CardLayoutModel } from '../model'

/**
 * Copy the Reddit/social source & tool comment to clipboard with legacy textarea fallback.
 */
export async function copyRedditComment(
  input: CardInput,
  layout: CardLayoutModel,
  isExample = false
): Promise<boolean> {
  const text = buildRedditComment(input, layout, isExample)
  try {
    await window.navigator.clipboard.writeText(text)
    return true
  } catch {
    // Fall through to legacy selection copy for Safari / non-secure local LAN contexts.
  }

  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length)
    // eslint-disable-next-line @typescript-eslint/no-deprecated, sonarjs/deprecation -- legacy fallback when Clipboard API is unavailable on HTTP LAN / iOS Safari.
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}
