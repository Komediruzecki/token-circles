/**
 * The app's one info glyph: how a narrowed scope is marked, and that the glyph and its title row
 * exist once.
 *
 * The mark used to be a warm 24 px disc behind the glyph with an orange dot on it. Orange is the
 * One Warm Touch (DESIGN.md): it means "time-sensitive" and appears once per view, and the
 * Dashboard's Summary alone drew four of them. And every page that put an "i" beside a title wrote
 * its own copy of the same three-line flex row.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   taken from input. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import InfoTip, { InfoTipRow } from '../InfoTip'

const SRC = join(__dirname, '..', '..')

function files(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path, pattern)
    return pattern.test(name) ? [path] : []
  })
}

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
})

function mount(view: () => ReturnType<typeof InfoTip>) {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(view, host)
  return host
}

describe('the narrowed-scope mark', () => {
  it('is a small azure dot on the glyph, never the warm accent', () => {
    const trigger = mount(() => <InfoTip text="Narrowed" testId="tip" active />).querySelector(
      '[data-test-id="tip"]'
    )!
    const circles = [...trigger.querySelectorAll('circle')]
    // The ring of the "i", then the dot.
    expect(circles).toHaveLength(2)
    const dot = circles[1]!
    expect(dot.getAttribute('fill')).toBe('var(--primary)')
    expect(Number(dot.getAttribute('r'))).toBeLessThanOrEqual(3.5)
    expect(trigger.innerHTML).not.toContain('accent-warm')
  })

  it('draws no disc or ring around the glyph at rest', () => {
    const trigger = mount(() => <InfoTip text="Narrowed" testId="tip" active />).querySelector(
      '[data-test-id="tip"]'
    )!
    const glyph = window.getComputedStyle(trigger.querySelector('svg')!)
    // jsdom writes no shadow as "currentcolor none".
    expect(['', 'none', 'currentcolor none']).toContain(glyph.boxShadow)
    expect(['', 'none', 'transparent', 'rgba(0, 0, 0, 0)']).toContain(glyph.backgroundColor)
  })

  // The dot reaches past the glyph's top right corner. The glyph's own box is round (for its
  // focus ring) and an svg clips to its box, so the dot was cut to a thin arc on the ring.
  it("draws the dot whole, past the glyph's round box", () => {
    const trigger = mount(() => <InfoTip text="Narrowed" testId="tip" active />).querySelector(
      '[data-test-id="tip"]'
    )!
    expect(window.getComputedStyle(trigger.querySelector('svg')!).overflow).toBe('visible')
  })

  it('has no dot when nothing narrows the figure', () => {
    const trigger = mount(() => <InfoTip text="Plain" testId="tip" />).querySelector(
      '[data-test-id="tip"]'
    )!
    expect(trigger.querySelectorAll('circle')).toHaveLength(1)
  })

  it('uses no warm accent anywhere in the info stylesheet', () => {
    const css = readFileSync(join(SRC, 'components', 'InfoTip.module.css'), 'utf8')
    expect(css).not.toContain('accent-warm')
  })
})

describe('one implementation of the glyph', () => {
  it('draws the glyph in InfoTip only', () => {
    const copies = files(SRC, /\.tsx$/)
      .filter((file) => readFileSync(file, 'utf8').includes('M12 16v-4m0-4h.01'))
      .map((file) => relative(SRC, file))
    expect(copies).toEqual([join('components', 'InfoTip.tsx')])
  })

  it('lets a page place an "i" (margin, grid cell, alignment), never draw it', () => {
    const styled: string[] = []
    for (const file of files(SRC, /\.css$/)) {
      if (file.endsWith(join('components', 'InfoTip.module.css'))) continue
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')
      for (const [, selector, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        if (!selector!.includes('data-info-tip')) continue
        const props = [...body!.matchAll(/([\w-]+)\s*:/g)].map(([, prop]) => prop!)
        const looks = props.filter(
          (prop) => !/^(margin|grid-(column|row|area)|align-self|justify-self|order)/.test(prop)
        )
        if (looks.length > 0) styled.push(`${relative(SRC, file)}: ${looks.join(', ')}`)
      }
    }
    expect(styled).toEqual([])
  })

  it('puts a title and its "i" on one line with InfoTipRow, not a per-page copy', () => {
    const copies: string[] = []
    for (const file of files(SRC, /\.tsx$/)) {
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, i) => {
        if (!/class=\{styles\.(titleRow|cardHeadTitleRow)\}/.test(line)) return
        const next = lines.slice(i + 1, i + 14).join('\n')
        if (/<(InfoTip|DataScopeInfo)\b/.test(next)) copies.push(`${relative(SRC, file)}:${i + 1}`)
      })
    }
    expect(copies).toEqual([])
  })

  it('InfoTipRow holds the title and its "i" side by side', () => {
    const row = mount(() => (
      <InfoTipRow>
        <h2>Holdings</h2>
        <InfoTip text="What it holds" testId="tip" overhang />
      </InfoTipRow>
    )).firstElementChild as HTMLElement
    expect(row.tagName).toBe('DIV')
    expect(window.getComputedStyle(row).display).toBe('flex')
    expect(window.getComputedStyle(row).alignItems).toBe('center')
    expect(row.querySelector('h2')?.nextElementSibling?.getAttribute('data-test-id')).toBe('tip')
  })

  it('InfoTipRow can be a span inside a sentence', () => {
    const row = mount(() => (
      <InfoTipRow as="span">
        <strong>Renting leaves you ahead.</strong>
        <InfoTip text="Why" />
      </InfoTipRow>
    )).firstElementChild as HTMLElement
    expect(row.tagName).toBe('SPAN')
    expect(window.getComputedStyle(row).display).toBe('flex')
  })
})
