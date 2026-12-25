/**
 * The mark in front of a category's name once a person has given the category a colour of its own
 * (core/categoryColour.ts), as its circle on the wheel of bills is filled. Without one there is no mark:
 * a column of empty rings read as boxes still to be ticked.
 */
import { Show } from 'solid-js'
import { ownColour } from '../core/categoryColour'

export default function CategoryDot(props: { color?: string | null; class?: string }) {
  const own = () => ownColour(props.color)
  return (
    <Show when={own()}>
      {(colour) => (
        <span
          class={`tc-mark ${props.class ?? ''}`}
          style={{ '--own': colour() }}
          aria-hidden="true"
        />
      )}
    </Show>
  )
}
