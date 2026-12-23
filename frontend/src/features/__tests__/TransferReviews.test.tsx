import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ConfirmDialog from '../../components/ConfirmDialog'
import { ApiError } from '../../core/apiError'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import * as checkedPeriodApi from '../../core/checkedPeriod'
import { __resetDataVersionsForTest, invalidateForRequest } from '../../core/dataVersions'
import { toasts } from '../../core/toastStore'
import * as transferReviewsApi from '../../core/transferReviews'
import TransferReviews from '../TransferReviews'
import type { CheckedPeriodList } from '../../../../shared/checkedPeriod'
import type { TransferReviewItem } from '../../../../shared/transferReviews'

const PAIR_ITEM: TransferReviewItem = {
  id: 11,
  kind: 'pair',
  created_at: '2026-07-05T10:00:00Z',
  reasons: ['late'],
  reason: 'The two rows are 3 days apart, more than 2 days apart.',
  gap: 3,
  suggested: true,
  same_route: 0,
  destinations: [],
  proposal: {
    from_account_id: 1,
    from_account: 'Checking',
    to_account_id: 2,
    to_account: 'Savings',
    amount: 120,
    currency: 'EUR',
    date: '2026-07-01',
    transfer_date: '2026-07-04',
    description: 'July savings',
  },
  rows: [
    {
      transaction_id: 101,
      source_id: 1001,
      date: '2026-07-01',
      amount: 120,
      currency: 'EUR',
      type: 'transfer',
      account_id: 1,
      account: 'Checking',
      transfer_account_id: 2,
      transfer_account: 'Savings',
      description: 'To savings',
    },
    {
      transaction_id: 102,
      source_id: 1002,
      date: '2026-07-04',
      amount: 120,
      currency: 'EUR',
      type: 'transfer',
      account_id: 1,
      account: 'Checking',
      transfer_account_id: 2,
      transfer_account: 'Savings',
      description: 'July savings',
    },
  ],
}

const CARD_WALLET_ITEM: TransferReviewItem = {
  id: 22,
  kind: 'card_wallet',
  created_at: '2026-03-22T10:00:00Z',
  reasons: ['card_wallet'],
  reason: 'Booked on Checking to Pocket, while Shared recorded the arrival.',
  gap: 1,
  suggested: false,
  same_route: 2,
  destinations: [
    { account_id: 3, account: 'Pocket' },
    { account_id: 4, account: 'Shared' },
  ],
  proposal: {
    from_account_id: 1,
    from_account: 'Checking',
    to_account_id: null,
    to_account: null,
    amount: 35,
    currency: 'EUR',
    date: '2026-03-20',
    transfer_date: '2026-03-21',
    description: 'Top-up from Checking',
  },
  rows: [
    {
      transaction_id: 201,
      source_id: 2001,
      date: '2026-03-20',
      amount: 35,
      currency: 'EUR',
      type: 'transfer',
      account_id: 1,
      account: 'Checking',
      transfer_account_id: 3,
      transfer_account: 'Pocket',
      description: 'Wallet**0000*',
    },
    {
      transaction_id: 202,
      source_id: 2002,
      date: '2026-03-21',
      amount: 35,
      currency: 'EUR',
      type: 'transfer',
      account_id: 1,
      account: 'Checking',
      transfer_account_id: 4,
      transfer_account: 'Shared',
      description: 'Top-up from Checking',
    },
  ],
}

const WAITING_LEG_ITEM: TransferReviewItem = {
  id: 33,
  kind: 'waiting',
  created_at: '2026-04-11T10:00:00Z',
  reasons: ['sub_account'],
  reason: 'Held out of totals until the funding account statement arrives.',
  gap: 0,
  suggested: false,
  same_route: 0,
  destinations: [],
  proposal: {
    from_account_id: null,
    from_account: null,
    to_account_id: 5,
    to_account: 'Vault',
    amount: 50,
    currency: 'EUR',
    date: '2026-04-10',
    transfer_date: null,
    description: 'Round-up vault',
  },
  rows: [
    {
      transaction_id: 301,
      source_id: 3001,
      date: '2026-04-10',
      amount: 50,
      currency: 'EUR',
      type: 'income',
      account_id: 5,
      account: 'Vault',
      transfer_account_id: null,
      transfer_account: null,
      description: 'Round-up vault',
    },
  ],
}

