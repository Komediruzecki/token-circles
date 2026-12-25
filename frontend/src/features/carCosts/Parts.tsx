/**
 * What the car's month is made of: a row for each part, in the two groups that make the figure
 * above. A row opens to what it is made from and to the field that replaces it.
 */
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js'
import { worthAfter } from '../../../../shared/carCosts/model'
import { registeredCar } from '../../../../shared/carCosts/plan'
import {
  chargeSource,
  energyOf,
  REGISTRATION_CHARGES,
  registrationCents,
  typical,
  VALUE_LOST,
  valueLostPercent,
} from '../../../../shared/carCosts/typical'
import { writeNumber } from '../../core/typedNumber'
import { localToday } from '../../utils/period'
import { CAR_COSTS } from './carCosts.messages'
import styles from './CarCosts.module.css'
import {
  partLine,
  partName,
  rateWords,
  typicalPrice,
  unitPrice,
  whole,
  wholeCents,
} from './carWords'
import { CAR_WORDS } from './carWords.messages'
import { FieldRow, Pick, SourceTip, TypedNumber } from './Fields'
import { foundPartLine } from './foundWords'
import { Chevron } from './icons'
import type {
  Car,
  CarFigures,
  CarPart,
  CarPartKey,
  RunningPart,
} from '../../../../shared/carCosts/model'
import type { Source } from '../../../../shared/carCosts/typical'
import type { CarPlanState, Typed } from './carPlanState'
import type { KmWords } from './carWords'
import type { Found } from './foundWords'

/** Parts nobody has a typical figure for wait at the end of the paid ones. */
const byCost = (a: CarPart, b: CarPart) =>
  Number(a.source === 'missing') - Number(b.source === 'missing') || b.cents - a.cents

/** How far ahead a later worth is asked for. */
const USUAL_YEARS = 5

/** How each part is usually paid. */
const USUALLY_PER: Record<RunningPart, 'month' | 'year'> = {
  energy: 'month',
  insurance: 'year',
  registration: 'year',
  service: 'year',
  tyres: 'year',
  parking: 'month',
  tolls: 'month',
}

export interface PartsProps {
  state: CarPlanState
  car: Car
  /** Every part of the year ahead, those that come to nothing included. */
  parts: readonly CarPart[]
  figures: CarFigures
  words: KmWords
  currency: string
  /** What the person's own entries say; null while they are not read. */
  found: Found | null
  onLight: (key: CarPartKey | null) => void
}

