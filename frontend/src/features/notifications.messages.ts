/** What saving the email reminders, or the account's address, says. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  saved: 'Notification settings saved.',
  notSaved: "Couldn't save your settings. Try again.",
  addAddress: 'Add an email address.',
  sameAddress: 'That is your address now.',
  linkSent: 'Open the link we sent to {email} to finish the change.',
  // Saved, with an answer that broke on the way.
  answerLost: 'If your address changed, open the link we sent to the new one to finish the change.',
  addressNotChanged: "Couldn't change your address. Try again.",
} as const

export type NotificationsMessages = typeof EN
export const NOTIFICATIONS = /* @__PURE__ */ defineCopy('i18n:notifications', EN)
