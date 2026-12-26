/**
 * The choices of a question, open under it: one of them is the answer (ChoiceLine.tsx), or as many as one
 * likes are (SeveralLine.tsx).
 *
 * Five looks: `track`, a few short words beside each other; `rows`, a line each, with a figure at its end;
 * `rounds`, circles with an icon and its name; `marks`, icons or colours that need no name beside them, under
 * the headings they belong to; `pills`, words in a row, for several. More than a dozen have a field to find
 * one by its name. The last can be a new one, made of a name.
 *
 * A keyboard gets what a menu of the browser gives: the arrows walk the choices, a letter goes to the next
 * one that starts with it, Enter takes one.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js'
import { WORDS } from '../../core/words.messages'
import ErrorGlyph from '../form/ErrorGlyph'
import styles from './choices.module.css'
import { LINE } from './lineForm.messages'
import line from './lineForm.module.css'
import LineIcon from './lineIcons'
import type { JSX } from 'solid-js'

/** So many choices are found with the eye. More have a field to find one by its name. */
const AT_A_GLANCE = 12
/** A mark's room, and the gap to the next, px (.marks in choices.module.css). */
const MARK = 44
const MARKS_GAP = 4
/** The letters typed within this time are one word to find a choice by. */
const WORD_MS = 600

export interface Choice {
  value: string
  label: string
  /** At the end of its row: a balance. */
  figure?: string
  /** Its icon, for `rounds` and `marks`, and for the circle of the line once it is chosen. */
  icon?: () => JSX.Element
  /** The colour it goes by: a tag's, in `pills`. In `marks` it is the colour itself. */
  dot?: string
  /**
   * The heading it stands under, in `marks` and `rows`: the profile an account is in. Those of one heading
   * follow each other. In `marks` one without, among others with, stands first, with its name.
   */
  group?: string
  /** Under another one: a category inside a category. */
  within?: boolean
}

