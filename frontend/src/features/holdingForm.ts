/**
 * The Portfolio page's form for a holding, a new one or an edit, written down once: its values, the
 * check it runs before sending, the calls, and the toast that says it worked.
 * portfolioRedesign/HoldingDialog.tsx draws it.
 *
 * The check is the one both runtimes run (shared/holdingSchema.ts), so a blank ticker, shares of
 * zero or a price that is not a number is said at its question, in the same words, before anything
 * is sent.
 *
 * A buy of a ticker already held can be merged into that holding at the average price: the form asks
 * (`with_held`) as soon as the ticker names one. The merged shares and price are worked out here,
 * rounded (toHoldingPrecision), and the runtime checks them as an edit of that holding: a refusal of
 * the merge is marked at the field it names.
 *
 * Shares and the price are quantities (core/typedNumber.ts): "1,5" and "1.500" are one and a
 * half, and "1.250.000" is grouped. An edit opens with them to fifteen significant digits, written out: a
 * holding stored with a sum's float error (0.30000000000000004 shares) opens as 0.3, and one stored
 * with more decimals than a merge keeps (1.123456789123 shares) opens, and is sent back, as stored.
 */
import { createSignal } from 'solid-js'
import {
  checkHoldingCreate,
  checkHoldingEdit,
  toHoldingPrecision,
} from '../../../shared/holdingSchema'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { apiPost, apiPut, formatCurrency, showToast } from '../core/api'
import { activeProfileId } from '../core/apiProfileScope'
import { readQuantity, typedQuantity, writeHolding } from '../core/typedNumber'
import { HOLDING_FORM } from './holdingForm.messages'
import type { HoldingInput } from '../../../shared/holdingSchema'
import type { Form } from '../components/form'
import type { PortfolioHolding } from '../types/models'

export interface HoldingFormValues {
  ticker: string
  shares: string
  purchase_price: string
  purchase_date: string
  notes: string
  /** What becomes of a buy of a ticker one holds already: 'merge' or 'separate'. '' while it isn't said. */
  with_held: string
}

/** A holding as the page lists it, to open it for editing or merge a buy into it. */
export type HeldHolding = Pick<
  PortfolioHolding,
  'id' | 'ticker' | 'shares' | 'purchase_price' | 'purchase_date' | 'notes' | 'profile_id'
>

export type HoldingForm = Form<HoldingFormValues> & {
  /** The holding being edited, or null while the form is closed or adding one. */
  editing: () => HeldHolding | null
  /** Whether the dialog is open, for a new holding or an edit. */
  isOpen: () => boolean
  /** Open the dialog for a new holding. */
  openNew: () => void
  /** Open the dialog on `holding`, with its values. */
  openEdit: (holding: HeldHolding) => void
  /** Close it, sending nothing. */
  close: () => void
  /** The holding of the ticker typed that the buy can be merged into. None in an edit. */
  held: () => HeldHolding | undefined
  /** What the shares typed cost at the price typed, or null while one of the two can't be read. */
  cost: () => number | null
  /** What the buy and `held` make together, or null while there is nothing to work out. */
  together: () => Merged | null
}

type Merged = Pick<HoldingInput, 'shares' | 'purchase_price' | 'purchase_date'>

export interface HoldingFormOptions {
  /**
   * The holdings on the page. A buy of a ticker the active profile holds among them is offered as
   * a merge. The household view lists other profiles' holdings too, but a buy is written to the
   * active profile, so a merge into one of theirs would answer that the holding does not exist.
   */
  holdings: () => readonly HeldHolding[]
}

const BLANK: HoldingFormValues = {
  ticker: '',
  shares: '',
  purchase_price: '',
  purchase_date: '',
  notes: '',
  with_held: '',
}

/** The body the dialog sends. */
export function holdingBody(values: HoldingFormValues): Record<string, unknown> {
  return {
    ticker: values.ticker.trim().toUpperCase(),
    shares: typedQuantity(values.shares),
    purchase_price: typedQuantity(values.purchase_price),
    purchase_date: values.purchase_date,
    notes: values.notes,
  }
}

