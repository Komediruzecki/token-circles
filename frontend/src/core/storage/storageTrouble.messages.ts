/** Why the data on this device does not open, and what another tab did to it. */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  why: select({
    blocked:
      'Another Token Circles tab or window is holding this update up. Close Token Circles everywhere else on this device, the installed app too, and this one carries on by itself.',
    released: 'A newer Token Circles updated the data on this device. Reload to keep working.',
    stalled:
      "The browser didn't open it. Reload Token Circles. If that doesn't help, close all its tabs and windows and open it again.",
    unfinished:
      'Updating the data on this device stopped partway, so your data is unchanged. Try again.',
  }),
  update: 'Update',
  closeOthers: 'Close your other Token Circles tabs to finish updating this one.',
  inAnotherTab: select({
    upgrade: 'A newer Token Circles is open in another tab. Reload this tab to keep working.',
    reset: 'Token Circles data was reset. Reload this tab to keep working.',
    examples: 'The example profiles were reset in another tab. Reload this tab to keep working.',
  }),
} as const

export type StorageMessages = typeof EN
export const STORAGE = /* @__PURE__ */ defineCopy('i18n:storage-trouble', EN)