/** The last of the choices, which makes a new one of a name. */
export interface NewChoice {
  /** Its word: "New". */
  label?: string
  /** What its field asks for: "Name of the category". */
  ask: string
  /** `refused` says why not. As a function it is said in the language of the moment. */
  make: (name: string) => Promise<{ value: string } | { refused: string | (() => string) }>
  testId?: string
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export interface ChoicesProps {
  id: string
  labelledBy: string
  /** What is chosen: nothing yet, or '' for none of them. */
  chosen: readonly string[]
  /** As many as one likes: a press adds one, or takes it away again. */
  several?: boolean
  choices: readonly Choice[]
  look: 'track' | 'rows' | 'rounds' | 'marks' | 'pills'
  none?: string
  /** In their place while there are none: "Loading accounts…". */
  empty?: JSX.Element
  add?: NewChoice
  testId?: string
  /** What was typed on the shut row. */
  typed: string
  onChoose: (value: string) => void
  onMade: (choice: Choice) => void
}

export default function Choices(props: ChoicesProps) {
  // With nothing to choose from yet, the first one is asked for at once.
  const [asking, setAsking] = createSignal(
    untrack(() => props.choices.length === 0 && props.none === undefined && !props.empty)
  )
  /** Back from making a new one, so the list opens where one left it. */
  let back = false
  const goBack = () => {
    back = true
    setAsking(false)
  }
  return (
    <div id={props.id} class={styles.choices} data-test-id={props.testId && `${props.testId}-list`}>
      <Show
        when={asking() && props.add}
        fallback={<Listed {...props} back={back} onAsk={() => setAsking(true)} />}
      >
        {(add) => (
          <NewOne
            add={add()}
            onMade={(choice) => {
              props.onMade(choice)
              // One is the answer, and leads on. Among several the list comes back with it.
              if (props.several) goBack()
            }}
            onCancel={goBack}
          />
        )}
      </Show>
    </div>
  )
}

function Listed(props: ChoicesProps & { back: boolean; onAsk: () => void }) {
  let list!: HTMLDivElement
  const [find, setFind] = createSignal('')
  const findable = createMemo(() => props.choices.length > AT_A_GLANCE)
  const all = createMemo<readonly Choice[]>(() => [
    ...props.choices,
    ...(props.none === undefined ? [] : [{ value: '', label: props.none }]),
  ])
  const shown = createMemo(() => {
    const words = fold(find().trim())
    if (words === '') return all()
    return props.choices.filter((choice) =>
      [choice.label, choice.group ?? ''].some((name) => fold(name).includes(words))
    )
  })
  const grouped = createMemo(
    () => props.look === 'marks' && props.choices.some((choice) => choice.group !== undefined)
  )
  /** The heading over a choice: only over the first that has it. */
  const headingOver = (value: string) => {
    const at = shown().findIndex((choice) => choice.value === value)
    const group = shown()[at]?.group
    return group === shown()[at - 1]?.group ? undefined : group
  }
  // Drawn by value: a page that makes its list anew must not have the button under the focus built again.
  const values = createMemo(() => shown().map((choice) => choice.value))
  /** The one Tab comes to: what is chosen, or the first. */
  const entry = () => values().find((value) => props.chosen.includes(value)) ?? values()[0]

  const options = () => [...list.querySelectorAll<HTMLElement>('[role="option"]')]
  let word = ''
  let wordEnds: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => {
    clearTimeout(wordEnds)
  })
  /** Goes to the next choice that starts with what is typed, or `fromTop` to the first. */
  const seek = (letter: string, fromTop = false) => {
    clearTimeout(wordEnds)
    word += fold(letter)
    wordEnds = setTimeout(() => {
      word = ''
    }, WORD_MS)
    const every = options()
    const at = every.indexOf(document.activeElement as HTMLElement)
    // The same letter again is the next one with it, as in a menu of the browser.
    const again = word === word[0]?.repeat(word.length)
    const wanted = again ? word[0]! : word
    const from = fromTop ? 0 : again ? at + 1 : Math.max(at, 0)
    const turned = [...every.slice(from), ...every.slice(0, from)]
    turned.find((option) => fold(option.textContent ?? '').startsWith(wanted))?.focus()
  }

  const fits = () => list.scrollWidth <= list.clientWidth
  const fit = () => {
    if (props.look === 'rows') {
      // Every figure at the end of its row, or every one under its words.
      list.removeAttribute('data-stacked')
      list.toggleAttribute('data-stacked', !fits())
      return
    }
    if (props.look === 'marks') {
      // Colors stand in one row, or in two of the same length.
      const many = shown().length
      const row = Math.floor((list.clientWidth + MARKS_GAP) / (MARK + MARKS_GAP))
      list.style.setProperty('--across', String(many <= row ? many : Math.ceil(many / 2)))
      return
    }
    // As many rounds beside each other as fit with every word whole, four at most.
    for (const across of ['4', '3', '2']) {
      list.style.setProperty('--across', across)
      if (fits()) return
    }
  }
  onMount(() => {
    if (props.look === 'track' || props.look === 'pills' || grouped()) return
    createEffect(on(shown, fit))
    if (typeof ResizeObserver === 'undefined') return
    let width = list.clientWidth
    const sizes = new ResizeObserver(() => {
      if (list.clientWidth === width) return
      width = list.clientWidth
      fit()
    })
    sizes.observe(list)
    onCleanup(() => {
      sizes.disconnect()
    })
  })

  onMount(() => {
    if (props.back) {
      list.querySelector<HTMLElement>('[data-new]')?.focus()
      return
    }
    if (props.typed === '') return
    if (findable()) setFind(props.typed)
    else
      queueMicrotask(() => {
        seek(props.typed, true)
      })
  })

