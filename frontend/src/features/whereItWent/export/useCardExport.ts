import { createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js'
import { saveFile, shareOrSave } from '../../../core/shareFile'
import { isTouchPrimary } from '../../../utils/dialogFocus'
import { createLoopTimeline } from '../tray/timeline'
import { copyRedditComment } from './comment'
import { exportCardGif } from './gif'
import { exportCardPng } from './png'
import { detectVideoFormat, exportCardVideo } from './video'
import type { CardShape } from '../card/shape'
import type { CardStore } from '../createCard'
import type { TrayRenderer } from '../tray/types'

export interface PendingFile {
  blob: Blob
  filename: string
  label: string
}

export function slugFileName(store: CardStore, ext: string): string {
  const inp = store.input()
  const stamp = inp.realPeriod
    ? inp.period === 'year'
      ? String(inp.realPeriod.year)
      : inp.realPeriod.month
    : inp.period
  return `where-it-went-${stamp}.${ext}`
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function useCardExport(opts: {
  store: CardStore
  getRenderer: () => TrayRenderer
  shape: () => CardShape
}) {
  const [busyKind, setBusyKind] = createSignal<'png' | 'gif' | 'video' | null>(null)
  const [progress, setProgress] = createSignal(0)
  const [statusError, setStatusError] = createSignal<string | null>(null)
  const [copied, setCopied] = createSignal(false)
  const [pendingFile, setPendingFile] = createSignal<PendingFile | null>(null)
  let activeAbort: AbortController | null = null

  const videoFormat = createMemo(() => detectVideoFormat())
  const touch = createMemo(() => isTouchPrimary())

  createEffect(
    on(
      () => [
        opts.store.primaryLayout(),
        opts.store.input().theme,
        opts.store.input().display,
        opts.store.input().period,
        opts.shape(),
      ],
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

  const renderPngBlob = async (): Promise<Blob> => {
    const snapInput = opts.store.input()
    const snapLayout = opts.store.primaryLayout()
    const cat = opts.store.faceCatalogue()
    const snapFaces = [...cat.faces]
    return await exportCardPng(
      snapInput,
      snapLayout,
      opts.getRenderer(),
      snapFaces,
      cat.indexOf,
      opts.shape()
    )
  }

  const deliverFile = async (blob: Blob, filename: string, fallbackLabel: string) => {
    if (touch()) {
      try {
        await shareOrSave(blob, filename, {
          title: 'Where It Went',
          text: 'Made with Token Circles (tokencircles.com/where-it-went)',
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
    const filename = slugFileName(opts.store, 'png')
    if (prebuiltBlob) {
      await deliverFile(prebuiltBlob, filename, 'Save PNG')
      return
    }
    setBusyKind('png')
    try {
      const blob = await renderPngBlob()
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
      const snapInput = opts.store.input()
      const snapLayout = opts.store.primaryLayout()
      const snapSecondary = opts.store.secondaryLayout()
      const cat = opts.store.faceCatalogue()
      const snapFaces = [...cat.faces]
      const timeline = createLoopTimeline(snapLayout, snapSecondary, cat.indexOf)
      const blob = await exportCardGif(
        snapInput,
        snapLayout,
        timeline,
        opts.getRenderer(),
        snapFaces,
        setProgress,
        ac.signal,
        opts.shape()
      )
      const filename = slugFileName(opts.store, 'gif')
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
      const snapInput = opts.store.input()
      const snapLayout = opts.store.primaryLayout()
      const snapSecondary = opts.store.secondaryLayout()
      const cat = opts.store.faceCatalogue()
      const snapFaces = [...cat.faces]
      const timeline = createLoopTimeline(snapLayout, snapSecondary, cat.indexOf)
      const blob = await exportCardVideo(
        snapInput,
        snapLayout,
        timeline,
        opts.getRenderer(),
        snapFaces,
        fmt,
        setProgress,
        ac.signal,
        opts.shape()
      )
      const filename = slugFileName(opts.store, fmt.ext)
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
      opts.store.input(),
      opts.store.primaryLayout(),
      opts.store.isExample()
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
  const isEmpty = () => opts.store.primaryLayout().isEmpty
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
    renderPngBlob,
    handlePng,
    handleGif,
    handleVideo,
    handleSavePending,
    handleCopyComment,
  }
}
