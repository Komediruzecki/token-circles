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

/** What a control holds, as the form does: a choice's value, a day as YYYY-MM-DD, the text typed. */
export function valueOf(control: HTMLElement): string {
  if (control.dataset.value !== undefined) return control.dataset.value
  if (control.getAttribute('role') === 'switch')
    return String(control.getAttribute('aria-checked') === 'true')
  return (control as HTMLInputElement).value
}

/** What a question is answered with. */
export const answerTo = (root: ParentNode, label: string): string => valueOf(asked(root, label))

/** The words of the answer, as they stand on the question's row. */
export function shownOf(control: HTMLElement): string {
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)
    return control.value
  return [...control.children]
    .filter((part) => !part.hasAttribute('data-label'))
    .map(words)
    .join(' ')
}

/** Types into it, over what was there. */
export function type(field: HTMLElement, text: string): void {
  const input = field as HTMLInputElement
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** What is open under a question: its choices are opened for it, when they are not. */
export function openedOf(control: HTMLElement): HTMLElement {
  if (control.getAttribute('aria-expanded') !== 'true') control.click()
  const list = document.getElementById(control.getAttribute('aria-controls') ?? '')
  if (!list) throw new Error(`"${words(control)}" opens nothing`)
  return list
}

/** The choices it offers, and the one that makes a new one is not among them. */
export function choicesOf(control: HTMLElement): { value: string; label: string }[] {
  return [...openedOf(control).querySelectorAll<HTMLElement>('[role="option"]')].map((option) => ({
    value: option.dataset.value ?? '',
    label: words(option),
  }))
}

/** Answers it: types a text or a day, or opens the choices and presses the one with this value. */
export function give(control: HTMLElement, value: string): void {
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
    type(control, value)
    return
  }
  const options =
    control.getAttribute('role') === 'radiogroup'
      ? control.querySelectorAll<HTMLElement>('[role="radio"]')
      : openedOf(control).querySelectorAll<HTMLElement>('[role="option"]')
  const choice = [...options].find((option) => option.dataset.value === value)
  if (!choice) throw new Error(`"${words(control)}" has no choice "${value}"`)
  choice.click()
}

export const answer = (root: ParentNode, label: string, value: string): void => {
  give(asked(root, label), value)
}

/** The words that describe a control: what is wrong with its answer, a warning under it. Not its unit. */
export function saidOf(control: HTMLElement): string {
  return (
    (control.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id))
      // What an answer is counted in is said first, and what is worked out about it after.
      .filter((part) => part !== null && !part.matches('[data-sign], [data-unit]'))
      .map((part) => words(part))
      .join(' | ')
  )
}
