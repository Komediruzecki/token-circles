/**
 * The gross as a roll of a hundred coins, and the three parts that leave it. First pillar, second
 * pillar and tax fall out of the roll to their own lines, in the order the law takes them, and
 * what is left turns from copper to the colour of what is kept.
 *
 * The coins are decoration: each line says its name and amount in words, and the answer is on the
 * page before anything moves. Every slice is the whole roll cut with clip-path, so a slice lies
 * under the place it came from and nothing but transform and clip-path ever moves.
 */
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { formatPercent } from '../../../../shared/i18n/format'
import InfoTip from '../../components/InfoTip'
import { EASE } from '../../core/motion'
import { theme } from '../../core/theme'
import { COPPER, drawRoll, metalOf } from './coinRoll'
import { GROSS_NET } from './grossNet.messages'
import styles from './GrossNet.module.css'
import { euro } from './payForm'
import { isHalved, pillarTip, taxTip } from './payWords'
import type { PayAnswer } from './payForm'

interface Props {
  answer: PayAnswer
  /** Months the amounts are for: 1, or the year's. */
  times: number
  /** Goes up by one each time the coins should fall: an amount finished, a town or a year picked. */
  fall: number
}

interface Line {
  id: 'pillar1' | 'pillar2' | 'tax'
  name: string
  amount: number
  /** Where its coins lie in the roll, from 0 to 1. */
  from: number
  to: number
  tip: string
}

const WAIT_MS = 160
const FALL_MS = 320

const cut = (from: number, to: number) =>
  `inset(0 ${((1 - to) * 100).toFixed(3)}% 0 ${(from * 100).toFixed(3)}%)`

