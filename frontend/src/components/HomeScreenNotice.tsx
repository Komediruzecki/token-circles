/**
 * The Home Screen notice: in a Safari tab on an iPhone or iPad, in local-first, once, after the
 * person's first entry of their own or as they open the import page (core/ownEntries.ts).
 *
 * Safari deletes a site's data after seven days of use without a visit to it, and a Home Screen app
 * keeps it (https://webkit.org/blog/10218/). The Home Screen app starts with storage of its own,
 * not the tab's ("separate cookies and storage from the browser", Apple, WWDC23 session 10120), so
 * the steps it opens (Settings, General, InstallAppButton) take a backup along and restore it there.
 *
 * It waits while a dialog, the setup wizard, the add fan or a tour is on screen, and closes for good
 * on either of its buttons. A card in the corner, like the passkey offer. It first appears only once
 * no message is up: the entry that brings it says "Entry added", and a badge's message follows a
 * second later, both where the card sits on a phone. A message that comes after may lie on it, as
 * on the passkey offer.
 */
import { createEffect, createSignal, onCleanup, Show } from 'solid-js'
import { onboardingOpen } from '../core/onboardingStore'
import { orbitAddOpen } from '../core/orbitAdd'
import { closeHomeScreenNotice } from '../core/ownEntries'
import { showTourSelection, spotlightActive } from '../core/spotlightStore'
import styles from './HomeScreenNotice.module.css'
import layoutStyles from './Layout.module.css'

/** How often the notice looks again for a dialog to wait behind. */
const LOOK_AGAIN_MS = 800

/** True while a modal dialog is on screen: one marked aria-modal, or an open <dialog>. */
export function modalOpen(doc: Document = document): boolean {
  return doc.querySelector('[aria-modal="true"], dialog[open]') !== null
}

/** True while a message is up: the toast container (ToastContainer.tsx) holds one. */
export function messageUp(doc: Document = document): boolean {
  return (doc.querySelector('[data-toast-container]')?.childElementCount ?? 0) > 0
}

export default function HomeScreenNotice() {
  const [look, setLook] = createSignal(0)
  const timer = window.setInterval(() => setLook((n) => n + 1), LOOK_AGAIN_MS)
  onCleanup(() => {
    window.clearInterval(timer)
  })

  // Once it has appeared, a message no longer keeps it away.
  const [appeared, setAppeared] = createSignal(false)
  const waiting = () => {
    look()
    return (
      spotlightActive() ||
      showTourSelection() ||
      onboardingOpen() ||
      orbitAddOpen() ||
      modalOpen() ||
      (!appeared() && messageUp())
    )
  }
  createEffect(() => {
    if (!waiting()) setAppeared(true)
  })

  const openSteps = () => {
    closeHomeScreenNotice()
    window.location.hash = '#settings?tab=general'
  }

  return (
    <Show when={!waiting()}>
      <section
        class={styles.notice}
        aria-labelledby="home-screen-notice-title"
        data-test-id="home-screen-notice"
      >
        <div class={styles.head}>
          <h2 id="home-screen-notice-title" class={styles.title}>
            Keep it on your Home Screen
          </h2>
          <button
            type="button"
            class={styles.close}
            aria-label="Close"
            data-test-id="home-screen-notice-close"
            onClick={closeHomeScreenNotice}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <p class={styles.text}>
          Safari deletes this data after seven days of use without a visit here. The Home Screen app
          keeps it.
        </p>
        <button
          type="button"
          class={`${layoutStyles.btn} ${layoutStyles.btnPrimary} ${styles.action}`}
          data-test-id="home-screen-notice-steps"
          onClick={openSteps}
        >
          Add to Home Screen
        </button>
      </section>
    </Show>
  )
}
