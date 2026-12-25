import { useExportJobs } from '../../publicCards/export/useExportJobs'
import { copyJarComment, exportJarGif, exportJarPng, exportJarVideo } from './exportJar'
import type { CardShape } from '../../whereItWent/card/shape'
import type { ColumnRenderer } from '../column/types'
import type { JarStore } from '../createJar'

export function useJarExport(opts: {
  store: JarStore
  getRenderer: () => ColumnRenderer
  ensureReady?: () => Promise<ColumnRenderer>
  getAnimationRenderer?: () => ColumnRenderer
  ensureAnimationReady?: () => Promise<ColumnRenderer>
  shape: () => CardShape
}) {
  const resolveRenderer = async (): Promise<ColumnRenderer> => {
    if (opts.ensureReady) return await opts.ensureReady()
    const r = opts.getRenderer()
    await r.waitReady?.()
    return r
  }

  const resolveAnimationRenderer = async (): Promise<ColumnRenderer> => {
    if (opts.ensureAnimationReady) return await opts.ensureAnimationReady()
    if (opts.getAnimationRenderer) {
      const r = opts.getAnimationRenderer()
      await r.waitReady?.()
      return r
    }
    return await resolveRenderer()
  }

  return useExportJobs({
    invalidationKey: () => [
      opts.store.primaryLayout(),
      opts.store.input().theme,
      opts.store.input().display,
      opts.store.input().goods,
      opts.store.input().priceOverrides,
      opts.store.input().customGood,
      opts.store.input().showSpendingRow,
    ],
    isEmpty: () => opts.store.primaryLayout().isEmpty,
    shape: opts.shape,
    shareTitle: () => 'In the Jar',
    shareText: () => opts.store.copy().shareText,
    filename: (ext) => `${opts.store.copy().fileSlug}.${ext}`,
    renderPng: async () =>
      await exportJarPng(
        opts.store.input(),
        await resolveRenderer(),
        opts.shape(),
        opts.store.isExample(),
        opts.store.eurRegion
      ),
    renderGif: async (onProgress, signal) =>
      await exportJarGif(
        opts.store.input(),
        await resolveAnimationRenderer(),
        opts.shape(),
        opts.store.isExample(),
        opts.store.eurRegion,
        onProgress,
        signal
      ),
    renderVideo: async (fmt, onProgress, signal) =>
      await exportJarVideo(
        opts.store.input(),
        await resolveAnimationRenderer(),
        opts.shape(),
        opts.store.isExample(),
        opts.store.eurRegion,
        fmt,
        onProgress,
        signal
      ),
    copyComment: async () => await copyJarComment(opts.store.copy().redditComment),
  })
}
