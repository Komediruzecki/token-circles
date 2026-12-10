/**
 * A page's title, for the pages whose title was an h2. The old sidebar's wordmark was the
 * document's h1 and came before every page, so those pages never needed one. The Orbit rail of the
 * redesign carries no heading (core/redesignGate.ts), so with the gate open the title is the
 * page's one h1; with it closed the page renders the h2 it always had, and nothing else changes.
 * The page's stylesheet styles both tags alike, so the title looks the same either way.
 */
import { Dynamic } from 'solid-js/web'
import { redesignShown } from '../core/redesignGate'
import type { JSX } from 'solid-js'

export default function PageTitle(props: {
  readonly children: JSX.Element
  readonly class?: string
  readonly 'data-tour'?: string
}) {
  return (
    <Dynamic
      component={redesignShown() ? 'h1' : 'h2'}
      class={props.class}
      data-tour={props['data-tour']}
    >
      {props.children}
    </Dynamic>
  )
}
