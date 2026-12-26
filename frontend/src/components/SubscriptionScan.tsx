/**
 * SubscriptionScan: review UI over the subscription auto-detection engine.
 * Scans the profile's transactions for catalogue/brand charges ("Netflix",
 * "Google One", "Claude", ...) and proposes them as subscriptions with the
 * detected price and cadence, each row editable and individually selectable.
 * Regular payments to a payee with no such name (features/recurringPayments.ts) are proposed under
 * the payee's name, with "Regular" under it, and added in the category their charges are
 * filed under: as a bill for a home, a loan or a child, else as a subscription.
 *
 * A row is a tick, the name on one line, the price, the period and how many charges are behind it
 * (ScanCharges.tsx). What is done to a find once in a while ("This is a loan payment", "Link to a
 * bill", "Not Rent") is in the menu in its corner.
 *
 * Two faces of the same panel:
 *   - `SubscriptionScanPanel`: embeddable (onboarding wizard step, modal body).
 *   - `SubscriptionScanModal`: overlay wrapper for the Bills and Import pages.
 *
 * The panel is a form-kit form (components/form): each row's price is a field, named by the
 * row, and checked by the rules both runtimes run for a bill (shared/billSchema.ts). A price they
 * refuse is said under its row, in their words, with focus on it, and nothing is sent; one the
 * runtime refuses is marked there too, while the rest are added. A refusal no price can fix is said
 * in the notice, naming the subscription. Both used to be a toast, with nothing marked, and the
 * price field dropped any letter typed into it.
 *
 * While it adds, the form is busy (`aria-busy`) and nothing on it is disabled: a disabled control
 * drops the focus to the page, and Enter in a price used to leave a keyboard user there. A tick or
 * a new scan is `aria-disabled` and does nothing until the add is done, as the Add button does.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js'
import { CHARGE_TAKEN } from '../../../shared/billPayments'
import { BILL_NAME_MAX, checkBillCreate } from '../../../shared/billSchema'
import { BANK_IMPORT_HASH } from '../../../shared/importRoute'
import { matchesPayeePattern } from '../../../shared/payeeText'
import {
  keptPattern,
  payeeWordSample,
  payeeWordStats,
  wordsRefusal,
} from '../../../shared/payeeWords'
import { PAYEE_WORDS_MESSAGES } from '../../../shared/payeeWords.messages'
import { createdRow } from '../core/afterLostAnswer'
import {
  apiGet,
  apiPost,
  apiPut,
  formatCurrency,
  getLocalCurrency,
  listRows,
  showToast,
} from '../core/api'
import { ApiError, plainMessage } from '../core/apiError'
import { activeProfileId } from '../core/apiProfileScope'
import { moneyAccounts } from '../core/moneyAccounts'
import { monthlyEquivalent } from '../core/subscriptionMath'
import { typedAmount } from '../core/typedNumber'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { linksOf } from '../features/billLinks'
import BrandGlyph from '../features/BrandGlyph'
import { parseDay } from '../features/chargePatterns'
import { LoanIcon } from '../features/loans/LoanIcon'
import { LoanPaymentPick } from '../features/loans/LoanPaymentAction'
import { matchBrand } from '../features/subscriptionBrands'
import {
  anchorChargeForRow,
  detectSubscriptions,
  dueDateForRow,
  normalizeMerchantText,
  periodUnknown,
  recentForScan,
  worthTracking,
} from '../features/subscriptionDetection'
import { dayText } from '../utils/dayText'
import { dialogFocusWhile } from '../utils/dialogFocus'
import { localToday } from '../utils/period'
import { createForm, FormNotice, SubmitButton } from './form'
import { menuIcon } from './menuIcon'
import { OrbitSpinner } from './OrbitSpinner'
import OverflowMenu from './OverflowMenu'
import { refusedMessages } from './refusedSubscriptions'
import { ChargesToggle, ScanCharges } from './ScanCharges'
import { ScanIcon } from './ScanIcon'
import { SCAN } from './SubscriptionScan.messages'
import styles from './SubscriptionScan.module.css'
import type { JSX } from 'solid-js'
import type { KindedCategory } from '../../../shared/guidance/kinds'
import type { PayeeWordStats } from '../../../shared/payeeWords'
import type { FieldErrors } from '../../../shared/refusal'
import type { ChargesPick, PaymentCharge } from '../features/loans/loanPaymentCharges'
import type { BillRef } from '../features/scanTracking'
import type {
  DetectableTransaction,
  DetectedFrequency,
  DetectedSubscription,
  ExistingBillLike,
} from '../features/subscriptionDetection'
import type { OverflowMenuItem } from './OverflowMenu'
import type { RefusedSubscription } from './refusedSubscriptions'

/** A bill as GET /api/bills answers it: its name, and what says whether a find is its payee's. */
type BillRow = ExistingBillLike

interface CategoryRow extends KindedCategory {
  id: number
  name: string
  type: string
  /** Both runtimes answer it; a row without one is taken as the current profile's. */
  profile_id?: number | null
}

interface AccountRow {
  id: number
  name: string
  type?: string
}

interface ChargeRow extends DetectableTransaction {
  /** Both runtimes answer it; a row without one is taken as the current profile's. */
  profile_id?: number | null
}

/**
 * The rows of `profile`, the one the scan adds to: the one active when it scanned. With the data
 * kept in this browser, a household's lists answer every chosen profile's rows; the Worker answers
 * the scan this profile's.
 */
function ofProfile<Row extends { profile_id?: number | null }>(
  rows: readonly Row[],
  profile: number
): Row[] {
  return rows.filter(
    (r) => r.profile_id === null || r.profile_id === undefined || r.profile_id === profile
  )
}

