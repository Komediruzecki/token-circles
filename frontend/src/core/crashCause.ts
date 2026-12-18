/**
 * Why a part of the app did not load, so the crash screen can say so in words that fit.
 *
 * A chunk or stylesheet that fails to load raises the same error offline as after a deploy that
 * removed it, and the crash screen used to read every one as the second: "A new version came
 * out". On an iPhone offline that sent the person after an update that did not exist, past
 * buttons that cleared data. Two things tell them apart:
 *
 *   the browser    `navigator.onLine` false is offline, with no request needed.
 *   the file       asked for again, past every cache (HEAD, `no-store`): no answer at all is a
 *                  connection that does not reach Token Circles; a 404, or the HTML page some
 *                  hosts send for a missing file, is a file the current build no longer has; the
 *                  file itself is a hiccup that a reload clears.
 *
 * A failure that names no file asks the origin instead: an answer means the chunk is gone.
 */
import { isChunkLoadError } from './bootRecovery'

export type CrashCause =
  /** Not a chunk at all: a bug on this screen. */
  | 'broken'
  /** A chunk failed and the browser is offline. */
  | 'offline'
  /** A chunk failed, the browser says online, and Token Circles does not answer. */
  | 'unreachable'
  /** A chunk failed because the file is gone: a new version replaced it. */
  | 'update'
  /** A chunk failed though its file is there: a reload fetches it. */
  | 'hiccup'

/** How long the file gets to answer before the connection counts as not reaching it. */
export const CAUSE_PROBE_TIMEOUT_MS = 3_000

/**
 * The path of the app asset a chunk failure names, as `/assets/<file>`: Vite's message and the
 * browsers' all carry its address, absolute or relative.
 */
export function failedAssetUrl(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const at = message.indexOf('/assets/')
  if (at === -1) return null
  const rest = message.slice(at)
  const end = rest.search(/[\s'"`)]/)
  const path = end === -1 ? rest : rest.slice(0, end)
  return /\.(?:m?js|css)$/.test(path) ? path : null
}

export interface CauseSeams {
  online?: () => boolean
  /** A HEAD past the HTTP cache; rejects when nothing answers. */
  head?: (url: string) => Promise<Response>
}

function defaultHead(url: string): Promise<Response> {
  return window.fetch(url, { method: 'HEAD', cache: 'no-store' })
}

let seams: CauseSeams = {}

/** Tests only: stand-ins for the browser's flag and the request. */
export function __setCrashCauseSeamsForTest(next: CauseSeams): void {
  seams = next
}

/** The cause the screen can tell before any request: what to say while `crashCause` asks. */
export function immediateCause(error: unknown): CrashCause | null {
  if (!isChunkLoadError(error)) return 'broken'
  const online = seams.online ?? (() => window.navigator.onLine)
  return online() ? null : 'offline'
}

/** Why `error` happened. Resolves within CAUSE_PROBE_TIMEOUT_MS. */
export async function crashCause(error: unknown): Promise<CrashCause> {
  const known = immediateCause(error)
  if (known !== null) return known
  const url = failedAssetUrl(error)
  const head = seams.head ?? defaultHead
  let response: Response | null
  try {
    response = await new Promise<Response | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        resolve(null)
      }, CAUSE_PROBE_TIMEOUT_MS)
      head(url ?? '/').then(
        (answer) => {
          clearTimeout(timer)
          resolve(answer)
        },
        (failure: unknown) => {
          clearTimeout(timer)
          reject(failure instanceof Error ? failure : new Error(String(failure)))
        }
      )
    })
  } catch {
    response = null
  }
  if (response === null) return 'unreachable'
  // The origin answered and the failure named no file: the shape a deploy leaves behind.
  if (url === null) return 'update'
  if (response.status === 404 || response.status === 410) return 'update'
  const type = (response.headers.get('content-type') ?? '').toLowerCase()
  if (response.ok && type.includes('text/html')) return 'update'
  return 'hiccup'
}

/** A cause that comes from the connection, not from the build or a bug. */
export function isConnectionCause(cause: CrashCause | null): cause is 'offline' | 'unreachable' {
  return cause === 'offline' || cause === 'unreachable'
}
