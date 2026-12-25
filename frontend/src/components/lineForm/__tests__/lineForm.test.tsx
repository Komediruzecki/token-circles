/**
 * A form on a line, filled as a person fills it: by typing and Enter, by pressing, by the keyboard alone.
 * The questions of the bill form stand here with invented answers.
 */
import { createSignal, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../form'
import {
  ChoiceLine,
  DateLine,
  FactLine,
  KindTrack,
  LineForm,
  LineIcon,
  SwitchLine,
  TextLine,
} from '../index'
import { answer, answerTo, asked, saidOf, type } from '../testing'
import type { NewChoice } from '../index'

const TODAY = '2026-12-10'
const CATEGORIES = ['Housing', 'Groceries', 'Healthcare', 'Utilities']
const blank = {
  kind: 'bill',
  name: '',
  amount: '',
  every: 'monthly',
  due: '',
  category: '',
  note: '',
}
type Values = typeof blank

let host: HTMLDivElement
let dispose: (() => void) | undefined
let form: ReturnType<typeof makeForm>
let sent: Values[]

function makeForm(initial: Partial<Values>) {
  return createForm<Values>({
    initial: { ...blank, ...initial },
    check: (values) => ({
      ...(values.name === '' ? { name: 'Give it a name.' } : {}),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(values.due) ? {} : { due: 'Pick a day.' }),
      ...(values.category === '' ? { category: 'Pick a category.' } : {}),
    }),
    send: async (values) => {
      sent.push({ ...values })
    },
    failure: 'Not saved.',
  })
}

interface Options {
  initial?: Partial<Values>
  categories?: readonly string[]
  add?: NewChoice
  none?: true
  passed?: boolean
}

function mount(options: Options = {}): void {
  const [autopay, setAutopay] = createSignal(false)
  dispose = render(() => {
    form = makeForm(options.initial ?? {})
    return (
      <form {...form.attrs}>
        <KindTrack
          form={form}
          name="kind"
          label="Type"
          kinds={[
            { value: 'bill', label: 'Bill' },
            { value: 'subscription', label: 'Subscription' },
          ]}
          value={form.values.kind}
          onChoose={(kind) => form.set('kind', kind)}
        />
        <LineForm
          more={[
            {
              name: 'note',
              label: 'Note',
              filled: () => form.values.note !== '',
              draw: () => (
                <TextLine
                  form={form}
                  name="note"
                  label="Note"
                  icon={<LineIcon name="note" />}
                  optional
                  several
                  value={form.values.note}
                  onInput={(value) => form.set('note', value)}
                />
              ),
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
          <TextLine
            form={form}
            name="amount"
            label="Amount"
            icon={<LineIcon name="amount" />}
            value={form.values.amount}
            onInput={(value) => form.set('amount', value)}
          />
          <ChoiceLine
            form={form}
            name="every"
            label="Repeats"
            icon={<LineIcon name="repeat" />}
            look="track"
            // Made anew on every read, as a page easily does.
            choices={['weekly', 'monthly', 'yearly'].map((every) => ({
              value: every,
              label: every,
            }))}
            value={form.values.every}
            onInput={(value) => form.set('every', value)}
          />
          <DateLine
            form={form}
            name="due"
            label="Due date"
            icon={<LineIcon name="date" />}
            looks="ahead"
            value={form.values.due}
            onInput={(value) => form.set('due', value)}
          />
          <ChoiceLine
            form={form}
            name="category"
            label="Category"
            icon={<LineIcon name="category" />}
            optional={options.passed}
            none={options.none}
            add={options.add}
            choices={(options.categories ?? CATEGORIES).map((name) => ({
              value: name,
              label: name,
            }))}
            value={form.values.category}
            onInput={(value) => form.set('category', value)}
          />
          <SwitchLine
            name="autopay"
            label="Autopay"
            icon={<LineIcon name="automatic" />}
            info="It records the payment by itself."
            on={autopay()}
            onChange={setAutopay}
          />
        </LineForm>
      </form>
    )
  }, host)
}

const line = (name: string) => host.querySelector<HTMLElement>(`[data-line="${name}"]`)!
const at = () => host.querySelector<HTMLElement>('[data-at]')?.dataset.line
/** The question whose choices are open under it. */
const open = () => {
  const control = host.querySelector<HTMLElement>('[data-line] [aria-expanded="true"]')
  return control?.closest<HTMLElement>('[data-line]')?.dataset.line
}
const lit = () =>
  [...host.querySelectorAll<HTMLElement>('[data-line]')]
    .filter((el) => el.querySelector('[data-wire] i[class*="lit"]'))
    .map((el) => el.dataset.line)
const press = (el: HTMLElement, key: string, more: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })
  el.dispatchEvent(event)
  return event
}
const focused = () => document.activeElement as HTMLElement
/** Until an answer chosen from a list has been seen to land. */
const landed = () => vi.advanceTimersByTime(250)
const options = () => [...host.querySelectorAll<HTMLElement>('[role="option"]')]
const day = (iso: string) =>
  host.querySelector<HTMLElement>(`[role="gridcell"][data-value="${iso}"]`)!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date(`${TODAY}T10:00:00`))
  localStorage.clear()
  sent = []
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
})

