/**
 * The calendar day of an imported date cell, read the same way by both runtimes
 * (shared/importDate.ts). Each runtime had its own reader and they disagreed: local-first stored a
 * cell it could not read as the date, and the Worker read no Visualization API cell.
 */
import { describe, expect, it } from 'vitest'
import { readImportDate } from '../../../../shared/importDate'

describe('reading an imported date cell', () => {
  it.each([
    ['2026-05-12', '2026-05-12'],
    ['2026/5/2', '2026-05-02'],
    ['13/04/2026', '2026-04-13'],
    ['04/13/2026', '2026-04-13'],
    ['04/03/2026', '2026-03-04'],
    ['4.3.2026', '2026-03-04'],
    ['04 03 2026', '2026-03-04'],
    ['Date(2026,3,9)', '2026-04-09'],
    ['Date(2026,11,13,10,30,0)', '2026-12-13'],
    [46154, '2026-05-12'],
  ])('reads %s as %s', (cell, day) => {
    expect(readImportDate(cell)).toBe(day)
  })

  it.each([
    ['', 'blank'],
    ['13/13/2026', 'both parts above 12'],
    ['2026-13-01', 'month 13'],
    ['2026-02-30', 'no such day'],
    ['31/04/2026', 'no such day'],
    ['REF-88213', 'a reference the date parser scavenges into year 88213'],
    ['soon', 'words'],
    [0, 'zero'],
  ])('reads nothing from %s (%s)', (cell, _why) => {
    expect(readImportDate(cell)).toBe('')
  })
})
