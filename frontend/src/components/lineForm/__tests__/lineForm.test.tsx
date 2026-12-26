/**
 * A form on a line, filled as a person fills it: by typing and Enter, by pressing, by the keyboard alone.
 * The questions of the bill form stand here with invented answers.
 */
import { createSignal, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../form'
import { quickDays } from '../Calendar'
import {
  ChoiceLine,
  DateLine,
  FactLine,
  KindTrack,
  LineForm,
  LineIcon,
  lineStyles,
  SeveralLine,
  SwitchLine,
  TextLine,
} from '../index'
import { answer, answerTo, asked, choicesOf, give, saidOf, shownOf, type } from '../testing'
import { lowSheet, windowWithKeys } from './lowSheet'
import type { Choice, NewChoice } from '../index'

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
  start?: boolean | string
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
          start={options.start ?? false}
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
            look="title"
            value={form.values.name}
            onInput={(value) => form.set('name', value)}
          />
          <TextLine
            form={form}
            name="amount"
            label="Amount"
            icon={<LineIcon name="amount" />}
            look="amount"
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
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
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

describe('a form for something new', () => {
  const onAPhone = () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
  }

  it('begins at its first question without an answer, within the press that opened it', () => {
    onAPhone()
    const add = host.appendChild(document.createElement('button'))
    // An iPhone shows its keyboard only for a field that takes the focus while the tap is being dealt with.
    const inTap: boolean[] = []
    add.addEventListener('click', (tap) => {
      host.addEventListener('focusin', () => inTap.push(tap.eventPhase !== 0), { once: true })
      mount({ start: true, initial: { name: 'Example Water' } })
    })
    add.click()
    expect(focused()).toBe(asked(host, 'Amount'))
    expect(at()).toBe('amount')
    expect(inTap).toEqual([true])
  })

  it('opens no choices by itself, only a question it is told to open with', async () => {
    onAPhone()
    const initial = { name: 'Example Water', amount: '20', due: '2026-12-15' }
    mount({ start: true, initial })
    await Promise.resolve()
    expect(focused()).toBe(asked(host, 'Category'))
    expect(open()).toBeUndefined()
    dispose?.()
    mount({ start: 'category', initial })
    await Promise.resolve()
    expect(open()).toBe('category')
  })

  it('leaves the focus alone when every answer is in, and when it was opened to change something', () => {
    onAPhone()
    const initial = { amount: '20', due: '2026-12-15', category: 'Housing' }
    mount({ start: true, initial: { ...initial, name: 'Example Water' } })
    expect(focused()).toBe(document.body)
    dispose?.()
    mount({ start: false, initial })
    expect(focused()).toBe(document.body)
  })
})

