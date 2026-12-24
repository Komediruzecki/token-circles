/** How long the page may take to go before it counts as staying. */
const STILL_HERE_MS = 10_000

/**
 * Loads the page again, once the data under it has been replaced. The old page can be used until
 * the new one is there, which takes seconds on a slow line, so this settles only if the page is
 * still here long after: the question that holds the page (confirmStore.ts `holds`) awaits it, and
 * nothing is entered into data that is gone.
 */
export function reloadPage(): Promise<void> {
  window.location.reload()
  return new Promise((resolve) => setTimeout(resolve, STILL_HERE_MS))
}
