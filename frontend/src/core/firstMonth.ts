/**
 * The example month (features/firstMonth): whether it is on the screen, and how it got there. Its
 * screens are a chunk of their own, and it counts as open only once they are here, so the app is
 * never put aside for something that did not load.
 *
 * It opens by itself on a browser's first visit (core/firstVisit.ts), while the app starts under it.
 * A page that loads again in the middle, as a phone does with a tab it had put away, goes on at the
 * step it was on.
 */
import { createSignal } from 'solid-js'
import { cameForAPage, isFirstVisit } from './firstVisit'
import { withinTime } from './loadFailure'
import type { Component } from 'solid-js'

export interface FirstMonthProps {
  /** Opens profiles the way the rest of the app does (App.tsx). */
  selectProfiles: (ids: number[]) => void
}

interface Opened {
  screens: Component<FirstMonthProps>
  /** Nobody asked for it: Back from its first step leaves the page, as it would without the month. */
  byItself: boolean
}

const [opened, setOpened] = createSignal<Opened | null>(null)
const [coming, setComing] = createSignal(false)

/** The screens, while they are open. */
export const firstMonth = () => opened()?.screens ?? null
export const firstMonthCameByItself = () => opened()?.byItself ?? false

/** It is about to open by itself: the boot screen stays, so the Dashboard is never seen before it. */
export const firstMonthComing = coming

/** sessionStorage: the step this tab's month is on, for a page that loads again. */
const STEP_KEY = 'first_month_step'

export function keptFirstMonthStep(): number | null {
  try {
    const kept = Number.parseInt(sessionStorage.getItem(STEP_KEY) ?? '', 10)
    return Number.isNaN(kept) ? null : kept
  } catch {
    return null
  }
}

/** Keeps the step, or forgets that there was a month with null. */
export function keepFirstMonthStep(step: number | null): void {
  try {
    if (step === null) sessionStorage.removeItem(STEP_KEY)
    else sessionStorage.setItem(STEP_KEY, String(step))
  } catch {
    /* no storage: a page that loads again opens on the Dashboard */
  }
}

/** How long the boot screen waits for the screens. After that the Dashboard is the better start. */
const COMES_WITHIN = 5000

export async function openFirstMonth(byItself = false): Promise<void> {
  const { default: screens } = await withinTime(
    import('../features/firstMonth/FirstMonth'),
    byItself ? COMES_WITHIN : undefined
  )
  setOpened({ screens, byItself })
}

export function closeFirstMonth(): void {
  keepFirstMonthStep(null)
  setOpened(null)
}

/**
 * Before a local-first start reads its profiles, which puts the example data into a browser that has
 * none: opens the month on a first visit. It answers as soon as that is known, and the app starts
 * while the screens load. Should they not come, the Dashboard is there as ever.
 */
export async function greetFirstVisit(): Promise<void> {
  // A link to a page, opened in a tab that was in the month, is for that page.
  if (cameForAPage()) keepFirstMonthStep(null)
  if (keptFirstMonthStep() === null && !(await isFirstVisit())) return
  setComing(true)
  void openFirstMonth(true)
    .catch(() => {
      keepFirstMonthStep(null)
    })
    .finally(() => {
      setComing(false)
    })
}