describe('a choice pressed with a finger', () => {
  const Pair = () => {
    form = makeForm({})
    return (
      <LineForm start={false}>
        <ChoiceLine
          form={form}
          name="category"
          label="Category"
          icon={<LineIcon name="category" />}
          choices={CATEGORIES.map((name) => ({ value: name, label: name }))}
          value={form.values.category}
          onInput={(value) => form.set('category', value)}
        />
        <TextLine
          form={form}
          name="amount"
          label="Amount"
          icon={<LineIcon name="amount" />}
          value={form.values.amount}
          onInput={(value) => form.set('amount', value)}
        />
      </LineForm>
    )
  }

  it('gives the field after it the focus within the tap, and is seen to land all the same', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    dispose = render(Pair, host)
    asked(host, 'Category').click()
    options()[1]!.click()
    expect(focused()).toBe(asked(host, 'Amount'))
    expect(open()).toBe('category')
    landed()
    expect(open()).toBeUndefined()
    expect(at()).toBe('amount')
    expect(focused()).toBe(asked(host, 'Amount'))
  })

  it('opens a choice after it only once it has landed: there is no keyboard to be in time for', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    mount({ initial: { name: 'Rent', amount: '12' } })
    asked(host, 'Repeats').click()
    options()[0]!.click()
    expect(asked(host, 'Due date').closest('[data-line]')!.contains(focused())).toBe(false)
    landed()
    expect(open()).toBe('due')
    expect(asked(host, 'Due date').closest('[data-line]')!.contains(focused())).toBe(true)
  })

  it('has that field in sight when the keyboard comes before the answer has landed', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    const turn = windowWithKeys()
    const went = lowSheet(host, (el) => (el.dataset.line === 'amount' ? 500 : 0))
    dispose = render(Pair, host)
    asked(host, 'Category').click()
    options()[1]!.click()
    turn(400)
    expect(open()).toBe('category')
    expect(went).toEqual([{ top: 500, behavior: 'auto' }])
  })

  it('waits with its landing while something is pressed, and lets that press decide', () => {
    dispose = render(Pair, host)
    const press = (kind: string) => host.dispatchEvent(new Event(kind, { bubbles: true }))
    asked(host, 'Category').click()
    options()[1]!.click()
    // A finger goes down on something else before the answer has landed: nothing moves under it.
    press('pointerdown')
    landed()
    expect(open()).toBe('category')
    press('pointerup')
    landed()
    expect(open()).toBeUndefined()
    expect(at()).toBe('amount')
  })

  it('does not land over another question pressed meanwhile', () => {
    mount({ initial: { name: 'Rent', amount: '12' } })
    const press = (kind: string) => host.dispatchEvent(new Event(kind, { bubbles: true }))
    asked(host, 'Repeats').click()
    options()[0]!.click()
    press('pointerdown')
    asked(host, 'Category').click()
    press('pointerup')
    expect(open()).toBe('category')
    landed()
    expect(open(), 'not the due date, which is next').toBe('category')
  })

  it('leaves it to the end of its landing under a mouse', () => {
    dispose = render(Pair, host)
    asked(host, 'Category').click()
    options()[1]!.click()
    expect(focused()).not.toBe(asked(host, 'Amount'))
    landed()
    expect(focused()).toBe(asked(host, 'Amount'))
  })
})

describe('a text', () => {
  it('that names the thing is one line, however it is pasted, and Enter sends the form at its end', async () => {
    mount({ initial: { amount: '12', due: '2026-12-15', category: 'Housing' } })
    const name = asked(host, 'Name') as HTMLTextAreaElement
    type(name, 'Winter clothes\n  and school supplies')
    expect(form.values.name).toBe('Winter clothes and school supplies')
    expect(name.value).toBe('Winter clothes and school supplies')
    // The words that make its room are the ones in it.
    expect(name.parentElement!.dataset.words).toBe('Winter clothes and school supplies')
    expect(press(name, 'Enter').defaultPrevented).toBe(true)
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1)
    })
  })

  it('of a note keeps its lines, and Enter', () => {
    mount({ initial: { note: 'One\nTwo' } })
    const note = asked(host, 'Note') as HTMLTextAreaElement
    expect(press(note, 'Enter').defaultPrevented).toBe(false)
    type(note, 'One\nTwo\nThree')
    expect(form.values.note).toBe('One\nTwo\nThree')
  })

  it('that is an amount shows its cents once one is done with it, and is left alone until then', () => {
    mount({ initial: { amount: '126.1' } })
    const amount = asked(host, 'Amount') as HTMLInputElement
    expect(amount.value).toBe('126.10')
    // The form holds what was typed.
    expect(form.values.amount).toBe('126.1')
    for (const text of ['', '4', '4.', '4.5']) {
      type(amount, text)
      expect(amount.value).toBe(text)
    }
    asked(host, 'Name').focus()
    expect(amount.value).toBe('4.50')
    expect(form.values.amount).toBe('4.5')
    // Its thousands stand apart once it is read, and are gone again for the next edit.
    type(amount, '12500')
    asked(host, 'Name').focus()
    expect(amount.value).toBe('12,500')
    expect(form.values.amount).toBe('12500')
    amount.focus()
    expect(amount.value).toBe('12500')
    // Come to by Tab, all of it is chosen, and typed over.
    asked(host, 'Name').focus()
    amount.select()
    amount.focus()
    expect(amount.value.slice(amount.selectionStart!, amount.selectionEnd!)).toBe('12500')
    // Not a number yet: nothing is added to it.
    type(amount, 'about 4.5')
    asked(host, 'Name').focus()
    expect(amount.value).toBe('about 4.5')
  })
})