/** What merging `buy` into `held` makes of it: the shares added up, at the average price paid. */
export function mergedHolding(held: HeldHolding, buy: Merged): Merged {
  const shares = held.shares + buy.shares
  const cost = held.purchase_price * held.shares + buy.purchase_price * buy.shares
  return {
    shares: toHoldingPrecision(shares),
    purchase_price: toHoldingPrecision(cost / shares),
    // The earliest purchase date across the merged buys.
    purchase_date:
      held.purchase_date && held.purchase_date < buy.purchase_date
        ? held.purchase_date
        : buy.purchase_date,
  }
}

export function createHoldingForm(options: HoldingFormOptions): HoldingForm {
  const [editing, setEditing] = createSignal<HeldHolding | null>(null)
  const [isOpen, setOpen] = createSignal(false)

  const heldOf = (values: HoldingFormValues): HeldHolding | undefined => {
    const ticker = values.ticker.trim().toUpperCase()
    const profile = activeProfileId()
    return editing() || ticker === ''
      ? undefined
      : options
          .holdings()
          .find((one) => one.profile_id === profile && one.ticker.toUpperCase() === ticker)
  }

  const form = createForm<HoldingFormValues>({
    initial: BLANK,
    check: (values) => {
      const stored = editing()
      const body = holdingBody(values)
      const wrong = fieldErrorsOf(
        stored ? checkHoldingEdit(body, stored) : checkHoldingCreate(body)
      )
      if (heldOf(values) && values.with_held === '') wrong.with_held = HOLDING_FORM.choose
      return wrong
    },
    send: async (values) => {
      const body = holdingBody(values)
      const ticker = String(body.ticker)
      const stored = editing()
      if (stored) {
        await apiPut(`/api/portfolio/holdings/${stored.id}`, body)
        showToast(HOLDING_FORM.saved({ ticker }), 'success')
        return
      }
      const buy = checkHoldingCreate(body)
      const held = heldOf(values)
      if (buy.ok && held && values.with_held === 'merge') {
        const merged = mergedHolding(held, buy.value)
        await apiPut(`/api/portfolio/holdings/${held.id}`, merged)
        const price = formatCurrency(merged.purchase_price)
        showToast(HOLDING_FORM.merged(merged.shares, { ticker, price }), 'success')
        return
      }
      await apiPost('/api/portfolio/holdings', body)
      showToast(HOLDING_FORM.added({ ticker }), 'success')
    },
    saved: () => {
      close()
    },
    failure: () => HOLDING_FORM.failure,
  })

  /** The shares and the price typed, once both can be read. */
  const typed = () => {
    const shares = readQuantity(form.values.shares) ?? 0
    const purchase_price = readQuantity(form.values.purchase_price) ?? 0
    return shares > 0 && purchase_price > 0
      ? { shares, purchase_price, purchase_date: form.values.purchase_date }
      : null
  }
  const held = () => heldOf(form.values)
  const cost = () => {
    const buy = typed()
    return buy && buy.shares * buy.purchase_price
  }
  const together = () => {
    const [buy, into] = [typed(), held()]
    return buy && into ? mergedHolding(into, buy) : null
  }

  const openNew = () => {
    setEditing(null)
    form.reset(BLANK)
    setOpen(true)
  }
  const openEdit = (holding: HeldHolding) => {
    setEditing({ ...holding })
    form.reset({
      ticker: holding.ticker,
      shares: writeHolding(holding.shares),
      purchase_price: writeHolding(holding.purchase_price),
      purchase_date: holding.purchase_date,
      notes: holding.notes || '',
      with_held: '',
    })
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    setEditing(null)
    form.reset(BLANK)
  }

  return Object.assign(form, { editing, isOpen, openNew, openEdit, close, held, cost, together })
}
