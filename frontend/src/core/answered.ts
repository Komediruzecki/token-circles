/**
 * answered — a resource's answer, read without suspending.
 *
 * Reading `resource()`, or `resource.latest` before its first answer, hands the wait to the nearest
 * Suspense: on a page that is the page host's, so the whole page shows "Loading..." until that one
 * read answers. The Dashboard's tag list and heatmap were read that way, and a tag read that never
 * answered kept the Dashboard on "Loading..." for good. A card that reads through this draws at
 * once with its own loading state instead, and its own failure when the read fails.
 */
import type { Resource } from 'solid-js'

/** The resource's answer: undefined until its first, and after a failure. Never suspends. */
export function answered<T>(resource: Resource<T>): T | undefined {
  const state = resource.state
  return state === 'ready' || state === 'refreshing' ? resource.latest : undefined
}

/**
 * Whether any of `resources` is still on its first read. A page whose cards come in together
 * keeps its skeleton until none is, under a header that is up at once.
 */
export function firstReadOut(...resources: Resource<unknown>[]): boolean {
  return resources.some(({ state }) => state === 'unresolved' || state === 'pending')
}
