/**
 * What Advanced adds under Simple's questions: four rows, each closed and showing what it counts
 * with. A contract for work has only the first; the others belong to a salary.
 */
import { For, onMount, Show } from 'solid-js'
import { monthlyAllowance } from '../../../../shared/pay/engine'
import { HR_UNTAXED_EXTRAS } from '../../../../shared/pay/hr'
import InfoTip from '../../components/InfoTip'
import Toggle from '../../components/Toggle'
import { AmountField, Chevron, Pick, Stepper } from './controls'
import styles from './GrossNet.module.css'
import { extraLimit, extrasCounted, MAX_DEPENDANTS } from './payAdvanced'
import { euro, roundEuro } from './payForm'
import { EXTRA_NAMES, TERMS } from './payTerms'
import { AGE_TIP, dependantTip, FIRST_JOB_TIP, RETURNED_TIP } from './payWords'
import type { JSX } from 'solid-js'
import type { AdvancedSettings } from './payAdvanced'
import type { PayAnswer, PaySettings } from './payForm'
import type { AdvancedGroup } from './payTotals'

interface Props {
  settings: PaySettings
  answer: PayAnswer
  /** The row to open and stand on, for somebody who came from Simple's line about it. */
  openAt: AdvancedGroup | null
  /** A choice, finished at once. */
  onPick: (part: Partial<AdvancedSettings>) => void
  /** A key in an amount. */
  onType: (part: Partial<AdvancedSettings>) => void
  /** An amount left with another value. */
  onDone: () => void
}

