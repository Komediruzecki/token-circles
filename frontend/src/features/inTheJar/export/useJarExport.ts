import { useExportJobs } from '../../publicCards/export/useExportJobs'
import { copyJarComment, exportJarGif, exportJarPng, exportJarVideo } from './exportJar'
import type { CardShape } from '../../whereItWent/card/shape'
import type { ColumnRenderer } from '../column/types'
import type { JarStore } from '../createJar'

export function useJarExport(opts: {
  store: JarStore
  getRenderer: () => ColumnRenderer
  shape: () => CardShape
}) {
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
        opts.getRenderer(),
        opts.shape(),
        opts.store.isExample(),
        opts.store.eurRegion
      ),
    renderGif: async (onProgress, signal) =>
      await exportJarGif(
        opts.store.input(),
        opts.getRenderer(),
        opts.shape(),
        opts.store.isExample(),
        opts.store.eurRegion,
        onProgress,
        signal
      ),
    renderVideo: async (fmt, onProgress, signal) =>
      await exportJarVideo(
        opts.store.input(),
        opts.getRenderer(),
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
