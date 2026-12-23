import { formatFileSize, useExportJobs } from '../../publicCards/export/useExportJobs'
import { createLoopTimeline } from '../run/timeline'
import { copyRedditComment } from './comment'
import { exportCardGif } from './gif'
import { exportCardPng } from './png'
import { exportCardVideo } from './video'
import type { PendingExportFile } from '../../publicCards/export/useExportJobs'
import type { CardShape } from '../card/shape'
import type { CardStore } from '../createCard'
import type { TrayRenderer } from '../tray/types'

export type PendingFile = PendingExportFile
export { formatFileSize }

export function slugFileName(store: CardStore, ext: string): string {
  const inp = store.input()
  const stamp = inp.realPeriod
    ? inp.period === 'year'
      ? String(inp.realPeriod.year)
      : inp.realPeriod.month
    : inp.period
  return `where-it-went-${stamp}.${ext}`
}

export function useCardExport(opts: {
  store: CardStore
  getRenderer: () => TrayRenderer
  ensureReady?: () => Promise<TrayRenderer>
  shape: () => CardShape
}) {
  const resolveRenderer = async (): Promise<TrayRenderer> => {
    if (opts.ensureReady) return await opts.ensureReady()
    const r = opts.getRenderer()
    await r.waitReady?.()
    return r
  }

  return useExportJobs({
    invalidationKey: () => [
      opts.store.primaryLayout(),
      opts.store.input().theme,
      opts.store.input().display,
      opts.store.input().period,
    ],
    isEmpty: () => opts.store.primaryLayout().isEmpty,
    shape: opts.shape,
    shareTitle: () => 'Where It Went',
    shareText: () => 'Made with Token Circles (tokencircles.com/where-it-went)',
    filename: (ext) => slugFileName(opts.store, ext),
    renderPng: async () => {
      const snapInput = opts.store.input()
      const snapLayout = opts.store.primaryLayout()
      const snapSecondary = opts.store.secondaryLayout()
      const cat = opts.store.faceCatalogue()
      const renderer = await resolveRenderer()
      return await exportCardPng(
        snapInput,
        snapLayout,
        renderer,
        [...cat.faces],
        cat.indexOf,
        opts.shape(),
        snapSecondary
      )
    },
    renderGif: async (onProgress, signal) => {
      const snapInput = opts.store.input()
      const snapLayout = opts.store.primaryLayout()
      const snapSecondary = opts.store.secondaryLayout()
      const cat = opts.store.faceCatalogue()
      const renderer = await resolveRenderer()
      const timeline = createLoopTimeline(
        snapLayout,
        snapSecondary,
        cat.indexOf,
        opts.shape() === 'landscape'
      )
      return await exportCardGif(
        snapInput,
        snapLayout,
        timeline,
        renderer,
        [...cat.faces],
        onProgress,
        signal,
        opts.shape()
      )
    },
    renderVideo: async (fmt, onProgress, signal) => {
      const snapInput = opts.store.input()
      const snapLayout = opts.store.primaryLayout()
      const snapSecondary = opts.store.secondaryLayout()
      const cat = opts.store.faceCatalogue()
      const renderer = await resolveRenderer()
      const timeline = createLoopTimeline(
        snapLayout,
        snapSecondary,
        cat.indexOf,
        opts.shape() === 'landscape'
      )
      return await exportCardVideo(
        snapInput,
        snapLayout,
        timeline,
        renderer,
        [...cat.faces],
        fmt,
        onProgress,
        signal,
        opts.shape()
      )
    },
    copyComment: async () =>
      await copyRedditComment(
        opts.store.input(),
        opts.store.primaryLayout(),
        opts.store.isExample()
      ),
  })
}