export default function AdvancedRows(props: Props) {
  const groups: Partial<Record<AdvancedGroup, HTMLDetailsElement>> = {}
  const salary = () => props.settings.kind === 'salary'

  onMount(() => {
    const group = props.openAt && groups[props.openAt]
    if (!group) return
    group.open = true
    group.querySelector('summary')?.focus()
  })

  const kindValue = () => {
    const { kind, other, scheme, firstJob } = props.settings
    if (kind === 'contract') return 'Contract for work'
    return [
      'Salary',
      other > 0 && 'two jobs',
      scheme === 'first' && 'first pillar',
      firstJob && 'first job',
    ]
      .filter(Boolean)
      .join(', ')
  }
  const extrasValue = () => {
    const sum = extrasCounted(props.settings)
    return sum > 0 ? `${euro(sum)} a year` : 'None'
  }
  const settlementValue = () => {
    const { age, months, returned } = props.settings
    const who = returned ? 'Moved back' : { to25: 'To 25', to30: '26 to 30', over30: '' }[age]
    const time = months < 12 ? `${months} ${months === 1 ? 'month' : 'months'}` : ''
    return [who, time].filter(Boolean).join(', ') || 'Full year'
  }

  const Group = (group: {
    id: AdvancedGroup
    name: string
    value: string
    children: JSX.Element
  }) => (
    <details
      ref={(el) => {
        groups[group.id] = el
      }}
      class={styles.group}
      data-test-id={`gross-net-${group.id}`}
    >
      <summary class={`${styles.row} ${styles.opens}`}>
        <span class={styles.what}>
          <span class={styles.name}>{group.name}</span>
          <small>{TERMS[group.id]}</small>
        </span>
        <span class={styles.value}>
          <b data-test-id={`gross-net-${group.id}-value`}>{group.value}</b>
          <Chevron />
        </span>
      </summary>
      <div class={styles.inside}>{group.children}</div>
    </details>
  )

  const Name = (name: { id?: string; tip?: string; children: string }) => (
    <span class={styles.name}>
      <span id={name.id}>{name.children}</span>
      <Show when={name.tip}>{(tip) => <InfoTip text={tip()} overhang class={styles.tip} />}</Show>
    </span>
  )

  const Switch = (own: { of: 'firstJob' | 'returned'; label: string; testId: string }) => (
    <span class={styles.switch}>
      <Toggle
        checked={() => props.settings[own.of]}
        aria-label={own.label}
        data-test-id={own.testId}
        onChange={(on) => {
          props.onPick({ [own.of]: on })
        }}
      />
    </span>
  )

  return (
    <div data-test-id="gross-net-advanced">
      <Group id="kind" name="Kind of pay" value={kindValue()}>
        <div class={styles.row}>
          <Name>Paid as</Name>
          <Pick
            label="Paid as"
            choices={[
              ['salary', 'Salary'],
              ['contract', 'Contract for work'],
            ]}
            value={props.settings.kind}
            testId="gross-net-paid-as"
            onPick={(kind) => {
              props.onPick({ kind })
            }}
          />
        </div>
        <Show when={salary()}>
          <div class={styles.row}>
            <Name>Gross from another job</Name>
            <AmountField
              label="Gross from another job, a month"
              value={props.settings.other}
              testId="gross-net-other"
              onType={(other) => {
                props.onType({ other })
              }}
              onDone={() => {
                props.onDone()
              }}
            />
          </div>
        </Show>
        <div class={styles.row}>
          <Name>Pension pillars</Name>
          <Pick
            label="Pension pillars"
            choices={[
              ['both', 'Both'],
              ['first', 'First only'],
            ]}
            value={props.settings.scheme}
            testId="gross-net-scheme"
            onPick={(scheme) => {
              props.onPick({ scheme })
            }}
          />
        </div>
        <Show when={salary()}>
          <div class={styles.row}>
            <Name tip={FIRST_JOB_TIP}>First permanent job</Name>
            <Switch of="firstJob" label="First permanent job" testId="gross-net-first-job" />
          </div>
        </Show>
      </Group>

      <Show when={salary()}>
        <Group
          id="allowance"
          name="Untaxed allowance"
          value={euro(monthlyAllowance(props.answer.rules, props.answer.person))}
        >
          <Show when={props.settings.children > 0}>
            <div class={styles.row}>
              <Name>Children, your share</Name>
              <Pick
                label="Your share of the children"
                choices={[
                  [10000, 'All'],
                  [5000, 'Half'],
                  [0, 'None'],
                ]}
                value={props.settings.childShare}
                testId="gross-net-share"
                onPick={(childShare) => {
                  props.onPick({ childShare })
                }}
              />
            </div>
          </Show>
          <div class={styles.row}>
            <Name id="gross-net-dependants-name" tip={dependantTip(props.answer.rules)}>
              Other dependants
            </Name>
            <Stepper
              labelledBy="gross-net-dependants-name"
              value={props.settings.dependants}
              max={MAX_DEPENDANTS}
              less="Fewer dependants"
              more="More dependants"
              testId="gross-net-dependants"
              onPick={(dependants) => {
                props.onPick({ dependants })
              }}
            />
          </div>
          <div class={styles.row}>
            <Name>Disability</Name>
            <Pick
              label="Disability"
              choices={[
                ['none', 'None'],
                ['partial', 'Partial'],
                ['full', 'Full'],
              ]}
              value={props.settings.disability}
              testId="gross-net-disability"
              onPick={(disability) => {
                props.onPick({ disability })
              }}
            />
          </div>
        </Group>

        <Group id="extras" name="Untaxed extras" value={extrasValue()}>
          <For each={HR_UNTAXED_EXTRAS}>
            {(extra) => {
              const words = EXTRA_NAMES[extra.id]!
              const amount = () => props.settings.extras[extra.id] ?? 0
              const limit = () => extraLimit(extra, props.settings)
              const over = () => amount() - limit()
              return (
                <Show when={extra.per !== 'child' || props.settings.children > 0}>
                  <div class={styles.row}>
                    <span class={styles.what}>
                      <Name>{words.name}</Name>
                      <small
                        id={`gross-net-${extra.id}-limit`}
                        classList={{ [styles.bad!]: over() > 0 }}
                      >
                        {over() > 0
                          ? `${euro(over())} over: taxed as pay, not counted`
                          : `${words.term}, to ${roundEuro(limit())} a year`}
                      </small>
                    </span>
                    <AmountField
                      label={`${words.name}, a year`}
                      value={amount()}
                      describedBy={`gross-net-${extra.id}-limit`}
                      bad={over() > 0}
                      testId={`gross-net-${extra.id}`}
                      onType={(value) => {
                        props.onType({ extras: { ...props.settings.extras, [extra.id]: value } })
                      }}
                      onDone={() => {
                        props.onDone()
                      }}
                    />
                  </div>
                </Show>
              )
            }}
          </For>
        </Group>

        <Group id="settlement" name="Yearly settlement" value={settlementValue()}>
          <div class={styles.row}>
            <Name tip={AGE_TIP}>Age this year</Name>
            <Pick
              label="Age you reach this year"
              choices={[
                ['to25', 'To 25'],
                ['to30', '26–30'],
                ['over30', '31+'],
              ]}
              value={props.settings.age}
              testId="gross-net-age"
              onPick={(age) => {
                props.onPick({ age })
              }}
            />
          </div>
          <div class={styles.row}>
            <Name id="gross-net-months-name">Months paid</Name>
            <Stepper
              labelledBy="gross-net-months-name"
              value={props.settings.months}
              min={1}
              max={12}
              less="Fewer months"
              more="More months"
              testId="gross-net-months"
              onPick={(months) => {
                props.onPick({ months })
              }}
            />
          </div>
          <div class={styles.row}>
            <Name tip={RETURNED_TIP}>Moved back to Croatia</Name>
            <Switch of="returned" label="Moved back to Croatia" testId="gross-net-returned" />
          </div>
        </Group>
      </Show>
    </div>
  )
}
