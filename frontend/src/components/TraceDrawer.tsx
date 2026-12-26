/**
 * TraceDrawer: how a figure on the Dashboard or in Analytics adds up. Its name and its days, the
 * figure itself large under them, then a line each for what was counted, its parts and the largest
 * entries behind it (read once it opens), and one button that opens all of them in Transactions.
 * Nothing is said twice: a line names only what the figure, its days and its rows do not.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Index,
  Match,
  Show,
  Switch,
} from 'solid-js'
import { formatMoney, formatNumber } from '../../../shared/i18n/format'
import {
  buildTransactionFilterHash,
  buildTransactionsApiQuery,
  hasTraceFilterCriteria,
} from '../../../shared/transactionFilterUrl'
import {
  apiHouseholdGet,
  formatCurrency,
  formatDate,
  getLocalCurrency,
  listRows,
} from '../core/api'
import { householdProfileIds } from '../core/apiProfileScope'
import { useAppState } from '../core/appStore'
import { txBaseValue } from '../core/currency'
import { isTotalsOnlyRefusal } from '../core/loadFailure'
import { SHARED_PROFILE } from '../core/sharedProfile.messages'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { FigureBar } from './Figure'
import { TRACE } from './TraceDrawer.messages'
import styles from './TraceDrawer.module.css'
import { isOfOneCategory } from './traceFacts'
import type { JSX } from 'solid-js'
import type { TransactionFilterParams } from '../../../shared/transactionFilterUrl'
import type { Category, Transaction } from '../types/models'

/** One part of a figure: a name and its amount. */
export interface TraceBreakdownItem {
  label: string
  value: string
  share?: string
  /** The entries behind the part: a press opens them in Transactions. */
  filter?: TransactionFilterParams
  /** A short second line under the label that carries a value ("€50,000 of it yours"). */
  detail?: string
  /** Where the row goes, in the app ("#accounts?add=property"): the drawer shuts on the way. */
  href?: string
}

/** One list of a breakdown in parts (net worth's money, property and loans), with its sum. */
export interface TraceGroup {
  title: string
  total: string
  items: TraceBreakdownItem[]
  testId?: string
}

/** What was counted, where no row says it: "Tag" and "#trips". */
export interface TraceFact {
  label: string
  value: string
}

export interface CalcTrace {
  /** The figure's name: "Expenses", or a category's. */
  title: string
  /** The days it is for: "March 2026". */
  days?: string
  /** The figure itself, as it is written: "€1,245.50". */
  total: string
  /** How it is worked out, where its parts do not show it: "Kept divided by income". */
  made?: string
  facts?: TraceFact[]
  /** Its parts (by category, account or month), which add up to it. */
  breakdown?: TraceBreakdownItem[]
  /** Its parts in lists, each under its own heading and sum. */
  groups?: TraceGroup[]
  /** The entries behind it: the largest are listed, and Transactions opens with all of them. */
  filter?: TransactionFilterParams
  /**
   * It is what the accounts hold, whatever their entries are filed or tagged as: Dashboard's tag, its
   * hidden categories and netted transfers say nothing about it.
   */
  ofAccounts?: true
  /** What stands over those entries, where it is not "Largest entries". */
  entriesTitle?: string
  note?: string
}

export interface TraceDrawerProps {
  trace: CalcTrace | null
  onClose: () => void
}

const TOP_CONTRIBUTOR_LIMIT = 8

function extractTagIds(tx: Transaction): number[] {
  const out: number[] = []
  const rawTags = tx.tags as unknown
  if (Array.isArray(rawTags)) {
    for (const item of rawTags) {
      if (typeof item === 'number' && Number.isInteger(item)) out.push(item)
      else if (
        item &&
        typeof item === 'object' &&
        typeof (item as { id?: unknown }).id === 'number'
      ) {
        out.push((item as { id: number }).id)
      }
    }
  }
  const extra = (tx as unknown as { tag_ids?: unknown }).tag_ids
  if (Array.isArray(extra)) {
    for (const id of extra) {
      if (typeof id === 'number' && Number.isInteger(id)) out.push(id)
    }
  }
  return out
}

