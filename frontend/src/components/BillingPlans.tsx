import { createEffect, createSignal, For, onMount, Show } from 'solid-js'
import { dayOfMoment, formatDate } from '../../../shared/dateFormat'
import { formatMoney, formatNumber } from '../../../shared/i18n/format'
import { language } from '../../../shared/i18n/languages'
import { withinTime } from '../core/loadFailure'
import { highlightedPlan, setHighlightedPlan } from '../core/planIntent'
import { takePlanInterval } from '../core/planInterval'
import { WORDS } from '../core/words.messages'
import { FigureBar } from './Figure'
import { PLANS } from './plans.messages'
import type { ReadState } from './Figure'

// Renders the plan catalogue from the worker's GET /api/plans (single source of truth = plans.ts)
// so the comparison can never drift from what the worker enforces. Server-mode only.
const API = (import.meta.env.VITE_API_URL ?? '') as string

interface PlanDef {
  id: string
  name: string
  monthlyPriceUsd: number
  annualPriceUsd: number
  /**
   * The prices of a named day (YYYY-MM-DD). Null on Free and for a visitor who isn't shown them,
   * absent from an older worker (worker/src/priceList.ts).
   */
  reference?: { date: string; monthly: number; annual: number } | null
  limits: {
    receiptsPerProfile: number | null
    remindersPerMonth: number | null
    profiles: number | null
    apiTokens: number | null
    receiptMaxMb: number
  }
  features: {
    cloudSync: boolean
    emailReminders: boolean
    receipts: boolean
    advancedReports: boolean
    apiAccess: boolean
    automatedImports: boolean
    prioritySupport: boolean
  }
}

const RECOMMENDED = 'advanced'
/**
 * Which tier each one builds on. The tiers are cumulative, so a card lists only what its tier ADDS.
 * Repeating the eight rows every card shares turns the comparison into a wall a reader has to diff by
 * eye; the "Everything in X, plus" line does that work for them, and the differences are then the only
 * thing on the card. Free has none below it, so it lists its own.
 */
const BELOW: Record<string, string> = { basic: 'free', advanced: 'basic', ultimate: 'advanced' }

function CheckIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      style={{ color: 'var(--primary, #4f46e5)', 'flex-shrink': 0 }}
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function DashIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      style={{ color: 'var(--text-secondary)', opacity: 0.5, 'flex-shrink': 0 }}
    >
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

