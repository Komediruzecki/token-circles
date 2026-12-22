import { ExportActions } from '../../publicCards/ExportActions'
import { DisplaySwitch } from '../controls/DisplaySwitch'
import { ThemeSwitch } from '../controls/ThemeSwitch'
import { useCardExport } from '../export/useCardExport'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'
import type { TrayRenderer } from '../tray/types'

export function ExportBar(props: {
  store: CardStore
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
        <ThemeSwitch store={props.store} />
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