export interface SubscriptionScanPanelProps {
  /** Panel scans when this turns true (and on explicit rescan). */
  active: () => boolean
  /** Fired after subscriptions were created, with how many. */
  onAdded?: (count: number) => void
  /** Extra hint under the empty state (e.g. "Import transactions first"). */
  emptyHint?: string
  /**
   * With no transactions at all there is nothing to scan, and the panel says so. Given this, it
   * also offers "Import a statement" (the Import page's bank tab), and calls it as the link is
   * followed so the host can close. The setup wizard leaves it out: its own import came first.
   */
  onImport?: () => void
  /**
   * Hand the host the panel's selection state and its add action.
   *
   * The onboarding wizard has one primary button per step, and this panel used to be the step
   * where that stopped being true: its own "Add 3" sat mid-panel while the wizard's "Continue"
   * sat in the footer, and Continue did NOT add — so the required order was add, wait, then
   * continue, with nothing saying so. Exposing the state lets the wizard fold both into its one
   * footer button ("Add 3 & continue"); passing `hideAddButton` removes the in-panel duplicate.
   */
  expose?: (api: {
    chosenCount: () => number
    submitting: () => boolean
    /** Adds the selection; resolves with how many were actually created. */
    addSelected: () => Promise<number>
    /** How many the scan found, once it has run: null before then and while it runs. */
    found: () => number | null
  }) => void
  /** Hide the panel's own Add button (the host renders the action itself). */
  hideAddButton?: boolean
  /** Hide Rescan: the setup wizard scans once, right after an import. */
  hideRescan?: boolean
  /**
   * Given, each charge shown under a row links to its day on the Transactions page,
   * and this runs as the link is followed so the host can close. The setup wizard leaves it out:
   * following a link would leave the wizard.
   */
  onOpenTransaction?: () => void
  /**
   * Say nothing in a toast when subscriptions are added: the host's next screen says it (the
   * setup wizard's summary). A toast there sat over the wizard's header and its Back and Close.
   */
  quiet?: boolean
}

interface RowState {
  included: boolean
  /** The row's billing period, or null for a find with one charge until the person chooses. */
  frequency: DetectedFrequency | null
}

/** One toast at a time about a link: an Undo's answer replaces the toast it came from. */
const LINK_CHANNEL = 'sub-scan-link'

/** The form's name for a row's billing period: the price has the row's key. */
const periodKey = (key: string) => `period:${key}`

/** A row's price as typed: a number when it reads as one, the text when it does not, or null. */
function amountOf(text: string | undefined): number | string | null {
  return typedAmount(text ?? '')
}

/** The details of a bill a row has a control for: its price and its billing period. */
const SHOWN = new Set(['amount', 'frequency'])

/**
 * What the scan says when the runtime refuses a detail it has no control for. The runtime's words
 * ask for that control ("Choose a category from the list, or leave it blank."), which a row does
 * not have, so the scan says what failed and what to do next: Bills has every detail. A refused
 * price is marked at its row, and a refused period keeps the runtime's words.
 */
function insteadOf(fields: FieldErrors, name: string): RefusedSubscription['instead'] {
  if (fields.category_id) {
    return (it) => SCAN.refusedCategory({ it })
  }
  // A name is refused for being blank or too long, and which one is not told by the words of it.
  if (fields.name && name.trim() !== '') {
    return (it) => SCAN.refusedName({ it, most: BILL_NAME_MAX })
  }
  if (fields.due_date) {
    return (it) => SCAN.refusedDate({ it })
  }
  if (Object.keys(fields).some((field) => !SHOWN.has(field))) {
    return (it) => SCAN.refusedDetail({ it })
  }
  return undefined
}

