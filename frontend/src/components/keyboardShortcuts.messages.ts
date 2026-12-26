/** The list of the app's keys (KeyboardShortcutsModal.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Keyboard shortcuts',
  off: 'N, T and ? are off on this device. Settings turns them back on, under Appearance.',

  general: 'General',
  commandBar: 'Open the command bar: add a transaction or jump anywhere',
  pressAdd: 'Press the add button at the bottom right',
  addTransaction: 'Add a transaction, from any page',
  thisGuide: 'Show this shortcuts guide',
  closeDialog: 'Close a dialog',

  navigation: 'Navigation',
  period: 'Previous / next period (month, range or year), on any page',

  inCommandBar: 'Command bar',
  move: 'Move the selection',
  run: 'Run the selected action',

  /** Between two keys that do the same: "← or →". */
  or: 'or',
  /** Under the list. {taken} is Ctrl + Shift + T and {use} is Ctrl + K, drawn as keys. */
  reserved:
    '{taken} also opens the command bar, but most browsers reserve it (reopen last tab), so use {use}.',
} as const

export type KeyboardShortcutsMessages = typeof EN
export const SHORTCUTS = /* @__PURE__ */ defineCopy('i18n:keyboardShortcuts', EN)