export default function Parts(props: PartsProps) {
  const [open, setOpen] = createSignal<CarPartKey | null>(null)
  const plan = () => props.state.plan()
  const power = () => plan().power ?? 'petrol'

  /** The order the rows stand in. It holds while one is open, or the row being typed in moves. */
  const order = createMemo<CarPartKey[]>((before) => {
    const now = [...props.parts].sort(byCost).map((part) => part.key)
    return open() !== null && before.length > 0 ? before : now
  }, [])

  const partOf = (key: CarPartKey) => props.parts.find((part) => part.key === key)
  const shown = (paid: boolean) =>
    order().filter((key) => {
      const part = partOf(key)
      if (!part || part.paid !== paid) return false
      if (key === 'interest') return part.cents > 0
      // A car worth nothing has nothing to lose, and no money in it.
      return paid || props.car.worth > 0
    })

  const press = (key: CarPartKey) => {
    const next = open() === key ? null : key
    setOpen(next)
    props.onLight(next)
  }

  const month = (part: CarPart) => {
    const units = props.figures.month.parts[part.key] ?? 0
    return units === 0 && part.cents > 0
      ? CAR_COSTS.under({ amount: whole(1, props.currency) })
      : whole(units, props.currency)
  }
  const km = (part: CarPart) => {
    const steps = props.figures.km.parts[part.key] ?? 0
    if (part.cents === 0) return ''
    return steps === 0
      ? CAR_COSTS.underAKm({ amount: props.words.short(1) })
      : CAR_WORDS.aKm({ amount: props.words.short(steps) })
  }

  const Row = (row: { key: CarPartKey }) => {
    const part = () => partOf(row.key)!
    const words = () => (
      <>
        <span class={styles.rowName}>
          {partName(row.key, power())}
          <small>
            {foundPartLine(part(), plan(), props.found, props.currency) ??
              partLine(part(), props.car, plan(), props.currency)}
          </small>
        </span>
        <Show
          when={part().source !== 'missing'}
          fallback={<span class={styles.rowAdd}>{CAR_COSTS.add}</span>}
        >
          <span class={styles.rowAmount}>
            {month(part())}
            <small>{km(part())}</small>
          </span>
        </Show>
      </>
    )
    return (
      <li data-part={row.key} data-test-id={`car-part-${row.key}`}>
        <Show when={row.key !== 'interest'} fallback={<div class={styles.row}>{words()}</div>}>
          <button
            type="button"
            class={styles.row}
            aria-expanded={open() === row.key}
            data-read-only-ok=""
            onClick={() => {
              press(row.key)
            }}
          >
            {words()}
            <Chevron />
          </button>
        </Show>
        <Show when={open() === row.key}>
          <div class={styles.editor} data-test-id={`car-edit-${row.key}`}>
            <Switch fallback={<CostEditor {...props} part={row.key as RunningPart} />}>
              <Match when={row.key === 'value'}>
                <ValueEditor {...props} />
              </Match>
              <Match when={row.key === 'tied'}>
                <DepositEditor {...props} />
              </Match>
            </Switch>
          </div>
        </Show>
      </li>
    )
  }

  const Group = (group: { paid: boolean; name: string }) => (
    <Show when={shown(group.paid).length > 0}>
      <div class={styles.group}>
        <i class={group.paid ? styles.markPaid : styles.markLost} />
        <h3>{group.name}</h3>
        <b data-test-id={group.paid ? 'car-paid' : 'car-lost'}>
          {whole(group.paid ? props.figures.month.paid : props.figures.month.lost, props.currency)}
        </b>
      </div>
      <ul class={styles.rows}>
        <For each={shown(group.paid)}>{(key) => <Row key={key} />}</For>
      </ul>
    </Show>
  )

  return (
    <section class={`${styles.section} ${styles.parts}`} data-test-id="car-parts">
      <div class={styles.head}>
        <h2>{CAR_COSTS.parts}</h2>
        <span class={styles.headEnd}>{CAR_COSTS.perMonth}</span>
      </div>
      <Group paid name={CAR_COSTS.paid} />
      <Group paid={false} name={CAR_COSTS.lostUnpaid} />
    </section>
  )
}

/** The typical figure behind a part, in words, with its i. */
function Typical(props: { children: string; about: string; source: Source }) {
  return (
    <p class={styles.typical}>
      {props.children}
      <SourceTip label={props.about} source={props.source} />
    </p>
  )
}

