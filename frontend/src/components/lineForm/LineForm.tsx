/**
 * A form whose questions stand on one line, a circle each: the way a form is filled in Token Circles.
 * The line lights up as far as the answers go, a ring marks the question one is at, and an answer
 * chosen from a list leads on to the next question without one. lines.ts has the rules of that.
 *
 *   <LineForm more={[{ name: 'notes', label: 'Note', filled: () => form.values.notes !== '', draw: … }]}>
 *     <TextLine form={form} name="name" label="Name" icon={<LineIcon name="name" />} look="title" />
 *     <TextLine form={form} name="amount" label="Amount" icon={…} look="amount" sign="€" />
 *     <DateLine form={form} name="due_date" label="Due date" icon={…} />
 *     <ChoiceLine form={form} name="category_id" label="Category" icon={…} choices={…} look="rounds" />
 *   </LineForm>
 *
 * `more` are the questions a form can well go without. Each is a dashed button under the line until it is
 * pressed, or has an answer already; then it is a line like the others. One there can be several of keeps
 * its button: the page draws those among its own, and a press adds one more.
 *
 * With `of` they are the questions under a question (TextLine `under`): the payment a loan's new rate
 * starts with. They have no circles of their own.
 */
import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
  useContext,
} from 'solid-js'
import { MOVE, reducedMotion } from '../../core/motion'
import styles from './lineForm.module.css'
import LineIcon from './lineIcons'
import { createLines, LinesContext, useLines } from './lines'
import type { JSX } from 'solid-js'

export interface MoreLine {
  /** The line's own name. */
  name: string
  label: string
  /** It has an answer, so its line is there from the start. */
  filled: () => boolean
  draw: () => JSX.Element
  /** What a press on its button already says: a switch is on. */
  onAdd?: () => void
}

/** A question there can be several of. */
export interface MoreOf {
  name: string
  label: string
  /** Puts one more on the line, and says that line's name. */
  add: () => string
  /** Not yet: its label says why. */
  waits?: boolean
}

const several = (line: MoreLine | MoreOf): line is MoreOf => 'add' in line
const once = (line: MoreLine | MoreOf): line is MoreLine => !several(line)

/** Stands after the questions, so that they are there once this goes to one of them. */
function Start(props: { at: string | true }) {
  const lines = useLines()
  onMount(() => {
    lines.begin(props.at === true ? undefined : props.at)
  })
  return null
}

/** The questions of a form say whether it is for something new; those under a question say which one. */
type Of =
  | {
      /**
       * True for something new: the form begins at its first question without an answer, on a phone with the
       * keyboard for it. A name begins there: its choices are open, where nothing can be typed before one is
       * chosen. A field of an edit (a loan's rates) is in sight, and on a phone waits for its press.
       */
      start: string | boolean
      of?: undefined
    }
  | { of: string; start?: undefined }

