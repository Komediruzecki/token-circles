import { freshAddress, reloadToLatest } from '@pwa-kit'
import { catchError, createMemo, createSignal, onCleanup, onMount, Show, untrack } from 'solid-js'
import { ApiError } from '../core/apiError'
import { displayVersion } from '../core/appVersion'
import { isChunkLoadError, isChunkRecoveryInFlight } from '../core/bootRecovery'
import { boundedWait } from '../core/boundedWait'
import { reachableNow, whenReachable } from '../core/connectivity'
import { crashCause, immediateCause, isConnectionCause } from '../core/crashCause'
import { describeFailure, LoadTimeoutError } from '../core/loadFailure'
import type { Component, JSX } from 'solid-js'
import type { CrashCause } from '../core/crashCause'

interface Props {
  children: JSX.Element
}

function isBenignError(msg: string): boolean {
  if (!msg) return false
  return /ResizeObserver loop/i.test(msg)
}

/**
 * Errors from scripts we did not ship must never take over the screen.
 * Cross-origin scripts (Cloudflare's injected /cdn-cgi/ challenge, browser
 * extensions, in-app browser shims) surface as an opaque "Script error."
 * with no Error object, or carry a filename on a foreign host. Treating those
 * as fatal made the app "crash" on iOS whenever Bot Fight Mode's script
 * hiccuped — e.g. right after tapping a calendar day.
 */
function isThirdPartyError(event: ErrorEvent): boolean {
  const msg = event.message || ''
  if (!event.error && /^Script error\.?$/i.test(msg.trim())) return true
  if (event.filename) {
    if (/cdn-cgi|challenge-platform/.test(event.filename)) return true
    if (!event.filename.startsWith('/') && !event.filename.includes(window.location.host))
      return true
  }
  return false
}

/**
 * The first error a boundary took since the page loaded, kept as it came, before anything else is
 * done with it: one assignment, so it is kept even with almost no stack left. A stack overflow can
 * overflow again while Solid hands it on, and the screen then shows that second error, whose stack
 * is only the error handling. The first one's stack says which code ran when the stack ran out.
 */
let firstError: unknown

/**
 * Solid's ErrorBoundary, keeping the first error it takes (firstError) before it does anything else
 * with it. Solid's own gives the error straight to a signal's setter, and with the stack all but
 * spent that setter overflows next: the first error was lost there. The fallback gets the error and
 * a reset, as Solid's does.
 */
export function CaughtBoundary(props: {
  fallback: (error: Error, reset: () => void) => JSX.Element
  children: JSX.Element
}): JSX.Element {
  // Solid hands a boundary an Error always (castError), never a function a setter would call.
  const [caught, setCaught] = createSignal<Error>()
  const shown = createMemo(() => {
    const error = caught()
    if (error)
      return untrack(() =>
        props.fallback(error, () => {
          setCaught()
        })
      )
    return catchError(
      () => props.children,
      (taken: Error) => {
        firstError ??= taken
        setCaught(taken)
      }
    )
  })
  return shown as unknown as JSX.Element
}

