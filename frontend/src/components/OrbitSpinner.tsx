/**
 * OrbitSpinner — the app's loading mark: a luminous core with a binary pair of
 * planets circling it (and a slow warm satellite drifting the outer ring), in
 * the same orbital language as the logo and the onboarding backdrop. Use it
 * anywhere something takes a moment: file parsing, imports, the boot gate.
 *
 * `OrbitBootScreen` wraps it as the full-screen branded variant for the app's
 * loading gate and Suspense fallbacks. After STILL_LOADING_MS it says it is still loading and what
 * it waits for; `BootFailure` takes its place when the load failed, saying why.
 */
import { reloadToLatest } from '@pwa-kit'
import { createSignal, onCleanup, Show } from 'solid-js'
import { STORAGE_OPENED_EVENT, STORAGE_RELEASED_EVENT } from '../core/apiError'
import { describeFailure } from '../core/loadFailure'
import { LogoMark } from './Logo'
import TurningCoin, { inLook } from './LookGround/TurningCoin'
import styles from './OrbitSpinner.module.css'
import type { JSX } from 'solid-js'
import type { FailureKind } from '../core/loadFailure'

export interface OrbitSpinnerProps {
  /** Outer diameter in px (default 64). */
  size?: number
  /** Optional caption under the spinner. */
  label?: string
}

export function OrbitSpinner(props: OrbitSpinnerProps) {
  const size = () => props.size ?? 64
  return (
    <div class={styles.wrap} role="status" aria-live="polite" aria-label={props.label ?? 'Loading'}>
      <svg
        class={styles.spinner}
        width={size()}
        height={size()}
        viewBox="0 0 100 100"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="orb-sp-planet" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#93b4ff" />
            <stop offset="1" stop-color="#3b6fe0" />
          </linearGradient>
          <radialGradient id="orb-sp-core" cx="0.35" cy="0.35" r="0.75">
            <stop offset="0" stop-color="#93b4ff" />
            <stop offset="1" stop-color="#3b6fe0" />
          </radialGradient>
        </defs>

        {/* dotted orbit tracks */}
        <circle class={styles.track} cx="50" cy="50" r="44" stroke-dasharray="0.5 5" />
        <circle class={styles.track} cx="50" cy="50" r="28" stroke-dasharray="0.5 4" />

        {/* luminous core */}
        <circle class={styles.core} cx="50" cy="50" r="9" fill="url(#orb-sp-core)" />

        {/* binary pair on the inner orbit — a planet and its smaller partner
            opposite it, circling each other around the core */}
        <g class={styles.orbitInner}>
          <circle class={styles.planet} cx="50" cy="22" r="6" fill="url(#orb-sp-planet)" />
          <circle class={styles.partner} cx="50" cy="78" r="3.6" fill="url(#orb-sp-planet)" />
        </g>

        {/* slow warm satellite on the outer ring, drifting the other way */}
        <g class={styles.orbitOuter}>
          <circle class={styles.satellite} cx="50" cy="6" r="2.6" />
        </g>
      </svg>
      <Show when={props.label}>
        <span class={styles.label}>{props.label}</span>
      </Show>
    </div>
  )
}

/** After this long, a loading screen says it is still loading and what it waits for. */
export const STILL_LOADING_MS = 8_000

/** True once STILL_LOADING_MS have passed since the caller was drawn. */
export function stillLoading(): () => boolean {
  const [slow, setSlow] = createSignal(false)
  const timer = setTimeout(() => setSlow(true), STILL_LOADING_MS)
  onCleanup(() => {
    clearTimeout(timer)
  })
  return slow
}