export function SubscriptionScanPanel(props: SubscriptionScanPanelProps) {
  let panelEl: HTMLFormElement | undefined
  const [scanning, setScanning] = createSignal(false)
  const [scanned, setScanned] = createSignal(false)
  /** The last scan read no transactions at all, as opposed to none that recur. */
  const [nothingToScan, setNothingToScan] = createSignal(false)
  /** The last scan could not read what it scans: that is no "none found". */
  const [failed, setFailed] = createSignal(false)
  const [detected, setDetected] = createSignal<DetectedSubscription[]>([])
  const [rows, setRows] = createSignal<Record<string, RowState>>({})
  const [categories, setCategories] = createSignal<CategoryRow[]>([])
  const [accounts, setAccounts] = createSignal<ReadonlyMap<number, string>>(new Map())
  const [added, setAdded] = createSignal<Set<string>>(new Set())
  /** The profile the last scan read, where its adds go. */
  const [scannedProfile, setScannedProfile] = createSignal(activeProfileId())
  /**
   * The rows linked since the last scan, by row key: to the bill they looked like, or to a loan,
   * whose charges are on its bill or, with no bill id, on the loan itself.
   */
  const [linkedTo, setLinkedTo] = createSignal<Record<string, { id: number | null; name: string }>>(
    {}
  )
  /** The rows whose link is on its way. */
  const [linking, setLinking] = createSignal<ReadonlySet<string>>(new Set())
  /** Why a row's link failed, by row key. */
  const [linkErrors, setLinkErrors] = createSignal<Record<string, string>>({})
  /** What an added row says about its bill: its latest charge could not be linked to it. */
  const [addNotes, setAddNotes] = createSignal<Record<string, string>>({})
  /** The scanned profile's bills, as the scan read them: "Not <bill>" reads its payee words. */
  const [scannedBills, setScannedBills] = createSignal<BillRow[]>([])
  /** The scanned profile's rows as the payee-words guard reads them (shared/payeeWords.ts). */
  let payeeWords: PayeeWordStats | undefined
  /** The rows the person said are not the bill that tracked them, since the scan, by row key. */
  const [untracked, setUntracked] = createSignal<ReadonlySet<string>>(new Set())
  /** The rows whose "Not <bill>" is on its way. */
  const [untracking, setUntracking] = createSignal<ReadonlySet<string>>(new Set())
  /** The rows showing the bills they could be, after "Link to a bill". */
  const [picking, setPicking] = createSignal<ReadonlySet<string>>(new Set())

  const scan = async () => {
    setScanning(true)
    // The profile the reads below are of, and so the one every bill the scan adds goes to: another
    // tab can switch the shared active profile before Add is pressed.
    const profile = activeProfileId()
    try {
      const [txnsRes, billsRes, catsRes, accountsRes, linkedRes] = await Promise.all([
        apiGet('/api/transactions'),
        apiGet('/api/bills'),
        apiGet('/api/categories'),
        // Only names the charges under a row: a scan without them still scans.
        apiGet('/api/accounts').catch(() => []),
        // The charges that pay a bill or a loan already. A scan without them still scans, by names and the
        // payee words bills keep.
        apiGet('/api/bills/linked-transactions').catch(() => null),
      ])
      // listRows, not Array.isArray: the server-mode /api/transactions response
      // is a { rows, total } envelope — a bare-array assumption scans nothing.
      // Only this profile's charges: what the scan finds becomes this profile's bill. And only its
      // bills count as already tracked: another selected profile's bill of the same name tracks
      // that profile's charge, not this one's, and an edit to it there must not change what the
      // scan finds here.
      const txns = ofProfile(listRows<ChargeRow>(txnsRes), profile)
      const bills = ofProfile(listRows<BillRow>(billsRes), profile)
      setScannedProfile(profile)
      const cats = listRows<CategoryRow>(catsRes)
      setCategories(cats)
      setScannedBills(bills)
      // The accounts money moves through: a home or a car pays no subscription.
      setAccounts(
        new Map(moneyAccounts(listRows<AccountRow>(accountsRes)).map((a) => [a.id, a.name]))
      )
      setFailed(false)
      setNothingToScan(txns.length === 0)
      // The profile's rows as the runtimes read them for payee words: the holder's own name is no
      // payee, and words that name nobody are neither offered nor tracked by.
      payeeWords = payeeWordStats(payeeWordSample(txns), ofProfile(cats, profile))
      const found = detectSubscriptions(recentForScan(txns, localToday()), bills, {
        categories: cats,
        linkedTransactionIds: linksOf(linkedRes),
        payeeWords,
      })
      setDetected(found)
      const next: Record<string, RowState> = {}
      const prices: Record<string, string> = {}
      for (const d of found) {
        next[d.key] = {
          included: worthTracking(d),
          frequency: periodUnknown(d) ? null : d.frequency,
        }
        // As money is written: 4.50, never 4.5.
        prices[d.key] = d.amount.toFixed(2)
      }
      setRows(next)
      form.reset(prices)
      setAdded(new Set<string>())
      setLinkedTo({})
      setLinkErrors({})
      setAddNotes({})
      setUntracked(new Set<string>())
      setPicking(new Set<string>())
    } catch (err) {
      console.error('Subscription scan failed:', err)
      setNothingToScan(false)
      setFailed(true)
      setDetected([])
      setRows({})
      form.reset({})
    } finally {
      setScanning(false)
      setScanned(true)
    }
  }

  // First activation triggers the scan; re-activations rescan so the panel
  // reflects transactions imported since the last look.
  createEffect(() => {
    if (props.active()) void scan()
  })

  const row = (key: string): RowState => rows()[key] ?? { included: false, frequency: 'monthly' }
  const patchRow = (key: string, patch: Partial<RowState>) => {
    setRows((prev) => ({ ...prev, [key]: { ...row(key), ...patch } }))
  }

  const priceOf = (text: string | undefined): number => {
    const amount = amountOf(text)
    return typeof amount === 'number' ? amount : 0
  }

  /**
   * Whether a row reads as tracked: found so (unless the person said it is not that bill since),
   * added, or linked to its bill since the scan.
   */
  const isTrackedRow = (d: DetectedSubscription) =>
    (d.alreadyTracked && !untracked().has(d.key)) || added().has(d.key) || d.key in linkedTo()
  const selectable = createMemo(() => detected().filter((d) => !isTrackedRow(d)))
  const tracked = createMemo(() => detected().filter(isTrackedRow))
  /** The bills linked from a row since the scan: no other row offers them again. */
  const linkedBills = createMemo(() => new Set(Object.values(linkedTo()).map((bill) => bill.id)))
  // A row whose link is on its way is its bill's: adding it too made a second bill for the payee.
  const chosen = createMemo(() =>
    selectable().filter((d) => row(d.key).included && !linking().has(d.key))
  )
  const money = (n: number, currency?: string | null) => {
    try {
      return formatCurrency(n, currency || getLocalCurrency())
    } catch {
      return n.toFixed(2)
    }
  }

  /**
   * What the chosen ones come to in a month, a sum for each currency. None while one of them has no
   * period yet: a sum without it would read as all of them.
   */
  const monthlyTotals = createMemo(() => {
    const sums = new Map<string, number>()
    for (const d of chosen()) {
      const { frequency } = row(d.key)
      if (frequency === null) return []
      const currency = d.currency || getLocalCurrency()
      const amount = monthlyEquivalent(priceOf(form.values[d.key]), frequency)
      sums.set(currency, (sums.get(currency) ?? 0) + amount)
    }
    return [...sums].map(([currency, sum]) => money(sum, currency))
  })

  /**
   * The categories a row's bill can be filed under: those of the profile it goes to, the one the
   * add writes to. With the data kept in this browser, a household's scan reads every chosen
   * profile's categories, and both runtimes refuse a bill on another profile's.
   */
  const ownCategories = () => ofProfile(categories(), scannedProfile())

  const named = (cats: readonly CategoryRow[], name: string) =>
    cats.find((c) => c.name.toLowerCase() === name.toLowerCase())

  /**
   * The category a row's bill is filed under, always one of its own profile's. A named find takes
   * the first of its hints that profile has. A regular payment keeps the category its charges are
   * filed under, or where that is another profile's, its own of the same name and type, or none.
   */
  const categoryOf = (d: DetectedSubscription): number | undefined => {
    const own = ownCategories()
    if (d.matchedVia === 'recurring') {
      if (d.categoryId === undefined || own.some((c) => c.id === d.categoryId)) return d.categoryId
      const theirs = categories().find((c) => c.id === d.categoryId)
      if (!theirs) return undefined
      return named(
        own.filter((c) => c.type === theirs.type),
        theirs.name
      )?.id
    }
    const expense = own.filter((c) => c.type === 'expense')
    for (const hint of [...d.categoryHints, matchBrand(d.name).defaultCategory]) {
      const hit = named(expense, hint)
      if (hit) return hit.id
    }
    return undefined
  }

  /**
   * The date a row shows for its next charge. It follows the row's price and period
   * (dueDateForRow): it was the one worked out for the period the scan found, whatever the row was
   * changed to.
   */
  const rowDateOf = (d: DetectedSubscription, price: string | undefined): string => {
    const amount = amountOf(price)
    const frequency = row(d.key).frequency
    return frequency === null
      ? d.suggestedDueDate
      : dueDateForRow(
          d,
          typeof amount === 'number' ? amount : null,
          frequency,
          parseDay(localToday())
        )
  }

  /** The charge the row's bill starts from (anchorChargeForRow), when its latest pays this period. */
  const anchorOf = (d: DetectedSubscription, price: string | undefined) => {
    const frequency = row(d.key).frequency
    return frequency === null ? undefined : anchorChargeForRow(d, rowDateOf(d, price), frequency)
  }

  /**
   * The bill a row adds. A regular payment keeps the category its charges are filed under. It
   * keeps the payee words of its charges, so the matcher finds them whatever the bill is called,
   * unless its name names them already (`namesItsCharges`), as the matcher's first link would.
   * When its latest charge pays the current period, the bill is due on that charge's day, and the
   * add links the charge (`linkAnchor`): the bill reads paid, and falls due next on the row's date.
   * Otherwise it is due on the row's date.
   */
  const billOf = (d: DetectedSubscription, price: string | undefined) => {
    const anchor = anchorOf(d, price)
    return {
      name: d.name,
      amount: amountOf(price),
      dueDate: anchor?.date ?? rowDateOf(d, price),
      category_id: categoryOf(d),
      frequency: row(d.key).frequency,
      type: d.billType,
      ...(d.payeePattern && !d.namesItsCharges ? { payee_pattern: d.payeePattern } : {}),
    }
  }

  /**
   * Add a row's bill. Payee words the runtime refuses (shared/payeeWords.ts: they name no payee on
   * the profile's rows, which it reads as they are now) are left out and the bill is sent again:
   * it goes by its name, as one with no words does. The refusal used to fail the add with "A detail
   * the scan doesn't show was refused".
   */
  const addBill = async (body: ReturnType<typeof billOf>, profileId: number) => {
    try {
      return await apiPost<{ id?: unknown } | undefined>('/api/bills', body, { profileId })
    } catch (err) {
      const refusedWords =
        err instanceof ApiError && err.status === 400 && Boolean(err.fields.payee_pattern)
      if (!refusedWords || !('payee_pattern' in body)) throw err
      const { payee_pattern: _refused, ...rest } = body
      return apiPost<{ id?: unknown } | undefined>('/api/bills', rest, { profileId })
    }
  }

  /** Whether the bill holds the charge already: the matcher linked it before Mark paid could. */
  const holds = async (billId: number, transactionId: number, profileId: number) => {
    try {
      const reply = await apiGet<{ payments?: { transaction_id?: unknown }[] }>(
        `/api/bills/${String(billId)}/payments`,
        'active',
        { profileId }
      )
      return (reply?.payments ?? []).some((p) => p.transaction_id === transactionId)
    } catch {
      return false
    }
  }

  /**
   * Link the charge a new bill starts from to it, in the profile the bill was added to. A refusal
   * is not news when the bill holds the charge already (the matcher ran first). Any other one
   * leaves the bill due on that charge's past day, overdue from the start: the bill moves to the
   * row's date instead, and the row says why. Answers what the row says, or nothing.
   */
  const linkAnchor = async (
    billId: number,
    transactionId: number,
    profileId: number,
    rowDate: string
  ): Promise<string | undefined> => {
    let refusal: unknown
    try {
      await apiPost(`/api/bills/${String(billId)}/mark-paid`, { transactionId }, { profileId })
      return undefined
    } catch (err) {
      refusal = err
    }
    if (await holds(billId, transactionId, profileId)) return undefined
    console.error('Failed to link the charge to the new bill', billId, refusal)
    try {
      await apiPut(`/api/bills/${String(billId)}`, { due_date: rowDate }, { profileId })
    } catch (err) {
      console.error('Failed to move the new bill to its next date', billId, err)
      return SCAN.addedSetDate
    }
    const taken = refusal instanceof ApiError && refusal.code === CHARGE_TAKEN
    const due = { day: dayText(rowDate) }
    return taken ? SCAN.addedChargeTaken(due) : SCAN.addedNotLinked(due)
  }

  /**
   * Undo of "Link to <Bill>": the bill forgets the payee words it was given (it had none: a
   * lookalike never has), and the payments only they made, in its own profile, and the row offers
   * the link again.
   */
  const unlinkBill = async (
    d: DetectedSubscription,
    bill: BillRef & { profile_id: number | null }
  ) => {
    try {
      // On the runtime, in one write: the words had already let the Bills page's matcher pay the
      // bill with this payee's charges, and those payments go with them (forget-payee).
      await apiPost(
        `/api/bills/${String(bill.id)}/forget-payee`,
        {},
        { profileId: bill.profile_id }
      )
      setLinkedTo((prev) => {
        const { [d.key]: _gone, ...rest } = prev
        return rest
      })
      showToast(SCAN.unlinked({ name: bill.name }), 'success', { channel: LINK_CHANNEL })
    } catch (err) {
      console.error('Failed to undo the link', d.name, err)
      showToast(plainMessage(err, SCAN.unlinkFailed), 'error', { channel: LINK_CHANNEL })
    }
  }

  /**
   * "Link to <Bill>": the bill a find looks like keeps the find's payee words, in the bill's own
   * profile, and the row reads tracked by it. A failure is said under the row, in the server's
   * words when it gave some.
   */
  const linkToBill = async (
    d: DetectedSubscription,
    bill: (BillRef & { profile_id: number | null }) | undefined = d.looksLike
  ) => {
    const pattern = d.payeePattern
    if (!bill || !pattern || linking().has(d.key) || form.submitting()) return
    setLinkErrors((prev) => {
      const { [d.key]: _gone, ...rest } = prev
      return rest
    })
    // Words that name no payee on the profile are never sent (shared/payeeWords.ts), as the
    // runtime would refuse them.
    const refusal = wordsRefusal(pattern, payeeWords)
    if (refusal !== null) {
      setLinkErrors((prev) => ({ ...prev, [d.key]: PAYEE_WORDS_MESSAGES[refusal] }))
      return
    }
    setLinking((prev) => new Set(prev).add(d.key))
    // Linked, it is no new bill; refused, it is as it started, unticked.
    patchRow(d.key, { included: false })
    try {
      await apiPut(
        `/api/bills/${String(bill.id)}`,
        { payee_pattern: pattern },
        { profileId: bill.profile_id }
      )
      setLinkedTo((prev) => ({ ...prev, [d.key]: { id: bill.id, name: bill.name } }))
      setPicking((prev) => {
        const next = new Set(prev)
        next.delete(d.key)
        return next
      })
      // Undo even in the setup wizard: a wrong link teaches the bill another payee's words, and the
      // matcher would pay the bill with that payee's charges from then on.
      showToast(SCAN.linked({ name: bill.name }), 'success', {
        channel: LINK_CHANNEL,
        action: { label: SCAN.undo, onClick: () => void unlinkBill(d, bill) },
      })
    } catch (err) {
      console.error('Failed to link the find to its bill', d.name, err)
      const words = err instanceof ApiError && err.status !== 0 ? err.message : ''
      setLinkErrors((prev) => ({ ...prev, [d.key]: words || SCAN.linkFailed }))
    } finally {
      setLinking((prev) => {
        const next = new Set(prev)
        next.delete(d.key)
        return next
      })
    }
  }

  /**
   * "Not <bill>" on a row another bill tracks: the links of its charges to that bill are taken back
   * (Mark unpaid, which says each charge is not the bill's), and the bill forgets its payee words
   * when they are what found the charges (forget-payee, with the payments only they made). The row
   * is a new find again, ticked, so Add makes it its own bill. A failure is said under the row.
   */
  const notThatBill = async (d: DetectedSubscription, by: BillRef) => {
    if (untracking().has(d.key) || form.submitting()) return
    const bill = scannedBills().find((b) => b.id === by.id)
    const profileId = bill?.profile_id ?? scannedProfile()
    setUntracking((prev) => new Set(prev).add(d.key))
    setLinkErrors((prev) => {
      const { [d.key]: _gone, ...rest } = prev
      return rest
    })
    try {
      const words =
        (d.trackedHow?.words ?? false) ||
        (bill !== undefined &&
          keptPattern(bill, payeeWords) !== '' &&
          d.evidence.charges.some((c) =>
            matchesPayeePattern(keptPattern(bill, payeeWords), { description: c.description })
          ))
      if (words) {
        await apiPost(`/api/bills/${String(by.id)}/forget-payee`, {}, { profileId })
      }
      for (const transactionId of d.trackedHow?.charges ?? []) {
        try {
          await apiPost(`/api/bills/${String(by.id)}/mark-unpaid`, { transactionId }, { profileId })
        } catch (err) {
          // Taken back already: forgetting the words took the payments only they made.
          if (!(err instanceof ApiError && err.status === 409)) throw err
        }
      }
      setUntracked((prev) => new Set(prev).add(d.key))
      patchRow(d.key, { included: true })
      showToast(SCAN.noLongerTracked({ name: by.name }), 'success', { channel: LINK_CHANNEL })
    } catch (err) {
      console.error('Failed to take the find off its bill', d.name, err)
      const said = err instanceof ApiError && err.status !== 0 ? err.message : ''
      setLinkErrors((prev) => ({ ...prev, [d.key]: said || SCAN.untrackFailed }))
    } finally {
      setUntracking((prev) => {
        const next = new Set(prev)
        next.delete(d.key)
        return next
      })
    }
  }

  /**
   * "This is a loan payment" on a find: its charges, of the profile the scan adds to (the active
   * one), bound to a loan of that profile. The latest is the payment the bill copies; the earlier
   * ones are linked too. None for a find without charge ids.
   */
  const loanSourceOf = (d: DetectedSubscription): ChargesPick | null => {
    // A find in another currency is not offered: the evidence holds the charge's own amount, and
    // the loan's bill is kept in the profile's currency.
    const local = getLocalCurrency()
    if ([d.currency, ...d.evidence.charges.map((c) => c.currency)].some((c) => c && c !== local)) {
      return null
    }
    // The charges are the scanned profile's, which the binding goes to.
    const profileId = scannedProfile()
    const charges: PaymentCharge[] = d.evidence.charges
      .filter((c) => c.id !== undefined)
      .map((c) => ({
        id: c.id!,
        date: c.date.slice(0, 10),
        amount: Math.abs(c.amount),
        profile_id: profileId,
        account_id: c.accountId ?? null,
        description: c.description,
      }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    if (charges.length === 0) return null
    return { charge: charges[0]!, others: charges.slice(1), payee: d.name }
  }

  /** How many the last add created, for the host's `addSelected`. */
  let lastAdded = 0

  const form = createForm<Record<string, string>>({
    initial: {},
    check: (values) => {
      const fields: FieldErrors = {}
      for (const d of chosen()) {
        const checked = checkBillCreate(billOf(d, values[d.key]))
        if (!checked.ok && checked.fields.amount) fields[d.key] = checked.fields.amount
        // A blank period is saved as monthly: a row with one charge is not, until it is chosen.
        if (row(d.key).frequency === null) fields[periodKey(d.key)] = SCAN.oneCharge
      }
      return fields
    },
    send: async (values) => {
      lastAdded = 0
      const refused: Array<RefusedSubscription & { key: string; fields: FieldErrors }> = []
      for (const d of chosen()) {
        try {
          const anchor = anchorOf(d, values[d.key])
          // The profile the scan read: its charges are that profile's, whatever is active now.
          const profileId = scannedProfile()
          const created = await addBill(billOf(d, values[d.key]), profileId)
          lastAdded += 1
          setAdded((prev) => new Set(prev).add(d.key))
          if (anchor?.id !== undefined) {
            // Saved with its answer lost, the bill is found again by name (afterLostAnswer.ts):
            // the charge is never linked to an id that is not there, nor left unlinked unsaid.
            const bill = Number.isInteger(created?.id)
              ? { id: Number(created!.id) }
              : await createdRow(
                  (created ?? {}) as { id: number },
                  async () =>
                    listRows<{ id: number; name: string }>(
                      await apiGet('/api/bills', 'active', { profileId })
                    ),
                  (b) => b.name === d.name
                )
            const note =
              bill === null
                ? SCAN.chargeNotLinked
                : await linkAnchor(bill.id, anchor.id, profileId, rowDateOf(d, values[d.key]))
            if (note) setAddNotes((prev) => ({ ...prev, [d.key]: note }))
          }
        } catch (err) {
          console.error('Failed to add subscription', d.name, err)
          refused.push({
            key: d.key,
            name: d.name,
            error: err,
            fields: err instanceof ApiError ? err.fields : {},
          })
        }
      }
      if (lastAdded > 0) {
        if (!props.quiet) {
          showToast(SCAN.added(lastAdded), 'success')
        }
        props.onAdded?.(lastAdded)
      }
      if (refused.length === 0) return

      // A price the runtime refused is marked under its row; anything else goes in the notice,
      // under a name no field has, naming the subscriptions it is about.
      const marks: FieldErrors = {}
      const elsewhere: RefusedSubscription[] = []
      for (const { key, name, error, fields } of refused) {
        if (fields.amount) marks[key] = fields.amount
        else elsewhere.push({ name, error, instead: insteadOf(fields, name) })
      }
      refusedMessages(elsewhere).forEach((message, index) => {
        marks[`refused:${String(index)}`] = message
      })
      throw new ApiError(400, Object.values(marks).join(' '), marks)
    },
    failure: () => SCAN.addFailed,
  })

  /** Adds the chosen rows; resolves with how many were created. */
  const addSelected = async (): Promise<number> => {
    if (form.submitting() || chosen().length === 0) return 0
    lastAdded = 0
    await form.submit()
    return lastAdded
  }

  props.expose?.({
    chosenCount: () => chosen().length,
    submitting: form.submitting,
    addSelected,
    found: () => (scanned() && !scanning() ? detected().length : null),
  })

  /**
   * A row's price input, registered with the form while it is on the page, as a `Field` registers
   * its control: the form moves focus to it and keeps its words out of the notice.
   */
  const Registered = (p: { name: string; id: string; children: JSX.Element }) => {
    // A row's key and input are fixed while it is on the page, so it registers once.
    onCleanup(form.register(p.name, p.id))
    return p.children
  }

  const detectedRow = (d: DetectedSubscription) => {
    const recurring = d.matchedVia === 'recurring'
    // A payee no name matched takes no brand's look, whatever words its name shares with one.
    const brand = matchBrand(recurring ? '' : d.name)
    const known = brand.displayName !== ''
    const isTracked = () => isTrackedRow(d)
    /** The bill of another name than the row's that tracks it, if any: "Tracked as Rent". */
    const trackedAs = () => {
      if (!isTracked() || added().has(d.key)) return undefined
      const by = linkedTo()[d.key] ?? d.trackedBy
      return by && normalizeMerchantText(by.name) !== normalizeMerchantText(d.name) ? by : undefined
    }
    /** The loan its charges are linked to, when it has another name than the row's. */
    const loan =
      d.paysLoan && normalizeMerchantText(d.paysLoan) !== normalizeMerchantText(d.name)
        ? d.paysLoan
        : undefined
    /** "Tracked as Car Loan": the name it goes by here, when that is not the row's own. */
    const trackedUnder = () => {
      const name = isTracked() ? (trackedAs()?.name ?? loan) : undefined
      return name === undefined ? undefined : SCAN.trackedAs({ name })
    }
    /** How sure the scan is of a find, where it is not. */
    const doubt = () => {
      if (isTracked() || d.confidence === 'high') return undefined
      return d.confidence === 'medium' ? SCAN.likely : SCAN.possible
    }
    /** What kind of charge it is: its plan, the statement's own name for it, or no known brand. */
    const kind = () =>
      d.statementName ?? d.matchedPlan?.label ?? (recurring ? SCAN.regular : undefined)
    /**
     * The bill "Not <bill>" takes the row off: one of another name that tracked it when the scan
     * read it, by a link or by its payee words, and not by its own name (a bill named for the row
     * is the row's). A link made since has its own Undo.
     */
    const correctable = () => {
      const by = trackedAs()
      if (!by || (d.nameTrackedBy?.length ?? 0) > 0 || d.key in linkedTo()) return undefined
      return d.trackedHow !== undefined ? d.trackedBy : undefined
    }
    /** The other bills the row could be: ones it shares no word with. */
    const couldBe = () =>
      !isTracked() && d.payeePattern
        ? (d.couldBe ?? []).filter((bill) => !linkedBills().has(bill.id))
        : []
    /** The bill the row offers to link to, while it is not tracked and no row linked that bill. */
    const suggestion = () =>
      !isTracked() && d.looksLike && d.payeePattern && !linkedBills().has(d.looksLike.id)
        ? d.looksLike
        : undefined
    const [open, setOpen] = createSignal(false)
    /** The payment asked about in "Which loan does it pay?", while that is open. */
    const [loanPick, setLoanPick] = createSignal<ChargesPick | null>(null)
    const loanSource = createMemo(() => (isTracked() ? null : loanSourceOf(d)))
    /** What is done to a find once in a while, in the menu in its corner. */
    const menuItems = createMemo<OverflowMenuItem[]>(() => {
      const items: OverflowMenuItem[] = []
      const by = correctable()
      if (by) {
        items.push({
          label: SCAN.notBill({ name: by.name }),
          testId: 'sub-scan-not-bill',
          icon: menuIcon(
            <path d="M9 15l6-6M8 8l-2.5 2.5a4 4 0 0 0 5.7 5.7M16 16l2.5-2.5a4 4 0 0 0-5.7-5.7" />
          ),
          disabled: untracking().has(d.key) || form.submitting(),
          onSelect: () => {
            void notThatBill(d, by)
          },
        })
      }
      if (loanSource()) {
        items.push({
          label: SCAN.loanPayment,
          testId: 'sub-scan-loan-payment',
          icon: () => <LoanIcon size={16} />,
          onSelect: () => setLoanPick(loanSource()),
        })
      }
      if (!suggestion() && couldBe().length > 0 && !picking().has(d.key)) {
        items.push({
          label: SCAN.linkToABill,
          testId: 'sub-scan-pick-open',
          icon: menuIcon(
            <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
          ),
          onSelect: () => {
            setPicking((prev) => new Set(prev).add(d.key))
            // The bills to choose from come out lower in the row: focus goes to the first of them.
            rowEl?.querySelector<HTMLElement>('[data-test-id="sub-scan-pick-bill"]')?.focus()
          },
        })
      }
      return items
    })
    let rowEl: HTMLDivElement | undefined
    const priceId = `sub-scan-price-${createUniqueId()}`
    const errorId = `${priceId}-error`
    const periodId = `${priceId}-period`
    const askId = `${priceId}-ask`
    const chargesId = `${priceId}-charges`
    // A row left out is not added, so what was wrong with its price is not said.
    const problem = () => (!isTracked() && row(d.key).included ? form.error(d.key) : undefined)
    const asking = () => !isTracked() && row(d.key).frequency === null
    const periodProblem = () =>
      asking() && row(d.key).included ? form.error(periodKey(d.key)) : undefined
    const busy = () => linking().has(d.key) || form.submitting()
    return (
      <div
        ref={rowEl}
        class={styles.row}
        classList={{ [styles.rowTracked]: isTracked(), [styles.rowOpen]: open() }}
        data-test-id="sub-scan-row"
        data-name={d.name}
      >
        <label class={styles.rowMain}>
          <input
            type="checkbox"
            class={styles.check}
            data-test-id="sub-scan-row-checkbox"
            checked={!isTracked() && row(d.key).included}
            disabled={isTracked()}
            aria-disabled={form.submitting() ? 'true' : undefined}
            onClick={(e) => {
              // The add took the rows it was pressed on.
              if (form.submitting()) e.preventDefault()
            }}
            onChange={(e) => {
              patchRow(d.key, { included: e.currentTarget.checked })
            }}
          />
          <span
            class={styles.badge}
            style={{
              color: brand.color,
              background: `color-mix(in oklab, ${brand.color} 14%, transparent)`,
            }}
          >
            <Show when={known} fallback={<b>{d.name.charAt(0)}</b>}>
              <BrandGlyph brand={brand} />
            </Show>
          </span>
          <span class={styles.info}>
            {/* One line, cut off where it is longer: opening the charges shows all of it. */}
            <span class={styles.name} title={d.name} data-test-id="sub-scan-name">
              {d.name}
            </span>
            {/* "Example Gym · last 18 Dec · Likely", "Tracked as Car Loan · last 1 Dec": the first
                part gives way on a narrow row. */}
            <span class={styles.meta} data-test-id="sub-scan-meta">
              <Show
                when={trackedUnder() ?? kind()}
                fallback={
                  <span class={styles.metaPart}>
                    {SCAN.lastCharge({ day: dayText(d.lastDate) })}
                  </span>
                }
              >
                <span
                  class={styles.metaKind}
                  data-test-id={trackedUnder() ? 'sub-scan-tracked-as' : 'sub-scan-kind'}
                >
                  {trackedUnder() ?? kind()}
                </span>
                <span class={styles.metaPart}>{SCAN.last({ day: dayText(d.lastDate) })}</span>
              </Show>
              <Show when={doubt()}>
                <span class={styles.metaPart} data-test-id="sub-scan-standing">
                  {doubt()}
                </span>
              </Show>
            </span>
          </span>
        </label>
        <span class={styles.controls}>
          <Show when={!isTracked()}>
            <Registered name={d.key} id={priceId}>
              <span
                class={styles.priceWrap}
                classList={{ [styles.priceWrapError]: Boolean(problem()) }}
              >
                <input
                  id={priceId}
                  class={styles.price}
                  type="text"
                  inputmode="decimal"
                  data-test-id="sub-scan-price"
                  value={form.values[d.key] ?? ''}
                  onInput={(e) => {
                    form.set(d.key, e.currentTarget.value)
                  }}
                  aria-label={SCAN.price({ name: d.name })}
                  aria-invalid={problem() ? 'true' : undefined}
                  aria-describedby={problem() ? errorId : undefined}
                />
                <span class={styles.cur}>{d.currency || getLocalCurrency()}</span>
              </span>
            </Registered>
            <Registered name={periodKey(d.key)} id={periodId}>
              <select
                id={periodId}
                class={styles.freq}
                data-test-id="sub-scan-frequency"
                value={row(d.key).frequency ?? ''}
                onChange={(e) => {
                  patchRow(d.key, { frequency: e.currentTarget.value as DetectedFrequency })
                }}
                aria-label={SCAN.period({ name: d.name })}
                aria-invalid={periodProblem() ? 'true' : undefined}
                aria-describedby={asking() ? askId : undefined}
              >
                <Show when={row(d.key).frequency === null}>
                  <option value="" disabled>
                    {SCAN.choose}
                  </option>
                </Show>
                <option value="weekly">{SCAN.weekly}</option>
                <option value="biweekly">{SCAN.biweekly}</option>
                <option value="monthly">{SCAN.monthly}</option>
                <option value="yearly">{SCAN.yearly}</option>
              </select>
            </Registered>
          </Show>
          <ChargesToggle
            found={d}
            open={open()}
            regionId={chargesId}
            onToggle={() => setOpen((was) => !was)}
          />
        </span>
        <Show when={menuItems().length > 0}>
          <span class={styles.corner}>
            <OverflowMenu
              label={SCAN.more({ name: d.name })}
              testId="sub-scan-more"
              menuTestId="sub-scan-menu"
              class={styles.more}
              items={menuItems()}
              mount={() => panelEl?.closest<HTMLElement>('[role="dialog"]') ?? undefined}
            />
          </span>
        </Show>
        <Show when={asking()}>
          <p
            id={askId}
            class={periodProblem() ? styles.priceError : styles.ask}
            data-test-id="sub-scan-ask"
          >
            {SCAN.oneCharge}
          </p>
        </Show>
        <Show when={problem()}>
          <p id={errorId} class={styles.priceError} data-test-id="sub-scan-price-error">
            {problem()}
          </p>
        </Show>
        <Show when={suggestion()}>
          {(bill) => (
            <div class={styles.asks} data-test-id="sub-scan-lookalike">
              <span class={styles.asksText}>{SCAN.looksLike({ name: bill().name })}</span>
              <button
                type="button"
                class={styles.answer}
                data-test-id="sub-scan-link"
                aria-label={SCAN.linkTo({ name: bill().name })}
                aria-disabled={busy() ? 'true' : undefined}
                onClick={() => {
                  void linkToBill(d)
                }}
              >
                {SCAN.link}
              </button>
            </div>
          )}
        </Show>
        <Show when={!suggestion() && picking().has(d.key) && couldBe().length > 0}>
          <div class={styles.asks} data-test-id="sub-scan-pick">
            <span class={styles.asksText}>{SCAN.whichBill}</span>
            <For each={couldBe()}>
              {(bill) => (
                <button
                  type="button"
                  class={styles.answer}
                  data-test-id="sub-scan-pick-bill"
                  aria-label={SCAN.linkTo({ name: bill.name })}
                  aria-disabled={busy() ? 'true' : undefined}
                  onClick={() => {
                    void linkToBill(d, bill)
                  }}
                >
                  {bill.name}
                </button>
              )}
            </For>
          </div>
        </Show>
        <Show when={addNotes()[d.key]}>
          <p class={styles.ask} data-test-id="sub-scan-add-note">
            {addNotes()[d.key]}
          </p>
        </Show>
        <Show when={linkErrors()[d.key]}>
          <p class={styles.priceError} role="alert" data-test-id="sub-scan-link-error">
            {linkErrors()[d.key]}
          </p>
        </Show>
        <Show when={open()}>
          <ScanCharges
            found={d}
            regionId={chargesId}
            money={money}
            accountName={(id) => (id === undefined ? undefined : accounts().get(id))}
            onOpenTransaction={props.onOpenTransaction}
          />
        </Show>
        <Show when={loanPick()} keyed>
          {(pick) => (
            <LoanPaymentPick
              pick={pick}
              onClose={() => setLoanPick(null)}
              onBound={(boundLoan, result) => {
                // Payments that all have to be asked about are linked from their own details.
                if (result.linked === 0 && (result.unclear ?? 0) + (result.taken ?? 0) > 0) return
                setLinkedTo((prev) => ({
                  ...prev,
                  [d.key]: { id: result.billId, name: boundLoan.name },
                }))
              }}
              onUnbound={() => {
                setLinkedTo(({ [d.key]: _undone, ...rest }) => rest)
              }}
            />
          )}
        </Show>
      </div>
    )
  }

  /** Nothing to show, in words: what there is to say, and under it the one thing to do about it. */
  const emptyState = (testId: string, words: () => string, action?: () => JSX.Element) => (
    <div class={styles.state} data-test-id={testId}>
      <ScanIcon size={34} />
      <p class={styles.stateTitle}>{words()}</p>
      {action?.()}
    </div>
  )
  const later = () => (
    <Show when={props.emptyHint}>
      <p class={styles.hint}>{props.emptyHint}</p>
    </Show>
  )
  const importLink = () => (
    <>
      {later()}
      <Show when={props.onImport}>
        <a
          class={styles.stateAction}
          href={BANK_IMPORT_HASH}
          onClick={() => props.onImport?.()}
          data-test-id="sub-scan-import"
        >
          {SCAN.importStatement}
        </a>
      </Show>
    </>
  )
  const again = () => (
    <button
      type="button"
      class={styles.stateAction}
      data-test-id="sub-scan-again"
      onClick={() => void scan()}
    >
      {SCAN.rescan}
    </button>
  )

  return (
    <form ref={panelEl} class={styles.panel} {...form.attrs} data-test-id="subscription-scan">
      <Show
        when={!scanning()}
        fallback={
          <div class={styles.state}>
            <OrbitSpinner size={56} label={SCAN.scanning} />
          </div>
        }
      >
        <Show
          when={detected().length > 0}
          fallback={
            <Show when={scanned()}>
              <Switch fallback={emptyState('sub-scan-empty', () => SCAN.none, later)}>
                <Match when={failed()}>
                  {emptyState('sub-scan-failed', () => SCAN.scanFailed, again)}
                </Match>
                <Match when={nothingToScan()}>
                  {emptyState('sub-scan-nothing', () => SCAN.nothing, importLink)}
                </Match>
              </Switch>
            </Show>
          }
        >
          {/* The rows, between the header and the actions: in the modal only they scroll, so the
              add stays in view however many the scan found. */}
          <div class={styles.scroll} data-test-id="sub-scan-scroll">
            <div class={styles.list}>
              <For each={selectable()}>{detectedRow}</For>
            </div>
            <Show when={tracked().length > 0}>
              <p class={styles.trackedLabel}>{SCAN.alreadyTracked}</p>
              <div class={styles.list}>
                <For each={tracked()}>{detectedRow}</For>
              </div>
            </Show>
          </div>
          <div class={styles.footer} data-test-id="sub-scan-footer">
            {/* A failed add, directly above the buttons: at the end of the rows it was out of
                view under a long list, while the Add it answered stays pinned (review of 19 Nov). */}
            <FormNotice form={form} testId="sub-scan-notice" class={styles.footerNotice} />
            <div class={styles.footerRow}>
              <span class={styles.total} data-test-id="sub-scan-total">
                <Show when={chosen().length > 0} fallback={SCAN.nothingSelected}>
                  <Show when={monthlyTotals().length > 0}>
                    <b>{SCAN.aMonth({ amount: monthlyTotals().join(' + ') })}</b>
                  </Show>
                  <span>{SCAN.selected(chosen().length)}</span>
                </Show>
              </span>
              <Show when={!props.hideRescan}>
                <button
                  class={styles.rescan}
                  type="button"
                  aria-label={SCAN.rescan}
                  title={SCAN.rescan}
                  data-test-id="sub-scan-rescan"
                  disabled={scanning()}
                  aria-disabled={form.submitting() ? 'true' : undefined}
                  onClick={() => {
                    // A rescan resets the rows under an add still on its way.
                    if (!form.submitting()) void scan()
                  }}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20 12a8 8 0 1 1-2.4-5.7M20 3.5V8h-4.5" />
                  </svg>
                </button>
              </Show>
              <Show when={!props.hideAddButton}>
                <SubmitButton
                  class={styles.add}
                  data-test-id="sub-scan-add-btn"
                  busy={form.submitting()}
                  savingLabel={SCAN.adding}
                  unchanged={chosen().length === 0}
                >
                  {chosen().length > 0 ? SCAN.addSome({ n: chosen().length }) : SCAN.add}
                </SubmitButton>
              </Show>
            </div>
          </div>
        </Show>
      </Show>
    </form>
  )
}

export interface SubscriptionScanModalProps {
  isOpen: () => boolean
  onClose: () => void
  onAdded?: (count: number) => void
}

export function SubscriptionScanModal(props: SubscriptionScanModalProps) {
  // Stays on the page while shut, faded out: focus goes in each time it opens and back each time
  // it shuts.
  let modalRef: HTMLDivElement | undefined
  useSheetViewport(props.isOpen)
  dialogFocusWhile(props.isOpen, () => modalRef, {
    onEscape: () => {
      props.onClose()
    },
  })
  return (
    <div
      class={styles.overlay}
      classList={{ [styles.open]: props.isOpen() }}
      // Faded out while shut but still on the page: inert then, out of the tab order and the
      // accessibility tree, as the Guided Orbit is.
      inert={!props.isOpen()}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      {/* Modal only while open: it stays in the page when closed. */}
      <div
        ref={modalRef}
        class={styles.modal}
        role="dialog"
        aria-modal={props.isOpen() ? 'true' : undefined}
        aria-label={SCAN.title}
        data-test-id="sub-scan-modal"
      >
        <div class={styles.head}>
          <h2 class={styles.title}>{SCAN.title}</h2>
          <button
            class={styles.close}
            onClick={props.onClose}
            aria-label={WORDS.close}
            type="button"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path stroke-linecap="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div class={styles.body}>
          <SubscriptionScanPanel
            active={props.isOpen}
            onAdded={props.onAdded}
            onImport={props.onClose}
            onOpenTransaction={props.onClose}
          />
        </div>
      </div>
    </div>
  )
}
