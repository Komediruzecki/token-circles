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
import styles from './CarCosts.module.css'
import {
  energyUnitLong,
  partLine,
  partName,
  sourceLink,
  sourceWords,
  typicalPrice,
  unitPrice,
  whole,
  wholeCents,
} from './carWords'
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
import type { RegistrationCharge, Source } from '../../../../shared/carCosts/typical'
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

const CHARGE_NAMES: Record<RegistrationCharge, string> = {
  station: 'Inspection and papers',
  roadFee: 'Road fee',
  environment: 'Environment charge',
  vehicleTax: 'Vehicle tax',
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
      ? `under ${whole(1, props.currency)}`
      : whole(units, props.currency)
  }
  const km = (part: CarPart) => {
    const steps = props.figures.km.parts[part.key] ?? 0
    if (part.cents === 0) return ''
    return `${steps === 0 ? `under ${props.words.short(1)}` : props.words.short(steps)} a km`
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
        <Show when={part().source !== 'missing'} fallback={<span class={styles.rowAdd}>Add</span>}>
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
        <h2>What it is made of</h2>
        <span class={styles.headEnd}>a month</span>
      </div>
      <Group paid name="Paid" />
      <Group paid={false} name="Lost without a payment" />
    </section>
  )
}

/** The typical figure behind a part, in words, with its i. */
function Typical(props: { children: string; name: string; source: Source }) {
  return (
    <p class={styles.typical}>
      {props.children}
      <SourceTip
        name={props.name}
        text={sourceWords(props.source)}
        link={sourceLink(props.source)}
      />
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
    if (own()) return own()!.source === 'bill' ? 'Use your bill' : 'Use your entries'
    return props.part === 'parking' || props.part === 'tolls'
      ? 'Leave it out'
      : 'Use the typical figure'
  }
  /** What the field stands for while it is empty: the figure counted now, a month or a year of it. */
  const usual = () => {
    const part = props.parts.find((one) => one.key === props.part)
    if (!part || part.source === 'missing') return 'Not typed'
    return wholeCents(per() === 'month' ? part.cents / 12 : part.cents, props.currency)
  }

  return (
    <>
      <FieldRow
        label={`Your figure, a ${per()}`}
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
      <FieldRow label="Paid" about={name()}>
        {(control) => (
          <Pick
            control={control}
            value={per()}
            options={[
              { value: 'month', label: 'each month' },
              { value: 'year', label: 'each year' },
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
          <Typical name="the price" source={energyOf(power()).price}>
            {`Typical price ${unitPrice(typicalPrice(power(), props.currency), props.currency)} a ${energyUnitLong(power())}`}
          </Typical>
          <Typical name="the use" source={energyOf(power()).use}>
            {`Typical use ${writeNumber(energyOf(power()).use.value, 1)} ${power() === 'electric' ? 'kWh' : 'litres'} for 100 km`}
          </Typical>
        </Match>
        <Match when={props.part === 'insurance'}>
          <Typical name="insurance" source={typical('compulsoryInsurance')}>
            {`Typical in Croatia: €${typical('compulsoryInsurance').value} a year, compulsory only`}
          </Typical>
        </Match>
        <Match when={props.part === 'service'}>
          <Typical name="service" source={typical('service')}>
            {`Typical in Croatia: ${typical('service').value * 100} cents a km`}
          </Typical>
        </Match>
        <Match when={props.part === 'tyres'}>
          <Typical name="tyres" source={typical('tyres')}>
            {`Typical in Croatia: ${typical('tyres').value * 100} cent a km`}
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
          Choose what counts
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
    <dl class={styles.charges} aria-label="Registration in Croatia, a year">
      <For each={REGISTRATION_CHARGES}>
        {(charge) => (
          <div>
            <dt>
              {CHARGE_NAMES[charge]}
              <SourceTip
                name={CHARGE_NAMES[charge]}
                text={sourceWords(chargeSource(charge))}
                link={sourceLink(chargeSource(charge))}
              />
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
        label="It will be worth"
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
      <FieldRow label="In" error={props.state.error('later.years')}>
        {(control) => (
          <TypedNumber
            control={control}
            value={later()?.years ?? null}
            decimals={0}
            write={(years) => `${writeNumber(years)} ${years === 1 ? 'year' : 'years'}`}
            placeholder={`${USUAL_YEARS} years`}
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
      <Typical name="the value lost" source={VALUE_LOST}>
        {`Typical at this age: ${valueLostPercent(props.car.age)}% a year`}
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
          Use the typical figure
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
      <FieldRow label="A term deposit pays" error={props.state.error('depositRate')}>
        {(control) => (
          <TypedNumber
            control={control}
            value={props.state.draft().depositRate}
            decimals={2}
            kind="quantity"
            write={(rate) => `${writeNumber(rate, 2)}% a year`}
            placeholder={`${writeNumber(usual.value, 2)}% a year`}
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
      <Typical name="term deposits" source={usual}>
        {`Typical in Croatia: ${writeNumber(usual.value, 2)}% a year`}
      </Typical>
    </>
  )
}
