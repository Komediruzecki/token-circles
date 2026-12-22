import { createEffect, createMemo, createSignal, on, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, onRadioGroupKey } from '../../../components/deck/DeckParts'
import { saveFile, shareOrSave } from '../../../core/shareFile'
import { isTouchPrimary } from '../../../utils/dialogFocus'
import { copyRedditComment } from '../export/comment'
import { exportCardGif } from '../export/gif'
import { exportCardPng } from '../export/png'
import { detectVideoFormat, exportCardVideo } from '../export/video'
import { createLoopTimeline } from '../tray/timeline'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'
import type { TrayRenderer } from '../tray/types'

interface PendingFile {
  blob: Blob
  filename: string
  label: string
}

function slugFileName(store: CardStore, ext: string): string {
  const inp = store.input()
  const stamp = inp.realPeriod
    ? inp.period === 'year'
      ? String(inp.realPeriod.year)
      : inp.realPeriod.month
    : inp.period
  return `where-it-went-${stamp}.${ext}`
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function ExportBar(props: {
  store: CardStore
  getRenderer: () => TrayRenderer
  playing: boolean
  reducedMotion: boolean
  onTogglePlay: () => void
}) {
  const [busyKind, setBusyKind] = createSignal<'png' | 'gif' | 'video' | null>(null)
  const [progress, setProgress] = createSignal(0)
  const [statusError, setStatusError] = createSignal<string | null>(null)
  const [copied, setCopied] = createSignal(false)
  const [pendingFile, setPendingFile] = createSignal<PendingFile | null>(null)
  let activeAbort: AbortController | null = null

  const videoFormat = createMemo(() => detectVideoFormat())
  const touch = createMemo(() => isTouchPrimary())
  const inp = () => props.store.input()

  // Clear stale completed download notice whenever card input changes
  createEffect(
    on(
      () => [props.store.primaryLayout(), inp().theme, inp().display, inp().period],
      () => {
        setPendingFile(null)
        setStatusError(null)
      },
      { defer: true }
    )
  )

  const cancelExport = () => {
    activeAbort?.abort()
    activeAbort = null
    setBusyKind(null)
    setProgress(0)
  }

  const handlePng = async () => {
    setStatusError(null)
    setPendingFile(null)
    setBusyKind('png')
    try {
      const snapInput = props.store.input()
      const snapLayout = props.store.primaryLayout()
      const cat = props.store.faceCatalogue()
      const snapFaces = [...cat.faces]
      const blob = await exportCardPng(
        snapInput,
        snapLayout,
        props.getRenderer(),
        snapFaces,
        cat.indexOf
      )
      const filename = slugFileName(props.store, 'png')
      if (touch()) {
        try {
          await shareOrSave(blob, filename, {
            title: 'Where It Went',
            text: 'Made with Token Circles (tokencircles.com/where-it-went)',
          })
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            setPendingFile({ blob, filename, label: 'Save PNG' })
            return
          }
          saveFile(blob, filename)
        }
      } else {
        saveFile(blob, filename)
      }
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not export PNG.')
    } finally {
      setBusyKind(null)
    }
  }

  const handleGif = async () => {
    setStatusError(null)
    setPendingFile(null)
    const ac = new AbortController()
    activeAbort = ac
    setBusyKind('gif')
    setProgress(0.02)
    try {
      const snapInput = props.store.input()
      const snapLayout = props.store.primaryLayout()
      const snapSecondary = props.store.secondaryLayout()
      const cat = props.store.faceCatalogue()
      const snapFaces = [...cat.faces]
      const timeline = createLoopTimeline(snapLayout, snapSecondary, cat.indexOf)
      const blob = await exportCardGif(
        snapInput,
        snapLayout,
        timeline,
        props.getRenderer(),
        snapFaces,
        setProgress,
        ac.signal
      )
      const filename = slugFileName(props.store, 'gif')
      if (touch()) {
        // User gesture expires after multi-second encode on mobile; offer an immediate tap to save.
        setPendingFile({ blob, filename, label: 'Save GIF' })
      } else {
        saveFile(blob, filename)
        setPendingFile({ blob, filename, label: 'Save GIF again' })
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setStatusError(err instanceof Error ? err.message : 'Could not export GIF.')
    } finally {
      if (activeAbort === ac) activeAbort = null
      setBusyKind(null)
      setProgress(0)
    }
  }

  const handleVideo = async () => {
    const fmt = videoFormat()
    if (!fmt) return
    setStatusError(null)
    setPendingFile(null)
    const ac = new AbortController()
    activeAbort = ac
    setBusyKind('video')
    setProgress(0.01)
    try {
      const snapInput = props.store.input()
      const snapLayout = props.store.primaryLayout()
      const snapSecondary = props.store.secondaryLayout()
      const cat = props.store.faceCatalogue()
      const snapFaces = [...cat.faces]
      const timeline = createLoopTimeline(snapLayout, snapSecondary, cat.indexOf)
      const blob = await exportCardVideo(
        snapInput,
        snapLayout,
        timeline,
        props.getRenderer(),
        snapFaces,
        fmt,
        setProgress,
        ac.signal
      )
      const filename = slugFileName(props.store, fmt.ext)
      if (touch()) {
        setPendingFile({ blob, filename, label: `Save ${fmt.label}` })
      } else {
        saveFile(blob, filename)
        setPendingFile({ blob, filename, label: `Save ${fmt.label} again` })
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setStatusError(err instanceof Error ? err.message : `Could not export ${fmt.label}.`)
    } finally {
      if (activeAbort === ac) activeAbort = null
      setBusyKind(null)
      setProgress(0)
    }
  }

  const handleSavePending = async () => {
    const file = pendingFile()
    if (!file) return
    try {
      if (touch()) {
        await shareOrSave(file.blob, file.filename, {
          title: 'Where It Went',
          text: 'Made with Token Circles (tokencircles.com/where-it-went)',
        })
      } else {
        saveFile(file.blob, file.filename)
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      saveFile(file.blob, file.filename)
    }
  }

  const handleCopyComment = async () => {
    const ok = await copyRedditComment(
      props.store.input(),
      props.store.primaryLayout(),
      props.store.isExample()
    )
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2400)
    } else {
      setStatusError('Clipboard access was blocked by the browser.')
    }
  }

  const mp4First = () => videoFormat()?.ext === 'mp4'
  const busy = () => busyKind() !== null
  const isEmpty = () => props.store.primaryLayout().isEmpty
  const exportDisabled = () => busy() || isEmpty()

  return (
    <div class={styles.exportBar}>
      <div class={styles.styleControls}>
        <div
          class={deck.chipRow}
          role="radiogroup"
          aria-label="Card theme"
          onKeyDown={onRadioGroupKey(
            ['dark', 'light'] as const,
            () => inp().theme,
            (next) => {
              props.store.setTheme(next)
            }
          )}
        >
          <button
            type="button"
            role="radio"
            aria-checked={inp().theme === 'dark'}
            data-test-id="wiw-theme-dark"
            class={deck.chip}
            classList={{ [deck.chipOn]: inp().theme === 'dark' }}
            onClick={() => {
              props.store.setTheme('dark')
            }}
          >
            <DeckGlyph name="moon" size={14} />
            Orbit Dark
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={inp().theme === 'light'}
            data-test-id="wiw-theme-light"
            class={deck.chip}
            classList={{ [deck.chipOn]: inp().theme === 'light' }}
            onClick={() => {
              props.store.setTheme('light')
            }}
          >
            <DeckGlyph name="sun" size={14} />
            Dawn Light
          </button>
        </div>

        <div
          class={deck.chipRow}
          role="radiogroup"
          aria-label="Amounts or shares"
          onKeyDown={onRadioGroupKey(
            ['amounts', 'shares'] as const,
            () => inp().display,
            (next) => {
              props.store.setDisplay(next)
            }
          )}
        >
          <button
            type="button"
            role="radio"
            aria-checked={inp().display === 'amounts'}
            data-test-id="wiw-display-amounts"
            class={deck.chip}
            classList={{ [deck.chipOn]: inp().display === 'amounts' }}
            onClick={() => {
              props.store.setDisplay('amounts')
            }}
          >
            Amounts
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={inp().display === 'shares'}
            data-test-id="wiw-display-shares"
            class={deck.chip}
            classList={{ [deck.chipOn]: inp().display === 'shares' }}
            onClick={() => {
              props.store.setDisplay('shares')
            }}
          >
            Shares only
          </button>
        </div>
      </div>

      <div class={styles.actionRow}>
        <button
          type="button"
          class={deck.btnPrimary}
          data-test-id="wiw-export-png"
          disabled={exportDisabled()}
          onClick={() => {
            void handlePng()
          }}
        >
          <DeckGlyph name="download" size={16} />
          {busyKind() === 'png' ? 'Rendering PNG...' : touch() ? 'Share PNG' : 'Download PNG'}
        </button>

        <Show when={!props.reducedMotion}>
          <button
            type="button"
            class={deck.btnSecondary}
            data-test-id="wiw-play"
            disabled={exportDisabled()}
            onClick={props.onTogglePlay}
          >
            <DeckGlyph name={props.playing ? 'stop' : 'play'} size={15} />
            {props.playing ? 'Stop' : 'Play'}
          </button>
        </Show>

        <Show
          when={mp4First()}
          fallback={
            <>
              <button
                type="button"
                class={deck.btnSecondary}
                data-test-id="wiw-export-gif"
                disabled={exportDisabled()}
                onClick={() => {
                  void handleGif()
                }}
              >
                GIF
              </button>
              <Show when={videoFormat()}>
                {(fmt) => (
                  <button
                    type="button"
                    class={deck.btnSecondary}
                    data-test-id="wiw-export-video"
                    disabled={exportDisabled()}
                    onClick={() => {
                      void handleVideo()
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
            disabled={exportDisabled()}
            onClick={() => {
              void handleVideo()
            }}
          >
            MP4
          </button>
          <button
            type="button"
            class={deck.btnSecondary}
            data-test-id="wiw-export-gif"
            disabled={exportDisabled()}
            onClick={() => {
              void handleGif()
            }}
          >
            GIF
          </button>
        </Show>

        <button
          type="button"
          class={deck.btnSecondary}
          data-test-id="wiw-copy-comment"
          disabled={isEmpty()}
          onClick={() => {
            void handleCopyComment()
          }}
        >
          <DeckGlyph name={copied() ? 'check' : 'copy'} size={15} />
          {copied() ? 'Copied' : 'Copy comment'}
        </button>
      </div>

      <Show when={busyKind() === 'gif' || busyKind() === 'video'}>
        <div class={styles.exportProgress}>
          <div class={styles.exportProgressMeta}>
            <span>
              {busyKind() === 'gif'
                ? `Encoding 8 s GIF (${Math.round(progress() * 100)}%)`
                : `Recording 8 s ${videoFormat()?.label ?? 'video'} (${Math.round(progress() * 100)}%)`}
            </span>
            <button type="button" class={styles.textLink} onClick={cancelExport}>
              Cancel
            </button>
          </div>
          <div class={deck.progress}>
            <div
              class={deck.progressFill}
              style={{ transform: `scaleX(${Math.min(1, Math.max(0.02, progress()))})` }}
            />
          </div>
        </div>
      </Show>

      <Show when={pendingFile()}>
        {(file) => (
          <div class={styles.pendingSave} role="status">
            <span>
              {touch() ? 'Ready' : 'Saved'} ({formatFileSize(file().blob.size)})
            </span>
            <button
              type="button"
              class={deck.btnSecondary}
              data-test-id="wiw-save-pending"
              onClick={() => {
                void handleSavePending()
              }}
            >
              {file().label}
            </button>
          </div>
        )}
      </Show>

      <Show when={statusError()}>
        <p class={styles.fieldError} role="alert">
          {statusError()}
        </p>
      </Show>
    </div>
  )
}
