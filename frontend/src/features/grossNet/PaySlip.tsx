/**
 * The gross as a roll of a hundred coins, and the three parts that leave it. First pillar, second
 * pillar and tax fall out of the roll to their own lines, in the order the law takes them, and
 * what is left turns from copper to green.
 *
 * The coins are decoration: each line says its name and amount in words, and the answer is on the
 * page before anything moves. Every slice is the whole roll cut with clip-path, so a slice lies
 * under the place it came from and nothing but transform and clip-path ever moves.
 */
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import InfoTip from '../../components/InfoTip'
import { theme } from '../../core/theme'
import { drawRoll } from './coinRoll'
import styles from './GrossNet.module.css'
import { euro } from './payForm'
import { pillarTip, taxTip } from './payWords'
import type { PayAnswer } from './payForm'

interface Props {
  answer: PayAnswer
  /** Goes up by one each time the coins should fall: an amount finished, a town or a year picked. */
  fall: number
}

interface Line {
  id: 'pillar1' | 'pillar2' | 'tax'
  name: string
  term: string
  amount: number
  /** Where its coins lie in the roll, from 0 to 1. */
  from: number
  to: number
  tip: string
}

const WAIT_MS = 160
const FALL_MS = 320
const EASING = 'cubic-bezier(0.2, 0, 0, 1)'

const cut = (from: number, to: number) =>
  `inset(0 ${((1 - to) * 100).toFixed(3)}% 0 ${(from * 100).toFixed(3)}%)`

export default function PaySlip(props: Props) {
  let slip!: HTMLDivElement
  let roll!: HTMLDivElement
  let green!: HTMLElement
  const rows: Partial<Record<Line['id'], HTMLDivElement>> = {}
  const [drawn, setDrawn] = createSignal(false)

  const kept = () => {
    const month = props.answer.month
    return month && month.gross > 0 ? month.net / month.gross : 0
  }

  const lines = createMemo<Line[]>(() => {
    const { month, town } = props.answer
    const part = (id: string) => month?.withheld.find((p) => p.id === id)
    const gross = month?.gross ?? 0
    const parts = [
      {
        id: 'pillar1' as const,
        name: 'Pension, first pillar',
        term: 'MIO I',
        amount: part('pillar1')?.amount ?? 0,
        tip: pillarTip(props.answer, part('pillar1')),
      },
      {
        id: 'pillar2' as const,
        name: 'Pension, second pillar',
        term: 'MIO II',
        amount: part('pillar2')?.amount ?? 0,
        tip: pillarTip(props.answer, part('pillar2')),
      },
      {
        id: 'tax' as const,
        name: town.half ? 'Income tax, halved' : 'Income tax',
        term: 'porez na dohodak',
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
    return gross ? `, ${Number(((amount / gross) * 100).toFixed(1))}%` : ''
  }
  const widest = () =>
    lines()
      .map((l) => euro(l.amount))
      .reduce((a, b) => (b.length > a.length ? b : a), '')

  /** A label never lies under coins: when one line has no room, all put their coins below. */
  const fit = () => {
    slip.classList.remove(styles.stack!)
    const { left, width } = slip.getBoundingClientRect()
    if (!props.answer.month || width === 0) return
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
    const timing = { duration: FALL_MS, easing: EASING, fill: 'backwards' as const }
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
      green.animate([{ clipPath: cut(0, 0) }, { clipPath: cut(0, kept()) }], { ...timing, delay })
    )
  }

  // The metals, drawn for this width and theme. A short blob address: a data address this long is
  // copied on every style pass, which made typing three times slower.
  const urls = new Map<string, string>()
  let round = 0
  const draw = async () => {
    const { width, height } = roll.getBoundingClientRect()
    const now = ++round
    const dark = theme.isDark()
    const drawings = [
      ['--copper-coins', drawRoll(width, height, 'copper', dark)],
      ['--green-coins', drawRoll(width, height, 'verdigris', dark)],
    ] as const
    for (const [name, canvas] of drawings) {
      if (!canvas) return
      const blob = await new Promise<Blob | null>((done) => {
        canvas.toBlob(done)
      })
      if (!blob || now !== round) return
      const old = urls.get(name)
      const url = URL.createObjectURL(blob)
      urls.set(name, url)
      slip.style.setProperty(name, `url(${url})`)
      if (old)
        setTimeout(() => {
          URL.revokeObjectURL(old)
        }, 1000)
    }
    setDrawn(true)
  }

  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return
    let width = 0
    let later: ReturnType<typeof setTimeout> | undefined
    const sized = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0)
      // Zero is the page being hidden; the old drawing still fits when it is back.
      if (next === 0 || next === width) return
      const first = width === 0
      width = next
      fit()
      clearTimeout(later)
      later = setTimeout(() => void draw(), first ? 0 : 150)
    })
    sized.observe(roll)
    const themed = new MutationObserver(() => {
      if (width > 0) void draw()
    })
    themed.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    onCleanup(() => {
      clearTimeout(later)
      sized.disconnect()
      themed.disconnect()
      round++
      settle()
      for (const url of urls.values()) URL.revokeObjectURL(url)
    })
  })

  createEffect(on(lines, fit))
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
        <small>
          {line(row.id).term}
          <span class={styles.share}>{share(line(row.id).amount)}</span>
        </small>
      </dt>
      <dd>
        <i
          class={styles.coins}
          data-coins=""
          aria-hidden="true"
          style={{ 'clip-path': cut(line(row.id).from, line(row.id).to) }}
        />
        <span class={styles.fig} data-widest={widest()} data-test-id={`gross-net-${row.id}-amount`}>
          {euro(line(row.id).amount)}
        </span>
      </dd>
    </div>
  )

  return (
    <div ref={slip} class={styles.slip}>
      <div ref={roll} class={styles.roll} aria-hidden="true" data-test-id="gross-net-roll">
        <i class={`${styles.coins} ${styles.ghost}`} />
        <i class={styles.coins} style={{ 'clip-path': cut(0, kept()) }} />
        <i
          ref={green}
          class={`${styles.coins} ${styles.green}`}
          style={{ 'clip-path': cut(0, kept()) }}
        />
      </div>
      <dl class={styles.parts}>
        <Row id="pillar1" />
        <Row id="pillar2" />
        <Row id="tax" />
      </dl>
    </div>
  )
}
