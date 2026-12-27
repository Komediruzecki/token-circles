/**
 * Settings, Account (a cloud account only): email and sign-in with Sign out at its top right and
 * the current plan's name linking to Plan & billing, security and, where it is offered, deleting
 * the account.
 */
import { createSignal, Show } from 'solid-js'
import { CAPTCHA_ACTIONS } from '../../../../shared/captchaActions'
import AccountDeletion from '../../components/AccountDeletion'
import CaptchaCheck from '../../components/CaptchaCheck'
import { createCaptchaGate } from '../../components/captchaGate'
import { createForm, Field, FormNotice, SubmitButton } from '../../components/form'
import PasskeySettings from '../../components/PasskeySettings'
import SignedInDevices from '../../components/SignedInDevices'
import TwofaSettings from '../../components/TwofaSettings'
import { api } from '../../core/api'
import { slots, withSlots } from '../../core/richText'
import { requestSignOut } from '../../core/signOutRequest'
import styles from '../SettingsPage.module.css'
import { ACCOUNT } from './account.messages'
import { SETTINGS } from './settings.messages'
import {
  ACCOUNT_DELETION_ENABLED,
  CardHead,
  IconAccount,
  IconCheck,
  IconSend,
  IconShield,
  IconSignOut,
  IconX,
} from './settingsUi'
import { signInMethod } from './signInMethod'
import type { SettingsState } from './settingsState'

/**
 * A link to set a new password, mailed to the account's address: the reset flow the sign-in
 * screen's Forgot password sends (POST /api/auth/forgot-password), behind the same check.
 */
function NewPasswordLink(props: { email: string; hasPassword: boolean }) {
  const captcha = createCaptchaGate()
  const [sent, setSent] = createSignal(false)
  const form = createForm<Record<string, never>>({
    initial: {},
    check: () => ({}),
    blocked: captcha.asking,
    send: async () => {
      setSent(false)
      let token: string | undefined
      try {
        token = await captcha.next()
        await api.forgotPassword(props.email, token)
      } catch (error) {
        throw captcha.explain(error, token)
      }
    },
    saved: () => setSent(true),
    failure: () => ACCOUNT.linkNotSent,
  })
  return (
    <form {...form.attrs} class={styles.formGroup} data-test-id="settings-new-password">
      <FormNotice form={form} />
      <CaptchaCheck gate={captcha} action={CAPTCHA_ACTIONS.signIn} />
      <div class={styles.actionsRow}>
        <SubmitButton
          class={styles.btnSecondary}
          data-test-id="settings-new-password-send"
          busy={form.submitting()}
          blocked={captcha.asking()}
          aria-describedby={captcha.asking() ? captcha.hintId : undefined}
          busyLabel={captcha.busyLabel(ACCOUNT.sending)}
        >
          {props.hasPassword ? ACCOUNT.sendLinkForNewPassword : ACCOUNT.sendLinkForPassword}
        </SubmitButton>
      </div>
      <Show when={sent()}>
        <p class={styles.mailsGoTo} role="status" data-test-id="settings-new-password-sent">
          {withSlots(ACCOUNT.linkSent(slots('email')), {
            email: () => <strong>{props.email}</strong>,
          })}
        </p>
      </Show>
    </form>
  )
}

export function AccountSection(props: { state: SettingsState }) {
  const {
    accountInfo,
    notif,
    accountEmail,
    emailForm,
    pendingTaken,
    emailChangeBusy,
    resendEmailChange,
    cancelEmailChange,
    billing,
    planLabel,
    openBilling,
  } = props.state
  return (
    <>
      <div class={styles.card} data-test-id="settings-email-sign-in">
        <CardHead
          icon={<IconAccount />}
          title={ACCOUNT.emailAndSignIn}
          action={
            <button
              type="button"
              class={styles.iconAction}
              data-test-id="settings-sign-out"
              onclick={() => {
                requestSignOut()
              }}
            >
              <IconSignOut />
              {ACCOUNT.signOut}
            </button>
          }
        />
        <form {...emailForm.attrs} data-test-id="settings-email-form">
          <FormNotice form={emailForm} />
          <div class={styles.formGroup}>
            <Field
              form={emailForm}
              name="email"
              label={ACCOUNT.emailAddress}
              labelClass={styles.formLabel}
            >
              {(control) => (
                <input
                  {...control}
                  class={styles.formControl}
                  type="email"
                  autocomplete="email"
                  data-test-id="settings-email-input"
                  value={emailForm.values.email}
                  onInput={(e) => emailForm.set('email', e.currentTarget.value)}
                  style="max-width: 340px;"
                />
              )}
            </Field>
            <Show when={notif()?.pendingEmail}>
              {(pending) => (
                <div class={styles.pendingEmail} data-test-id="settings-email-pending">
                  <Show
                    when={!pendingTaken()}
                    fallback={
                      <p>
                        {withSlots(ACCOUNT.addressTaken(slots('email')), {
                          email: () => <strong>{pending()}</strong>,
                        })}
                      </p>
                    }
                  >
                    <p>
                      {withSlots(ACCOUNT.linkSentToNew(slots('email')), {
                        email: () => <strong>{pending()}</strong>,
                      })}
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
                        title={ACCOUNT.sendLinkAgain({ email: pending() })}
                      >
                        <IconSend />
                        {ACCOUNT.sendAgain}
                      </button>
                    </Show>
                    <button
                      type="button"
                      class={styles.iconAction}
                      data-test-id="settings-email-cancel"
                      onclick={() => void cancelEmailChange()}
                      disabled={emailChangeBusy()}
                      title={ACCOUNT.cancelChangeHint}
                    >
                      <IconX />
                      {ACCOUNT.cancelChange}
                    </button>
                  </div>
                </div>
              )}
            </Show>
          </div>
          <div class={styles.actionsRow}>
            <SubmitButton
              class={styles.btnSecondary}
              data-test-id="settings-email-save"
              busy={emailForm.submitting()}
              savingLabel={ACCOUNT.saving}
            >
              <IconCheck />
              {ACCOUNT.changeAddress}
            </SubmitButton>
          </div>
        </form>
        {/* Nothing until /api/auth/me has answered: a guess would be wrong for some accounts. */}
        <Show when={signInMethod(accountInfo())}>
          {(method) => (
            <>
              <div class={styles.row} data-test-id="settings-sign-in-method">
                <span class={styles.rowLabel}>{ACCOUNT.signsInWith}</span>
                <span class={styles.rowValue}>{method().words}</span>
              </div>
              <Show when={accountEmail()}>
                {(email) => <NewPasswordLink email={email()} hasPassword={method().hasPassword} />}
              </Show>
            </>
          )}
        </Show>
        <Show when={billing()}>
          {(b) => (
            <div class={styles.accountPlanRow} data-test-id="settings-account-plan">
              <span class={styles.rowLabel}>{ACCOUNT.plan}</span>
              <span class={styles.accountPlanValue}>
                <span>{planLabel(b().plan)}</span>
                <button
                  type="button"
                  class={styles.inlineLink}
                  data-test-id="settings-account-plan-link"
                  onclick={(event) => {
                    openBilling(event.currentTarget)
                  }}
                >
                  {SETTINGS.billing}
                </button>
              </span>
            </div>
          )}
        </Show>
      </div>

      <div class={styles.card} data-test-id="settings-security">
        <CardHead icon={<IconShield />} title={ACCOUNT.security} />
        <TwofaSettings />
        <PasskeySettings />
        <SignedInDevices />
      </div>

      <Show when={ACCOUNT_DELETION_ENABLED}>
        <AccountDeletion />
      </Show>
    </>
  )
}
