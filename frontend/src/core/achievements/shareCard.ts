/**
 * A badge as an image to share, 1200 by 630: its glass, its name and its line, in the dark theme's
 * colours whatever theme the app is in. Web Share with a file where the platform has it, a PNG
 * download otherwise. Nothing is uploaded.
 *
 * Three rules this file has to keep, because a drawing is made by handing an SVG to an `<img>` and
 * that to a canvas:
 *
 * 1. **It must be well-formed XML.** An SVG loaded as an image is parsed strictly, so anything
 *    HTML forgives (a valueless attribute, an unclosed tag) fails the whole document and the
 *    image never loads.
 * 2. **No `<foreignObject>`.** Chrome taints the canvas when the drawn SVG carries one, and
 *    `toBlob` then throws a SecurityError.
 * 3. **No `<text>` and no `<image>`.** An SVG drawn as an image can load neither the app's fonts
 *    nor its pictures, so words and the glass go on the canvas themselves.
 */
import { BADGE_GLYPHS, GLYPH_OFFSET } from '../../components/badgeGlyphs'
import { saveFile } from '../../utils/saveFile'
import { FACE_SRC, MARK, MARK_SIZE } from './badgeMarks'
import { achievementById } from './definitions'
import type { AchievementId } from './definitions'
/**
 * The brand's own night, in literal colours: a picture that leaves the app wears it whatever theme
 * the app is in, as the PDF reports do (core/brandPalette.ts; shareCard.test.ts holds the two
 * together).
 */
export const SHARED = {
  ground: '#0a0e1c',
  ink: '#eaf0ff',
  soft: '#9fb0d6',
} as const

const CARD = { width: 1200, height: 630 }
/** The words' left edge and the most room they have beside the badge. */
const LEFT = 84
const ROOM = 580
/** The badge: its middle and its width, the glass picture's own. */
const BADGE = { x: 922, y: 315, size: 440 }
/** One of the 300 units a badge is drawn in, in pixels. */
const UNIT = BADGE.size / 300

const FAMILY = "Jost, 'IBM Plex Sans', system-ui, sans-serif"
const font = (px: number): string => `600 ${px}px ${FAMILY}`

/** The glyph on the badge's glass, as a document of the badge's size; null for one with a number. */
export function badgeGlyphSvg(id: AchievementId): string | null {
  if (MARK[id] !== undefined) return null
  const [dx, dy] = GLYPH_OFFSET[id] ?? [0, 0]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BADGE.size}" height="${BADGE.size}" viewBox="0 0 300 300"><g transform="translate(150 150) scale(${MARK_SIZE.large.glyph}) translate(${dx - 24} ${dy - 24})" fill="none" stroke="#ffffff" color="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${BADGE_GLYPHS[id]}</g></svg>`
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

/** The badge's words: its name over its line, both in the middle, and the address. */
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
}

/** The badge itself: its glass cut to a circle, or plain navy where there is none, and its mark. */
export function drawBadge(
  ctx: CanvasRenderingContext2D,
  id: AchievementId,
  glass: CanvasImageSource | null,
  glyph: CanvasImageSource | null
): void {
  const { x, y, size } = BADGE
  const [left, top] = [x - size / 2, y - size / 2]
  ctx.save()
  ctx.beginPath()
  ctx.arc(x, y, size / 2, 0, Math.PI * 2)
  ctx.clip()
  if (glass) ctx.drawImage(glass, left, top, size, size)
  else {
    ctx.fillStyle = '#0b1c48'
    ctx.fillRect(left, top, size, size)
  }
  ctx.restore()
  if (glyph) ctx.drawImage(glyph, left, top, size, size)
  const mark = MARK[id]
  if (mark === undefined) return
  const px = MARK_SIZE.large.number[mark.length] * UNIT
  ctx.font = font(px)
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.fillText(mark, x, y + px * 0.355)
}

/** The font the words are set in, asked for by the canvas: a page may not have used it yet. */
async function fontReady(text: string): Promise<void> {
  try {
    await (document.fonts as FontFaceSet | undefined)?.load(font(84), text)
  } catch {
    // Offline and never loaded: the words are set in the next font along.
  }
}

/** An `<img>` of what `src` names, once it can be drawn. */
async function picture(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  await new Promise<void>((resolve, reject) => {
    img.onload = () => {
      resolve()
    }
    img.onerror = () => {
      reject(new Error('share card did not render'))
    }
    img.src = src
  })
  return img
}

/** An SVG document as a picture. Its address lives as long as `use` runs. */
async function withSvg<T>(svg: string, use: (img: HTMLImageElement) => T | Promise<T>): Promise<T> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    return await use(await picture(url))
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A PNG of `width` by `height` of what `draw` puts on its canvas. */
async function pngOf(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas context')
  draw(ctx)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b)
      else reject(new Error('toBlob failed'))
    }, 'image/png')
  })
}

/**
 * Draws an SVG document to a PNG of `width` by `height`, through an `<img>` and a canvas. The
 * drawing is scaled to the canvas, so an SVG with only a viewBox comes out at full size too.
 */
export const toPng = (svg: string, width: number, height: number): Promise<Blob> =>
  withSvg(svg, (img) =>
    pngOf(width, height, (ctx) => {
      ctx.drawImage(img, 0, 0, width, height)
    })
  )

/** The whole card. A glass that can't be had (offline, never seen) leaves its navy. */
async function badgeCard(id: AchievementId): Promise<Blob> {
  const def = achievementById(id)
  const [glass] = await Promise.all([
    picture(FACE_SRC[def.band]).catch(() => null),
    fontReady(`${def.name}${def.share}`),
  ])
  const card = (glyph: HTMLImageElement | null) =>
    pngOf(CARD.width, CARD.height, (ctx) => {
      ctx.fillStyle = SHARED.ground
      ctx.fillRect(0, 0, CARD.width, CARD.height)
      writeBadgeCard(ctx, id)
      drawBadge(ctx, id, glass, glyph)
    })
  const glyph = badgeGlyphSvg(id)
  return glyph === null ? card(null) : withSvg(glyph, card)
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
  saveFile(png, name)
  return 'downloaded'
}
export async function shareBadge(id: AchievementId): Promise<'shared' | 'downloaded'> {
  const def = achievementById(id)
  const png = await badgeCard(id)
  return shareOrSave(png, `token-circles-${id}.png`, { title: def.name, text: def.share })
}
