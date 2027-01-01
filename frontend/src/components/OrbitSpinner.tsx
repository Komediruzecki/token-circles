/**
 * OrbitSpinner: the app's loading mark with a caption under it, for anything that takes a moment (a
 * file being read, an import, a delete). The mark is the logo in motion (LoadingOrbit.tsx).
 *
 * `OrbitBootScreen` is the whole screen of it, for the app's loading gate and its Suspense
 * fallbacks. After STILL_LOADING_MS it says it is still loading and what it waits for;
 * `BootFailure` takes its place when the load failed, saying why.
 */
import { reloadToLatest } from '@pwa-kit'
import { createSignal, onCleanup, Show } from 'solid-js'
import { STORAGE_OPENED_EVENT, STORAGE_RELEASED_EVENT } from '../core/apiError'
import { describeFailure } from '../core/loadFailure'
import { WORDS } from '../core/words.messages'
import { BOOT } from './boot.messages'
import LoadingOrbit from './LoadingOrbit'
import { LogoMark } from './Logo'
import styles from './OrbitSpinner.module.css'
import type { JSX } from 'solid-js'
import type { FailureKind } from '../core/loadFailure'

export interface OrbitSpinnerProps {
  /** The mark's diameter in px (default 64). */
  size?: number
  /** Optional caption under the mark. */
  label?: string
}

export function OrbitSpinner(props: OrbitSpinnerProps) {
  return (
    <div
      class={styles.wrap}
      role="status"
      aria-live="polite"
      aria-label={props.label ?? BOOT.loading}
    >
      <LoadingOrbit size={props.size ?? 64} />
      <Show when={props.label}>
        <span class={styles.label}>{props.label}</span>
      </Show>
    </div>
  )
}

/** After this long, a loading screen says it is still loading and what it waits for. */
export const STILL_LOADING_MS = 8_000

/** Somebody new has never seen the app open, so they read sooner what it waits for. */
const SETTING_UP_MS = 2_000

/** True once STILL_LOADING_MS, or the time given, have passed since the caller was drawn. */
export function stillLoading(ms = STILL_LOADING_MS): () => boolean {
  const [slow, setSlow] = createSignal(false)
  const timer = setTimeout(() => setSlow(true), ms)
  onCleanup(() => {
    clearTimeout(timer)
  })
  return slow
}

/**
 * Leaves a copy of a boot screen that goes, at the same place and size, to fade out over the page
 * that comes in under it.
 */
function fadeAway(frame: HTMLElement): void {
  if (typeof frame.animate !== 'function') return
  // Another boot screen follows, at the same place: nothing to fade over.
  if (document.querySelectorAll('[data-boot-frame]').length > 1) return
  const copy = frame.cloneNode(true) as HTMLElement
  copy.setAttribute('aria-hidden', 'true')
  copy.inert = true
  // A picture of the screen, not a second one: none of its marks, nor a failure's, stand twice.
  copy.removeAttribute('data-boot-frame')
  for (const part of [copy, ...copy.querySelectorAll('[data-test-id]')]) {
    part.removeAttribute('data-test-id')
  }
  copy.style.pointerEvents = 'none'
  // Its own fade-in would start again from nothing and bring the mark and the name back as a ghost.
  copy.querySelector<HTMLElement>('[data-boot-inner]')?.style.setProperty('animation', 'none')
  const turning = (el: HTMLElement) => el.querySelector('[data-turning]')?.getAnimations()[0]
  const started = turning(frame)?.startTime ?? null
  document.body.appendChild(copy)
  // The satellite carries on where it was: the same start on the same clock. Given only its current
  // time, the copy would wait for the next frame to start, and it skipped a quarter turn.
  const satellite = turning(copy)
  if (satellite && started !== null) satellite.startTime = started
  const gone = () => {
    copy.remove()
  }
  // Try again puts the loading screen in the failure's place in the same update, but after this ran:
  // that one is at the same place, so there is nothing to fade over.
  queueMicrotask(() => {
    if (document.querySelector('[data-boot-frame]')) gone()
  })
  copy
    .animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 200,
      easing: 'ease-out',
      fill: 'forwards',
    })
    .finished.then(gone, gone)
}