describe('several answers', () => {
  const COLOURS = { trip: '#f97316', work: '#3b82f6' }
  const mountTags = (given: { choices?: readonly Choice[]; add?: NewChoice }) => {
    const [chosen, setChosen] = createSignal<readonly string[]>([])
    const [choices, setChoices] = createSignal(
      given.choices ?? [
        { value: '5', label: 'Trip', dot: COLOURS.trip },
        { value: '6', label: 'Work', dot: COLOURS.work },
      ]
    )
    dispose = render(
      () => (
        <LineForm start={false}>
          <SeveralLine
            name="tags"
            label="Tags"
            icon={<LineIcon name="tags" />}
            optional
            choices={choices()}
            add={given.add}
            chosen={chosen()}
            onInput={setChosen}
            testId="tags"
          />
        </LineForm>
      ),
      host
    )
    return { chosen, setChoices }
  }

  it('are put on and taken off in their list, which stays open', () => {
    const { chosen } = mountTags({})
    give(asked(host, 'Tags'), '6')
    give(asked(host, 'Tags'), '5')
    landed()
    expect(chosen()).toEqual(['6', '5'])
    expect(shownOf(asked(host, 'Tags'))).toBe('WorkTrip')
    expect(open()).toBe('tags')
    expect(options().map((option) => option.getAttribute('aria-selected'))).toEqual([
      'true',
      'true',
    ])
    give(asked(host, 'Tags'), '6')
    expect(chosen()).toEqual(['5'])
  })

  it('come back to their list with a new one put on, and say why one was refused', async () => {
    const make = vi.fn(async (name: string) =>
      name === 'Trip' ? { refused: 'You already have a tag called "Trip".' } : { value: '7' }
    )
    const { chosen, setChoices } = mountTags({
      add: { ask: 'Name of the tag', make, testId: 'new' },
    })
    const made = (id: string) => host.querySelector<HTMLInputElement>(`[data-test-id="${id}"]`)!
    asked(host, 'Tags').click()
    made('new').click()
    type(made('new-name'), 'Trip')
    press(made('new-name'), 'Enter')
    await vi.waitFor(() => {
      expect(saidOf(made('new-name'))).toBe('You already have a tag called "Trip".')
    })
    type(made('new-name'), 'Garden')
    setChoices((list) => [...list, { value: '7', label: 'Garden' }])
    press(made('new-name'), 'Enter')
    // A key held down is one press.
    press(made('new-name'), 'Enter', { repeat: true })
    await vi.waitFor(() => {
      expect(chosen()).toEqual(['7'])
    })
    expect(make).toHaveBeenCalledTimes(2)
    expect(choicesOf(asked(host, 'Tags')).map((choice) => choice.label)).toEqual([
      'Trip',
      'Work',
      'Garden',
    ])
    // The next one is a press away.
    expect(focused()).toBe(made('new'))
  })

  it('ask for the first one by its name when there is nothing to choose from', () => {
    mountTags({ choices: [], add: { ask: 'Name of the tag', make: vi.fn(), testId: 'new' } })
    asked(host, 'Tags').click()
    expect(focused()).toBe(host.querySelector('[data-test-id="new-name"]'))
    press(focused(), 'Escape')
    expect(focused()).toBe(host.querySelector('[data-test-id="new"]'))
  })
})

