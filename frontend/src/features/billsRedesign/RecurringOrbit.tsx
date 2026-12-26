/**
 * The wheel of bills. Every category with a bill is a circle on one orbit, as large as what it costs a
 * month, and the one at rest where the wheel opens has its own bills on a wider orbit around it: at the
 * bottom on a phone, at the right on a wide card (billWheel.ts says where everything stands). A finger
 * turns the wheel from anywhere on it, whichever way it swipes, and a tap on a circle brings that one
 * round. It opens on the category whose bill comes next. The list below follows once a category is chosen.
 *
 * A circle is an outline in the page's own ink until the category has a colour (core/categoryColour.ts),
 * and then a disc in that colour. `painting` puts the colours to choose from in the middle.
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { CATEGORY_COLORS } from '../../../../shared/categoryColors'
import { CATEGORY_COLOR } from '../../../../shared/categoryColors.messages'
import { getCategorySvg } from '../../components/CategoryIcon'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { ownColour } from '../../core/categoryColour'
import { reducedMotion } from '../../core/motion'
import { slots, withSlots } from '../../core/richText'
import { localToday } from '../../utils/period'
import { BILLS_WHEEL } from './billsWheel.messages'
import {
  arcPath,
  billPlaces,
  groupAngle,
  groupRadius,
  mostBills,
  namedAbove,
  nearestGroup,
  orbitArcs,
  swatchPlace,
  turnBy,
  turnTo,
  wheelShape,
} from './billWheel'
import { compactDueWords, itemMonthlyEquiv } from './clusterRecurringItems'
import { resolveRecurringIcon } from './RecurringIconTile'
import styles from './RecurringOrbit.module.css'
import type { NameBox } from './billWheel'
import type { RecurringCluster, RecurringOrbitModel } from './clusterRecurringItems'

export interface RecurringOrbitProps {
  model: RecurringOrbitModel
  /** The category the list below shows, if it shows one. */
  lockedClusterId: string | null
  onLockCluster: (clusterId: string | null) => void
  onOpenItem: (itemId: number) => void
  /** The "+3" past the last bill: the list has them all. */
  onShowAllInList?: (clusterId: string) => void
  today?: string
  /** The icon picked for a category, where its name alone wouldn't find it. */
  iconOf?: (cluster: RecurringCluster) => string | null | undefined
  painting?: boolean
  /** Why a category can't be given a colour here, or null when it can. */
  notPainted?: (cluster: RecurringCluster) => string | null
  onPaint?: (cluster: RecurringCluster, color: string | null) => void
}

