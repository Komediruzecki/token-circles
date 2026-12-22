import { Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph } from '../../../components/deck/DeckParts'
import { DisplaySwitch } from '../controls/DisplaySwitch'
import { ThemeSwitch } from '../controls/ThemeSwitch'
import { formatFileSize, useCardExport } from '../export/useCardExport'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'
import type { TrayRenderer } from '../tray/types'

export function ExportBar(props: {
  store: CardStore
  getRenderer: () => TrayRenderer
  playing: boolean
  reducedMotion: boolean
  onTogglePlay: () => void
}) {
  const exporter = useCardExport({
    store: props.store,
    getRenderer: props.getRenderer,
    shape: () => 'landscape',
  })

  return (
    <div class={styles.exportBar}>
      <div class={styles.styleControls}>
        <ThemeSwitch store={props.store} />
        <DisplaySwitch store={props.store} />
      </div>

      <div class={styles.actionRow}>
        <button
          type="button"
          class={deck.btnPrimary}
          data-test-id="wiw-export-png"
          disabled={exporter.exportDisabled()}
          onClick={() => {
            void exporter.handlePng()
          }}
        >
          <DeckGlyph name="download" size={16} />
          {exporter.busyKind() === 'png'
            ? 'Rendering PNG...'
            : exporter.touch()
              ? 'Share PNG'
              : 'Download PNG'}
        </button>

        <Show when={!props.reducedMotion}>
          <button
            type="button"
            class={deck.btnSecondary}
            data-test-id="wiw-play"
            disabled={exporter.exportDisabled()}
            onClick={props.onTogglePlay}
          >
            <DeckGlyph name={props.playing ? 'stop' : 'play'} size={15} />
            {props.playing ? 'Stop' : 'Play'}
          </button>
        </Show>

        <Show
          when={exporter.mp4First()}
          fallback={
            <>
              <button
                type="button"
                class={deck.btnSecondary}
                data-test-id="wiw-export-gif"
                disabled={exporter.exportDisabled()}
                onClick={() => {
                  void exporter.handleGif()
                }}
              >
                GIF
              </button>
              <Show when={exporter.videoFormat()}>
                {(fmt) => (
                  <button
                    type="button"
                    class={deck.btnSecondary}
                    data-test-id="wiw-export-video"
                    disabled={exporter.exportDisabled()}
                    onClick={() => {
                      void exporter.handleVideo()
                    }}
                  >
                    {fmt().label}
                  </button>
                )}
              </Show>
            </>
          }
        >
          <button
            type="button"
            class={deck.btnSecondary}
            data-test-id="wiw-export-video"
            disabled={exporter.exportDisabled()}
            onClick={() => {
              void exporter.handleVideo()
            }}
          >
            MP4
          </button>
          <button
            type="button"
            class={deck.btnSecondary}
            data-test-id="wiw-export-gif"
            disabled={exporter.exportDisabled()}
            onClick={() => {
              void exporter.handleGif()
            }}
          >
            GIF
          </button>
        </Show>

        <button
          type="button"
          class={deck.btnSecondary}
          data-test-id="wiw-copy-comment"
          disabled={exporter.isEmpty()}
          onClick={() => {
            void exporter.handleCopyComment()
          }}
        >
          <DeckGlyph name={exporter.copied() ? 'check' : 'copy'} size={15} />
          {exporter.copied() ? 'Copied' : 'Copy comment'}
        </button>
      </div>

      <Show when={exporter.busyKind() === 'gif' || exporter.busyKind() === 'video'}>
        <div class={styles.exportProgress}>
          <div class={styles.exportProgressMeta}>
            <span>
              {exporter.busyKind() === 'gif'
                ? `Encoding 8 s GIF (${Math.round(exporter.progress() * 100)}%)`
                : `Recording 8 s ${exporter.videoFormat()?.label ?? 'video'} (${Math.round(exporter.progress() * 100)}%)`}
            </span>
            <button type="button" class={styles.textLink} onClick={exporter.cancelExport}>
              Cancel
            </button>
          </div>
          <div class={deck.progress}>
            <div
              class={deck.progressFill}
              style={{
                transform: `scaleX(${Math.min(1, Math.max(0.02, exporter.progress()))})`,
              }}
            />
          </div>
        </div>
      </Show>

      <Show when={exporter.pendingFile()}>
        {(file) => (
          <div class={styles.pendingSave} role="status">
            <span>
              {exporter.touch() ? 'Ready' : 'Saved'} ({formatFileSize(file().blob.size)})
            </span>
            <button
              type="button"
              class={deck.btnSecondary}
              data-test-id="wiw-save-pending"
              onClick={() => {
                void exporter.handleSavePending()
              }}
            >
              {file().label}
            </button>
          </div>
        )}
      </Show>

      <Show when={exporter.statusError()}>
        <p class={styles.fieldError} role="alert">
          {exporter.statusError()}
        </p>
      </Show>
    </div>
  )
}
