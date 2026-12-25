/** Contact support: the button and its form. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Contact support',
  intro:
    "Trouble signing in or didn't receive an email? Send us a message and we'll get back to you.",
  yourEmail: 'Your email address',
  message: 'Message',
  howCanWeHelp: 'How can we help?',
  send: 'Send message',
  sending: 'Sending…',
  notSent: "Your message didn't send. Try again in a moment.",
  thanks: "Thanks. Your message is on its way, and we'll reply to your email.",
  reference: 'Your reference number: {ticket}',
  done: 'Done',
} as const

export type SupportMessages = typeof EN
export const SUPPORT = /* @__PURE__ */ defineCopy('i18n:support', EN)