export function wholeMoney(amount: number): string {
  const rounded = Math.round(amount)
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  return formatCurrency(normalized, getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')
}

/** A finger has turned the wheel, not tapped it, once it has gone this far, px. */
const TURNS_FROM = 8
/** The names come back at their new places after this much of a turn, ms. */
const NAMES_AFTER = 260
const SWATCHES = [
  {
    color: null,
    get name() {
      return CATEGORY_COLOR.none
    },
  },
  ...CATEGORY_COLORS,
]

/** The amount in the middle, smaller the longer it is: it stands between the circles. */
const middleSize = (amount: string) =>
  amount.length <= 6 ? 24 : amount.length <= 7 ? 21 : amount.length <= 9 ? 17 : 14

export default function RecurringOrbit(props: RecurringOrbitProps) {
  let wheel: HTMLDivElement | undefined
  let face: HTMLDivElement | undefined
  const [width, setWidth] = createSignal(620)
  /** How large the reader's device draws the text: 2 is twice as large as it was designed. */
  const [text, setText] = createSignal(1)
  /** Off until the wheel has been drawn: what is there from the start doesn't fly in. */
  const [drawn, setDrawn] = createSignal(false)
  onMount(() => {
    const el = wheel
    if (!el) return
    const read = () => {
      const now = el.getBoundingClientRect().width
      if (now > 0) setWidth(Math.round(now))
    }
    // Before it is painted: drawn wide first, everything below it on a phone would jump.
    read()
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setDrawn(true)))
    onCleanup(() => {
      cancelAnimationFrame(frame)
    })
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(read)
    watch.observe(el)
    onCleanup(() => {
      watch.disconnect()
    })
  })

  const today = () => props.today ?? localToday()
  const clusters = () => props.model.clusters
  const ids = createMemo(() => clusters().map((c) => c.id), [], {
    equals: (a, b) => a.join('\n') === b.join('\n'),
  })
  const byId = (id: string | null) => clusters().find((c) => c.id === id)

  /** What was open last stays open when the list goes back to showing everything. */
  const [last, setLast] = createSignal<string | null>(null)
  createEffect(() => {
    if (props.lockedClusterId !== null) setLast(props.lockedClusterId)
  })
  const open = () =>
    byId(props.lockedClusterId) ??
    byId(last()) ??
    byId(props.model.soonestClusterId) ??
    clusters()[0]
  const openId = createMemo(() => open()?.id ?? null)

  /** The open category's bills that have a place of their own, and how many the last place counts. */
  const shown = createMemo(() => {
    const items = open()?.items ?? []
    const most = mostBills(width(), text())
    const some = items.length > most ? items.slice(0, most - 1) : items
    return { ids: some.map((item) => item.id), more: items.length - some.length }
  })
  const count = () => shown().ids.length + (shown().more > 0 ? 1 : 0)
  const shape = createMemo(() => wheelShape(width(), clusters().length, text()))
  const places = createMemo(() => billPlaces(shape(), count()))

  // ---- turning ----
  const [turn, setTurn] = createSignal(0)
  const [held, setHeld] = createSignal(false)
  /** The names are away while the wheel turns, and stand above or below their circles as it left them. */
  const [turning, setTurning] = createSignal(false)
  const [namesAt, setNamesAt] = createSignal(0)
  let names: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => {
    clearTimeout(names)
  })
  const settle = () => {
    const at = ids().indexOf(openId() ?? '')
    if (at < 0) return
    const to = turnTo(turn(), at, ids().length, shape().rest)
    clearTimeout(names)
    const arrived = () => {
      setNamesAt(to)
      setTurning(false)
    }
    if (drawn() && !reducedMotion()) {
      setTurning(true)
      names = setTimeout(arrived, NAMES_AFTER)
    } else arrived()
    setTurn(to)
  }
  createEffect(on([openId, ids, () => shape().rest], settle))

  // ---- the orbits ----
  /** Where the names stand, px from the centre: an orbit leaves room for them. How large they are is read
      off the page, since a name is as wide as its font draws it. */
  const [nameBoxes, setNameBoxes] = createSignal<{ groups: NameBox[]; bills: NameBox[] }>({
    groups: [],
    bills: [],
  })
  const groupsAt = createMemo(() =>
    ids().map((id, i) => {
      const angle = (groupAngle(i, ids().length, namesAt()) * Math.PI) / 180
      return {
        x: shape().inner * Math.cos(angle),
        y: shape().inner * Math.sin(angle),
        r: groupRadius(shape(), byId(id)?.monthlyTotal ?? 0, props.model.maxClusterMonthly),
      }
    })
  )
  /** The name in a circle's button: under or over the circle, or beside it on its middle line. */
  const boxes = (selector: string, at: { x: number; y: number; r: number }[], beside: boolean) =>
    [...(wheel?.querySelectorAll<HTMLElement>(selector) ?? [])].flatMap((circle, i) => {
      const name = circle.lastElementChild
      if (
        !(name instanceof HTMLElement) ||
        !name.offsetWidth ||
        !at[i] ||
        circle.dataset.open !== undefined
      )
        return []
      const { x, y, r } = at[i]
      const left = beside ? x - r + name.offsetLeft : x - name.offsetWidth / 2
      const top = y - r + name.offsetTop - (beside ? name.offsetHeight / 2 : 0)
      return [{ left, right: left + name.offsetWidth, top, bottom: top + name.offsetHeight }]
    })
  const readNames = () => {
    // A line of the middle's name is 16 px high as designed (RecurringOrbit.module.css).
    const line = wheel?.querySelector<HTMLElement>(`.${styles.middleName}`)?.offsetHeight
    if (line) setText(line / 16)
    setNameBoxes({
      groups: boxes(`.${styles.group}`, groupsAt(), false),
      bills: props.painting ? [] : boxes(`.${styles.coin}`, places(), shape().wide),
    })
  }
  createEffect(
    on([groupsAt, places, shown, openId, () => props.painting], () => {
      // Once the page has them where these say: an effect that another one sets off runs before that.
      queueMicrotask(readNames)
    })
  )
  onMount(() => {
    // Their font may come after them.
    document.fonts?.addEventListener('loadingdone', readNames)
    onCleanup(() => {
      document.fonts?.removeEventListener('loadingdone', readNames)
    })
  })
  const drawnArcs = (radius: number, arcs: [number, number][]) =>
    arcs.map((arc) => arcPath(shape().cx, shape().cy, radius, arc)).join(' ')
  const ring = createMemo(() => {
    // From under a circle once round, so no arc is cut in two where the count begins.
    const from = groupAngle(0, ids().length, namesAt())
    return drawnArcs(
      shape().inner,
      orbitArcs(shape().inner, [from, from + 360], groupsAt(), nameBoxes().groups)
    )
  })
  const fan = createMemo(() => {
    const angles = places().map((at) => (Math.atan2(at.y, at.x) * 180) / Math.PI)
    if (angles.length < 2) return ''
    return drawnArcs(
      shape().outer,
      orbitArcs(
        shape().outer,
        [Math.min(...angles), Math.max(...angles)],
        places(),
        nameBoxes().bills
      )
    )
  })

  const choose = (id: string) => {
    setLast(id)
    if (props.lockedClusterId !== id) props.onLockCluster(id)
  }

  let finger: { id: number; x: number; y: number; at: number; speed: number } | null = null
  let start = { x: 0, y: 0 }
  let letGo = -Infinity
  const onDown = (e: PointerEvent) => {
    // While one turns it, another changes nothing. One that has not turned it yet may be gone already.
    if (e.button !== 0 || ids().length < 2 || held()) return
    finger = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, speed: 0 }
    start = { x: e.clientX, y: e.clientY }
  }
  const onMove = (e: PointerEvent) => {
    if (!finger || !face || e.pointerId !== finger.id) return
    if (!held()) {
      // Let go outside the wheel before it turned, where no pointerup reaches it.
      if (e.buttons === 0) {
        finger = null
        return
      }
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < TURNS_FROM) return
      try {
        face.setPointerCapture(e.pointerId)
      } catch {
        // The finger is off the screen again already.
      }
      clearTimeout(names)
      setHeld(true)
      setTurning(true)
    }
    const box = face.getBoundingClientRect()
    const by = turnBy(
      finger.x - box.left - box.width / 2,
      finger.y - box.top - box.height / 2,
      e.clientX - finger.x,
      e.clientY - finger.y,
      shape().inner
    )
    const speed = finger.speed * 0.6 + (by / Math.max(4, e.timeStamp - finger.at)) * 0.4
    finger = { id: finger.id, x: e.clientX, y: e.clientY, at: e.timeStamp, speed }
    setTurn((t) => t + by)
  }
  const onUp = (e: PointerEvent) => {
    if (!finger || e.pointerId !== finger.id) return
    const { speed } = finger
    finger = null
    if (!held()) return
    setHeld(false)
    letGo = e.timeStamp
    // A flick carries it on, by no more than two circles.
    const on = Math.max(-140, Math.min(140, speed * 150))
    const id = ids()[nearestGroup(turn() + on, ids().length, shape().rest)]
    if (id === undefined || id === openId()) settle()
    else choose(id)
  }
  /** The click that ends a turn is no tap on the circle it ends over. */
  const tapped = (e: MouseEvent) => e.detail === 0 || e.timeStamp - letGo > 80

  // ---- the line under it ----
  const [over, setOver] = createSignal<number | null>(null)
  createEffect(on(openId, () => setOver(null), { defer: true }))
  const told = () => {
    const items = open()?.items ?? []
    return items.find((item) => item.id === over()) ?? items[0]
  }

  return (
    <div
      class={styles.stage}
      data-test-id="recurring-orbit"
      data-large={shape().large ? '' : undefined}
    >
      <div
        ref={wheel}
        class={styles.wheel}
        role="group"
        aria-label={BILLS_WHEEL.name}
        data-test-id="orbit-wheel"
        data-wide={shape().wide ? '' : undefined}
        data-still={drawn() ? undefined : ''}
        data-held={held() ? '' : undefined}
        data-turning={turning() ? '' : undefined}
        data-painting={props.painting ? '' : undefined}
        style={{
          height: `${shape().height}px`,
          '--cx': `${shape().cx}px`,
          '--cy': `${shape().cy}px`,
          '--inner': `${shape().inner}px`,
          '--face': `${shape().face}px`,
          '--group-word': `${shape().groupWord}px`,
          '--text-scale': text(),
        }}
      >
        <svg
          class={styles.orbits}
          viewBox={`0 0 ${shape().width} ${shape().height}`}
          aria-hidden="true"
        >
          <Show
            when={!turning()}
            fallback={<circle cx={shape().cx} cy={shape().cy} r={shape().inner} />}
          >
            <path data-test-id="orbit-groups" d={ring()} />
          </Show>
          <path class={styles.outer} data-test-id="orbit-bills" d={fan()} />
        </svg>

        <div
          ref={face}
          class={styles.face}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <For each={ids()}>
            {(id, i) => {
              const c = createMemo(
                (before?: RecurringCluster) => byId(id) ?? before
              ) as () => RecurringCluster
              return (
                <button
                  type="button"
                  class={styles.group}
                  data-test-id={`orbit-cluster-${id}`}
                  data-read-only-ok="true"
                  data-open={openId() === id ? '' : undefined}
                  data-own={ownColour(c().color) === null ? undefined : ''}
                  data-above={namedAbove(groupAngle(i(), ids().length, namesAt())) ? '' : undefined}
                  aria-expanded={openId() === id}
                  aria-label={BILLS_WHEEL.category(c().items.length, {
                    category: c().name,
                    amount: wholeMoney(c().monthlyTotal),
                  })}
                  style={{
                    '--a': `${groupAngle(i(), ids().length, turn())}deg`,
                    '--r': `${groupRadius(shape(), c().monthlyTotal, props.model.maxClusterMonthly)}px`,
                    '--own': ownColour(c().color) ?? undefined,
                  }}
                  onClick={(e) => {
                    if (tapped(e)) choose(id)
                  }}
                >
                  {getCategorySvg(c().name, 18, props.iconOf?.(c()))}
                  <Show when={!shape().large}>
                    <span class={styles.groupName} aria-hidden="true">
                      {c().name}
                    </span>
                  </Show>
                </button>
              )
            }}
          </For>

          <Show when={open()}>
            {(c) => (
              <Show
                when={props.painting}
                fallback={
                  <div class={styles.middle}>
                    <span
                      class={styles.amount}
                      data-test-id="orbit-core-value"
                      style={{
                        'font-size': `calc(${middleSize(wholeMoney(c().monthlyTotal))}px / var(--text-scale, 1))`,
                      }}
                    >
                      {withSlots(
                        BILLS_WHEEL.aMonth({
                          ...slots('perMonth'),
                          amount: wholeMoney(c().monthlyTotal),
                        }),
                        { perMonth: () => <small>{BILLS_WHEEL.perMonth}</small> }
                      )}
                    </span>
                    <span class={styles.middleName} data-test-id="orbit-core-label">
                      {c().name}
                    </span>
                  </div>
                }
              >
                <div
                  class={styles.palette}
                  role="group"
                  aria-label={BILLS_WHEEL.colorOf({ category: c().name })}
                  data-test-id="orbit-palette"
                >
                  <span class={styles.middleName}>{c().name}</span>
                  <Show
                    when={!props.notPainted?.(c())}
                    fallback={<span class={styles.why}>{props.notPainted?.(c())}</span>}
                  >
                    <For each={SWATCHES}>
                      {(swatch, i) => (
                        <button
                          type="button"
                          class={styles.swatch}
                          aria-label={swatch.name}
                          aria-pressed={
                            swatch.color === null
                              ? ownColour(c().color) === null
                              : c().color?.toLowerCase() === swatch.color
                          }
                          style={{
                            '--x': `${swatchPlace(i(), SWATCHES.length).x}px`,
                            '--y': `${swatchPlace(i(), SWATCHES.length).y}px`,
                            '--own': ownColour(swatch.color) ?? undefined,
                          }}
                          onClick={(e) => {
                            if (tapped(e)) props.onPaint?.(c(), swatch.color)
                          }}
                        />
                      )}
                    </For>
                  </Show>
                </div>
              </Show>
            )}
          </Show>
        </div>

        <Show when={openId()} keyed>
          {(id) => {
            const c = createMemo(
              (before?: RecurringCluster) => byId(id) ?? before
            ) as () => RecurringCluster
            /** From the circle they belong to out to their places. */
            const placed = (i: number) => {
              const at = places()[i] ?? { x: 0, y: 0, r: 0, word: 0 }
              const from = shape().wide ? { x: shape().inner, y: 0 } : { x: 0, y: shape().inner }
              return {
                '--x': `${at.x}px`,
                '--y': `${at.y}px`,
                '--r': `${at.r}px`,
                '--word': `${at.word}px`,
                '--dx': `${from.x - at.x}px`,
                '--dy': `${from.y - at.y}px`,
                '--i': i,
              }
            }
            return (
              <ul
                class={styles.bills}
                aria-label={c().name}
                data-test-id="orbit-satellites"
                inert={props.painting === true}
                data-come={drawn() ? '' : undefined}
                style={{ '--own': ownColour(c().color) ?? undefined }}
              >
                <For each={shown().ids}>
                  {(itemId, i) => {
                    const item = createMemo(
                      (before?: RecurringCluster['items'][number]) =>
                        c().items.find((one) => one.id === itemId) ?? before
                    ) as () => RecurringCluster['items'][number]
                    const leave = () => setOver((now) => (now === itemId ? null : now))
                    return (
                      <li class={styles.bill} data-lines={places()[i()]?.lines} style={placed(i())}>
                        <button
                          type="button"
                          class={styles.coin}
                          data-test-id={`orbit-satellite-${itemId}`}
                          data-read-only-ok="true"
                          aria-label={BILLS_WHEEL.open({
                            item: item().name,
                            amount: formatCurrency(item().amount, getLocalCurrency()),
                          })}
                          onPointerEnter={() => setOver(itemId)}
                          onPointerLeave={leave}
                          onFocus={() => setOver(itemId)}
                          onBlur={leave}
                          onClick={() => {
                            props.onOpenItem(itemId)
                          }}
                        >
                          <span class={styles.glyph}>
                            {resolveRecurringIcon(item()).renderGlyph()}
                          </span>
                          <span class={styles.words} aria-hidden="true">
                            <b>{item().name}</b>
                            <span>
                              {wholeMoney(itemMonthlyEquiv(item()))}
                              <Show when={shape().wide && !shape().large}>
                                {' '}
                                · {compactDueWords(item(), today())}
                              </Show>
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  }}
                </For>
                <Show when={shown().more > 0}>
                  <li class={styles.bill} style={placed(shown().ids.length)}>
                    <button
                      type="button"
                      class={styles.coin}
                      data-test-id="orbit-satellite-more"
                      data-read-only-ok="true"
                      aria-label={BILLS_WHEEL.viewMore(shown().more, { category: c().name })}
                      onClick={() => {
                        choose(id)
                        props.onShowAllInList?.(id)
                      }}
                    >
                      <span class={styles.count}>+{shown().more}</span>
                      <span class={styles.words} aria-hidden="true">
                        <b>{BILLS_WHEEL.more}</b>
                      </span>
                    </button>
                  </li>
                </Show>
              </ul>
            )
          }}
        </Show>
      </div>

      <Show when={told()}>
        {(item) => (
          <button
            type="button"
            class={styles.next}
            data-test-id="orbit-next"
            data-read-only-ok="true"
            onClick={() => {
              props.onOpenItem(item().id)
            }}
          >
            <span class={styles.nextName}>
              <Show when={over() === null && !item().paid} fallback={<b>{item().name}</b>}>
                {withSlots(BILLS_WHEEL.next(slots('item')), { item: () => <b>{item().name}</b> })}
              </Show>
            </span>
            <span class={styles.nextDue}>{compactDueWords(item(), today())}</span>
            <b class={styles.nextAmount}>{formatCurrency(item().amount, getLocalCurrency())}</b>
          </button>
        )}
      </Show>
    </div>
  )
}
