/**
 * Settings, the general tab: moved out of features/Settings.tsx as it was (no change in behaviour).
 */
import { For, Show } from 'solid-js'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { AboutThisSpace } from '../../components/guidance/AboutThisSpace'
import InfoTip from '../../components/InfoTip'
import { canOfferInstall, InstallAppButton } from '../../components/InstallAppButton'
import OrbitalToggle from '../../components/OrbitalToggle'
import Toggle from '../../components/Toggle'
import { SwitchToOwnProfile } from '../../components/TotalsOnlyPage'
import { WriteFieldset } from '../../components/WriteGate'
import { emailAlertsLocked } from '../../core/billingStore'
import { CURRENCY_OPTIONS } from '../../core/currencies'
import { activeIsTotalsOnly, activeIsViewOnly } from '../../core/profileAccess'
import { setSingleKeyShortcuts, singleKeyShortcuts } from '../../core/singleKeySwitch'
import { theme } from '../../core/theme'
import { setStickyPeriodBar, stickyPeriodBar } from '../../core/uiPrefs'
import styles from '../SettingsPage.module.css'
import WeekOneMails from '../WeekOneMails'
import {
  CardHead,
  IconBell,
  IconCheck,
  IconCoin,
  IconDatabase,
  IconFileText,
  IconInstall,
  IconMail,
  IconPin,
  IconSend,
  IconSun,
  IconX,
} from './settingsUi'
import type { SettingsState } from './settingsState'