describe('from one question to the next', () => {
  it('leads by Enter and by choosing to the next one without an answer, and opens what it offers', async () => {
    mount()
    type(asked(host, 'Name'), 'Example Water')
    expect(press(asked(host, 'Name'), 'Enter').defaultPrevented).toBe(true)
    expect(focused()).toBe(asked(host, 'Amount'))

    // "Repeats" has its answer from the start: it is passed by.
    type(asked(host, 'Amount'), '34.50')
    press(asked(host, 'Amount'), 'Enter')
    expect(at()).toBe('due')
    expect(open()).toBe('due')

    day('2026-12-15').click()
    expect(form.values.due).toBe('2026-12-15')
    landed()
    expect(open()).toBe('category')
    expect(focused().dataset.value).toBe('Housing')

    options()[1]!.click()
    landed()
    // None is left: the choices shut, and the focus is on the question they were for.
    expect(open()).toBeUndefined()
    expect(focused()).toBe(asked(host, 'Category'))
    expect(answerTo(host, 'Category')).toBe('Groceries')
  })

  it('lights the line as far as the answers go', () => {
    mount()
    expect(lit()).toEqual([])
    type(asked(host, 'Name'), 'Example Water')
    // The next one is not answered yet: nothing joins them.
    expect(lit()).toEqual([])
    type(asked(host, 'Amount'), '34.50')
    // Up to "Repeats", which has its answer, and no further: the due date has none.
    expect(lit()).toEqual(['name', 'amount'])
    type(asked(host, 'Name'), '')
    expect(lit()).toEqual([])
  })

  it('sends the form on Enter once nothing is left to ask', async () => {
    mount({ initial: { name: 'Example Water', due: '2026-12-15', category: 'Housing' } })
    type(asked(host, 'Amount'), '34.50')
    expect(press(asked(host, 'Amount'), 'Enter').defaultPrevented).toBe(false)
  })

  it('leads nobody to a question it can go without', () => {
    mount({ initial: { name: 'Example Water', due: '2026-12-15' }, passed: true })
    type(asked(host, 'Amount'), '34.50')
    expect(press(asked(host, 'Amount'), 'Enter').defaultPrevented).toBe(false)
    expect(open()).toBeUndefined()
  })

  it('opens nothing for Tab, and shuts what was open', () => {
    mount()
    asked(host, 'Category').click()
    expect(open()).toBe('category')
    asked(host, 'Repeats').focus()
    expect(open()).toBeUndefined()
    expect(at()).toBe('every')
  })

  it('leaves everything in its place until a press has ended', () => {
    mount()
    asked(host, 'Repeats').click()
    expect(open()).toBe('every')
    // The press gives the focus first. The choices above it would shut and move it away from the finger.
    const autopay = asked(host, 'Autopay')
    autopay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    autopay.focus()
    expect(open()).toBe('every')
    autopay.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    autopay.click()
    expect(answerTo(host, 'Autopay')).toBe('true')
    expect(open()).toBeUndefined()
  })

  it('shuts the open choices on Escape, and leaves the next one to the dialog', () => {
    mount()
    asked(host, 'Category').click()
    options()[0]!.focus()
    expect(press(focused(), 'Escape').defaultPrevented).toBe(true)
    expect(open()).toBeUndefined()
    expect(focused()).toBe(asked(host, 'Category'))
    expect(press(focused(), 'Escape').defaultPrevented).toBe(false)
  })

  it('goes to the first question a refused save marks, and opens it when it has choices', async () => {
    mount({ initial: { name: 'Example Water', due: '2026-12-15' } })
    host.querySelector('form')!.requestSubmit()
    await vi.waitFor(() => {
      expect(focused()).toBe(asked(host, 'Category'))
    })
    expect(saidOf(asked(host, 'Category'))).toBe('Pick a category.')
    expect(line('category').hasAttribute('data-wrong')).toBe(true)
    expect(open()).toBe('category')
    expect(sent).toEqual([])

    answer(host, 'Category', 'Utilities')
    expect(asked(host, 'Category').getAttribute('aria-invalid')).toBeNull()
  })
})

