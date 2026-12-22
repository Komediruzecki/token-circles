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
 * On a phone the strip has room for one control beside the four 44 px icon buttons at 360 px, so
 * it is an "Example data" button that opens a small panel: what this is, Create account, and
 * Refresh example data when there is newer data.
 */
import { createResource, createSignal, onCleanup, Show } from 'solid-js'
import { useAppState } from '../core/appStore'
import { showConfirm } from '../core/confirmStore'
import { isExampleProfileName } from '../core/demoMode'
import { pagePalette } from '../core/palette'
import styles from './ExampleDataBanner.module.css'
import type { Component } from 'solid-js'

/** The local database, loaded when the banner needs it: it is too big for the first screen's script. */
const localDb = () => import('../core/storage/idb')

export interface ExampleDataBannerProps {
  /** True when the app is running against a server account; the banner only shows local-first. */
  readonly serverMode: boolean
  /** Moves the device into account mode and reloads onto the sign-in / sign-up screen. */
  readonly onCreateAccount: () => void
  /** `'strip'` embeds into the 44 px phone top bar beside the menu button; `'bar'` sits in `<main>`. */
  readonly variant?: 'bar' | 'strip'
  /** In `'strip'` mode, hides the text label while the scrolled page title occupies the left side. */
  readonly compact?: boolean
}

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/**
 * Replaces the example profiles with today's seed, after asking when the person changed them, and
 * reloads onto the fresh data. Resolves false when they keep what they have.
 */
export async function refreshExampleData(): Promise<boolean> {
  const edits = await (await localDb()).exampleEdits()
  if (edits.length > 0) {
    const go = await showConfirm(
      [
        `The three example profiles start over with fresh data, dated to today. Your changes to them go too: ${listed(edits)}.`,
        'Your own profiles stay as they are.',
      ],
      { title: 'Refresh the example data?', confirmText: 'Refresh', danger: true }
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

  const refreshButton = (cls: string) => (
    <button
      type="button"
      class={cls}
      data-test-id="example-data-refresh"
      disabled={busy()}
      onClick={() => void refresh()}
    >
      {busy() ? 'Refreshing…' : 'Refresh example data'}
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
            data-palette={pagePalette()}
            data-test-id="example-data-banner"
            data-placement="bar"
          >
            <div class={styles.copy}>
              <span class={styles.dot} aria-hidden="true" />
              <p class={styles.text}>
                <strong class={styles.lead}>Showing example data.</strong>{' '}
                <span class={styles.detail}>
                  {stale()
                    ? 'Newer example data is ready.'
                    : 'Create a free account to get started.'}
                </span>
              </p>
            </div>
            <div class={styles.actions}>
              <Show when={stale()}>{refreshButton(styles.secondary)}</Show>
              <button
                type="button"
                class={styles.cta}
                data-test-id="example-data-cta"
                onClick={() => {
                  props.onCreateAccount()
                }}
              >
                Create account
              </button>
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
            aria-label={stale() ? 'Example data, newer data ready' : 'Example data'}
            data-test-id="example-data-toggle"
            data-stale={stale() ? '' : undefined}
            onClick={() => {
              setOpenListening(!open())
            }}
          >
            <span class={styles.stripPill}>
              <span class={styles.dot} aria-hidden="true" />
              <span class={styles.stripText}>Example data</span>
            </span>
          </button>
          <Show when={open()}>
            <div id="example-data-panel" class={styles.panel} data-test-id="example-data-panel">
              <p class={styles.panelText}>
                This is example data, made up so you can try every page. Create an account to start
                on your own.
              </p>
              <Show when={stale()}>
                <p class={styles.panelText}>Newer example data is ready.</p>
                {refreshButton(styles.panelSecondary)}
              </Show>
              <button
                type="button"
                class={styles.panelCta}
                data-test-id="example-data-cta"
                onClick={() => {
                  close()
                  props.onCreateAccount()
                }}
              >
                Create account
              </button>
            </div>
          </Show>
        </div>
      </Show>
    </Show>
  )
}
