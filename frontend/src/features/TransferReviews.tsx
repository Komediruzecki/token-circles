/**
 * Transfers to check (L4b): review and resolve candidate transfer pairs, card/wallet top-ups,
 * single-leg sub-account rows, and rows waiting at a balance check, plus run a stored-row
 * cleanup scan to find unlinked transfer pairs in existing imports.
 */
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { formatList } from '../../../shared/i18n/format'
import { GlobalHeaderActions } from '../components/GlobalUtility/GlobalHeaderActions'
import InfoTip from '../components/InfoTip'
import PageTitle from '../components/PageTitle'
import { Writable } from '../components/WriteGate'
import { formatCurrency, getLocalCurrency, toast } from '../core/api'
import { isAnswerLost, plainMessage } from '../core/apiError'
import { useAppState } from '../core/appStore'
import { listWaiting, waitingBlocks } from '../core/checkedPeriod'
import { showConfirm } from '../core/confirmStore'
import { entityVersion } from '../core/dataVersions'
import { describeFailure, failureFollowUp } from '../core/loadFailure'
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
import { REVIEW_OUTCOMES } from '../core/transferReviews.messages'
import { stickyPeriodBar } from '../core/uiPrefs'
import { WORDS } from '../core/words.messages'
import shell from './redesignShell/RedesignShell.module.css'
import { useStickyHeader } from './redesignShell/useStickyHeader'
import { TRANSFERS } from './transferReviews.messages'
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
  return isAnswerLost(answer) ? TRANSFERS.savedShown : summary(answer)
}

const EMPTY_REVIEWS: TransferReviewListResponse = {
  items: [],
  counts: { pair: 0, card_wallet: 0, waiting: 0 },
}

const EMPTY_WAITING: CheckedPeriodList = {
  total: 0,
  items: [],
  checks: [],
  accounts: [],
}

function rowAccountLabel(row: TransferReviewRowView): string {
  if (row.type === 'transfer' && row.account && row.transfer_account) {
    return TRANSFERS.route({ from: row.account, to: row.transfer_account })
  }
  return row.account ?? row.transfer_account ?? TRANSFERS.noAccount
}

function rowFormattedAmount(row: TransferReviewRowView): string {
  const formatted = formatCurrency(Math.abs(row.amount), row.currency || getLocalCurrency())
  if (row.type === 'expense') return `-${formatted}`
  if (row.type === 'income') return `+${formatted}`
  return formatted
}

function proposalSummaryLine(item: TransferReviewItem): string {
  const p = item.proposal
  const from = p.from_account ?? TRANSFERS.account
  const to = p.to_account ?? TRANSFERS.account
  const amount = formatCurrency(Math.abs(p.amount), p.currency || getLocalCurrency())
  const day = formatDate(p.date)
  return p.transfer_date
    ? TRANSFERS.asOneArrives({ from, to, amount, day, arrives: formatDate(p.transfer_date) })
    : TRANSFERS.asOne({ from, to, amount, day })
}

function scanPreviewLine(item: TransferScanPreviewItem): string {
  const from = item.from_account ?? TRANSFERS.account
  const to = item.to_account ?? TRANSFERS.account
  const amount = formatCurrency(Math.abs(item.amount), item.currency || getLocalCurrency())
  const line = { from, to, amount, day: formatDate(item.date) }
  return item.action === 'link' ? TRANSFERS.willLink(line) : TRANSFERS.willOpen(line)
}