  const onKeyDown = (event: KeyboardEvent) => {
    const every = options()
    const at = every.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    const circles = props.look === 'rounds' || props.look === 'marks'
    /** In the row under this one or over it, the one that stands nearest. */
    const across = (way: 1 | -1) => {
      const here = every[at]!
      const beyond = every.filter((option) => (option.offsetTop - here.offsetTop) * way > 0)
      const top = Math.min(...beyond.map((option) => option.offsetTop * way)) * way
      const far = (option: HTMLElement) => Math.abs(option.offsetLeft - here.offsetLeft)
      const row = beyond.filter((option) => option.offsetTop === top)
      const near = row.sort((a, b) => far(a) - far(b))[0]
      return near ? every.indexOf(near) : at
    }
    const moves: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowLeft: at - 1,
      ArrowDown: circles ? across(1) : at + 1,
      ArrowUp: circles ? across(-1) : at - 1,
      Home: 0,
      End: every.length - 1,
    }
    const to = moves[event.key]
    if (to !== undefined) {
      event.preventDefault()
      every[Math.min(every.length - 1, Math.max(0, to))]?.focus()
      return
    }
    if (event.key.length !== 1 || event.key === ' ' || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    seek(event.key)
  }

  return (
    <>
      <Show when={findable()}>
        <input
          type="search"
          class={`tc-bare ${styles.find}`}
          placeholder={LINE.find}
          aria-label={LINE.find}
          autocomplete="off"
          enterkeyhint="done"
          value={find()}
          onInput={(event) => setFind(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              options()[0]?.focus()
            } else if (event.key === 'Enter') {
              event.preventDefault()
              const first = shown()[0]
              if (!first || find().trim() === '') return
              props.onChoose(first.value)
              // Among several the next one is typed right away.
              if (props.several) setFind('')
            }
          }}
        />
      </Show>
      <div
        ref={list}
        class={styles[props.look]}
        classList={{ 'tc-track': props.look === 'track', [styles.grouped]: grouped() }}
      >
        <div
          role="listbox"
          class={styles.list}
          aria-labelledby={props.labelledBy}
          aria-orientation={props.look === 'track' ? 'horizontal' : undefined}
          aria-multiselectable={props.several || undefined}
          onKeyDown={onKeyDown}
        >
          <For each={values()}>
            {(value) => {
              const choice = createMemo<Choice>(
                (was) => shown().find((one) => one.value === value) ?? was,
                { value, label: '' }
              )
              /** A mark that is not one of the headings' says its name beside it. */
              const named = () => grouped() && choice().group === undefined
              return (
                <>
                  <Show
                    when={(props.look === 'marks' || props.look === 'rows') && headingOver(value)}
                  >
                    {(heading) => (
                      <span class={styles.group} aria-hidden="true">
                        {heading()}
                      </span>
                    )}
                  </Show>
                  <button
                    type="button"
                    role="option"
                    class={styles.choice}
                    classList={{
                      'tc-segment': props.look === 'track',
                      'tc-choice': props.look === 'track',
                      [styles.within]: choice().within === true && find().trim() === '',
                    }}
                    aria-selected={props.chosen.includes(value)}
                    tabindex={value === entry() ? 0 : -1}
                    title={props.look === 'marks' && !named() ? choice().label : undefined}
                    data-value={value}
                    data-named={props.look === 'marks' && named() ? '' : undefined}
                    onClick={() => {
                      props.onChoose(value)
                    }}
                  >
                    <Show when={props.look === 'rounds' || props.look === 'marks'}>
                      <span class={styles.round} aria-hidden="true">
                        <Show
                          when={choice().dot}
                          fallback={choice().icon?.() ?? <LineIcon name="none" />}
                        >
                          {(colour) => <i style={{ background: colour() }} />}
                        </Show>
                      </span>
                    </Show>
                    <Show when={props.look === 'pills'}>
                      <span class={styles.tick} aria-hidden="true">
                        <i style={{ background: choice().dot }} />
                        <LineIcon name="check" size={12} />
                      </span>
                    </Show>
                    <span class={styles.word}>{choice().label}</span>
                    <Show when={props.look === 'rows'}>
                      <Show when={choice().group}>
                        {/* Two of one name are told apart by the heading, which a listener doesn't pass. */}{' '}
                        <span class={styles.heard}>{choice().group}</span>
                      </Show>
                      <Show when={choice().figure}>
                        {/* A word apart from the label, for who hears the two. */}{' '}
                        <span class={styles.figure}>{choice().figure}</span>
                      </Show>
                      <span class={styles.tick} aria-hidden="true">
                        <LineIcon name="check" size={14} />
                      </span>
                    </Show>
                  </button>
                </>
              )
            }}
          </For>
        </div>
        <Show when={props.add}>
          {(add) => (
            <button
              type="button"
              class={styles.choice}
              data-new=""
              data-test-id={add().testId}
              onClick={() => {
                props.onAsk()
              }}
            >
              <span class={styles.round} aria-hidden="true">
                <LineIcon name="plus" />
              </span>
              <span class={styles.word}>{add().label ?? LINE.add}</span>
            </button>
          )}
        </Show>
      </div>
      <Show when={shown().length === 0}>
        <div class={styles.nothing}>{find().trim() === '' ? props.empty : LINE.nothingFound}</div>
      </Show>
    </>
  )
}