function matchesClientSideFilter(tx: Transaction, filter: TransactionFilterParams): boolean {
  if (filter.uncategorised && tx.category_id !== null && tx.category_id !== undefined) return false

  if (filter.category && filter.categoryId === undefined) {
    const wanted = filter.category.trim().toLowerCase()
    const actual = (tx.category_name ?? '').trim().toLowerCase()
    if (wanted === 'uncategorized' || wanted === 'uncategorised' || wanted === 'no category') {
      if (tx.category_id !== null && tx.category_id !== undefined && actual !== wanted) return false
    } else if (actual !== wanted) {
      return false
    }
  }

  if (filter.accountIds && filter.accountIds.length > 1) {
    const allowed = new Set(filter.accountIds)
    const hit =
      (tx.account_id !== null && tx.account_id !== undefined && allowed.has(tx.account_id)) ||
      (tx.transfer_account_id !== null &&
        tx.transfer_account_id !== undefined &&
        allowed.has(tx.transfer_account_id))
    if (!hit) return false
  }

  const wantedTags =
    filter.tagIds && filter.tagIds.length > 0
      ? filter.tagIds
      : filter.tag !== undefined
        ? [filter.tag]
        : []
  if (wantedTags.length > 0) {
    const rowTags = new Set(extractTagIds(tx))
    if (!wantedTags.some((id) => rowTags.has(id))) return false
  }

  return true
}

const isOnlyNamed = (filter: TransactionFilterParams) =>
  Boolean(filter.category) && filter.categoryId === undefined && !filter.categoryIds?.length

function needsClientNarrowing(filter: TransactionFilterParams): boolean {
  return isOnlyNamed(filter) || (filter.accountIds?.length ?? 0) > 1
}

/**
 * The filter with every category of its name, in each profile shown, so that all of its entries are
 * counted and the largest found where they are kept: here only the largest 200 of the days are read, and
 * a category's may be further down. Where the categories cannot be read it goes by the name.
 */
async function withCategoryIds(filter: TransactionFilterParams): Promise<TransactionFilterParams> {
  if (!isOnlyNamed(filter)) return filter
  const wanted = filter.category?.trim().toLowerCase()
  const known = await apiHouseholdGet('/api/categories').then(listRows<Category>, () => [])
  const categoryIds = known
    .filter((category) => category.name.trim().toLowerCase() === wanted)
    .map((category) => category.id)
  return categoryIds.length > 0 ? { ...filter, categoryIds } : filter
}

/**
 * Whether an entry is behind the figure. A transfer between accounts is neither earned nor spent, so
 * it is listed only where the figure is of transfers, or of one account.
 */
function isBehind(tx: Transaction, filter: TransactionFilterParams): boolean {
  return (
    tx.type !== 'transfer' ||
    filter.type === 'transfer' ||
    filter.accountId !== undefined ||
    Boolean(filter.accountIds?.length)
  )
}

/** A name, cut off at its end where it is long, and under it what else there is to say. */
function Words(props: { name: JSX.Element; whole?: string; under?: JSX.Element; opens?: boolean }) {
  return (
    <span class={styles.words}>
      <span class={styles.nameLine}>
        <span class={styles.name} title={props.whole}>
          {props.name}
        </span>
        <Show when={props.opens}>
          <svg
            class={styles.chevron}
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
        </Show>
      </span>
      <Show when={props.under}>
        <span class={styles.under}>{props.under}</span>
      </Show>
    </span>
  )
}

/** A line that opens nothing: a press shows all of what was cut off. */
function StillLine(props: { testId?: string; children: JSX.Element }) {
  const [whole, setWhole] = createSignal(false)
  return (
    <div
      class={styles.line}
      classList={{ [styles.whole]: whole() }}
      data-test-id={props.testId}
      onClick={() => setWhole((on) => !on)}
    >
      {props.children}
    </div>
  )
}

