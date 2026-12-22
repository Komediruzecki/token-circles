/**
 * The date of the last backup (lastBackup.ts): written by the full backup from the file's own date,
 * kept by a restore as the date of that backup, shown on the person's calendar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  backupDateIn,
  forgetLastBackup,
  LAST_BACKUP_KEY,
  lastBackup,
  lastBackupText,
  recordBackup,
} from '../lastBackup'

const hostZone = process.env.TZ

beforeEach(() => {
  localStorage.clear()
  forgetLastBackup()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("a backup file's own date", () => {
  it('is read from the first bytes of a compact file', () => {
    const head =
      '{"version":"1.5","export_date":"2026-12-22T19:04:11.000Z","storage_mode":"serverless","profiles":['
    expect(backupDateIn(head)).toBe('2026-12-22T19:04:11.000Z')
  })

  it('and of a formatted one', () => {
    const head =
      '{\n  "version": "1.5",\n  "export_date": "2026-12-01T08:00:00.000Z",\n  "storage_mode"'
    expect(backupDateIn(head)).toBe('2026-12-01T08:00:00.000Z')
  })

  it('is null for what is not a backup or holds no moment', () => {
    expect(backupDateIn('id,date,amount\n1,2026-12-01,10.00')).toBeNull()
    expect(backupDateIn('{"export_date":"soon"}')).toBeNull()
    expect(backupDateIn('')).toBeNull()
  })
})

describe('recording it', () => {
  it('keeps the date for the next visit and shows it at once', () => {
    recordBackup('2026-12-22T19:04:11.000Z')
    expect(lastBackup()).toBe('2026-12-22T19:04:11.000Z')
    expect(localStorage.getItem(LAST_BACKUP_KEY)).toBe('2026-12-22T19:04:11.000Z')
  })

  it('a restored file sets the date of that backup, even when it is older than the last one', () => {
    recordBackup('2026-12-22T19:04:11.000Z')
    recordBackup('2026-11-30T07:00:00.000Z')
    expect(lastBackup()).toBe('2026-11-30T07:00:00.000Z')
  })

  it('ignores what is not a moment', () => {
    recordBackup('2026-12-22T19:04:11.000Z')
    recordBackup(undefined)
    recordBackup('yesterday')
    recordBackup(42)
    expect(lastBackup()).toBe('2026-12-22T19:04:11.000Z')
  })

  it('forgets it when everything is erased', () => {
    recordBackup('2026-12-22T19:04:11.000Z')
    forgetLastBackup()
    expect(lastBackup()).toBeNull()
    expect(localStorage.getItem(LAST_BACKUP_KEY)).toBeNull()
  })

  it('where localStorage refuses, throws nothing', () => {
    const set = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      expect(() => {
        recordBackup('2026-12-22T19:04:11.000Z')
      }).not.toThrow()
    } finally {
      set.mockRestore()
    }
  })
})

describe('the words', () => {
  it('none yet', () => {
    expect(lastBackupText(null)).toBe('None yet')
  })

  it("the day on the person's calendar, not UTC's: on the 31st and the 1st, far from UTC", () => {
    vi.useFakeTimers()
    try {
      // 22:30 on 31 Dec in New York is 1 Jan in UTC.
      process.env.TZ = 'America/New_York'
      vi.setSystemTime(new Date('2027-01-01T03:30:00.000Z'))
      expect(lastBackupText('2027-01-01T03:30:00.000Z').replace(/\u00a0/g, ' ')).toBe('31 Dec')
      // 01:00 on 1 Jan on Kiritimati (UTC+14) is still 31 Dec in UTC.
      process.env.TZ = 'Pacific/Kiritimati'
      vi.setSystemTime(new Date('2026-12-31T11:00:00.000Z'))
      expect(lastBackupText('2026-12-31T11:00:00.000Z').replace(/\u00a0/g, ' ')).toBe('1 Jan')
    } finally {
      if (hostZone === undefined) delete process.env.TZ
      else process.env.TZ = hostZone
    }
  })

  it('without the year in this year, with it in another', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 22, 12))
    expect(lastBackupText(new Date(2026, 11, 1, 12).toISOString()).replace(/\u00a0/g, ' ')).toBe(
      '1 Dec'
    )
    expect(lastBackupText(new Date(2025, 11, 31, 12).toISOString()).replace(/\u00a0/g, ' ')).toBe(
      '31 Dec 2025'
    )
  })
})