export const ErrorBoundary: Component<Props> = (props) => {
  const [fatalError, setFatalError] = createSignal<Error | null>(null)
  const [errorLog, setErrorLog] = createSignal<string[]>([])

  function addToLog(msg: string) {
    setErrorLog((prev) => [...prev.slice(-19), msg])
  }

  onMount(() => {
    // A stale-chunk failure that bootRecovery is already reloading for must not ALSO raise
    // the crash modal — the same failure reaches both listeners, and a "crashed" flash over a
    // page that is about to recover is the bug users report as "the update crashed the app".
    // Shared by both handlers so the guard cannot drift between the two event paths.
    const escalate = (err: Error) => {
      if (isChunkLoadError(err) && isChunkRecoveryInFlight()) return
      // A request that failed is not the app crashing: whatever made it shows its own failure (a
      // widget's note, a page's), and a stray one is logged above. It never takes over the screen.
      if (err instanceof ApiError || err instanceof LoadTimeoutError) return
      if (!fatalError()) {
        setFatalError(err)
      }
    }

    const handleGlobalError = (event: ErrorEvent) => {
      const msg = event.message || (event.error ? String(event.error) : '')
      if (isBenignError(msg)) return
      const err = event.error || new Error(msg)
      addToLog(`[${new Date().toISOString()}] ${errorLine(err)}`)
      // Third-party/opaque errors are logged (visible in any later crash modal)
      // but never escalate to the full-screen fatal takeover.
      if (isThirdPartyError(event)) return
      escalate(err)
    }

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const err = event.reason instanceof Error ? event.reason : new Error(String(event.reason))
      if (isBenignError(err.message)) return
      addToLog(`[${new Date().toISOString()}] Unhandled: ${errorLine(err)}`)
      escalate(err)
    }

    window.addEventListener('error', handleGlobalError)
    window.addEventListener('unhandledrejection', handleUnhandledRejection)

    onCleanup(() => {
      window.removeEventListener('error', handleGlobalError)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    })
  })

  const handleDismiss = () => setFatalError(null)

  return (
    <CaughtBoundary
      fallback={(err, reset) => {
        addToLog(`[${new Date().toISOString()}] Render error: ${errorLine(err)}`)
        // The commonest render error is a lazy route whose chunk died after a deploy — the
        // exact failure bootRecovery is reloading for. While that reload is in flight, render
        // nothing at all: the modal would only flash over a page that is about to go. The
        // in-flight flag is a signal with a deadline, so if the reload never lands the modal
        // appears once the flag releases.
        return (
          <Show when={!isChunkRecoveryInFlight()}>
            <CrashModal
              error={fatalError() || err}
              logs={errorLog()}
              onDismiss={() => {
                // A render error replaced the app: Dismiss draws it again. A part whose chunk
                // failed is asked for anew (lazy() forgets a failed import), so it can arrive now.
                handleDismiss()
                reset()
              }}
            />
          </Show>
        )
      }}
    >
      {fatalError() ? (
        <CrashModal error={fatalError()!} logs={errorLog()} onDismiss={handleDismiss} />
      ) : (
        props.children
      )}
    </CaughtBoundary>
  )
}

const sameLines = (lines: readonly string[], a: number, b: number, length: number): boolean => {
  for (let k = 0; k < length; k++) if (lines[a + k] !== lines[b + k]) return false
  return true
}

/**
 * Each run of a repeating block of frames kept once, followed by how many more times it came: a
 * stack overflow repeats one frame, or a cycle of a few, thousands of times.
 */
export function foldRepeats(lines: readonly string[]): string[] {
  const out: string[] = []
  let at = 0
  while (at < lines.length) {
    let folded = false
    // A block of up to 12 lines: Solid's nested updates repeat a block of two.
    for (let size = 1; size <= 12 && at + 2 * size <= lines.length; size++) {
      let more = 0
      while (
        at + (more + 2) * size <= lines.length &&
        sameLines(lines, at, at + (more + 1) * size, size)
      ) {
        more++
      }
      if (more === 0) continue
      out.push(...lines.slice(at, at + size))
      out.push(`… the ${size === 1 ? 'line' : `${size} lines`} above, ${more} more times`)
      at += (more + 1) * size
      folded = true
      break
    }
    if (!folded) out.push(lines[at++]!)
  }
  return out
}

/**
 * Where the error happened, for a bug report: the stack without the message line it starts with,
 * repeats folded (foldRepeats), and a long one cut in the middle: its first 15 lines and its last
 * 15. The bottom says what started it, which in a stack overflow is the part worth having. A phone
 * has no console, so this is the only place a person can copy it from.
 */
export function stackOf(error: unknown): string {
  const stack = error instanceof Error && typeof error.stack === 'string' ? error.stack : ''
  const lines = stack
    .split('\n')
    .map((raw) => raw.trim())
    .filter((line) => line !== '' && line !== String(error))
  const folded = foldRepeats(lines)
  // Where it ended, the first 15 lines, and what started it, the last 15.
  if (folded.length > 30) {
    folded.splice(15, folded.length - 30, `… ${folded.length - 30} lines skipped`)
  }
  return folded.join('\n')
}

