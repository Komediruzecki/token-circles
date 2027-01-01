/**
 * "One month", what a first visit opens on: an example month to turn day by day, a screen for each
 * thing the app answers on the way, and at its end a month of one's own. Turning the ring, the
 * button, the arrow keys and a swipe all go one step; Back and the back gesture undo one; "Not now"
 * leaves from anywhere for the Dashboard.
 *
 * It stands outside the app's shell, which is inert meanwhile (App.tsx), and touches no profile
 * until someone asks for their own (doors.ts). Everything it shows is the same made-up month for
 * everyone (month.ts).
 */
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js'
import { iconSvgByKey } from '../../components/CategoryIcon'
import { LogoMark } from '../../components/Logo'
import { getProfiles } from '../../core/appStore'
import { isExampleProfileName } from '../../core/demoMode'
import {
  closeFirstMonth,
  firstMonthCameByItself,
  keepFirstMonthStep,
  keptFirstMonthStep,
} from '../../core/firstMonth'
import { createHistoryStep } from '../../core/historyStep'
import { MOVE, reducedMotion } from '../../core/motion'
import { getBasic, signIn, startOwnProfile } from './doors'
import { FIRST_MONTH as M } from './firstMonth.messages'
import styles from './FirstMonth.module.css'
import { dayName, exact, percent, whole } from './format'
import {
  BILLS,
  BILLS_A_MONTH,
  BILLS_A_YEAR,
  CAR_PRICE,
  carCost,
  carShare,
  DAYS,
  leftADay,
  leftOn,
  paidOn,
  PAY,
} from './month'
import {
  Bills,
  Budgets,
  CarQuestion,
  KeptMonths,
  MailAndBill,
  PayAndRent,
  Statement,
} from './MonthPanels'
import MonthRing, { BOX, DAYS_RADIUS, placeOf } from './MonthRing'
import Offer, { OfferFoot } from './Offer'
import {
  dayAt,
  daysBetween,
  held,
  LAST_STOP,
  nearestStop,
  OFFER,
  settled,
  STEPS,
  stopAt,
  turnTime,
} from './turn'
import type { FirstMonthProps } from '../../core/firstMonth'
import type { Choice } from './Offer'
import type { StepId } from './turn'

/** The words of each step: what it is about, its title, and the button that leads to it. */
const WORDS: Readonly<
  Record<StepId, { kind?: () => string; title: () => string; next?: () => string }>
> = {
  start: { kind: () => M.startKind, title: () => M.startTitle },
  statements: {
    kind: () => M.statementsKind,
    title: () => M.statementsTitle,
    next: () => M.statementsNext,
  },
  bills: { kind: () => M.billsKind, title: () => M.billsTitle, next: () => M.billsNext },
  mail: { kind: () => M.mailKind, title: () => M.mailTitle, next: () => M.mailNext },
  left: { kind: () => M.leftKind, title: () => M.leftTitle, next: () => M.leftNext },
  car: { kind: () => M.carKind, title: () => M.carTitle, next: () => M.carNext },
  kept: { kind: () => M.keptKind, title: () => M.keptTitle, next: () => M.keptNext },
  offer: { title: () => M.offerTitle, next: () => M.offerNext },
}

/** Starts slowly, and comes to rest slowly. */
const eased = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

/** The dot rocks twice where the month opens, and then leaves it to the arrows beside it. */
const ROCKS = { after: 1300, for: 1500, every: 4100, times: 2, days: 2.2 }

/** A finger that went further than this, in px, is no tap. */
const TAP = 9
const SWIPE = 44