describe('choices', () => {
  it('keep the focus when the page makes its list anew on every read', () => {
    mount({ initial: { name: 'a', amount: '1', due: '2026-12-15', category: 'Housing' } })
    asked(host, 'Repeats').click()
    const yearly = options().find((option) => option.dataset.value === 'yearly')!
    yearly.focus()
    yearly.click()
    expect(yearly.isConnected).toBe(true)
    expect(yearly.getAttribute('aria-selected')).toBe('true')
    landed()
    expect(focused()).toBe(asked(host, 'Repeats'))
  })

  it('take "None" for an answer, which is not marked before it is given', () => {
    mount({ none: true, initial: { name: 'a', amount: '1', due: '2026-12-15' } })
    asked(host, 'Category').click()
    expect(options().filter((o) => o.getAttribute('aria-selected') === 'true')).toEqual([])
    answer(host, 'Category', '')
    landed()
    expect(asked(host, 'Category').textContent).toContain('None')
    expect(form.values.category).toBe('')
    // Asked once: Enter does not lead here again.
    expect(press(asked(host, 'Amount'), 'Enter').defaultPrevented).toBe(false)
  })

  it('open on a letter at the one that starts with it, and go on to the next with the same letter', async () => {
    mount()
    asked(host, 'Category').focus()
    press(focused(), 'h')
    await Promise.resolve()
    expect(open()).toBe('category')
    expect(focused().dataset.value).toBe('Housing')
    press(focused(), 'h')
    expect(focused().dataset.value).toBe('Healthcare')
    vi.advanceTimersByTime(700)
    press(focused(), 'u')
    expect(focused().dataset.value).toBe('Utilities')
    press(focused(), 'Home')
    expect(focused().dataset.value).toBe('Housing')
  })

  it('have one way in for Tab: what is chosen, or the first', () => {
    mount({ initial: { category: 'Healthcare' } })
    asked(host, 'Category').click()
    expect(
      options()
        .filter((o) => o.tabIndex === 0)
        .map((o) => o.dataset.value)
    ).toEqual(['Healthcare'])
  })

  it('are found by name when there are many, whatever the accents', () => {
    const many = ['Špeceraj', ...Array.from({ length: 14 }, (_, i) => `Other ${String(i + 1)}`)]
    mount({ categories: many })
    asked(host, 'Category').click()
    const find = host.querySelector<HTMLInputElement>('input[type="search"]')!
    type(find, 'spec')
    expect(options().map((o) => o.dataset.value)).toEqual(['Špeceraj'])
    press(find, 'Enter')
    expect(form.values.category).toBe('Špeceraj')

    landed()
    asked(host, 'Category').click()
    type(host.querySelector<HTMLInputElement>('input[type="search"]')!, 'zzz')
    expect(options()).toEqual([])
    expect(line('category').textContent).toContain('Nothing')
  })

  it('do not take a new one whose saving ends after one has gone back', async () => {
    let done!: (made: { value: string }) => void
    const make = () => new Promise<{ value: string }>((resolve) => (done = resolve))
    mount({ add: { ask: 'Name of the category', make, testId: 'new' } })
    asked(host, 'Category').click()
    host.querySelector<HTMLElement>('[data-test-id="new"]')!.click()
    const field = host.querySelector<HTMLInputElement>('[data-test-id="new-name"]')!
    type(field, 'Garden')
    press(field, 'Enter')
    press(field, 'Escape')
    done({ value: 'Garden' })
    await Promise.resolve()
    await Promise.resolve()
    expect(form.values.category).toBe('')
    expect(open()).toBe('category')
  })
})

