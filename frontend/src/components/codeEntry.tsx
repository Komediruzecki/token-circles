/**
 * codeEntry — the parts every one-time-code field shares: what a typed or pasted code becomes,
 * the input's attributes, and a "Paste code" button.
 *
 * Why it exists: on an iPhone (Firefox, so WebKit), a code copied from an authenticator app could
 * not be pasted into the empty field: no Paste callout came up, so the code had to be typed,
 * selected and pasted over. In a desktop browser the fields show none of the usual culprits (no
 * overlay over the input, no user-select: none, not readonly), so the fix does not rely on the
 * callout at all:
 *
 * - no maxlength: it cut a pasted "123 456" or "123-456" to "123 45". The value is normalised
 *   instead, on input and on paste, so spaces, dashes and words around the digits fall away;
 * - a visible Paste code button where the browser offers `navigator.clipboard.readText()`, as
 *   most sign-in screens do, which works whether or not the callout appears;
 * - 16 px text in every code field, so iOS does not zoom the page when one takes focus.
 */
import { createSignal, Show } from 'solid-js'
import { CODE_ENTRY } from './codeEntry.messages'
import styles from './codeEntry.module.css'

/**
 * - `digits`: an authenticator or emailed code, 6 digits.
 * - `recovery`: a saved recovery code (letters, digits, a dash).
 * - `either`: a field that takes both (the code beside a password in "Is it you?").
 */
export type CodeKind = 'digits' | 'recovery' | 'either'

const CODE_DIGITS = 6

/** Only digits and the spaces, dashes and dots apps put between them. */
const DIGITS_AND_GAPS = /^[\d\s\-–.·]+$/

/** What a typed or pasted code becomes before it is stored (unit-tested in codeEntry.test). */
export function normalizeCode(raw: string, kind: CodeKind): string {
  if (kind === 'digits') return raw.replace(/\D/g, '').slice(0, CODE_DIGITS)
  if (kind === 'either' && DIGITS_AND_GAPS.test(raw)) {
    const digits = raw.replace(/\D/g, '')
    // Six digits is an authenticator code; anything else is left for the recovery-code rule.
    if (digits.length === CODE_DIGITS) return digits
  }
  return raw.replace(/\s/g, '')
}

/** The attributes and handlers a code `<input>` takes, for a field whose value `set` stores. */
export function codeInputProps(kind: () => CodeKind, set: (value: string) => void) {
  return {
    type: 'text' as const,
    autocomplete: 'one-time-code' as const,
    get inputmode() {
      return kind() === 'digits' ? ('numeric' as const) : ('text' as const)
    },
    autocapitalize: 'off' as const,
    autocorrect: 'off' as const,
    spellcheck: false,
    onInput: (event: InputEvent & { currentTarget: HTMLInputElement }) => {
      const input = event.currentTarget
      const next = normalizeCode(input.value, kind())
      set(next)
      // A controlled value only re-renders when it changes; a dropped space leaves the store
      // unchanged, so put the normalised value back by hand.
      if (input.value !== next) input.value = next
    },
    onPaste: (event: ClipboardEvent & { currentTarget: HTMLInputElement }) => {
      const pasted = event.clipboardData?.getData('text') ?? ''
      const next = normalizeCode(pasted, kind())
      if (next === '') return
      // The whole field becomes the pasted code: pasting a code into a half-typed one should not
      // splice the two together.
      event.preventDefault()
      event.currentTarget.value = next
      set(next)
    },
  }
}

/** True when this browser lets a page read the clipboard on a tap. */
export function canReadClipboard(): boolean {
  return typeof window.navigator.clipboard?.readText === 'function'
}

/**
 * "Paste code": reads the clipboard, keeps the code in it and puts it in the field. Renders
 * nothing where the browser has no clipboard read. If the read is refused or holds no code, the
 * field takes focus so a long-press can paste instead, and a line says what happened.
 */
export function PasteCodeButton(props: {
  kind: CodeKind
  set: (value: string) => void
  input: () => HTMLInputElement | undefined
  testId?: string
}) {
  const [note, setNote] = createSignal<'blocked' | 'noCode' | null>(null)
  const paste = async () => {
    setNote(null)
    let text: string
    try {
      text = await window.navigator.clipboard.readText()
    } catch {
      setNote('blocked')
      props.input()?.focus()
      return
    }
    const code = normalizeCode(text, props.kind)
    if (code === '') {
      setNote('noCode')
      props.input()?.focus()
      return
    }
    props.set(code)
    const input = props.input()
    if (input) {
      input.value = code
      input.focus()
    }
  }
  return (
    <Show when={canReadClipboard()}>
      <button
        type="button"
        class={styles.paste}
        data-test-id={props.testId}
        onClick={() => {
          void paste()
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect x="8" y="3" width="8" height="4" rx="1" />
          <path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
        </svg>
        {CODE_ENTRY.paste}
      </button>
      <Show when={note()}>
        {(why) => (
          <p class={styles.note} role="status">
            {CODE_ENTRY[why()]}
          </p>
        )}
      </Show>
    </Show>
  )
}
