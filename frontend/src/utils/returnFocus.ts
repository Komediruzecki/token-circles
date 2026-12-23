/**
 * Hands focus back to the element that had it before a dialog opened, once the dialog has shut.
 *
 * Only when focus is lost: still inside the shut dialog, or dropped to the page. Someone who has
 * already moved on is left where they are. With nothing to go back to (the opener left the page,
 * or was the page itself), focus at least leaves the shut dialog: a text field holding focus there
 * counts as typing (`isEditableTarget`), which holds back the shortcuts and the update reload.
 */
export function returnFocus(opener: Element | null, dialog: Element | undefined): void {
  const active = document.activeElement
  const lost = active === null || active === document.body || (dialog?.contains(active) ?? false)
  if (!lost) return
  if (opener && !opener.isConnected) opener = successors.get(opener)?.() ?? opener
  // A drawing's own controls (a circle of an orbit) are SVG elements, which take focus too.
  if (
    (opener instanceof HTMLElement || opener instanceof SVGElement) &&
    opener !== document.body &&
    opener.isConnected
  )
    opener.focus()
  const now = document.activeElement
  if (now instanceof HTMLElement && dialog?.contains(now)) now.blur()
}

/** Openers that left the page, and what took their place as somewhere for focus to go back to. */
const successors = /* @__PURE__ */ new WeakMap<Element, () => HTMLElement | null>()

/**
 * Say that `gone`, a control about to leave the page, hands its place to what `next` answers: a
 * dialog it opened gives focus back there when it shuts. The pages'
 * own add buttons hand theirs to the add button when it arrives late (App.tsx).
 */
export function handFocusOn(gone: Element, next: () => HTMLElement | null): void {
  successors.set(gone, next)
}
