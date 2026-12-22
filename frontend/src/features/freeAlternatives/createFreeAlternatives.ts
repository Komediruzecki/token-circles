/**
 * The free alternatives to one subscription, for the sheet it is open in: the drawer on Bills and
 * the editor the Dashboard opens. The sheet draws the row (FreeAlternativesRow) while `answers()`
 * has something, and the list in place of its own content while `shown()`.
 *
 * The index and the list are one chunk, fetched the first time a subscription is opened. It is the
 * same file for everyone, so the request does not say which subscription it was for. A chunk that
 * does not load (offline before the first time, or gone after a deploy) means no row: it never
 * reloads the page, which would throw away what is typed in the editor.
 */
import { createEffect, createMemo, createResource, createSignal, on } from 'solid-js'
import { yearlyCost } from '../../../../shared/subscriptionMath'
import { answered } from '../../core/answered'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { holdChunkReload } from '../../core/bootRecovery'
import { localToday } from '../../utils/period'
import type { Component } from 'solid-js'
import type { AlternativeAnswers } from '../../../../shared/freeAlternatives'
import type * as ListChunk from './FreeAlternativesList'

/** The id of the list's title, which the sheet is labelled by while the list is drawn. */
export const FREE_ALTERNATIVES_TITLE = 'free-alternatives-title'

/** The subscription a sheet is open on. */
export interface SubscriptionInSheet {
  id: number
  name: string
  amount: number
  frequency?: string | null | undefined
  paused: boolean
}

export interface FreeAlternativesOfSheet {
  /** What labels the sheet: `own`, its own title's id, or the list's. */
  labelledBy: (own: string) => string
  /** What the row and the list say, or null for no row. */
  answers: () => AlternativeAnswers | null
  /** The list, once its chunk is here. */
  List: () => Component<ListChunk.FreeAlternativesListProps> | undefined
  /** What the bill costs a year in the person's currency, or null while it is paused. */
  yearly: () => string | null
  /** Whether the list is drawn instead of the sheet's own content. */
  shown: () => boolean
  show: () => void
  back: () => void
  /** The scrolling box of the sheet, whose place is kept while the list is read. */
  holdSheet: (sheet: HTMLElement) => void
  /** The row's button, where focus returns. */
  holdRow: (row: HTMLElement) => void
}

type Chunk = typeof ListChunk

/** The list's chunk. One that fails is read by `answered` as not there, which is no row. */
function load(): Promise<Chunk> {
  const request = import('./FreeAlternativesList')
  holdChunkReload(request)
  return request
}

export function createFreeAlternatives(
  subscription: () => SubscriptionInSheet | null
): FreeAlternativesOfSheet {
  const [shown, setShown] = createSignal(false)
  let sheet: HTMLElement | undefined
  let row: HTMLElement | undefined
  let sheetWasAt = 0

  const [chunk] = createResource(() => subscription() !== null, load)

  const answers = createMemo(() => {
    const sub = subscription()
    if (!sub) return null
    return answered(chunk)?.freeAlternativesFor(sub.name, localToday()) ?? null
  })

  const yearly = () => {
    const sub = subscription()
    if (!sub || sub.paused) return null
    return formatCurrency(yearlyCost(Math.abs(sub.amount), sub.frequency), getLocalCurrency())
  }

  const listed = () => shown() && answers() !== null

  // Another subscription in the same sheet, or none, starts on the sheet's own content. A memo, so
  // the same one read again is no change: the list stays open over a reload of the bills.
  const id = createMemo(() => subscription()?.id)
  createEffect(on(id, () => setShown(false), { defer: true }))

  return {
    labelledBy: (own) => (listed() ? FREE_ALTERNATIVES_TITLE : own),
    answers,
    List: () => answered(chunk)?.default,
    yearly,
    shown: listed,
    show: () => {
      sheetWasAt = sheet?.scrollTop ?? 0
      setShown(true)
      if (sheet) sheet.scrollTop = 0
    },
    back: () => {
      setShown(false)
      if (sheet) sheet.scrollTop = sheetWasAt
      row?.focus({ preventScroll: true })
    },
    holdSheet: (el) => (sheet = el),
    holdRow: (el) => (row = el),
  }
}
