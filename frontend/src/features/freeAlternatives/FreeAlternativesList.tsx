/**
 * The free alternatives to one subscription, drawn in the sheet that is open on it, in place of
 * the sheet's own content: the verdict and what the subscription costs a year, the free plan the
 * service has itself, then the programs, each with what is given up, how to switch and one link.
 *
 * It loads on demand with the index it reads (createFreeAlternatives.ts).
 */
import { createMemo, createSignal, createUniqueId, For, onMount, Show } from 'solid-js'
import { answersFor } from '../../../../shared/freeAlternatives'
import index from '../../../../shared/freeAlternatives.json'
import { formatDate } from '../../core/api'
import { browserTimeZone } from '../../core/apiFetch'
import { matchBrand } from '../subscriptionBrands'
import { FREE_ALTERNATIVES_TITLE } from './createFreeAlternatives'
import styles from './FreeAlternatives.module.css'
import type {
  AlternativeAnswers,
  AlternativeMove,
  AlternativeProgram,
  AlternativeTool,
  AlternativeVerdict,
  FreeAlternatives,
} from '../../../../shared/freeAlternatives'

/** What the index says for a bill's name on `today`, on this device. */
export function freeAlternativesFor(name: string, today: string): AlternativeAnswers | null {
  return answersFor(index as FreeAlternatives, name, {
    brandOf: (text) => matchBrand(text).displayName,
    today,
    timeZone: browserTimeZone(),
  })
}

const VERDICTS: Record<AlternativeVerdict, string> = {
  replaces: 'Replaces it',
  part: 'Replaces part of it',
  none: 'No real replacement',
}

const MOVES: Record<AlternativeMove, { words: string; steps: number }> = {
  easy: { words: 'Under an hour', steps: 1 },
  evening: { words: 'An evening', steps: 2 },
  project: { words: 'A project', steps: 3 },
}

/** How far the free ways go, as a circle: closed, half closed, or only its outline. */
function VerdictCircle(props: { verdict: AlternativeVerdict }) {
  const round = 2 * Math.PI * 17
  const share = () => ({ replaces: 1, part: 0.5, none: 0 })[props.verdict]
  return (
    <svg class={styles.circle} viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
      <circle
        class={styles.circleTrack}
        cx="20"
        cy="20"
        r="17"
        stroke-dasharray={share() === 0 ? '3 4.12' : undefined}
      />
      <Show when={share() > 0}>
        <circle
          class={styles.circleShare}
          cx="20"
          cy="20"
          r="17"
          stroke-dasharray={`${round * share()} ${round}`}
          transform="rotate(-90 20 20)"
        />
      </Show>
    </svg>
  )
}

/** How hard the move is, as steps: one, two or three of them filled. */
function Move(props: { move: AlternativeMove }) {
  return (
    <span class={styles.move}>
      <svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true">
        <For each={[1, 2, 3]}>
          {(step) => (
            <rect
              x={(step - 1) * 6.5}
              y={14 - step * 4 - 1}
              width="5"
              height={step * 4 + 1}
              rx="1"
              class={step <= MOVES[props.move].steps ? styles.step : styles.stepOff}
            />
          )}
        </For>
      </svg>
      {MOVES[props.move].words}
    </span>
  )
}

/** Where a link leads, as its address says it. */
const hostOf = (link: string) => new URL(link).hostname.replace(/^www\./, '')

/**
 * A page outside the app: a new tab, and in an app on the home screen the phone's browser over it.
 * No referrer goes with it.
 */
function OutLink(props: { link: string; name: string }) {
  return (
    <a
      class={styles.link}
      href={props.link}
      target="_blank"
      rel="noopener noreferrer"
      data-test-id="free-alternatives-link"
    >
      <span class={styles.hidden}>{props.name}, </span>
      {hostOf(props.link)}
      <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
        <path
          d="M7 17L17 7M9 7h8v8"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span class={styles.hidden}> (website, opens in a new tab)</span>
    </a>
  )
}

/** What a program runs on, and whether its source is open: what decides if it is of any use. */
function about(tool: AlternativeTool): string {
  const parts = [tool.runsOn.join(', ')]
  if (tool.openSource) parts.unshift('Open source')
  if (tool.server === 'yes') parts.push('needs a server')
  return parts.join(' · ').replace(/^browser/, 'Browser')
}

/**
 * One program: its name, how hard the move is and what it is, and opened, what is given up, how to
 * switch and where it is. Each row opens and shuts by itself, so none moves under a finger.
 */
