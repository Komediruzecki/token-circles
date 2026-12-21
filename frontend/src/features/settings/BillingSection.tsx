/**
 * Settings, the billing tab: moved out of features/Settings.tsx as it was (no change in behaviour).
 */
import { Show } from 'solid-js'
import AccountDeletion from '../../components/AccountDeletion'
import BillingPlans from '../../components/BillingPlans'
import { ResendVerification } from '../../components/ResendVerification'
import TokenOrbitLink from '../../components/TokenOrbitLink'
import styles from '../SettingsPage.module.css'
import { ACCOUNT_DELETION_ENABLED, CardHead, IconBilling } from './settingsUi'
import type { SettingsState } from './settingsState'

export function BillingSection(props: { state: SettingsState }) {
  const {
    billing,
    billingStatusLine,
    canManageBilling,
    billingBusyKey,
    choosePlan,
    redirectToStripe,
  } = props.state
  return (
    <>
      <div class={styles.card}>
        <CardHead icon={<IconBilling />} title="Plan & billing" />
        <p
          style={`margin: 0 0 ${canManageBilling() ? '10px' : '16px'}; font-size: 13px; color: ${billingStatusLine().color};`}
        >
          {billingStatusLine().text}
        </p>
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
            Confirm your email address before subscribing — receipts, renewal notices and the way
            back into your account all go there.{' '}
            <ResendVerification variant="inline" data-testid="billing-resend-verification" />
          </p>
        </Show>
        <BillingPlans
          currentPlan={() => billing()?.plan ?? 'free'}
          configured={() => billing()?.configured ?? false}
          availablePlans={() => billing()?.availablePlans ?? []}
          comped={() => billing()?.status === 'comped'}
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
      <Show when={ACCOUNT_DELETION_ENABLED}>
        <div class={styles.card}>
          <AccountDeletion />
        </div>
      </Show>
    </>
  )
}
