/**
 * Create profile, from the profile menu. The name is checked with the rules both runtimes run, and a
 * refused one is marked under the question (features/profileForm.ts).
 */
import { Show } from 'solid-js'
import { PLAN_FULL } from '../../../shared/profileSchema'
import { countProfileMadeAsDecided } from '../core/onboardingStore'
import { createProfileCreateForm } from '../features/profileForm'
import { PROFILES } from '../features/profiles.messages'
import { FormDialog, LineForm, LineIcon, TextLine } from './lineForm'
import styles from './ProfileModal.module.css'
import type { Profile } from '../types/models'

export interface ProfileModalProps {
  onClose: () => void
  /** Called with the new profile, so the caller can select it and show it by name. */
  onSuccess: (profile: Profile) => void
  /** Where focus goes when it shuts, if what opened it has gone by then (an item in a menu). */
  returnFocusTo?: () => HTMLElement | null | undefined
}

export default function ProfileModal(props: ProfileModalProps) {
  const form = createProfileCreateForm({
    onCreated: (created) => {
      // A profile the person made is a decision taken: setup does not open over it, empty as it is.
      countProfileMadeAsDecided()
      props.onSuccess(created)
    },
  })

  // The Worker refuses a create past the plan's profile cap, which is no field's fault: it stays in
  // the notice, with a way to Settings, Account, Plan & billing under it.
  const isPlanCapError = (): boolean => form.refusedAs() === PLAN_FULL
  const goToBilling = () => {
    props.onClose()
    window.location.hash = '#settings?tab=billing'
  }

  return (
    <FormDialog
      form={form}
      title={PROFILES.title}
      titleId="profile-modal-title"
      testId="profile-modal"
      closeLabel={PROFILES.close}
      onClose={() => {
        props.onClose()
      }}
      returnTo={() => props.returnFocusTo?.()}
      submit={PROFILES.create}
      savingLabel={PROFILES.creating}
      submitTestId="profile-create-submit"
    >
      <Show when={isPlanCapError()}>
        <button class={styles.upgrade} onClick={goToBilling} type="button">
          {PROFILES.upgrade}
        </button>
      </Show>
      <LineForm start>
        <TextLine
          form={form}
          name="name"
          label={PROFILES.name}
          icon={<LineIcon name="name" />}
          look="title"
          required
          info={PROFILES.nameInfo}
          testId="profile-name-input"
          value={form.values.name}
          onInput={(name) => {
            form.set('name', name)
          }}
        />
      </LineForm>
    </FormDialog>
  )
}
