/**
 * Where one is in a form on a line (LineForm.tsx): which question a person is at, whose choices are
 * open under it, and which comes next. The questions put themselves here as they are drawn.
 *
 * - An answer chosen from a list leads to the next question without one, and opens it. With none left
 *   the choices shut. What has an answer already, and what a form can go without, is passed by.
 * - A form for something new begins at its first question without an answer, so nobody has to press it.
 * - A phone gives a field its keyboard only while the tap is being dealt with that led to it (an iPhone does
 *   not later). So the field after a choice has the focus as the choice is pressed, before it has landed.
 * - Moving onto another question shuts the choices of the last.
 * - A question can have questions of its own under it (`LineForm of`). They are open while one is at it,
 *   and Enter leads through them before it leads past them.
 * - A press never moves what it is on from under itself: the focus it gives comes first and changes
 *   nothing, the click that ends it does. A choice that shut on the press alone moved the button
 *   pressed away, and its click was lost. An answer about to land waits for the press to end, too.
 */
import { batch, createContext, createMemo, createSignal, onCleanup, useContext } from 'solid-js'
import { MOVE, reducedMotion } from '../../core/motion'
import { isTouchPrimary } from '../../utils/dialogFocus'
import type { Accessor } from 'solid-js'

/** How long a choice is seen to land before the next question opens. */
const LANDS_MS = 190
/** A question's circle, px (--mark in lineForm.module.css): its piece of the line is that much shorter. */
const MARK = 40

export interface LineEntry {
  readonly name: string
  readonly el: HTMLElement
  /** It has no answer and wants one. */
  readonly asks: () => boolean
  /** It has something to open under it. */
  readonly opens: boolean
  /** What opens are questions of its own: they are there whenever one is at it. */
  readonly eager: boolean
  /** Something is wrong with its answer. */
  readonly wrong: () => boolean
  /** Puts the focus on its control, or with `inside` on the choices open under it. */
  readonly focus: (inside: boolean) => void
}

/** The questions under a question, as the line that one stands on knows them. */
interface Under {
  has: (name: string) => boolean
  /** The first that wants an answer. */
  first: () => string | undefined
  go: (name: string) => void
}

export interface Lines {
  /** The question all of these stand under, when they do. */
  readonly of: string | undefined
  /** The question the person is at. */
  at: Accessor<string | undefined>
  /** The question that holds the ring: the last one the person was at. */
  ring: Accessor<string | undefined>
  /** The question whose choices are open. */
  open: Accessor<string | undefined>
  /** Whether the line is lit from this question to the next: every answer up to there is in. */
  lit: (name: string) => boolean
  add: (entry: LineEntry) => () => void
  /** The next question without an answer after this one: one under it, one past it. */
  next: (name: string) => string | undefined
  /** The next past it and what is under it. */
  after: (name: string) => string | undefined
  /** Questions stand under this one from now on. */
  nest: (name: string, under: Under) => () => void
  /** Goes to a question: its choices open, or its field takes the focus. */
  go: (name: string) => void
  /**
   * The form begins, as it is drawn: at its first question without an answer, or open at the one named. A
   * field that is named is one of something that is there already, and waits for its press on a phone.
   */
  begin: (name?: string) => void
  /** A press on a question that has choices: they open, or shut again. */
  toggle: (name: string) => void
  /** Focus came to a question by itself: Tab, a refused save. */
  arrive: (name: string) => void
  /** Its answer was chosen: on to the next. */
  answered: (name: string) => void
  /** Shuts the choices that are open. False when none are. */
  shut: () => boolean
  /** Something is pressed: an answer that was about to land waits. */
  hold: () => void
  /** It was let go, and its click has been dealt with. */
  release: () => void
  /** The person scrolls or uses a key: nothing brings the question back under their hands. */
  acted: () => void
  /** The sheet has become lower, or a question higher: the field the person is in stays in sight, with its question. */
  keep: () => void
  /** Changes what is on the page, and lets what changed place slide there: what slides. */
  settle: (change: () => void) => Animation[]
  /** The box the questions stand in. */
  setPath: (el: HTMLElement) => void
}

export const LinesContext = createContext<Lines>()

export function useLines(): Lines {
  const lines = useContext(LinesContext)
  if (!lines) throw new Error('A line of a form stands in a <LineForm>')
  return lines
}

/** The box that scrolls round `el`, or null. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight) continue
    if (/auto|scroll/.test(window.getComputedStyle(box).overflowY)) return box
  }
  return null
}

/** How far down the scroller `el` stands, or null when the scroller is not one it is placed in. */
function topIn(box: HTMLElement, el: HTMLElement): number | null {
  // Offsets, not rectangles: they say where it will stand while it is still on its way there.
  let top = 0
  let at: Element | null = el
  while (at instanceof HTMLElement && at !== box) {
    top += at.offsetTop
    at = at.offsetParent
  }
  return at === box ? top : null
}

