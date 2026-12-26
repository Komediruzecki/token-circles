/**
 * Two people on Who owes whom are one: every loan row goes to the one that is kept, and the other is
 * removed. Nobody is chosen for you, unless there is only one it could be.
 */
import { PERSON_MESSAGES } from '../../../../shared/peopleLedger'
import { createForm } from '../../components/form'
import { ChoiceLine, FormDialog, LineForm, LineIcon } from '../../components/lineForm'
import { WORDS } from '../../core/words.messages'
import { PEOPLE } from './people.messages'
import type { JSX } from 'solid-js'

export interface MergeDialogProps {
  /** Who is removed. */
  name: string
  /** Who can be kept. */
  others: readonly { id: number; name: string }[]
  merge: (into: number) => Promise<void>
  onClose: () => void
}

export default function MergeDialog(props: MergeDialogProps): JSX.Element {
  const only = props.others.length === 1 ? String(props.others[0]!.id) : ''
  const form = createForm({
    initial: { into_person_id: only },
    check: (values): Record<string, string> =>
      parseInt(values.into_person_id, 10) > 0
        ? {}
        : { into_person_id: PERSON_MESSAGES.mergeTarget },
    send: (values) => props.merge(parseInt(values.into_person_id, 10)),
    saved: () => {
      props.onClose()
    },
    failure: () => PEOPLE.notMerged,
  })

  return (
    <FormDialog
      form={form}
      title={PEOPLE.mergeTitle({ name: props.name })}
      titleId="merge-person-heading"
      testId="merge-person-modal"
      noticeTestId="merge-person-notice"
      closeLabel={WORDS.close}
      onClose={props.onClose}
      submit={PEOPLE.merge}
      submitTestId="merge-confirm-btn"
    >
      <LineForm start={only === '' ? 'into_person_id' : false}>
        <ChoiceLine
          form={form}
          name="into_person_id"
          label={PEOPLE.mergeKeep}
          icon={<LineIcon name="merge" />}
          hint={PEOPLE.mergeLead({ name: props.name })}
          testId="merge-target-select"
          choices={props.others.map((person) => ({ value: String(person.id), label: person.name }))}
          value={form.values.into_person_id}
          onInput={(id) => form.set('into_person_id', id)}
        />
      </LineForm>
    </FormDialog>
  )
}
