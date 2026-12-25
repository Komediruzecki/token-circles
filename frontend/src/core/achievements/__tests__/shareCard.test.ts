/* eslint-disable security/detect-non-literal-fs-filename -- fixed paths: the four glass pictures. */
/**
 * A badge shared as an image (core/achievements/shareCard.ts): its band's glass with its own glyph, on
 * the brand's own night, and its words in the app's display font, set on the canvas.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pdfReportTheme } from '../../brandPalette'
import { FACE_SRC, MARK_SIZE } from '../badgeMarks'
import { ACHIEVEMENTS } from '../definitions'
import {
  badgeGlyphSvg,
  drawBadge,
  linesThatFit,
  shareBadge,
  SHARED,
  writeBadgeCard,
} from '../shareCard'

/** A canvas context that writes down what is set on it, each letter half as wide as it is tall. */
function pen() {
  const said: { text: string; x: number; y: number; font: string; colour: string }[] = []
  const drawImage = vi.fn()
  const fillRect = vi.fn()
  const ctx = {
    font: '',
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    drawImage,
    fillRect,
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    clip: vi.fn(),
    measureText: (text: string) => ({
      width: (text.length * Number(/(\d+)px/.exec(ctx.font)![1])) / 2,
    }),
    fillText: (text: string, x: number, y: number) => {
      said.push({ text, x, y, font: ctx.font, colour: ctx.fillStyle })
    },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, said, drawImage, fillRect }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'fonts')
})

describe('the drawing on a shared badge', () => {
  it("wears the brand's own night, as a dark PDF report does", () => {
    const { bg, textPrimary, textSecondary } = pdfReportTheme(true)
    expect(SHARED).toEqual({ ground: bg, ink: textPrimary, soft: textSecondary })
  })

  /*
   * The glyph is rasterised by handing this string to an `<img>`. An SVG that is not well-formed
   * never loads there, a `<foreignObject>` taints the canvas so `toBlob` throws, a `<text>` comes
   * out in whatever serif the system has, and an `<image>` not at all.
   */
  it('is a glyph on every badge, well-formed, with no text and no picture', () => {
    const parser = new DOMParser()
    for (const a of ACHIEVEMENTS) {
      const svg = badgeGlyphSvg(a.id)
      expect(svg).toMatch(/^<svg[^>]*width="440"[^>]*height="440"/)
      // As large as in the badge's own sheet, with the same line.
      expect(svg).toContain(`scale(${MARK_SIZE.large.glyph})`)
      expect(svg).toContain(`stroke-width="${MARK_SIZE.large.line}"`)
      const doc = parser.parseFromString(svg, 'image/svg+xml')
      expect(doc.querySelector('parsererror'), a.id).toBeNull()
      expect(svg, a.id).not.toMatch(/<text|<foreignObject|<image/)
    }
  })

  it('puts the glyph on the glass, and on plain navy where the glass cannot be had', () => {
    const glass = new Image()
    const glyph = new Image()
    const onGlass = pen()
    drawBadge(onGlass.ctx, glass, glyph)
    expect(onGlass.drawImage.mock.calls).toEqual([
      [glass, 702, 95, 440, 440],
      [glyph, 702, 95, 440, 440],
    ])
    expect(onGlass.fillRect).not.toHaveBeenCalled()
    expect(onGlass.said).toEqual([])

    const navy = pen()
    drawBadge(navy.ctx, null, glyph)
    expect(navy.drawImage.mock.calls).toEqual([[glyph, 702, 95, 440, 440]])
    expect(navy.fillRect).toHaveBeenCalledWith(702, 95, 440, 440)
    expect(navy.said).toEqual([])
  })

  it('has a glass for every band', () => {
    const files = new Set(ACHIEVEMENTS.map((a) => FACE_SRC[a.band]))
    expect(files.size).toBe(4)
    for (const file of files) {
      const bytes = readFileSync(join(import.meta.dirname, '../../../../public', file))
      expect(bytes.subarray(8, 12).toString('latin1'), file).toBe('WEBP')
    }
  })
})

describe('the words on a shared badge', () => {
  it('are a line of its own for each badge', () => {
    const lines = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a.share]))
    expect(lines['a-year']).toBe('Tracked my money for a year.')
    expect(new Set(Object.values(lines)).size).toBe(ACHIEVEMENTS.length)
  })

  it('are its name over its line, and the address', () => {
    const { ctx, said } = pen()
    writeBadgeCard(ctx, 'a-year')
    expect(said.map((s) => s.text)).toEqual([
      'A year',
      'Tracked my money for a year.',
      'tokencircles.com',
    ])
    for (const { font } of said) expect(font).toMatch(/^600 [\d.]+px Jost, /)
  })

  it('stay left of the badge and inside the image for every badge', () => {
    for (const a of ACHIEVEMENTS) {
      const { ctx, said } = pen()
      writeBadgeCard(ctx, a.id)
      expect(said.map((s) => s.text).join(' '), a.id).toBe(`${a.name} ${a.share} tokencircles.com`)
      for (const { text, x, font } of said) {
        ctx.font = font
        expect(x + ctx.measureText(text).width, `${a.id}: ${text}`).toBeLessThanOrEqual(664)
      }
      // The line ends well above the address.
      expect(said.at(-1)!.y - said.at(-2)!.y, a.id).toBeGreaterThan(60)
      expect(said[0].y, a.id).toBeGreaterThan(100)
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
