/**
 * The year on the person's calendar, kept true on a page that stays open: at their midnight, and
 * whenever the page or the window comes back into view (a sleeping device runs no timers).
 */
import { createEffect, createSignal, onCleanup } from 'solid-js'
import { localToday } from '../../utils/period'
import { payYear } from './payForm'
import type { Accessor } from 'solid-js'

export function useLocalYear(active: Accessor<boolean>): Accessor<number> {
  const now = () => payYear(localToday())
  const [year, setYear] = createSignal(now())
  createEffect(() => {
    if (!active()) return
    let midnight: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      setYear(now())
      clearTimeout(midnight)
      const today = new Date()
      const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
      midnight = setTimeout(look, next.getTime() - today.getTime())
    }
    look()
    document.addEventListener('visibilitychange', look)
    onCleanup(() => {
      clearTimeout(midnight)
      document.removeEventListener('visibilitychange', look)
    })
  })
  return year
}
