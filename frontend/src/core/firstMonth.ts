/**
 * The example month a first visit opens on (features/firstMonth): whether it is on the screen. Its
 * screens are a chunk of their own, and it counts as open only once they are here, so the app is
 * never put aside for something that did not load.
 */
import { createSignal } from 'solid-js'
import { withinTime } from './loadFailure'
import type { Component } from 'solid-js'

export interface FirstMonthProps {
  /** Opens profiles the way the rest of the app does (App.tsx). */
  selectProfiles: (ids: number[]) => void
}

const [screen, setScreen] = createSignal<Component<FirstMonthProps> | null>(null)

/** The screens, while they are open. */
export const firstMonth = screen

export async function openFirstMonth(): Promise<void> {
  const { default: FirstMonth } = await withinTime(import('../features/firstMonth/FirstMonth'))
  setScreen(() => FirstMonth)
}

export const closeFirstMonth = (): void => {
  setScreen(null)
}
