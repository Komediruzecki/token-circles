/**
 * Save or share a generated Blob (PNG, GIF, MP4, WebM) without pulling badge artwork into callers.
 */
import { saveFile } from '../utils/saveFile'

export { saveFile }

/** A generated file sent to the platform's share sheet where supported, else saved as a download. */
export async function shareOrSave(
  blob: Blob,
  name: string,
  words: { title: string; text: string }
): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], name, { type: blob.type || 'image/png' })
  const nav = window.navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    await nav.share({ files: [file], title: words.title, text: words.text })
    return 'shared'
  }
  saveFile(blob, name)
  return 'downloaded'
}
