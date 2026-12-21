/**
 * Settings, Account (a cloud account only): email and sign-in, security, Plan & billing (a
 * subview), signing out and, where it is offered, deleting the account. Laid out as Notion,
 * Linear and Google lay out an account: the address and how you sign in first, then security,
 * then the plan, and the way out last.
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
import { requestSignOut } from '../../core/signOutRequest'
import styles from '../SettingsPage.module.css'
import {
  ACCOUNT_DELETION_ENABLED,
  CardHead,
  IconAccount,
  IconBilling,
  IconCheck,
  IconSend,
  IconShield,
  IconSignOut,
  IconX,
  SubviewRow,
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
    failure: "Couldn't send the link. Try again.",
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
          busyLabel={captcha.busyLabel('Sending…')}
        >
          {props.hasPassword
            ? 'Send a link to set a new password'
            : 'Send a link to set a password'}
        </SubmitButton>
      </div>
      <Show when={sent()}>
        <p class={styles.mailsGoTo} role="status" data-test-id="settings-new-password-sent">
          We sent a link to <strong>{props.email}</strong>.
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
    openView,
  } = props.state
  return (
    <>
      <div class={styles.card} data-test-id="settings-email-sign-in">
        <CardHead icon={<IconAccount />} title="Email and sign-in" />
        <form {...emailForm.attrs} data-test-id="settings-email-form">
          <FormNotice form={emailForm} />
          <div class={styles.formGroup}>
            <Field
              form={emailForm}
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
                        Another account uses <strong>{pending()}</strong> now, so this change can't
                        finish. Cancel it, or save a different address.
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
          <div class={styles.actionsRow}>
            <SubmitButton
              class={styles.btnSecondary}
              data-test-id="settings-email-save"
              busy={emailForm.submitting()}
              busyLabel="Saving…"
            >
              <IconCheck />
              Change address
            </SubmitButton>
          </div>
        </form>
        {/* Nothing until /api/auth/me has answered: a guess would be wrong for some accounts. */}
        <Show when={signInMethod(accountInfo())}>
          {(method) => (
            <>
              <div class={styles.row} data-test-id="settings-sign-in-method">
                <span class={styles.rowLabel}>Signs in with</span>
                <span class={styles.rowValue}>{method().words}</span>
              </div>
              <Show when={accountEmail()}>
                {(email) => <NewPasswordLink email={email()} hasPassword={method().hasPassword} />}
              </Show>
            </>
          )}
        </Show>
      </div>

      <div class={styles.card} data-test-id="settings-security">
        <CardHead icon={<IconShield />} title="Security" />
        <TwofaSettings />
        <PasskeySettings />
        <SignedInDevices />
      </div>

      <SubviewRow
        icon={<IconBilling />}
        title="Plan & billing"
        state={billing() ? planLabel(billing()?.plan) : null}
        testId="settings-row-billing"
        onOpen={(from) => {
          openView('billing', from)
        }}
      />

      <div class={styles.card}>
        <div class={styles.actionsRow}>
          <button
            type="button"
            class={styles.btnSecondary}
            data-test-id="settings-sign-out"
            onclick={() => {
              requestSignOut()
            }}
          >
            <IconSignOut />
            Sign out
          </button>
        </div>
      </div>

      <Show when={ACCOUNT_DELETION_ENABLED}>
        <AccountDeletion />
      </Show>
    </>
  )
}