describe('choices', () => {
  it('have their figures at the end of the rows, or under the words when one of them has no room', () => {
    const mountRows = (figure: string) => {
      dispose?.()
      dispose = render(() => {
        form = makeForm({})
        return (
          <LineForm start={false}>
            <ChoiceLine
              form={form}
              name="category"
              label="Account"
              icon={<LineIcon name="account" />}
              look="rows"
              choices={[{ value: 'a', label: 'Investment Account', figure }]}
              value={form.values.category}
              onInput={(value) => form.set('category', value)}
            />
          </LineForm>
        )
      }, host)
      asked(host, 'Account').click()
      return host.querySelector<HTMLElement>('[role="listbox"]')!.parentElement!
    }
    // As the browser would measure them: seven pixels a letter, in a room of 200.
    const wide = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return (this.textContent?.length ?? 0) * 7
    })
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200)
    try {
      expect(mountRows('Savings').hasAttribute('data-stacked')).toBe(false)
      expect(mountRows('Investment / Brokerage').hasAttribute('data-stacked')).toBe(true)
    } finally {
      wide.mockRestore()
      room.mockRestore()
    }
  })

  it('stand under what they belong to, which the answer and a listener are told as well', () => {
    const [account, setAccount] = createSignal('')
    dispose = render(() => {
      form = makeForm({})
      return (
        <LineForm start={false}>
          <ChoiceLine
            form={form}
            name="category"
            label="From"
            keeps
            icon={<LineIcon name="account" />}
            look="rows"
            choices={[
              { value: '1', label: 'Everyday', group: 'Flat' },
              { value: '2', label: 'Savings', group: 'Flat' },
              { value: '3', label: 'Everyday', group: 'Studio' },
            ]}
            value={account()}
            onInput={setAccount}
          />
        </LineForm>
      )
    }, host)
    const row = asked(host, 'From')
    const heard = choicesOf(row).map((choice) => choice.label)
    expect(heard).toEqual(['Everyday Flat', 'Savings Flat', 'Everyday Studio'])
    // One heading over those of one profile, for the eye alone.
    const list = host.querySelector('[role="listbox"]')!
    const headings = [...list.children].filter((child) => child.role !== 'option')
    expect(headings.map((heading) => heading.textContent)).toEqual(['Flat', 'Studio'])
    expect(headings.every((heading) => heading.ariaHidden === 'true')).toBe(true)
    // A letter still goes to the one it starts.
    list
      .querySelector('[role="option"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }))
    give(row, '3')
    expect(shownOf(row)).toBe('Everyday Studio')
    expect(row.closest('[data-line]')!.hasAttribute('data-keeps')).toBe(true)
  })

  it('say what stands in their place, and give the focus to their row when what is under it goes', () => {
    const [read, setRead] = createSignal<'waiting' | 'failed'>('waiting')
    dispose = render(() => {
      form = makeForm({})
      return (
        <LineForm start={false}>
          <ChoiceLine
            form={form}
            name="category"
            label="Category"
            icon={<LineIcon name="category" />}
            choices={[]}
            add={{ ask: 'Name of the category', make: vi.fn() }}
            empty={read() === 'waiting' ? <b>Loading…</b> : undefined}
            foot={(row) => (
              <Show when={read() === 'failed'}>
                <button
                  onClick={() => {
                    setRead('waiting')
                    row().focus()
                  }}
                >
                  Try again
                </button>
              </Show>
            )}
            value={form.values.category}
            onInput={(value) => form.set('category', value)}
          />
        </LineForm>
      )
    }, host)
    asked(host, 'Category').click()
    // While they are on their way nobody is asked to make one.
    expect(host.querySelector('b')!.textContent).toBe('Loading…')
    expect(host.querySelector('input')).toBeNull()
    setRead('failed')
    const again = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!
    again.focus()
    again.click()
    expect(again.isConnected).toBe(false)
    expect(focused()).toBe(asked(host, 'Category'))
  })

  it('take a new one along that is typed but not added, when the form is sent', async () => {
    let made = (_answer: { value: string } | { refused: string }) => {}
    const make = vi.fn(
      (_name: string) =>
        new Promise<{ value: string } | { refused: string }>((resolve) => (made = resolve))
    )
    mount({
      initial: { name: 'Example Water', due: '2026-12-15', category: 'Housing' },
      add: { ask: 'Name of the category', make, testId: 'new' },
    })
    const send = () => {
      host.querySelector('form')!.requestSubmit()
    }
    const field = () => host.querySelector<HTMLInputElement>('[data-test-id="new-name"]')!
    asked(host, 'Category').click()
    host.querySelector<HTMLElement>('[data-test-id="new"]')!.click()
    type(field(), 'Trips')
    send()
    made({ refused: 'You already have a category called "Trips".' })
    await vi.waitFor(() => {
      expect(saidOf(field())).toBe('You already have a category called "Trips".')
    })
    expect(sent, 'not with the category it had').toEqual([])

    type(field(), 'Garden')
    expect(saidOf(field()), 'said of the name before').toBe('')
    // Pressed twice, before it is made.
    send()
    send()
    made({ value: 'Garden' })
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1)
    })
    expect(sent[0]!.category).toBe('Garden')
    expect(make.mock.calls).toEqual([['Trips'], ['Garden']])
  })

  it('send the form with a new one only as often as it is sent', async () => {
    const make = vi.fn(async (name: string) =>
      name === 'Trips' ? { refused: 'You have that one.' } : { value: name }
    )
    mount({
      initial: { name: 'Example Water', due: '2026-12-15', category: 'Housing' },
      add: { ask: 'Name of the category', make, testId: 'new' },
    })
    const field = () => host.querySelector<HTMLInputElement>('[data-test-id="new-name"]')!
    asked(host, 'Category').click()
    host.querySelector<HTMLElement>('[data-test-id="new"]')!.click()
    type(field(), 'Trips')
    const send = new Event('submit', { bubbles: true, cancelable: true })
    host.querySelector('form')!.dispatchEvent(send)
    expect(send.defaultPrevented, 'or the browser sends it, and the page loads anew').toBe(true)
    await vi.waitFor(() => {
      expect(saidOf(field())).toBe('You have that one.')
    })
    type(field(), 'Garden')
    host.querySelector<HTMLElement>('[data-test-id="new-save"]')!.click()
    await vi.waitFor(() => {
      expect(form.values.category).toBe('Garden')
    })
    expect(sent, 'Add adds, and Save saves').toEqual([])
  })

  it('are left as they were when a new one was asked for and not named', async () => {
    mount({
      initial: { name: 'Example Water', due: '2026-12-15', category: 'Housing' },
      add: { ask: 'Name of the category', make: vi.fn(), testId: 'new' },
    })
    asked(host, 'Category').click()
    host.querySelector<HTMLElement>('[data-test-id="new"]')!.click()
    host.querySelector('form')!.requestSubmit()
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1)
    })
    expect(sent[0]!.category).toBe('Housing')
  })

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

