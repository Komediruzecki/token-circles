/** A new version: the notice that it is ready, and the screen while it takes over. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  notice: 'Update',
  ready: select({
    named: 'Token Circles v{version} is ready.',
    unnamed: 'A new version of Token Circles is ready.',
  }),
  label: 'Updating',
  title: 'Updating Token Circles…',
  switching: select({
    named: 'Switching to v{version}. This takes a few seconds.',
    unnamed: 'Switching to the new version. This takes a few seconds.',
  }),
  slow: 'Still on it. A slow connection can take a little longer.',
  offlineTitle: "You're offline",
  offline: select({
    named:
      "Token Circles needs a connection to fetch v{version}. It carries on by itself once you're back online.",
    unnamed:
      "Token Circles needs a connection to fetch the new version. It carries on by itself once you're back online.",
  }),
  stuckTitle: "The update didn't finish",
  stuck: select({
    named:
      'Close every Token Circles tab or the installed app, then open it again. It starts on v{version}.',
    unnamed:
      'Close every Token Circles tab or the installed app, then open it again. It starts on the new version.',
  }),
  notNow: 'Not now',
} as const

export type UpdatingMessages = typeof EN
export const UPDATING = /* @__PURE__ */ defineCopy('i18n:updating', EN)