/** The name of a new one, in the place of the choices: no dialog over the dialog. */
function NewOne(props: { add: NewChoice; onMade: (choice: Choice) => void; onCancel: () => void }) {
  let field!: HTMLInputElement
  const errorId = `new-${createUniqueId()}`
  const [name, setName] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [refused, setRefused] = createSignal<() => string>()
  let here = true
  /** The form that was sent with a name typed here: it goes on once the new one is made. */
  let waiting: HTMLFormElement | null = null
  // A name that is typed is an answer, added or not. On the window, to be there before the form's own submit.
  const sent = (event: Event) => {
    if (event.target !== field.form || name().trim() === '') return
    event.preventDefault()
    event.stopPropagation()
    waiting = field.form
    void make()
  }
  const stop = () => {
    window.removeEventListener('submit', sent, true)
  }
  onCleanup(() => {
    here = false
    stop()
  })
  onMount(() => {
    field.focus()
    window.addEventListener('submit', sent, true)
  })
  const make = async () => {
    const wanted = name().trim()
    if (busy()) return
    setBusy(true)
    setRefused(undefined)
    const answer = await props.add.make(wanted)
    // Gone back to the choices meanwhile: it is one of them now, and nothing was chosen.
    if (!here) return
    setBusy(false)
    if ('value' in answer) {
      stop()
      props.onMade({ value: answer.value, label: wanted })
      waiting?.requestSubmit()
      return
    }
    waiting = null
    const { refused: why } = answer
    setRefused(() => (typeof why === 'string' ? () => why : why))
    field.focus()
  }
  return (
    <div>
      <div class={styles.ask}>
        <input
          ref={field}
          type="text"
          class={`tc-bare ${line.field}`}
          placeholder={props.add.ask}
          aria-label={props.add.ask}
          aria-invalid={refused() === undefined ? undefined : 'true'}
          aria-describedby={refused() === undefined ? undefined : errorId}
          autocomplete="off"
          enterkeyhint="done"
          data-test-id={props.add.testId && `${props.add.testId}-name`}
          value={name()}
          onInput={(event) => {
            setName(event.currentTarget.value)
            setRefused(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.isComposing) {
              event.preventDefault()
              if (!event.repeat) void make()
            } else if (event.key === 'Escape') {
              // Back to the choices, not out of them.
              event.preventDefault()
              event.stopPropagation()
              props.onCancel()
            }
          }}
        />
        <button
          type="button"
          class={line.act}
          aria-disabled={busy() || undefined}
          data-test-id={props.add.testId && `${props.add.testId}-save`}
          onClick={() => void make()}
        >
          {busy() ? WORDS.adding : WORDS.add}
        </button>
      </div>
      <Show when={refused()}>
        {(words) => (
          <p id={errorId} class={line.error} role="alert">
            <ErrorGlyph />
            <span>{words()()}</span>
          </p>
        )}
      </Show>
    </div>
  )
}