/** The boot screen's frame: the page's own ground, the wordmark, and the loading mark or a failure. */
function BootFrame(props: { test: string; children: JSX.Element }) {
  let frame!: HTMLDivElement
  onCleanup(() => {
    fadeAway(frame)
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
 * The full-screen loading gate: the wordmark over the page's ground, and the mark. Used for the app's
 * boot gate and the shell's Suspense fallback. `waiting` says what it waits for, once it has waited
 * STILL_LOADING_MS.
 */
export function OrbitBootScreen(props: {
  label?: string
  waiting?: string
  now?: boolean
  settingUp?: boolean
}) {
  const slow = stillLoading()
  const slowToSetUp = stillLoading(SETTING_UP_MS)
  return (
    <BootFrame test="boot-loader">
      <LoadingOrbit size={64} label={props.label ?? BOOT.preparing} />
      {/* `now`: what it waits for is known to take a while (an upgrade): said at once. */}
      <Show when={props.now || slow() || (props.settingUp && slowToSetUp())}>
        <p
          class={`${styles.bootNote} ${styles.bootLate}`}
          role="status"
          data-test-id="boot-still-loading"
        >
          {props.now
            ? props.waiting
            : BOOT.stillLoading({ waiting: props.waiting ?? BOOT.waiting('unknown') })}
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
  const [released, setReleased] = createSignal<'reset' | 'upgrade' | null>(null)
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
            <h1 class={styles.bootTitle}>{BOOT.released(why())}</h1>
            <p class={styles.bootNote}>{BOOT.releasedWhat}</p>
            <div class={styles.bootActions}>
              <button
                type="button"
                class={styles.bootPrimary}
                data-test-id="storage-released-reload"
                onClick={() => void reloadToLatest()}
              >
                {WORDS.reload}
              </button>
            </div>
          </div>
        </BootFrame>
      )}
    </Show>
  )
}

/** The boot failure's heading for the reasons that have one of their own. */
function bootTitle(kind: FailureKind): string {
  switch (kind) {
    case 'timeout':
    case 'unreachable':
    case 'server':
    case 'rate-limited':
    case 'storage':
      return BOOT.title(kind)
    default:
      return BOOT.title('other')
  }
}

/** Its sentence for the reasons it has one for; the rest use describeFailure's. */
function bootReason(kind: FailureKind): string | null {
  return kind === 'timeout' || kind === 'unreachable' || kind === 'server' ? BOOT.why(kind) : null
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
    if (failure.kind !== 'rate-limited') return bootReason(failure.kind) ?? failure.message
    return left() <= 0 ? BOOT.tryingAgain : BOOT.tryingAgainIn(left())
  }
  return (
    <BootFrame test="boot-loader">
      <div
        class={styles.bootFailure}
        role="alert"
        data-test-id="boot-failure"
        data-kind={failure.kind}
      >
        <h1 class={styles.bootTitle}>{bootTitle(failure.kind)}</h1>
        {/* An alert reads out whole on every change: the count down is shown, and a screen reader
            hears the wait once, from the line under it. */}
        <p
          class={styles.bootNote}
          aria-hidden={failure.kind === 'rate-limited' ? 'true' : undefined}
        >
          {words()}
        </p>
        <Show when={failure.kind === 'rate-limited'}>
          <p class={styles.bootHidden}>{BOOT.triesAgainIn(waitSeconds)}</p>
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
              {WORDS.tryAgain}
            </button>
          </Show>
          <button
            type="button"
            class={canRetry ? styles.bootSecondary : styles.bootPrimary}
            data-test-id="boot-failure-reload"
            onClick={() => void reloadToLatest()}
          >
            {WORDS.reload}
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
                {BOOT.openAnyway}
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
                {BOOT.signOut}
              </button>
            )}
          </Show>
        </div>
      </div>
    </BootFrame>
  )
}

export default OrbitSpinner
