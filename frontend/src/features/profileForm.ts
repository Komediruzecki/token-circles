/**
 * A profile's name, written down once: the sidebar's Create Profile dialog (ProfileModal) and the
 * rename in Settings' household view.
 *
 * The check is the one both runtimes run (shared/profileSchema.ts): a name, at most 100
 * characters, that no other profile of the person's has, without regard to case. A name the
 * runtime refuses (taken, which only it knows for certain) is marked under the field, as a blank
 * one is. Both used to put the runtime's sentence in a toast or a box above the buttons, and the
 * dialog kept its button disabled for a blank name, with no word why.
 *
 * A rename that sends the stored name back, or only re-cases it, is checked as the runtimes check
 * it: a profile saved under older rules, with a longer name, can still be tidied.
 */
import { createSignal } from 'solid-js'
import { checkProfileCreate, checkProfileRename } from '../../../shared/profileSchema'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm } from '../components/form'
import { createdRow } from '../core/afterLostAnswer'
import { SAVED_NOT_SHOWN } from '../core/afterLostAnswer.messages'
import { apiGet, apiPost, apiPut, showToast } from '../core/api'
import { isAnswerLost } from '../core/apiError'
import { PROFILES } from './profiles.messages'
import type { Form } from '../components/form'
import type { Profile } from '../types/models'

export interface ProfileFormValues {
  name: string
}

/** The sidebar's Create Profile dialog. `onCreated` closes it and switches to the new profile. */
export function createProfileCreateForm(options: {
  onCreated: (profile: Profile) => void
}): Form<ProfileFormValues> {
  return createForm<ProfileFormValues, Profile | null>({
    initial: { name: '' },
    check: (values) => fieldErrorsOf(checkProfileCreate(values)),
    send: async (values) => {
      // Saved with its answer lost, the profile is found again by name (afterLostAnswer.ts):
      // switching needs its id.
      const created = await createdRow(
        await apiPost<Profile>('/api/profiles', { name: values.name }),
        () => apiGet<Profile[]>('/api/profiles'),
        (p) => p.name === values.name.trim()
      )
      if (created === null) {
        showToast(SAVED_NOT_SHOWN.profile({ name: values.name.trim() }), 'warning')
        return null
      }
      showToast(PROFILES.added({ name: created.name }), 'success')
      return created
    },
    saved: (created) => {
      if (created !== null) options.onCreated(created)
    },
    failure: () => PROFILES.notCreated,
  })
}

export interface StoredProfile {
  id: number
  name: string
}

export type ProfileRenameForm = Form<ProfileFormValues> & {
  /** The profile being renamed, or null when none is. */
  renaming: () => StoredProfile | null
  /** Start renaming `profile`, with its name in the field. */
  open: (profile: StoredProfile) => void
  /** Stop renaming, sending nothing. */
  close: () => void
  /** Whether the name in the field is the stored one, exactly: there is nothing to send. */
  unchanged: () => boolean
}

/** The rename in Settings' household view. `onRenamed` gets the profile under its new name. */
export function createProfileRenameForm(options: {
  onRenamed: (profile: StoredProfile) => void
}): ProfileRenameForm {
  const [renaming, setRenaming] = createSignal<StoredProfile | null>(null)
  const form = createForm<ProfileFormValues, StoredProfile>({
    initial: { name: '' },
    check: (values) => fieldErrorsOf(checkProfileRename(values, { name: renaming()?.name })),
    send: async (values) => {
      const before = renaming()!
      const answer = await apiPut<StoredProfile>(`/api/profiles/${before.id}`, {
        name: values.name,
      })
      // Saved with its answer lost: the profile is the one renamed, under the name sent.
      const renamed = isAnswerLost(answer) ? { ...before, name: values.name.trim() } : answer
      showToast(PROFILES.renamed({ before: before.name, after: renamed.name }), 'success')
      return renamed
    },
    saved: (renamed) => {
      options.onRenamed(renamed)
      close()
    },
    failure: () => PROFILES.notRenamed,
  })

  const open = (profile: StoredProfile) => {
    form.reset({ name: profile.name })
    setRenaming({ id: profile.id, name: profile.name })
  }
  const close = () => {
    form.reset({ name: '' })
    setRenaming(null)
  }
  const unchanged = () => {
    const stored = renaming()
    return stored !== null && form.values.name === stored.name
  }

  return Object.assign(form, { renaming, open, close, unchanged })
}
