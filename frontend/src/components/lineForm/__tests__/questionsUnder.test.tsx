/**
 * A question with questions of its own under it: a loan's new rate, and the payment it starts with. They
 * are there while one is at it. The rates and payments here are invented.
 */
import { Index } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../form'
import { LineForm, LineIcon, TextLine } from '../index'
import { asked, saidOf, type } from '../testing'

interface Rate {
  rate: string
  from: string
  to: string
}
interface Values {
  name: string
  rates: Rate[]
  note: string
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
let form: ReturnType<typeof makeForm>
let sent: Values[]

function makeForm(initial: Partial<Values>) {
  return createForm<Values>({
    initial: { name: 'Example loan', rates: [], note: '', ...initial },
    check: (values) =>
      Object.fromEntries(
        values.rates.flatMap((rate, at) => [
          ...(rate.rate === '' ? [[`rates.${at}.rate`, 'Which rate?'] as const] : []),
          ...(Number(rate.from) >= 1 ? [] : [[`rates.${at}.from`, 'From which payment?'] as const]),
        ])
      ),
    send: async (values) => {
      sent.push(values)
    },
    failure: 'Not saved.',
  })
}

function mount(initial: Partial<Values> = {}): void {
  dispose = render(() => {
    form = makeForm(initial)
    const change = (at: number, field: keyof Rate, text: string) =>
      form.set(
        'rates',
        form.values.rates.map((rate, i) => (i === at ? { ...rate, [field]: text } : rate))
      )
    return (
      <form {...form.attrs}>
        <LineForm
          start={false}
          more={[
            {
              name: 'rates',
              label: 'Rate change',
              add: () => {
                form.set('rates', [...form.values.rates, { rate: '', from: '', to: '' }])
                return `rates.${form.values.rates.length - 1}.rate`
              },
            },
          ]}
        >
          <TextLine
            form={form}
            name="name"
            label="Name"
            icon={<LineIcon name="name" />}
            value={form.values.name}
            onInput={(value) => form.set('name', value)}
          />
          <Index each={form.values.rates}>
            {(rate, at) => (
              <TextLine
                form={form}
                name={`rates.${at}.rate`}
                label="New rate"
                icon={<LineIcon name="percent" />}
                unit="%"
                testId={`rate-${at}`}
                value={rate().rate}
                onInput={(value) => {
                  change(at, 'rate', value)
                }}
                under={{
                  names: [`rates.${at}.from`, `rates.${at}.to`],
                  draw: () => (
                    <LineForm of={`rates.${at}.rate`}>
                      <TextLine
                        form={form}
                        name={`rates.${at}.from`}
                        label="From payment"
                        icon={null}
                        value={rate().from}
                        onInput={(value) => {
                          change(at, 'from', value)
                        }}
                      />
                      <TextLine
                        form={form}
                        name={`rates.${at}.to`}
                        label="To payment"
                        icon={null}
                        optional
                        value={rate().to}
                        onInput={(value) => {
                          change(at, 'to', value)
                        }}
                      />
                    </LineForm>
                  ),
                }}
              />
            )}
          </Index>
          <TextLine
            form={form}
            name="note"
            label="Note"
            icon={<LineIcon name="note" />}
            optional
            value={form.values.note}
            onInput={(value) => form.set('note', value)}
          />
        </LineForm>
      </form>
    )
  }, host)
}

const line = (name: string) => host.querySelector<HTMLElement>(`[data-line="${name}"]`)
const at = () =>
  [...host.querySelectorAll<HTMLElement>('[data-at]')].map((el) => el.dataset.line).join(' > ')
const focused = () => document.activeElement as HTMLElement
const enter = (el: HTMLElement) => {
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  el.dispatchEvent(event)
  return event
}
const rate = (n: number) => host.querySelector<HTMLInputElement>(`[data-test-id="rate-${n}"]`)!
const chip = () => host.querySelector<HTMLElement>('[data-test-id="line-add-rates"]')!

beforeEach(() => {
  sent = []
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

describe('a question with questions of its own', () => {
  const later: Rate = { rate: '4.1', from: '61', to: '' }

  it('has them under it while one is at it, however one came there', () => {
    mount({ rates: [later] })
    expect(line('rates.0.from')).toBeNull()

    rate(0).focus()
    expect(line('rates.0.from')).not.toBeNull()
    asked(host, 'From payment').focus()
    expect(line('rates.0.from')).not.toBeNull()

    asked(host, 'Name').focus()
    expect(line('rates.0.from')).toBeNull()
  })

  it('leads by Enter into them and out again, past what may stay empty', () => {
    mount({ rates: [{ rate: '', from: '', to: '' }] })
    rate(0).focus()
    type(rate(0), '4.1')
    expect(enter(rate(0)).defaultPrevented).toBe(true)
    expect(focused()).toBe(asked(host, 'From payment'))
    type(asked(host, 'From payment'), '61')
    // Nothing is left to ask: Enter sends the form.
    expect(enter(asked(host, 'From payment')).defaultPrevented).toBe(false)
  })

  it('goes from the last of them to the next question that wants an answer', () => {
    const blank: Rate = { rate: '', from: '', to: '' }
    mount({ rates: [{ ...blank, rate: '4.1' }, blank] })
    rate(0).focus()
    type(asked(host, 'From payment'), '61')
    enter(asked(host, 'From payment'))
    expect(focused()).toBe(rate(1))
    expect(line('rates.0.from')).toBeNull()
    expect(line('rates.1.from')).not.toBeNull()
  })

  it('shuts them on Escape, with the focus on it, and leaves the next one to the dialog', () => {
    mount({ rates: [later] })
    rate(0).focus()
    const from = asked(host, 'From payment')
    from.focus()
    const escape = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      focused().dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(escape()).toBe(true)
    expect(line('rates.0.from')).toBeNull()
    expect(focused()).toBe(rate(0))
    expect(escape()).toBe(false)
  })

  it('has no circle for them: the ring stays at the question they belong to', () => {
    mount({ rates: [later] })
    rate(0).focus()
    asked(host, 'From payment').focus()
    expect(line('rates.0.from')!.querySelector('[data-mark]')).toBeNull()
    expect(host.querySelectorAll('[data-ring]')).toHaveLength(1)
    expect(line('rates.0.rate')!.querySelector(':scope > [data-ring]')).not.toBeNull()
    expect(at()).toBe('rates.0.rate > rates.0.from')
  })

  it('says what is wrong with one of them itself while they are out of sight', async () => {
    mount({ rates: [{ ...later, from: '0' }] })
    host.querySelector('form')!.requestSubmit()
    // The refused save goes to the one that is wrong, which is there by then.
    await vi.waitFor(() => {
      expect(focused()).toBe(asked(host, 'From payment'))
    })
    expect(saidOf(asked(host, 'From payment'))).toBe('From which payment?')
    expect(rate(0).getAttribute('aria-invalid')).toBeNull()
    expect(form.notice()).toBeUndefined()

    asked(host, 'Name').focus()
    expect(saidOf(rate(0))).toBe('From which payment?')
    expect(line('rates.0.rate')!.hasAttribute('data-wrong')).toBe(true)
    expect(form.notice()).toBeUndefined()

    rate(0).focus()
    type(asked(host, 'From payment'), '61')
    asked(host, 'Name').focus()
    expect(saidOf(rate(0))).toBe('')
    expect(sent).toEqual([])
  })
})

describe('a question there can be several of', () => {
  it('keeps its button, and each press puts one more on the line with the focus in it', () => {
    mount()
    chip().click()
    expect(focused()).toBe(rate(0))
    expect(line('rates.0.from')).not.toBeNull()
    type(rate(0), '4.1')

    chip().click()
    expect(focused()).toBe(rate(1))
    expect(rate(0).value).toBe('4.1')
    expect(line('rates.0.from')).toBeNull()
    expect(chip().textContent).toBe('Rate change')
  })
})
