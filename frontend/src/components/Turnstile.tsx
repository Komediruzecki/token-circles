import { createEffect, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { connection, FIRST_RETRY_MS } from '../core/connectivity'
import { CAPTCHA } from './captcha.messages'
import layoutStyles from './Layout.module.css'
import styles from './Turnstile.module.css'
import type { CaptchaAction } from '../../../shared/captchaActions'

// Cloudflare Turnstile (CAPTCHA) widget for the public auth forms. Renders ONLY when
// VITE_TURNSTILE_SITE_KEY is set; otherwise it's a no-op and the forms work unchanged — matching
// the worker gate, which is disabled until TURNSTILE_SECRET is set. Set BOTH to enable the captcha.
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
const CHALLENGE_HOST = 'challenges.cloudflare.com'
const SCRIPT_SRC = `https://${CHALLENGE_HOST}/turnstile/v0/api.js?render=explicit`
// A refused connection fires onerror in milliseconds; a null-routed or silently-dropped host
// (the shape most DNS filters and corporate proxies take) fires nothing at all. Without this the
// widget sits in 'loading' forever and every send holds for a token that never comes, with
// nothing to say why: from the person's side, an app that is simply broken.
const SCRIPT_TIMEOUT_MS = 12000
/** Growing waits before the two automatic retries of a script that failed or got no answer. */
const AUTO_RETRY_GAPS_MS = [FIRST_RETRY_MS, FIRST_RETRY_MS * 2] as const

export const turnstileEnabled = !!SITE_KEY

/**
 * What the captcha is doing right now. The distinction that matters is `unreachable` vs `ready`:
 * both leave us without a token, but only one of them clears up on its own. A stuck widget
 * (`captchaIsStuck`) gets a panel that says what to fix, and the form points to that panel instead
 * of repeating it in its notice.
 */
export type TurnstileStatus =
  | 'disabled' // no site key in this build — the gate is off, forms submit unguarded
  | 'loading' // fetching the widget script
  | 'ready' // the check is running: just drawn, reset, ticked, or started over after a timeout
  | 'interactive' // Cloudflare drew a box and waits for the person to tick it
  | 'solved' // the widget handed over a token (the gate may have sent it since)
  | 'unreachable' // the script never loaded: blocked, filtered, or offline
  | 'failed' // the widget loaded and then errored
  | 'unsupported' // Cloudflare cannot run its check in this browser
  | 'expired' // the token aged out unused, and Cloudflare is fetching the next one

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  remove: (id: string) => void
  reset: (id?: string) => void
}
declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

interface NetworkConnection {
  addEventListener?: (type: 'change', listener: () => void) => void
  removeEventListener?: (type: 'change', listener: () => void) => void
}

function networkConnection(): NetworkConnection | undefined {
  try {
    return (window.navigator as Navigator & { connection?: NetworkConnection }).connection
  } catch {
    return undefined
  }
}

let scriptPromise: Promise<void> | null = null
let scriptInFlight = false
/** Cloudflare's script is here: news for every widget on the page, whichever asked for it. */
const [scriptHere, setScriptHere] = createSignal(false)

function loadScript(): Promise<void> {
  if (scriptPromise) return scriptPromise
  scriptInFlight = true
  scriptPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    let settled = false
    const finish = (err?: Error) => {
      if (settled) return
      settled = true
      scriptInFlight = false
      clearTimeout(timer)
      s.onload = null
      s.onerror = null
      if (err) {
        s.remove()
        // Drop the cached promise so a retry is a real second attempt rather than a replay of
        // the same rejection — a blocked request often succeeds once the user allows the domain
        // for this site, and that retry has to be able to work.
        scriptPromise = null
        reject(err)
      } else {
        setScriptHere(true)
        resolve()
      }
    }
    const timer = setTimeout(() => {
      finish(new Error(`Turnstile did not load within ${SCRIPT_TIMEOUT_MS}ms`))
    }, SCRIPT_TIMEOUT_MS)
    s.src = SCRIPT_SRC
    s.async = true
    s.defer = true
    s.onload = () => {
      // A filter can answer with a page of its own: that is no script either, and worth a next try.
      finish(window.turnstile ? undefined : new Error('The answer was not Turnstile'))
    }
    s.onerror = () => {
      finish(new Error('Failed to load Turnstile'))
    }
    document.head.appendChild(s)
  })
  return scriptPromise
}

