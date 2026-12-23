/**
 * Saves a file the app made (a backup, an export) through the browser's download.
 *
 * The address of the file is let go a minute after the click, not at once: the download starts
 * after the click returns, and Safari has lost a download whose address was already gone.
 * FileSaver.js waits 40 s for the same reason. The iPhone's way to the Home Screen depends on the
 * backup's file (components/InstallAppButton.tsx), and a lost file of recovery codes cannot be made
 * again, so every download goes through here (utils/__tests__/saveFile.test.ts holds them to it).
 */

/** How long a saved file's address stays after the click. */
export const SAVED_FILE_URL_KEPT_MS = 60_000

export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => {
    URL.revokeObjectURL(url)
  }, SAVED_FILE_URL_KEPT_MS)
}
