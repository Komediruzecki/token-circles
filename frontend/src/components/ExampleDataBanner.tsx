/**
 * Slim strip shown only when browsing built-in example profiles in local-first mode.
 *
 * - Default (`bar`) variant: compact in-flow strip at the top of `<main>` on desktop and legacy
 *   sidebar layouts.
 * - `strip` variant: single-line indicator + rounded pill embedded directly inside the phone
 *   `RailStrip` to the right of the hamburger button so it takes zero extra vertical space.
 *
 * Own local-only profiles and signed-in accounts never see it.
 *
 * When the example data is older than the seed this build makes (exampleDataStale), both offer
 * "Refresh example data", which replaces the example profiles and nothing else. If the person
 * changed them, it asks first and says what goes.
 *
 * Until there is a profile of one's own, both lead to it: Start with no account opens one, empty, in
 * this browser (features/firstMonth/doors.ts), and Create account stands beside it. Sign in is there as
 * text, for somebody with an account on a new device.
 *
 * On a phone the strip has room for one control beside the four 44 px icon buttons at 360 px, so
 * it is an "Example data" button that opens a small panel: what this is, the ways on, and
 * Refresh example data when there is newer data.
 */
import { createResource, createSignal, onCleanup, Show } from 'solid-js'
import { formatList } from '../../../shared/i18n/format'
import { toast } from '../core/api'
import { useAppState } from '../core/appStore'
import { showConfirm } from '../core/confirmStore'
import { isExampleProfileName } from '../core/demoMode'
import { askForSignUp, takeSignUpFirst } from '../core/signUpFirst'
import { startOwnProfile } from '../features/firstMonth/doors'
import { EXAMPLE_DATA } from './exampleData.messages'
import styles from './ExampleDataBanner.module.css'
import type { Component } from 'solid-js'

/** The local database, loaded when the banner needs it: it is too big for the first screen's script. */
const localDb = () => import('../core/storage/idb')

export interface ExampleDataBannerProps {
  /** True when the app is running against a server account; the banner only shows local-first. */
  readonly serverMode: boolean
  /** Moves the device into account mode and reloads onto the sign-in screen. */
  readonly onSignIn: () => void
  /** Opens profiles the way the rest of the app does (App.tsx). */
  readonly selectProfiles: (ids: number[]) => void
  /** `'strip'` embeds into the 44 px phone top bar beside the menu button; `'bar'` sits in `<main>`. */
  readonly variant?: 'bar' | 'strip'
  /** In `'strip'` mode, hides the text label while the scrolled page title occupies the left side. */
  readonly compact?: boolean
}

/**
 * Replaces the example profiles with today's seed, after asking when the person changed them, and
 * reloads onto the fresh data. Resolves false when they keep what they have.
 */
export async function refreshExampleData(): Promise<boolean> {
  const edits = await (await localDb()).exampleEdits()
  if (edits.length > 0) {
    const go = await showConfirm(
      [EXAMPLE_DATA.startOver({ edits: formatList(edits) }), EXAMPLE_DATA.ownStay],
      { title: EXAMPLE_DATA.question, confirmText: EXAMPLE_DATA.confirm, danger: true }
    )
    if (!go) return false
  }
  await (await localDb()).refreshExampleProfiles()
  window.location.reload()
  return true
}

