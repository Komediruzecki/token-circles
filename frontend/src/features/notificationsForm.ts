/**
 * Settings' two forms about mail, on the form kit. Cloud only: local-first has no account address,
 * and its Settings shows neither.
 *
 * - General > Email reminders: the five switches (createNotificationsForm).
 * - Account > Email and sign-in: the account's address (createAccountEmailForm). Saving a
 *   different address starts the change PR #608 added: the account keeps its address until the new
 *   one opens the link, and the answer names the address that is waiting.
 *
 * Both save through PUT /api/notifications/settings, which changes only what it is sent. They were
 * one form, with the address and the switches saved together, under Email reminders. A refused
 * address was a toast in the corner, and a plan without email alerts could not save the address at
 * all. Now the Worker's refusal of an address is marked under the address, in its words: one it
 * cannot use (400) and one another account has (409) name no field, and both are about the
 * address. A limit on how often a link can be sent (429), and anything else, goes in the notice.
 */
import { createForm } from '../components/form'
import { toast } from '../core/api'
import { ApiError, apiErrorFrom } from '../core/apiError'
import { apiFetch } from '../core/apiFetch'
import type { Form } from '../components/form'

export interface NotificationValues {
  emailNotifications: boolean
  budgetAlerts: boolean
  spendingReport: boolean
  billsReminders: boolean
  /** Subscriptions in the bills email too: off until the person turns it on. */
  billsSubscriptions: boolean
}

/** What a save answers: the address now waiting for its link, when the save asked for one. */
export interface NotificationAnswer {
  pendingEmail?: string | null
  /** Saved with its answer broken on the way: what it says is read again (Settings). */
  lost?: boolean
}

export const NOTIFICATIONS_SAVED = 'Notification settings saved.'

/** The address saved, with an answer that broke on the way. */
export const EMAIL_SAVED_ANSWER_LOST =
  'If your address changed, open the link we sent to the new one to finish the change.'

/** The values a loaded answer holds, for the form to start from. */
export function notificationValues(loaded: Partial<NotificationValues> | null): NotificationValues {
  return {
    emailNotifications: loaded?.emailNotifications === true,
    budgetAlerts: loaded?.budgetAlerts === true,
    spendingReport: loaded?.spendingReport === true,
    billsReminders: loaded?.billsReminders === true,
    billsSubscriptions: loaded?.billsSubscriptions === true,
  }
}

/** The Worker's refusal of an address names no field: it is about the address. */
function atTheAddress(error: ApiError): ApiError {
  const aboutTheAddress =
    Object.keys(error.fields).length === 0 && (error.status === 400 || error.status === 409)
  return aboutTheAddress
    ? new ApiError(error.status, error.message, { email: error.message })
    : error
}

async function put(body: object): Promise<NotificationAnswer | null> {
  const res = await apiFetch('/api/notifications/settings', {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw atTheAddress(await apiErrorFrom(res))
  return (await res.json().catch(() => null)) as NotificationAnswer | null
}

/** Email reminders' switches. `onSaved` gets the answer once the save is in. */
export function createNotificationsForm(options: {
  onSaved: (answer: NotificationAnswer) => void
}): Form<NotificationValues> {
  return createForm<NotificationValues, NotificationAnswer>({
    initial: notificationValues(null),
    send: async (values) => {
      const answer = await put(values)
      toast(NOTIFICATIONS_SAVED, 'success')
      return answer ?? { lost: true }
    },
    saved: (answer) => {
      options.onSaved(answer)
    },
    failure: "Couldn't save your settings. Try again.",
  })
}

/** Said under the address when it is the account's already. */
export const SAME_ADDRESS = 'That is your address now.'

/**
 * The account's address. `current` is the address the account has; `onSaved` gets the answer once
 * the save is in: Settings reads the settings again to show a change that waits.
 */
export function createAccountEmailForm(options: {
  current: () => string
  onSaved: (answer: NotificationAnswer) => void
}): Form<{ email: string }> {
  return createForm<{ email: string }, NotificationAnswer>({
    initial: { email: '' },
    check: (values): Record<string, string> => {
      const email = values.email.trim().toLowerCase()
      if (email === '') return { email: 'Add an email address.' }
      return email === options.current().trim().toLowerCase() ? { email: SAME_ADDRESS } : {}
    },
    send: async (values) => {
      const answer = await put({ email: values.email })
      // Saved, with its answer broken on the way: a changed address waits for its link, which that
      // answer named. Said, and the settings are read again to show it.
      if (answer === null) {
        toast(EMAIL_SAVED_ANSWER_LOST, 'success')
        return { lost: true }
      }
      if (answer.pendingEmail) {
        toast(`Open the link we sent to ${answer.pendingEmail} to finish the change.`, 'success')
      }
      return answer
    },
    saved: (answer) => {
      options.onSaved(answer)
    },
    failure: "Couldn't change your address. Try again.",
  })
}
