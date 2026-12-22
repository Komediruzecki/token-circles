/**
 * A badge as an image to share, 1200 by 630: its engraving, its name and its line, in the light
 * colours of Progress whatever theme the app is in. Web Share with a file where the platform has
 * it, a PNG download otherwise. Nothing is uploaded.
 *
 * Three rules this file has to keep, because the drawing is made by handing the SVG to an `<img>`
 * and that to a canvas:
 *
 * 1. **It must be well-formed XML.** An SVG loaded as an image is parsed strictly, so anything
 *    HTML forgives (a valueless attribute, an unclosed tag) fails the whole document and the
 *    image never loads.
 * 2. **No `<foreignObject>`.** Chrome taints the canvas when the drawn SVG carries one, and
 *    `toBlob` then throws a SecurityError.
 * 3. **No `<text>`.** An SVG drawn as an image cannot load the app's fonts, so words go on the
 *    canvas once the font is there.
 */
import { BADGE_GLYPHS, GLYPH_OFFSET } from '../../components/badgeGlyphs'
import { achievementById } from './definitions'
import { largeLace, MARK, NUMBER } from './rosetteLace'
import type { AchievementId } from './definitions'

/**
 * The light patina palette (styles/themes/patina.css) in its literal colours: a file has no
 * stylesheet to read them from. shareCard.test.ts holds the two together.
 */
export const SHARED = {
  ground: '#f0efeb',
  ink: '#1b1a17',
  soft: '#5f5b53',
  faint: '#b5b0a5',
  kept: '#2f8068',
  spent: '#b0683a',
} as const

const CARD = { width: 1200, height: 630 }
/** The words' left edge and the most room they have beside the engraving. */
const LEFT = 84
const ROOM = 580
/** The engraving: its middle, and how many pixels one of its 300 units takes. */
const ROSETTE = { x: 922, y: 315, scale: 1.56 }

const FAMILY = "Jost, 'IBM Plex Sans', system-ui, sans-serif"
const font = (px: number): string => `600 ${px}px ${FAMILY}`

/** The badge's engraving on its ground, with its glyph where it has no number. */
export function badgeCardSvg(id: AchievementId): string {
  const [dx, dy] = GLYPH_OFFSET[id] ?? [0, 0]
  const glyph =
    MARK[id] === undefined
      ? `<g transform="translate(150 150) scale(1.75) translate(${dx - 24} ${dy - 24})" fill="none" stroke="${SHARED.ink}" color="${SHARED.ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${BADGE_GLYPHS[id]}</g>`
      : ''
  const { x, y, scale } = ROSETTE
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}"><rect width="${CARD.width}" height="${CARD.height}" fill="${SHARED.ground}"/><g transform="translate(${x} ${y}) scale(${scale}) translate(-150 -150)"><g fill="none" stroke="${SHARED.kept}" stroke-width=".7" stroke-linejoin="round">${largeLace(
    id
  )
    .map((d) => `<path d="${d}"/>`)
    .join('')}</g>${glyph}</g></svg>`
}

/** `text` in as few lines as fit `room`, broken between words. */
export function linesThatFit(
  text: string,
  room: number,
  widthOf: (text: string) => number
): string[] {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const longer = lines.length === 0 ? word : `${lines[lines.length - 1]} ${word}`
    if (lines.length > 0 && widthOf(longer) <= room) lines[lines.length - 1] = longer
    else lines.push(word)
  }
  return lines
}

/** The badge's words on the drawing: its name over its line, both in the middle, and the address. */
export function writeBadgeCard(ctx: CanvasRenderingContext2D, id: AchievementId): void {
  const def = achievementById(id)
  const set = (text: string, px: number): string[] => {
    ctx.font = font(px)
    return linesThatFit(text, ROOM, (t) => ctx.measureText(t).width)
  }
  const name = { px: 84, step: 88 }
  const line = { px: 34, step: 46 }
  const names = set(def.name, name.px)
  const words = set(def.share, line.px)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  /** Where the name's lines start and, 16 px under them, the line's. */
  const top = (CARD.height - (names.length * name.step + 16 + words.length * line.step)) / 2 - 12
  const under = top + names.length * name.step + 16
  ctx.font = font(name.px)
  ctx.fillStyle = SHARED.ink
  names.forEach((text, i) => {
    ctx.fillText(text, LEFT, top + (i + 1) * name.step)
  })
  ctx.font = font(line.px)
  ctx.fillStyle = SHARED.soft
  words.forEach((text, i) => {
    ctx.fillText(text, LEFT, under + (i + 1) * line.step)
  })
  ctx.font = font(24)
  ctx.fillText('tokencircles.com', LEFT, CARD.height - 60)

  const mark = MARK[id]
  if (mark === undefined) return
  const px = NUMBER.large[mark.length] * ROSETTE.scale
  ctx.font = font(px)
  ctx.fillStyle = SHARED.ink
  ctx.textAlign = 'center'
  ctx.fillText(mark, ROSETTE.x, ROSETTE.y + px * 0.355)
}

/** The font the words are set in, asked for by the canvas: a page may not have used it yet. */
async function fontReady(text: string): Promise<void> {
  try {
    await (document.fonts as FontFaceSet | undefined)?.load(font(84), text)
  } catch {
    // Offline and never loaded: the words are set in the next font along.
  }
}

/**
 * Draws an SVG document to a PNG of `width` by `height`, through an `<img>` and a canvas. The
 * drawing is scaled to the canvas, so an SVG with only a viewBox comes out at full size too.
 * `write` puts words on it.
 */
export async function toPng(
  svg: string,
  width: number,
  height: number,
  write?: (ctx: CanvasRenderingContext2D) => void
): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => {
        resolve()
      }
      img.onerror = () => {
        reject(new Error('share card did not render'))
      }
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas context')
    ctx.drawImage(img, 0, 0, width, height)
    write?.(ctx)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (b) resolve(b)
        else reject(new Error('toBlob failed'))
      }, 'image/png')
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A PNG to the platform's share sheet where it takes files, else saved as a download. */
export async function shareOrSave(
  png: Blob,
  name: string,
  words: { title: string; text: string }
): Promise<'shared' | 'downloaded'> {
  const file = new File([png], name, { type: 'image/png' })
  const nav = window.navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    await nav.share({ files: [file], title: words.title, text: words.text })
    return 'shared'
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(png)
  a.download = name
  a.click()
  setTimeout(() => {
    URL.revokeObjectURL(a.href)
  }, 10_000)
  return 'downloaded'
}

export async function shareBadge(id: AchievementId): Promise<'shared' | 'downloaded'> {
  const def = achievementById(id)
  await fontReady(`${def.name}${def.share}`)
  const png = await toPng(badgeCardSvg(id), CARD.width, CARD.height, (ctx) => {
    writeBadgeCard(ctx, id)
  })
  return shareOrSave(png, `token-circles-${id}.png`, { title: def.name, text: def.share })
}
