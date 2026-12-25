/**
 * Forgive the rest, from the menu of a person's open row: what they owe you in one currency becomes
 * spending in a category you pick, dated today (shared/peopleForgive.ts). Remove on the forgiven row
 * opens the loan again.
 */
import { For, Show } from 'solid-js'
import { createForm, Field, FormNotice, SubmitButton } from '../../components/form'
import { api, formatCurrency, showToast } from '../../core/api'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import { PEOPLE } from './people.messages'
import styles from './PeoplePage.module.css'
import { PANEL } from './personPanel.messages'
import type { CurrencyOpenBalance } from '../../../../shared/peopleLedger'
import type { Category } from '../../types/models'

export interface ForgiveSheetProps {
  personId: number
  name: string
  /** What they owe you: the balance that is forgiven. */
  balance: CurrencyOpenBalance
  /** What it can be forgiven into: spending categories that do not hold loans. */
  categories: Category[]
  onClose: () => void
}

export default function ForgiveSheet(props: ForgiveSheetProps) {
  useSheetViewport(() => true)
  const amount = () => formatCurrency(props.balance.open, props.balance.currency)
  const canForgive = () => props.categories.length > 0

  const form = createForm({
    initial: { category_id: '' },
    check: (values): Record<string, string> =>
      parseInt(values.category_id, 10) > 0 ? {} : { category_id: PANEL.categoryNeeded },
    send: async (values) => {
      const said = PANEL.forgiven({ name: props.name, amount: amount() })
      await api.forgivePersonLoan(props.personId, {
        currency: props.balance.currency,
        category_id: parseInt(values.category_id, 10),
        date: localToday(),
      })
      showToast(said, 'success')
    },
    blocked: () => !canForgive(),
    saved: () => {
      props.onClose()
    },
    failure: () => PANEL.notForgiven,
  })

  return (
    <div
      class={shell.modalOverlay}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: props.onClose })
        }}
        class={shell.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="forgive-heading forgive-who"
        data-test-id="forgive-modal"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={shell.modalHeader}>
          <h2 id="forgive-heading" class={shell.modalTitle}>
            {PANEL.forgiveRest}
          </h2>
          <button
            type="button"
            class={shell.modalClose}
            aria-label={WORDS.close}
            onClick={props.onClose}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>

        <p class={styles.who}>
          <span id="forgive-who" class={styles.whoName}>
            {props.name}
          </span>
          <span class={styles.whoOpen}>{PEOPLE.owesYou({ amount: amount() })}</span>
        </p>

        <form {...form.attrs} data-test-id="forgive-form">
          <FormNotice form={form} testId="forgive-form-notice" />
          <Show
            when={canForgive()}
            fallback={
              <p id="forgive-no-categories" class={styles.formHint}>
                {PANEL.categoryFirst}{' '}
                <a href="#categories" class={shell.inlineLink}>
                  {PANEL.openCategories}
                </a>
              </p>
            }
          >
            <Field
              form={form}
              name="category_id"
              label={PANEL.category}
              info={PANEL.categoryInfo}
              infoTestId="forgive-category-info"
              class={styles.formGroup}
              labelClass={styles.formLabel}
            >
              {(control) => (
                <select
                  {...control}
                  class={shell.ctrlSelect}
                  data-test-id="forgive-category-select"
                  value={form.values.category_id}
                  onChange={(e) => form.set('category_id', e.currentTarget.value)}
                  required
                >
                  <option value="">{PANEL.chooseCategory}</option>
                  <For each={props.categories}>
                    {(cat) => (
                      <option
                        value={String(cat.id)}
                        selected={String(cat.id) === form.values.category_id}
                      >
                        {cat.name}
                      </option>
                    )}
                  </For>
                </select>
              )}
            </Field>
          </Show>

          <div class={shell.modalFooter}>
            <button
              type="button"
              class={shell.btnSecondary}
              data-test-id="forgive-cancel-btn"
              onClick={props.onClose}
            >
              {WORDS.cancel}
            </button>
            <SubmitButton
              busy={form.submitting()}
              savingLabel={PANEL.forgiving}
              blocked={!canForgive()}
              aria-describedby={canForgive() ? undefined : 'forgive-no-categories'}
              class={shell.btnPrimary}
              data-test-id="forgive-confirm-btn"
            >
              {PANEL.forgive({ amount: amount() })}
            </SubmitButton>
          </div>
        </form>
      </div>
    </div>
  )
}
