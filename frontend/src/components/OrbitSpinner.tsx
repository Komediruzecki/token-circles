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
import { STORAGE_OPENED_EVENT } from '../core/apiError'
import { describeFailure } from '../core/loadFailure'
import { LogoMark } from './Logo'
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
  return (
    <div class={styles.boot} data-test-id={props.test}>
      <div class={styles.bootInner}>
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
export function OrbitBootScreen(props: { label?: string; waiting?: string }) {
  const slow = stillLoading()
  return (
    <BootFrame test="boot-loader">
      <OrbitSpinner size={172} label={props.label ?? 'Preparing your orbit…'} />
      <Show when={slow()}>
        <p class={styles.bootNote} role="status" data-test-id="boot-still-loading">
          Still loading. {props.waiting ?? 'This is taking longer than usual.'}
        </p>
      </Show>
    </BootFrame>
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
export function BootFailure(props: { error: unknown; onRetry: () => void }) {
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
          <button
            type="button"
            class={styles.bootSecondary}
            data-test-id="boot-failure-reload"
            onClick={() => void reloadToLatest()}
          >
            Reload
          </button>
        </div>
      </div>
    </BootFrame>
  )
}

export default OrbitSpinner
