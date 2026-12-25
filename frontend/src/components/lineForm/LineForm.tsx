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
 * pressed, or has an answer already; then it is a line like the others.
 */
import { createMemo, createSignal, For, onCleanup, onMount, Show, untrack } from 'solid-js'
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

/** Stands after the questions, so that they are there once this goes to one of them. */
function Start(props: { at: string }) {
  const lines = useLines()
  onMount(() => {
    lines.begin(props.at)
  })
  return null
}

export default function LineForm(props: {
  children: JSX.Element
  more?: readonly MoreLine[]
  /** The question that opens with the form: one to choose at, before there is anything to type. */
  start?: string
}) {
  const lines = createLines()
  const [added, setAdded] = createSignal<readonly string[]>([])
  const more = createMemo(() => props.more ?? [])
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
  const waiting = () => more().filter((line) => !shown().includes(line.name))

  const nameOf = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>('[data-line]')?.dataset.line : undefined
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
    })
  }
  const press = () => {
    clearTimeout(letGo)
    pressed = true
  }
  const ENDS = ['pointerup', 'pointercancel', 'mouseup'] as const
  for (const end of ENDS) window.addEventListener(end, release, true)
  onCleanup(() => {
    clearTimeout(letGo)
    for (const end of ENDS) window.removeEventListener(end, release, true)
  })

  let path!: HTMLDivElement
  const add = (line: MoreLine, chip: HTMLElement) => {
    const from = chip.getBoundingClientRect()
    lines.settle(() => {
      line.onAdd?.()
      setAdded((names) => [...names, line.name])
    })
    const drawn = [...path.children].find(
      (el): el is HTMLElement => el instanceof HTMLElement && el.dataset.line === line.name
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
    lines.go(line.name)
  }

  return (
    <LinesContext.Provider value={lines}>
      <div
        ref={(el) => {
          path = el
          lines.setPath(el)
        }}
        class={styles.path}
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
        {untrack(() => (props.start === undefined ? null : <Start at={props.start} />))}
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
