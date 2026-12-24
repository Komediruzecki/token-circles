/**
 * Settings, General: installing the app, appearance, the base currency, about this space and
 * email reminders.
 */
import { For, Show } from 'solid-js'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { AboutThisSpace } from '../../components/guidance/AboutThisSpace'
import InfoTip from '../../components/InfoTip'
import { canOfferInstall, InstallAppButton } from '../../components/InstallAppButton'
import OrbitalToggle from '../../components/OrbitalToggle'
import Toggle from '../../components/Toggle'
import { SwitchToOwnProfile } from '../../components/TotalsOnlyPage'
import { emailAlertsLocked } from '../../core/billingStore'
import { CURRENCY_OPTIONS } from '../../core/currencies'
import { activeIsTotalsOnly, activeIsViewOnly } from '../../core/profileAccess'
import { slots, withSlots } from '../../core/richText'
import { setSingleKeyShortcuts, singleKeyShortcuts } from '../../core/singleKeySwitch'
import { getStorageMode } from '../../core/storage/storageFactory'
import { theme } from '../../core/theme'
import { setStickyPeriodBar, stickyPeriodBar } from '../../core/uiPrefs'
import { WORDS } from '../../core/words.messages'
import styles from '../SettingsPage.module.css'
import WeekOneMails from '../WeekOneMails'
import { APPEARANCE } from './appearance.messages'
import { GENERAL } from './general.messages'
import {
  CardHead,
  IconBell,
  IconCheck,
  IconCoin,
  IconFileText,
  IconInstall,
  IconMail,
  IconPin,
  IconSend,
  IconSun,
} from './settingsUi'
import type { SettingsState } from './settingsState'

