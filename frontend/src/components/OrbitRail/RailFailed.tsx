/**
 * What stands in the Orbit rail's column when its chunk fails to load (App's ChunkBoundary): the
 * rail's box and ground (the placeholder's, Layout.module.css), the logo where the rail has it,
 * and a way out where its first token would be. The open rail says what happened in a line and
 * offers Reload as a row; the narrow rails offer the same Reload as a token, the line in its title.
 * On a phone it is the drawer's column, as the open rail, and slides with it (RailDrawer.tsx).
 *
 * It is in the app's entry, as App and railState are, since the chunk it stands in for is the one
 * that failed. So are its stylesheet and the glyph it draws (RailIcon.tsx), and nothing else of the
 * rail.
 */
import { createSignal, Match, Show, Switch } from 'solid-js'
import { reloadWhenOnline } from '../../core/reloadWhenOnline'
import { WORDS } from '../../core/words.messages'
import { CRASH } from '../crash.messages'
import layoutStyles from '../Layout.module.css'
import { LogoMark } from '../Logo'
import { drawerState } from './RailDrawer'
import styles from './RailFailed.module.css'
import { RailIcon, RELOAD } from './RailIcon'
import { railMode } from './railState'

export function RailFailed() {
  const [waiting, setWaiting] = createSignal(false)
  // While Reload waits for the connection: offline, a reload would come back without the menu.
  const line = () => (waiting() ? CRASH.menuOffline : CRASH.menu)
  // Back to the build the origin serves, as the crash screen's Reload does: a plain reload could
  // land on a worker's copy of a build whose chunks are gone. Offline it waits for the connection.
  const reload = () => {
    void reloadWhenOnline(() => setWaiting(true))
  }
  const disc = () => (
    <span class={styles.railReloadDisc}>
      <RailIcon glyph={RELOAD} />
    </span>
  )
  // The drawer is the open rail on a phone.
  const open = () => railMode() === 'open' || railMode() === 'drawer'
  return (
    <div
      class={`${layoutStyles.railPlaceholder} ${styles.railFailed}`}
      data-test-id="rail-failed"
      data-drawer={drawerState()}
      inert={drawerState() === 'shut'}
    >
      <div class={styles.railFailedHead}>
        <LogoMark size={28} />
        <Show when={open()}>
          <p id="rail-failed-line" class={styles.railFailedLine} role="status">
            {line()}
          </p>
        </Show>
      </div>
      <Switch>
        <Match when={open()}>
          <button
            type="button"
            class={styles.railReload}
            aria-describedby="rail-failed-line"
            onClick={reload}
          >
            {disc()}
            <span class={styles.railReloadLabel}>{WORDS.reload}</span>
          </button>
        </Match>
        {/* The captioned rail carries its labels, as every token there does. */}
        <Match when={railMode() === 'captioned'}>
          <button type="button" class={styles.railReload} title={line()} onClick={reload}>
            {disc()}
            <span class={styles.railReloadLabel}>{WORDS.reload}</span>
          </button>
        </Match>
        <Match when={true}>
          <button
            type="button"
            class={styles.railReload}
            aria-label={WORDS.reload}
            title={line()}
            onClick={reload}
          >
            {disc()}
          </button>
        </Match>
      </Switch>
    </div>
  )
}
