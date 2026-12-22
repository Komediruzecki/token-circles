import { createSignal } from 'solid-js'
import { ShareSheetBody } from '../../publicCards/ShareSheetBody'
import { useCardExport } from '../export/useCardExport'
import type { CardShape } from '../card/shape'
import type { CardStore } from '../createCard'
import type { TrayRenderer } from '../tray/types'

export function ShareSheet(props: {
  store: CardStore
  getRenderer: () => TrayRenderer
  ensureReady?: () => Promise<TrayRenderer>
}) {
  const [shape, setShape] = createSignal<CardShape>('portrait')
  const exporter = useCardExport({
    store: props.store,
    getRenderer: props.getRenderer,
    ensureReady: props.ensureReady,
    shape,
  })

  return (
    <ShareSheetBody
      testIdPrefix="wiw"
      previewAlt="Finished Where It Went card preview"
      shape={shape()}
      setShape={setShape}
      previewKey={() => [
        props.store.primaryLayout(),
        props.store.input().theme,
        props.store.input().display,
        props.store.input().period,
        props.store.input().currency,
      ]}
      exporter={exporter}
    />
  )
}
