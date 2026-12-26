/**
 * Add a person to Who owes whom, or change one: a form on a line (components/lineForm). It asks for the
 * name; a note, and the profile of your household they are, wait under the line.
 */
import { checkPersonCreate, checkPersonEdit } from '../../../../shared/peopleLedger'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { createForm } from '../../components/form'
import { ChoiceLine, FormDialog, LineForm, LineIcon, TextLine } from '../../components/lineForm'
import { api, showToast } from '../../core/api'
import { ApiError, isAnswerLost } from '../../core/apiError'
import { changedFields } from '../../core/changedFields'
import { WORDS } from '../../core/words.messages'
import { PEOPLE } from './people.messages'
import type { JSX } from 'solid-js'
import type { PersonRecord } from '../../../../shared/peopleLedger'

/** What the dialog needs of a person. */
export type EditablePerson = Pick<PersonRecord, 'id' | 'name' | 'note' | 'linked_profile_id'>

export interface PersonDialogProps {
  /** Who is changed, or null for somebody new. */
  person: EditablePerson | null
  /** What somebody new starts with: a profile of the household that was asked to be linked. */
  from?: { name?: string; linkedProfileId?: number }
  /** The profiles a person can be. */
  profiles: readonly { id: number; name: string }[]
  onClose: () => void
}

const asSent = (values: { name: string; note: string; linked_profile_id: string }) => ({
  name: values.name.trim(),
  note: values.note.trim(),
  linked_profile_id:
    values.linked_profile_id === '' ? null : parseInt(values.linked_profile_id, 10),
})

export default function PersonDialog(props: PersonDialogProps): JSX.Element {
  // Read once: a list read again behind it changes nothing here.
  const { person, from } = props
  const linked = person ? person.linked_profile_id : from?.linkedProfileId
  /** What was sent and not answered, so nobody knows whether they have it. */
  const inDoubt = new Set<string>()

  const form = createForm({
    initial: {
      name: person?.name ?? from?.name ?? '',
      note: person?.note ?? '',
      linked_profile_id: linked ? String(linked) : '',
    },
    check: (values) =>
      fieldErrorsOf(
        person ? checkPersonEdit(asSent(values), person) : checkPersonCreate(asSent(values))
      ),
    send: async (values) => {
      const typed = asSent(values)
      if (!person) {
        const created = await api.createPerson(typed)
        const { name } = isAnswerLost(created) ? typed : created
        showToast(PEOPLE.personAdded({ name }), 'success')
        return
      }
      const opened = {
        name: person.name.trim(),
        note: (person.note ?? '').trim(),
        linked_profile_id: person.linked_profile_id ?? null,
      }
      // Only what changed, so an older tab cannot write its old values back (core/changedFields).
      const changed = changedFields(opened, typed)
      const patch = Object.fromEntries(
        Object.entries(typed).filter(([field]) => field in changed || inDoubt.has(field))
      )
      const fields = Object.keys(patch)
      if (fields.length > 0) {
        try {
          await api.updatePerson(person.id, patch as Parameters<typeof api.updatePerson>[1])
        } catch (error) {
          // Refused, nothing was written.
          const refused = error instanceof ApiError && error.status >= 400 && error.status < 500
          if (!refused) for (const field of fields) inDoubt.add(field)
          throw error
        }
      }
      showToast(PEOPLE.personChanged({ name: typed.name }), 'success')
    },
    saved: () => {
      props.onClose()
    },
    failure: () => PEOPLE.personNotSaved,
  })

  return (
    <FormDialog
      form={form}
      title={person ? PEOPLE.editPerson : PEOPLE.addPerson}
      titleId="person-modal-heading"
      testId="person-modal"
      noticeTestId="person-form-error"
      closeLabel={WORDS.close}
      onClose={props.onClose}
      submit={person ? WORDS.save : WORDS.add}
      savingLabel={person ? undefined : WORDS.adding}
      submitTestId="person-save-btn"
    >
      <LineForm
        start={!person}
        more={[
          {
            name: 'note',
            label: PEOPLE.note,
            filled: () => form.values.note !== '',
            draw: () => (
              <TextLine
                form={form}
                name="note"
                label={PEOPLE.note}
                icon={<LineIcon name="note" />}
                several
                optional
                testId="person-note-input"
                value={form.values.note}
                onInput={(note) => form.set('note', note)}
              />
            ),
          },
          ...(props.profiles.length > 0
            ? [
                {
                  name: 'linked_profile_id',
                  label: PEOPLE.linkedProfile,
                  filled: () => form.values.linked_profile_id !== '',
                  draw: () => (
                    <ChoiceLine
                      form={form}
                      name="linked_profile_id"
                      label={PEOPLE.linkedProfile}
                      icon={<LineIcon name="link" />}
                      optional
                      info={PEOPLE.linkedProfileInfo}
                      infoTestId="person-linked-profile-info"
                      none={PEOPLE.notLinked}
                      testId="person-linked-profile-select"
                      choices={props.profiles.map((profile) => ({
                        value: String(profile.id),
                        label: profile.name,
                      }))}
                      value={form.values.linked_profile_id}
                      onInput={(id) => form.set('linked_profile_id', id)}
                    />
                  ),
                },
              ]
            : []),
        ]}
      >
        <TextLine
          form={form}
          name="name"
          label={PEOPLE.name}
          icon={<LineIcon name="payee" />}
          look="title"
          autocapitalize="words"
          testId="person-name-input"
          value={form.values.name}
          onInput={(name) => form.set('name', name)}
        />
      </LineForm>
    </FormDialog>
  )
}