/** Forget any in-flight or completed script load, so the next call re-fetches. */
export function resetTurnstileScriptCache(): void {
  scriptPromise = null
  scriptInFlight = false
  setScriptHere(false)
}

/**
 * Wait for the widget to hand over a token: the one held now, or the next one. Resolves ''
 * immediately when the captcha is disabled; rejects when no token arrives within the timeout, or
 * when the signal stops the wait.
 */
export function waitForTurnstileToken(
  getToken: () => string,
  timeoutMs = 8000,
  signal?: AbortSignal
): Promise<string> {
  if (!turnstileEnabled) return Promise.resolve('')
  const existing = getToken()
  if (existing) return Promise.resolve(existing)
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const stop = () => {
      clearInterval(poll)
      signal?.removeEventListener('abort', aborted)
    }
    const aborted = () => {
      stop()
      reject(new Error('Verification wait stopped'))
    }
    const poll = setInterval(() => {
      const t = getToken()
      if (t) {
        stop()
        resolve(t)
      } else if (Date.now() - started > timeoutMs) {
        stop()
        reject(new Error('Verification timed out'))
      }
    }, 150)
    signal?.addEventListener('abort', aborted, { once: true })
  })
}

/**
 * What to tell the user, given where the captcha got stuck. Exported so the wording lives in one
 * place rather than in near-copies across the two auth forms — and so a test can assert it
 * without driving a widget that, by definition, does not load.
 */
export function captchaStatusMessage(
  status: TurnstileStatus,
  offline: boolean = typeof window !== 'undefined' && !window.navigator.onLine
): string {
  switch (status) {
    case 'unreachable':
      // Offline is the reason, not a blocker: the connection notice above already says so.
      if (offline) return CAPTCHA.offline
      return CAPTCHA.unreachable({ host: CHALLENGE_HOST })
    case 'failed':
      return CAPTCHA.failed
    case 'unsupported':
      return CAPTCHA.unsupported
    case 'interactive':
      return CAPTCHA.tickFirst
    // The rest have nothing to say: the check is on its way, and a send that holds for it says
    // so on its button (captchaGate.ts).
    default:
      return ''
  }
}

/** Is this a state the user cannot clear by waiting, or by clicking the widget? */
export function captchaIsStuck(status: TurnstileStatus): boolean {
  return status === 'unreachable' || status === 'failed' || status === 'unsupported'
}

