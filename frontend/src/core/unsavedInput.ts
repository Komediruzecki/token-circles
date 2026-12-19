/**
 * unsavedInput — the forms holding something the person typed and has not saved yet.
 *
 * The form kit (components/form/createForm.ts) marks a form here on its first change and clears it
 * when it saves, resets or goes. Start-up's reload, once the Worker answers again, waits while any
 * holds input (core/startAgain.ts): a reload would throw it away.
 */
const holding = new Set<object>()

/** `form` holds input the person has not saved. */
export function holdInput(form: object): void {
  holding.add(form)
}

/** `form` saved, reset or went: it holds nothing unsaved any more. */
export function releaseInput(form: object): void {
  holding.delete(form)
}

/** Whether any form holds unsaved input. */
export function formsHoldInput(): boolean {
  return holding.size > 0
}
