/**
 * Mounted once in App: refreshes the badges on profile change and, debounced, after any data
 * change the api client reports; renders the badges panel.
 */
import { createEffect, on, onCleanup, onMount } from 'solid-js'
import { DATA_CHANGED_EVENT, evaluateSoon, forgetSoon } from '../core/achievementsStore'
import { useAppState } from '../core/appStore'
import type { JSX } from 'solid-js'

export default function AchievementsHost(): JSX.Element {
  const state = useAppState()
  createEffect(
    on([() => state.profileVersion, () => state.currentProfile?.id], ([, id]) => {
      if (id !== undefined && id !== null) evaluateSoon()
    })
  )
  onMount(() => {
    window.addEventListener(DATA_CHANGED_EVENT, evaluateSoon)
  })
  onCleanup(() => {
    window.removeEventListener(DATA_CHANGED_EVENT, evaluateSoon)
    forgetSoon()
  })
  return null
}
