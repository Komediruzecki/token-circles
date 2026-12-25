/** The import's template, as it lands in somebody's downloads: under the app's own name. */
import { afterEach, expect, it, vi } from 'vitest'
import { downloadSampleTemplate } from '../sampleTemplate'

afterEach(() => {
  vi.restoreAllMocks()
})

it("saves the template under the app's name", () => {
  const saved: string[] = []
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    saved.push(this.download)
  })
  downloadSampleTemplate()
  expect(saved).toEqual(['token-circles-import-template.csv'])
})