export default function PaySlip(props: Props) {
  let slip!: HTMLDivElement
  let roll!: HTMLDivElement
  let keptCoins!: HTMLCanvasElement
  const rows: Partial<Record<Line['id'], HTMLDivElement>> = {}
  const [drawn, setDrawn] = createSignal(false)

  const kept = () => {
    const month = props.answer.month
    return month && month.gross > 0 ? month.net / month.gross : 0
  }

  const lines = createMemo<Line[]>(() => {
    const { month } = props.answer
    const part = (id: string) => month?.withheld.find((p) => p.id === id)
    const gross = month?.gross ?? 0
    const parts = [
      {
        id: 'pillar1' as const,
        name: GROSS_NET.pillar1,
        amount: part('pillar1')?.amount ?? 0,
        tip: pillarTip(props.answer, part('pillar1')),
      },
      {
        id: 'pillar2' as const,
        name: GROSS_NET.pillar2,
        amount: part('pillar2')?.amount ?? 0,
        tip: pillarTip(props.answer, part('pillar2')),
      },
      {
        id: 'tax' as const,
        name: isHalved(props.answer) ? GROSS_NET.taxHalved : GROSS_NET.tax,
        amount: month?.tax ?? 0,
        tip: taxTip(props.answer),
      },
    ]
    // The first to leave is the last in the roll: what is kept stays at its start.
    let end = gross
    return parts.map((line) => {
      const to = end
      end -= line.amount
      return { ...line, from: gross ? end / gross : 1, to: gross ? to / gross : 1 }
    })
  })
  const line = (id: Line['id']) => lines().find((l) => l.id === id)!
  const share = (amount: number) => {
    const gross = props.answer.month?.gross ?? 0
    if (!gross) return ''
    const part = Number(((amount / gross) * 100).toFixed(1))
    return GROSS_NET.ofGross({ percent: formatPercent(part, { maximumFractionDigits: 1 }) })
  }
  const widest = () =>
    lines()
      .map((l) => euro(l.amount * props.times))
      .reduce((a, b) => (b.length > a.length ? b : a), '')

  /** A label never lies under coins: when one line has no room, all put their coins below. */
  const fit = () => {
    const { left, width } = slip.getBoundingClientRect()
    if (!props.answer.month || width === 0) return
    slip.classList.remove(styles.stack!)
    const crowded = lines().some((l) => {
      const words = [...(rows[l.id]?.querySelectorAll('small, [data-info-tip] svg') ?? [])]
      const end = Math.max(...words.map((el) => el.getBoundingClientRect().right))
      return l.amount > 0 && end - left + 6 > l.from * width
    })
    slip.classList.toggle(styles.stack!, crowded)
  }

  let moving: Animation[] = []
  const settle = () => {
    for (const move of moving) move.cancel()
    moving = []
  }

  const play = () => {
    settle()
    if (!props.answer.month || typeof roll.animate !== 'function') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const top = roll.getBoundingClientRect().top
    const timing = { duration: FALL_MS, easing: EASE.standard, fill: 'backwards' as const }
    let delay = WAIT_MS
    for (const { id, amount } of lines()) {
      const coins = rows[id]?.querySelector<HTMLElement>('[data-coins]')
      if (!coins || amount === 0) continue
      const by = top - coins.getBoundingClientRect().top
      moving.push(
        coins.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], {
          ...timing,
          delay,
        })
      )
      delay += FALL_MS
    }
    moving.push(
      keptCoins.animate([{ clipPath: cut(0, 0) }, { clipPath: cut(0, kept()) }], {
        ...timing,
        delay,
      })
    )
  }

  // The metals, drawn once for this width and theme, then copied onto every slice. Canvases and not
  // CSS pictures: those need an address, and the content policy allows no blob images.
  let size = { width: 0, height: 0 }
  const draw = () => {
    const { width, height } = size
    const metal = COPPER[theme.isDark() ? 'dark' : 'light']
    const copper = drawRoll(width, height, metal)
    const own = metalOf(window.getComputedStyle(slip).getPropertyValue('--kept'))
    const left = drawRoll(width, height, own ?? metal)
    if (!copper || !left) return
    for (const canvas of slip.querySelectorAll('canvas')) {
      canvas.width = copper.width
      canvas.height = copper.height
      canvas.getContext('2d')?.drawImage(canvas === keptCoins ? left : copper, 0, 0)
    }
    setDrawn(true)
  }

  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return
    let last = ''
    let later: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      // A hidden page measures zero and keeps its last size, so a theme changed meanwhile is drawn
      // there and then: nothing may tell us when the page is back.
      const { width, height } = roll.getBoundingClientRect()
      if (width > 0) {
        size = { width, height }
        fit()
      }
      const next = `${Math.round(size.width)} ${document.documentElement.dataset.theme ?? ''}`
      if (size.width === 0 || next === last) return
      const first = last === ''
      last = next
      clearTimeout(later)
      later = setTimeout(draw, first ? 0 : 150)
    }
    const sized = new ResizeObserver(look)
    sized.observe(roll)
    const themed = new MutationObserver(look)
    themed.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    onCleanup(() => {
      clearTimeout(later)
      sized.disconnect()
      themed.disconnect()
      settle()
    })
  })

  createEffect(on([lines, () => props.times], fit))
  createEffect(
    on([() => props.fall, drawn], ([, ready]) => {
      if (ready) play()
    })
  )

  const Row = (row: { id: Line['id'] }) => (
    <div
      ref={(el) => {
        rows[row.id] = el
      }}
      class={styles.part}
      data-test-id={`gross-net-${row.id}`}
    >
      <dt class={styles.what}>
        <span class={styles.name}>
          {line(row.id).name}
          <Show when={line(row.id).tip}>
            {(tip) => <InfoTip text={tip()} overhang class={styles.tip} />}
          </Show>
        </span>
        <Show when={share(line(row.id).amount)}>{(part) => <small>{part()}</small>}</Show>
      </dt>
      <dd>
        <canvas
          class={styles.coins}
          data-coins=""
          aria-hidden="true"
          style={{ 'clip-path': cut(line(row.id).from, line(row.id).to) }}
        />
        <span class={styles.fig} data-widest={widest()} data-test-id={`gross-net-${row.id}-amount`}>
          {euro(line(row.id).amount * props.times)}
        </span>
      </dd>
    </div>
  )

  return (
    <div ref={slip} class={styles.slip}>
      <div ref={roll} class={styles.roll} aria-hidden="true" data-test-id="gross-net-roll">
        <canvas class={`${styles.coins} ${styles.ghost}`} />
        <canvas class={styles.coins} style={{ 'clip-path': cut(0, kept()) }} />
        <canvas ref={keptCoins} class={styles.coins} style={{ 'clip-path': cut(0, kept()) }} />
      </div>
      <dl class={styles.parts}>
        <Row id="pillar1" />
        <Row id="pillar2" />
        <Row id="tax" />
      </dl>
    </div>
  )
}
