import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, onRadioGroupKey } from '../../../components/deck/DeckParts'
import { formatFileSize, useCardExport } from '../export/useCardExport'
import styles from '../WhereItWent.module.css'
import type { CardShape } from '../card/shape'
import type { CardStore } from '../createCard'
import type { TrayRenderer } from '../tray/types'

/**
 * Mobile Share bottom sheet: renders a finished PNG immediately on open (and 150ms after shape or
 * card changes) so tapping Share PNG invokes `navigator.share` synchronously inside the gesture.
 * Defaults to feed-native 4:5 portrait (`1080 x 1350`) with a Landscape (`2400 x 1800`) toggle.
 */
export function ShareSheet(props: { store: CardStore; getRenderer: () => TrayRenderer }) {
  const [shape, setShape] = createSignal<CardShape>('portrait')
  const [previewUrl, setPreviewUrl] = createSignal<string | null>(null)
  const [previewBlob, setPreviewBlob] = createSignal<Blob | null>(null)
  const [rendering, setRendering] = createSignal(false)
  const [renderError, setRenderError] = createSignal<string | null>(null)

  const exporter = useCardExport({
    store: props.store,
    getRenderer: props.getRenderer,
    shape,
  })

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
      const blob = await exporter.renderPngBlob()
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
      () => [
        shape(),
        props.store.primaryLayout(),
        props.store.input().theme,
        props.store.input().display,
        props.store.input().period,
        props.store.input().currency,
      ],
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

  return (
    <div class={styles.shareSheetBody}>
      <div
        class={styles.sharePreviewFrame}
        classList={{ [styles.sharePreviewLandscape]: shape() === 'landscape' }}
      >
        <Show
          when={previewUrl()}
          fallback={
            <span class={styles.sharePreviewLoading}>
              {rendering() ? 'Rendering card...' : 'Preview ready shortly'}
            </span>
          }
        >
          {(url) => (
            <img
              src={url()}
              alt="Finished Where It Went card preview"
              class={styles.sharePreviewImg}
            />
          )}
        </Show>
      </div>

      <div
        class={deck.chipRow}
        role="radiogroup"
        aria-label="Card shape"
        onKeyDown={onRadioGroupKey(
          ['portrait', 'landscape'] as const,
          () => shape(),
          (next) => {
            setShape(next)
          }
        )}
      >
        <button
          type="button"
          role="radio"
          aria-checked={shape() === 'portrait'}
          data-test-id="wiw-shape-portrait"
          class={deck.chip}
          classList={{ [deck.chipOn]: shape() === 'portrait' }}
          onClick={() => setShape('portrait')}
        >
          Portrait
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={shape() === 'landscape'}
          data-test-id="wiw-shape-landscape"
          class={deck.chip}
          classList={{ [deck.chipOn]: shape() === 'landscape' }}
          onClick={() => setShape('landscape')}
        >
          Landscape
        </button>
      </div>

      <div class={styles.shareActions}>
        <button
          type="button"
          class={`${deck.btnPrimary} ${styles.sharePrimaryBtn}`}
          data-test-id="wiw-export-png"
          disabled={exporter.exportDisabled() || rendering() || previewBlob() === null}
          onClick={() => {
            const blob = previewBlob()
            if (blob) void exporter.handlePng(blob)
          }}
        >
          <DeckGlyph name={exporter.touch() ? 'share' : 'download'} size={16} />
          {exporter.busyKind() === 'png' || rendering()
            ? 'Rendering PNG...'
            : exporter.touch()
              ? 'Share PNG'
              : 'Download PNG'}
        </button>

        <div class={styles.shareSecondaryRow}>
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

      <Show when={renderError() || exporter.statusError()}>
        <p class={styles.fieldError} role="alert">
          {renderError() ?? exporter.statusError()}
        </p>
      </Show>
    </div>
  )
}
