/**
 * Settings > Email reminders: the switch for the week-one mails (worker/src/weekOne.ts), the two
 * mails a new account gets in its first week. Cloud only, like the rest of the card: local-first
 * has no account and gets no mail.
 *
 * No plan gates it, since Free gets these mails, so it saves on its own when flipped instead of
 * waiting for the card's Save, which a plan without reminders cannot press. It shows only while a
 * mail can still come (`weekOneAhead`). After the general unsubscribe from a mail's footer it shows
 * off and cannot be turned on here: that unsubscribe stops every reminder mail, these two
 * included, while sign-in and billing mail still arrive.
 */
import { createSignal, Show } from 'solid-js'
import ToggleField from '../components/ToggleField'
import { toast } from '../core/api.js'
import { apiErrorFrom, plainMessage } from '../core/apiError'
import { apiFetch } from '../core/apiFetch'
import { WEEK_ONE } from './weekOne.messages'

export interface WeekOneSettings {
  weekOneMails?: boolean
  weekOneAhead?: boolean
  unsubscribed?: boolean
}

export default function WeekOneMails(props: {
  loaded: WeekOneSettings
  onSaved: (on: boolean) => void
}) {
  const [busy, setBusy] = createSignal(false)
  const unsubscribed = () => props.loaded.unsubscribed === true

  const save = async (on: boolean) => {
    setBusy(true)
    try {
      const res = await apiFetch('/api/notifications/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekOneMails: on }),
      })
      if (!res.ok) throw await apiErrorFrom(res)
      props.onSaved(on)
      toast(on ? WEEK_ONE.turnedOn : WEEK_ONE.turnedOff, 'success')
    } catch (e) {
      toast(plainMessage(e, WEEK_ONE.notSaved), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Show when={props.loaded.weekOneAhead === true}>
      <div data-test-id="settings-week-one">
        <ToggleField
          title={WEEK_ONE.title}
          description={unsubscribed() ? WEEK_ONE.unsubscribed : WEEK_ONE.description}
          checked={() => props.loaded.weekOneMails !== false && !unsubscribed()}
          disabled={busy() || unsubscribed()}
          onChange={(on) => void save(on)}
          data-test-id="settings-week-one-toggle"
        />
      </div>
    </Show>
  )
}
