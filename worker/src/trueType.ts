/**
 * Reads what pdf-lib needs to know of a TrueType font to put it in a PDF: which glyph each character
 * has, how wide it is, and the font's own measures.
 *
 * pdf-lib asks a font library for these, @pdf-lib/fontkit by its docs. That is 700 kB of JavaScript in
 * every start of the API, for shaping, hinting and six formats a report has no use for. The two files
 * here are ours (src/fonts), so this reads the tables they have and no others.
 */

interface Glyph {
  id: number;
  codePoints: number[];
  advanceWidth: number;
}

/** The members of fontkit's Font that pdf-lib reads (its CustomFontEmbedder and deriveFontFlags). */
export interface TrueTypeFont {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  xHeight: number;
  italicAngle: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  characterSet: number[];
  glyphForCodePoint(codePoint: number): Glyph;
  layout(text: string): { glyphs: Glyph[] };
  'OS/2': { sFamilyClass: number };
  post: { isFixedPitch: boolean };
  head: { macStyle: { italic: boolean } };
}

/** The glyph of each character, from the font's Unicode map (cmap, format 4). */
function glyphIds(table: DataView): Map<number, number> {
  let at = 0;
  for (let i = 0; i < table.getUint16(2); i++) {
    const record = 4 + i * 8;
    if (table.getUint16(record) === 3 && table.getUint16(record + 2) === 1) {
      at = table.getUint32(record + 4);
    }
  }
  if (at === 0 || table.getUint16(at) !== 4) throw new Error('The font has no Unicode map');
  const ids = new Map<number, number>();
  const size = table.getUint16(at + 6); // twice the number of segments
  const ends = at + 14;
  const starts = ends + size + 2;
  const deltas = starts + size;
  const offsets = deltas + size;
  for (let segment = 0; segment < size; segment += 2) {
    const last = table.getUint16(ends + segment);
    const first = table.getUint16(starts + segment);
    const delta = table.getUint16(deltas + segment);
    const offset = table.getUint16(offsets + segment);
    for (let code = first; code <= last && code !== 0xffff; code++) {
      const listed =
        offset === 0 ? code : table.getUint16(offsets + segment + offset + (code - first) * 2);
      const id = listed === 0 ? 0 : (listed + delta) & 0xffff;
      if (id !== 0) ids.set(code, id);
    }
  }
  return ids;
}

export function readTrueType(file: Uint8Array): TrueTypeFont {
  const part = (from: number, length?: number) =>
    new DataView(file.buffer, file.byteOffset + from, length);
  const font = part(0);
  const tables = new Map<string, DataView>();
  for (let i = 0; i < font.getUint16(4); i++) {
    const record = 12 + i * 16;
    const tag = String.fromCharCode(...file.subarray(record, record + 4));
    tables.set(tag, part(font.getUint32(record + 8), font.getUint32(record + 12)));
  }
  const table = (tag: string): DataView => {
    const found = tables.get(tag);
    if (!found) throw new Error(`The font has no ${tag} table`);
    return found;
  };
  const [head, hhea, hmtx, os2, post] = [
    table('head'),
    table('hhea'),
    table('hmtx'),
    table('OS/2'),
    table('post'),
  ];

  const ids = glyphIds(table('cmap'));
  // Glyphs past the last width have that one.
  const widths = hhea.getUint16(34);
  const glyphForCodePoint = (codePoint: number): Glyph => {
    const id = ids.get(codePoint) ?? 0;
    return {
      id,
      codePoints: [codePoint],
      advanceWidth: hmtx.getUint16(Math.min(id, widths - 1) * 4),
    };
  };
  return {
    unitsPerEm: head.getUint16(18),
    ascent: hhea.getInt16(4),
    descent: hhea.getInt16(6),
    capHeight: os2.getInt16(88),
    xHeight: os2.getInt16(86),
    italicAngle: post.getInt32(4) / 0x10000,
    bbox: {
      minX: head.getInt16(36),
      minY: head.getInt16(38),
      maxX: head.getInt16(40),
      maxY: head.getInt16(42),
    },
    characterSet: [...ids.keys()],
    glyphForCodePoint,
    layout: (text) => ({
      glyphs: Array.from(text, (character) => glyphForCodePoint(character.codePointAt(0)!)),
    }),
    'OS/2': { sFamilyClass: os2.getInt16(30) },
    post: { isFixedPitch: post.getUint32(12) !== 0 },
    head: { macStyle: { italic: (head.getUint16(44) & 2) !== 0 } },
  };
}
