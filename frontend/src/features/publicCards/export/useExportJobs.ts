import { createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js'
import { saveFile, shareOrSave } from '../../../core/shareFile'
import { isTouchPrimary } from '../../../utils/dialogFocus'
import { detectVideoFormat } from '../../whereItWent/export/video'
import type { CardShape } from '../../whereItWent/card/shape'
import type { VideoFormat } from '../../whereItWent/export/video'

export interface PendingExportFile {
  blob: Blob
  filename: string
  label: string
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export interface ExportJobAdapter {
  /** Reactive key whose change clears any pending file and error notice. */
  invalidationKey: () => unknown
  isEmpty: () => boolean
  shape: () => CardShape
  shareTitle: () => string
  shareText: () => string
  filename: (ext: string) => string
  renderPng: () => Promise<Blob>
  renderGif: (onProgress: (ratio: number) => void, signal: AbortSignal) => Promise<Blob>
  renderVideo: (
    format: VideoFormat,
    onProgress: (ratio: number) => void,
    signal: AbortSignal
  ) => Promise<Blob>
  copyComment: () => Promise<boolean>
}

export function useExportJobs(adapter: ExportJobAdapter) {
  const [busyKind, setBusyKind] = createSignal<'png' | 'gif' | 'video' | null>(null)
  const [progress, setProgress] = createSignal(0)
  const [statusError, setStatusError] = createSignal<string | null>(null)
  const [copied, setCopied] = createSignal(false)
  const [pendingFile, setPendingFile] = createSignal<PendingExportFile | null>(null)
  let activeAbort: AbortController | null = null

  const videoFormat = createMemo(() => detectVideoFormat())
  const touch = createMemo(() => isTouchPrimary())

  createEffect(
    on(
      () => [adapter.invalidationKey(), adapter.shape()],
      () => {
        setPendingFile(null)
        setStatusError(null)
      },
      { defer: true }
    )
  )

  onCleanup(() => {
    activeAbort?.abort()
    activeAbort = null
  })

  const cancelExport = () => {
    activeAbort?.abort()
    activeAbort = null
    setBusyKind(null)
    setProgress(0)
  }

  const deliverFile = async (blob: Blob, filename: string, fallbackLabel: string) => {
    if (touch()) {
      try {
        await shareOrSave(blob, filename, {
          title: adapter.shareTitle(),
          text: adapter.shareText(),
        })
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setPendingFile({ blob, filename, label: fallbackLabel })
          return
        }
        saveFile(blob, filename)
      }
    } else {
      saveFile(blob, filename)
    }
  }

  const handlePng = async (prebuiltBlob?: Blob | null) => {
    setStatusError(null)
    setPendingFile(null)
    const filename = adapter.filename('png')
    if (prebuiltBlob) {
      await deliverFile(prebuiltBlob, filename, 'Save PNG')
      return
    }
    setBusyKind('png')
    try {
      const blob = await adapter.renderPng()
      await deliverFile(blob, filename, 'Save PNG')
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
      const blob = await adapter.renderGif(setProgress, ac.signal)
      const filename = adapter.filename('gif')
      if (touch()) {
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
      const blob = await adapter.renderVideo(fmt, setProgress, ac.signal)
      const filename = adapter.filename(fmt.ext)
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
          title: adapter.shareTitle(),
          text: adapter.shareText(),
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
    const ok = await adapter.copyComment()
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2400)
    } else {
      setStatusError('Clipboard access was blocked by the browser.')
    }
  }

  const mp4First = () => videoFormat()?.ext === 'mp4'
  const busy = () => busyKind() !== null
  const isEmpty = () => adapter.isEmpty()
  const exportDisabled = () => busy() || isEmpty()

  return {
    busyKind,
    progress,
    statusError,
    copied,
    pendingFile,
    videoFormat,
    touch,
    mp4First,
    busy,
    isEmpty,
    exportDisabled,
    cancelExport,
    renderPngBlob: adapter.renderPng,
    handlePng,
    handleGif,
    handleVideo,
    handleSavePending,
    handleCopyComment,
  }
}

export type ExportJobs = ReturnType<typeof useExportJobs>