export default function BillingPlans(props: {
  currentPlan: () => string
  configured: () => boolean
  availablePlans: () => string[]
  // The CTA currently mid-redirect ('manage' or a plan id), or null. Only that button shows
  // "Redirecting…"; the rest just disable to prevent a double-click.
  busyKey: () => string | null
  onUpgrade: (planId: string, interval: 'monthly' | 'annual') => void
  onManage: () => void
  /**
   * The billing portal has its own link under the plan's status line (Settings, Plan & billing):
   * the current plan's card then offers no second Manage subscription.
   */
  manageElsewhere?: boolean
  /**
   * How the current subscription is billed — 'monthly', 'annual', or null when unknown (Free, a
   * comped plan, or a row predating migration 0025). Without it the grid cannot tell a
   * same-tier interval switch from a no-op, because the tier either side of one is the same.
   */
  currentInterval?: () => string | null | undefined
  /**
   * Why upgrading is unavailable right now, or null when it is available. Separate from
   * `configured`, which is about the server; this is about this account. Managing an existing
   * subscription stays enabled either way — someone who is already paying must always be able
   * to reach the portal and cancel.
   */
  upgradeBlockedReason?: () => string | null
  /**
   * True when the current plan was granted rather than bought. There is no Stripe subscription
   * behind it, so "Manage billing" would open a portal session for a customer that does not
   * exist — the route answers 400. Show what they have instead of a button that cannot work.
   */
  comped?: () => boolean
  /**
   * Where the billing status read is. Until it answers no card is "Your plan", none offers a
   * button and nothing says billing isn't configured: each card's button is a bar, and after a
   * failed read it is left out. Ready when not given.
   */
  status?: () => ReadState
}) {
  const statusOf = (): ReadState => props.status?.() ?? 'ready'
  const upgradeBlocked = (): string | null => props.upgradeBlockedReason?.() ?? null
  const comped = (): boolean => props.comped?.() ?? false
  const [plans, setPlans] = createSignal<PlanDef[]>([])
  const [priceLists, setPriceLists] = createSignal<{ path: string; publishedAt: string }[]>([])
  const [notices, setNotices] = createSignal<{ beta?: string; fairUse?: string }>({})
  const [failed, setFailed] = createSignal(false)
  const [interval, setInterval] = createSignal<'monthly' | 'annual'>(
    // Yearly chosen with the plan, before there was an account.
    takePlanInterval() ?? 'monthly'
  )
  const myInterval = (): 'monthly' | 'annual' | null => {
    const i = props.currentInterval?.()
    return i === 'monthly' || i === 'annual' ? i : null
  }
  /**
   * Open on what they are actually paying, not on 'monthly' regardless.
   *
   * Once only, and not on every read: the status arrives after mount, so this cannot be an
   * initial value, and re-running it would drag the toggle back every time the caller refetched
   * — which is exactly when someone is mid-click on the other option.
   */
  let intervalSeeded = false
  createEffect(() => {
    const mine = myInterval()
    if (intervalSeeded || !mine) return
    intervalSeeded = true
    setInterval(mine)
  })

  const loadPlans = async (): Promise<void> => {
    setFailed(false)
    try {
      const res = await withinTime(
        fetch(`${API}/api/plans`, { headers: { 'X-Language': language() } })
      )
      if (!res.ok) throw new Error(String(res.status))
      const data = await res.json()
      setPlans(data.plans ?? [])
      setNotices(data.notices ?? {})
      setPriceLists(data.priceLists ?? [])
    } catch {
      // An empty grid under Monthly and Annual read as "no plans": say it did not load.
      setFailed(true)
    }
  }

  onMount(async () => {
    await loadPlans()
    // Arriving from the marketing site's "Start on Advanced": bring that card into view and
    // let its ring fade. Runs after the fetch, because until the tiers render there is nothing
    // to scroll to. The signal clears itself so a later visit to Billing is unmarked.
    const wanted = highlightedPlan()
    if (!wanted) return
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-plan-card="${wanted}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setTimeout(() => {
        setHighlightedPlan(null)
      }, 2600)
    })
  })

  // The billing status stores 'premium' (single price) → it maps to the 'advanced' tier.
  const currentId = () => {
    const p = props.currentPlan()
    return p === 'premium' ? 'advanced' : p || 'free'
  }
  const isCurrent = (id: string) => statusOf() === 'ready' && currentId() === id
  /**
   * Does choosing another tier leave the page?
   *
   * Only a first purchase goes to Stripe Checkout — there is a card to collect. A subscriber
   * switching tier has the worker move the subscription they already have onto the new price,
   * which is what stops a second subscription being created, and never redirects anywhere. The
   * button has to say which of the two is about to happen. A comped plan has no subscription
   * behind it, so it buys like a new one.
   */
  const switchesInPlace = () => currentId() !== 'free' && !comped()

  /**
   * Can this tier's card offer a move from monthly to annual billing?
   *
   * Monthly -> annual only, deliberately. It is a price increase, so Stripe prorates the
   * difference onto the next invoice and nothing has to be given back. The reverse is a price
   * DECREASE mid-period, which leaves a credit balance rather than a refund — a conversation
   * about money, not a button. Someone on annual who wants monthly contacts support, which is
   * what the note under their card says.
   *
   * Requires a known 'monthly' interval: null means Free, comped, or a row that predates
   * migration 0025, and offering an in-place switch for any of those would be wrong.
   */
  const canSwitchToAnnual = (id: string) =>
    isCurrent(id) &&
    id !== 'free' &&
    !comped() &&
    myInterval() === 'monthly' &&
    interval() === 'annual'

  /** On annual, looking at monthly. Nothing to click — say where the change actually happens. */
  const wantsMonthlyFromAnnual = (id: string) =>
    isCurrent(id) &&
    id !== 'free' &&
    !comped() &&
    myInterval() === 'annual' &&
    interval() === 'monthly'

  /**
   * Where a plan sits in the ladder.
   *
   * The catalogue arrives from GET /api/plans as `Object.values(PLANS)`, which preserves plans.ts's
   * declaration order — free, basic, advanced, ultimate — and that is the same order this grid
   * renders in. Reading the position rather than keeping a second hardcoded list here means a tier
   * slotted into plans.ts later is labelled correctly with no change to this file.
   */
  const rank = (id: string) => plans().findIndex((p) => p.id === id)

  /**
   * "Upgrade" on every card was wrong half the time. From Advanced, the Basic card still said
   * Upgrade — the opposite of what clicking it does — and there was nothing on the page to tell a
   * subscriber which direction any of the other cards were in.
   */
  /** Whether a tier can be bought here now: billing is set up and the tier has a price. */
  const upgradeOffered = (id: string): boolean =>
    props.configured() && props.availablePlans().includes(id)

  const ctaLabel = (id: string) => {
    const from = rank(currentId())
    const to = rank(id)
    // A current plan that is not in the catalogue — a legacy value, or one granted out of band —
    // says nothing about direction. "Upgrade" is the safe reading of a paid card from an unknown
    // starting point, and it is what the button said before this existed.
    if (from < 0 || to < 0) return PLANS.upgrade
    return to < from ? PLANS.downgrade : PLANS.upgrade
  }

  const fmt = (n: number) => (n === 0 ? '—' : formatNumber(n))

  /**
   * Every row a card could carry, in reading order. A row is shown when it is on for this tier
   * and either the tier below did not have it, or the number moved — which is exactly "what does
   * this step buy me". Free shows all of its own. `cloudSync` has no row: it isn't what a step buys.
   */
  const allRows = (p: PlanDef): Array<{ key: string; on: boolean; label: string }> => [
    {
      key: 'profiles',
      on: p.limits.profiles !== 0,
      label:
        p.limits.profiles === null ? PLANS.unlimitedProfiles : PLANS.profiles(p.limits.profiles),
    },
    {
      key: 'reminders',
      on: p.features.emailReminders,
      // "Unlimited" reads as a word, not as a quantity: "(Unlimited/mo)" is a unit applied to
      // something that has no number.
      label: !p.features.emailReminders
        ? PLANS.reminders
        : p.limits.remindersPerMonth === null
          ? PLANS.unlimitedReminders
          : PLANS.remindersAMonth({ count: fmt(p.limits.remindersPerMonth) }),
    },
    {
      key: 'receipts',
      on: p.features.receipts,
      label: !p.features.receipts
        ? PLANS.receipts
        : p.limits.receiptsPerProfile === null
          ? PLANS.unlimitedReceipts
          : PLANS.receiptsUpTo({ count: fmt(p.limits.receiptsPerProfile) }),
    },
    {
      key: 'receiptSize',
      on: p.features.receipts && p.limits.receiptMaxMb > 0,
      label: PLANS.uploadsUpTo({ size: p.limits.receiptMaxMb }),
    },
    { key: 'reports', on: p.features.advancedReports, label: PLANS.reports },
    {
      key: 'api',
      on: p.features.apiAccess,
      label: p.limits.apiTokens === null ? PLANS.unlimitedTokens : PLANS.tokens(p.limits.apiTokens),
    },
    { key: 'imports', on: p.features.automatedImports, label: PLANS.imports },
    { key: 'support', on: p.features.prioritySupport, label: PLANS.support },
  ]

  const planBelow = (p: PlanDef) => plans().find((x) => x.id === BELOW[p.id])

  const addedRows = (p: PlanDef): Array<{ on: boolean; label: string }> => {
    const below = planBelow(p)
    if (!below) return allRows(p).filter((r) => r.on)
    const prev = new Map(allRows(below).map((r) => [r.key, r]))
    return allRows(p).filter((r) => {
      if (!r.on) return false
      const was = prev.get(r.key)
      return !was?.on || was.label !== r.label
    })
  }

  const row = (on: boolean, label: string) => (
    <div style={{ display: 'flex', 'align-items': 'center', gap: '7px', margin: '5px 0' }}>
      {on ? <CheckIcon /> : <DashIcon />}
      <span style={{ 'font-size': '13px', color: on ? 'var(--text)' : 'var(--text-secondary)' }}>
        {label}
      </span>
    </div>
  )

  return (
    <div>
      {/* Monthly / annual toggle, over the tiers it is about: without them, why there are none. */}
      <Show
        when={!failed()}
        fallback={
          <p
            data-test-id="plans-failed"
            style={{ 'font-size': '13px', color: 'var(--text-secondary)', margin: '4px 0 0' }}
          >
            {PLANS.notLoaded}{' '}
            <button
              type="button"
              onClick={() => void loadPlans()}
              style={{
                ...ctaStyle(false),
                width: 'auto',
                'min-height': '44px',
                margin: '0 0 0 8px',
              }}
            >
              {WORDS.tryAgain}
            </button>
          </p>
        }
      >
        <div
          style={{ display: 'flex', 'align-items': 'center', gap: '10px', margin: '4px 0 16px' }}
        >
          <div
            style={{
              display: 'inline-flex',
              background: 'var(--bg, #0b0e14)',
              border: '1px solid var(--border, rgba(255,255,255,0.12))',
              'border-radius': '999px',
              padding: '3px',
            }}
          >
            <For each={['monthly', 'annual'] as const}>
              {(opt) => (
                <button
                  type="button"
                  onClick={() => setInterval(opt)}
                  style={{
                    border: 'none',
                    cursor: 'pointer',
                    padding: '6px 14px',
                    'border-radius': '999px',
                    'font-size': '13px',
                    'font-weight': interval() === opt ? 600 : 400,
                    background: interval() === opt ? 'var(--primary)' : 'transparent',
                    color: interval() === opt ? 'var(--on-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {opt === 'monthly' ? PLANS.monthly : PLANS.annual}
                </button>
              )}
            </For>
          </div>
          <Show when={interval() === 'annual'}>
            <span style={{ 'font-size': '12px', color: 'var(--primary-text)' }}>
              {PLANS.monthsFree}
            </span>
          </Show>
        </div>
      </Show>

      {/* Tier grid */}
      <div
        style={{
          display: 'grid',
          'grid-template-columns': 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '12px',
        }}
      >
        <For each={plans()}>
          {(p) => {
            const recommended = p.id === RECOMMENDED
            // An ACCESSOR, not a value. <For> runs this callback once per plan; a plain const
            // freezes at whatever the plan was on first render — which, before /api/billing/status
            // resolves, is 'free'. That is what left the Free card wearing "Your plan" and Basic
            // offering Upgrade after a real subscription landed, and why switching tabs (a
            // remount, so the callback re-runs) appeared to fix it. `price` and `per` below were
            // already accessors for the same reason.
            const mine = () => isCurrent(p.id)
            const price = () => (interval() === 'annual' ? p.annualPriceUsd : p.monthlyPriceUsd)
            const per = () => (interval() === 'annual' ? PLANS.aYear : PLANS.aMonth)
            return (
              <div
                data-testid={mine() ? 'plan-card-current' : undefined}
                data-plan-card={p.id}
                // Set when the visitor arrived on `?plan=<id>` from the marketing site: the
                // card they clicked gets scrolled to and ringed once. Styled in index.css.
                data-plan-wanted={highlightedPlan() === p.id ? 'true' : undefined}
                style={{
                  position: 'relative',
                  // The plan you are ON outranks the plan we recommend. Before this the only
                  // coloured border on the grid belonged to RECOMMENDED, so a subscriber whose
                  // plan happened to be the recommended one saw nothing at all saying it was
                  // theirs — and one whose plan was not saw a highlight on somebody else's card.
                  border: `${mine() ? 2 : 1}px solid ${
                    mine()
                      ? 'var(--success, #22c55e)'
                      : recommended
                        ? 'var(--primary)'
                        : 'var(--border, rgba(255,255,255,0.12))'
                  }`,
                  'border-radius': '12px',
                  // 2px vs 1px would shift the card's contents by a pixel against its neighbours.
                  padding: mine() ? '15px' : '16px',
                  'background-color': 'var(--bg, #0b0e14)',
                  display: 'flex',
                  'flex-direction': 'column',
                }}
              >
                <Show when={mine() || recommended}>
                  <span
                    style={{
                      position: 'absolute',
                      top: '-9px',
                      left: '16px',
                      background: mine() ? 'var(--success-fill)' : 'var(--primary)',
                      color: mine() ? 'var(--on-fill)' : 'var(--on-primary)',
                      'font-size': '10px',
                      'font-weight': 700,
                      'letter-spacing': '0.04em',
                      'text-transform': 'uppercase',
                      padding: '2px 8px',
                      'border-radius': '999px',
                    }}
                  >
                    {mine() ? PLANS.yourPlan : PLANS.recommended}
                  </span>
                </Show>

                <div style={{ 'font-size': '15px', 'font-weight': 600, color: 'var(--text)' }}>
                  {p.name}
                </div>
                <div style={{ margin: '6px 0 12px' }}>
                  <span style={{ 'font-size': '24px', 'font-weight': 700, color: 'var(--text)' }}>
                    {/* Plans are billed in EUR (what Stripe actually charges) — the
                        legacy *PriceUsd field names notwithstanding. */}
                    {/* The card's name says Free already. */}
                    {formatMoney(price(), 'EUR', { minimumFractionDigits: 0 })}
                  </span>
                  <Show when={price() !== 0}>
                    <span style={{ 'font-size': '13px', color: 'var(--text-secondary)' }}>
                      {per()}
                    </span>
                  </Show>
                  <Show when={p.reference}>
                    {(then) => (
                      <div
                        data-testid="reference-price"
                        style={{
                          'font-size': '12px',
                          color: 'var(--text-secondary)',
                          'margin-top': '2px',
                        }}
                      >
                        {PLANS.priceOn({
                          date: formatDate(then().date, 'dayLong'),
                          price: formatMoney(
                            interval() === 'annual' ? then().annual : then().monthly,
                            'EUR',
                            { minimumFractionDigits: 0 }
                          ),
                        })}
                      </div>
                    )}
                  </Show>
                </div>

                <div style={{ flex: 1 }}>
                  <Show when={planBelow(p)}>
                    {(below) => (
                      <div
                        style={{
                          'font-size': '12.5px',
                          'font-weight': 600,
                          color: 'var(--text-secondary)',
                          margin: '0 0 8px',
                        }}
                      >
                        {PLANS.everythingIn({ plan: below().name })}
                      </div>
                    )}
                  </Show>
                  <For each={addedRows(p)}>{(r) => row(r.on, r.label)}</For>
                </div>

                {/* CTA */}
                <div style={{ 'margin-top': '14px' }}>
                  <Show
                    when={statusOf() === 'ready'}
                    fallback={
                      <Show when={statusOf() === 'waiting'}>
                        <FigureBar chars={14} />
                      </Show>
                    }
                  >
                    <Show when={mine()}>
                      <Show
                        when={p.id !== 'free' && !comped()}
                        fallback={
                          <div
                            style={{
                              'text-align': 'center',
                              'font-size': '13px',
                              color: 'var(--text-secondary)',
                              padding: '8px',
                            }}
                          >
                            {p.id === 'free' ? PLANS.freeForever : PLANS.granted}
                          </div>
                        }
                      >
                        {/* Monthly -> annual, on the tier they already hold. The worker moves the
                            existing subscription onto the annual price; no second subscription, no
                            redirect. It leads the card because it is the action being looked at —
                            somebody on monthly who flipped this toggle to Annual is asking for
                            exactly this, and until now the card answered with "Manage
                            subscription". */}
                        <Show when={canSwitchToAnnual(p.id)}>
                          <button
                            type="button"
                            onClick={() => {
                              props.onUpgrade(p.id, 'annual')
                            }}
                            disabled={props.busyKey() !== null || !props.configured()}
                            style={ctaStyle(true)}
                            data-testid="switch-to-annual"
                          >
                            {props.busyKey() === p.id ? PLANS.switching : PLANS.switchToAnnual}
                          </button>
                          <div
                            style={{
                              'text-align': 'center',
                              'font-size': '11.5px',
                              color: 'var(--text-secondary)',
                              margin: '6px 0 10px',
                            }}
                          >
                            {PLANS.differenceAdded}
                          </div>
                        </Show>
                        <Show when={!props.manageElsewhere}>
                          <button
                            type="button"
                            onClick={props.onManage}
                            disabled={props.busyKey() !== null}
                            style={ctaStyle(false)}
                            data-testid="manage-subscription"
                          >
                            {props.busyKey() === 'manage' ? PLANS.redirecting : PLANS.manage}
                          </button>
                          {/* Said out loud, because "manage" is where cancelling lives and nobody
                              guesses that from the word. */}
                          <div
                            style={{
                              'text-align': 'center',
                              'font-size': '11.5px',
                              color: 'var(--text-secondary)',
                              'margin-top': '6px',
                            }}
                          >
                            {PLANS.manageMeans}
                          </div>
                        </Show>
                        {/* Annual, looking at monthly. Deliberately not a button: dropping to a
                            cheaper interval mid-period leaves a credit rather than a refund, and
                            that is a conversation, not a click. */}
                        <Show when={wantsMonthlyFromAnnual(p.id)}>
                          <div
                            style={{
                              'text-align': 'center',
                              'font-size': '11.5px',
                              color: 'var(--text-secondary)',
                              'margin-top': '6px',
                            }}
                            data-testid="annual-to-monthly-note"
                          >
                            {PLANS.billedAnnually}
                          </div>
                        </Show>
                      </Show>
                    </Show>
                    {/* A tier with no price wired yet says so as words, not as a primary button
                        that cannot be pressed. */}
                    <Show when={!mine() && p.id !== 'free' && !upgradeOffered(p.id)}>
                      <div
                        style={{
                          'text-align': 'center',
                          'font-size': '13px',
                          color: 'var(--text-secondary)',
                          padding: '8px',
                        }}
                        data-testid="plan-coming-soon"
                      >
                        {PLANS.comingSoon}
                      </div>
                    </Show>
                    <Show when={!mine() && p.id !== 'free' && upgradeOffered(p.id)}>
                      <button
                        type="button"
                        onClick={() => {
                          props.onUpgrade(p.id, interval())
                        }}
                        disabled={
                          props.busyKey() !== null ||
                          !props.configured() ||
                          upgradeBlocked() !== null ||
                          !props.availablePlans().includes(p.id)
                        }
                        style={ctaStyle(recommended)}
                      >
                        {props.busyKey() === p.id
                          ? switchesInPlace()
                            ? PLANS.switching
                            : PLANS.redirecting
                          : ctaLabel(p.id)}
                      </button>
                    </Show>
                  </Show>
                </div>
              </div>
            )
          }}
        </For>
      </div>

      <Show when={statusOf() === 'ready' && !props.configured()}>
        <p style={{ 'font-size': '12px', color: 'var(--text-secondary)', margin: '14px 0 0' }}>
          {PLANS.notConfigured}
        </p>
      </Show>
      <Show when={statusOf() === 'ready' && props.configured() && upgradeBlocked() !== null}>
        <p
          style={{ 'font-size': '12px', color: 'var(--text-secondary)', margin: '14px 0 0' }}
          data-testid="upgrade-blocked-reason"
        >
          {upgradeBlocked()}
        </p>
      </Show>
      <p style={{ 'font-size': '12px', color: 'var(--text-secondary)', margin: '10px 0 0' }}>
        {notices().beta} {notices().fairUse}
      </p>
      <Show when={priceLists().length > 0}>
        <p style={{ 'font-size': '12px', margin: '4px 0 0' }}>
          <For each={priceLists()}>
            {(list, i) => (
              <a
                href={`${API}${list.path}`}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="price-list"
                style={{
                  display: 'inline-block',
                  padding: '14px 14px 14px 0',
                  color: 'var(--primary-text)',
                }}
              >
                {i() === 0
                  ? PLANS.priceList
                  : PLANS.priceListOf({ date: formatDate(dayOfMoment(list.publishedAt)) })}
              </a>
            )}
          </For>
        </p>
      </Show>
    </div>
  )
}

function ctaStyle(primary: boolean) {
  return {
    width: '100%',
    'justify-content': 'center',
    padding: '8px 12px',
    'border-radius': '8px',
    'font-size': '13px',
    'font-weight': 600,
    cursor: 'pointer',
    border: primary ? 'none' : '1px solid var(--border, rgba(255,255,255,0.16))',
    background: primary ? 'var(--primary)' : 'transparent',
    color: primary ? 'var(--on-primary)' : 'var(--text)',
  } as const
}