export default function FirstMonth(props: FirstMonthProps) {
  const first = Math.min(OFFER, Math.max(0, keptFirstMonthStep() ?? 0))
  const [step, setStep] = createSignal(first)
  const [day, setDay] = createSignal<number>(STEPS[first]!.day)
  const [turning, setTurning] = createSignal(false)
  const [rock, setRock] = createSignal(0)
  const [picked, setPicked] = createSignal<number | null>(null)
  const [carPrice, setCarPrice] = createSignal<number>(CAR_PRICE.start)
  const [choice, setChoice] = createSignal<Choice>({ plan: 'free', interval: 'monthly' })
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const [scrolled, setScrolled] = createSignal(false)
  const titleId = createUniqueId()

  let screen!: HTMLDivElement
  let title!: HTMLHeadingElement
  let ringBox!: HTMLDivElement
  let nextButton: HTMLButtonElement | undefined

  const id = (): StepId => STEPS[step()]!.id
  const atOffer = () => step() === OFFER

  // ---- going from step to step ----

  let frame = 0
  let rocking = 0
  const stopRocking = () => {
    cancelAnimationFrame(rocking)
    setRock(0)
  }

  /** Where the ring is turning to, while nobody holds it. */
  let heading: number | null = null

  const arrive = (to: number) => {
    heading = null
    const before = ringBox.getBoundingClientRect()
    const resized = (to === OFFER) !== atOffer()
    batch(() => {
      setDay(STEPS[to]!.day)
      setTurning(false)
      setPicked(null)
      setStep(to)
    })
    if (resized) {
      screen.scrollTo?.(0, 0)
      moveRingFrom(before)
    }
  }

  /** The ring goes to its new place from where it was, and takes its new size on the way. */
  const moveRingFrom = (before: DOMRect) => {
    const after = ringBox.getBoundingClientRect()
    if (reducedMotion() || before.width === 0 || after.width === 0 || !ringBox.animate) return
    const x = before.left + before.width / 2 - (after.left + after.width / 2)
    const y = before.top + before.height / 2 - (after.top + after.height / 2)
    ringBox.animate(
      [{ transform: `translate(${x}px, ${y}px) scale(${before.width / after.width})` }, {}],
      MOVE.turn
    )
  }

  const goTo = (to: number) => {
    const target = Math.min(OFFER, Math.max(0, to))
    const from = day()
    const end = STEPS[target]!.day
    const time = reducedMotion() ? 0 : turnTime(from, end)
    cancelAnimationFrame(frame)
    stopRocking()
    if (time === 0) {
      arrive(target)
      return
    }
    heading = target
    setTurning(true)
    let start: number | undefined
    const turn = (now: number) => {
      start ??= now
      const along = Math.min(1, (now - start) / time)
      if (along === 1) {
        arrive(target)
        return
      }
      setDay(from + (end - from) * eased(along))
      frame = requestAnimationFrame(turn)
    }
    frame = requestAnimationFrame(turn)
  }
  /** One step from where it is, or from where it is turning to when that is the other way. */
  const go = (by: 1 | -1) => {
    const to = heading ?? step()
    if (Math.sign(to - step()) !== by) goTo(to + by)
  }
  const next = () => {
    go(1)
  }
  const back = () => {
    go(-1)
  }

  onMount(() => {
    title.focus({ preventScroll: true })
    if (reducedMotion() || step() > 0) return
    let opened: number | undefined
    const tick = (now: number) => {
      opened ??= now
      const since = now - opened - ROCKS.after
      if (since > ROCKS.every * ROCKS.times) {
        setRock(0)
        return
      }
      const along = (since % ROCKS.every) / ROCKS.for
      setRock(since > 0 && along < 1 ? Math.sin(along * Math.PI) * ROCKS.days * (1 - along / 4) : 0)
      rocking = requestAnimationFrame(tick)
    }
    rocking = requestAnimationFrame(tick)
  })
  onCleanup(() => {
    cancelAnimationFrame(frame)
    cancelAnimationFrame(rocking)
  })

  // Focus stays on the button that was pressed. Where that button has gone with its step, it goes on
  // to the next one, and on the offer to the title, above what there is to choose.
  createEffect(
    on(
      step,
      () => {
        const focused = document.activeElement
        const stays = focused !== null && focused !== document.body && focused.isConnected
        if (!stays) (atOffer() ? title : nextButton)?.focus({ preventScroll: true })
      },
      { defer: true }
    )
  )

  const notNow = () => {
    closeFirstMonth()
  }
  createEffect(() => {
    keepFirstMonthStep(step())
  })
  // Whoever has a profile of their own asked for the month, or doesn't see it.
  createEffect(() => {
    if (!firstMonthCameByItself() || busy()) return
    if (getProfiles().some(({ name }) => !isExampleProfileName(name))) closeFirstMonth()
  })
  // The back gesture goes one step back. From the first it leaves the month for the app under it, or
  // the page where the month came by itself.
  createHistoryStep({ active: () => !firstMonthCameByItself(), back: notNow })
  STEPS.forEach((_, index) => {
    if (index === 0) return

    createHistoryStep({
      active: () => step() >= index,
      back: () => {
        goTo(index - 1)
      },
    })
  })

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.key === 'Escape') {
      e.preventDefault()
      notNow()
      return
    }
    if (e.target instanceof HTMLInputElement) return
    const onRing = e.target === ringBox
    if (e.key === 'ArrowRight' || (onRing && e.key === 'ArrowUp')) next()
    else if (e.key === 'ArrowLeft' || (onRing && e.key === 'ArrowDown')) back()
    else if (onRing && e.key === 'Home') goTo(0)
    else if (onRing && e.key === 'End') goTo(LAST_STOP)
    else return
    e.preventDefault()
  }

  // ---- a finger on the ring, or across the page ----

  interface Touch {
    x: number
    y: number
    /** Where round the ring it went down, or null beside the ring. */
    angle: number | null
    /** What it turned out to be, once it has moved. */
    kind: 'turn' | 'page' | null
    /** The turn: the last angle, the day it would be on with nothing to hold it, and where it began. */
    last: number
    raw: number
    from: number
    began: number
  }
  let touch: Touch | null = null

  const placeOnRing = (e: PointerEvent) => {
    const box = ringBox.getBoundingClientRect()
    const x = e.clientX - (box.left + box.width / 2)
    const y = e.clientY - (box.top + box.height / 2)
    return { x, y, angle: Math.atan2(y, x), far: Math.hypot(x, y), width: box.width }
  }
  const release = () => {
    touch = null
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return
    if ((e.target as Element).closest('button, input, label, a')) return
    const { angle, far, width } = placeOnRing(e)
    const radius = (width / BOX) * DAYS_RADIUS
    // The small ring beside the offer is a picture; a large one turns back into the month.
    const turns = width > 200 && far <= radius + 34 && far >= radius * 0.45
    // Away from the ring a mouse marks text, and only a finger turns the page.
    if (!turns && e.pointerType === 'mouse') return
    touch = {
      x: e.clientX,
      y: e.clientY,
      angle: turns ? angle : null,
      kind: null,
      last: angle,
      raw: day(),
      from: Math.min(nearestStop(day()), LAST_STOP),
      began: day(),
    }
    if (turns) screen.setPointerCapture?.(e.pointerId)
  }

  let dragFrame = 0
  const follow = () => {
    dragFrame = 0
    if (touch?.kind !== 'turn') return
    const to = held(touch.raw, touch.from)
    const now = day() + (to - day()) * (reducedMotion() ? 1 : 0.34)
    batch(() => {
      setDay(now)
      const shown = stopAt(now)
      if (shown !== step()) {
        setPicked(null)
        setStep(shown)
      }
    })
    if (Math.abs(to - now) > 0.01) dragFrame = requestAnimationFrame(follow)
  }
  onCleanup(() => {
    cancelAnimationFrame(dragFrame)
  })

  const onPointerMove = (e: PointerEvent) => {
    if (!touch || !e.isPrimary) return
    if (touch.kind === null) {
      const dx = e.clientX - touch.x
      const dy = e.clientY - touch.y
      if (Math.hypot(dx, dy) < TAP) return
      // Along the ring turns it, across it turns the page.
      const { angle } = touch
      const along =
        angle !== null &&
        Math.abs(dy * Math.cos(angle) - dx * Math.sin(angle)) >=
          0.8 * Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle))
      touch.kind = along ? 'turn' : 'page'
      if (along) {
        heading = null
        cancelAnimationFrame(frame)
        stopRocking()
        setTurning(true)
      }
    }
    if (touch.kind !== 'turn') return
    const { angle } = placeOnRing(e)
    touch.raw = Math.min(DAYS + 1, Math.max(1, touch.raw + daysBetween(touch.last, angle)))
    touch.last = angle
    dragFrame ||= requestAnimationFrame(follow)
  }

  /** The bill under a tap on the ring, while they are open. */
  const billAt = (e: PointerEvent): number | null => {
    if (id() !== 'bills') return null
    const { x, y, width } = placeOnRing(e)
    let nearest: number | null = null
    let least = 26
    BILLS.forEach((bill, index) => {
      const place = placeOf(bill.day)
      const far = Math.hypot(place.x * width - x, place.y * width - y)
      if (far < least) {
        least = far
        nearest = index
      }
    })
    return nearest
  }

  const onPointerUp = (e: PointerEvent) => {
    const ended = touch
    if (!ended || !e.isPrimary) return
    release()
    if (ended.kind === 'turn') {
      goTo(settled(day(), ended.raw - ended.began, ended.from))
      return
    }
    if (ended.kind === 'page') {
      const dx = e.clientX - ended.x
      if (Math.abs(dx) < SWIPE || Math.abs(dx) < 1.3 * Math.abs(e.clientY - ended.y)) return
      if (dx < 0) next()
      else back()
      return
    }
    const bill = billAt(e)
    if (bill !== null) {
      pick(bill)
      return
    }
    if (ended.angle === null) return
    const tapped = dayAt(ended.angle)
    if (Math.abs(tapped - day()) > 1.5) goTo(Math.min(nearestStop(tapped), LAST_STOP))
  }
  const onPointerCancel = () => {
    const ended = touch
    release()
    if (ended?.kind === 'turn') goTo(Math.min(nearestStop(day()), LAST_STOP))
  }

  const pick = (bill: number) => {
    setPicked(picked() === bill ? null : bill)
  }

  // ---- what the ring says ----

  const monthly = () => carCost(carPrice())
  const nowDay = () => Math.round(day())
  const middle = createMemo((): { amount: string; what: string; more: string } => {
    const on = nowDay()
    const left = {
      amount: whole(leftOn(on)),
      what: M.leftOf({ amount: whole(PAY) }),
      more: M.dayOf({ day: on, days: DAYS }),
    }
    if (turning()) {
      const paid = paidOn(on) ?? paidOn(on - 1)
      return paid
        ? {
            ...left,
            more: M.payment({ name: M.paidFor(paid.name), amount: exact(-paid.cents) }),
          }
        : left
    }
    switch (id()) {
      case 'start':
        return { amount: whole(PAY), what: M.cameIn, more: M.drag }
      case 'bills': {
        const bill = picked() === null ? undefined : BILLS[picked()!]
        return bill
          ? {
              amount: whole(bill.cents),
              what: M.paidFor(bill.name),
              more: M.onDate({ date: dayName(bill.day) }),
            }
          : {
              amount: whole(BILLS_A_MONTH),
              what: M.everyMonth,
              more: M.aYear({ amount: whole(BILLS_A_YEAR) }),
            }
      }
      case 'left':
        return {
          ...left,
          what: M.leftForDays(DAYS - on),
          more: M.aDay({ amount: whole(leftADay(on)) }),
        }
      case 'car':
        return {
          amount: whole(monthly()),
          what: M.monthForCar,
          more: M.ofPay({ share: percent(carShare(monthly()).percent, 1) }),
        }
      case 'kept':
      case 'offer':
        return { amount: whole(leftOn(DAYS)), what: M.kept, more: M.inJanuary }
      default:
        return left
    }
  })

  const date = () => dayName(STEPS[step()]!.day)
  const words = () => WORDS[id()]
  const following = () => STEPS[step() + 1]?.id
  const said = () => {
    const { kind, title } = words()
    return kind
      ? M.stepSaid({ date: date(), kind: kind(), title: title() })
      : M.offerSaid({ date: date(), title: title() })
  }

  // ---- the doors ----

  const start = async () => {
    if (busy()) return
    setFailed(false)
    setBusy(true)
    try {
      await startOwnProfile(props.selectProfiles)
      closeFirstMonth()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      ref={screen}
      class={styles.screen}
      role="dialog"
      aria-modal="true"
      aria-label={M.screen}
      data-step={id()}
      data-scrolled={scrolled() ? '' : undefined}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onScroll={() => setScrolled(screen.scrollTop > 4)}
      data-test-id="first-month"
    >
      <div class={styles.stage} classList={{ [styles.offer]: atOffer() }}>
        <header class={styles.top}>
          <Show
            when={atOffer()}
            fallback={
              <span class={styles.brand}>
                <LogoMark size={32} />
                <b>Token Circles</b>
              </span>
            }
          >
            <button
              type="button"
              class={styles.leave}
              onClick={back}
              data-test-id="first-month-back"
            >
              {iconSvgByKey('arrow-left', 20)}
              {M.back}
            </button>
          </Show>
          <button
            type="button"
            class={styles.leave}
            onClick={notNow}
            data-test-id="first-month-not-now"
          >
            {M.notNow}
          </button>
        </header>

        <div class={styles.head}>
          <Show when={words().kind}>
            {(kind) => (
              <p class={styles.kind}>
                <Show when={step() > 0}>
                  <span>{date()}</span>
                </Show>
                <span>{kind()()}</span>
                <b data-paid={id() === 'mail' ? '' : undefined}>
                  {id() === 'mail' ? M.paid : M.free}
                </b>
              </p>
            )}
          </Show>
          <h1 ref={title} id={titleId} tabindex="-1" data-test-id="first-month-title">
            <Show when={id()} keyed>
              {(shown) => <span class={styles.arriving}>{WORDS[shown].title()}</span>}
            </Show>
          </h1>
        </div>

        <div class={styles.place}>
          <div
            ref={ringBox}
            class={styles.ring}
            role={atOffer() ? 'img' : 'slider'}
            tabindex={atOffer() ? undefined : 0}
            aria-label={atOffer() ? M.ringSaidLast(middle()) : M.ring}
            aria-valuemin={atOffer() ? undefined : 1}
            aria-valuemax={atOffer() ? undefined : DAYS}
            aria-valuenow={atOffer() ? undefined : nowDay()}
            aria-valuetext={
              atOffer() ? undefined : M.ringSaid({ date: dayName(nowDay()), ...middle() })
            }
            data-test-id="first-month-ring"
          >
            <MonthRing
              day={day() + rock()}
              carShare={id() === 'car' && !turning() ? monthly() / PAY : 0}
              kept={step() >= LAST_STOP}
              bills={id() === 'bills' && !turning()}
              picked={picked()}
              hint={step() === 0 && !turning()}
            />
            <div class={styles.middle} aria-hidden="true" data-test-id="first-month-middle">
              <b>{middle().amount}</b>
              <span>{middle().what}</span>
              <small>{middle().more}</small>
            </div>
          </div>
        </div>

        <div class={styles.panel}>
          <Switch>
            <Match when={id() === 'start'}>
              <PayAndRent />
            </Match>
            <Match when={id() === 'statements'}>
              <Statement />
            </Match>
            <Match when={id() === 'bills'}>
              <Bills picked={picked()} onPick={pick} />
            </Match>
            <Match when={id() === 'mail'}>
              <MailAndBill />
            </Match>
            <Match when={id() === 'left'}>
              <Budgets day={STEPS[step()]!.day} />
            </Match>
            <Match when={id() === 'car'}>
              <CarQuestion price={carPrice()} onPrice={setCarPrice} />
            </Match>
            <Match when={id() === 'kept'}>
              <KeptMonths />
            </Match>
            <Match when={atOffer()}>
              <Offer choice={choice()} onChoose={setChoice} />
            </Match>
          </Switch>
        </div>

        <footer class={styles.foot}>
          <Show
            when={!atOffer()}
            fallback={
              <OfferFoot
                choice={choice()}
                busy={busy()}
                failed={failed()}
                onStart={() => void start()}
                onBasic={getBasic}
              />
            }
          >
            <Show when={step() > 0}>
              <button
                type="button"
                class={styles.back}
                aria-label={M.back}
                onClick={back}
                data-test-id="first-month-back"
              >
                {iconSvgByKey('arrow-left', 22)}
              </button>
            </Show>
            <button
              ref={nextButton}
              type="button"
              class={`tc-primary ${styles.next}`}
              onClick={next}
              data-test-id="first-month-next"
            >
              {following() && WORDS[following()!].next?.()}
              {iconSvgByKey('arrow-right', 20)}
            </button>
            <Show when={step() === 0}>
              <p class={styles.account}>
                <span>{M.haveAccount}</span>{' '}
                <button type="button" onClick={signIn} data-test-id="first-month-sign-in">
                  {M.signIn}
                </button>
              </p>
            </Show>
          </Show>
        </footer>
      </div>

      {/* A step reached with the same button says where it got to. */}
      <p class={styles.said} aria-live="polite">
        <Show when={step() > 0}>{said()}</Show>
      </p>
    </div>
  )
}