export function GeneralSection(props: { state: SettingsState }) {
  const {
    currencyForm,
    darkMode,
    setDarkMode,
    storageMode,
    notif,
    setNotif,
    notifBusy,
    notifForm,
    resubscribeBusy,
    resubscribeError,
    resubscribe,
    sendTestEmail,
    openView,
    accountEmail,
    pickTab,
    handleExport,
  } = props.state
  return (
    <>
      {/* Drawn only when this browser can actually install — see InstallAppButton, which
          renders nothing rather than offering a button that could not work. */}
      <Show when={canOfferInstall()}>
        <div class={styles.card} data-test-id="settings-install">
          <CardHead icon={<IconInstall />} title={GENERAL.install} />
          {/* In local-first a Home Screen app starts without this browser's data: its steps take a
              backup along (InstallAppButton). */}
          <InstallAppButton
            onBackup={getStorageMode() === 'serverless' ? () => void handleExport() : undefined}
          />
        </div>
      </Show>
      <div class={styles.card} data-tour="settings-theme">
        <CardHead icon={<IconSun />} title={APPEARANCE.title} />
        <div class={styles.row}>
          <span class={styles.rowLabel}>{APPEARANCE.theme}</span>
          <span class={styles.segmented}>
            <span>{APPEARANCE.light}</span>
            {/* The celestial brand switch — sun rides the orbit into a starry night. */}
            <OrbitalToggle
              id="setting-dark-mode"
              checked={darkMode}
              onChange={(v) => {
                setDarkMode(v)
                theme.setTheme(v ? 'dark' : 'light')
              }}
              aria-label={APPEARANCE.darkMode}
            />
            <span>{APPEARANCE.dark}</span>
          </span>
        </div>
        <div class={styles.row}>
          <span class={styles.rowLabelInfo}>
            <span class={styles.rowLabel}>{APPEARANCE.periodBar}</span>
            <InfoTip
              text={APPEARANCE.periodBarInfo}
              label={APPEARANCE.aboutPeriodBar}
              testId="settings-sticky-period-info"
              overhang
            />
          </span>
          <OrbitalToggle
            id="setting-sticky-period"
            checked={stickyPeriodBar}
            onChange={setStickyPeriodBar}
            aria-label={APPEARANCE.periodBar}
          />
        </div>
        <div class={styles.row}>
          <span class={styles.rowLabelInfo}>
            <span class={styles.rowLabel}>{APPEARANCE.singleKeys}</span>
            <InfoTip
              text={APPEARANCE.singleKeysInfo}
              label={APPEARANCE.aboutSingleKeys}
              testId="settings-single-keys-info"
              overhang
            />
          </span>
          <OrbitalToggle
            id="setting-single-keys"
            checked={singleKeyShortcuts}
            onChange={setSingleKeyShortcuts}
            aria-label={APPEARANCE.singleKeys}
          />
        </div>
      </div>

      <div class={styles.card} data-tour="settings-currency">
        <CardHead icon={<IconCoin />} title={GENERAL.baseCurrency} />
        <form class={styles.currencyForm} {...currencyForm.attrs}>
          <FormNotice form={currencyForm} />
          <Field
            form={currencyForm}
            name="currency"
            label={GENERAL.baseCurrency}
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
          title={GENERAL.aboutSpace}
          info={{
            text: GENERAL.aboutSpaceInfo,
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
                {GENERAL.answersTotalsOnly}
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
                {GENERAL.answersViewOnly}
              </span>
              <SwitchToOwnProfile
                class={styles.btnSecondary}
                testId="about-space-view-only-switch"
              />
            </div>
          </Show>
          <AboutThisSpace />
        </Show>
      </div>

      <Show when={storageMode() === 'self-hosted' && notif()}>
        <div class={styles.card}>
          <CardHead icon={<IconMail />} title={GENERAL.reminders} />
          {/* Said only on a plan without email alerts: it said "Requires a paid plan." on every plan
              that has them. */}
          <Show when={emailAlertsLocked()}>
            <p style="margin: 0 0 12px; color: var(--text-secondary); font-size: 13px;">
              {withSlots(GENERAL.alertsArePremium(slots('plans')), {
                plans: () => (
                  <button
                    onclick={(event) => {
                      openView('billing', event.currentTarget)
                    }}
                    style="background:none; border:none; padding:0; color:var(--primary-text); cursor:pointer; text-decoration:underline; font:inherit;"
                  >
                    {GENERAL.seePlans}
                  </button>
                ),
              })}
            </p>
          </Show>
          <form
            {...notifForm.attrs}
            onSubmit={(event) => {
              // A plan without email alerts can't save here, as the dimmed buttons say.
              if (emailAlertsLocked()) event.preventDefault()
              else void notifForm.submit(event)
            }}
            data-test-id="settings-notifications-form"
          >
            <FormNotice form={notifForm} />
            <p class={styles.mailsGoTo} data-test-id="settings-reminders-address">
              {withSlots(GENERAL.mailsGoTo(slots('email')), {
                email: () => <strong>{accountEmail()}</strong>,
              })}
              <button
                type="button"
                class={styles.inlineLink}
                data-test-id="settings-reminders-change-address"
                onclick={() => {
                  pickTab('account')
                }}
              >
                {GENERAL.change}
              </button>
            </p>
            <Show when={notif()?.unsubscribed && !emailAlertsLocked()}>
              <div
                class={styles.remindersUnsubscribed}
                data-test-id="settings-reminders-unsubscribed"
              >
                <p>{GENERAL.unsubscribed}</p>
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
                    title={GENERAL.resubscribeHint}
                  >
                    <IconMail />
                    {GENERAL.resubscribe}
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
              <span class={styles.rowLabel}>{GENERAL.notifications}</span>
              <Toggle
                checked={() => notifForm.values.emailNotifications}
                disabled={emailAlertsLocked()}
                onChange={(v) => notifForm.set('emailNotifications', v)}
                aria-label={GENERAL.notifications}
              />
            </div>
            <div
              class={`${styles.row} ${styles.rowSub}`}
              style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
            >
              <span class={styles.rowLabel}>{GENERAL.budgetAlerts}</span>
              <Toggle
                checked={() => notifForm.values.budgetAlerts}
                disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                onChange={(v) => notifForm.set('budgetAlerts', v)}
                aria-label={GENERAL.budgetAlerts}
              />
            </div>
            <div
              class={`${styles.row} ${styles.rowSub}`}
              style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
            >
              <span class={styles.rowLabel}>{GENERAL.spendingReport}</span>
              <Toggle
                checked={() => notifForm.values.spendingReport}
                disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                onChange={(v) => notifForm.set('spendingReport', v)}
                aria-label={GENERAL.spendingReport}
              />
            </div>
            <div
              class={`${styles.row} ${styles.rowSub}`}
              style={`opacity:${notifForm.values.emailNotifications ? 1 : 0.5};`}
            >
              <span class={styles.rowLabel}>{GENERAL.upcomingBills}</span>
              <Toggle
                checked={() => notifForm.values.billsReminders}
                disabled={!notifForm.values.emailNotifications || emailAlertsLocked()}
                onChange={(v) => notifForm.set('billsReminders', v)}
                aria-label={GENERAL.upcomingBills}
              />
            </div>
            <div
              class={`${styles.row} ${styles.rowSub}`}
              style={`opacity:${notifForm.values.emailNotifications && notifForm.values.billsReminders ? 1 : 0.5};`}
            >
              <span class={styles.rowLabel}>{GENERAL.withSubscriptions}</span>
              <Toggle
                checked={() => notifForm.values.billsSubscriptions}
                disabled={
                  !notifForm.values.emailNotifications ||
                  !notifForm.values.billsReminders ||
                  emailAlertsLocked()
                }
                onChange={(v) => notifForm.set('billsSubscriptions', v)}
                aria-label={GENERAL.subscriptionsInMail}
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
                title={GENERAL.saveNotifications}
              >
                <IconCheck />
                {WORDS.save}
              </SubmitButton>
              <button
                type="button"
                class={styles.iconAction}
                onclick={() => void sendTestEmail()}
                disabled={notifBusy() || notifForm.submitting()}
                title={GENERAL.testMailHint}
                aria-label={GENERAL.testMailHint}
              >
                <IconSend />
                {GENERAL.testMail}
              </button>
              <button
                type="button"
                class={styles.iconAction}
                onclick={() => void sendTestEmail('spending')}
                disabled={notifBusy() || notifForm.submitting()}
                title={GENERAL.testSpendingHint}
                aria-label={GENERAL.testSpendingHint}
              >
                <IconFileText />
                {GENERAL.testSpending}
              </button>
              <button
                type="button"
                class={styles.iconAction}
                onclick={() => void sendTestEmail('budget')}
                disabled={notifBusy() || notifForm.submitting()}
                title={GENERAL.testBudgetHint}
                aria-label={GENERAL.testBudgetHint}
              >
                <IconBell />
                {GENERAL.testBudget}
              </button>
              <button
                type="button"
                class={styles.iconAction}
                onclick={() => void sendTestEmail('bills')}
                disabled={notifBusy() || notifForm.submitting()}
                title={GENERAL.testBillsHint}
                aria-label={GENERAL.testBillsHint}
              >
                <IconFileText />
                {GENERAL.testBills}
              </button>
            </div>
          </form>
        </div>
      </Show>
    </>
  )
}
