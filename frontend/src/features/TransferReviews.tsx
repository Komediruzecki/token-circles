/**
 * Transfers to check (L4b): review and resolve candidate transfer pairs, card/wallet top-ups,
 * single-leg sub-account rows, and rows waiting at a balance check, plus run a stored-row
 * cleanup scan to find unlinked transfer pairs in existing imports.
 */
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js'
import { waitingAtCheckLine } from '../../../shared/checkedPeriod'
import { formatDate } from '../../../shared/dateFormat'
import { GlobalHeaderActions } from '../components/GlobalUtility/GlobalHeaderActions'
import InfoTip from '../components/InfoTip'
import PageTitle from '../components/PageTitle'
import { Writable } from '../components/WriteGate'
import { formatCurrency, getLocalCurrency, toast } from '../core/api'
import { isAnswerLost, plainMessage } from '../core/apiError'
import { useAppState } from '../core/appStore'
import { listWaiting } from '../core/checkedPeriod'
import { showConfirm } from '../core/confirmStore'
import { entityVersion } from '../core/dataVersions'
import { signalPageReady } from '../core/pageTransition'
import { refetchOnActive } from '../core/pageVisibility'
import {
  decideTransferReview,
  decideTransferSection,
  decisionOutcomeLine,
  listTransferReviews,
  scanOutcomeLine,
  scanTransferReviews,
} from '../core/transferReviews'
import { stickyPeriodBar } from '../core/uiPrefs'
import shell from './redesignShell/RedesignShell.module.css'
import { useStickyHeader } from './redesignShell/useStickyHeader'
import styles from './TransferReviews.module.css'
import { WaitingRows } from './WaitingRows'
import type { CheckedPeriodList } from '../../../shared/checkedPeriod'
import type {
  TransferReviewItem,
  TransferReviewRowView,
  TransferScanPreviewItem,
} from '../../../shared/transferReviews'
import type { TransferReviewListResponse } from '../core/transferReviews'

/**
 * The line for a change that was saved: its summary, or, saved with its answer lost
 * (core/apiError.ts), that it is done and the list below shows what changed.
 */
function savedLine<T>(answer: T, summary: (answer: T) => string): string {
  return isAnswerLost(answer) ? 'Saved. The list shows what changed.' : summary(answer)
}

const EMPTY_REVIEWS: TransferReviewListResponse = {
  items: [],
  counts: { pair: 0, card_wallet: 0, waiting: 0 },
}

const EMPTY_WAITING: CheckedPeriodList = {
  total: 0,
  items: [],
  checks: [],
}

function rowAccountLabel(row: TransferReviewRowView): string {
  if (row.type === 'transfer' && row.account && row.transfer_account) {
    return `${row.account} to ${row.transfer_account}`
  }
  return row.account ?? row.transfer_account ?? 'No account'
}

function rowFormattedAmount(row: TransferReviewRowView): string {
  const formatted = formatCurrency(Math.abs(row.amount), row.currency || getLocalCurrency())
  if (row.type === 'expense') return `-${formatted}`
  if (row.type === 'income') return `+${formatted}`
  return formatted
}

function proposalSummaryLine(item: TransferReviewItem): string {
  const p = item.proposal
  const from = p.from_account ?? 'Account'
  const to = p.to_account ?? 'Account'
  const amount = formatCurrency(Math.abs(p.amount), p.currency || getLocalCurrency())
  const date = formatDate(p.date)
  const arrived = p.transfer_date ? ` (arrives ${formatDate(p.transfer_date)})` : ''
  return `${from} to ${to}, ${amount}, ${date}${arrived}`
}

