/**
 * A page's title (`<h1>`), since the Orbit rail carries no heading of its own.
 */
import type { JSX } from 'solid-js'

export default function PageTitle(props: {
  readonly children: JSX.Element
  readonly class?: string
  readonly 'data-tour'?: string
}) {
  return (
    <h1 class={props.class} data-tour={props['data-tour']}>
      {props.children}
    </h1>
  )
}
