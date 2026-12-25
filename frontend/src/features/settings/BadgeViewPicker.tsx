/**
 * How badges are drawn, in Settings, Appearance: Special, the plain seal, or Classic, its band's
 * glass, beside a badge of each band in the view chosen. The choice is kept here and on the account
 * (core/badgeChoice.ts), and every badge on the page takes it at once.
 */
import { For } from 'solid-js'
import BadgeMedallion from '../../components/BadgeMedallion'
import { chooseBadges } from '../../core/badgeChoice'
import { badgeView } from '../../core/badgeView'
import { APPEARANCE } from './appearance.messages'
import styles from './BadgeViewPicker.module.css'
import type { BadgeView } from '../../../../shared/accountStateKeys'
import type { AchievementId } from '../../core/achievements/definitions'

const VIEWS: readonly BadgeView[] = ['special', 'classic']

/** One of each band. */
const SAMPLES = [
  'first-entry',
  'saver-x3',
  'a-year',
  'ten-years',
] as const satisfies readonly AchievementId[]

export default function BadgeViewPicker() {
  return (
    <fieldset class={styles.picker} data-test-id="settings-badge-view">
      <legend class={styles.legend}>{APPEARANCE.badges}</legend>
      <div class={styles.body}>
        <div class={styles.track}>
          <For each={VIEWS}>
            {(view) => (
              <label class={styles.segment} data-test-id={`badge-view-${view}`}>
                <input
                  class={styles.radio}
                  type="radio"
                  name="badge-view"
                  value={view}
                  checked={badgeView() === view}
                  onChange={() => {
                    chooseBadges(view)
                  }}
                />
                {APPEARANCE[view]}
              </label>
            )}
          </For>
        </div>
        <div class={styles.samples}>
          <For each={SAMPLES}>
            {(id) => <BadgeMedallion id={id} size={40} label={APPEARANCE[id]} />}
          </For>
        </div>
      </div>
    </fieldset>
  )
}
