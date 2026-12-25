/**
 * The app's tours on one line, in four chapters, to the crest at its end: back and forth across a desk,
 * and winding down a phone. The line is lit as far as the tours are done.
 *
 * Each circle is a choice (a radio button): a press or an arrow key takes it, and the foot of Tours says
 * what that tour shows and starts it. A double click starts it at once, and so does Enter.
 */
import { For, Show } from 'solid-js'
import { CheckMarkIcon, MasterCrestIcon, TourNodeIcon } from './TourArt'
import styles from './TourPath.module.css'
import {
  buildSnakeSegments,
  MASTER_CREST,
  orderedPathTourIds,
  SNAKE_VIEWBOX,
  snakeNodePoint,
  START_BEACON,
  TOUR_PATH_STAGES,
} from './tourPathData'
import { TOURS } from './tours.messages'
import type { JSX } from 'solid-js'
import type { TourId } from './tourPathData'

export interface TourPathProps {
  /** Down a phone, not across a desk. */
  compact: boolean
  /** A tour's name and length. */
  tour: (id: TourId) => { label: string; steps: number }
  done: (id: TourId) => boolean
  /** The first one that is not done yet, null once they all are. */
  next: TourId | null
  chosen: TourId
  onChoose: (id: TourId) => void
  /** Starts the chosen one. */
  onStart: () => void
}

const SNAKE = buildSnakeSegments()
const IN_ORDER = orderedPathTourIds()
const CHAPTER_PLACE = {
  start: styles.chapterStart,
  daily: styles.chapterDaily,
  grow: styles.chapterGrow,
  mastery: styles.chapterMastery,
}

/** Down a phone the circles stand left, right of the middle, right and left of the middle, in turn. */
const WINDING = [
  { side: styles.mLeft, x: 56 },
  { side: styles.mMidRight, x: 186 },
  { side: styles.mRight, x: 266 },
  { side: styles.mMidLeft, x: 122 },
] as const
const CHAPTER_BOX = { width: 320, height: 334 } as const
const ROW_Y = [38, 124, 210, 296] as const

/** The line down one chapter, a piece from each circle to the next. */
const WINDING_LINE = WINDING.slice(1).map((to, i) => {
  const from = WINDING[i]!
  const middle = (ROW_Y[i]! + ROW_Y[i + 1]!) / 2
  return `M ${from.x} ${ROW_Y[i]!} C ${from.x} ${middle}, ${to.x} ${middle}, ${to.x} ${ROW_Y[i + 1]!}`
})

const across = (x: number) => `${(x / SNAKE_VIEWBOX.width) * 100}%`

export default function TourPath(props: TourPathProps) {
  const Stop = (stop: { id: TourId; class: string; style?: JSX.CSSProperties }) => {
    const done = () => props.done(stop.id)
    const next = () => props.next === stop.id
    return (
      <label
        class={`${styles.tourCard} ${stop.class}`}
        classList={{
          [styles.completed]: done(),
          [styles.nextUp]: next(),
          [styles.chosen]: props.chosen === stop.id,
        }}
        style={stop.style}
        onDblClick={() => {
          props.onStart()
        }}
      >
        <input
          type="radio"
          name="tour"
          class={styles.radio}
          value={stop.id}
          checked={props.chosen === stop.id}
          onChange={() => {
            props.onChoose(stop.id)
          }}
        />
        <span class={styles.nodeRing} aria-hidden="true">
          <TourNodeIcon id={stop.id} />
          <Show when={done()}>
            <span class={styles.doneCheck}>
              <CheckMarkIcon />
            </span>
          </Show>
        </span>
        <span class={styles.tourLabel}>{props.tour(stop.id).label}</span>
        <span class={styles.tourBadge}>
          {done() ? TOURS.tourDone : next() ? TOURS.nextUp : TOURS.steps(props.tour(stop.id).steps)}
        </span>
      </label>
    )
  }

  const Crest = (crest: { class: string; style?: JSX.CSSProperties }) => (
    <div
      class={crest.class}
      classList={{ [styles.masterLit]: props.next === null }}
      style={crest.style}
      data-test-id="tour-master-crest"
    >
      <span class={styles.masterRing} aria-hidden="true">
        <MasterCrestIcon />
      </span>
      <span class={styles.masterWords}>
        <span class={styles.masterLabel}>{TOURS.master}</span>
        <Show when={props.next === null}>
          <span class={styles.tourBadge}>{TOURS.tourDone}</span>
        </Show>
      </span>
    </div>
  )

  return (
    <div
      role="radiogroup"
      aria-label={TOURS.appTours}
      class={props.compact ? styles.winding : styles.snake}
      data-test-id={props.compact ? 'tour-mobile-path' : 'tour-snake-path'}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        // This press goes no further: the tour it starts listens for Enter too, and would move on a step.
        e.preventDefault()
        e.stopPropagation()
        props.onStart()
      }}
    >
      <Show
        when={props.compact}
        fallback={
          <>
            <svg
              class={styles.line}
              viewBox={`0 0 ${SNAKE_VIEWBOX.width} ${SNAKE_VIEWBOX.height}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <For each={SNAKE}>
                {(piece) => (
                  <path
                    d={piece.d}
                    class={styles.track}
                    classList={{
                      [styles.trackLit]:
                        piece.afterIndex < 0 || props.done(IN_ORDER[piece.afterIndex]!),
                    }}
                    vector-effect="non-scaling-stroke"
                  />
                )}
              </For>
            </svg>
            <span
              class={styles.startDot}
              style={{ left: across(START_BEACON.x), top: `${START_BEACON.y}px` }}
              aria-hidden="true"
            />
            <For each={TOUR_PATH_STAGES}>
              {(chapter, at) => (
                <>
                  <span class={`${styles.chapter} ${CHAPTER_PLACE[chapter.id]}`} aria-hidden="true">
                    {TOURS.chapter(chapter.id)}
                  </span>
                  <For each={chapter.nodes}>
                    {(node, nth) => {
                      const place = snakeNodePoint(at(), nth())
                      return (
                        <Stop
                          id={node.tourId}
                          class={styles.snakeNode}
                          style={{ left: across(place.x), top: `${place.y}px` }}
                        />
                      )
                    }}
                  </For>
                </>
              )}
            </For>
            <Crest
              class={styles.masterNode}
              style={{ left: across(MASTER_CREST.x), top: `${MASTER_CREST.y}px` }}
            />
          </>
        }
      >
        <For each={TOUR_PATH_STAGES}>
          {(chapter) => (
            <div>
              <h3 class={styles.chapterHead}>{TOURS.chapter(chapter.id)}</h3>
              <div class={styles.stops}>
                <svg
                  class={styles.line}
                  viewBox={`0 0 ${CHAPTER_BOX.width} ${CHAPTER_BOX.height}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <For each={WINDING_LINE}>
                    {(d, i) => (
                      <path
                        d={d}
                        class={styles.track}
                        classList={{ [styles.trackLit]: props.done(chapter.nodes[i()]!.tourId) }}
                        vector-effect="non-scaling-stroke"
                      />
                    )}
                  </For>
                </svg>
                <For each={chapter.nodes}>
                  {(node, nth) => (
                    <Stop
                      id={node.tourId}
                      class={`${styles.windingNode} ${WINDING[nth() % WINDING.length]!.side}`}
                    />
                  )}
                </For>
              </div>
            </div>
          )}
        </For>
        <Crest class={styles.masterRow} />
      </Show>
    </div>
  )
}
