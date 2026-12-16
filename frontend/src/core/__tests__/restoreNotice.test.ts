/**
 * The notice after a restore that brought shared profiles back private (restoreNotice.ts), and the
 * names it reads from the Worker's answer (storageFactory.ts, the cloud adapter's importData).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepRestoreNotice, madePrivateNotice, takeRestoreNotice } from '../restoreNotice'
import { getStorageAdapter, resetAdapter, setStorageMode } from '../storage/storageFactory'
import type { ExportData } from '../../types/storage'

describe('the notice for profiles a restore brought back private', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('says nothing when no profile came back private', () => {
    expect(madePrivateNotice([])).toBeNull()
  })

  it('names one profile, why it is private, and where to share it again', () => {
    expect(madePrivateNotice(['Joint'])).toBe(
      "Joint came back private: the household it was shared with is gone, or you're no longer a member. You can share it again under Multi-user households & sharing."
    )
  })

  it('names several in one sentence', () => {
    expect(madePrivateNotice(['Joint', 'Kids'])).toBe(
      "Joint and Kids came back private: the households they were shared with are gone, or you're no longer a member. You can share them again under Multi-user households & sharing."
    )
    expect(madePrivateNotice(['Joint', 'Kids', 'Trip'])).toMatch(/^Joint, Kids and Trip came back/)
  })

  it('crosses the reload once', () => {
    keepRestoreNotice(['Joint'])
    expect(takeRestoreNotice()).toBe(madePrivateNotice(['Joint']))
    expect(takeRestoreNotice()).toBeNull()
  })

  it('keeps nothing for a restore that brought none back private', () => {
    keepRestoreNotice([])
    expect(sessionStorage.length).toBe(0)
    expect(takeRestoreNotice()).toBeNull()
  })

  it('drops a kept value that names no one', () => {
    sessionStorage.setItem('tc:restore-made-private', '{"not":"names"}')
    expect(takeRestoreNotice()).toBeNull()
    expect(sessionStorage.length).toBe(0)
  })
})

describe("the cloud restore's answer", () => {
  const file = { version: '3.0.0', profiles: [] } as unknown as ExportData

  beforeEach(() => {
    setStorageMode('self-hosted')
    resetAdapter()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    resetAdapter()
  })

  const answering = (body: Record<string, unknown>) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
    )

  it('passes on the profiles the Worker brought back private', async () => {
    answering({
      profiles_restored: 2,
      rows_restored: 10,
      first_profile_id: 41,
      profiles_made_private: ['Kids'],
    })
    const outcome = await (await getStorageAdapter()).importData(file)
    expect(outcome).toEqual({ profiles_made_private: ['Kids'] })
  })

  it('reads none from a Worker that does not name them', async () => {
    answering({ profiles_restored: 1, rows_restored: 3, first_profile_id: 41 })
    const outcome = await (await getStorageAdapter()).importData(file)
    expect(outcome).toEqual({ profiles_made_private: [] })
  })
})
