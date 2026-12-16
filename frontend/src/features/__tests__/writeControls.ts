/**
 * What counts as a way to change a record on a rendered page, for the View only tests
 * (readOnlyWriteGate.test.tsx, viewOnlyRecordPages.test.tsx).
 *
 * A control counts when its accessible name or its test id starts with a word that changes a
 * record ("Add", "Edit", "Delete", "Save", ...), and it is enabled. So does every enabled field in a
 * form or a row editor, a file input, and anything draggable.
 */

/** The words a control that changes a record starts with. */
const CHANGE_WORDS = [
  ...['+', 'add', 'new', 'edit', 'delete', 'remove', 'save', 'create', 'import', 'upload'],
  ...['duplicate', 'copy', 'split', 'merge', 'archive', 'restore', 'reset', 'rename', 'move'],
  ...['link', 'unlink', 'reconcile', 'mark', 'apply', 'assign', 'pay', 'record', 'update'],
  ...['change', 'set', 'undo', 'auto-categorize', 'auto-categorise', 'auto categorize'],
  ...['autocategorize', 'categorize', 'categorise', 'allocate', 'fund', 'contribute', 'log'],
  ...['top up', 'adjust', 'repay', 'scan', 'attach', 'skip', 'pause', 'resume', 'dismiss'],
  ...['accept', 'approve', 'enable', 'disable'],
]

/** Whether a control's name starts with one of those words, as a whole word. */
export function namesAChange(name: string): boolean {
  const text = name.toLowerCase()
  return CHANGE_WORDS.some(
    (word) => text.startsWith(word) && (word === '+' || !/\w/.test(text.charAt(word.length)))
  )
}

/** The same words in a test id, which names an icon-only control (`goal-edit-btn`). */
const CHANGE_ID_PARTS = new Set([
  ...['add', 'new', 'edit', 'delete', 'remove', 'save', 'create', 'import', 'upload'],
  ...['duplicate', 'copy', 'archive', 'restore', 'reset', 'rename', 'reconcile', 'pay', 'paid'],
  ...['mark', 'apply', 'assign', 'record', 'update', 'change', 'set', 'split', 'merge', 'link'],
  ...['unlink', 'submit'],
])
const idNamesAChange = (testId: string) =>
  testId
    .toLowerCase()
    .split('-')
    .some((part) => CHANGE_ID_PARTS.has(part))

/** A control's name as a person hears it. */
export function nameOf(el: HTMLElement): string {
  return (
    (
      el.getAttribute('aria-label') ??
      el.getAttribute('title') ??
      (el as HTMLInputElement).value ??
      ''
    ).trim() || (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  )
}

/** `:disabled` holds for a control inside a disabled fieldset too, as the browser treats it. */
export const enabled = (el: Element) =>
  !el.matches(':disabled') && el.getAttribute('aria-disabled') !== 'true'

/** Whether `el` sits in a dialog that is shut (mounted out of sight, modal only while open). */
const inShutDialog = (el: Element) =>
  el.closest('[role="dialog"]:not([aria-modal="true"])') !== null

/**
 * Every control under `root` that would change a record if pressed, filled or dropped on, except
 * those whose accessible name matches one of `allowed`: controls that open a record whose every
 * change control is disabled on the profile (each such allowance has a test of its own).
 */
export function changeControls(root: HTMLElement, allowed: readonly RegExp[] = []): string[] {
  const found: string[] = []
  const isAllowed = (name: string) => allowed.some((pattern) => pattern.test(name))
  for (const el of root.querySelectorAll<HTMLElement>(
    'button, [role="button"], [role="menuitem"], input[type="submit"], input[type="button"]'
  )) {
    const name = nameOf(el)
    const testId = el.getAttribute('data-test-id') ?? ''
    // `data-read-only-ok` marks a display option, such as a chart toggle, that changes no record.
    if (el.closest('[data-read-only-ok]') || inShutDialog(el) || isAllowed(name)) continue
    if (enabled(el) && (namesAChange(name) || idNamesAChange(testId))) {
      found.push(`control "${name || testId}"`)
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('input[type="file"]')) {
    if (enabled(el)) found.push('file input')
  }
  // A record form, or an editor inside a row: anything typed or chosen there is a change.
  for (const el of root.querySelectorAll<HTMLElement>(
    'form input, form select, form textarea, tr input, tr select, tr textarea, [role="row"] input, [role="row"] select, [contenteditable="true"]'
  )) {
    if (!enabled(el) || el.closest('[data-read-only-ok]') || inShutDialog(el)) continue
    found.push(`field "${nameOf(el) || el.getAttribute('name') || el.tagName.toLowerCase()}"`)
  }
  for (const el of root.querySelectorAll<HTMLElement>('[draggable="true"]')) {
    found.push(`draggable "${nameOf(el).slice(0, 40)}"`)
  }
  return [...new Set(found)]
}
