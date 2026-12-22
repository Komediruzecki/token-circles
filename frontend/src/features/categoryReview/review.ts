/**
 * The state of a category review: the payees whose rows came without a category, what the app
 * offers for each, and what the person picks. The list (CategoryReview.tsx) and Go through
 * (CategoryDeck.tsx) both draw this one state, so a pick made in either shows in the other.
 *
 * It holds no idea of where the rows are: an import's preview gives it the dry run's answer and
 * sends the picks with the import (features/import/importFlow.ts).
 */
import { createMemo, createSignal } from 'solid-js'
import type { Accessor } from 'solid-js'
import type {
  CategoryChoice,
  CategoryOffer,
  OfferedCategory,
  RowFiling,
} from '../../../../shared/filing/planFiling'

/** A category the person can pick: one the profile has, or one the import would make. */
export interface PickableCategory {
  id: number | null
  name: string
  type: string | null
  icon?: string | null
}

/** One payee's rows, picked for together. */
export interface ReviewPayee {
  /** Names it for as long as the preview shows it; what a pick is kept under. */
  key: string
  payee: string
  type: RowFiling['type']
  rows: RowFiling[]
  /** The sheet's own catch-all word ("Other"), where every row has it. */
  given: string | null
  /** What the app files the rows under by itself; null for a payee left open. */
  filed: CategoryOffer | null
  offers: CategoryOffer[]
  /** One press may file it, with others, under its first offer. */
  ready: boolean
}

const MAX_OFFERS = 3

/** One name for a category wherever it comes from: an offer, a pick or the profile's list. */
export const keyOfCategory = (category: OfferedCategory | PickableCategory): string =>
  'id' in category && category.id !== null
    ? `#${category.id}`
    : `=${category.name.trim().toLowerCase()}`

/** The name of a pick, as its category is named now. */
export function pickName(pick: CategoryChoice, categories: readonly PickableCategory[]): string {
  if ('none' in pick) return 'No category'
  if ('name' in pick) return pick.name
  return categories.find((category) => category.id === pick.id)?.name ?? ''
}

/** The amounts of its rows by currency, the first row's first. */
export function totalsOf(payee: ReviewPayee): { currency: string; amount: number }[] {
  const totals = new Map<string, number>()
  for (const { currency, amount } of payee.rows) {
    totals.set(currency, (totals.get(currency) ?? 0) + amount)
  }
  return [...totals].map(([currency, amount]) => ({ currency, amount }))
}

const spent = (payee: ReviewPayee): number =>
  payee.rows.reduce((sum, { amount }) => sum + Math.abs(amount), 0)

/** The rows by payee: the open ones, the likeliest to be done in one tap first, and the filed. */
export function payeesOf(rows: Iterable<RowFiling>): { open: ReviewPayee[]; filed: ReviewPayee[] } {
  const payees = new Map<string, ReviewPayee>()
  for (const row of rows) {
    // One payee's rows can be told apart by their amount alone, so those the app files are kept
    // from those it leaves open.
    const key = row.filed ? `${row.payeeKey}|${keyOfCategory(row.filed.category)}` : row.payeeKey
    const payee = payees.get(key)
    if (!payee) {
      payees.set(key, { ...row, key, rows: [row], offers: [...row.offers] })
      continue
    }
    payee.rows.push(row)
    if (payee.given !== row.given) payee.given = null
    const first = payee.offers[0]
    const same =
      first &&
      row.offers[0] &&
      keyOfCategory(first.category) === keyOfCategory(row.offers[0].category)
    if (!row.ready || !same) payee.ready = false
    for (const offer of row.offers) {
      if (payee.offers.length >= MAX_OFFERS) break
      const offered = keyOfCategory(offer.category)
      if (!payee.offers.some(({ category }) => keyOfCategory(category) === offered)) {
        payee.offers.push(offer)
      }
    }
  }
  const all = [...payees.values()]
  return {
    open: all
      .filter((payee) => payee.filed === null)
      .sort(
        (a, b) =>
          Number(b.ready) - Number(a.ready) ||
          Number(b.offers.length > 0) - Number(a.offers.length > 0) ||
          spent(b) - spent(a)
      ),
    // A keyword is the likelier to be wrong: a guess about everyone's shops.
    filed: all
      .filter((payee) => payee.filed !== null)
      .sort(
        (a, b) =>
          Number(b.filed!.reason.by === 'keyword') - Number(a.filed!.reason.by === 'keyword') ||
          b.rows.length - a.rows.length
      ),
  }
}

export type CategoryReviewState = ReturnType<typeof createCategoryReview>

/**
 * How many payees one press files at most. Each with its category, they and the button under them
 * fit a small phone's screen: the button never files a row that is out of sight.
 */
export const PER_PRESS = 5

