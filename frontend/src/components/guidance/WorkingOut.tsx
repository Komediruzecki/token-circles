/**
 * What stands where the circles' figures will be: that they are being worked out, or why nothing
 * came of it, with a way to ask again. One read that failed used to leave the first line for good.
 */
import { createSignal, Show } from 'solid-js'
import { evaluationFailure, refreshAchievements } from '../../core/achievementsStore'
import { GUIDANCE } from '../../core/guidance.messages'
import { WORDS } from '../../core/words.messages'
import type { JSX } from 'solid-js'

export default function WorkingOut(props: { line?: string; button: string }): JSX.Element {
  const [asking, setAsking] = createSignal(false)
  const again = () => {
    setAsking(true)
    void refreshAchievements()
      .catch(() => undefined)
      .finally(() => setAsking(false))
  }
  return (
    <Show when={evaluationFailure()} fallback={<p class={props.line}>{GUIDANCE.workingOut}</p>}>
      {(said) => (
        <>
          <p class={props.line} role="alert" data-test-id="working-out-failed">
            {said()}
          </p>
          <button
            type="button"
            class={props.button}
            disabled={asking()}
            onClick={again}
            data-test-id="working-out-again"
          >
            {WORDS.tryAgain}
          </button>
        </>
      )}
    </Show>
  )
}