/** The parts of a figure, a line each: one with a filter opens its entries, one with a link its page. */
function Parts(props: {
  items: readonly TraceBreakdownItem[]
  onOpen: (item: TraceBreakdownItem, filter: TransactionFilterParams) => void
  onLeave: () => void
}) {
  /** How long the longest amount is, so that the shares beside the amounts stand in a column. */
  const amountChars = () =>
    props.items.some((item) => item.share)
      ? String(Math.max(...props.items.map((item) => item.value.length)))
      : undefined
  const face = (item: TraceBreakdownItem, opens = false) => (
    <>
      <Words
        name={item.label}
        whole={item.label}
        opens={opens}
        under={
          item.detail && (
            <span class={styles.detail} data-test-id="trace-drawer-detail">
              {item.detail}
            </span>
          )
        }
      />
      <Show when={item.share}>
        <span class={styles.share}>{item.share}</span>
      </Show>
      <Show when={item.value}>
        <span class={styles.amount}>{item.value}</span>
      </Show>
    </>
  )
  return (
    <ul class={styles.list} role="list" style={{ '--amount-chars': amountChars() }}>
      <For each={props.items}>
        {(item) => (
          <li class={styles.item}>
            <Switch fallback={<StillLine>{face(item)}</StillLine>}>
              <Match when={item.filter}>
                {(filter) => (
                  <button
                    type="button"
                    class={`${styles.line} ${styles.opens}`}
                    onClick={() => {
                      props.onOpen(item, filter())
                    }}
                  >
                    {face(item, true)}
                  </button>
                )}
              </Match>
              <Match when={item.href}>
                {(href) => (
                  <a
                    class={`${styles.line} ${styles.opens}`}
                    href={href()}
                    data-test-id="trace-drawer-link"
                    onClick={() => {
                      props.onLeave()
                    }}
                  >
                    {face(item, true)}
                  </a>
                )}
              </Match>
            </Switch>
          </li>
        )}
      </For>
    </ul>
  )
}

/** The entries' places while they are read, as many as there can be, so little moves when they land. */
function WaitingEntries() {
  return (
    <>
      <p class={styles.srOnly} role="status">
        {TRACE.loading}
      </p>
      <ul class={styles.list} aria-hidden="true">
        <Index each={Array.from({ length: TOP_CONTRIBUTOR_LIMIT })}>
          {() => (
            <li class={styles.item}>
              <div class={styles.line}>
                <Words name={<FigureBar chars={16} />} under={<FigureBar chars={12} />} />
                <span class={styles.amount}>
                  <FigureBar chars={6} />
                </span>
              </div>
            </li>
          )}
        </Index>
      </ul>
    </>
  )
}