function RowSummaryBox(props: { row: TransferReviewRowView }) {
  return (
    <div class={styles.rowBox} data-test-id="review-row-box">
      <div class={styles.rowTop}>
        <span class={styles.rowDate}>{formatDate(props.row.date)}</span>
        <span class={styles.rowAmount}>{rowFormattedAmount(props.row)}</span>
      </div>
      <div class={styles.rowAccount}>{rowAccountLabel(props.row)}</div>
      <div class={styles.rowDescription}>{props.row.description || TRANSFERS.noDescription}</div>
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
        <span class={styles.proposalLabel}>{TRANSFERS.oneTransfer} </span>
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
            {props.busy === mark('link') ? TRANSFERS.linking : TRANSFERS.link}
          </button>
          <button
            type="button"
            class={styles.actionBtn}
            disabled={isBusy()}
            data-test-id="review-keep-apart"
            onClick={() => void props.onDecide(props.item, 'keep_apart')}
          >
            {props.busy === mark('keep_apart') ? TRANSFERS.saving : TRANSFERS.keepApart}
          </button>
          <button
            type="button"
            class={`${styles.actionBtn} ${styles.actionBtnGhost}`}
            disabled={isBusy()}
            data-test-id="review-dismiss"
            onClick={() => void props.onDecide(props.item, 'dismiss')}
          >
            {props.busy === mark('dismiss') ? TRANSFERS.dismissing : WORDS.dismiss}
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

  const pick = () => {
    const { from_account: account, date } = props.item.proposal
    const it = { amount: amount(), day: formatDate(date) }
    return account === null ? TRANSFERS.pickYours(it) : TRANSFERS.pick({ ...it, account })
  }

  return (
    <article
      class={styles.reviewCard}
      data-test-id="review-card-wallet"
      data-review-id={props.item.id}
    >
      <div class={styles.pairGrid}>
        <For each={props.item.rows}>{(row) => <RowSummaryBox row={row} />}</For>
      </div>

      <p class={styles.reasonText}>
        {TRANSFERS.oneOrTwo} {props.item.reason}
      </p>

      <p class={styles.proposalLine} data-test-id="review-proposal">
        <Show
          when={props.item.proposal.to_account !== null}
          fallback={
            <>
              <span class={styles.proposalLabel}>{TRANSFERS.choose} </span>
              {pick()}
            </>
          }
        >
          <span class={styles.proposalLabel}>{TRANSFERS.oneTransfer} </span>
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
            <span>{TRANSFERS.sameRoute(props.item.same_route)}</span>
          </label>
        </Show>

        <div class={styles.actionsRow}>
          <For each={props.item.destinations}>
            {(dest) => {
              const label = () => dest.account ?? TRANSFERS.accountNumber({ id: dest.account_id })
              const suggested = props.item.proposal.to_account_id === dest.account_id
              return (
                <button
                  type="button"
                  class={`${styles.actionBtn} ${suggested ? styles.actionBtnPrimary : ''}`}
                  disabled={isBusy()}
                  data-test-id="review-pick-destination"
                  data-destination-id={dest.account_id}
                  onClick={() =>
                    void props.onPickDestination(props.item, dest.account_id, label(), sameRoute())
                  }
                >
                  {label()}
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
            {TRANSFERS.twoMoves}
          </button>
          <button
            type="button"
            class={`${styles.actionBtn} ${styles.actionBtnGhost}`}
            disabled={isBusy()}
            data-test-id="review-dismiss"
            onClick={() => void props.onDecideOther(props.item, 'dismiss', sameRoute())}
          >
            {WORDS.dismiss}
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
            {TRANSFERS.keepApart}
          </button>
          <button
            type="button"
            class={`${styles.actionBtn} ${styles.actionBtnGhost}`}
            disabled={isBusy()}
            data-test-id="review-dismiss"
            onClick={() => void props.onDecide(props.item, 'dismiss')}
          >
            {WORDS.dismiss}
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
  /** The sentence under "did not load", while neither list could be read. */
  const [loadFailed, setLoadFailed] = createSignal<(() => string) | null>(null)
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
        setLoadFailed(null)
      } catch (err) {
        if (asked !== loadAsked) return
        if (shownForProfile !== profileVer) {
          setReviews(EMPTY_REVIEWS)
          setWaiting(EMPTY_WAITING)
          setLoadFailed(() => () => failureFollowUp(describeFailure(err)))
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
    // The accounts too: a check saved elsewhere changes what the waiting rows' question asks.
    () => [
      state.profileVersion,
      entityVersion('transfer-reviews'),
      entityVersion('transactions'),
      entityVersion('accounts'),
    ],
    () => {
      void loadAll()
    }
  )

  const pairItems = createMemo(() => reviews().items.filter((item) => item.kind === 'pair'))
  const cardWalletItems = createMemo(() =>
    reviews().items.filter((item) => item.kind === 'card_wallet')
  )
  // One block per account the rows wait at (WaitingRows.tsx), by id, so a block keeps its pick.
  const waitingAccountIds = createMemo(() =>
    waitingBlocks(waiting()).map((block) => block.account_id)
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
      toast(plainMessage(err, TRANSFERS.transferNotUpdated), 'error')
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
          toast(TRANSFERS.noTopUps, 'info')
          return
        }
        const confirmed = await showConfirm(
          [TRANSFERS.linkRoute(count, { account: toName }), TRANSFERS.linkRouteKeeps],
          {
            title: TRANSFERS.linkRouteTitle(count, { account: toName }),
            confirmText: TRANSFERS.linkRouteYes({ n: count, account: toName }),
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
      toast(plainMessage(err, TRANSFERS.topUpNotLinked), 'error')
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
        const confirmed =
          action === 'keep_apart'
            ? await showConfirm([TRANSFERS.keepRoute(count)], {
                title: TRANSFERS.keepRouteTitle(count),
                confirmText: TRANSFERS.keepRouteYes({ n: count }),
              })
            : await showConfirm([TRANSFERS.dismissRoute(count)], {
                title: TRANSFERS.dismissRouteTitle(count),
                confirmText: TRANSFERS.dismissRouteYes({ n: count }),
              })
        if (!confirmed) return
      }
      askedBefore = loadAsked
      const res = await decideTransferReview(item.id, { action, sameRoute })
      toast(savedLine(res, decisionOutcomeLine), 'success')
      await reloadAfterMutation(askedBefore)
    } catch (err) {
      toast(plainMessage(err, TRANSFERS.itemNotUpdated), 'error')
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
        toast(TRANSFERS.noneSuggested, 'info')
        return
      }
      const sourceList = kind === 'pair' ? pairItems() : cardWalletItems()
      const byId = new Map(sourceList.map((it) => [it.id, it]))
      const sampleLines = preview.linked.slice(0, 5).map((entry) => {
        const found = byId.get(entry.review_id)
        return found ? proposalSummaryLine(found) : TRANSFERS.reviewNumber({ id: entry.review_id })
      })
      const lines = [TRANSFERS.linkSuggested(count), ...sampleLines]
      if (count > 5) lines.push(TRANSFERS.andMore({ n: count - 5 }))

      const confirmed = await showConfirm(lines, {
        title: TRANSFERS.linkSuggestedTitle(count),
        confirmText: TRANSFERS.linkYes({ n: count }),
      })
      if (!confirmed) return

      askedBefore = loadAsked
      const applied = await decideTransferSection({ kind, action: 'link', dryRun: false })
      toast(savedLine(applied, decisionOutcomeLine), 'success')
      if (!isAnswerLost(applied) && applied.skipped.length > 0) {
        toast(
          TRANSFERS.skipped(applied.skipped.length, { why: applied.skipped[0]!.error }),
          'warning'
        )
      }
      await reloadAfterMutation(askedBefore)
    } catch (err) {
      toast(plainMessage(err, TRANSFERS.pairsNotLinked), 'error')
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
        toast(REVIEW_OUTCOMES.noneFound, 'info')
        return
      }
      const found: string[] = []
      if (preview.linked > 0) found.push(TRANSFERS.foundToLink(preview.linked))
      if (preview.opened > 0) found.push(TRANSFERS.foundToOpen(preview.opened))
      const lines = [
        TRANSFERS.found({ found: formatList(found) }),
        ...preview.items_preview.slice(0, 5).map(scanPreviewLine),
      ]
      const total = preview.linked + preview.opened
      if (total > 5) lines.push(TRANSFERS.andMore({ n: total - 5 }))

      const confirmText =
        preview.linked > 0 && preview.opened > 0
          ? TRANSFERS.linkAndOpen
          : preview.linked > 0
            ? TRANSFERS.linkFound(preview.linked)
            : TRANSFERS.openFound(preview.opened)

      const confirmed = await showConfirm(lines, {
        title: TRANSFERS.search,
        confirmText,
      })
      if (!confirmed) return

      askedBefore = loadAsked
      const applied = await scanTransferReviews({ dryRun: false })
      toast(savedLine(applied, scanOutcomeLine), 'success')
      await reloadAfterMutation(askedBefore)
    } catch (err) {
      toast(plainMessage(err, TRANSFERS.notSearched), 'error')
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
          <PageTitle>{TRANSFERS.title}</PageTitle>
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
              {busy() === 'scan' ? TRANSFERS.checking : TRANSFERS.search}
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

        <Match when={loadFailed() !== null}>
          <div
            class={`${shell.card} ${shell.emptyCard}`}
            role="alert"
            data-test-id="transfer-reviews-error"
          >
            <h2 class={shell.emptyTitle}>{TRANSFERS.didNotLoad}</h2>
            <p class={shell.emptyCopy}>{loadFailed()?.()}</p>
            <div class={styles.emptyActions}>
              <button
                type="button"
                class={`${shell.btnPrimary} ${styles.headerActionBtn}`}
                onClick={() => {
                  setLoadFailed(null)
                  setInitialLoad(true)
                  void loadAll()
                }}
              >
                {WORDS.tryAgain}
              </button>
            </div>
          </div>
        </Match>

        <Match when={totalOpen() === 0}>
          <div class={`${shell.card} ${shell.emptyCard}`} data-test-id="transfer-reviews-empty">
            <h2 class={shell.emptyTitle}>{TRANSFERS.empty}</h2>
            <p class={shell.emptyCopy}>{TRANSFERS.emptyLead}</p>
            {/* "Check existing transactions" stays in the header alone: it is there before the list
                is in, and it stood here a second time. */}
            <div class={styles.emptyActions}>
              <a href="#transactions" class={styles.backLink}>
                {TRANSFERS.back}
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
                      {TRANSFERS.pairs}
                    </h2>
                    <span class={styles.countBadge} data-test-id="count-pair">
                      {pairItems().length}
                    </span>
                    <InfoTip
                      overhang
                      label={TRANSFERS.pairsAbout}
                      testId="transfer-reviews-pair-info"
                      text={TRANSFERS.pairsInfo}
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
                          ? TRANSFERS.checking
                          : TRANSFERS.linkAll({ n: suggestedPairs().length })}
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
                      {TRANSFERS.cardOrWallet}
                    </h2>
                    <span class={styles.countBadge} data-test-id="count-card-wallet">
                      {cardWalletItems().length}
                    </span>
                    <InfoTip
                      overhang
                      label={TRANSFERS.cardOrWalletAbout}
                      testId="transfer-reviews-card-wallet-info"
                      text={TRANSFERS.cardOrWalletInfo}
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
                          ? TRANSFERS.checking
                          : TRANSFERS.linkAll({ n: suggestedCardWallets().length })}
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
                      {TRANSFERS.otherSide}
                    </h2>
                    <span class={styles.countBadge} data-test-id="count-waiting">
                      {waitingLegItems().length}
                    </span>
                    <InfoTip
                      overhang
                      label={TRANSFERS.otherSideAbout}
                      testId="transfer-reviews-waiting-info"
                      text={TRANSFERS.otherSideInfo}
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
                      {TRANSFERS.atCheck}
                    </h2>
                    <span class={styles.countBadge} data-test-id="count-checked-period">
                      {waiting().items.length}
                    </span>
                    <InfoTip
                      overhang
                      label={TRANSFERS.atCheckAbout}
                      testId="transfer-reviews-checked-period-info"
                      text={TRANSFERS.atCheckInfo}
                    />
                  </div>
                </div>
                <div class={styles.cardsStack}>
                  <For each={waitingAccountIds()}>
                    {(accountId) => (
                      <Show
                        when={waitingBlocks(waiting()).find(
                          (block) => block.account_id === accountId
                        )}
                      >
                        {(block) => (
                          <div class={styles.waitingGroupCard}>
                            <WaitingRows
                              lines={block().lines}
                              items={block().items}
                              account={block().account}
                              all={{ account_id: accountId }}
                              onActed={() => inFlightLoad ?? loadAll()}
                              testId="transfer-reviews-waiting-rows"
                            />
                          </div>
                        )}
                      </Show>
                    )}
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
