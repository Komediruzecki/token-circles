/**
 * Share a print or a badge as an image: the share sheet where the platform takes files, a download
 * otherwise. A share sheet closed without sharing is no failure, so it says nothing.
 */
import { createSignal } from 'solid-js'
import { shareBadge } from '../../core/achievements/shareCard'
import { PRINT_SAVED, SHARE_FAILED } from '../../core/prints/copy'
import { sharePrint } from '../../core/prints/share'
import { addToast } from '../../core/toastStore'
import type { AchievementId } from '../../core/achievements/definitions'
import type { PrintView } from '../../core/prints/shelf'

export function createShare() {
  const [sharing, setSharing] = createSignal(false)
  const run = async (
    work: () => Promise<string>,
    channel: string,
    saved: string,
    failed: string
  ): Promise<void> => {
    if (sharing()) return
    setSharing(true)
    try {
      if ((await work()) === 'downloaded') addToast(saved, 'success', { channel })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        addToast(failed, 'error', { channel })
      }
    } finally {
      setSharing(false)
    }
  }
  return {
    sharing,
    sharePrint: (print: PrintView, first: boolean) =>
      run(() => sharePrint(print, first), 'prints', PRINT_SAVED, SHARE_FAILED),
    shareBadge: (id: AchievementId) =>
      run(
        () => shareBadge(id),
        'achievements',
        'Share card saved as a PNG.',
        'Could not build the share card.'
      ),
  }
}
