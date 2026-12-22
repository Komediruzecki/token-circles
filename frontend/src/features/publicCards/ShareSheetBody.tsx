import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js'
import deck from '../../components/deck/Deck.module.css'
import { DeckGlyph, onRadioGroupKey } from '../../components/deck/DeckParts'
import styles from '../whereItWent/WhereItWent.module.css'
import { formatFileSize } from './export/useExportJobs'
import type { CardShape } from '../whereItWent/card/shape'
import type { ExportJobs } from './export/useExportJobs'

/**
 * Shared mobile Share bottom sheet body: renders a finished PNG immediately on open (and 150ms
 * after shape or card changes) so tapping Share PNG invokes `navigator.share` synchronously inside
 * the gesture. Defaults to feed-native 4:5 portrait with a 4:3 landscape toggle.
 */
export function ShareSheetBody(props: {
  testIdPrefix: string
  previewAlt: string
  shape: CardShape
  setShape: (next: CardShape) => void
  previewKey: () => unknown
  exporter: ExportJobs
}) {
  const [previewUrl, setPreviewUrl] = createSignal<string | null>(null)
  const [previewBlob, setPreviewBlob] = createSignal<Blob | null>(null)
  const [rendering, setRendering] = createSignal(false)
  const [renderError, setRenderError] = createSignal<string | null>(null)

  let renderSeq = 0
  let renderTimer: ReturnType<typeof setTimeout> | undefined

  const revokePreview = (url: string | null) => {
    if (url && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url)
    }
  }

  const paintPreview = async () => {
    const seq = ++renderSeq
    setRendering(true)
    setRenderError(null)
    try {
      const blob = await props.exporter.renderPngBlob()
      if (seq !== renderSeq) return
      const nextUrl = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : null
      const prev = previewUrl()
      setPreviewBlob(blob)
      setPreviewUrl(nextUrl)
      revokePreview(prev)
    } catch (err) {
      if (seq !== renderSeq) return
      setPreviewBlob(null)
      setRenderError(err instanceof Error ? err.message : 'Could not render preview.')
    } finally {
      if (seq === renderSeq) setRendering(false)
    }
  }

  createEffect(
    on(
      () => [props.shape, props.previewKey()],
      (_cur, prev) => {
        if (renderTimer !== undefined) clearTimeout(renderTimer)
        setPreviewBlob(null)
        setRenderError(null)
        if (prev === undefined) {
          void paintPreview()
        } else {
          renderTimer = setTimeout(() => {
            void paintPreview()
          }, 150)
        }
      }
    )
  )

  onCleanup(() => {
    renderSeq += 1
    if (renderTimer !== undefined) clearTimeout(renderTimer)
    revokePreview(previewUrl())
  })

  const tid = (suffix: string) => `${props.testIdPrefix}-${suffix}`

  return (
    <div class={styles.shareSheetBody}>
      <div
        class={styles.sharePreviewFrame}
        classList={{ [styles.sharePreviewLandscape]: props.shape === 'landscape' }}
      >
        <Show
          when={previewUrl()}
          fallback={
            <span class={styles.sharePreviewLoading}>
              {rendering() ? 'Rendering card...' : 'Preview ready shortly'}
            </span>
          }
        >
          {(url) => <img src={url()} alt={props.previewAlt} class={styles.sharePreviewImg} />}
        </Show>
      </div>

      <div
        class={deck.chipRow}
        role="radiogroup"
        aria-label="Card shape"
        onKeyDown={onRadioGroupKey(
          ['portrait', 'landscape'] as const,
          () => props.shape,
          (next) => {
            props.setShape(next)
          }
        )}
      >
        <button
          type="button"
          role="radio"
          aria-checked={props.shape === 'portrait'}
          data-test-id={tid('shape-portrait')}
          class={deck.chip}
          classList={{ [deck.chipOn]: props.shape === 'portrait' }}
          onClick={() => {
            props.setShape('portrait')
          }}
        >
          Portrait
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={props.shape === 'landscape'}
          data-test-id={tid('shape-landscape')}
          class={deck.chip}
          classList={{ [deck.chipOn]: props.shape === 'landscape' }}
          onClick={() => {
            props.setShape('landscape')
          }}
        >
          Landscape
        </button>
      </div>

      <div class={styles.shareActions}>
        <button
          type="button"
          class={`${deck.btnPrimary} ${styles.sharePrimaryBtn}`}
          data-test-id={tid('export-png')}
          disabled={props.exporter.exportDisabled() || rendering() || previewBlob() === null}
          onClick={() => {
            const blob = previewBlob()
            if (blob) void props.exporter.handlePng(blob)
          }}
        >
          <DeckGlyph name={props.exporter.touch() ? 'share' : 'download'} size={16} />
          {props.exporter.busyKind() === 'png' || rendering()
            ? 'Rendering PNG...'
            : props.exporter.touch()
              ? 'Share PNG'
              : 'Download PNG'}
        </button>

        <div class={styles.shareSecondaryRow}>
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

      <Show when={renderError() || props.exporter.statusError()}>
        <p class={styles.fieldError} role="alert">
          {renderError() ?? props.exporter.statusError()}
        </p>
      </Show>
    </div>
  )
}