export default function LineForm(
  props: { children: JSX.Element; more?: readonly (MoreLine | MoreOf)[] } & Of
) {
  const around = useContext(LinesContext)
  const of = untrack(() => props.of)
  const lines = createLines(of !== undefined && around ? { of, lines: around } : undefined)
  const [added, setAdded] = createSignal<readonly string[]>([])
  const more = createMemo(() => (props.more ?? []).filter(once))
  // Once on the line it stays there, also when its answer is taken away again.
  const onLine = createMemo<readonly string[]>(
    (had) => [
      ...had,
      ...more()
        .filter(
          (line) => !had.includes(line.name) && (added().includes(line.name) || line.filled())
        )
        .map((line) => line.name),
    ],
    []
  )
  // By name, which stays the same when the page makes its list anew: a line made again loses its focus.
  const shown = createMemo(() => {
    const names = more().map((line) => line.name)
    return onLine().filter((name) => names.includes(name))
  })
  const waiting = () =>
    (props.more ?? []).filter((line) => several(line) || !shown().includes(line.name))

  // The question on this line, also for what stands under it.
  const nameOf = (target: EventTarget | null) =>
    target instanceof Node
      ? [...path.children].find(
          (el): el is HTMLElement => el instanceof HTMLElement && el.contains(target)
        )?.dataset.line
      : undefined
  const arrive = (target: EventTarget | null) => {
    const name = nameOf(target)
    if (name !== undefined) lines.arrive(name)
  }

  // While something is pressed the focus it gives moves nothing: the click at its end does (lines.ts).
  let pressed = false
  let letGo: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    clearTimeout(letGo)
    letGo = setTimeout(() => {
      pressed = false
      if (path.contains(document.activeElement)) arrive(document.activeElement)
      lines.release()
    })
  }
  const press = () => {
    clearTimeout(letGo)
    pressed = true
  }
  const ENDS = ['pointerup', 'pointercancel', 'mouseup'] as const
  const ACTS = ['wheel', 'keydown'] as const
  window.addEventListener('pointerdown', lines.hold, true)
  for (const act of ACTS)
    window.addEventListener(act, lines.acted, { capture: true, passive: true })
  for (const end of ENDS) window.addEventListener(end, release, true)
  onCleanup(() => {
    clearTimeout(letGo)
    window.removeEventListener('pointerdown', lines.hold, true)
    for (const act of ACTS) window.removeEventListener(act, lines.acted, true)
    for (const end of ENDS) window.removeEventListener(end, release, true)
  })

  // The keyboard came up and the sheet is lower: the field one is in stays in sight, also one of a question
  // under a question.
  if (of === undefined)
    onMount(() => {
      const view = window.visualViewport
      if (!view) return
      let was = view.height
      const keep = () => {
        const lower = view.height < was
        was = view.height
        if (lower) lines.keep()
      }
      view.addEventListener('resize', keep)
      onCleanup(() => {
        view.removeEventListener('resize', keep)
      })
    })

  let path!: HTMLDivElement
  const add = (line: MoreLine | MoreOf, chip: HTMLElement) => {
    if (several(line) && line.waits) return
    const from = chip.getBoundingClientRect()
    let { name } = line
    lines.settle(() => {
      if (several(line)) {
        name = line.add()
        return
      }
      line.onAdd?.()
      setAdded((names) => [...names, name])
    })
    const drawn = [...path.children].find(
      (el): el is HTMLElement => el instanceof HTMLElement && el.dataset.line === name
    )
    // The button becomes the line.
    if (drawn && !reducedMotion() && typeof drawn.animate === 'function') {
      const to = drawn.getBoundingClientRect()
      const by = `translate(${String(from.left - to.left)}px, ${String(from.top - to.top)}px)`
      drawn.animate(
        [
          { transform: by, opacity: 0.2 },
          { transform: 'none', opacity: 1 },
        ],
        MOVE.slide
      )
    }
    lines.go(name)
  }

  return (
    <LinesContext.Provider value={lines}>
      <div
        ref={(el) => {
          path = el
          lines.setPath(el)
        }}
        class={styles.path}
        classList={{ [styles.inside]: of !== undefined }}
        onPointerDown={press}
        onMouseDown={press}
        onFocusIn={(event) => {
          if (!pressed) arrive(event.target)
        }}
        onClick={(event) => {
          arrive(event.target)
        }}
        onKeyDown={(event) => {
          // Escape shuts what is open under a question first, and the dialog on the next press.
          if (event.key === 'Escape' && lines.shut()) event.preventDefault()
        }}
      >
        {props.children}
        {untrack(() => (props.start ? <Start at={props.start} /> : null))}
        <For each={shown()}>
          {(name) =>
            untrack(() =>
              more()
                .find((line) => line.name === name)
                ?.draw()
            )
          }
        </For>
      </div>
      <Show when={waiting().length > 0}>
        <div class={styles.more}>
          <For each={waiting()}>
            {(line) => (
              <button
                type="button"
                class={styles.chip}
                data-test-id={`line-add-${line.name}`}
                aria-disabled={(several(line) && line.waits) || undefined}
                onClick={(event) => {
                  add(line, event.currentTarget)
                }}
              >
                <LineIcon name="plus" size={14} />
                {line.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    </LinesContext.Provider>
  )
}
