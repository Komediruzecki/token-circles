/** Putting the app on the Home Screen: the button, the steps where the browser has none, and the notice on an iPhone. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  noSheet: 'Your browser did not offer the install sheet',
  title: 'Install Token Circles',
  opening: 'Opening...',
  install: 'Install',
  backUpFirst: 'Back up your data.',
  backUp: 'Back up',
  // The words in bold are the phone's own, as its menu has them.
  shareMenuStep: 'Open the Share menu {icon} and choose {option}.',
  addToHomeScreen: 'Add to Home Screen',
  restoreStep: 'Open Token Circles from the Home Screen and restore the backup in {place}.',
  settingsData: 'Settings, Data',
  iosHint: 'To install on iPhone or iPad, open the Share menu and choose {option}.',
  androidHint: "To install on this device, open your browser's menu and choose {add} or {install}.",
  androidAdd: 'Add to Home screen',
  androidInstall: 'Install app',
  noticeTitle: 'Keep it on your Home Screen',
  noticeWhy:
    'Safari deletes this data after seven days of use without a visit here. The Home Screen app keeps it.',
} as const

export type InstallMessages = typeof EN
export const INSTALL = /* @__PURE__ */ defineCopy('i18n:install-app', EN)