export function createCategoryReview(rows: Accessor<Iterable<RowFiling>>) {
  const [picks, setPicks] = createSignal<ReadonlyMap<string, CategoryChoice>>(new Map())
  const [declined, setDeclined] = createSignal<ReadonlySet<string>>(new Set())
  const [presses, setPresses] = createSignal<readonly (readonly string[])[]>([])
  /**
   * Every row that has stood open in this review, by what it says: its place changes when another
   * file joins the import, and rows that say the same are filed the same.
   */
  const stoodOpen = new Set<string>()
  const said = ({ payeeKey, date, amount, description }: RowFiling) =>
    [payeeKey, date, amount, description].join('|')
  /**
   * The payees of the last answer. The preview is read again a moment after it shows and with every
   * tick, and the lists are keyed by these objects: one that reads the same keeps its own, so its
   * card stays where it is, with the finger and the focus on it.
   */
  let last = new Map<string, { payee: ReviewPayee; reads: string }>()
  const payees = createMemo(() => {
    const read = payeesOf(rows())
    const next: typeof last = new Map()
    const kept = (payee: ReviewPayee): ReviewPayee => {
      const reads = JSON.stringify(payee)
      const was = last.get(payee.key)
      const now = was?.reads === reads ? was : { payee, reads }
      next.set(payee.key, now)
      return now.payee
    }
    const now = { open: read.open.map(kept), filed: read.filed.map(kept) }
    last = next
    for (const payee of now.open) for (const row of payee.rows) stoodOpen.add(said(row))
    return now
  })
  const open = () => payees().open

  /**
   * The pick made for these rows while they were open, when the app files them now, after a rule
   * changed say: what the person said stands. Never for rows the app filed all along: one payee's
   * can be filed in part, by their amount, and the pick was for the rest.
   */
  const carried = (payee: ReviewPayee): CategoryChoice | undefined =>
    payee.filed && !declined().has(payee.key) && payee.rows.every((row) => stoodOpen.has(said(row)))
      ? picks().get(payee.rows[0]!.payeeKey)
      : undefined
  /** The person's pick for a payee. */
  const pickOf = (payee: ReviewPayee): CategoryChoice | null =>
    picks().get(payee.key) ?? carried(payee) ?? null

  const left = createMemo(() => open().filter((payee) => pickOf(payee) === null))

  /** The payees one press could file, picked or not. One alone needs no button of its own. */
  const ready = createMemo(() => {
    const all = open().filter((payee) => payee.ready && payee.offers.length > 0)
    return all.length > 1 ? all : []
  })
  const others = createMemo(() => {
    const apart = new Set(ready())
    return open().filter((payee) => !apart.has(payee))
  })
  /** Whether the button may still file it: not picked, and not taken back by the person. */
  const waits = (payee: ReviewPayee) => pickOf(payee) === null && !declined().has(payee.key)
  /**
   * The payees the button files: the first group with one left. Groups are fixed, so filing one of
   * its payees by hand never brings an unseen one under the finger.
   */
  const group = createMemo(() => {
    const all = ready()
    const first = all.findIndex(waits)
    if (first < 0) return []
    const start = first - (first % PER_PRESS)
    return all.slice(start, start + PER_PRESS).filter(waits)
  })
  /** The groups up to the last one the person got to. */
  const shown = createMemo(() => {
    const all = ready()
    const next = group()[0]
    const reached = Math.max(
      next ? all.indexOf(next) : 0,
      all.findLastIndex((payee) => !waits(payee))
    )
    return all.slice(0, reached - (reached % PER_PRESS) + PER_PRESS)
  })

  const change = (edit: (next: Map<string, CategoryChoice>) => void) => {
    const next = new Map(picks())
    edit(next)
    setPicks(next)
  }

  /** The picks by row index, as an import sends them. */
  const byRow = createMemo((): ReadonlyMap<number, CategoryChoice> => {
    const choices = new Map<number, CategoryChoice>()
    if (picks().size === 0) return choices
    for (const payee of [...payees().open, ...payees().filed]) {
      const pick = pickOf(payee)
      if (pick) for (const { index } of payee.rows) choices.set(index, pick)
    }
    return choices
  })

  return {
    open,
    filed: () => payees().filed,
    /** The open payees with no pick yet. */
    left,
    /** The payees the button is for, as far as the list shows them, and the ones after them. */
    shown,
    hidden: () => ready().length - shown().length,
    /** The payees the button files now. */
    group,
    /** Every other open payee. */
    others,
    pickOf,
    pick: (payee: ReviewPayee, choice: CategoryChoice) => {
      change((next) => next.set(payee.key, choice))
    },
    /** Back to open, or to what the app files it under. The button leaves it alone from here. */
    unpick: (payee: ReviewPayee) => {
      const { payeeKey } = payee.rows[0]!
      change((next) => {
        next.delete(payee.key)
        // One carried over goes with it, unless it is still the pick for the payee's open rows.
        if (carried(payee) && !open().some(({ key }) => key === payeeKey)) next.delete(payeeKey)
      })
      setDeclined(new Set([...declined(), payee.key]))
    },
    /** Files the group, each under its first offer. */
    pickGroup: () => {
      const taken = group()
      if (taken.length === 0) return
      change((next) => {
        for (const { key, offers } of taken) {
          next.set(key, { ...choiceOf(offers[0]!.category), accepted: true })
        }
      })
      setPresses([...presses(), taken.map(({ key }) => key)])
    },
    /**
     * The press whose last payee this is, to be taken back whole: how many of its payees are still
     * filed by it. One picked again since is the person's own pick, and stays.
     */
    pressAt: (payee: ReviewPayee): { count: number; undo: () => void } | null => {
      const press = presses().find((keys) => keys[keys.length - 1] === payee.key)
      const filed = press?.filter((key) => picks().get(key)?.accepted) ?? []
      if (!press || filed.length === 0) return null
      return {
        count: filed.length,
        undo: () => {
          change((next) => {
            for (const key of filed) next.delete(key)
          })
          setPresses(presses().filter((one) => one !== press))
        },
      }
    },
    byRow,
    reset: () => {
      stoodOpen.clear()
      setPicks(new Map())
      setDeclined(new Set<string>())
      setPresses([])
    },
  }
}

export const choiceOf = (category: OfferedCategory | PickableCategory): CategoryChoice =>
  'id' in category && category.id !== null ? { id: category.id } : { name: category.name }