function scanPreviewLine(item: TransferScanPreviewItem): string {
  const prefix = item.action === 'link' ? 'Link' : 'Review'
  const from = item.from_account ?? 'Account'
  const to = item.to_account ?? 'Account'
  const amount = formatCurrency(Math.abs(item.amount), item.currency || getLocalCurrency())
  const date = formatDate(item.date)
  return `${prefix}: ${from} to ${to}, ${amount} (${date})`
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

function RowSummaryBox(props: { row: TransferReviewRowView }) {
  return (
    <div class={styles.rowBox} data-test-id="review-row-box">
      <div class={styles.rowTop}>
        <span class={styles.rowDate}>{formatDate(props.row.date)}</span>
        <span class={styles.rowAmount}>{rowFormattedAmount(props.row)}</span>
      </div>
      <div class={styles.rowAccount}>{rowAccountLabel(props.row)}</div>
      <div class={styles.rowDescription}>{props.row.description || 'No description'}</div>
    </div>
  )
}

function PairReviewCard(props: {
  item: TransferReviewItem
  busy: string | null
  onDecide: (item: TransferReviewItem, action: 'link' | 'keep_apart' | 'dismiss') => Promise<void>
}) {
  const isBusy = () => props.busy !== null
  const mark = (action: string) => `item:${props.item.id}:${action}`

  return (
    <article
      class={styles.reviewCard}
      data-test-id="review-card-pair"
      data-review-id={props.item.id}
    >
      <div class={styles.pairGrid}>
        <For each={props.item.rows}>{(row) => <RowSummaryBox row={row} />}</For>
      </div>

      <p class={styles.reasonText}>{props.item.reason}</p>

      <p class={styles.proposalLine} data-test-id="review-proposal">
        <span class={styles.proposalLabel}>One transfer: </span>
        {proposalSummaryLine(props.item)}
      </p>

      <Writable>
        <div class={styles.actionsRow}>
          <button
            type="button"
            class={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
            disabled={isBusy()}
            data-test-id="review-link"
            onClick={() => void props.onDecide(props.item, 'link')}
          >
            {props.busy === mark('link') ? 'Linking...' : 'Link'}
          </button>
          <button
            type="button"
            class={styles.actionBtn}
            disabled={isBusy()}
            data-test-id="review-keep-apart"
            onClick={() => void props.onDecide(props.item, 'keep_apart')}
          >
            {props.busy === mark('keep_apart') ? 'Saving...' : 'Keep apart'}
          </button>
          <button
            type="button"
            class={`${styles.actionBtn} ${styles.actionBtnGhost}`}
            disabled={isBusy()}
            data-test-id="review-dismiss"
            onClick={() => void props.onDecide(props.item, 'dismiss')}
          >
            {props.busy === mark('dismiss') ? 'Dismissing...' : 'Dismiss'}
          </button>
        </div>
      </Writable>
    </article>
  )
}

function CardWalletReviewCard(props: {
  item: TransferReviewItem
  busy: string | null
  onPickDestination: (
    item: TransferReviewItem,
    toId: number,
    toName: string,
    sameRoute: boolean
  ) => Promise<void>
  onDecideOther: (
    item: TransferReviewItem,
    action: 'keep_apart' | 'dismiss',
    sameRoute: boolean
  ) => Promise<void>
}) {
  const [sameRoute, setSameRoute] = createSignal(false)
  const isBusy = () => props.busy !== null
  const amount = () =>
    formatCurrency(
      Math.abs(props.item.proposal.amount),
      props.item.proposal.currency || getLocalCurrency()
    )

  return (
    <article
      class={styles.reviewCard}
      data-test-id="review-card-wallet"
      data-review-id={props.item.id}
    >
      <div class={styles.pairGrid}>
        <For each={props.item.rows}>{(row) => <RowSummaryBox row={row} />}</For>
      </div>

      <p class={styles.reasonText}>One top-up or two? {props.item.reason}</p>

      <p class={styles.proposalLine} data-test-id="review-proposal">
        <Show
          when={props.item.proposal.to_account !== null}
          fallback={
            <>
              <span class={styles.proposalLabel}>Choose destination: </span>
              Pick which account received {amount()} from{' '}
              {props.item.proposal.from_account ?? 'your account'} on{' '}
              {formatDate(props.item.proposal.date)}.
            </>
          }
        >
          <span class={styles.proposalLabel}>One transfer: </span>
          {proposalSummaryLine(props.item)}
        </Show>
      </p>

      <Writable>
        <Show when={props.item.same_route > 0}>
          <label class={styles.sameRouteToggle}>
            <input
              type="checkbox"
              class={styles.sameRouteCheck}
              checked={sameRoute()}
              disabled={isBusy()}
              data-test-id="review-same-route"
              onChange={(e) => setSameRoute(e.currentTarget.checked)}
            />
            <span>
              Do the same for the {props.item.same_route}{' '}
              {props.item.same_route === 1 ? 'other' : 'others'} like this
            </span>
          </label>
        </Show>

        <div class={styles.actionsRow}>
          <For each={props.item.destinations}>
            {(dest) => {
              const label = dest.account ?? `Account #${dest.account_id}`
              const suggested = props.item.proposal.to_account_id === dest.account_id
              return (
                <button
                  type="button"
                  class={`${styles.actionBtn} ${suggested ? styles.actionBtnPrimary : ''}`}
                  disabled={isBusy()}
                  data-test-id="review-pick-destination"
                  data-destination-id={dest.account_id}
                  onClick={() =>
                    void props.onPickDestination(props.item, dest.account_id, label, sameRoute())
                  }
                >
                  {label}
                </button>
              )
            }}
          </For>
          <button
            type="button"
            class={styles.actionBtn}
            disabled={isBusy()}
            data-test-id="review-keep-apart"
            onClick={() => void props.onDecideOther(props.item, 'keep_apart', sameRoute())}
          >
            Two moves
          </button>
          <button
            type="button"
            class={`${styles.actionBtn} ${styles.actionBtnGhost}`}
            disabled={isBusy()}
            data-test-id="review-dismiss"
            onClick={() => void props.onDecideOther(props.item, 'dismiss', sameRoute())}
          >
            Dismiss
          </button>
        </div>
      </Writable>
    </article>
  )
}

function WaitingLegCard(props: {
  item: TransferReviewItem
  busy: string | null
  onDecide: (item: TransferReviewItem, action: 'keep_apart' | 'dismiss') => Promise<void>
}) {
  const isBusy = () => props.busy !== null

  return (
    <article
      class={styles.reviewCard}
      data-test-id="review-card-waiting"
      data-review-id={props.item.id}
    >
      <div class={styles.singleRowWrap}>
        <For each={props.item.rows}>{(row) => <RowSummaryBox row={row} />}</For>
      </div>

      <p class={styles.reasonText}>{props.item.reason}</p>

      <Writable>
        <div class={styles.actionsRow}>
          <button
            type="button"
            class={styles.actionBtn}
            disabled={isBusy()}
            data-test-id="review-keep-apart"
            onClick={() => void props.onDecide(props.item, 'keep_apart')}
          >
            Keep apart
          </button>
          <button
            type="button"
            class={`${styles.actionBtn} ${styles.actionBtnGhost}`}
            disabled={isBusy()}
            data-test-id="review-dismiss"
            onClick={() => void props.onDecide(props.item, 'dismiss')}
          >
            Dismiss
          </button>
        </div>
      </Writable>
    </article>
  )
}

export default function TransferReviews() {
  const state = useAppState()
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)

  const [reviews, setReviews] = createSignal<TransferReviewListResponse>(EMPTY_REVIEWS)
  const [waiting, setWaiting] = createSignal<CheckedPeriodList>(EMPTY_WAITING)
  const [initialLoad, setInitialLoad] = createSignal(true)
  const [loadFailed, setLoadFailed] = createSignal(false)
  const [busy, setBusy] = createSignal<string | null>(null)

  let loadAsked = 0
  let shownForProfile: number | null = null
  let inFlightLoad: Promise<void> | null = null

  const loadAll = (): Promise<void> => {
    const asked = ++loadAsked
    const profileVer = state.profileVersion
    const run = (async () => {
      try {
        const [reviewData, waitingData] = await Promise.all([listTransferReviews(), listWaiting()])
        if (asked !== loadAsked || profileVer !== state.profileVersion) return
        shownForProfile = profileVer
        setReviews(reviewData ?? EMPTY_REVIEWS)
        setWaiting(waitingData ?? EMPTY_WAITING)
        setLoadFailed(false)
      } catch {
        if (asked !== loadAsked) return
        if (shownForProfile !== profileVer) {
          setReviews(EMPTY_REVIEWS)
          setWaiting(EMPTY_WAITING)
          setLoadFailed(true)
        }
      } finally {
        if (asked === loadAsked) {
          setInitialLoad(false)
          signalPageReady('transferReviews')
          inFlightLoad = null
        }
      }
    })()
    inFlightLoad = run
    return run
  }

  const reloadAfterMutation = (askedBefore: number): Promise<void> => {
    if (loadAsked > askedBefore && inFlightLoad) return inFlightLoad
    return loadAll()
  }

  refetchOnActive(
    'transferReviews',
    () => [state.profileVersion, entityVersion('transfer-reviews'), entityVersion('transactions')],
    () => {
      void loadAll()
    }
  )

  const pairItems = createMemo(() => reviews().items.filter((item) => item.kind === 'pair'))
  const cardWalletItems = createMemo(() =>
    reviews().items.filter((item) => item.kind === 'card_wallet')
  )
  const waitingLegItems = createMemo(() =>
    reviews().items.filter((item) => item.kind === 'waiting')
  )
  const suggestedPairs = createMemo(() => pairItems().filter((item) => item.suggested))
  const suggestedCardWallets = createMemo(() => cardWalletItems().filter((item) => item.suggested))

  const totalOpen = createMemo(
    () =>
      pairItems().length +
      cardWalletItems().length +
      waitingLegItems().length +
      waiting().items.length
  )

  const handleDecidePair = async (
    item: TransferReviewItem,
    action: 'link' | 'keep_apart' | 'dismiss'
  ) => {
    if (busy() !== null) return
    setBusy(`item:${item.id}:${action}`)
    const askedBefore = loadAsked
    try {
      const res = await decideTransferReview(item.id, { action })
      toast(savedLine(res, decisionOutcomeLine), 'success')
      await reloadAfterMutation(askedBefore)
    } catch (err) {
      toast(plainMessage(err, "Couldn't update that transfer. Try again."), 'error')
      await reloadAfterMutation(askedBefore)
    } finally {
      setBusy(null)
    }
  }

  const handlePickCardWallet = async (
    item: TransferReviewItem,
    toId: number,
    toName: string,
    sameRoute: boolean
  ) => {
    if (busy() !== null) return
    const mark = `item:${item.id}:link:${toId}`
    setBusy(mark)
    let askedBefore = loadAsked
    try {
      if (sameRoute && item.same_route > 0) {
        const preview = await decideTransferReview(item.id, {
          action: 'link',
          to: toId,
          sameRoute: true,
          dryRun: true,
        })
        const count = preview.linked.length
        if (count === 0) {
          toast('No matching top-ups could be linked.', 'info')
          return
        }
        const confirmed = await showConfirm(
          [
            `Link ${plural(count, 'top-up', 'top-ups')} on this route into transfers to ${toName}.`,
            'Each pair keeps both source records and can be unlinked later.',
          ],
          {
            title: `Link ${plural(count, 'top-up', 'top-ups')} to ${toName}?`,
            confirmText: `Link ${count} to ${toName}`,
          }
        )
        if (!confirmed) return
      }
      askedBefore = loadAsked
      const res = await decideTransferReview(item.id, {
        action: 'link',
        to: toId,
        sameRoute,
      })
      toast(savedLine(res, decisionOutcomeLine), 'success')
      await reloadAfterMutation(askedBefore)
    } catch (err) {
      toast(plainMessage(err, "Couldn't link that top-up. Try again."), 'error')
      await reloadAfterMutation(askedBefore)
    } finally {
      setBusy(null)
    }
  }

  const handleDecideCardWalletOther = async (
    item: TransferReviewItem,
    action: 'keep_apart' | 'dismiss',
    sameRoute: boolean
  ) => {
    if (busy() !== null) return
    setBusy(`item:${item.id}:${action}`)
    let askedBefore = loadAsked
    try {
      if (sameRoute && item.same_route > 0) {
        const preview = await decideTransferReview(item.id, {
          action,
          sameRoute: true,
          dryRun: true,
        })
        const count = action === 'keep_apart' ? preview.kept_apart.length : preview.dismissed.length
        const verb = action === 'keep_apart' ? 'Keep apart' : 'Dismiss'
        const confirmed = await showConfirm(
          [
            action === 'keep_apart'
              ? `Keep ${plural(count, 'item', 'items')} on this route as separate moves. Future imports will not propose them again.`
              : `Dismiss ${plural(count, 'item', 'items')} on this route without deciding.`,
          ],
          {
            title: `${verb} ${plural(count, 'item', 'items')}?`,
            confirmText: `${verb} ${count}`,
          }
        )
        if (!confirmed) return
      }
      askedBefore = loadAsked
      const res = await decideTransferReview(item.id, { action, sameRoute })
      toast(savedLine(res, decisionOutcomeLine), 'success')
      await reloadAfterMutation(askedBefore)
    } catch (err) {
      toast(plainMessage(err, "Couldn't update that item. Try again."), 'error')
      await reloadAfterMutation(askedBefore)
    } finally {
      setBusy(null)
    }
  }

  const handleBulkLinkSection = async (kind: 'pair' | 'card_wallet') => {
    if (busy() !== null) return
    setBusy(`bulk:${kind}`)
    let askedBefore = loadAsked
    try {
      const preview = await decideTransferSection({ kind, action: 'link', dryRun: true })
      const count = preview.linked.length
      if (count === 0) {
        toast('No suggested items are ready to link.', 'info')
        return
      }
      const sourceList = kind === 'pair' ? pairItems() : cardWalletItems()
      const byId = new Map(sourceList.map((it) => [it.id, it]))
      const sampleLines = preview.linked.slice(0, 5).map((entry) => {
        const found = byId.get(entry.review_id)
        return found ? proposalSummaryLine(found) : `Review #${entry.review_id}`
      })
      const lines = [
        `This links ${plural(count, 'pair', 'pairs')} into single transfers, keeping both source records on each transfer.`,
        ...sampleLines,
      ]
      if (count > 5) lines.push(`And ${count - 5} more.`)

      const confirmed = await showConfirm(lines, {
        title: `Link ${plural(count, 'pair', 'pairs')} as suggested?`,
        confirmText: `Link ${count}`,
      })
      if (!confirmed) return

      askedBefore = loadAsked
      const applied = await decideTransferSection({ kind, action: 'link', dryRun: false })
      toast(savedLine(applied, decisionOutcomeLine), 'success')
      if (!isAnswerLost(applied) && applied.skipped.length > 0) {
        toast(
          `${plural(applied.skipped.length, 'item was', 'items were')} skipped: ${applied.skipped[0]!.error}`,
          'warning'
        )
      }
      await reloadAfterMutation(askedBefore)
    } catch (err) {
      toast(plainMessage(err, "Couldn't link the suggested pairs. Try again."), 'error')
      await reloadAfterMutation(askedBefore)
    } finally {
      setBusy(null)
    }
  }

  const handleScanExisting = async () => {
    if (busy() !== null) return
    setBusy('scan')
    let askedBefore = loadAsked
    try {
      const preview = await scanTransferReviews({ dryRun: true })
      if (preview.linked === 0 && preview.opened === 0) {
        toast('No unlinked transfer pairs found.', 'info')
        return
      }
      const summaryParts: string[] = []
      if (preview.linked > 0) {
        summaryParts.push(`${plural(preview.linked, 'clear pair', 'clear pairs')} to link`)
      }
      if (preview.opened > 0) {
        summaryParts.push(`${plural(preview.opened, 'pair', 'pairs')} to open for review`)
      }
      const lines = [
        `Found ${summaryParts.join(' and ')} in your existing imported transactions.`,
        ...preview.items_preview.slice(0, 5).map(scanPreviewLine),
      ]
      const total = preview.linked + preview.opened
      if (total > 5) lines.push(`And ${total - 5} more.`)

      const confirmText =
        preview.linked > 0 && preview.opened > 0
          ? 'Link and open'
          : preview.linked > 0
            ? `Link ${plural(preview.linked, 'pair', 'pairs')}`
            : `Open ${plural(preview.opened, 'pair', 'pairs')}`

      const confirmed = await showConfirm(lines, {
        title: 'Check existing transactions',
        confirmText,
      })
      if (!confirmed) return

      askedBefore = loadAsked
      const applied = await scanTransferReviews({ dryRun: false })
      toast(savedLine(applied, scanOutcomeLine), 'success')
      await reloadAfterMutation(askedBefore)
    } catch (err) {
      toast(plainMessage(err, "Couldn't scan existing transactions. Try again."), 'error')
      await reloadAfterMutation(askedBefore)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div class={shell.page} data-test-id="page-transfer-reviews">
      <header
        ref={headerRef}
        class={shell.pageHeader}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="transfer-reviews-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle>Transfers to check</PageTitle>
        </div>

        <div class={shell.headerRight}>
          <Writable>
            <button
              type="button"
              class={`${shell.btnSecondary} ${styles.headerActionBtn}`}
              disabled={busy() !== null}
              data-test-id="transfer-reviews-scan"
              onClick={() => void handleScanExisting()}
            >
              {busy() === 'scan' ? 'Checking...' : 'Check existing transactions'}
            </button>
          </Writable>
          <GlobalHeaderActions page="transferReviews" />
        </div>
      </header>

      <Switch>
        <Match when={initialLoad()}>
          <div class={styles.loadingCard} data-test-id="transfer-reviews-loading" aria-busy="true">
            <div class={styles.skeletonRow} />
            <div class={styles.skeletonRow} />
            <div class={styles.skeletonRow} />
          </div>
        </Match>

        <Match when={loadFailed()}>
          <div
            class={`${shell.card} ${shell.emptyCard}`}
            role="alert"
            data-test-id="transfer-reviews-error"
          >
            <h2 class={shell.emptyTitle}>Transfers to check did not load.</h2>
            <p class={shell.emptyCopy}>Check your connection and try again.</p>
            <div class={styles.emptyActions}>
              <button
                type="button"
                class={`${shell.btnPrimary} ${styles.headerActionBtn}`}
                onClick={() => {
                  setLoadFailed(false)
                  setInitialLoad(true)
                  void loadAll()
                }}
              >
                Try again
              </button>
            </div>
          </div>
        </Match>

        <Match when={totalOpen() === 0}>
          <div class={`${shell.card} ${shell.emptyCard}`} data-test-id="transfer-reviews-empty">
            <h2 class={shell.emptyTitle}>Nothing waiting to check</h2>
            <p class={shell.emptyCopy}>Every transfer between your accounts is settled.</p>
            <div class={styles.emptyActions}>
              <Writable>
                <button
                  type="button"
                  class={`${shell.btnPrimary} ${styles.headerActionBtn}`}
                  disabled={busy() !== null}
                  data-test-id="transfer-reviews-empty-scan"
                  onClick={() => void handleScanExisting()}
                >
                  {busy() === 'scan' ? 'Checking...' : 'Check existing transactions'}
                </button>
              </Writable>
              <a href="#transactions" class={styles.backLink}>
                Back to Transactions
              </a>
            </div>
          </div>
        </Match>

        <Match when={totalOpen() > 0}>
          <div class={styles.sectionList}>
            {/* Section 1: Possible pairs */}
            <Show when={pairItems().length > 0}>
              <section
                class={styles.section}
                aria-labelledby="heading-pairs"
                data-test-id="section-pair"
              >
                <div class={styles.sectionHeader}>
                  <div class={styles.sectionTitleGroup}>
                    <h2 id="heading-pairs" class={styles.sectionHeading}>
                      Possible pairs
                    </h2>
                    <span class={styles.countBadge} data-test-id="count-pair">
                      {pairItems().length}
                    </span>
                    <InfoTip
                      overhang
                      label="About possible pairs"
                      testId="transfer-reviews-pair-info"
                      text="Two imported rows that may record the same move between your accounts. Linking merges them into one transfer and keeps both source records."
                    />
                  </div>
                  <Show when={suggestedPairs().length > 0}>
                    <Writable>
                      <button
                        type="button"
                        class={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
                        disabled={busy() !== null}
                        data-test-id="bulk-link-pair"
                        onClick={() => void handleBulkLinkSection('pair')}
                      >
                        {busy() === 'bulk:pair'
                          ? 'Checking...'
                          : `Link all ${suggestedPairs().length} as suggested`}
                      </button>
                    </Writable>
                  </Show>
                </div>
                <div class={styles.cardsStack}>
                  <For each={pairItems()}>
                    {(item) => (
                      <PairReviewCard item={item} busy={busy()} onDecide={handleDecidePair} />
                    )}
                  </For>
                </div>
              </section>
            </Show>

            {/* Section 2: Card or wallet */}
            <Show when={cardWalletItems().length > 0}>
              <section
                class={styles.section}
                aria-labelledby="heading-card-wallet"
                data-test-id="section-card-wallet"
              >
                <div class={styles.sectionHeader}>
                  <div class={styles.sectionTitleGroup}>
                    <h2 id="heading-card-wallet" class={styles.sectionHeading}>
                      Card or wallet
                    </h2>
                    <span class={styles.countBadge} data-test-id="count-card-wallet">
                      {cardWalletItems().length}
                    </span>
                    <InfoTip
                      overhang
                      label="About card or wallet"
                      testId="transfer-reviews-card-wallet-info"
                      text="A card top-up booked to one account while another wallet recorded the arrival. Pick which account got the money, or keep both moves separate."
                    />
                  </div>
                  <Show when={suggestedCardWallets().length > 0}>
                    <Writable>
                      <button
                        type="button"
                        class={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
                        disabled={busy() !== null}
                        data-test-id="bulk-link-card-wallet"
                        onClick={() => void handleBulkLinkSection('card_wallet')}
                      >
                        {busy() === 'bulk:card_wallet'
                          ? 'Checking...'
                          : `Link all ${suggestedCardWallets().length} as suggested`}
                      </button>
                    </Writable>
                  </Show>
                </div>
                <div class={styles.cardsStack}>
                  <For each={cardWalletItems()}>
                    {(item) => (
                      <CardWalletReviewCard
                        item={item}
                        busy={busy()}
                        onPickDestination={handlePickCardWallet}
                        onDecideOther={handleDecideCardWalletOther}
                      />
                    )}
                  </For>
                </div>
              </section>
            </Show>

            {/* Section 3: Waiting for the other side */}
            <Show when={waitingLegItems().length > 0}>
              <section
                class={styles.section}
                aria-labelledby="heading-waiting"
                data-test-id="section-waiting"
              >
                <div class={styles.sectionHeader}>
                  <div class={styles.sectionTitleGroup}>
                    <h2 id="heading-waiting" class={styles.sectionHeading}>
                      Waiting for the other side
                    </h2>
                    <span class={styles.countBadge} data-test-id="count-waiting">
                      {waitingLegItems().length}
                    </span>
                    <InfoTip
                      overhang
                      label="About waiting for the other side"
                      testId="transfer-reviews-waiting-info"
                      text="Sub-account moves held out of your totals until the matching statement arrives."
                    />
                  </div>
                </div>
                <div class={styles.cardsStack}>
                  <For each={waitingLegItems()}>
                    {(item) => (
                      <WaitingLegCard
                        item={item}
                        busy={busy()}
                        onDecide={(it, act) => handleDecidePair(it, act)}
                      />
                    )}
                  </For>
                </div>
              </section>
            </Show>

            {/* Section 4: Waiting at a balance check */}
            <Show when={waiting().items.length > 0}>
              <section
                class={styles.section}
                aria-labelledby="heading-checked-period"
                data-test-id="section-checked-period"
              >
                <div class={styles.sectionHeader}>
                  <div class={styles.sectionTitleGroup}>
                    <h2 id="heading-checked-period" class={styles.sectionHeading}>
                      Waiting at a balance check
                    </h2>
                    <span class={styles.countBadge} data-test-id="count-checked-period">
                      {waiting().items.length}
                    </span>
                    <InfoTip
                      overhang
                      label="About waiting at a balance check"
                      testId="transfer-reviews-checked-period-info"
                      text="Imported rows dated inside a balance check that counts. Choose whether to import them anyway or skip them."
                    />
                  </div>
                </div>
                <div class={styles.cardsStack}>
                  <For each={waiting().checks}>
                    {(group) => {
                      const groupItems = createMemo(() => {
                        const ids = new Set(group.item_ids)
                        return waiting().items.filter((item) => ids.has(item.id))
                      })
                      return (
                        <Show when={groupItems().length > 0}>
                          <div class={styles.waitingGroupCard}>
                            <WaitingRows
                              lines={[
                                waitingAtCheckLine(
                                  groupItems().length,
                                  group.as_of_date,
                                  group.account
                                ),
                              ]}
                              items={groupItems()}
                              all={{ account_id: group.account_id, as_of_date: group.as_of_date }}
                              onActed={() => {
                                if (!inFlightLoad) void loadAll()
                              }}
                              testId="transfer-reviews-waiting-rows"
                            />
                          </div>
                        </Show>
                      )
                    }}
                  </For>
                </div>
              </section>
            </Show>
          </div>
        </Match>
      </Switch>
    </div>
  )
}