function Program(props: { id: string; answers: AlternativeAnswers; open: boolean }) {
  const panel = createUniqueId()
  const [open, setOpen] = createSignal(props.open)
  // The last one read, for the moment between new answers and this row leaving the list.
  const program = createMemo<AlternativeProgram | undefined>(
    (last) => props.answers.programs.find((p) => p.id === props.id) ?? last
  )
  return (
    <Show when={program()}>
      {(p) => (
        <li class={styles.item} data-test-id={`free-alternative-${props.id}`}>
          <button
            type="button"
            class={styles.opener}
            data-read-only-ok="true"
            aria-expanded={open()}
            aria-controls={open() ? panel : undefined}
            onClick={() => setOpen(!open())}
          >
            <span class={styles.name}>{p().tool.name}</span>
            <Move move={p().move} />
            <svg
              class={styles.chevron}
              viewBox="0 0 24 24"
              width="14"
              height="14"
              aria-hidden="true"
            >
              <path
                d="M6 9l6 6 6-6"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span class={`${styles.what} ${styles.openerWhat}`}>{p().tool.what}</span>
          </button>
          <Show when={open()}>
            <div id={panel}>
              <dl class={styles.facts}>
                <dt>You give up</dt>
                <dd>{p().giveUp}</dd>
                <dt>To switch</dt>
                <dd>{p().how}</dd>
              </dl>
              <div class={styles.foot}>
                <span class={styles.about}>{about(p().tool)}</span>
                <OutLink link={p().tool.link} name={p().tool.name} />
              </div>
            </div>
          </Show>
        </li>
      )}
    </Show>
  )
}

export interface FreeAlternativesListProps {
  /** The bill's own name. */
  name: string
  answers: AlternativeAnswers
  /** What the bill costs a year, or null while it is paused. */
  yearly: string | null
  onBack: () => void
  onClose: () => void
}

export default function FreeAlternativesList(props: FreeAlternativesListProps) {
  let title: HTMLHeadingElement | undefined
  onMount(() => title?.focus({ preventScroll: true }))

  return (
    <div class={styles.list} data-test-id="free-alternatives-view">
      <div class={styles.head}>
        <button
          type="button"
          class={styles.headBtn}
          aria-label={`Back to ${props.name}`}
          data-read-only-ok="true"
          data-test-id="free-alternatives-back"
          onClick={() => {
            props.onBack()
          }}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="M15 6l-6 6 6 6"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <h2 ref={title} id={FREE_ALTERNATIVES_TITLE} class={styles.title} tabIndex={-1}>
          Free alternatives <span class={styles.titleOf}>to {props.name}</span>
        </h2>
        <button
          type="button"
          class={`${styles.headBtn} ${styles.close}`}
          aria-label="Close"
          data-read-only-ok="true"
          data-test-id="free-alternatives-close"
          onClick={() => {
            props.onClose()
          }}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <section class={styles.verdict}>
        <VerdictCircle verdict={props.answers.verdict} />
        <div>
          <h3 class={styles.verdictWords} data-test-id="free-alternatives-verdict">
            {VERDICTS[props.answers.verdict]}
          </h3>
          <p class={styles.why}>{props.answers.why}</p>
        </div>
      </section>
      <div class={styles.pay} data-test-id="free-alternatives-yearly">
        <Show when={props.yearly} fallback={<span>Paused, so you pay nothing now</span>}>
          <span>You pay</span>
          <span>
            <strong class={styles.paySum}>{props.yearly}</strong> a year
          </span>
        </Show>
      </div>

      <Show when={props.answers.freePlan}>
        {(plan) => (
          <section class={styles.plan} data-test-id="free-alternatives-plan">
            <h3 class={styles.label}>Its own free plan</h3>
            <div class={styles.planLine}>
              <div>
                <h4 class={styles.name}>{plan().service}</h4>
                <p class={styles.what}>{plan().what}</p>
              </div>
              <OutLink link={plan().link} name={plan().service} />
            </div>
          </section>
        )}
      </Show>

      <Show when={props.answers.programs.length > 0}>
        <section>
          <h3 class={`${styles.label} ${styles.labelPrograms}`}>Instead of it</h3>
          <ul class={styles.items}>
            {/* Keyed by the program's id: a re-read of the bill makes the answers again, and a row
                rebuilt under a finger loses the tap and the focus. */}
            <For each={props.answers.programs.map((program) => program.id)}>
              {(id, at) => <Program id={id} answers={props.answers} open={at() === 0} />}
            </For>
          </ul>
        </section>
      </Show>
      <p class={styles.checked}>Checked {formatDate(props.answers.checkedOn)}</p>
    </div>
  )
}
