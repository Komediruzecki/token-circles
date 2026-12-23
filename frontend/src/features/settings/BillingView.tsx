/**
 * Settings, Account, Plan & billing: a subview, opened from its row in Account.
 */
import { Show } from 'solid-js'
import BillingPlans from '../../components/BillingPlans'
import { Figure } from '../../components/Figure'
import { ResendVerification } from '../../components/ResendVerification'
import TokenOrbitLink from '../../components/TokenOrbitLink'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import styles from '../SettingsPage.module.css'
import { CardHead, IconBilling, SubviewHead } from './settingsUi'
import type { SettingsState } from './settingsState'

export function BillingView(props: { state: SettingsState }) {
  const {
    billing,
    billingStatusLine,
    billingConfirming,
    billingRead,
    loadBilling,
    canManageBilling,
    billingBusyKey,
    choosePlan,
    redirectToStripe,
    closeView,
  } = props.state
  return (
    <>
      <SubviewHead section="Account" title="Plan & billing" onBack={closeView} />
      <div class={styles.card}>
        <CardHead icon={<IconBilling />} title="Your plan" />
        {/* Waiting on a checkout says so; anything else waits for the status read. */}
        <Show
          when={billingConfirming() || billingRead() !== 'failed'}
          fallback={
            <DidNotLoad testId="settings-billing" onRetry={() => void loadBilling()}>
              Your plan didn't load.
            </DidNotLoad>
          }
        >
          <p
            style={`margin: 0 0 ${canManageBilling() ? '10px' : '16px'}; font-size: 13px; color: ${billingStatusLine().color};`}
            data-test-id="settings-billing-status"
          >
            <Figure state={billingConfirming() ? 'ready' : billingRead()} chars={24}>
              {billingStatusLine().text}
            </Figure>
          </p>
        </Show>
        {/* The portal is where cancelling, switching plan and replacing a card all live,
            and until now the only way to it was a button on one card in the grid below —
            which competes with the Upgrade buttons beside it and is easy to read as one
            more of them. Someone looking for "how do I cancel" reads the status line
            first, so the way out belongs directly under it. */}
        <Show when={canManageBilling()}>
          <p style="margin: 0 0 16px; font-size: 13px;">
            <TokenOrbitLink
              onClick={() =>
                redirectToStripe(
                  '/api/billing/portal',
                  "Couldn't open the billing portal. Try again.",
                  'manage'
                )
              }
              disabled={billingBusyKey() !== null}
              busy={billingBusyKey() === 'manage'}
              data-testid="billing-manage-link"
            >
              {billingBusyKey() === 'manage'
                ? 'Redirecting…'
                : 'Manage or cancel your subscription'}
            </TokenOrbitLink>
          </p>
        </Show>
        {/* Said here rather than discovered at the Stripe redirect: the checkout route
            refuses an unconfirmed address, and finding that out after leaving the app is
            the worst place to learn it. */}
        <Show when={billing()?.email_verification_required}>
          <p
            style="margin: 0 0 16px; font-size: 13px; color: var(--text-secondary);"
            data-testid="billing-verify-email-notice"
          >
            Confirm your email address before subscribing. Receipts, renewal notices and the way
            back into your account all go there.{' '}
            <ResendVerification variant="inline" data-testid="billing-resend-verification" />
          </p>
        </Show>
        <BillingPlans
          currentPlan={() => billing()?.plan ?? 'free'}
          manageElsewhere={canManageBilling()}
          configured={() => billing()?.configured ?? false}
          availablePlans={() => billing()?.availablePlans ?? []}
          comped={() => billing()?.status === 'comped'}
          status={billingRead}
          currentInterval={() => billing()?.interval}
          upgradeBlockedReason={() =>
            billing()?.email_verification_required === true
              ? 'Upgrading is available once your email address is confirmed.'
              : null
          }
          busyKey={billingBusyKey}
          onUpgrade={(plan, interval) => void choosePlan(plan, interval)}
          onManage={() =>
            redirectToStripe(
              '/api/billing/portal',
              "Couldn't open the billing portal. Try again.",
              'manage'
            )
          }
        />
      </div>
    </>
  )
}
