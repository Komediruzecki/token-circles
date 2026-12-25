import { ExportActions } from '../../publicCards/ExportActions'
import { LookSwitch } from '../../publicCards/LookSwitch'
import { DisplaySwitch } from '../controls/DisplaySwitch'
import { useCardExport } from '../export/useCardExport'
import styles from '../WhereItWent.module.css'
import type { Accessor } from 'solid-js'
import type { ThemeId } from '../../../core/themes'
import type { CardStore } from '../createCard'
import type { TrayRenderer } from '../tray/types'

export function ExportBar(props: {
  store: CardStore
  look?: Accessor<ThemeId>
  onBeforeLookReveal?: (next: ThemeId) => void
  getRenderer: () => TrayRenderer
  ensureReady?: () => Promise<TrayRenderer>
  playing: boolean
  reducedMotion: boolean
  onTogglePlay: () => void
}) {
  const exporter = useCardExport({
    store: props.store,
    getRenderer: props.getRenderer,
    ensureReady: props.ensureReady,
    shape: () => 'landscape',
  })

  return (
    <div class={styles.exportBar}>
      <div class={styles.styleControls}>
        <LookSwitch look={props.look} onBeforeReveal={props.onBeforeLookReveal} />
        <DisplaySwitch store={props.store} />
      </div>

      <ExportActions
        testIdPrefix="wiw"
        exporter={exporter}
        playing={props.playing}
        reducedMotion={props.reducedMotion}
        onTogglePlay={props.onTogglePlay}
      />
    </div>
  )
}