function CostEditor(props: PartsProps & { part: RunningPart }) {
  const field = () => `costs.${props.part}`
  const cost = () => props.state.draft().costs[props.part]
  const [picked, setPicked] = createSignal<'month' | 'year' | null>(null)
  /** Month or year. An emptied field keeps the one it had while the row is open. */
  const per = createMemo<'month' | 'year'>(
    (before) => cost()?.per ?? picked() ?? before,
    USUALLY_PER[props.part]
  )
  const plan = () => props.state.plan()
  const power = () => plan().power ?? 'petrol'
  const name = () => partName(props.part, power())
  /** What the person ticked for this part, which a typed figure stands in front of. */
  const own = () => props.found?.costs.running[props.part]
  /** What the row goes back to without the typed figure. */
  const back = () => {
    if (own()) return own()!.source === 'bill' ? CAR_COSTS.useBill : CAR_COSTS.useEntries
    return props.part === 'parking' || props.part === 'tolls'
      ? CAR_COSTS.leaveOut
      : CAR_COSTS.useTypical
  }
  /** What the field stands for while it is empty: the figure counted now, a month or a year of it. */
  const usual = () => {
    const part = props.parts.find((one) => one.key === props.part)
    if (!part || part.source === 'missing') return CAR_WORDS.notTyped
    return wholeCents(per() === 'month' ? part.cents / 12 : part.cents, props.currency)
  }

  const typicalEnergyPrice = () => {
    const price = unitPrice(typicalPrice(power(), props.currency), props.currency)
    return power() === 'electric' ? CAR_COSTS.priceKwh({ price }) : CAR_COSTS.priceLitre({ price })
  }
  const typicalUse = () => {
    const n = writeNumber(energyOf(power()).use.value, 1)
    return power() === 'electric' ? CAR_COSTS.useKwh({ n }) : CAR_COSTS.useLitres({ n })
  }
  /** A typical figure in Croatia, in cents a km. */
  const croatianCents = (id: 'service' | 'tyres') =>
    CAR_COSTS.croatiaKm({ amount: CAR_WORDS.cents(Math.round(typical(id).value * 100)) })

  return (
    <>
      <FieldRow
        label={CAR_COSTS.yourFigure(per())}
        about={name()}
        error={props.state.error(`${field()}.amount`)}
      >
        {(control) => (
          <TypedNumber
            control={control}
            value={cost()?.amount ?? null}
            decimals={2}
            write={(amount) => writeMoney(amount, props.currency)}
            placeholder={usual()}
            testId={`car-cost-${props.part}`}
            onChange={(amount) => {
              props.state.setCost(props.part, amount === null ? null : { amount, per: per() })
            }}
            onLeave={() => {
              props.state.leave(field())
            }}
          />
        )}
      </FieldRow>
      <FieldRow label={CAR_COSTS.paid} about={name()}>
        {(control) => (
          <Pick
            control={control}
            value={per()}
            options={[
              { value: 'month', label: CAR_COSTS.each('month') },
              { value: 'year', label: CAR_COSTS.each('year') },
            ]}
            testId={`car-per-${props.part}`}
            onChange={(value) => {
              const next = value === 'year' ? 'year' : 'month'
              setPicked(next)
              const typed = cost()
              if (typed) props.state.setCost(props.part, { amount: typed.amount, per: next })
              props.state.saveNow()
            }}
          />
        )}
      </FieldRow>
      <Switch>
        <Match when={props.part === 'registration'}>
          <Registration {...props} />
        </Match>
        <Match when={props.part === 'energy'}>
          <Typical about={CAR_COSTS.about('price')} source={energyOf(power()).price}>
            {typicalEnergyPrice()}
          </Typical>
          <Typical about={CAR_COSTS.about('use')} source={energyOf(power()).use}>
            {typicalUse()}
          </Typical>
        </Match>
        <Match when={props.part === 'insurance'}>
          <Typical about={CAR_COSTS.about('insurance')} source={typical('compulsoryInsurance')}>
            {CAR_COSTS.croatiaInsurance({
              amount: whole(typical('compulsoryInsurance').value, 'EUR'),
            })}
          </Typical>
        </Match>
        <Match when={props.part === 'service'}>
          <Typical about={CAR_COSTS.about('service')} source={typical('service')}>
            {croatianCents('service')}
          </Typical>
        </Match>
        <Match when={props.part === 'tyres'}>
          <Typical about={CAR_COSTS.about('tyres')} source={typical('tyres')}>
            {croatianCents('tyres')}
          </Typical>
        </Match>
      </Switch>
      <Show when={cost()}>
        <button
          type="button"
          class={styles.link}
          data-read-only-ok=""
          data-test-id={`car-clear-${props.part}`}
          onClick={() => {
            props.state.setCost(props.part, null)
            props.state.saveNow()
          }}
        >
          {back()}
        </button>
      </Show>
      <Show when={props.found && own()}>
        <button
          type="button"
          class={styles.link}
          data-read-only-ok=""
          data-test-id={`car-choose-${props.part}`}
          onClick={() => props.found?.openList()}
        >
          {CAR_COSTS.chooseCounts}
        </button>
      </Show>
    </>
  )
}

const writeMoney = (amount: number, currency: string) =>
  Number.isInteger(amount) ? whole(amount, currency) : unitPrice(amount, currency)