/**
 * `text` with the query cut from every address or path in it ("/dashboard?month=12" becomes
 * "/dashboard"), keeping a stack frame's line and column: a query can hold an amount, a search or
 * a token, and none of it helps find a crash.
 */
export function withoutQueries(text: string): string {
  // eslint-disable-next-line security/detect-unsafe-regex -- runs over one crash's own message and stack
  return text.replace(/(\/[^\s?'")]*)\?[^\s'")]*?(:\d+:\d+)?(?=[\s'")]|$)/gm, '$1$2')
}

/**
 * The error's line. A JSON parse error quotes the start of the answer it could not read ("<!DOCTYPE"
 * or a row of data): the quote is left out.
 */
function errorLine(error: Error): string {
  const line = error.toString()
  return error instanceof SyntaxError
    ? line.replace(/"[^"]*"(?:\.\.\.)?/g, '(answer left out)')
    : line
}

/**
 * What Copy details puts on the clipboard, and what Details shows: the error, the app version,
 * where in the app it happened and the viewport, then the stack. When a boundary took another
 * error first (firstError), that one follows with its stack. Last comes the log (`logs`, which
 * Details draws by itself): the errors since the page loaded that did not take over the screen, a
 * failed request before the crash among them. The route is the path and the hash route only, and
 * no address in an error, a stack or the log keeps its query (withoutQueries).
 */
export function crashReport(error: Error, logs: readonly string[] = []): string {
  const { pathname, hash } = window.location
  const first = firstError instanceof Error && firstError !== error ? firstError : null
  return [
    `Error: ${withoutQueries(errorLine(error))}`,
    `Version: ${displayVersion()}`,
    `Route: ${pathname}${hash.split('?')[0]}`,
    `Viewport: ${window.innerWidth} x ${window.innerHeight}`,
    'Stack:',
    withoutQueries(stackOf(error)),
    ...(first
      ? [
          `First error: ${withoutQueries(errorLine(first))}`,
          'First error stack:',
          withoutQueries(stackOf(first)),
        ]
      : []),
    ...(logs.length > 0 ? ['Log:', withoutQueries(logs.join('\n'))] : []),
  ].join('\n')
}

