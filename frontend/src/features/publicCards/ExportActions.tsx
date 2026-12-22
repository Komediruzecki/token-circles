import { Show } from 'solid-js'
import deck from '../../components/deck/Deck.module.css'
import { DeckGlyph } from '../../components/deck/DeckParts'
import styles from '../whereItWent/WhereItWent.module.css'
import { formatFileSize } from './export/useExportJobs'
import type { ExportJobs } from './export/useExportJobs'

/** Shared desktop action row + progress bar + pending save + error line for public cards. */
export function ExportActions(props: {
  testIdPrefix: string
  exporter: ExportJobs
  playing: boolean
  reducedMotion: boolean
  playLabel?: string
  stopLabel?: string
  onTogglePlay: () => void
}) {
  const tid = (suffix: string) => `${props.testIdPrefix}-${suffix}`

  return (
    <>
      <div class={styles.actionRow}>
        <button
          type="button"
          class={deck.btnPrimary}
          data-test-id={tid('export-png')}
          disabled={props.exporter.exportDisabled()}
          onClick={() => {
            void props.exporter.handlePng()
          }}
        >
          <DeckGlyph name="download" size={16} />
          {props.exporter.busyKind() === 'png'
            ? 'Rendering PNG...'
            : props.exporter.touch()
              ? 'Share PNG'
              : 'Download PNG'}
        </button>

        <Show when={!props.reducedMotion}>
          <button
            type="button"
            class={deck.btnSecondary}
            data-test-id={tid('play')}
            disabled={props.exporter.exportDisabled()}
            onClick={props.onTogglePlay}
          >
            <DeckGlyph name={props.playing ? 'stop' : 'play'} size={15} />
            {props.playing ? (props.stopLabel ?? 'Stop') : (props.playLabel ?? 'Play')}
          </button>
        </Show>

        <Show
          when={props.exporter.mp4First()}
          fallback={
            <>
              <button
                type="button"
                class={deck.btnSecondary}
                data-test-id={tid('export-gif')}
                disabled={props.exporter.exportDisabled()}
                onClick={() => {
                  void props.exporter.handleGif()
                }}
              >
                GIF
              </button>
              <Show when={props.exporter.videoFormat()}>
                {(fmt) => (
                  <button
                    type="button"
                    class={deck.btnSecondary}
                    data-test-id={tid('export-video')}
                    disabled={props.exporter.exportDisabled()}
                    onClick={() => {
                      void props.exporter.handleVideo()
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
            data-test-id={tid('export-video')}
            disabled={props.exporter.exportDisabled()}
            onClick={() => {
              void props.exporter.handleVideo()
            }}
          >
            MP4
          </button>
          <button
            type="button"
            class={deck.btnSecondary}
            data-test-id={tid('export-gif')}
            disabled={props.exporter.exportDisabled()}
            onClick={() => {
              void props.exporter.handleGif()
            }}
          >
            GIF
          </button>
        </Show>

        <button
          type="button"
          class={deck.btnSecondary}
          data-test-id={tid('copy-comment')}
          disabled={props.exporter.isEmpty()}
          onClick={() => {
            void props.exporter.handleCopyComment()
          }}
        >
          <DeckGlyph name={props.exporter.copied() ? 'check' : 'copy'} size={15} />
          {props.exporter.copied() ? 'Copied' : 'Copy comment'}
        </button>
      </div>

      <Show when={props.exporter.busyKind() === 'gif' || props.exporter.busyKind() === 'video'}>
        <div class={styles.exportProgress}>
          <div class={styles.exportProgressMeta}>
            <span>
              {props.exporter.busyKind() === 'gif'
                ? `Encoding 8 s GIF (${Math.round(props.exporter.progress() * 100)}%)`
                : `Recording 8 s ${props.exporter.videoFormat()?.label ?? 'video'} (${Math.round(props.exporter.progress() * 100)}%)`}
            </span>
            <button type="button" class={styles.textLink} onClick={props.exporter.cancelExport}>
              Cancel
            </button>
          </div>
          <div class={deck.progress}>
            <div
              class={deck.progressFill}
              style={{
                transform: `scaleX(${Math.min(1, Math.max(0.02, props.exporter.progress()))})`,
              }}
            />
          </div>
        </div>
      </Show>

      <Show when={props.exporter.pendingFile()}>
        {(file) => (
          <div class={styles.pendingSave} role="status">
            <span>
              {props.exporter.touch() ? 'Ready' : 'Saved'} ({formatFileSize(file().blob.size)})
            </span>
            <button
              type="button"
              class={deck.btnSecondary}
              data-test-id={tid('save-pending')}
              onClick={() => {
                void props.exporter.handleSavePending()
              }}
            >
              {file().label}
            </button>
          </div>
        )}
      </Show>

      <Show when={props.exporter.statusError()}>
        <p class={styles.fieldError} role="alert">
          {props.exporter.statusError()}
        </p>
      </Show>
    </>
  )
}
