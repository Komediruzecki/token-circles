/**
 * The icons a category can be given: every one there is stands under one heading with a name of its own, none
 * draws what another draws (they are shown without their names), and what is stored finds its place among
 * them, a word typed when the icon was a text field too.
 */
import { describe, expect, it } from 'vitest'
import { iconFromUserValue, PICKABLE_ICON_NAMES } from '../CategoryIcon'
import { iconChoices, iconChosen, iconOffered } from '../categoryIcons'

const drawing = (icon: string) => iconFromUserValue(icon)?.path

describe('the icons to pick from', () => {
  it('are all there are, once each', () => {
    const offered = iconChoices().map(({ value }) => value)
    expect(new Set(offered).size).toBe(offered.length)
    const drawings = offered.map(drawing)
    expect(new Set(drawings).size).toBe(drawings.length)
    // An icon left out here can't be found by anybody: only what is drawn already may be.
    for (const icon of PICKABLE_ICON_NAMES)
      expect(drawings.includes(drawing(icon)), `${icon} stands under no heading`).toBe(true)
  })

  it('leave out the two that say nobody chose', () => {
    const offered = iconChoices().map(({ value }) => value)
    expect(offered).not.toContain('tag')
    expect(offered).not.toContain('folder')
  })

  it('each have a name of their own and a heading', () => {
    const names = iconChoices().map(({ label }) => label)
    expect(new Set(names).size).toBe(names.length)
    expect(iconChoices().every(({ label, group }) => label !== '' && !!group)).toBe(true)
  })
})

describe('what is stored, among them', () => {
  it.each(['', 'tag', 'folder', 'zzzz'])('"%s" leaves it to the name', (stored) => {
    expect(iconChosen(stored)).toBe('')
  })

  it('is itself, or the one that draws the same', () => {
    expect(iconChosen('utensils')).toBe('utensils')
    expect(iconChosen('more-horizontal')).toBe('more')
    // Typed as a word.
    expect(iconChosen('rent')).toBe('home')
  })

  it('stays itself when it draws what is not offered', () => {
    expect(iconChosen('phone')).toBe('phone')
    expect(iconOffered('phone')).toBe(false)
    expect(iconOffered('smartphone')).toBe(true)
  })
})