/** Puts `text` on the clipboard. False where the browser refuses: the details then show to copy. */
async function copyText(text: string): Promise<boolean> {
  try {
    await window.navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** What the crash screen says first: what went wrong, in plain words, never the error itself. */
function crashSentence(error: Error): string {
  const failure = describeFailure(error)
  return failure.kind === 'broken' ? 'The app hit a problem on this screen.' : failure.message
}

export interface CrashWords {
  title: string
  body: string
  /** The primary button's label when nothing is on its way. */
  reload: string
  /** Clear cache & reload, and the two that erase data on this device. */
  clearing: boolean
  /** The title's color: a cause the person can fix by waiting or reloading, or a bug. */
  tone: 'info' | 'danger'
}

/**
 * The crash screen's words for each cause (`null` while the file is being asked about). Offline
 * says offline, never "a new version": a part that is not on this device yet is not an update, and
 * the buttons that clear the cache or erase data are no answer to a missing connection.
 */
export function crashWords(cause: CrashCause | null, error: Error): CrashWords {
  switch (cause) {
    case null:
      return {
        title: "Part of Token Circles didn't load",
        body: 'Checking your connection…',
        reload: 'Reload',
        clearing: false,
        tone: 'info',
      }
    case 'offline':
      return {
        title: "You're offline",
        body: "Part of Token Circles isn't on this device yet and needs a connection to load. It loads by itself once you're back online.",
        reload: 'Reload',
        clearing: false,
        tone: 'info',
      }
    case 'unreachable':
      return {
        title: "Can't reach Token Circles",
        body: 'Part of the app needs a connection to load, and Token Circles is not answering. Check your connection: it loads by itself once the connection works again.',
        reload: 'Reload',
        clearing: false,
        tone: 'info',
      }
    case 'update':
      return {
        title: 'Update available',
        body: 'A new version came out and part of the app failed to load. Reload to get it. If that does not help, clear the app cache: your data stays.',
        reload: 'Reload',
        clearing: true,
        tone: 'info',
      }
    case 'hiccup':
      return {
        title: "Part of Token Circles didn't load",
        body: 'Reload to try again. If that does not help, clear the app cache: your data stays.',
        reload: 'Reload',
        clearing: true,
        tone: 'info',
      }
    case 'broken':
      return {
        title: 'Something went wrong',
        body: `${crashSentence(error)} Reload to carry on. If that does not help, clear the app cache: your data stays. Clearing stored data is the last resort, since it erases local accounts and transactions on this device.`,
        reload: 'Reload App',
        clearing: true,
        tone: 'danger',
      }
  }
}

/**
 * What the buttons are doing. `waiting`: offline, so the reload waits for the connection instead
 * of firing into nothing. `stuck`: a reload was asked for and the page is still here.
 */
type Busy = 'idle' | 'reloading' | 'waiting' | 'clearing' | 'stuck'

/** After this long with a reload asked for, the page says it did not happen. */
export const CRASH_STUCK_AFTER_MS = 10_000

/**
 * When the screen last reloaded by itself on a returning connection. A second automatic reload
 * within RECONNECT_RELOAD_WINDOW_MS waits for a tap: a file the origin cannot serve would
 * otherwise reload the page every time the connection check succeeds.
 */
const RECONNECT_RELOAD_KEY = 'tc-reconnect-reload'
const RECONNECT_RELOAD_WINDOW_MS = 60_000

function reloadedOnReconnectLately(): boolean {
  try {
    const at = Number(sessionStorage.getItem(RECONNECT_RELOAD_KEY) ?? 0)
    return at > 0 && Date.now() - at < RECONNECT_RELOAD_WINDOW_MS
  } catch {
    return false
  }
}

function noteReloadOnReconnect(): void {
  try {
    sessionStorage.setItem(RECONNECT_RELOAD_KEY, String(Date.now()))
  } catch {
    /* storage blocked: the window guard is lost, the reload is not */
  }
}

const replaceLocation = (url: string): void => {
  window.location.replace(url)
}
let navigate = replaceLocation

/** Tests only: stand in for the navigation, which jsdom cannot perform. */
export function __setCrashNavigationForTest(next: ((url: string) => void) | null): void {
  navigate = next ?? replaceLocation
}

/** The navigation every clearing button ends with: a fresh address, which no cache answers. */
function navigateFresh(): void {
  navigate(freshAddress())
}

/** How long each clearing step may take: a browser call that never answers must not hold it. */
const CLEAR_STEP_MS = 1_500

/** Drop the service workers and Cache Storage, each step bounded. Local data stays. */
async function clearAppCaches(): Promise<void> {
  if ('serviceWorker' in window.navigator) {
    const workers = window.navigator.serviceWorker
    const registrations = await boundedWait(
      Promise.resolve().then(() => workers.getRegistrations()),
      CLEAR_STEP_MS,
      []
    )
    await boundedWait(
      Promise.all(registrations.map((r) => r.unregister().catch(() => false))),
      CLEAR_STEP_MS,
      []
    )
  }
  if (window.caches) {
    const store = window.caches
    const keys = await boundedWait(
      Promise.resolve().then(() => store.keys()),
      CLEAR_STEP_MS,
      []
    )
    await boundedWait(
      Promise.all(keys.map((k) => store.delete(k).catch(() => false))),
      CLEAR_STEP_MS,
      []
    )
  }
}

/** Delete every IndexedDB database, waiting a bounded time for each delete to go through. */
async function clearIndexedDb(): Promise<void> {
  const idb = window.indexedDB as IDBFactory | undefined
  if (!idb?.databases) return
  const databases = await boundedWait(
    Promise.resolve().then(() => idb.databases()),
    CLEAR_STEP_MS,
    []
  )
  await boundedWait(
    Promise.all(
      databases.map(
        (db) =>
          new Promise<void>((done) => {
            if (!db.name) {
              done()
              return
            }
            const request = idb.deleteDatabase(db.name)
            request.onsuccess = () => {
              done()
            }
            request.onerror = () => {
              done()
            }
            // Another connection holds it; the delete goes through once that lets go.
            request.onblocked = () => {
              done()
            }
          })
      )
    ),
    2 * CLEAR_STEP_MS,
    []
  )
}

function CrashModal(props: { error: Error; logs: string[]; onDismiss: () => void }) {
  const [detailsOpen, setDetailsOpen] = createSignal(false)
  // Copy details: what the button says once tapped, and the details opened when it could not copy.
  const [copied, setCopied] = createSignal<'idle' | 'copied' | 'failed'>('idle')
  const copyDetails = async () => {
    const done = await copyText(crashReport(props.error, props.logs))
    setCopied(done ? 'copied' : 'failed')
    if (!done) setDetailsOpen(true)
  }
  const [cause, setCause] = createSignal<CrashCause | null>(immediateCause(props.error))
  const [busy, setBusy] = createSignal<Busy>('idle')
  const words = () => crashWords(cause(), props.error)
  const connectionCause = () => isConnectionCause(cause())

  let alive = true
  let stuckTimer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => {
    alive = false
    clearTimeout(stuckTimer)
  })

  /** A reload is on its way; if the page is still here after a while, say so. */
  const expectToLeave = () => {
    clearTimeout(stuckTimer)
    stuckTimer = setTimeout(() => {
      if (alive) setBusy('stuck')
    }, CRASH_STUCK_AFTER_MS)
  }

  let waitingForConnection = false
  /** Hold `then` until the origin answers, saying so on the button. */
  const onceReachable = (then: () => Promise<void>) => {
    setBusy('waiting')
    if (waitingForConnection) return
    waitingForConnection = true
    void whenReachable().then(async () => {
      waitingForConnection = false
      if (alive) await then()
    })
  }

  const reloadNow = async (): Promise<void> => {
    setBusy('reloading')
    // `reloadToLatest`, never `location.reload()`: the controlling service worker answers a plain
    // reload from its own precache, so after a deploy has dropped this build's chunks it would land
    // back on the same dead build. It adopts a waiting worker, unregisters when there is none, and
    // ends in a navigation to a fresh address when the reload goes nowhere.
    const outcome = await reloadToLatest()
    if (!alive) return
    if (outcome === 'offline') {
      onceReachable(reloadNow)
      return
    }
    expectToLeave()
  }

  const handleReload = async () => {
    if (busy() === 'reloading' || busy() === 'clearing') return
    setBusy('reloading')
    // A part that did not load needs the connection to come back first: a reload offline would
    // land on the same page without it, or on no page at all.
    if (isChunkLoadError(props.error) && !(await reachableNow())) {
      if (alive) onceReachable(reloadNow)
      return
    }
    await reloadNow()
  }

  const handleClearCaches = async () => {
    if (busy() === 'clearing') return
    setBusy('clearing')
    // Without a connection, the cache is the only copy of the app this device has.
    if (!(await reachableNow())) {
      if (alive) {
        onceReachable(async () => {
          setBusy('clearing')
          await clearAppCaches()
          navigateFresh()
          expectToLeave()
        })
      }
      return
    }
    await clearAppCaches()
    navigateFresh()
    expectToLeave()
  }

  const handleClearLocalStorage = () => {
    setBusy('clearing')
    try {
      localStorage.clear()
    } catch {
      /* storage blocked: nothing to clear */
    }
    navigateFresh()
    expectToLeave()
  }

  const handleClearIndexedDB = async () => {
    setBusy('clearing')
    await clearIndexedDb()
    navigateFresh()
    expectToLeave()
  }

  onMount(() => {
    if (cause() !== null) {
      if (connectionCause() && !reloadedOnReconnectLately()) {
        onceReachable(async () => {
          noteReloadOnReconnect()
          await reloadNow()
        })
      }
      return
    }
    void crashCause(props.error).then((found) => {
      if (!alive) return
      setCause(found)
      if (isConnectionCause(found) && !reloadedOnReconnectLately() && busy() === 'idle') {
        onceReachable(async () => {
          noteReloadOnReconnect()
          await reloadNow()
        })
      }
    })
  })

  const reloadLabel = () => {
    switch (busy()) {
      case 'reloading':
        return 'Reloading…'
      case 'waiting':
        return 'Waiting for a connection…'
      default:
        return words().reload
    }
  }
  const statusLine = () => {
    switch (busy()) {
      case 'waiting':
        return "It reloads by itself once you're back online."
      case 'stuck':
        return "Token Circles didn't reload. Close it and open it again."
      default:
        return ''
    }
  }

  const buttonBase: JSX.CSSProperties = {
    'min-height': '44px',
    padding: '0.625rem 1rem',
    'border-radius': '8px',
    font: 'inherit',
    'font-size': '0.9375rem',
    'font-weight': 600,
    cursor: 'pointer',
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        'align-items': 'center',
        'justify-content': 'center',
        padding: '1rem',
        'background-color': 'var(--modal-overlay, rgba(4, 6, 14, 0.72))',
        'z-index': 99999,
      }}
    >
      <div
        data-test-id="crash-modal"
        data-cause={cause() ?? 'checking'}
        style={{
          background: 'var(--card-bg, #131c39)',
          color: 'var(--text-primary, #eaf0ff)',
          border: '1px solid var(--border-dialog, var(--border, #5b698c))',
          padding: '1.75rem',
          'border-radius': 'var(--radius, 14px)',
          'max-width': '550px',
          width: '100%',
          'box-sizing': 'border-box',
          'max-height': '90vh',
          'overflow-y': 'auto',
          'box-shadow': 'var(--shadow-lg, 0 12px 28px rgba(0, 0, 0, 0.45))',
        }}
      >
        <h2
          style={{
            margin: '0 0 0.75rem',
            'font-size': '1.35rem',
            'line-height': 1.25,
            color:
              words().tone === 'info'
                ? 'var(--primary-text, #6e9bff)'
                : 'var(--danger-text, #ff9d9d)',
          }}
        >
          {words().title}
        </h2>
        <p
          style={{
            margin: '0 0 1rem',
            'line-height': 1.55,
            color: 'var(--text-primary, #eaf0ff)',
          }}
        >
          {words().body}
        </p>

        {/* The technical detail stays out of sight until asked for: it helps a bug report, and
            says nothing a person can act on. */}
        <button
          type="button"
          onClick={() => setDetailsOpen((open) => !open)}
          aria-expanded={detailsOpen()}
          data-test-id="crash-details-toggle"
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            'min-height': '36px',
            padding: '0.25rem 0',
            'margin-bottom': '0.75rem',
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary, #9fb0d6)',
            font: 'inherit',
            'font-size': '0.875rem',
            'text-decoration': 'underline',
            cursor: 'pointer',
          }}
        >
          {detailsOpen() ? 'Hide details' : 'Details'}
        </button>
        {/* A phone has no console: one tap puts what a crash report needs on the clipboard. */}
        <button
          type="button"
          onClick={() => void copyDetails()}
          data-test-id="crash-copy-details"
          style={{
            'min-height': '36px',
            padding: '0.25rem 0',
            'margin-left': '1.25rem',
            background: 'none',
            border: 'none',
            color: 'var(--primary-text, #6e9bff)',
            font: 'inherit',
            'font-size': '0.875rem',
            'text-decoration': 'underline',
            cursor: 'pointer',
          }}
        >
          {copied() === 'copied' ? 'Copied' : 'Copy details'}
        </button>
        <Show when={copied() === 'failed'}>
          <p role="status" style={{ margin: '0 0 0.75rem', 'font-size': '0.85rem' }}>
            Couldn't copy. Select the details below.
          </p>
        </Show>
        <Show when={detailsOpen()}>
          <pre
            data-test-id="crash-details"
            style={{
              background: 'var(--bg-secondary, #0e1430)',
              color: 'var(--danger-text, #ff9d9d)',
              border: '1px solid var(--border, #26324f)',
              padding: '0.875rem 1rem',
              margin: '0 0 1rem',
              'border-radius': '8px',
              'font-family': 'var(--font-mono, ui-monospace, monospace)',
              'font-size': '0.8rem',
              'line-height': 1.5,
              'overflow-x': 'auto',
              'max-height': '200px',
              'overflow-y': 'auto',
              'white-space': 'pre-wrap',
              'word-break': 'break-word',
            }}
          >
            {/* The same fields Copy details copies, so a refused clipboard leaves them to copy here. */}
            {crashReport(props.error)}
            {props.logs.length > 0 && (
              <>
                <span
                  style={{
                    display: 'block',
                    margin: '8px 0',
                    'border-top': '1px solid var(--border, #26324f)',
                  }}
                />
                <strong>Log:</strong>
                {'\n'}
                {withoutQueries(props.logs.join('\n'))}
              </>
            )}
          </pre>
        </Show>

        <p
          style={{
            'font-size': '0.85rem',
            color: 'var(--text-secondary, #9fb0d6)',
            margin: '0 0 1.25rem',
          }}
        >
          Version: {displayVersion()}
          {' · '}
          <a
            href="https://github.com/Komediruzecki/token-circles/issues/new"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--primary-text, #6e9bff)', 'text-decoration': 'underline' }}
          >
            Report on GitHub
          </a>
        </p>

        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '0.625rem' }}>
          <button
            type="button"
            data-test-id="crash-reload"
            aria-describedby={statusLine() ? 'crash-status' : undefined}
            disabled={busy() === 'reloading' || busy() === 'clearing'}
            onClick={() => {
              // While it waits, a tap asks the connection again rather than nothing.
              if (busy() === 'waiting') setBusy('idle')
              void handleReload()
            }}
            style={{
              ...buttonBase,
              background: 'var(--primary, #6e9bff)',
              color: 'var(--on-primary, #0a0e1c)',
              border: '1px solid var(--primary, #6e9bff)',
            }}
          >
            {reloadLabel()}
          </button>
          <p
            id="crash-status"
            role="status"
            data-test-id="crash-status"
            style={{
              'font-size': '0.85rem',
              'line-height': 1.45,
              color: 'var(--text-secondary, #9fb0d6)',
              margin: 0,
              display: statusLine() ? 'block' : 'none',
            }}
          >
            {statusLine()}
          </p>
          {/* The safe recovery: drops the service worker + cached shell (the usual cause of a
              stale-build white screen) but keeps the user's local data. Never offered for a
              missing connection: offline, the cache is the only copy of the app there is. */}
          <Show when={words().clearing}>
            <button
              type="button"
              data-test-id="crash-clear-cache"
              disabled={busy() === 'clearing' || busy() === 'reloading'}
              onClick={() => void handleClearCaches()}
              style={{
                ...buttonBase,
                background: 'var(--bg-secondary, #0e1430)',
                color: 'var(--primary-text, #6e9bff)',
                border: '1px solid var(--primary, #6e9bff)',
              }}
            >
              {busy() === 'clearing' ? 'Clearing…' : 'Clear cache & reload'}
            </button>

            <p
              style={{
                'font-size': '0.8rem',
                'line-height': 1.45,
                color: 'var(--text-secondary, #9fb0d6)',
                margin: '0.5rem 0 0',
              }}
            >
              Still stuck? These erase local accounts &amp; transactions on this device:
            </p>
            <button
              type="button"
              disabled={busy() === 'clearing'}
              onClick={handleClearLocalStorage}
              style={{
                ...buttonBase,
                background: 'transparent',
                color: 'var(--danger-text, #ff9d9d)',
                border: '1px solid var(--danger-outline, #ff9d9d)',
              }}
            >
              Clear Local Storage &amp; Reload
            </button>
            <button
              type="button"
              disabled={busy() === 'clearing'}
              onClick={() => void handleClearIndexedDB()}
              style={{
                ...buttonBase,
                background: 'transparent',
                color: 'var(--danger-text, #ff9d9d)',
                border: '1px solid var(--danger-outline, #ff9d9d)',
              }}
            >
              Clear IndexedDB &amp; Reload
            </button>
          </Show>
          <button
            type="button"
            data-test-id="crash-dismiss"
            onClick={() => {
              props.onDismiss()
            }}
            style={{
              ...buttonBase,
              background: 'transparent',
              color: 'var(--text-secondary, #9fb0d6)',
              border: '1px solid var(--border, #26324f)',
            }}
          >
            Dismiss &amp; Continue
          </button>
        </div>
      </div>
    </div>
  )
}
