/** The check that a person is sending the form. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  // On the submit button, while a send holds for its token.
  checking: "Checking you're human…",
  // A request the check stopped, while the check itself can run.
  refused: "Verification didn't go through. Try again, and complete the check if one appears.",
  region: 'Human verification',
  title: 'Verify you are human',
  tickFirst: 'Tick the box above first.',
  // Where the check cannot load for want of a connection.
  offline:
    "You're offline, so the verification step can't load. It loads by itself once you're back online.",
  unreachable:
    'The verification step could not load. It comes from {host}, and an ad blocker, a privacy extension or a network filter is almost always the reason. Allow that domain for this site, or try a different network, then retry.',
  failed:
    'Verification could not run. That is usually a blocked third-party request, or a temporary problem at Cloudflare. Retry, or try a different network.',
  unsupported:
    "This browser can't run Cloudflare's verification. Update it, or try another browser.",
  retry: 'Retry verification',
} as const

export type CaptchaMessages = typeof EN
export const CAPTCHA = /* @__PURE__ */ defineCopy('i18n:captcha', EN)