/** The boot screen's ground and wordmark, around a spinner or a failure. */
function BootFrame(props: { test: string; children: JSX.Element }) {
  let frame: HTMLDivElement | undefined
  // Prototype: under a look the boot screen does not cut to the page. As it goes, a copy of it
  // stays at the same place and size and fades out over 200 ms while the page comes in under it.
  onCleanup(() => {
    if (!frame || !inLook() || typeof frame.animate !== 'function') return
    const copy = frame.cloneNode(true) as HTMLElement
    copy.setAttribute('aria-hidden', 'true')
    copy.removeAttribute('data-test-id')
    copy.style.pointerEvents = 'none'
    // Another boot screen follows: it stands at the same place already, nothing to fade over.
    const frames = document.querySelectorAll('[data-boot-frame]').length
    if (frames > 1) return
    // The copy carries on where the frame was. Its own fade-in would start again from nothing and
    // bring the coin and the name back as a ghost, and the coin would turn from the start.
    const turning = frame.querySelector('.tc-spin-strip')?.getAnimations()[0]
    copy.querySelector<HTMLElement>('[data-boot-inner]')?.style.setProperty('animation', 'none')
    document.body.appendChild(copy)
    const turned = copy.querySelector('.tc-spin-strip')?.getAnimations()[0]
    // The same start on the same clock. Given only its current time, the copy would wait for the
    // next frame to start, and that frame comes late: the coin skipped a quarter turn.
    const started = turning?.startTime ?? null
    if (turned && started !== null) turned.startTime = started
    const fade = copy.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 200,
      easing: 'ease-out',
      fill: 'forwards',
    })
    const gone = () => {
      copy.remove()
    }
    fade.finished.then(gone, gone)
  })
  return (
    <div class={styles.boot} data-test-id={props.test} data-boot-frame="" ref={frame}>
      <div class={styles.bootInner} data-boot-inner="">
        <span class={styles.bootBrand}>
          <LogoMark size={34} />
          <span class={styles.bootName}>Token Circles</span>
        </span>
        {props.children}
      </div>
    </div>
  )
}

/**
 * Full-screen branded loading gate: night-sky ground, wordmark, spinner.
 * Used for the app boot gate and the shell Suspense fallback. `waiting` says what it waits for,
 * once it has waited STILL_LOADING_MS.
 */
export function OrbitBootScreen(props: { label?: string; waiting?: string; now?: boolean }) {
  const slow = stillLoading()
  // Prototype: under a look, what it waits for is said only once it has taken 2 s.
  const [late, setLate] = createSignal(!inLook())
  const lateTimer = window.setTimeout(() => setLate(true), 2000)
  onCleanup(() => {
    window.clearTimeout(lateTimer)
  })
  return (
    <BootFrame test="boot-loader">
      {/* Prototype: under a look, the look's ground and one coin of its metal turning. */}
      <Show
        when={inLook()}
        fallback={<OrbitSpinner size={172} label={props.label ?? 'Preparing your orbit…'} />}
      >
        <TurningCoin size={64} label={props.label ?? 'Preparing your orbit…'} />
      </Show>
      {/* `now`: what it waits for is known to take a while (an upgrade): said at once. */}
      <Show when={(props.now && late()) || slow()}>
        <p class={styles.bootNote} role="status" data-test-id="boot-still-loading">
          {props.now
            ? props.waiting
            : `Still loading. ${props.waiting ?? 'This is taking longer than usual.'}`}
        </p>
      </Show>
    </BootFrame>
  )
}

/**
 * Covers the app once this tab gave its local database up to another tab (STORAGE_RELEASED_EVENT):
 * a newer build upgraded it, or a reset deleted it. This build can read nothing more, so pages would
 * show their failed reads as empty lists; this says why and asks for a reload instead.
 */
export function ReleasedNotice() {
  const [released, setReleased] = createSignal<string | null>(null)
  const onReleased = (event: Event) => {
    // It says so itself: idb.ts then raises no notice beside it.
    event.preventDefault()
    setReleased((event as CustomEvent<unknown>).detail === 'reset' ? 'reset' : 'upgrade')
  }
  window.addEventListener(STORAGE_RELEASED_EVENT, onReleased)
  onCleanup(() => {
    window.removeEventListener(STORAGE_RELEASED_EVENT, onReleased)
  })
  return (
    <Show when={released()}>
      {(why) => (
        <BootFrame test="storage-released">
          <div class={styles.bootFailure} role="alert">
            <h1 class={styles.bootTitle}>
              {why() === 'reset'
                ? 'Your data was reset in another tab'
                : 'A newer Token Circles is open in another tab'}
            </h1>
            <p class={styles.bootNote}>Reload this tab to keep working with your data.</p>
            <div class={styles.bootActions}>
              <button
                type="button"
                class={styles.bootPrimary}
                data-test-id="storage-released-reload"
                onClick={() => void reloadToLatest()}
              >
                Reload
              </button>
            </div>
          </div>
        </BootFrame>
      )}
    </Show>
  )
}

