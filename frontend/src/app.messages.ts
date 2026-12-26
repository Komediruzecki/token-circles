/** What the app's frame says around a page: a quick entry kept, signing out, and its own buttons. */
import { defineCopy } from '../../shared/i18n/copy'

const EN = {
  /** Gross to net in the menu, where it says whose laws it goes by. */
  grossNetMenu: 'Gross to net (Croatia)',
  toggleSidebar: 'Toggle sidebar',

  // The add button of a page that can't show the add circle.
  quickAdd: 'Quick add entry',
  quickAddKeys: 'Quick add (or ⌘K for the command bar)',

  entryAdded: 'Entry added',
  undo: 'Undo',
  /** Signing out, with what waits on this device unread. */
  waitingUnread: "Couldn't check the entries waiting on this device. Try signing out again.",
} as const

export type AppMessages = typeof EN
export const APP = /* @__PURE__ */ defineCopy('i18n:app', EN)