describe('a sheet lower than its questions', () => {
  // Safari lets go of a smooth scroll when a field's text is selected in the same frame, and the press on a
  // day selects it: on a phone on its side the calendar opened under the foot.
  it('goes to the question pressed in a frame of its own', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
    const went = lowSheet(host, (el) => (el.dataset.line === 'due' ? 500 : 0))
    mount({ initial: { due: '2026-12-20' } })
    asked(host, 'Due date').focus()
    asked(host, 'Due date').click()
    expect(went).toEqual([])
    for (const frame of frames) frame(0)
    expect(went.at(-1)).toEqual({ top: 500, behavior: 'smooth' })
  })

  it('keeps the question one is at in sight as the keyboard comes up, and lets one be as it goes', () => {
    vi.stubGlobal('requestAnimationFrame', () => 0)
    const turn = windowWithKeys()
    const went = lowSheet(host, (el) => (el.dataset.line === 'due' ? 500 : 0))
    mount({ initial: { due: '2026-12-20' } })
    turn(400)
    expect(went, 'at no question yet').toEqual([])
    asked(host, 'Due date').focus()
    turn(800)
    expect(went).toEqual([])
    turn(400)
    expect(went).toEqual([{ top: 500, behavior: 'auto' }])
  })

  // Safari leaves the focus in the field as Save is pressed, so nothing arrives there anew.
  it('has what a refusal says in sight at the question one is at', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
    const went = lowSheet(host, (el) => (el.dataset.line === 'name' ? 500 : 0))
    mount({ initial: { due: '2026-12-20' } })
    const name = asked(host, 'Name')
    name.focus()
    for (const frame of frames.splice(0)) frame(0)
    went.length = 0
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    expect(saidOf(name)).not.toBe('')
    for (const frame of frames.splice(0)) frame(0)
    expect(went).toContainEqual({ top: 500, behavior: 'auto' })
  })

  it('stands at its end, not past it, as a list shuts, and all that stands in it slides there', () => {
    vi.stubGlobal('requestAnimationFrame', () => 0)
    mount({ initial: { due: '2026-12-20' } })
    asked(host, 'Category').click()
    const sheet = host.querySelector('form')!
    const [kinds, path, more] = [...sheet.children] as HTMLElement[]
    const under = (el: HTMLElement) => el === more || el.dataset.line === 'autopay'
    lowSheet(path, (el) => (under(el) ? (open() === 'category' ? 640 : 340) : 0))
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() =>
      open() === 'category' ? 900 : 600
    )
    sheet.scrollTop = 650
    const slides = new Map<Element, number>()
    HTMLElement.prototype.animate = function (this: HTMLElement, steps: unknown) {
      const from = /translateY\((-?\d+)px\)/.exec(String((steps as Keyframe[])[0]!.transform))
      if (from) slides.set(this, Number(from[1]))
      return {} as Animation
    }
    asked(host, 'Autopay').click()
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate
    expect(open()).toBeUndefined()
    expect(sheet.scrollTop).toBe(400)
    /** How far it is seen to come, with whatever it stands in, px. */
    const seen = (el: Element) => {
      let from = 0
      for (let at = el; at !== sheet; at = at.parentElement!) from += slides.get(at) ?? 0
      return from
    }
    const line = (name: string) => path.querySelector(`[data-line="${name}"]`)!
    // 250 px less to scroll, and 300 px less over it: it slides the 50 px it is seen to move.
    expect(seen(line('autopay'))).toBe(50)
    expect(seen(more)).toBe(50)
    expect(seen(line('name'))).toBe(-250)
    expect(seen(kinds), 'the switch over the questions').toBe(-250)
    sheet.scrollTop = 0
  })

  it('stands where it stood as one list goes and the next comes', () => {
    /** Between the two there is little to scroll: Safari lays the sheet out there, and it goes to its start. */
    let between = () => {}
    mount({
      initial: { due: '2026-12-20' },
      get categories() {
        between()
        return CATEGORIES
      },
    })
    lowSheet(host, () => 300)
    const sheet = host.parentElement!
    asked(host, 'Due date').click()
    sheet.scrollTop = 250
    between = () => {
      sheet.scrollTop = 0
    }
    asked(host, 'Category').click()
    expect(open()).toBe('category')
    expect(sheet.scrollTop).toBe(250)
    sheet.scrollTop = 0
  })

  it('is looked at again once all stands still, unless the person has gone on', async () => {
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frame(0)
      return 0
    })
    mount({ initial: { due: '2026-12-20' } })
    const went = lowSheet(host, (el) =>
      el.dataset.line === 'autopay' && open() !== 'category' ? 500 : 0
    )
    let still = () => {}
    const finished = () =>
      new Promise<void>((done) => {
        still = done
      })
    let slide = finished()
    HTMLElement.prototype.animate = () => ({ finished: slide }) as unknown as Animation
    const goes = async (by?: Event) => {
      asked(host, 'Category').click()
      went.length = 0
      slide = finished()
      asked(host, 'Autopay').click()
      expect(went).toEqual([{ top: 500, behavior: 'smooth' }])
      if (by) window.dispatchEvent(by)
      still()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      return went.length
    }
    // The browser stopped short of it (the sheet here never moves), so it is sent there once more.
    expect(await goes()).toBe(2)
    expect(await goes(new Event('wheel'))).toBe(1)
    expect(await goes(new Event('pointerdown'))).toBe(1)
    // The arrows go through a list that is still opening.
    expect(await goes(new KeyboardEvent('keydown', { key: 'ArrowDown' }))).toBe(1)
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate
  })

  it('keeps the field itself in sight when its list is higher than what is left', () => {
    vi.stubGlobal('requestAnimationFrame', () => 0)
    const turn = windowWithKeys()
    const went = lowSheet(host, (el) => (el.dataset.testId === 'new-category-name' ? 450 : 0))
    mount({
      add: {
        label: 'New',
        ask: 'Its name',
        testId: 'new-category',
        make: async () => ({ value: 'x' }),
      },
    })
    asked(host, 'Category').click()
    host.querySelector<HTMLElement>('[data-test-id="new-category"]')!.click()
    expect(focused().dataset.testId).toBe('new-category-name')
    turn(400)
    expect(went.at(-1)).toEqual({ top: 450, behavior: 'auto' })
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

  it('that is a number alone is the next one there is, also after words that named none', () => {
    mount()
    const due = asked(host, 'Due date') as HTMLInputElement
    for (const [text, day] of [
      ['32', '32'],
      ['5', '2027-01-05'],
      ['15 mar', '2027-03-15'],
      // Of the month the field holds by then.
      ['5', '2027-03-05'],
    ] as const) {
      type(due, text)
      asked(host, 'Name').focus()
      expect(answerTo(host, 'Due date')).toBe(day)
    }
  })

  it('that is a number alone stands in for the one it is typed over, key by key', () => {
    mount({ initial: { due: '2026-12-20' } })
    const due = asked(host, 'Due date')
    // The 1st is gone, so the first key alone is January's. The day of both keys is not.
    type(due, '1')
    expect(form.values.due).toBe('2027-01-01')
    type(due, '14')
    expect(form.values.due).toBe('2026-12-14')
  })

  it('there already is chosen whole by the press that brings the focus, for the next one to replace', () => {
    mount({ initial: { due: '2026-12-20' } })
    const due = asked(host, 'Due date') as HTMLInputElement
    const chosen = () => [due.selectionStart, due.selectionEnd]
    due.focus()
    expect(chosen()).toEqual([0, '20 Dec 2026'.length])
    // Where the press lands the browser puts the caret, after the focus.
    due.setSelectionRange(4, 4)
    due.click()
    expect(chosen()).toEqual([0, '20 Dec 2026'.length])
    // The next press is for the caret.
    due.setSelectionRange(4, 4)
    due.click()
    expect(chosen()).toEqual([4, 4])
  })

  it('there already waits for the end of a mouse press to be chosen', () => {
    mount({ initial: { due: '2026-12-20' } })
    const due = asked(host, 'Due date') as HTMLInputElement
    const whole = () => due.selectionStart === 0 && due.selectionEnd === '20 Dec 2026'.length
    const down = () => due.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    down()
    due.focus()
    // Safari puts the caret back over a choice made sooner than the click.
    expect(whole()).toBe(false)
    due.click()
    expect(whole()).toBe(true)
    // The other button opens a menu, and its Paste goes where the day stands.
    due.blur()
    due.setSelectionRange(4, 4)
    due.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }))
    due.focus()
    expect(whole()).toBe(true)
    // A press let go of elsewhere is over when the focus has gone.
    down()
    due.blur()
    due.setSelectionRange(4, 4)
    due.focus()
    expect(whole()).toBe(true)
  })

  it('is not marked by a finger, and a first key still takes its place', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    mount({ initial: { due: '2026-12-20' } })
    const due = asked(host, 'Due date') as HTMLInputElement
    const chosen = () => [due.selectionStart, due.selectionEnd]
    due.setSelectionRange(2, 2)
    due.focus()
    expect(chosen()).toEqual([2, 2])
    due.setSelectionRange(4, 4)
    due.click()
    expect(open()).toBe('due')
    expect(chosen()).toEqual([4, 4])
    // A tablet with a keyboard. Neither a shortcut nor an arrow is typing.
    press(due, 'c', { metaKey: true })
    press(due, 'ArrowLeft')
    expect(chosen()).toEqual([4, 4])
    press(due, 'Backspace')
    expect(chosen()).toEqual([0, '20 Dec 2026'.length])
    due.setSelectionRange(4, 4)
    press(due, '3')
    expect(chosen()).toEqual([0, '20 Dec 2026'.length])
    type(due, '3')
    due.setSelectionRange(1, 1)
    press(due, '1')
    expect(chosen()).toEqual([1, 1])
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

  it('that comes again every month is offered as the last one only where that is the 31st', () => {
    const offered = (today: string) => quickDays(today, 'ahead', true).map(({ name }) => name)
    expect(offered('2026-12-10')).toEqual(['Today', '15 Dec', '1 Jan', 'Last day'])
    expect(offered('2027-02-10')).toEqual(['Today', '15 Feb', '1 Mar'])
    expect(quickDays('2027-02-10', 'ahead').at(-1)).toEqual({
      day: '2027-02-28',
      name: 'Last day',
      last: true,
    })
  })

  it('offered from days of its own has today among them once', () => {
    dispose = render(() => {
      form = makeForm({})
      return (
        <LineForm start={false}>
          <DateLine
            form={form}
            name="due"
            label="Due date"
            icon={<LineIcon name="date" />}
            looks="ahead"
            days={[TODAY, '2026-12-20']}
            testId="due"
            value={form.values.due}
            onInput={(value) => form.set('due', value)}
          />
        </LineForm>
      )
    }, host)
    asked(host, 'Due date').click()
    const offered = [...host.querySelectorAll('[data-test-id="due-calendar"] button')]
      .filter((button) => !button.hasAttribute('data-value') && !button.hasAttribute('aria-label'))
      .map((button) => button.textContent)
    expect(offered).toEqual(['Today', '20 Dec'])
  })

  it('that is months or years away is offered as such, on a day that month has', () => {
    expect(quickDays('2026-08-31', 'far').map(({ day, name }) => [name, day])).toEqual([
      ['In 6 months', '2027-02-28'],
      ['In a year', '2027-08-31'],
      ['In 2 years', '2028-08-31'],
    ])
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

  it('the track at the head goes the way each arrow points, and says why a kind was refused', () => {
    const moves = createForm({
      initial: { kind: 'income' },
      send: () => Promise.resolve(),
      failure: 'Not saved.',
    })
    dispose = render(
      () => (
        <KindTrack
          form={moves}
          name="kind"
          label="Type"
          kinds={['expense', 'income', 'transfer'].map((value) => ({ value, label: value }))}
          value={moves.values.kind}
          onChoose={(kind) => moves.set('kind', kind)}
        />
      ),
      host
    )
    const track = asked(host, 'Type')
    const chosen = () => track.querySelector<HTMLElement>('[aria-checked="true"]')!
    for (const [key, kind] of [
      ['ArrowRight', 'transfer'],
      ['ArrowLeft', 'income'],
      ['ArrowUp', 'expense'],
      ['ArrowDown', 'income'],
    ] as const) {
      chosen().focus()
      press(focused(), key)
      expect(moves.values.kind).toBe(kind)
      expect(focused()).toBe(chosen())
    }

    expect(track.getAttribute('aria-invalid')).toBeNull()
    moves.mark('kind', 'This one stays an income.')
    expect(saidOf(track)).toBe('This one stays an income.')
    expect(track.getAttribute('aria-invalid')).toBe('true')
    press(focused(), 'ArrowRight')
    expect(track.getAttribute('aria-describedby')).toBeNull()
  })

  it('four kinds stand two by two, three in a row', () => {
    const across = (kinds: readonly string[]) => {
      const asks = createForm({
        initial: { kind: kinds[0]! },
        send: () => Promise.resolve(),
        failure: 'Not saved.',
      })
      const undraw = render(
        () => (
          <KindTrack
            form={asks}
            name="kind"
            label="Type"
            kinds={kinds.map((value) => ({ value, label: value }))}
            value={asks.values.kind}
            onChoose={(kind) => asks.set('kind', kind)}
          />
        ),
        host
      )
      const pairs = asked(host, 'Type').parentElement!.classList.contains(lineStyles.twoByTwo!)
      undraw()
      return pairs
    }
    expect(across(['expense', 'income', 'transfer'])).toBe(false)
    expect(across(['lend', 'borrow', 'paid back', 'pay back'])).toBe(true)
  })

  it('a fact offers what can be done about it once, keeps the focus, and says when it failed', async () => {
    const run = vi.fn()
    const [busy, setBusy] = createSignal(false)
    const [failed, setFailed] = createSignal<string | null>(null)
    dispose = render(
      () => (
        <LineForm start={false}>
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
