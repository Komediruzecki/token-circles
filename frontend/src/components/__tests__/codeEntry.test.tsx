/**
 * codeEntry — what a typed or pasted one-time code becomes, the paste handler on the field, and
 * the Paste code button. The fields this serves are TwofaChallenge, EmailCodeLogin and
 * TwofaSettings; one of them is driven end to end at the bottom.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { codeInputProps, normalizeCode, PasteCodeButton } from '../codeEntry'
import type { CodeKind } from '../codeEntry'

describe('normalizeCode', () => {
  it.each<[string, CodeKind, string]>([
    ['123456', 'digits', '123456'],
    ['123 456', 'digits', '123456'],
    ['123-456', 'digits', '123456'],
    [' 12 34 56\n', 'digits', '123456'],
    ['Your code is 482913.', 'digits', '482913'],
    ['1234567890', 'digits', '123456'],
    ['no digits here', 'digits', ''],
    ['ABCDE-FGHIJ', 'recovery', 'ABCDE-FGHIJ'],
    [' abcde-fghij \n', 'recovery', 'abcde-fghij'],
    ['123 456', 'either', '123456'],
    ['123-456', 'either', '123456'],
    ['ABCDE-FGHIJ', 'either', 'ABCDE-FGHIJ'],
    [' 12345-67890 ', 'either', '12345-67890'],
  ])('%j as %s is %j', (raw, kind, expected) => {
    expect(normalizeCode(raw, kind)).toBe(expected)
  })
})

let dispose: (() => void) | undefined
let host: HTMLDivElement | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.unstubAllGlobals()
})

/** A code field wired the way the real ones are, with the stored value readable. */
function mountField(kind: CodeKind = 'digits') {
  const [value, setValue] = createSignal('')
  let input!: HTMLInputElement
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => (
      <>
        <input
          {...codeInputProps(() => kind, setValue)}
          ref={(el) => (input = el)}
          value={value()}
          data-test-id="code"
        />
        <PasteCodeButton kind={kind} set={setValue} input={() => input} testId="paste" />
      </>
    ),
    host
  )
  return { input: () => input, value, host }
}

function paste(target: HTMLElement, text: string): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
    clipboardData: { getData: () => string }
  }
  event.clipboardData = { getData: () => text }
  target.dispatchEvent(event)
  return event
}

const flush = async () => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve()
}

describe('the code field', () => {
  it('has no maxlength to cut a spaced code short, and asks for a one-time code', () => {
    const { input } = mountField()
    expect(input().hasAttribute('maxlength')).toBe(false)
    expect(input().getAttribute('autocomplete')).toBe('one-time-code')
    expect(input().getAttribute('inputmode')).toBe('numeric')
    expect(input().readOnly).toBe(false)
  })

  it('takes a pasted "123 456" whole, even into a half-typed field', () => {
    const { input, value } = mountField()
    input().value = '99'
    const event = paste(input(), '123 456')
    expect(event.defaultPrevented).toBe(true)
    expect(input().value).toBe('123456')
    expect(value()).toBe('123456')
  })

  it('leaves a paste with no code in it to the browser', () => {
    const { input, value } = mountField()
    const event = paste(input(), 'hello')
    expect(event.defaultPrevented).toBe(false)
    expect(value()).toBe('')
  })

  it('drops what is not part of the code as it is typed', () => {
    const { input, value } = mountField()
    input().value = '12 3-4'
    input().dispatchEvent(new Event('input', { bubbles: true }))
    expect(value()).toBe('1234')
    expect(input().value).toBe('1234')
  })

  it('keeps a recovery code as text, without its spaces', () => {
    const { input, value } = mountField('recovery')
    expect(input().getAttribute('inputmode')).toBe('text')
    paste(input(), ' ABCDE-FGHIJ ')
    expect(value()).toBe('ABCDE-FGHIJ')
  })
})

describe('the Paste code button', () => {
  const button = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('[data-test-id="paste"]')

  it('is not drawn where the browser cannot read the clipboard', () => {
    vi.stubGlobal('navigator', { clipboard: undefined })
    const { host: root } = mountField()
    expect(button(root)).toBeNull()
  })

  it('reads the clipboard, keeps the code and focuses the field', async () => {
    vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('Code: 123-456') } })
    const { host: root, input, value } = mountField()
    button(root)!.click()
    await flush()
    expect(value()).toBe('123456')
    expect(input().value).toBe('123456')
    expect(document.activeElement).toBe(input())
  })

  it('says so and focuses the field when the clipboard holds no code, or the read is refused', async () => {
    vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('lunch at noon') } })
    const first = mountField()
    button(first.host)!.click()
    await flush()
    expect(first.value()).toBe('')
    expect(first.host.textContent).toContain('No code on the clipboard')
    expect(document.activeElement).toBe(first.input())
    dispose?.()
    host?.remove()

    vi.stubGlobal('navigator', {
      clipboard: { readText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
    })
    const second = mountField()
    button(second.host)!.click()
    await flush()
    expect(second.host.textContent).toContain('Paste was blocked')
    expect(document.activeElement).toBe(second.input())
  })

  it('takes the line away once a code is pasted', async () => {
    const readText = vi.fn(() => Promise.resolve('lunch at noon'))
    vi.stubGlobal('navigator', { clipboard: { readText } })
    const { host: root, value } = mountField()
    button(root)!.click()
    await flush()
    expect(root.textContent).toContain('No code on the clipboard')

    readText.mockResolvedValue('123 456')
    button(root)!.click()
    await flush()
    expect(value()).toBe('123456')
    expect(root.textContent).not.toContain('No code on the clipboard')
  })
})
