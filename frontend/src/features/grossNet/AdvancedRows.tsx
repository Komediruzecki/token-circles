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
import { PAY_ADVANCED } from './payAdvanced.messages'
import { euro, roundEuro } from './payForm'
import { PAY_TIPS } from './payTips.messages'
import { dependantTip } from './payWords'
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
    if (kind === 'contract') return PAY_ADVANCED.contract
    return [
      PAY_ADVANCED.salary,
      other > 0 && PAY_ADVANCED.twoJobs,
      scheme === 'first' && PAY_ADVANCED.firstPillar,
      firstJob && PAY_ADVANCED.firstJobShort,
    ]
      .filter(Boolean)
      .join(', ')
  }
  const extrasValue = () => {
    const sum = extrasCounted(props.settings)
    return sum > 0 ? PAY_ADVANCED.extrasYear({ amount: euro(sum) }) : PAY_ADVANCED.noExtras
  }
  const settlementValue = () => {
    const { age, months, returned } = props.settings
    const ages = { to25: PAY_ADVANCED.to25, to30: PAY_ADVANCED.to30Long, over30: '' }
    const who = returned ? PAY_ADVANCED.movedBackShort : ages[age]
    const time = months < 12 ? PAY_ADVANCED.months(months) : ''
    return [who, time].filter(Boolean).join(', ') || PAY_ADVANCED.fullYear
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
        <span class={styles.what}>{group.name}</span>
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
      <Group id="kind" name={PAY_ADVANCED.kind} value={kindValue()}>
        <div class={styles.row}>
          <Name>{PAY_ADVANCED.paidAs}</Name>
          <Pick
            label={PAY_ADVANCED.paidAs}
            choices={[
              ['salary', PAY_ADVANCED.salary],
              ['contract', PAY_ADVANCED.contract],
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
            <Name>{PAY_ADVANCED.otherJob}</Name>
            <AmountField
              label={PAY_ADVANCED.otherJobMonth}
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
          <Name>{PAY_ADVANCED.pillars}</Name>
          <Pick
            label={PAY_ADVANCED.pillars}
            choices={[
              ['both', PAY_ADVANCED.bothPillars],
              ['first', PAY_ADVANCED.firstOnly],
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
            <Name tip={PAY_TIPS.firstJob}>{PAY_ADVANCED.firstJob}</Name>
            <Switch of="firstJob" label={PAY_ADVANCED.firstJob} testId="gross-net-first-job" />
          </div>
        </Show>
      </Group>

      <Show when={salary()}>
        <Group
          id="allowance"
          name={PAY_ADVANCED.allowance}
          value={euro(monthlyAllowance(props.answer.rules, props.answer.person))}
        >
          <Show when={props.settings.children > 0}>
            <div class={styles.row}>
              <Name>{PAY_ADVANCED.childrenShare}</Name>
              <Pick
                label={PAY_ADVANCED.yourShare}
                choices={[
                  [10000, PAY_ADVANCED.allChildren],
                  [5000, PAY_ADVANCED.halfChildren],
                  [0, PAY_ADVANCED.noChildren],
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
              {PAY_ADVANCED.dependants}
            </Name>
            <Stepper
              labelledBy="gross-net-dependants-name"
              value={props.settings.dependants}
              max={MAX_DEPENDANTS}
              less={PAY_ADVANCED.fewerDependants}
              more={PAY_ADVANCED.moreDependants}
              testId="gross-net-dependants"
              onPick={(dependants) => {
                props.onPick({ dependants })
              }}
            />
          </div>
          <div class={styles.row}>
            <Name>{PAY_ADVANCED.disability}</Name>
            <Pick
              label={PAY_ADVANCED.disability}
              choices={[
                ['none', PAY_ADVANCED.noDisability],
                ['partial', PAY_ADVANCED.partial],
                ['full', PAY_ADVANCED.full],
              ]}
              value={props.settings.disability}
              testId="gross-net-disability"
              onPick={(disability) => {
                props.onPick({ disability })
              }}
            />
          </div>
        </Group>

        <Group id="extras" name={PAY_ADVANCED.extras} value={extrasValue()}>
          <For each={HR_UNTAXED_EXTRAS}>
            {(extra) => {
              const name = () => PAY_ADVANCED.extra(extra.id)
              const amount = () => props.settings.extras[extra.id] ?? 0
              const limit = () => extraLimit(extra, props.settings)
              const over = () => amount() - limit()
              return (
                <Show when={extra.per !== 'child' || props.settings.children > 0}>
                  <div class={styles.row}>
                    <span class={styles.what}>
                      <Name>{name()}</Name>
                      <small
                        id={`gross-net-${extra.id}-limit`}
                        classList={{ [styles.bad!]: over() > 0 }}
                      >
                        {over() > 0
                          ? PAY_ADVANCED.extraOver({ amount: euro(over()) })
                          : PAY_ADVANCED.extraLimit({ amount: roundEuro(limit()) })}
                      </small>
                    </span>
                    <AmountField
                      label={PAY_ADVANCED.extraYear({ extra: name() })}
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

        <Group id="settlement" name={PAY_ADVANCED.settlement} value={settlementValue()}>
          <div class={styles.row}>
            <Name tip={PAY_TIPS.age}>{PAY_ADVANCED.age}</Name>
            <Pick
              label={PAY_ADVANCED.ageReached}
              choices={[
                ['to25', PAY_ADVANCED.to25],
                ['to30', PAY_ADVANCED.to30],
                ['over30', PAY_ADVANCED.over30],
              ]}
              value={props.settings.age}
              testId="gross-net-age"
              onPick={(age) => {
                props.onPick({ age })
              }}
            />
          </div>
          <div class={styles.row}>
            <Name id="gross-net-months-name">{PAY_ADVANCED.monthsPaid}</Name>
            <Stepper
              labelledBy="gross-net-months-name"
              value={props.settings.months}
              min={1}
              max={12}
              less={PAY_ADVANCED.fewerMonths}
              more={PAY_ADVANCED.moreMonths}
              testId="gross-net-months"
              onPick={(months) => {
                props.onPick({ months })
              }}
            />
          </div>
          <div class={styles.row}>
            <Name tip={PAY_TIPS.returned}>{PAY_ADVANCED.movedBack}</Name>
            <Switch of="returned" label={PAY_ADVANCED.movedBack} testId="gross-net-returned" />
          </div>
        </Group>
      </Show>
    </div>
  )
}
