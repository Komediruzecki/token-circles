/**
 * saveFile: the download's address stays for a minute after the click. The download starts after
 * the click returns, and Safari has lost one whose address was already gone (FileSaver.js waits
 * 40 s for that reason).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SAVED_FILE_URL_KEPT_MS, saveFile } from '../saveFile'

const created: string[] = []
const revoked: string[] = []
let clicks: { href: string; download: string }[] = []

beforeEach(() => {
  vi.useFakeTimers()
  created.length = 0
  revoked.length = 0
  clicks = []
  URL.createObjectURL = () => {
    const url = `blob:test-${created.length + 1}`
    created.push(url)
    return url
  }
  URL.revokeObjectURL = (url: string) => {
    revoked.push(url)
  }
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicks.push({ href: this.href, download: this.download })
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('saveFile', () => {
  it('starts the download under the name given', () => {
    saveFile(new Blob(['{}']), 'token-circles-backup-all-profiles-2026-12-22.json')
    expect(clicks).toEqual([
      { href: 'blob:test-1', download: 'token-circles-backup-all-profiles-2026-12-22.json' },
    ])
  })

  it('keeps the address for a minute, then lets it go', () => {
    expect(SAVED_FILE_URL_KEPT_MS).toBe(60_000)
    saveFile(new Blob(['{}']), 'backup.json')
    expect(revoked).toEqual([])
    vi.advanceTimersByTime(59_999)
    expect(revoked).toEqual([])
    vi.advanceTimersByTime(1)
    expect(revoked).toEqual(['blob:test-1'])
  })

  it('each file its own address and its own minute', () => {
    saveFile(new Blob(['a']), 'a.csv')
    vi.advanceTimersByTime(30_000)
    saveFile(new Blob(['b']), 'b.csv')
    vi.advanceTimersByTime(30_000)
    expect(revoked).toEqual(['blob:test-1'])
    vi.advanceTimersByTime(30_000)
    expect(revoked).toEqual(['blob:test-1', 'blob:test-2'])
  })
})

describe('every download goes through saveFile', () => {
  const SRC = join(__dirname, '..', '..')
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (entry.name === '__tests__') return []
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return sources(path)
      return /\.tsx?$/.test(entry.name) ? [path] : []
    })

  it('no other file names a download of its own', () => {
    const own = sources(SRC)
      .filter((path) => /\.download\s*=[^=]/.test(readFileSync(path, 'utf8')))
      .map((path) => relative(SRC, path))
    expect(own).toEqual(['utils/saveFile.ts'])
  })
})
