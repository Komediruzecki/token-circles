import { afterEach, describe, expect, it } from 'vitest'
import { lockDocumentScroll } from '../scrollLock'

afterEach(() => {
  document.documentElement.style.overflow = ''
})

describe('lockDocumentScroll', () => {
  it('locks and restores the prior inline overflow', () => {
    document.documentElement.style.overflow = 'auto'
    const release = lockDocumentScroll()
    expect(document.documentElement.style.overflow).toBe('hidden')
    release()
    expect(document.documentElement.style.overflow).toBe('auto')
  })

  it('restores overflow when overlapping locks release out of order', () => {
    document.documentElement.style.overflow = 'clip'
    const first = lockDocumentScroll()
    const second = lockDocumentScroll()
    expect(document.documentElement.style.overflow).toBe('hidden')
    first()
    expect(document.documentElement.style.overflow).toBe('hidden')
    second()
    expect(document.documentElement.style.overflow).toBe('clip')
  })

  it('ignores duplicate calls to the same release function', () => {
    const first = lockDocumentScroll()
    const second = lockDocumentScroll()
    first()
    first()
    expect(document.documentElement.style.overflow).toBe('hidden')
    second()
    expect(document.documentElement.style.overflow).toBe('')
  })
})
