/**
 * One circle: its name and what it means, where the person is, the chain that pages through all
 * seven, and behind it what it checks and the numbers under that (guidance/CircleDetails.tsx).
 */
import { For, Show } from 'solid-js'
import { CIRCLE_LINES, PILLS } from '../../../../shared/guidance/ledger'
import { pacePhrase } from '../../../../shared/guidance/path'
import CircleDetails from '../../components/guidance/CircleDetails'
import InfoTip from '../../components/InfoTip'
import { circleHash } from '../../core/progressRoute'
import { openMoneyBasicsGuide } from '../../core/spotlightStore'
import Chain from './Chain'
import { PAGER } from './chainShape'
import Icon from './icons'
import { whole } from './progressData'
import styles from './Sheet.module.css'
import type { JSX } from 'solid-js'
import type { AnswerChanges } from '../../../../shared/guidance/answers'
import type { CircleNumber } from '../../../../shared/guidance/circles'
import type { ProgressData } from './progressData'

const CIRCLES: readonly CircleNumber[] = [1, 2, 3, 4, 5, 6, 7]

/** "21% of €110,546" as its share and what it is of; no share while there is none to say. */
function parts(at: string, under: string): { figure: string; of: string } {
  const [, share, of] = /^(\d+%) (.*)$/.exec(under) ?? []
  return share ? { figure: share, of: `${at} ${of}` } : { figure: at, of: under }
}

export default function CircleSheet(props: {
  circle: CircleNumber
  data: ProgressData
  onStep: (circle: CircleNumber) => void
  onPreviewAnswer?: (changes: AnswerChanges) => void
  onPreviewEssentials?: (overrides: Readonly<Record<number, boolean>>) => void
}): JSX.Element {
  const view = () => props.data.view()
  const circles = () => props.data.circles()

  const Leaf = (leaf: { circle: CircleNumber }): JSX.Element => {
    const on = () => props.circle === leaf.circle
    const row = () => view()?.rows[leaf.circle - 1]
    const drawn = () => circles()?.[leaf.circle - 1]
    /** The circle being made, once there is a share of it to draw. */
    const making = () => {
      const c = drawn()
      return c?.state === 'current' && c.months === null && c.at !== null && c.under !== null
        ? { ...parts(c.at, c.under), measure: c.measure ?? 0 }
        : null
    }
    const pace = () => (drawn()?.state === 'current' ? props.data.pace() : null)
    const paceTip = () =>
      [
        row()?.detail,
        `The pace is what you kept over your last 12 finished months, ${whole(pace()?.keptPerMonth ?? 0)} a month, if all of it goes here.`,
      ]
        .filter(Boolean)
        .join(' ')
    /** What is between the person and this circle, as Your next step says it, or the ledger. */
    const toGo = () => {
      const v = view()
      if (!v || row()?.state !== 'current') return null
      const here = !props.data.readOnly() && v.next.circle === leaf.circle ? v.next.whyHere : null
      return here ?? v.status.sub
    }
    const test = (id: string) => (on() ? id : undefined)
    return (
      <div class={styles.leaf} data-leaf={leaf.circle} inert={!on()} aria-hidden={!on()}>
        <p class={styles.state} data-test-id={test('circle-view-state')}>
          {row() ? PILLS[row()!.state] : ''}
        </p>
        <h2 data-test-id={test('circle-view-title')}>{row()?.name}</h2>
        <p class={styles.means}>{CIRCLE_LINES[leaf.circle]}</p>
        <Show
          when={making()}
          fallback={
            <>
              <Show when={row()?.key}>
                <p class={styles.has} data-test-id={test('circle-view-key')}>
                  {row()!.key}
                </p>
              </Show>
              <Show when={row()?.detail}>
                <p class={styles.detail}>{row()!.detail}</p>
              </Show>
            </>
          }
        >
          {(m) => (
            <div class={styles.level}>
              <p class={styles.sum} data-test-id={test('circle-view-key')}>
                <strong>{m().figure}</strong> <span>{m().of}</span>
              </p>
              <span class={styles.bar} aria-hidden="true">
                <i style={{ width: `${(m().measure * 100).toFixed(2)}%` }} />
              </span>
            </div>
          )}
        </Show>
        <Show when={toGo()}>
          {(words) => (
            <p class={styles.detail} data-test-id={test('circle-view-to-go')}>
              {words()}
            </p>
          )}
        </Show>
        <Show when={pace()}>
          {(p) => (
            <p class={styles.detail} data-test-id={test('circle-view-pace')}>
              {pacePhrase(p().months)} at your pace
              <InfoTip class={styles.inlineTip} label="About this pace" text={paceTip()} />
            </p>
          )}
        </Show>
        <Show when={row()?.state !== 'reached' ? view()?.status.waiting : null}>
          {(waiting) => (
            <p class={styles.detail} data-test-id={test('circles-waiting')}>
              {waiting()}
            </p>
          )}
        </Show>
      </div>
    )
  }

  return (
    <div data-test-id="circle-view" data-circle={props.circle}>
      {/* All seven stand in one place, so the chain under them never moves as they change. */}
      <div class={styles.leaves} aria-live="polite">
        <For each={CIRCLES}>{(circle) => <Leaf circle={circle} />}</For>
      </div>
      <Show when={circles()}>
        {(drawn) => (
          <nav class={styles.pager} aria-label="Your seven circles">
            <Chain circles={drawn()} size={PAGER} on={props.circle} />
            <div>
              <For each={drawn()}>
                {(c) => (
                  <a
                    href={circleHash(c.circle)}
                    aria-label={c.name}
                    aria-current={c.circle === props.circle ? 'true' : undefined}
                    data-test-id="circle-page"
                    data-page={c.circle}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
                      e.preventDefault()
                      props.onStep(c.circle)
                    }}
                  />
                )}
              </For>
            </div>
          </nav>
        )}
      </Show>
      <Show when={view()}>
        {(v) => (
          <Show when={props.circle} keyed>
            {(circle) => (
              <CircleDetails
                circle={circle}
                view={v()}
                readOnly={props.data.readOnly()}
                explore={props.data.explore()}
                onPreviewAnswer={props.onPreviewAnswer}
                onPreviewEssentials={props.onPreviewEssentials}
              />
            )}
          </Show>
        )}
      </Show>
      <button
        type="button"
        class={styles.link}
        data-read-only-ok=""
        data-test-id="circles-guide-link"
        onClick={() => {
          openMoneyBasicsGuide('seven-circles', { openDetail: true })
        }}
      >
        <Icon name="article" size={20} />
        How circles work
      </button>
    </div>
  )
}
