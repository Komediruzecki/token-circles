/**
 * What could be done with the car, side by side: a drawing, its name, and small under it what it
 * does to the month. Where the four amounts have no room beside each other they are left out; the
 * chosen one's stands large below in any case.
 */
import { For, Show } from 'solid-js'
import { CHOICES } from '../../../../shared/carCosts/whatIf'
import { createChartBox } from '../../components/charts'
import { textWidth } from '../../components/charts/labelLayout'
import { WHAT_IF } from './whatIf.messages'
import own from './WhatIf.module.css'
import { change } from './whatIfWords'
import type { JSX } from 'solid-js'
import type { Choice } from '../../../../shared/carCosts/whatIf'

const SIZE = 13
/** The least room between two of them. */
const APART = 14

const PATHS: Record<Choice, () => JSX.Element> = {
  sell: () => (
    <>
      <path d="M4 11.5v-7h7l9 9-6.5 6.5z" />
      <path d="M8 8.4v.01" />
    </>
  ),
  cheaper: () => <path d="M4 16v-3.5l2-5h12l2 5V16zM4 12.5h16M7 16v2M17 16v2" />,
  electric: () => <path d="M13 3.5 6.5 13.5H11l-.5 7 7-10.5H13z" />,
  less: () => <path d="M8 20 10.5 4M16 20 13.5 4M12 6.5v2M12 11v2.5M12 16v2.5" />,
}

export default function Choices(props: {
  chosen: Choice
  /** What each saves a month, in whole units; below zero when it costs more, null for not known. */
  saved: Record<Choice, number | null>
  currency: string
  onChoose: (choice: Choice) => void
}) {
  const box = createChartBox({ width: 350, height: 0 })
  const words = (choice: Choice) => {
    const saved = props.saved[choice]
    return saved === null ? '' : change(saved, props.currency)
  }
  const fits = () => {
    const taken = CHOICES.reduce(
      (sum, choice) =>
        sum +
        Math.max(textWidth(WHAT_IF.choice(choice), SIZE, 500), textWidth(words(choice), SIZE)),
      0
    )
    return taken + APART * (CHOICES.length - 1) <= box.width()
  }
  const buttons: Partial<Record<Choice, HTMLButtonElement>> = {}
  const onKey = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    const at = CHOICES.indexOf(props.chosen) + step
    const next = CHOICES[(at + CHOICES.length) % CHOICES.length]
    props.onChoose(next)
    buttons[next]?.focus()
  }
  return (
    <div
      class={own.choices}
      role="radiogroup"
      aria-label={WHAT_IF.choices}
      onKeyDown={onKey}
      ref={box.ref}
      data-test-id="car-choices"
    >
      <For each={CHOICES}>
        {(choice) => (
          <button
            ref={(el) => {
              buttons[choice] = el
            }}
            type="button"
            role="radio"
            aria-checked={props.chosen === choice}
            tabindex={props.chosen === choice ? 0 : -1}
            data-read-only-ok=""
            data-test-id={`car-choice-${choice}`}
            onClick={() => {
              props.onChoose(choice)
            }}
          >
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              {PATHS[choice]()}
            </svg>
            <span>{WHAT_IF.choice(choice)}</span>
            <Show when={fits() && words(choice)}>
              <small>{words(choice)}</small>
            </Show>
          </button>
        )}
      </For>
    </div>
  )
}
