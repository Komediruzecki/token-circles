/**
 * Shared toast store — signal-based, no DOM manipulation needed.
 *
 * Toasts are pushed from anywhere and rendered by ToastContainer. Use a `channel` for any toast
 * a flow can raise repeatedly (the app-update notice, save confirmations): showing a channelled
 * toast first evicts the previous one on that channel, so a category can never stack up the
 * screen. `action` puts one button in the toast for the rare message that asks for a decision
 * ("Reload"); clicking it always dismisses the toast as well.
 *
 * The rule while a sheet is open: news that nobody in the sheet asked for (a badge, a print, a new
 * version) waits until the last sheet is shut, and everything else, what answers a press, a save or
 * a failure, comes at once, clear of the sheet's title and its cross. A caller says that its message
 * is news with `waits`; where the others stand is ToastContainer's.
 */
import { createEffect, createMemo, createRoot, createSignal, onCleanup } from 'solid-js'
import { openSheets, watchSheets } from '../utils/openSheet'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastItem {
  id: number
  message: string
  type: 'success' | 'error' | 'info' | 'warning'
  /**
   * Optional subject rendered as a coloured prefix ON the message — same size, same line, not a
   * heading. Omit it for nearly everything; set it only when the toast belongs to something the
   * reader recognises on sight ("Update"). A word derived from the type says nothing the icon
   * and colour do not already say.
   */
  title?: string
  /** Optional action button (e.g. "Reload") rendered in the toast. */
  action?: ToastAction
  /** A second button, before `action`: "Show" beside "Undo". */
  also?: ToastAction
  /** See module docs — showing a toast on a channel evicts the previous one on that channel. */
  channel?: string
}

export type ToastOptions = Pick<ToastItem, 'title' | 'action' | 'also' | 'channel'> & {
  /** Override how long the toast stays visible. Non-finite or non-positive values fall back
   *  to the type's default — there is deliberately no "sticky" toast. */
  durationMs?: number
  /** News that can wait: while a sheet is open it is held back, and it comes when the last one is
   *  shut, for its whole time. Given a function, only if that still says true then: its subject
   *  may have gone. */
  waits?: true | (() => boolean)
}

/** Warnings and errors linger longer: important feedback should not be missable. */
const DEFAULT_DURATION_MS: Record<ToastItem['type'], number> = {
  info: 5000,
  success: 5000,
  warning: 8000,
  error: 10000,
}

/** A burst of toasts must never grow past the viewport: oldest are dropped, newest kept. */
const MAX_TOASTS = 4

let nextId = 0

/** A message that can wait, and what it takes to show it again. */
interface News {
  item: ToastItem
  duration: number
  still: () => boolean
}

/** The news on screen, by id: it is held back too when a sheet opens over it. */
const news = new Map<number, News>()

const { toasts, setToasts, held, setHeld } = createRoot(() => {
  const [toasts, setToasts] = createSignal<ToastItem[]>([])
  /** The news that waits for the sheets to be shut, oldest first. */
  const [held, setHeld] = createSignal<News[]>([])
  // The page is looked at only while there is news, on screen or waiting.
  const anyNews = createMemo(() => held().length > 0 || toasts().some(({ id }) => news.has(id)))
  createEffect(() => {
    if (anyNews()) onCleanup(watchSheets(keepNewsOffSheets))
  })
  return { toasts, setToasts, held, setHeld }
})

export { toasts }

/** Pending auto-dismiss timers, so eviction and manual dismissal cancel them. */
const timers = new Map<number, ReturnType<typeof setTimeout>>()

/** Takes the news off the screen when a sheet has opened, and shows it when the last is shut. */
function keepNewsOffSheets(): void {
  if (openSheets().length > 0) {
    const covering = toasts().flatMap(({ id }) => news.get(id) ?? [])
    if (covering.length === 0) return
    setHeld((before) => [...before, ...covering])
    for (const { item } of covering) removeToast(item.id)
    return
  }
  const waited = held()
  if (waited.length === 0) return
  setHeld([])
  for (const one of waited) {
    if (!one.still()) continue
    news.set(one.item.id, one)
    show(one.item, one.duration)
  }
}

export function addToast(
  message: string,
  type: ToastItem['type'] = 'info',
  opts?: ToastOptions
): void {
  const id = ++nextId
  if (opts?.channel) removeToastsByChannel(opts.channel)
  // Fields picked explicitly — a spread would smuggle durationMs onto the stored item, a
  // property the ToastItem type says cannot exist.
  const item: ToastItem = {
    id,
    message,
    type,
    title: opts?.title,
    action: opts?.action,
    also: opts?.also,
    channel: opts?.channel,
  }
  const requested = opts?.durationMs
  const duration =
    typeof requested === 'number' && Number.isFinite(requested) && requested > 0
      ? requested
      : DEFAULT_DURATION_MS[type]
  const waits = opts?.waits
  if (waits !== undefined) {
    const one: News = { item, duration, still: waits === true ? () => true : waits }
    if (openSheets().length > 0) {
      setHeld((before) => [...before, one])
      return
    }
    news.set(id, one)
  }
  show(item, duration)
}

function show(item: ToastItem, duration: number): void {
  const dropped: ToastItem[] = []
  setToasts((prev) => {
    const next = [...prev, item]
    dropped.push(...next.slice(0, Math.max(0, next.length - MAX_TOASTS)))
    return next.slice(-MAX_TOASTS)
  })
  for (const toast of dropped) removeToast(toast.id)
  timers.set(
    item.id,
    setTimeout(() => {
      removeToast(item.id)
    }, duration)
  )
}

/**
 * The channel of the notice that asks this tab to reload: a deploy landed (appVersion), or another
 * tab's newer build took the local database (storage/connectionNotices). One channel, so the two
 * replace each other instead of stacking two Reload buttons.
 */
export const UPDATE_TOAST_CHANNEL = 'app-update'

/** True while a toast on this channel is on screen — lets a caller re-announce only after
 *  its previous notice expired instead of restarting a visible one. */
export function hasToastOnChannel(channel: string): boolean {
  return toasts().some((t) => t.channel === channel)
}

/** True while news on this channel waits for a sheet to be shut. */
export function waitsForSheet(channel: string): boolean {
  return held().some(({ item }) => item.channel === channel)
}

/** Remove a toast immediately — the close button, or an action that was taken. */
export function removeToast(id: number): void {
  const timer = timers.get(id)
  if (timer !== undefined) clearTimeout(timer)
  timers.delete(id)
  news.delete(id)
  setToasts((prev) => prev.filter((t) => t.id !== id))
}

/** Remove every toast on a channel, one that waits too — for a state that stood down before the
 *  user acted. */
export function removeToastsByChannel(channel: string): void {
  if (waitsForSheet(channel)) setHeld((all) => all.filter(({ item }) => item.channel !== channel))
  for (const t of toasts()) {
    if (t.channel === channel) removeToast(t.id)
  }
}