export function GeneralSection(props: { state: SettingsState }) {
  const {
    currencyForm,
    darkMode,
    setDarkMode,
    storageMode,
    showStorageWarning,
    migrateDataEnabled,
    setMigrateDataEnabled,
    migrating,
    setActiveTab,
    notif,
    setNotif,
    notifBusy,
    emailChangeBusy,
    pendingTaken,
    notifForm,
    resendEmailChange,
    resubscribeBusy,
    resubscribeError,
    resubscribe,
    cancelEmailChange,
    sendTestEmail,
    handleStorageModeChange,
    applyStorageMode,
  } = props.state
  return (
    <>
      {/* Drawn only when this browser can actually install — see InstallAppButton, which
          renders nothing rather than offering a button that could not work. */}
      <Show when={canOfferInstall()}>
        <div class={styles.card}>
          <CardHead icon={<IconInstall />} title="Install as an app" />
          <InstallAppButton />
        </div>
      </Show>
      <div class={styles.card} data-tour="settings-theme">
        <CardHead icon={<IconSun />} title="Appearance" />
        <div class={styles.row}>
          <span class={styles.rowLabel}>Theme</span>
          <span class={styles.segmented}>
            <span>Light</span>
            {/* The celestial brand switch — sun rides the orbit into a starry night. */}
            <OrbitalToggle
              id="setting-dark-mode"
              checked={darkMode}
              onChange={(v) => {
                setDarkMode(v)
                theme.setTheme(v ? 'dark' : 'light')
              }}
              aria-label="Dark mode"
            />
            <span>Dark</span>
          </span>
        </div>
        <div class={styles.row}>
          <span class={styles.rowLabelInfo}>
            <span class={styles.rowLabel}>Keep the period bar in view</span>
            <InfoTip
              text="Pins the month control to the top while a page scrolls, so you can change period without scrolling back up."
              label="About Keep the period bar in view"
              testId="settings-sticky-period-info"
              overhang
            />
          </span>
          <OrbitalToggle
            id="setting-sticky-period"
            checked={stickyPeriodBar}
            onChange={setStickyPeriodBar}
            aria-label="Keep the period bar in view"
          />
        </div>
        <div class={styles.row}>
          <span class={styles.rowLabelInfo}>
            <span class={styles.rowLabel}>Single-key shortcuts</span>
            <InfoTip
              text="N presses the add button, T adds a transaction and ? lists the shortcuts. Turn them off if you use speech input or keys get pressed by accident."
              label="About Single-key shortcuts"
              testId="settings-single-keys-info"
              overhang
            />
          </span>
          <OrbitalToggle
            id="setting-single-keys"
            checked={singleKeyShortcuts}
            onChange={setSingleKeyShortcuts}
            aria-label="Single-key shortcuts"
          />
        </div>
      </div>

      <div class={styles.card} data-tour="settings-currency">
        <CardHead icon={<IconCoin />} title="Base Currency" />
        <form class={styles.currencyForm} {...currencyForm.attrs}>
          <FormNotice form={currencyForm} />
          <Field
            form={currencyForm}
            name="currency"
            label="Base currency"
            labelClass={styles.visuallyHidden}
          >
            {(control) => (
              <select
                {...control}
                class={styles.formControl}
                data-test-id="settings-currency-select"
                onChange={(event) => {
                  currencyForm.choose(event.currentTarget.value)
                }}
                disabled={currencyForm.submitting()}
              >
                {/* Each option says whether it is the one chosen: the select's own value is
                    set before its options are there to take it. */}
                <For each={CURRENCY_OPTIONS}>
                  {(currency) => (
                    <option
                      value={currency.code}
                      selected={currency.code === currencyForm.values.currency}
                    >
                      {currency.name}
                    </option>
                  )}
                </For>
              </select>
            )}
          </Field>
        </form>
      </div>

      <div class={styles.card} data-test-id="settings-about-space">
        <CardHead
          icon={<IconPin />}
          title="About this space"
          info={{
            text: 'Each space keeps its own answers.',
            testId: 'settings-about-space-info',
          }}
        />
        {/* The answers are the owner's, and their reads are refused on a profile shared
            as totals only: the reason and the way back instead of a failed load. */}
        <Show
          when={!activeIsTotalsOnly()}
          fallback={
            <div
              style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px;"
              data-test-id="about-space-totals-only"
            >
              <span style="font-size: 13px; color: var(--text-secondary);">
                The owner shares totals only for this profile, so its answers stay with them.
              </span>
              <SwitchToOwnProfile
                class={styles.btnSecondary}
                testId="about-space-totals-only-switch"
              />
            </div>
          }
        >
          {/* As View only the answers show and stay the owner's to change. */}
          <Show when={activeIsViewOnly()}>
            <div
              style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px;"
              data-test-id="about-space-view-only"
            >
              <span style="font-size: 13px; color: var(--text-secondary);">
                The owner shares this profile as View only, so its answers are theirs to change.
              </span>
              <SwitchToOwnProfile
                class={styles.btnSecondary}
                testId="about-space-view-only-switch"
              />
            </div>
          </Show>
          <WriteFieldset>
            <AboutThisSpace />
          </WriteFieldset>
        </Show>
      </div>

      <div class={styles.card} data-tour="settings-storage">
        <CardHead icon={<IconDatabase />} title="Storage" tag="PDF reports moved to Exports" />
        <select
          class={styles.formControl}
          value={storageMode()}
          onchange={handleStorageModeChange}
          style="max-width: 340px;"
        >
          <option value="self-hosted">Server (Cloud Database)</option>
          <option value="serverless">Local (Browser Storage)</option>
        </select>
        {showStorageWarning() && storageMode() === 'serverless' && (
          <div class={styles.warningBox}>
            <strong>Switch to Local Mode</strong>
            <p style="margin-top: 8px; color: var(--text-secondary); font-size: 13px;">
              Your data will be completely offline and stored in your browser's IndexedDB. You will
              not be able to sync across devices unless you export/import manually.
            </p>
            <div class={styles.row}>
              <span class={styles.rowLabel} style="font-size: 13px; color: var(--text-secondary);">
                Migrate all profiles from cloud storage to this browser
              </span>
              <Toggle
                checked={migrateDataEnabled}
                onChange={(v) => setMigrateDataEnabled(v)}
                aria-label="Migrate existing data to browser storage"
              />
            </div>
            <button
              class={styles.btnPrimary}
              onclick={applyStorageMode}
              disabled={migrating()}
              style="margin-top: 12px;"
            >
              {migrating()
                ? 'Migrating...'
                : migrateDataEnabled()
                  ? 'Migrate & Switch'
                  : 'Switch to Local Mode'}
            </button>
          </div>
        )}
        {showStorageWarning() && storageMode() === 'self-hosted' && (
          <div class={styles.warningBox}>
            <strong>Switch to Server Mode</strong>
            <p style="margin-top: 8px; color: var(--text-secondary); font-size: 13px;">
              Your data will be stored in your signed-in cloud account and can sync across devices.
            </p>
            <div class={styles.row}>
              <span class={styles.rowLabel} style="font-size: 13px; color: var(--text-secondary);">
                Migrate all browser profiles to your cloud account
              </span>
              <Toggle
                checked={migrateDataEnabled}
                onChange={(v) => setMigrateDataEnabled(v)}
                aria-label="Migrate existing browser data to cloud storage"
              />
            </div>
            <button
              class={styles.btnPrimary}
              onclick={applyStorageMode}
              disabled={migrating()}
              style="margin-top: 12px;"
            >
              {migrating()
                ? 'Migrating...'
                : migrateDataEnabled()
                  ? 'Migrate & Switch'
                  : 'Switch to Server Mode'}
            </button>
          </div>
        )}
        {!showStorageWarning() && storageMode() === 'serverless' && (
          <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13px;">
            Local mode: your data stays in this browser and works offline.
          </p>
        )}
        {!showStorageWarning() && storageMode() === 'self-hosted' && (
          <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13px;">
            Currently connected to cloud storage.
          </p>
        )}
      </div>

      <Show when={storageMode() === 'self-hosted' && notif()}>
        <div class={styles.card}>
          <CardHead icon={<IconMail />} title="Email reminders" />
          <Show
            when={emailAlertsLocked()}
            fallback={
              <p style="margin: 0 0 12px; color: var(--text-secondary); font-size: 13px;">
                Requires a paid plan.
              </p>
            }
          >
            <p style="margin: 0 0 12px; color: var(--text-secondary); font-size: 13px;">
              Email alerts are a Premium feature.{' '}
              <button
                onclick={() => setActiveTab('billing')}
                style="background:none; border:none; padding:0; color:var(--primary-text); cursor:pointer; text-decoration:underline; font:inherit;"
              >
                See plans
              </button>{' '}
              to enable budget alerts and spending reports.
            </p>
          </Show>
          <form
            {...notifForm.attrs}
            onSubmit={(event) => {
              // A plan without email alerts can't save here, as the dimmed buttons say, so
              // Enter in the address does nothing either.
              if (emailAlertsLocked()) event.preventDefault()
              else void notifForm.submit(event)
            }}
            data-test-id="settings-notifications-form"
          >
            <FormNotice form={notifForm} />
            <div class={styles.formGroup}>
              <Field
                form={notifForm}
                name="email"
                label="Email address"
                labelClass={styles.formLabel}
              >
                {(control) => (
                  <input
                    {...control}
                    class={styles.formControl}
                    type="email"
                    autocomplete="email"
                    data-test-id="settings-email-input"
                    value={notifForm.values.email}
                    onInput={(e) => notifForm.set('email', e.currentTarget.value)}
                    placeholder="you@example.com"
                    style="max-width: 340px;"
                  />
                )}
              </Field>
              {/* Outside the plan-locked actions below: a change already waiting can always
                be sent again or canceled. */}
              <Show when={notif()?.pendingEmail}>
                {(pending) => (
                  <div class={styles.pendingEmail} data-test-id="settings-email-pending">
                    <Show
                      when={!pendingTaken()}
                      fallback={
                        <p>
                          Another account uses <strong>{pending()}</strong> now, so this change
                          can't finish. Cancel it, or save a different address.
                        </p>
                      }
                    >
                      <p>
                        We sent a link to <strong>{pending()}</strong>. Your sign-in address changes
                        when you open it.
                      </p>
                    </Show>
                    <div class={styles.pendingEmailActions}>
                      <Show when={!pendingTaken()}>
                        <button
                          type="button"
                          class={styles.iconAction}
                          data-test-id="settings-email-resend"
                          onclick={() => void resendEmailChange()}
                          disabled={emailChangeBusy()}
                          title={`Send the link to ${pending()} again`}
                        >
                          <IconSend />
                          Send again
                        </button>
                      </Show>
                      <button
                        type="button"
                        class={styles.iconAction}
                        data-test-id="settings-email-cancel"
                        onclick={() => void cancelEmailChange()}
                        disabled={emailChangeBusy()}
                        title="Keep your current address and stop the link from working"
                      >
                        <IconX />
                        Cancel change
                      </button>
                    </div>
                  </div>
                )}
              </Show>
            </div>
            <Show when={notif()?.unsubscribed && !emailAlertsLocked()}>
              <div
                class={styles.remindersUnsubscribed}
                data-test-id="settings-reminders-unsubscribed"
              >
                <p>You turned reminder mails off with the unsubscribe link in one of them.</p>
                <Show when={resubscribeError()}>
                  {(message) => <p role="alert">{message()}</p>}
                </Show>
                <div class={styles.pendingEmailActions}>
                  <button
                    type="button"
                    class={styles.iconAction}
                    data-test-id="settings-reminders-resubscribe"
                    onclick={() => void resubscribe()}
                    disabled={resubscribeBusy()}
                    title="Start budget alerts, spending reports and bill reminders again, as your switches are saved"
                  >
                    <IconMail />
                    Send me reminders again
                  </button>
                </div>
              </div>
            </Show>
            {/* Outside the plan lock: every account gets the week-one mails. */}
            <WeekOneMails
              loaded={notif()!}
              onSaved={(on) => setNotif((n) => (n ? { ...n, weekOneMails: on } : n))}
            />
            <div class={styles.row}>
              <span class={styles.rowLabel}>Enable email notifications</span>
              <Toggle
                checked={() => notifForm.values.emailNotifications}
                disabled={emailAlertsLocked()}
                onChange={(v) => notifForm.set('emailNotifications', v)}
                aria-label="Enable email notifications"
              />
            </div>
            <div
              class={`${styles.row} ${styles.rowSub}`}
              style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
            >
              <span class={styles.rowLabel}>Budget alerts (weekly)</span>
              <Toggle
                checked={() => notifForm.values.budgetAlerts}
                disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                onChange={(v) => notifForm.set('budgetAlerts', v)}
                aria-label="Budget alerts (weekly)"
              />
            </div>
            <div
              class={`${styles.row} ${styles.rowSub}`}
              style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
            >
              <span class={styles.rowLabel}>Spending report (biweekly)</span>
              <Toggle
                checked={() => notifForm.values.spendingReport}
                disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                onChange={(v) => notifForm.set('spendingReport', v)}
                aria-label="Spending report (biweekly)"
              />
            </div>
            <div
              class={`${styles.row} ${styles.rowSub}`}
              style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
            >
              <span class={styles.rowLabel}>Upcoming bills (daily)</span>
              <Toggle
                checked={() => notifForm.values.billsReminders}
                disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                onChange={(v) => notifForm.set('billsReminders', v)}
                aria-label="Upcoming bills (daily)"
              />
            </div>
            <div
              class={`${styles.row} ${styles.rowSub}`}
              style={`opacity:${notifForm.values.emailNotifications && notifForm.values.billsReminders ? 1 : 0.5};`}
            >
              <span class={styles.rowLabel}>
                Subscriptions too, and ask when one stops charging
              </span>
              <Toggle
                checked={() => notifForm.values.billsSubscriptions}
                disabled={
                  !notifForm.values.emailNotifications ||
                  !notifForm.values.billsReminders ||
                  emailAlertsLocked()
                }
                onChange={(v) => notifForm.set('billsSubscriptions', v)}
                aria-label="Subscriptions in the bills email"
                data-test-id="settings-bills-subscriptions"
              />
            </div>
            <div
              class={styles.actions}
              style={emailAlertsLocked() ? 'opacity:0.55; pointer-events:none;' : undefined}
            >
              <SubmitButton
                class={`${styles.iconAction} ${styles.iconActionPrimary}`}
                busy={notifForm.submitting()}
                data-test-id="settings-notifications-save"
                title="Save notification settings"
              >
                <IconCheck />
                Save
              </SubmitButton>
              <button
                type="button"
                class={styles.iconAction}
                onclick={() => void sendTestEmail()}
                disabled={notifBusy() || notifForm.submitting()}
                title="Send a test email to check delivery"
                aria-label="Send a test email to check delivery"
              >
                <IconSend />
                Test
              </button>
              <button
                type="button"
                class={styles.iconAction}
                onclick={() => void sendTestEmail('spending')}
                disabled={notifBusy() || notifForm.submitting()}
                title="Emails you the real spending report, built from your data, right now"
                aria-label="Emails you the real spending report, built from your data, right now"
              >
                <IconFileText />
                Spending
              </button>
              <button
                type="button"
                class={styles.iconAction}
                onclick={() => void sendTestEmail('budget')}
                disabled={notifBusy() || notifForm.submitting()}
                title="Emails you the real budget alert, built from your data, right now"
                aria-label="Emails you the real budget alert, built from your data, right now"
              >
                <IconBell />
                Budget
              </button>
              <button
                type="button"
                class={styles.iconAction}
                onclick={() => void sendTestEmail('bills')}
                disabled={notifBusy() || notifForm.submitting()}
                title="Emails you the real upcoming-bills reminder, built from your data, right now"
                aria-label="Emails you the real upcoming-bills reminder, built from your data, right now"
              >
                <IconFileText />
                Bills
              </button>
            </div>
          </form>
        </div>
      </Show>
    </>
  )
}
