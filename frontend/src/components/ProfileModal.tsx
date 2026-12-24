import { Show } from 'solid-js'
import { countProfileMadeAsDecided } from '../core/onboardingStore'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { createProfileCreateForm } from '../features/profileForm'
import { PROFILES } from '../features/profiles.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { Field, FormNotice, SubmitButton } from './form'
import styles from './ProfileModal.module.css'
import type { Profile } from '../types/models'

export interface ProfileModalProps {
  onClose: () => void
  /** Called with the new profile, so the caller can select it and show it by name. */
  onSuccess: (profile: Profile) => void
  /** Where focus goes when it shuts, if what opened it has gone by then (an item in a menu). */
  returnFocusTo?: () => HTMLElement | null | undefined
}

/**
 * The sidebar's Create Profile dialog. The name is checked with the rules both runtimes run, and a
 * refused one is marked under the field (features/profileForm.ts).
 */
export default function ProfileModal(props: ProfileModalProps) {
  useSheetViewport(() => true)
  const form = createProfileCreateForm({
    onCreated: (created) => {
      // A profile the person made is a decision taken: setup does not open over it, empty as it is.
      countProfileMadeAsDecided()
      props.onSuccess(created)
    },
  })

  // The Worker refuses a create past the plan's profile cap with "...Upgrade for more.", which is
  // no field's fault: it stays in the notice, with a way to Settings, Account, Plan & billing beside it.
  const isPlanCapError = (): boolean => /Upgrade for more/i.test(form.notice() ?? '')
  const goToBilling = () => {
    props.onClose()
    window.location.hash = '#settings?tab=billing'
  }

  return (
    <div
      class={styles.overlay}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          dialogFocus(el, {
            returnTo: () => props.returnFocusTo?.(),
            onEscape: () => {
              props.onClose()
            },
          })
        }}
        class={styles.modal}
        data-test-id="profile-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-modal-title"
      >
        <h3 class={styles.title} id="profile-modal-title">
          {PROFILES.title}
        </h3>
        <form {...form.attrs}>
          <FormNotice form={form} />
          <Show when={isPlanCapError()}>
            <button class={styles.upgradeBtn} onClick={goToBilling} type="button">
              {PROFILES.upgrade}
            </button>
          </Show>
          <Field
            form={form}
            name="name"
            label={PROFILES.name}
            class={styles.field}
            labelClass={styles.label}
          >
            {(control) => (
              <input
                {...control}
                type="text"
                class={styles.input}
                data-test-id="profile-name-input"
                placeholder={PROFILES.nameExample}
                value={form.values.name}
                onInput={(e) => form.set('name', e.currentTarget.value)}
                required
              />
            )}
          </Field>
          <div class={styles.actions}>
            <button
              type="button"
              class={styles.btnCancel}
              onClick={() => {
                props.onClose()
              }}
            >
              {WORDS.cancel}
            </button>
            <SubmitButton
              class={styles.btnSubmit}
              data-test-id="profile-create-submit"
              busy={form.submitting()}
              savingLabel={PROFILES.creating}
            >
              {PROFILES.create}
            </SubmitButton>
          </div>
        </form>
      </div>
    </div>
  )
}
