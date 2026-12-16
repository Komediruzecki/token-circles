/**
 * domFocus — the one answer to "does the focused control own this keystroke?".
 *
 * Every global key handler needs it (the "?" shortcuts guide, ←/→ period stepping, the
 * GuidedOrbit keypad) and so does the deploy watcher, which must not reload a half-typed
 * form out from under the user. They each used to carry their own copy of the check and had
 * already drifted: one omitted SELECT, and only one knew that a checkbox keeps focus long
 * after the click.
 *
 * The default answer is "is the user mid-entry" — focus resting on a checkbox or a submit
 * button is NOT an entry in progress, and treating it as one would veto a shortcut (or an
 * auto-reload) for as long as that focus lasts. Handlers bound to keys the resting controls
 * drive themselves pass `includeResting` — see the option.
 */

/** Input types whose focus is a resting state, not an entry in progress. A checkbox or a
 *  toggle keeps focus long after the click; treating that as "mid-entry" would veto the
 *  caller forever. */
const NON_ENTRY_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

export interface EditableTargetOptions {
  /**
   * Count the resting controls above as editable too. Set this when the guarded key is one
   * those controls drive natively: ←/→ slide a `<input type="range">` (the sliders on
   * Retirement and the calculators) and would move a radio group's selection, so a global
   * arrow handler has to stand down for them even though nothing is being typed.
   *
   * Note this widens to EVERY input type, not only the arrow-driven ones. That is deliberate
   * for now: it is exactly the `tagName === 'INPUT'` behaviour the arrow handler shipped with,
   * and narrowing it to {radio, range} is a behaviour change that wants its own patch.
   */
  includeResting?: boolean
}

/**
 * True when `el` is a control that owns the keystrokes it receives — a text-entry input, a
 * textarea, a select (arrows and type-ahead pick its option), or a contentEditable node.
 */
export function isEditableTarget(el: Element | null, opts: EditableTargetOptions = {}): boolean {
  if (el instanceof HTMLInputElement) {
    return opts.includeResting === true || !NON_ENTRY_INPUT_TYPES.has(el.type)
  }
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (!(el instanceof HTMLElement)) return false
  // The property is authoritative wherever it exists — it accounts for inheritance, so a node
  // nested inside an editable region answers true. jsdom does not implement it at all (it reads
  // back undefined), and ONLY there do we fall back to the attribute, read as the
  // case-insensitive enumerated attribute it really is: anything that is not an explicit
  // "editable" keyword ("inherit", a typo, "false") leaves the element not editable.
  if (typeof el.isContentEditable === 'boolean') return el.isContentEditable
  const editable = el.getAttribute('contenteditable')?.toLowerCase()
  return editable === '' || editable === 'true' || editable === 'plaintext-only'
}

/**
 * True when `el` activates itself on Enter — a button, a real link, anything wearing one of
 * their roles. Enter is that control's OWN key, so a global handler must not claim it, and
 * must certainly not `preventDefault` it.
 *
 * Separate from `isEditableTarget` because the two answer different questions and a caller
 * usually wants both: a button owns Enter but not the arrow keys, so a tour still steps with
 * ←/→ while focus rests on one. `input[type=button|submit|reset]` is already covered by
 * `includeResting`, which is the only mode a caller guarding Enter would use.
 */
export function isActivatableTarget(el: Element | null): boolean {
  if (el instanceof HTMLButtonElement) return true
  // A bare <a> with no href is not focusable and does not activate; only a real link counts.
  if (el instanceof HTMLAnchorElement) return el.hasAttribute('href')
  if (!(el instanceof HTMLElement)) return false
  const role = el.getAttribute('role')?.toLowerCase()
  return role === 'button' || role === 'link'
}

/**
 * Hand focus to `target` when `control` holds it.
 *
 * For a control about to leave the page, such as a "Try again" button whose list is loading
 * again: call this from the `onCleanup` of the Show or Match branch that renders the control.
 * Solid runs that before it takes the branch's nodes out, while the control still holds focus.
 * Without it, focus falls to the page itself, and a keyboard or screen-reader user who pressed
 * the button starts again from the top.
 */
export function handFocusTo(
  target: HTMLElement | null | undefined,
  control: Element | null | undefined
): void {
  if (target && control && document.activeElement === control) target.focus()
}

/**
 * Inside the Orbit rail's navigation, `<nav aria-label="Main">`, flyouts included. The arrow keys
 * there open, walk and close a group, so the app's ←/→ period keys stand down for it. The old
 * sidebar's nav carries no label and is not claimed.
 */
export function isInMainNav(el: Element | null): boolean {
  return Boolean(el?.closest('nav[aria-label="Main"]'))
}
