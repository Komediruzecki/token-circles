/**
 * For tests of a form on a line: finds a question by the words that ask it, as a person does, and answers
 * it. Nothing in the app imports this.
 */

const words = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

/** The control of the question asked in these words: a field, a button with choices, a switch, a track. */
export function asked(root: ParentNode, label: string): HTMLElement {
  const controls = root.querySelectorAll<HTMLElement>(
    'input, textarea, [role="combobox"], [role="switch"], [role="radiogroup"]'
  )
  const nameOf = (el: HTMLElement): string => {
    const said = el.getAttribute('aria-label')
    if (said !== null) return said
    const by = el.getAttribute('aria-labelledby')
    if (by !== null) return words(document.getElementById(by))
    if (el.getAttribute('role') === 'switch') return words(el)
    return words(el.closest('label')?.querySelector('[data-label]'))
  }
  const found = [...controls].find((el) => nameOf(el) === label)
  if (!found) {
    const all = [...controls].map(nameOf).filter((name) => name !== '')
    throw new Error(`nothing asks for "${label}" here, only for: ${all.join(', ')}`)
  }
  return found
}

/** What it is answered with, as the form holds it: a choice's value, a day as YYYY-MM-DD, the text typed. */
export function answerTo(root: ParentNode, label: string): string {
  const control = asked(root, label)
  if (control.dataset.value !== undefined) return control.dataset.value
  if (control.getAttribute('role') === 'switch')
    return String(control.getAttribute('aria-checked') === 'true')
  return (control as HTMLInputElement).value
}

/** Types into it, over what was there. */
export function type(field: HTMLElement, text: string): void {
  const input = field as HTMLInputElement
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Answers a question: types a text or a day, or opens the choices and presses the one with this value. */
export function answer(root: ParentNode, label: string, value: string): void {
  const control = asked(root, label)
  const press = (options: Iterable<HTMLElement>) => {
    const choice = [...options].find((option) => option.dataset.value === value)
    if (!choice) throw new Error(`"${label}" has no choice "${value}"`)
    choice.click()
  }
  if (control.getAttribute('role') === 'radiogroup') {
    press(control.querySelectorAll<HTMLElement>('[role="radio"]'))
    return
  }
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
    type(control, value)
    return
  }
  if (control.getAttribute('aria-expanded') !== 'true') control.click()
  const list = document.getElementById(control.getAttribute('aria-controls') ?? '')
  press(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])
}

/** The words that describe a control: what is wrong with its answer, a warning under it. */
export function saidOf(control: HTMLElement): string {
  return (control.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => words(document.getElementById(id)))
    .join(' | ')
}
