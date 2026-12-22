/**
 * A badge shared as an image (core/achievements/shareCard.ts): its own engraving in Progress's
 * light colours, and its words in the app's display font, set on the canvas.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACHIEVEMENTS } from '../definitions'
import { largeLace, MARK } from '../rosetteLace'
import { badgeCardSvg, linesThatFit, shareBadge, SHARED, writeBadgeCard } from '../shareCard'

/** A canvas context that writes down what is set on it, each letter half as wide as it is tall. */
function pen() {
  const said: { text: string; x: number; y: number; font: string; colour: string }[] = []
  const ctx = {
    font: '',
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    drawImage: vi.fn(),
    measureText: (text: string) => ({
      width: (text.length * Number(/(\d+)px/.exec(ctx.font)![1])) / 2,
    }),
    fillText: (text: string, x: number, y: number) => {
      said.push({ text, x, y, font: ctx.font, colour: ctx.fillStyle })
    },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, said }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'fonts')
})

describe('the drawing on a shared badge', () => {
  it("wears Progress's light colours, and no others", () => {
    const css = readFileSync(join(import.meta.dirname, '../../../styles/themes/patina.css'), 'utf8')
    const light = /\[data-theme='light'\] \{([^}]*)\}/.exec(css)![1]
    for (const [name, colour] of Object.entries(SHARED)) {
      expect(light, name).toContain(`--pt-${name}: ${colour};`)
    }
    for (const a of ACHIEVEMENTS) {
      const svg = badgeCardSvg(a.id)
      const known: string[] = Object.values(SHARED)
      for (const colour of svg.match(/#[0-9a-f]{3,8}\b/gi)!) expect(known, a.id).toContain(colour)
      expect(svg, a.id).not.toMatch(/gradient|url\(|rgba?\(/i)
    }
  })

  it("is the badge's own engraving, 1200 by 630, round its glyph or its number", () => {
    for (const a of ACHIEVEMENTS) {
      const svg = badgeCardSvg(a.id)
      expect(svg).toMatch(/^<svg[^>]*width="1200"[^>]*height="630"/)
      for (const lace of largeLace(a.id)) expect(svg, a.id).toContain(`<path d="${lace}"/>`)
      expect(svg.includes('scale(1.75)'), a.id).toBe(MARK[a.id] === undefined)
    }
  })

  /*
   * The drawing is rasterised by handing this string to an `<img>`. An SVG that is not well-formed
   * never loads there, a `<foreignObject>` taints the canvas so `toBlob` throws, and a `<text>`
   * comes out in whatever serif the system has.
   */
  it('is well-formed, with no text and no foreignObject', () => {
    const parser = new DOMParser()
    for (const a of ACHIEVEMENTS) {
      const svg = badgeCardSvg(a.id)
      const doc = parser.parseFromString(svg, 'image/svg+xml')
      expect(doc.querySelector('parsererror'), a.id).toBeNull()
      expect(svg, a.id).not.toMatch(/<text|<foreignObject|<image/)
    }
  })
})

describe('the words on a shared badge', () => {
  it('are its name over its line, the address, and its number in the engraving', () => {
    const { ctx, said } = pen()
    writeBadgeCard(ctx, 'a-year')
    expect(said.map((s) => s.text)).toEqual([
      'A year',
      'Tracked my money for a year.',
      'tokencircles.com',
      '12',
    ])
    for (const { font } of said) expect(font).toMatch(/^600 [\d.]+px Jost, /)
  })

  it('stay left of the engraving and inside the image for every badge', () => {
    for (const a of ACHIEVEMENTS) {
      const { ctx, said } = pen()
      writeBadgeCard(ctx, a.id)
      const left = said.filter((s) => s.x < 600)
      expect(left.map((s) => s.text).join(' '), a.id).toBe(`${a.name} ${a.share} tokencircles.com`)
      for (const { text, x, font } of left) {
        ctx.font = font
        expect(x + ctx.measureText(text).width, `${a.id}: ${text}`).toBeLessThanOrEqual(664)
      }
      // The line ends well above the address.
      expect(left.at(-1)!.y - left.at(-2)!.y, a.id).toBeGreaterThan(60)
      expect(left[0].y, a.id).toBeGreaterThan(100)
    }
  })

  it('are set once the font is there, or without it when it cannot be had', async () => {
    const { ctx, said } = pen()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => {
      done(new Blob(['png']))
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:card', revokeObjectURL: () => {} })
    vi.stubGlobal(
      'Image',
      class {
        onload?: () => void
        set src(_: string) {
          queueMicrotask(() => this.onload?.())
        }
      }
    )
    const load = vi.fn(async (_font: string, _text: string) => {
      expect(said, 'nothing is written before the font is there').toEqual([])
      return [] as FontFace[]
    })
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load } })
    expect(await shareBadge('first-entry')).toBe('downloaded')
    expect(load.mock.calls[0][0]).toMatch(/^600 \d+px Jost/)
    expect(said.length).toBeGreaterThan(2)
    load.mockRejectedValueOnce(new Error('offline'))
    expect(await shareBadge('first-entry')).toBe('downloaded')
  })
})

describe('linesThatFit', () => {
  const ten = (text: string) => text.length * 10

  it('breaks between words and keeps every one of them', () => {
    const line = 'A month with the whole picture, not just the spending.'
    const lines = linesThatFit(line, 340, ten)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join(' ')).toBe(line)
    for (const l of lines) expect(ten(l)).toBeLessThanOrEqual(340)
  })

  it('leaves a short line alone', () => {
    expect(linesThatFit('Reached a savings goal.', 340, ten)).toEqual(['Reached a savings goal.'])
  })
})
