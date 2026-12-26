/**
 * Loan rows that name nobody are given to a person: one on the list, or somebody new, whose name is asked
 * for at the end of it. With nobody on the list yet it asks for a name and nothing else.
 *
 * Who is new is put on the list as the rows are assigned, not before.
 */
import { Show } from 'solid-js'
import { checkPersonCreate, personNameKey } from '../../../../shared/peopleLedger'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { createForm } from '../../components/form'
import {
  ChoiceLine,
  FactLine,
  FormDialog,
  LineForm,
  LineIcon,
  TextLine,
} from '../../components/lineForm'
import { WORDS } from '../../core/words.messages'
import { PEOPLE } from './people.messages'
import type { JSX } from 'solid-js'

/** Who the rows go to. */
export type AssignTo = { person_id: number } | { person_name: string }

export interface AssignDialogProps {
  /** How many rows. */
  count: number
  people: readonly { id: number; name: string }[]
  /** Gives them the rows, and says so. */
  assign: (to: AssignTo) => Promise<void>
  onClose: () => void
}

/** The choice that stands for the name typed in the list. */
const NEW = 'new'

const wrongName = (name: string): string | undefined =>
  fieldErrorsOf(checkPersonCreate({ name })).name

export default function AssignDialog(props: AssignDialogProps): JSX.Element {
  // Read once: the list is read again behind it.
  const alone = props.people.length === 0

  const form = createForm({
    initial: { person_id: alone ? NEW : '', person_name: '' },
    check: (values): Record<string, string> => {
      if (values.person_id === '') return { person_id: PEOPLE.personNeeded }
      if (values.person_id !== NEW) return {}
      const name = wrongName(values.person_name)
      return name === undefined ? {} : { person_name: name }
    },
    send: (values) =>
      props.assign(
        values.person_id === NEW
          ? { person_name: values.person_name.trim() }
          : { person_id: parseInt(values.person_id, 10) }
      ),
    saved: () => {
      props.onClose()
    },
    failure: () => PEOPLE.notAssigned,
  })

  const somebodyNew = (typed: string) => {
    const known = props.people.find((person) => personNameKey(person.name) === personNameKey(typed))
    if (known) return Promise.resolve({ value: String(known.id) })
    if (wrongName(typed) !== undefined) {
      return Promise.resolve({ refused: () => wrongName(typed) ?? '' })
    }
    form.set('person_name', typed)
    return Promise.resolve({ value: NEW })
  }

  return (
    <FormDialog
      form={form}
      title={alone ? PEOPLE.newPerson : PEOPLE.assignPerson}
      titleId="name-person-modal-heading"
      testId="name-person-modal"
      noticeTestId="name-person-notice"
      closeLabel={WORDS.close}
      onClose={props.onClose}
      submit={form.values.person_id === NEW ? PEOPLE.addAndAssign : PEOPLE.assign}
      submitTestId="name-person-submit"
    >
      <LineForm start={alone ? true : 'person_id'}>
        <FactLine name="rows" icon={<LineIcon name="exchange" />} testId="name-person-rows">
          {PEOPLE.loanRows(props.count)}
        </FactLine>
        <Show
          when={!alone}
          fallback={
            <TextLine
              form={form}
              name="person_name"
              label={PEOPLE.theirName}
              icon={<LineIcon name="payee" />}
              look="title"
              autocapitalize="words"
              testId="name-person-new-input"
              value={form.values.person_name}
              onInput={(name) => form.set('person_name', name)}
            />
          }
        >
          <ChoiceLine
            form={form}
            name="person_id"
            label={PEOPLE.person}
            icon={<LineIcon name="payee" />}
            testId="name-person-select"
            choices={props.people.map((person) => ({
              value: String(person.id),
              label: person.name,
            }))}
            add={{
              label: PEOPLE.newPerson,
              ask: PEOPLE.theirName,
              make: somebodyNew,
              testId: 'name-person-new',
            }}
            value={form.values.person_id}
            onInput={(id) => form.set('person_id', id)}
          />
        </Show>
      </LineForm>
    </FormDialog>
  )
}