describe('a day', () => {
  it('is typed as people write one, and shown in words once done', () => {
    mount()
    const due = asked(host, 'Due date') as HTMLInputElement
    type(due, '15 jan')
    expect(form.values.due).toBe('2027-01-15')
    expect(due.value).toBe('15 jan')
    asked(host, 'Name').focus()
    expect(due.value).toBe('15 Jan 2027')
    expect(answerTo(host, 'Due date')).toBe('2027-01-15')
  })

  it('that is none stays as typed, for the form to say what is wrong with it', async () => {
    mount({ initial: { name: 'a', category: 'Housing' } })
    const due = asked(host, 'Due date') as HTMLInputElement
    type(due, 'soon')
    asked(host, 'Name').focus()
    expect(due.value).toBe('soon')
    host.querySelector('form')!.requestSubmit()
    await vi.waitFor(() => {
      expect(saidOf(due)).toBe('Pick a day.')
    })
    expect(sent).toEqual([])
  })

  it('is reached with the arrows, by weeks and by months', () => {
    mount({ initial: { due: '2026-12-31' } })
    const due = asked(host, 'Due date')
    due.focus()
    press(due, 'ArrowDown')
    expect(focused()).toBe(day('2026-12-31'))
    press(focused(), 'ArrowRight')
    expect(focused()).toBe(day('2027-01-01'))
    press(focused(), 'ArrowUp')
    expect(focused()).toBe(day('2026-12-25'))
    press(focused(), 'PageDown')
    expect(focused()).toBe(day('2027-01-25'))
    press(focused(), 'PageUp', { shiftKey: true })
    expect(focused()).toBe(day('2026-01-25'))
    focused().click()
    expect(form.values.due).toBe('2026-01-25')
  })

  it('of a loan made long ago is two menus away', () => {
    mount()
    asked(host, 'Due date').click()
    const [month, year] = host.querySelectorAll('select')
    expect([...year!.options].map((o) => o.value)).toContain('1990')
    year!.value = '1990'
    year!.dispatchEvent(new Event('change', { bubbles: true }))
    month!.value = '3'
    month!.dispatchEvent(new Event('change', { bubbles: true }))
    day('1990-03-10').click()
    expect(form.values.due).toBe('1990-03-10')
  })

  it('people mostly mean is one press', () => {
    mount()
    asked(host, 'Due date').click()
    const quick = [...line('due').querySelectorAll('button')].filter(
      (b) => b.getAttribute('role') !== 'gridcell' && b.getAttribute('aria-label') === null
    )
    expect(quick.map((b) => b.textContent)).toEqual(['Today', '15 Dec', '1 Jan', 'Last day'])
    quick[3]!.click()
    expect(form.values.due).toBe('2026-12-31')
  })
})

describe('what a form can go without', () => {
  const chip = () => host.querySelector<HTMLElement>('[data-test-id="line-add-note"]')

  it('is a button until it is pressed, then a line with the focus in it', () => {
    mount()
    expect(line('note')).toBeNull()
    chip()!.click()
    expect(chip()).toBeNull()
    expect(focused()).toBe(asked(host, 'Note'))
  })

  it('keeps its line, and the caret in it, while one types and empties it', () => {
    mount({ initial: { note: 'x' } })
    const note = asked(host, 'Note')
    for (const text of ['ab', 'a', '', 'c']) {
      type(note, text)
      expect(note.isConnected).toBe(true)
      expect(focused()).toBe(note)
    }
    expect(chip()).toBeNull()
  })
})

describe('the other kinds of line', () => {
  it('the track at the head goes round with the arrows', () => {
    mount()
    const track = asked(host, 'Type')
    track.querySelector<HTMLElement>('[aria-checked="true"]')!.focus()
    press(focused(), 'ArrowRight')
    expect(form.values.kind).toBe('subscription')
    expect(focused().dataset.value).toBe('subscription')
    press(focused(), 'ArrowRight')
    expect(answerTo(host, 'Type')).toBe('bill')
    answer(host, 'Type', 'subscription')
    expect(form.values.kind).toBe('subscription')
  })

  it('a fact offers what can be done about it once, keeps the focus, and says when it failed', async () => {
    const run = vi.fn()
    const [busy, setBusy] = createSignal(false)
    const [failed, setFailed] = createSignal<string | null>(null)
    dispose = render(
      () => (
        <LineForm>
          <Show when>
            <FactLine
              name="paid"
              icon={<LineIcon name="check" />}
              action={{
                label: 'Mark unpaid',
                busy: busy(),
                run: () => {
                  run()
                  setBusy(true)
                },
              }}
              failed={failed()}
            >
              Paid 1 Dec 2026
            </FactLine>
          </Show>
        </LineForm>
      ),
      host
    )
    const button = host.querySelector<HTMLButtonElement>('button')!
    button.focus()
    button.click()
    button.click()
    expect(run).toHaveBeenCalledTimes(1)
    expect(focused()).toBe(button)
    setFailed('It did not work.')
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('It did not work.')
  })
})