const CHECKED_PERIOD_WAITING: CheckedPeriodList = {
  total: 1,
  items: [
    {
      id: 401,
      source_id: 901,
      date: '2026-02-14',
      description: 'Corner Bakery',
      amount: 6.5,
      currency: 'EUR',
      from_account_id: 1,
      from_account: 'Checking',
      to_account_id: null,
      to_account: null,
      reason: 'Dated on or before your 28 Feb 2026 check on Checking.',
      checks: [{ account_id: 1, account: 'Checking', as_of_date: '2026-02-28' }],
      created_at: '2026-03-01T10:00:00Z',
      twin: null,
      effect: -6.5,
    },
  ],
  checks: [
    {
      account_id: 1,
      account: 'Checking',
      as_of_date: '2026-02-28',
      rows: 1,
      item_ids: [401],
      message: '1 row waits at your 28 Feb 2026 check on Checking.',
    },
  ],
  accounts: [],
}

const EMPTY_WAITING: CheckedPeriodList = { total: 0, items: [], checks: [], accounts: [] }

describe('TransferReviews page', () => {
  let host: HTMLDivElement
  let dispose: (() => void) | undefined

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('localCurrency', 'EUR')
    __resetDataVersionsForTest()
    setProfiles([{ id: 1, name: 'Personal', created_at: '2026-01-01', is_owner: true } as never])
    setCurrentProfile({
      id: 1,
      name: 'Personal',
      created_at: '2026-01-01',
      is_owner: true,
    } as never)
    setPage('transferReviews')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    host = document.createElement('div')
    document.body.append(host)
  })

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host.remove()
    vi.restoreAllMocks()
  })

  it('renders all 4 sections with counts, proposals, and switches to empty state when settled', async () => {
    vi.spyOn(transferReviewsApi, 'listTransferReviews').mockResolvedValue({
      items: [PAIR_ITEM, CARD_WALLET_ITEM, WAITING_LEG_ITEM],
      counts: { pair: 1, card_wallet: 1, waiting: 1 },
    })
    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(CHECKED_PERIOD_WAITING)

    dispose = render(
      () => (
        <>
          <TransferReviews />
          <ConfirmDialog />
        </>
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="section-pair"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="section-card-wallet"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="section-waiting"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="section-checked-period"]')).not.toBeNull()
    })

    expect(host.querySelector('[data-test-id="count-pair"]')?.textContent).toBe('1')
    expect(host.querySelector('[data-test-id="count-card-wallet"]')?.textContent).toBe('1')
    expect(host.querySelector('[data-test-id="count-waiting"]')?.textContent).toBe('1')
    expect(host.querySelector('[data-test-id="count-checked-period"]')?.textContent).toBe('1')
    expect(
      host.querySelector('[data-test-id="section-pair"] [data-test-id="review-proposal"]')
        ?.textContent
    ).toContain('Checking to Savings')
    expect(host.querySelector('[data-test-id="bulk-link-pair"]')?.textContent).toContain(
      'Link all 1 as suggested'
    )
    expect(host.querySelector('[data-test-id="section-checked-period"]')?.textContent).toContain(
      'Corner Bakery'
    )
  })

  it('shows empty state and info toast when cleanup scan finds no unlinked pairs', async () => {
    vi.spyOn(transferReviewsApi, 'listTransferReviews').mockResolvedValue({
      items: [],
      counts: { pair: 0, card_wallet: 0, waiting: 0 },
    })
    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(EMPTY_WAITING)
    const scanSpy = vi.spyOn(transferReviewsApi, 'scanTransferReviews').mockResolvedValue({
      dry_run: true,
      linked: 0,
      opened: 0,
      skipped: 0,
      items_preview: [],
    })

    dispose = render(
      () => (
        <>
          <TransferReviews />
          <ConfirmDialog />
        </>
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transfer-reviews-empty"]')).not.toBeNull()
    })

    // One button for it, in the header: the empty card had a second.
    const scans = [...host.querySelectorAll('button')].filter((b) =>
      b.textContent?.includes('Check existing transactions')
    )
    expect(scans.map((b) => b.dataset.testId)).toEqual(['transfer-reviews-scan'])
    scans[0]!.click()

    await vi.waitFor(() => {
      expect(scanSpy).toHaveBeenCalledWith({ dryRun: true })
    })
    expect(host.querySelector('[data-test-id="confirm-accept"]')).toBeNull()
    expect(toasts().some((t) => t.message === 'No unlinked transfer pairs found.')).toBe(true)
  })

  it('previews sameRoute card/wallet destination choice before applying on confirm', async () => {
    vi.spyOn(transferReviewsApi, 'listTransferReviews')
      .mockResolvedValueOnce({
        items: [CARD_WALLET_ITEM],
        counts: { pair: 0, card_wallet: 1, waiting: 0 },
      })
      .mockResolvedValue({
        items: [],
        counts: { pair: 0, card_wallet: 0, waiting: 0 },
      })
    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(EMPTY_WAITING)
    const decideSpy = vi
      .spyOn(transferReviewsApi, 'decideTransferReview')
      .mockResolvedValueOnce({
        dry_run: true,
        linked: [
          { review_id: 22, transaction_id: 201, removed_transaction_id: 202 },
          { review_id: 23, transaction_id: 203, removed_transaction_id: 204 },
          { review_id: 24, transaction_id: 205, removed_transaction_id: 206 },
        ],
        kept_apart: [],
        dismissed: [],
        skipped: [],
      })
      .mockResolvedValueOnce({
        dry_run: false,
        linked: [
          { review_id: 22, transaction_id: 201, removed_transaction_id: 202 },
          { review_id: 23, transaction_id: 203, removed_transaction_id: 204 },
          { review_id: 24, transaction_id: 205, removed_transaction_id: 206 },
        ],
        kept_apart: [],
        dismissed: [],
        skipped: [],
      })

    dispose = render(
      () => (
        <>
          <TransferReviews />
          <ConfirmDialog />
        </>
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="review-card-wallet"]')).not.toBeNull()
    })

    const checkbox = host.querySelector<HTMLInputElement>('[data-test-id="review-same-route"]')!
    checkbox.click()
    const sharedBtn = host.querySelector<HTMLButtonElement>(
      '[data-test-id="review-pick-destination"][data-destination-id="4"]'
    )!
    sharedBtn.click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="confirm-accept"]')).not.toBeNull()
    })
    expect(decideSpy).toHaveBeenNthCalledWith(1, 22, {
      action: 'link',
      to: 4,
      sameRoute: true,
      dryRun: true,
    })
    expect(host.textContent).toContain('Link 3 top-ups on this route into transfers to Shared.')

    host.querySelector<HTMLButtonElement>('[data-test-id="confirm-accept"]')!.click()

    await vi.waitFor(() => {
      expect(decideSpy).toHaveBeenNthCalledWith(2, 22, {
        action: 'link',
        to: 4,
        sameRoute: true,
      })
      expect(host.querySelector('[data-test-id="transfer-reviews-empty"]')).not.toBeNull()
    })
  })

  it('previews bulk Link all as suggested before applying, and previews cleanup scan before applying', async () => {
    vi.spyOn(transferReviewsApi, 'listTransferReviews').mockResolvedValue({
      items: [PAIR_ITEM],
      counts: { pair: 1, card_wallet: 0, waiting: 0 },
    })
    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(EMPTY_WAITING)

    const bulkSpy = vi
      .spyOn(transferReviewsApi, 'decideTransferSection')
      .mockResolvedValueOnce({
        dry_run: true,
        linked: [{ review_id: 11, transaction_id: 101, removed_transaction_id: 102 }],
        kept_apart: [],
        dismissed: [],
        skipped: [],
      })
      .mockResolvedValueOnce({
        dry_run: false,
        linked: [{ review_id: 11, transaction_id: 101, removed_transaction_id: 102 }],
        kept_apart: [],
        dismissed: [],
        skipped: [],
      })

    const scanSpy = vi
      .spyOn(transferReviewsApi, 'scanTransferReviews')
      .mockResolvedValueOnce({
        dry_run: true,
        linked: 1,
        opened: 2,
        skipped: 0,
        items_preview: [
          {
            action: 'link',
            kind: 'pair',
            from_account_id: 1,
            from_account: 'Checking',
            to_account_id: 2,
            to_account: 'Jar',
            amount: 40,
            currency: 'EUR',
            date: '2026-03-02',
            transfer_date: '2026-03-01',
            description: 'Top-up',
            reason: '',
            first_transaction_id: 1,
            second_transaction_id: 2,
          },
        ],
      })
      .mockResolvedValueOnce({
        dry_run: false,
        linked: 1,
        opened: 2,
        skipped: 0,
        items_preview: [],
      })

    dispose = render(
      () => (
        <>
          <TransferReviews />
          <ConfirmDialog />
        </>
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="bulk-link-pair"]')).not.toBeNull()
    })

    // 1. Bulk link preview -> confirm -> apply
    host.querySelector<HTMLButtonElement>('[data-test-id="bulk-link-pair"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="confirm-accept"]')).not.toBeNull()
    })
    expect(bulkSpy).toHaveBeenNthCalledWith(1, { kind: 'pair', action: 'link', dryRun: true })
    expect(host.textContent).toContain('Link 1 pair as suggested?')
    expect(host.textContent).toContain('Checking to Savings')

    host.querySelector<HTMLButtonElement>('[data-test-id="confirm-accept"]')!.click()
    await vi.waitFor(() => {
      expect(bulkSpy).toHaveBeenNthCalledWith(2, { kind: 'pair', action: 'link', dryRun: false })
    })

    // 2. Scan existing transactions preview -> confirm -> apply
    host.querySelector<HTMLButtonElement>('[data-test-id="transfer-reviews-scan"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="confirm-accept"]')).not.toBeNull()
    })
    expect(scanSpy).toHaveBeenNthCalledWith(1, { dryRun: true })
    expect(host.textContent).toContain('1 clear pair to link and 2 pairs to open for review')

    host.querySelector<HTMLButtonElement>('[data-test-id="confirm-accept"]')!.click()
    await vi.waitFor(() => {
      expect(scanSpy).toHaveBeenNthCalledWith(2, { dryRun: false })
    })
  })

  it('hides every write button on a View only shared profile while keeping records visible', async () => {
    setProfiles([
      { id: 1, name: 'Personal', created_at: '2026-01-01', is_owner: true } as never,
      {
        id: 2,
        name: 'Partner',
        created_at: '2026-01-01',
        is_owner: false,
        visibility: 'household_view',
      } as never,
    ])
    setCurrentProfile({
      id: 2,
      name: 'Partner',
      created_at: '2026-01-01',
      is_owner: false,
      visibility: 'household_view',
    } as never)

    vi.spyOn(transferReviewsApi, 'listTransferReviews').mockResolvedValue({
      items: [PAIR_ITEM, CARD_WALLET_ITEM, WAITING_LEG_ITEM],
      counts: { pair: 1, card_wallet: 1, waiting: 1 },
    })
    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(CHECKED_PERIOD_WAITING)

    dispose = render(() => <TransferReviews />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="section-pair"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="section-card-wallet"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="section-waiting"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="section-checked-period"]')).not.toBeNull()
    })

    expect(host.querySelector('[data-test-id="transfer-reviews-scan"]')).toBeNull()
    expect(host.querySelector('[data-test-id="bulk-link-pair"]')).toBeNull()
    expect(host.querySelector('[data-test-id="review-link"]')).toBeNull()
    expect(host.querySelector('[data-test-id="review-keep-apart"]')).toBeNull()
    expect(host.querySelector('[data-test-id="review-dismiss"]')).toBeNull()
    expect(host.querySelector('[data-test-id="review-pick-destination"]')).toBeNull()
    expect(host.querySelector('[data-test-id="waiting-row-import"]')).toBeNull()
    expect(host.querySelector('[data-test-id="waiting-row-skip"]')).toBeNull()
  })

  it('omits the scan hint on an empty View only shared profile', async () => {
    setProfiles([
      {
        id: 2,
        name: 'Partner',
        created_at: '2026-01-01',
        is_owner: false,
        visibility: 'household_view',
      } as never,
    ])
    setCurrentProfile({
      id: 2,
      name: 'Partner',
      created_at: '2026-01-01',
      is_owner: false,
      visibility: 'household_view',
    } as never)

    vi.spyOn(transferReviewsApi, 'listTransferReviews').mockResolvedValue({
      items: [],
      counts: { pair: 0, card_wallet: 0, waiting: 0 },
    })
    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(EMPTY_WAITING)

    dispose = render(() => <TransferReviews />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transfer-reviews-empty"]')).not.toBeNull()
    })
    const emptyText =
      host.querySelector('[data-test-id="transfer-reviews-empty"]')?.textContent ?? ''
    expect(emptyText).toContain('Every transfer between your accounts is settled.')
    expect(emptyText).not.toContain('run a scan')
    expect(host.querySelector('[data-test-id="transfer-reviews-scan"]')).toBeNull()
  })

  it('drops stale responses and clears previous profile data if profile switch load fails', async () => {
    let resolveSlowFirst!: (value: transferReviewsApi.TransferReviewListResponse) => void
    const slowFirst = new Promise<transferReviewsApi.TransferReviewListResponse>((resolve) => {
      resolveSlowFirst = resolve
    })

    const listSpy = vi
      .spyOn(transferReviewsApi, 'listTransferReviews')
      .mockResolvedValueOnce({
        items: [PAIR_ITEM],
        counts: { pair: 1, card_wallet: 0, waiting: 0 },
      })
      .mockReturnValueOnce(slowFirst)
      .mockRejectedValueOnce(new Error('offline on profile 3'))

    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(EMPTY_WAITING)

    dispose = render(() => <TransferReviews />, host)

    // Profile 1 loads PAIR_ITEM.
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="section-pair"]')).not.toBeNull()
    })

    // Switch to Profile 2 (slow request in flight), then immediately to Profile 3 (fails).
    setCurrentProfile({
      id: 2,
      name: 'Second',
      created_at: '2026-01-01',
      is_owner: true,
    } as never)
    bumpProfileVersion()

    setCurrentProfile({
      id: 3,
      name: 'Third',
      created_at: '2026-01-01',
      is_owner: true,
    } as never)
    bumpProfileVersion()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transfer-reviews-error"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="section-pair"]')).toBeNull()

    // Now the stale Profile 2 response settles late: it must NOT overwrite Profile 3's error state.
    resolveSlowFirst({
      items: [CARD_WALLET_ITEM],
      counts: { pair: 0, card_wallet: 1, waiting: 0 },
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(listSpy).toHaveBeenCalledTimes(3)
    expect(host.querySelector('[data-test-id="transfer-reviews-error"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="section-card-wallet"]')).toBeNull()
  })

  it.each([
    [
      'the Worker refused it',
      new ApiError(500, 'Something went wrong on our side. Try again in a moment.'),
      'Try again in a moment.',
    ],
    [
      'nothing answered',
      new TypeError('Failed to fetch'),
      "Couldn't reach Token Circles. Check your connection and try again.",
    ],
  ])('says why the list did not load: %s', async (_, failure, sentence) => {
    vi.spyOn(transferReviewsApi, 'listTransferReviews').mockRejectedValue(failure)
    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(EMPTY_WAITING)
    dispose = render(() => <TransferReviews />, host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transfer-reviews-error"] p')?.textContent).toBe(
        sentence
      )
    })
  })

  it('guards against overlapping clicks and avoids duplicate reload when dataVersions already refetched', async () => {
    const listSpy = vi
      .spyOn(transferReviewsApi, 'listTransferReviews')
      .mockResolvedValueOnce({
        items: [PAIR_ITEM],
        counts: { pair: 1, card_wallet: 0, waiting: 0 },
      })
      .mockResolvedValue({
        items: [],
        counts: { pair: 0, card_wallet: 0, waiting: 0 },
      })
    vi.spyOn(checkedPeriodApi, 'listWaiting').mockResolvedValue(EMPTY_WAITING)

    let resolveDecide!: (
      value: Awaited<ReturnType<typeof transferReviewsApi.decideTransferReview>>
    ) => void
    const decideSpy = vi.spyOn(transferReviewsApi, 'decideTransferReview').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDecide = resolve
        })
    )

    dispose = render(() => <TransferReviews />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="review-link"]')).not.toBeNull()
    })
    expect(listSpy).toHaveBeenCalledTimes(1)

    const linkBtn = host.querySelector<HTMLButtonElement>('[data-test-id="review-link"]')!
    linkBtn.click()
    // Second programmatic click while busy is ignored.
    linkBtn.click()
    expect(decideSpy).toHaveBeenCalledTimes(1)

    // Simulate apiFetch's invalidateForRequest bumping transfer-reviews just as the POST finishes.
    invalidateForRequest('/api/transfer-reviews/11/decide', 'POST', true)
    resolveDecide({
      dry_run: false,
      linked: [{ review_id: 11, transaction_id: 101, removed_transaction_id: 102 }],
      kept_apart: [],
      dismissed: [],
      skipped: [],
    })

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transfer-reviews-empty"]')).not.toBeNull()
    })
    // Initial load (1) + single reactive reload (1) = 2 total (no duplicate parallel fetch).
    expect(listSpy).toHaveBeenCalledTimes(2)
  })
})
