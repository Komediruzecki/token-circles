import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStorageMode, STORAGE_MODE_KEY } from '../storage/storageFactory'
import { startAgainWhenStorageMoved } from '../storageMovedElsewhere'

/** The setting changed by another tab: the value is there, and this tab hears of it. */
function movedByAnotherTab(mode: 'serverless' | 'self-hosted'): void {
  const oldValue = localStorage.getItem(STORAGE_MODE_KEY)
  localStorage.setItem(STORAGE_MODE_KEY, mode)
  window.dispatchEvent(
    new StorageEvent('storage', { key: STORAGE_MODE_KEY, oldValue, newValue: mode })
  )
}

const comeBack = () => window.dispatchEvent(new Event('focus'))

describe('a tab whose data another tab moved', () => {
  const startAgain = vi.fn()
  let stop: () => void

  beforeEach(() => {
    startAgain.mockClear()
    setStorageMode('self-hosted')
    stop = startAgainWhenStorageMoved(startAgain)
  })
  afterEach(() => {
    stop()
    localStorage.removeItem(STORAGE_MODE_KEY)
  })

  it('starts again when the person comes back to it, not before', () => {
    movedByAnotherTab('serverless')
    expect(startAgain).not.toHaveBeenCalled()
    comeBack()
    expect(startAgain).toHaveBeenCalledTimes(1)
  })

  it('comes back on a phone, which says it by the page being seen again', () => {
    movedByAnotherTab('serverless')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(startAgain).toHaveBeenCalledTimes(1)
  })

  it('stays when the move failed and the setting went back', () => {
    movedByAnotherTab('serverless')
    movedByAnotherTab('self-hosted')
    comeBack()
    expect(startAgain).not.toHaveBeenCalled()
  })

  it('stays when this tab moved the data itself: it starts again on its own', () => {
    setStorageMode('serverless')
    comeBack()
    expect(startAgain).not.toHaveBeenCalled()
  })

  it('stays on any other change another tab makes', () => {
    localStorage.setItem('finance-theme', 'light')
    window.dispatchEvent(new StorageEvent('storage', { key: 'finance-theme', newValue: 'light' }))
    comeBack()
    expect(startAgain).not.toHaveBeenCalled()
  })

  it('looks for itself when the browser had put the page away', () => {
    localStorage.setItem(STORAGE_MODE_KEY, 'serverless')
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(startAgain).toHaveBeenCalledTimes(1)
  })

  it('stops with the app', () => {
    stop()
    movedByAnotherTab('serverless')
    comeBack()
    expect(startAgain).not.toHaveBeenCalled()
  })
})
