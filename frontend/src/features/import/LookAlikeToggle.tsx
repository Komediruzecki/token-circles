/**
 * Leaves the rows that look like a transaction already here (shared/lookAlikes.ts) out of the
 * import, or brings them in again: on the bank summary and in the preview's findings.
 */
import pageStyles from '../Import.module.css'
import type { ImportFlow } from './importFlow'

export function LookAlikeToggle(props: { flow: ImportFlow; class?: string }) {
  const label = () => {
    const it = props.flow.lookAlike()?.rows.length === 1 ? 'it' : 'them'
    return props.flow.lookAlikesOut() ? `Bring ${it} in` : `Leave ${it} out`
  }
  return (
    <button
      type="button"
      class={`${pageStyles.btn} ${pageStyles.btnSm} ${pageStyles.btnSecondary} ${props.class ?? ''}`}
      data-test-id="import-look-alike-toggle"
      disabled={props.flow.loading()}
      onClick={() => {
        props.flow.leaveOutLookAlikes(!props.flow.lookAlikesOut())
      }}
    >
      {label()}
    </button>
  )
}