/** The boot failure's heading and sentence for the reasons it names; the rest use describeFailure's. */
const BOOT_WORDS: Partial<Record<FailureKind, [string, string]>> = {
  timeout: [
    'Token Circles is taking too long',
    "No answer in time. That's usually a slow or patchy connection. Try again.",
  ],
  unreachable: [
    "Can't reach Token Circles",
    "This device says it's online, but Token Circles isn't answering. Try again, or try another network.",
  ],
  server: [
    'Token Circles hit a problem',
    'Something failed on the server, not on this device. Try again in a minute.',
  ],
  'rate-limited': ['Too many requests', ''],
  storage: ["Can't open your data on this device", ''],
}

/**
 * The boot screen when start-up failed: why, in words for the reason, with Try again (`onRetry`:
 * the failed step again, no reload) and Reload. Too many requests counts the answer's wait down
 * and tries again by itself when it ends; the data on this device that did not open tries again by
 * itself once it opens (STORAGE_OPENED_EVENT).
 */
export function BootFailure(props: {
  error: unknown
  onRetry: () => void
  /** Signed in: a way out, when the failure keeps the account from loading. */
  onSignOut?: () => void
  /** After a Try again that failed too: open on the profile this device remembers. */
  onOpenAnyway?: () => void
}) {
  const failure = describeFailure(props.error)
  const [title, sentence] = BOOT_WORDS[failure.kind] ?? ["Token Circles didn't load", '']
  const waitSeconds = Math.ceil((failure.retryAfterMs ?? 0) / 1000)
  const [left, setLeft] = createSignal(waitSeconds)
  if (failure.kind === 'rate-limited') {
    const tick = setInterval(() => {
      setLeft((n) => n - 1)
      if (left() <= 0) {
        clearInterval(tick)
        props.onRetry()
      }
    }, 1000)
    onCleanup(() => {
      clearInterval(tick)
    })
  }
  if (failure.kind === 'storage') {
    const opened = () => {
      props.onRetry()
    }
    window.addEventListener(STORAGE_OPENED_EVENT, opened)
    onCleanup(() => {
      window.removeEventListener(STORAGE_OPENED_EVENT, opened)
    })
  }
  /** Not for data a newer build has moved on: this one cannot open it again. */
  const canRetry = failure.kind !== 'storage' || failure.retry
  const words = () => {
    if (failure.kind !== 'rate-limited') return sentence || failure.message
    if (left() <= 0) return 'Trying again…'
    return `Token Circles asked to wait. Trying again in ${left()} ${left() === 1 ? 'second' : 'seconds'}.`
  }
  return (
    <BootFrame test="boot-loader">
      <div
        class={styles.bootFailure}
        role="alert"
        data-test-id="boot-failure"
        data-kind={failure.kind}
      >
        <h1 class={styles.bootTitle}>{title}</h1>
        {/* An alert reads out whole on every change: the count down is shown, and a screen reader
            hears the wait once, from the line under it. */}
        <p
          class={styles.bootNote}
          aria-hidden={failure.kind === 'rate-limited' ? 'true' : undefined}
        >
          {words()}
        </p>
        <Show when={failure.kind === 'rate-limited'}>
          <p class={styles.bootHidden}>
            Token Circles asked to wait. It tries again by itself in {waitSeconds} seconds.
          </p>
        </Show>
        <div class={styles.bootActions}>
          <Show when={canRetry}>
            <button
              type="button"
              class={styles.bootPrimary}
              data-test-id="boot-failure-retry"
              onClick={() => {
                props.onRetry()
              }}
            >
              Try again
            </button>
          </Show>
          <button
            type="button"
            class={canRetry ? styles.bootSecondary : styles.bootPrimary}
            data-test-id="boot-failure-reload"
            onClick={() => void reloadToLatest()}
          >
            Reload
          </button>
          <Show when={props.onOpenAnyway}>
            {(open) => (
              <button
                type="button"
                class={styles.bootSecondary}
                data-test-id="boot-failure-open-anyway"
                onClick={() => {
                  open()()
                }}
              >
                Open anyway
              </button>
            )}
          </Show>
          <Show when={props.onSignOut}>
            {(signOut) => (
              <button
                type="button"
                class={styles.bootSecondary}
                data-test-id="boot-failure-sign-out"
                onClick={() => {
                  signOut()()
                }}
              >
                Sign out
              </button>
            )}
          </Show>
        </div>
      </div>
    </BootFrame>
  )
}

export default OrbitSpinner
