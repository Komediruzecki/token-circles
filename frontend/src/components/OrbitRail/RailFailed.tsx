/**
 * What stands in the Orbit rail's column when its chunk fails to load (App's ChunkBoundary): the
 * rail's box and ground (the placeholder's, Layout.module.css), the logo where the rail has it,
 * and a way out where its first token would be. The open rail says what happened in a line and
 * offers Reload as a row; the narrow rails offer the same Reload as a token, the line in its title.
 *
 * It is in the app's entry, as App and railState are, since the chunk it stands in for is the one
 * that failed. So is the glyph it draws (RailIcon.tsx), and nothing else of the rail.
 */
import { reloadToLatest } from '@pwa-kit'
import { Match, Show, Switch } from 'solid-js'
import layoutStyles from '../Layout.module.css'
import { LogoMark } from '../Logo'
import { RailIcon, RELOAD } from './RailIcon'
import { railMode } from './railState'

const LINE = 'The menu did not load.'

export function RailFailed() {
  // Back to the build the origin serves, as the crash screen's Reload does: a plain reload could
  // land on a worker's copy of a build whose chunks are gone.
  const reload = () => {
    void reloadToLatest()
  }
  const disc = () => (
    <span class={layoutStyles.railReloadDisc}>
      <RailIcon glyph={RELOAD} />
    </span>
  )
  return (
    <div
      class={`${layoutStyles.railPlaceholder} ${layoutStyles.railFailed}`}
      data-test-id="rail-failed"
    >
      <div class={layoutStyles.railFailedHead}>
        <LogoMark size={28} />
        <Show when={railMode() === 'open'}>
          <p id="rail-failed-line" class={layoutStyles.railFailedLine}>
            {LINE}
          </p>
        </Show>
      </div>
      <Switch>
        <Match when={railMode() === 'open'}>
          <button
            type="button"
            class={layoutStyles.railReload}
            aria-describedby="rail-failed-line"
            onClick={reload}
          >
            {disc()}
            <span class={layoutStyles.railReloadLabel}>Reload</span>
          </button>
        </Match>
        {/* The captioned rail carries its labels, as every token there does. */}
        <Match when={railMode() === 'captioned'}>
          <button type="button" class={layoutStyles.railReload} title={LINE} onClick={reload}>
            {disc()}
            <span class={layoutStyles.railReloadLabel}>Reload</span>
          </button>
        </Match>
        <Match when={true}>
          <button
            type="button"
            class={layoutStyles.railReload}
            aria-label="Reload"
            title={LINE}
            onClick={reload}
          >
            {disc()}
          </button>
        </Match>
      </Switch>
    </div>
  )
}