/** The four charges of a registration, each with the decree its rate is in. */
function Registration(props: PartsProps) {
  const charges = createMemo(() =>
    registrationCents(registeredCar(props.state.plan(), localToday()))
  )
  return (
    <dl class={styles.charges} aria-label={CAR_COSTS.registration}>
      <For each={REGISTRATION_CHARGES}>
        {(charge) => (
          <div>
            <dt>
              {CAR_COSTS.charge(charge)}
              <SourceTip label={CAR_COSTS.about(charge)} source={chargeSource(charge)} />
            </dt>
            <dd>{unitPrice(charges()[charge] / 100, 'EUR')}</dd>
          </div>
        )}
      </For>
    </dl>
  )
}

/** What the car will be worth in some years: one steady rate a year up to then. */
function ValueEditor(props: PartsProps) {
  const later = () => props.state.draft().later
  const set = (next: { worth: Typed; years: Typed }) => {
    if (next.worth === null && next.years === null) {
      props.state.set('later', null)
      return
    }
    // The rate runs from today's worth, so the figure it starts from is the person's too now.
    if (props.state.draft().worth === null) props.state.setWorth(props.car.worth / 100)
    props.state.set('later', next)
  }
  return (
    <>
      <FieldRow
        label={CAR_COSTS.willBeWorth}
        error={props.state.error('later.worth') ?? props.state.error('worth')}
      >
        {(control) => (
          <TypedNumber
            control={control}
            value={later()?.worth ?? null}
            decimals={2}
            write={(amount) => writeMoney(amount, props.currency)}
            placeholder={wholeCents(worthAfter(props.car, USUAL_YEARS), props.currency)}
            testId="car-later-worth"
            onChange={(worth) => {
              set({ worth, years: later()?.years ?? (worth === null ? null : USUAL_YEARS) })
            }}
            onLeave={() => {
              props.state.leave('later.worth')
            }}
          />
        )}
      </FieldRow>
      <FieldRow label={CAR_COSTS.within} error={props.state.error('later.years')}>
        {(control) => (
          <TypedNumber
            control={control}
            value={later()?.years ?? null}
            decimals={0}
            write={(years) => CAR_WORDS.years(years, { n: writeNumber(years) })}
            placeholder={CAR_WORDS.years(USUAL_YEARS)}
            testId="car-later-years"
            onChange={(years) => {
              set({ worth: later()?.worth ?? null, years })
            }}
            onLeave={() => {
              props.state.leave('later')
            }}
          />
        )}
      </FieldRow>
      <Typical about={CAR_COSTS.about('value')} source={VALUE_LOST}>
        {CAR_COSTS.typicalAge({ rate: rateWords(valueLostPercent(props.car.age)) })}
      </Typical>
      <Show when={later()}>
        <button
          type="button"
          class={styles.link}
          data-read-only-ok=""
          onClick={() => {
            props.state.set('later', null)
            props.state.saveNow()
          }}
        >
          {CAR_COSTS.useTypical}
        </button>
      </Show>
    </>
  )
}

/** What the money in the car would earn in a term deposit. */
function DepositEditor(props: PartsProps) {
  const usual = typical('depositRate')
  return (
    <>
      <FieldRow label={CAR_COSTS.depositPays} error={props.state.error('depositRate')}>
        {(control) => (
          <TypedNumber
            control={control}
            value={props.state.draft().depositRate}
            decimals={2}
            kind="quantity"
            write={(rate) => CAR_WORDS.aYear({ amount: rateWords(rate) })}
            placeholder={CAR_WORDS.aYear({ amount: rateWords(usual.value) })}
            testId="car-deposit"
            onChange={(rate) => {
              props.state.set('depositRate', rate)
            }}
            onLeave={() => {
              props.state.leave('depositRate')
            }}
          />
        )}
      </FieldRow>
      <Typical about={CAR_COSTS.about('deposit')} source={usual}>
        {CAR_COSTS.croatiaYear({ amount: rateWords(usual.value) })}
      </Typical>
    </>
  )
}