export const ExampleDataBanner: Component<ExampleDataBannerProps> = (props) => {
  const state = useAppState()
  const visible = () =>
    !props.serverMode &&
    Boolean(state.currentProfile && isExampleProfileName(state.currentProfile.name))
  const inStrip = () => props.variant === 'strip'
  // Read through `.latest` with a first value, which suspends nothing: the banner sits in App's
  // shell, and a database that is slow to open (another tab holding it, storageTrouble.ts) put the
  // shell's "Loading…" over the whole app until it answered.
  const [staleRead] = createResource(
    visible,
    async (shown) => (shown ? (await localDb()).exampleDataStale() : false),
    { initialValue: false }
  )
  const stale = () => staleRead.latest
  const nothingOwn = () => state.profiles.every(({ name }) => isExampleProfileName(name))
  const [busy, setBusy] = createSignal(false)
  const [open, setOpen] = createSignal(false)
  let root: HTMLDivElement | undefined
  let toggle: HTMLButtonElement | undefined

  const refresh = async () => {
    if (busy()) return
    setBusy(true)
    try {
      if (!(await refreshExampleData())) setBusy(false)
    } catch {
      setBusy(false)
    }
  }

  const start = async () => {
    if (busy()) return
    setBusy(true)
    try {
      await startOwnProfile(props.selectProfiles)
    } catch {
      toast(EXAMPLE_DATA.notStarted, 'error')
    } finally {
      setBusy(false)
    }
  }

  const close = (refocus = false) => {
    setOpen(false)
    if (refocus) toggle?.focus()
  }
  const onPointer = (e: PointerEvent) => {
    if (root && !root.contains(e.target as Node)) close()
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close(true)
  }
  const setOpenListening = (next: boolean) => {
    setOpen(next)
    document.removeEventListener('pointerdown', onPointer)
    document.removeEventListener('keydown', onKey)
    if (next) {
      document.addEventListener('pointerdown', onPointer)
      document.addEventListener('keydown', onKey)
    }
  }
  onCleanup(() => {
    document.removeEventListener('pointerdown', onPointer)
    document.removeEventListener('keydown', onKey)
  })

  /** The same screen, open on its other form (core/signUpFirst.ts). */
  const createAccount = () => {
    askForSignUp()
    props.onSignIn()
  }

  const signInButton = (cls: string) => (
    <button
      type="button"
      class={cls}
      data-test-id="example-data-sign-in"
      onClick={() => {
        close()
        takeSignUpFirst()
        props.onSignIn()
      }}
    >
      {EXAMPLE_DATA.signIn}
    </button>
  )
  const startButton = (cls: string) => (
    <button
      type="button"
      class={cls}
      data-test-id="example-data-start"
      disabled={busy()}
      onClick={() => void start()}
    >
      {EXAMPLE_DATA.start}
    </button>
  )
  const refreshButton = (cls: string) => (
    <button
      type="button"
      class={cls}
      data-test-id="example-data-refresh"
      disabled={busy()}
      onClick={() => void refresh()}
    >
      {busy() ? EXAMPLE_DATA.refreshing : EXAMPLE_DATA.refresh}
    </button>
  )

  return (
    <Show when={visible()}>
      <Show
        when={inStrip()}
        fallback={
          <div
            class={styles.banner}
            role="status"
            data-test-id="example-data-banner"
            data-placement="bar"
          >
            <div class={styles.copy}>
              <span class={styles.dot} aria-hidden="true" />
              <p class={styles.text}>
                <strong class={styles.lead}>{EXAMPLE_DATA.showing}</strong>{' '}
                <Show when={stale() || !nothingOwn()}>
                  <span class={styles.detail}>
                    {stale() ? EXAMPLE_DATA.newer : EXAMPLE_DATA.getStarted}
                  </span>
                </Show>
              </p>
            </div>
            <div class={styles.actions}>
              {signInButton(styles.signIn)}
              <Show when={stale()}>{refreshButton(styles.secondary)}</Show>
              <button
                type="button"
                class={nothingOwn() ? styles.secondary : styles.cta}
                data-test-id="example-data-cta"
                onClick={createAccount}
              >
                {EXAMPLE_DATA.createAccount}
              </button>
              <Show when={nothingOwn()}>{startButton(styles.cta)}</Show>
            </div>
          </div>
        }
      >
        <div
          ref={root}
          class={styles.stripBanner}
          classList={{ [styles.stripCompact]: Boolean(props.compact) }}
          role="status"
          data-test-id="example-data-banner"
          data-placement="header-strip"
        >
          <button
            ref={toggle}
            type="button"
            class={styles.stripToggle}
            aria-expanded={open()}
            aria-controls="example-data-panel"
            aria-label={stale() ? EXAMPLE_DATA.buttonNewer : EXAMPLE_DATA.button}
            data-test-id="example-data-toggle"
            data-stale={stale() ? '' : undefined}
            onClick={() => {
              setOpenListening(!open())
            }}
          >
            <span class={styles.stripPill}>
              <span class={styles.dot} aria-hidden="true" />
              <span class={styles.stripText}>{EXAMPLE_DATA.button}</span>
            </span>
          </button>
          <Show when={open()}>
            <div id="example-data-panel" class={styles.panel} data-test-id="example-data-panel">
              <p class={styles.panelText}>
                {nothingOwn() ? EXAMPLE_DATA.aboutStart : EXAMPLE_DATA.about}
              </p>
              <Show when={stale()}>
                <p class={styles.panelText}>{EXAMPLE_DATA.newer}</p>
                {refreshButton(styles.panelSecondary)}
              </Show>
              <Show when={nothingOwn()}>{startButton(styles.panelCta)}</Show>
              <button
                type="button"
                class={nothingOwn() ? styles.panelSecondary : styles.panelCta}
                data-test-id="example-data-cta"
                onClick={() => {
                  close()
                  createAccount()
                }}
              >
                {EXAMPLE_DATA.createAccount}
              </button>
              {signInButton(styles.panelSignIn)}
            </div>
          </Show>
        </div>
      </Show>
    </Show>
  )
}