/** Brings a question and its choices into view: its top first, when both ends do not fit. */
function reach(el: HTMLElement, atOnce = false): void {
  const box = scrollerOf(el)
  if (!box || typeof box.scrollTo !== 'function') return
  const top = topIn(box, el)
  if (top === null) return
  const style = window.getComputedStyle(box)
  const above = Number.parseFloat(style.scrollPaddingTop) || 0
  const below = Number.parseFloat(style.scrollPaddingBottom) || 0
  const most = top - above
  const least = top + el.offsetHeight + below - box.clientHeight
  const to = Math.min(most, Math.max(least, box.scrollTop))
  if (Math.abs(to - box.scrollTop) < 1) return
  if (atOnce || reducedMotion()) {
    box.scrollTo({ top: to, behavior: 'auto' })
    return
  }
  // Safari lets go of a smooth scroll when a field's text is selected in the same frame (DateLine.tsx).
  requestAnimationFrame(() => {
    box.scrollTo({ top: to, behavior: 'smooth' })
  })
}

/** `of` is the question they all stand under, and `lines` where it stands itself. */
export function createLines(under?: { of: string; lines: Lines }): Lines {
  const [at, setAt] = createSignal<string>()
  const [ring, setRing] = createSignal<string>()
  const [open, setOpen] = createSignal<string>()
  const [entries, setEntries] = createSignal<readonly LineEntry[]>([])
  const nested = new Map<string, Under>()
  let path: HTMLElement | undefined
  let wait: ReturnType<typeof setTimeout> | undefined
  /** What is still to do once the answer has been seen to land. */
  let land: (() => void) | undefined
  /** The question that has the focus already meanwhile. */
  let ahead: string | undefined
  /** How often the person has pressed, scrolled or used a key. */
  let hands = 0
  const stay = () => {
    clearTimeout(wait)
    land = undefined
    ahead = undefined
  }
  onCleanup(stay)

  const inOrder = createMemo(() =>
    [...entries()].sort((a, b) =>
      a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    )
  )
  const lit = createMemo(() => {
    const list = inOrder()
    const gap = list.findIndex((entry) => entry.asks())
    return new Set(list.slice(0, gap < 0 ? list.length : Math.max(0, gap - 1)).map((e) => e.name))
  })
  const entry = (name: string | undefined) => entries().find((one) => one.name === name)
  /** It is answered by typing: what opens under it, if anything, are questions of its own. */
  const typed = (line: LineEntry) => !line.opens || line.eager

  /** What stands on the line, and what follows it in the sheet. */
  const movers = (): HTMLElement[] => {
    if (!path) return []
    const after: HTMLElement[] = []
    for (let el = path.nextElementSibling; el; el = el.nextElementSibling)
      if (el instanceof HTMLElement) after.push(el)
    return [...path.querySelectorAll<HTMLElement>('[data-line]'), ...after]
  }

  const ringOf = () => path?.querySelector<HTMLElement>('[data-ring]') ?? null
  const lineOf = (el: Element | null) => el?.closest<HTMLElement>('[data-line]') ?? null

  const settle: Lines['settle'] = (change) => {
    const box = path ? scrollerOf(path) : null
    const down = box?.scrollTop ?? 0
    const before = new Map(movers().map((el) => [el, [el.offsetTop, el.offsetHeight] as const]))
    const held = ringOf()
    const from = held?.hasAttribute('data-on') ? before.get(lineOf(held) as HTMLElement) : undefined
    change()
    // It stands where it stood: with one list gone and the next not drawn yet, Safari has taken it to its start.
    // What has gone can leave it too short for that. It goes to its end here, or the browser takes it there
    // while things slide, and Safari then ends a scroll that is on its way.
    const stands = box ? Math.min(down, Math.max(0, box.scrollHeight - box.clientHeight)) : 0
    if (box && box.scrollTop !== stands) box.scrollTop = stands
    const back = down - stands
    const slides: Animation[] = []
    if (reducedMotion()) return slides
    /** How far down from its place each still stands, px. */
    const off = new Map<HTMLElement, number>()
    const moved = movers()
    for (const el of moved) off.set(el, (before.get(el)?.[0] ?? el.offsetTop) - el.offsetTop)
    // It went up to its end with all that stands in it, the switch over the questions too. The questions go
    // along with the path they stand in.
    if (box && back > 0)
      for (const el of box.children)
        if (el instanceof HTMLElement) off.set(el, (off.get(el) ?? 0) - back)
    for (const [el, by] of off) {
      if (by === 0 || typeof el.animate !== 'function') continue
      slides.push(
        el.animate(
          [{ transform: `translateY(${String(by)}px)` }, { transform: 'none' }],
          MOVE.slide
        )
      )
    }
    for (const el of moved) {
      const was = before.get(el)
      if (!was || typeof el.animate !== 'function') continue
      // Its piece of the line ends where the next question is on its way.
      const wire = el.querySelector<HTMLElement>(':scope > [data-wire]')
      if (wire && was[1] !== el.offsetHeight && el.offsetHeight > MARK) {
        const part = String((was[1] - MARK) / (el.offsetHeight - MARK))
        wire.animate([{ transform: `scaleY(${part})` }, { transform: 'none' }], MOVE.slide)
      }
    }
    // The ring goes from the question it was at to this one, and its dot once round on the way.
    const now = ringOf()
    if (!now || now === held || typeof now.animate !== 'function') return slides
    const to = before.get(lineOf(now) as HTMLElement)
    if (from && to)
      now.animate(
        [{ transform: `translateY(${String(from[0] - to[0])}px)` }, { transform: 'none' }],
        MOVE.slide
      )
    now.firstElementChild?.animate([{ rotate: '45deg' }, { rotate: '405deg' }], MOVE.turn)
    return slides
  }

  const put = (name: string | undefined, opened: string | undefined) => {
    if (at() === name && open() === opened) return
    const slides = settle(() => {
      batch(() => {
        setAt(name)
        if (name !== undefined) setRing(name)
        setOpen(opened)
      })
    })
    const line = entry(name)
    if (!line) return
    reach(line.el)
    // Safari can stop short of it while things slide: once they stand still it is looked at again.
    if (slides.length === 0) return
    const before = hands
    void Promise.allSettled(slides.map((slide) => slide.finished)).then(() => {
      if (hands === before && at() === name) reach(line.el)
    })
  }

  const after: Lines['after'] = (name) => {
    const list = inOrder()
    const next = list
      .slice(list.findIndex((one) => one.name === name) + 1)
      .find((one) => one.asks())
    return next?.name ?? under?.lines.after(under.of)
  }
  const next: Lines['next'] = (name) => nested.get(name)?.first() ?? after(name)

  const go: Lines['go'] = (name) => {
    stay()
    const line = entry(name)
    if (!line) {
      // One under a question here, or one on the line that all of these stand under.
      const holder = [...nested.values()].find((one) => one.has(name)) ?? under?.lines
      holder?.go(name)
      return
    }
    put(name, line.opens ? name : undefined)
    line.focus(true)
  }
  if (under)
    onCleanup(
      under.lines.nest(under.of, {
        has: (name) => entry(name) !== undefined,
        first: () => inOrder().find((one) => one.asks())?.name,
        go: (name) => {
          go(name)
        },
      })
    )

  const shut: Lines['shut'] = () => {
    stay()
    const name = open()
    const line = entry(name)
    // Questions of its own are there whenever one is at it: they are nothing that was opened.
    if (!line || line.eager) return false
    const inside = line.el.contains(document.activeElement)
    put(name, undefined)
    if (inside) line.focus(false)
    return true
  }

  return {
    of: under?.of,
    at,
    ring,
    open,
    lit: (name) => lit().has(name),
    add: (line) => {
      setEntries((list) => [...list, line])
      return () => {
        setEntries((list) => list.filter((one) => one !== line))
        batch(() => {
          if (at() === line.name) setAt(undefined)
          if (ring() === line.name) setRing(undefined)
          if (open() === line.name) setOpen(undefined)
        })
      }
    },
    next,
    after,
    nest: (name, one) => {
      nested.set(name, one)
      return () => {
        if (nested.get(name) === one) nested.delete(name)
      }
    },
    go,
    begin: (name) => {
      if (name === undefined) {
        const first = inOrder().find((one) => one.asks())
        if (!first) return
        put(first.name, first.opens && first.eager ? first.name : undefined)
        first.focus(false)
        return
      }
      const line = entry(name)
      if (line && typed(line) && isTouchPrimary()) {
        put(name, line.opens ? name : undefined)
        return
      }
      // Its row takes the focus at once, or the dialog looks for a field to give it to (dialogFocus.ts).
      go(name)
      // Its choices are drawn when this round of drawing is over.
      queueMicrotask(() => {
        if (open() === name) entry(name)?.focus(true)
      })
    },
    toggle: (name) => {
      stay()
      if (open() === name) shut()
      else put(name, name)
    },
    arrive: (name) => {
      if (at() === name || ahead === name) return
      stay()
      const line = entry(name)
      if (!line) return
      const opens = line.opens && (line.eager || open() === name || line.wrong())
      put(name, opens ? name : undefined)
    },
    answered: (name) => {
      stay()
      const then = isTouchPrimary() ? entry(next(name)) : undefined
      if (then && typed(then)) {
        ahead = then.name
        then.focus(true)
      }
      land = () => {
        const to = next(name)
        if (to === undefined) shut()
        else go(to)
      }
      wait = setTimeout(land, LANDS_MS)
    },
    shut,
    hold: () => {
      hands += 1
      clearTimeout(wait)
    },
    release: () => {
      if (!land) return
      clearTimeout(wait)
      wait = setTimeout(land, LANDS_MS)
    },
    acted: () => {
      hands += 1
    },
    keep: () => {
      const field = document.activeElement
      const line = lineOf(field)
      if (!(field instanceof HTMLElement) || !line || !path?.contains(line)) return
      reach(line, true)
      // An open list can be higher than what is left.
      reach(field, true)
    },
    settle,
    setPath: (el) => {
      path = el
    },
  }
}