export default function TraceDrawer(props: TraceDrawerProps) {
  useSheetViewport(() => props.trace !== null)
  const state = useAppState()
  const headingId = createUniqueId()
  const totalId = createUniqueId()
  const [contributors, setContributors] = createSignal<Transaction[]>([])
  const [totalEntries, setTotalEntries] = createSignal<number | null>(null)
  const [loadingTx, setLoadingTx] = createSignal(false)
  /** Why no entries are listed: they were not read, or their owner shares totals only. */
  const [txProblem, setTxProblem] = createSignal<'notLoaded' | 'withheld' | null>(null)

  let fetchSeq = 0

  /** The same while it asks for the same: a part that comes in late does not read the entries again. */
  const wanted = createMemo(() => props.trace?.filter, undefined, {
    equals: (was, now) => JSON.stringify(was) === JSON.stringify(now),
  })

  createEffect(() => {
    const filter = wanted()
    const seq = ++fetchSeq

    if (!filter || !hasTraceFilterCriteria(filter)) {
      setContributors([])
      setTotalEntries(null)
      setLoadingTx(false)
      setTxProblem(null)
      return
    }

    setLoadingTx(true)
    setTxProblem(null)
    setContributors([])
    setTotalEntries(null)

    const read = async () => {
      const asked = await withCategoryIds(filter)
      if (seq !== fetchSeq) return
      const res = await apiHouseholdGet(
        buildTransactionsApiQuery(asked, 200, { sortByAmountAbs: true, withTotal: true })
      )
      if (seq !== fetchSeq) return
      const narrowed = listRows<Transaction>(res).filter((tx) =>
        matchesClientSideFilter(tx, filter)
      )
      const serverTotal =
        res &&
        typeof res === 'object' &&
        !Array.isArray(res) &&
        typeof (res as { total?: unknown }).total === 'number'
          ? (res as { total: number }).total
          : null
      const count =
        !needsClientNarrowing(asked) && serverTotal !== null ? serverTotal : narrowed.length
      const sorted = narrowed
        .filter((tx) => isBehind(tx, filter))
        .sort((a, b) => {
          const diff = Math.abs(txBaseValue(b)) - Math.abs(txBaseValue(a))
          if (diff !== 0) return diff
          return (b.date ?? '').localeCompare(a.date ?? '')
        })

      setContributors(sorted.slice(0, TOP_CONTRIBUTOR_LIMIT))
      // Without a category, Transactions lists the open profile's alone (shared/transactionPage.ts,
      // activeProfileId): with more profiles shown the button promises no number.
      setTotalEntries(filter.uncategorised && householdProfileIds().length > 1 ? null : count)
      setLoadingTx(false)
    }
    read().catch((error: unknown) => {
      if (seq !== fetchSeq) return
      setContributors([])
      setTotalEntries(null)
      setLoadingTx(false)
      // On a profile shared as totals only, the transactions behind a figure stay with its owner.
      setTxProblem(isTotalsOnlyRefusal(error) ? 'withheld' : 'notLoaded')
    })
  })

  /** What was counted, as the page says it, and the profiles by name where there is more than one. */
  const facts = createMemo((): TraceFact[] => {
    const ids = householdProfileIds()
    const given = props.trace?.facts ?? []
    if (ids.length < 2) return given
    const names = ids
      .map((id) => state.profiles.find((p) => p.id === id)?.name)
      .filter((n): n is string => Boolean(n))
    return [
      ...given,
      {
        label: TRACE.profiles,
        value: names.length > 0 ? names.join(', ') : formatNumber(ids.length),
      },
    ]
  })

  const openFilteredTransactions = (filter: TransactionFilterParams, traceLabel: string) => {
    const hash = buildTransactionFilterHash({
      ...filter,
      trace: traceLabel,
    })
    props.onClose()
    window.location.hash = hash
  }

  /** All of the figure's entries in Transactions, under its name and its days. */
  const openAll = (trace: CalcTrace, filter: TransactionFilterParams) => {
    openFilteredTransactions(
      filter,
      trace.days ? TRACE.named({ figure: trace.title, days: trace.days }) : trace.title
    )
  }

  /** A breakdown row opened: its entries in Transactions, named after the figure and the row. */
  const openItem = (item: TraceBreakdownItem, filter: TransactionFilterParams) => {
    openFilteredTransactions(
      filter,
      TRACE.partOf({ figure: props.trace?.title ?? '', part: item.label })
    )
  }

  const ctaLabel = createMemo(() => {
    const count = totalEntries()
    return count ? TRACE.openSome(count, { n: formatNumber(count) }) : TRACE.open
  })

  const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

  /** Income and spending in one list: then a sign and its colour tell them apart. */
  const mixed = () => props.trace?.filter?.type === undefined

  /** An entry's amount as its figure counts it. */
  const amountOf = (tx: Transaction): string => {
    const value = txBaseValue(tx)
    if (!mixed() || tx.type === 'transfer') return money(value)
    return formatMoney(tx.type === 'expense' ? -value : value, getLocalCurrency(), {
      signDisplay: 'exceptZero',
    })
  }
  const toneOf = (tx: Transaction): string =>
    !mixed() || tx.type === 'transfer'
      ? ''
      : ` ${tx.type === 'income' ? styles.income : styles.expense}`

  const nameOf = (tx: Transaction): string => tx.description || tx.category_name || TRACE.unnamed

  /** The day of an entry: without its year in a figure of one year, and none in a figure of one day. */
  const dayOf = (tx: Transaction): string => {
    const { from, to } = props.trace?.filter ?? {}
    if (from !== undefined && from === to) return ''
    const oneYear = from !== undefined && from.slice(0, 4) === to?.slice(0, 4)
    return formatDate(tx.date, oneYear ? 'dayMonth' : 'day')
  }

  /** The day and the category of an entry, where the figure and the entry's name do not say them. */
  const underOf = (tx: Transaction): string => {
    const categorySaid = isOfOneCategory(props.trace?.filter) || !tx.description
    return [dayOf(tx), categorySaid ? '' : tx.category_name].filter(Boolean).join(' · ')
  }

  return (
    <Show when={props.trace}>
      {(trace) => (
        <div
          class={styles.overlay}
          data-test-id="trace-drawer-overlay"
          onClick={() => {
            props.onClose()
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: props.onClose })
            }}
            class={styles.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby={headingId}
            aria-describedby={totalId}
            data-test-id="trace-drawer"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.header}>
              <div class={styles.headerText}>
                <h2 id={headingId} class={styles.title} data-test-id="trace-drawer-title">
                  {trace().title}
                </h2>
                <Show when={trace().days}>
                  <p class={styles.days} data-test-id="trace-drawer-days">
                    {trace().days}
                  </p>
                </Show>
              </div>
              <button
                type="button"
                class={styles.closeBtn}
                onClick={() => {
                  props.onClose()
                }}
                aria-label={WORDS.close}
                data-test-id="trace-drawer-close"
              >
                <svg
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div class={styles.body}>
              <div>
                <p id={totalId} class={styles.total} data-test-id="trace-drawer-total">
                  {trace().total}
                </p>
                <Show when={trace().made}>
                  <p class={styles.made} data-test-id="trace-drawer-formula">
                    {trace().made}
                  </p>
                </Show>
              </div>

              <Show when={facts().length > 0}>
                <dl class={styles.facts} data-test-id="trace-drawer-scope">
                  <For each={facts()}>
                    {(fact) => (
                      <div>
                        <dt>{fact.label}</dt>
                        <dd>{fact.value}</dd>
                      </div>
                    )}
                  </For>
                </dl>
              </Show>

              {/* The parts in lists, each with its sum */}
              <For each={trace().groups ?? []}>
                {(group) => (
                  <section
                    data-test-id={`trace-drawer-group${group.testId ? `-${group.testId}` : ''}`}
                  >
                    <div class={styles.groupHead}>
                      <h3 class={styles.groupTitle}>{group.title}</h3>
                      <span class={styles.amount}>{group.total}</span>
                    </div>
                    <Show when={group.items.length > 0}>
                      <Parts items={group.items} onOpen={openItem} onLeave={props.onClose} />
                    </Show>
                  </section>
                )}
              </For>

              {/* The parts by category, account or month */}
              <Show when={(trace().breakdown?.length ?? 0) > 0}>
                <div data-test-id="trace-drawer-breakdown">
                  <Parts
                    items={trace().breakdown ?? []}
                    onOpen={openItem}
                    onLeave={props.onClose}
                  />
                </div>
              </Show>

              <Show when={trace().note}>
                <p class={styles.note}>{trace().note}</p>
              </Show>

              {/* The largest entries behind the figure, read once it opens */}
              <Show when={hasTraceFilterCriteria(trace().filter)}>
                <section data-test-id="trace-drawer-contributors">
                  <Switch
                    fallback={
                      <p class={styles.note}>
                        {txProblem() === 'withheld'
                          ? SHARED_PROFILE.totalsOnly
                          : txProblem() === 'notLoaded'
                            ? TRACE.notLoaded
                            : TRACE.none}
                      </p>
                    }
                  >
                    <Match when={loadingTx() || contributors().length > 0}>
                      <h3 class={styles.listName}>{trace().entriesTitle ?? TRACE.largest}</h3>
                      <Show when={!loadingTx()} fallback={<WaitingEntries />}>
                        <ul class={styles.list} role="list">
                          <For each={contributors()}>
                            {(tx) => (
                              <li class={styles.item}>
                                <StillLine testId="trace-drawer-tx-row">
                                  <Words name={nameOf(tx)} whole={nameOf(tx)} under={underOf(tx)} />
                                  <span class={`${styles.amount}${toneOf(tx)}`}>
                                    {amountOf(tx)}
                                  </span>
                                </StillLine>
                              </li>
                            )}
                          </For>
                        </ul>
                      </Show>
                    </Match>
                  </Switch>
                </section>
              </Show>
            </div>

            <Show when={hasTraceFilterCriteria(trace().filter) && trace().filter}>
              {(filter) => (
                <div class={styles.footer}>
                  <button
                    type="button"
                    class={styles.primaryCta}
                    data-test-id="trace-drawer-open-transactions"
                    onClick={() => {
                      openAll(trace(), filter())
                    }}
                  >
                    {ctaLabel()}
                  </button>
                </div>
              )}
            </Show>
          </div>
        </div>
      )}
    </Show>
  )
}