export default function Turnstile(props: {
  /**
   * The form this widget's checks are for, as Turnstile's `action`. Cloudflare's siteverify answer
   * repeats it, and each Worker route counts a check made for a form it takes
   * (shared/captchaActions.ts). Cloudflare reads it when the widget is drawn.
   */
  action: CaptchaAction
  onToken: (token: string) => void
  onStatus?: (status: TurnstileStatus) => void
  /**
   * Hands over a way to start this widget's check over, for the next token, and `undefined` once
   * the widget is gone. It resets by the widget's id, as Cloudflare documents `reset(widgetId)`: a
   * bare `turnstile.reset()` resets one widget, not every widget on the page, and while the support
   * form's widget is open over the sign-in form's that one need not be this one.
   */
  onWidget?: (reset: (() => void) | undefined) => void
  /**
   * Hands over a way to say that the script is overdue: a send has waited for its token as long as a
   * send waits, and a host that never answers takes 42 seconds to fail three times. The panel shows
   * now, the tries go on behind it, and it goes again if one of them brings the script.
   */
  onLoader?: (overdue: () => void) => void
  /**
   * `interaction-only` renders nothing while the challenge passes silently — which is almost
   * always — and shows the widget only when Cloudflare actually wants a click. Use it wherever the
   * captcha guards a form the user came to fill in; a permanent checkbox above a sign-in button
   * asks people to prove themselves before they have done anything.
   *
   * Callers that use it must not gate their submit button on the token, since there may be no
   * visible widget to explain the wait. The kit forms go through CaptchaCheck and captchaGate.ts.
   *
   * A reset runs the check again, and Cloudflare decides again whether it needs a click: with the
   * test key that forces one, the box came back after each reset (measured 2026-10-29). `retry()`
   * below removes and re-renders, for a script that never loaded.
   */
  appearance?: 'always' | 'interaction-only'
  /** Widget size passed to Turnstile (`flexible` fills its container down to 300px). */
  size?: 'normal' | 'compact' | 'flexible'
  /** Id for the stuck-state panel, so the form can point to it via `aria-describedby` and focus. */
  panelId?: string
}) {
  let el: HTMLDivElement | undefined
  let panel: HTMLDivElement | undefined
  let widgetId: string | undefined
  /** Unmounted: a script that loads after this draws nothing and reports nothing. */
  let disposed = false
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let loading = false
  let justStarted = false
  let wakePending = false
  let autoRetriesLeft = 0
  const [status, setStatus] = createSignal<TurnstileStatus>(SITE_KEY ? 'loading' : 'disabled')

  const report = (next: TurnstileStatus) => {
    const leaving = !captchaIsStuck(next) && (panel?.contains(document.activeElement) ?? false)
    setStatus(next)
    props.onStatus?.(next)
    // The panel goes with the focus in it (Retry was pressed there): the form's button has it next.
    if (leaving) el?.closest('form')?.querySelector<HTMLElement>('[type="submit"]')?.focus()
  }

  const clearRetryTimer = () => {
    clearTimeout(retryTimer)
    retryTimer = undefined
  }

  /** Show the panel, unless it shows already: a screen reader says it once. */
  const sayUnreachable = () => {
    if (status() === 'unreachable') return
    props.onToken('')
    report('unreachable')
  }

  const giveUp = (err: unknown) => {
    autoRetriesLeft = 0
    wakePending = false
    console.warn(`Turnstile script did not load: ${String(err)}`)
    sayUnreachable()
  }

  /** One request for the script. It leaves the status alone until there is an answer. */
  const attemptLoad = () => {
    if (disposed || !SITE_KEY || !el || loading) return
    clearRetryTimer()
    loading = true
    justStarted = true
    queueMicrotask(() => {
      justStarted = false
    })
    loadScript()
      .then(() => {
        loading = false
        wakePending = false
        autoRetriesLeft = 0
        // The form left before the script came: the widget the next form draws is its own.
        if (disposed) return
        if (!window.turnstile || !el) {
          sayUnreachable()
          return
        }
        // It came after all, while the panel stood there.
        if (status() === 'unreachable') report('loading')
        const id = window.turnstile.render(el, {
          sitekey: SITE_KEY,
          action: props.action,
          appearance: props.appearance ?? 'always',
          ...(props.size ? { size: props.size } : {}),
          // An unused token expires after 300 seconds. Cloudflare then fetches the next one by
          // itself; the expired-callback below only drops the old one, so it is never sent.
          'refresh-expired': 'auto',
          // A box left unticked times out (after 120 s with the test key that forces one). With
          // 'auto' Cloudflare starts the check over by itself and asks again within a moment; with
          // 'manual' it waited for a click on its own refresh link (both measured 2026-10-29).
          // 'auto' is Cloudflare's default, set here so the timeout-callback below can rely on it.
          'refresh-timeout': 'auto',
          callback: (token: string) => {
            props.onToken(token)
            report('solved')
          },
          'error-callback': (code?: string) => {
            // Keep the code: Cloudflare's 1xxxxx codes are the only way to tell a blocked
            // subrequest from a bad site key after the fact, and nothing else records it.
            console.warn(`Turnstile error-callback${code ? ` (${code})` : ''}`)
            props.onToken('')
            report('failed')
          },
          'expired-callback': () => {
            props.onToken('')
            report('expired')
          },
          // Cloudflare wants a click. In interaction-only mode this is when the widget appears.
          'before-interactive-callback': () => {
            report('interactive')
          },
          // Ticked: the check carries on, and a token (or an error) follows. Cloudflare does not
          // say which of this and the token comes first: a token already here stays 'solved', or
          // the gate could never tell that it went out (captchaGate.ts, lastTokenSpent).
          'after-interactive-callback': () => {
            if (status() !== 'solved') report('ready')
          },
          // The box waited too long for a tick. Cloudflare starts the check over by itself and
          // asks again if it still wants a click, so the form waits for the box no longer.
          'timeout-callback': () => {
            props.onToken('')
            report('ready')
          },
          'unsupported-callback': () => {
            props.onToken('')
            report('unsupported')
          },
        })
        widgetId = id
        // The callbacks above come later, from Cloudflare's frame, so this is the first word.
        if (status() === 'loading') report('ready')
        props.onWidget?.(() => {
          if (widgetId !== id || !window.turnstile) return
          try {
            window.turnstile.reset(id)
          } catch {
            /* the widget may already be gone */
          }
          report('ready')
        })
      })
      .catch((err: unknown) => {
        loading = false
        if (disposed) return
        if (wakePending && connection() !== 'offline') {
          wakePending = false
          // It counts as one of the tries. Once they are used up, the panel stands while this one goes
          // out behind it: on a line that changes all the time nobody would be told otherwise.
          if (autoRetriesLeft > 0) autoRetriesLeft -= 1
          else sayUnreachable()
          attemptLoad()
          return
        }
        if (autoRetriesLeft > 0 && connection() !== 'offline') {
          const gap = AUTO_RETRY_GAPS_MS[AUTO_RETRY_GAPS_MS.length - autoRetriesLeft]!
          autoRetriesLeft -= 1
          retryTimer = setTimeout(() => {
            retryTimer = undefined
            if (disposed) return
            if (connection() === 'offline') {
              giveUp(err)
              return
            }
            attemptLoad()
          }, gap)
          return
        }
        giveUp(err)
      })
  }

  const startLoad = (retries: number) => {
    if (disposed || !SITE_KEY || !el) return
    clearRetryTimer()
    autoRetriesLeft = retries
    report('loading')
    attemptLoad()
  }

  /**
   * Re-try loading the script after a network change or when the page is shown again. Never starts
   * a second concurrent request; if one is already on its way from before this news, tries once
   * more if it fails.
   */
  const wake = (allowWhileOffline = false) => {
    if (disposed || !SITE_KEY || !el) return
    if (!allowWhileOffline && connection() === 'offline') return
    if (loading) {
      if (!justStarted) wakePending = true
      return
    }
    if (retryTimer !== undefined) {
      attemptLoad()
      return
    }
    // Behind the panel, which goes once the script is here: browsers tell of a change whenever they
    // measure the line anew, and a panel that came and went took the focus with it each time.
    if (status() === 'unreachable') attemptLoad()
  }

  /**
   * Take the panel away for the try that is out. One from before this news is followed by another if
   * it fails, still without the panel: what was in its way may be gone by now.
   */
  const waitForTry = () => {
    if (wakePending) autoRetriesLeft = Math.max(autoRetriesLeft, 1)
    report('loading')
  }

  const retry = () => {
    if (disposed || !SITE_KEY || !el) return
    if (loading) {
      // A try is on its way behind the panel: this press waits for that one.
      wakePending = true
      waitForTry()
      return
    }
    clearRetryTimer()
    wakePending = false
    if (!scriptInFlight) resetTurnstileScriptCache()
    if (widgetId && window.turnstile) {
      try {
        window.turnstile.remove(widgetId)
      } catch {
        /* the widget may already be gone */
      }
      widgetId = undefined
    }
    el.textContent = ''
    startLoad(0)
  }

  onMount(() => {
    if (!SITE_KEY) return
    props.onLoader?.(() => {
      if (!disposed && status() === 'loading') sayUnreachable()
    })
    startLoad(AUTO_RETRY_GAPS_MS.length)
    const onOnline = () => {
      wake(true)
    }
    const onConnectionChange = () => {
      wake()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') wake()
    }
    const conn = networkConnection()
    window.addEventListener('online', onOnline)
    conn?.addEventListener?.('change', onConnectionChange)
    document.addEventListener('visibilitychange', onVisible)
    onCleanup(() => {
      window.removeEventListener('online', onOnline)
      conn?.removeEventListener?.('change', onConnectionChange)
      document.removeEventListener('visibilitychange', onVisible)
    })
  })

  // A script that could not load offline or while the origin was unreachable loads by itself once
  // the connection is back; going offline mid-backoff stops waiting and says offline at once.
  createEffect(
    on(connection, (now, before) => {
      if (now === 'offline' && retryTimer !== undefined) {
        clearRetryTimer()
        autoRetriesLeft = 0
        wakePending = false
        sayUnreachable()
        return
      }
      if (now !== 'online' || before === undefined || before === 'online') return
      wake(true)
      // Back online is news the person waited for: the panel goes, and a press waits for this try.
      if (status() === 'unreachable') waitForTry()
    })
  )

  // Two forms can stand on the page, the support form over the sign-in form: what one of them
  // brought is here for the other too, whose panel would go on saying it couldn't load.
  createEffect(
    on(scriptHere, (here) => {
      if (here) wake(true)
    })
  )

  onCleanup(() => {
    disposed = true
    clearRetryTimer()
    wakePending = false
    autoRetriesLeft = 0
    // The form can outlive its widget (the sign-in screen's other steps): a token from a widget
    // that is gone, and a way to reset it, are no use to it. The next widget brings its own. This
    // comes before the remove, so a hold ends even when Cloudflare cannot remove its widget.
    props.onWidget?.(undefined)
    props.onToken('')
    if (widgetId && window.turnstile) {
      try {
        window.turnstile.remove(widgetId)
      } catch {
        /* the widget may already be gone */
      }
    }
    widgetId = undefined
  })

  return (
    <Show when={SITE_KEY}>
      {/* No margin in interaction-only mode: the widget is usually absent, and a fixed margin on
          an empty box leaves a permanent gap where nothing ever appears. The parent's own gap
          spaces it on the rare occasion Cloudflare does ask for a click. */}
      <div
        ref={el}
        style={{
          display: 'flex',
          'justify-content': 'center',
          width: props.size === 'flexible' ? '100%' : undefined,
          'max-width': '100%',
          'min-width': '0',
          margin: props.appearance === 'interaction-only' ? '0' : '4px 0 12px',
        }}
      />
      <Show when={captchaIsStuck(status())}>
        <div
          ref={panel}
          id={props.panelId}
          tabIndex={-1}
          data-test-id="captcha-blocked"
          role="alert"
          class={styles.blocked}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--warning, #f59e0b)"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
          <div>
            <div>{captchaStatusMessage(status(), connection() === 'offline')}</div>
            {/* Loading the script again cannot help a browser Cloudflare does not support. */}
            <Show when={status() !== 'unsupported'}>
              <button
                type="button"
                data-test-id="captcha-retry"
                onClick={retry}
                class={`${layoutStyles.btn} ${layoutStyles.btnSecondary} ${styles.retry}`}
              >
                {CAPTCHA.retry}
              </button>
            </Show>
          </div>
        </div>
      </Show>
    </Show>
  )
}
