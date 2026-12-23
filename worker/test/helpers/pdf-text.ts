import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  type PDFPage,
} from 'pdf-lib';

/** A stream's bytes, inflated, as the text they are. */
function streamText(page: PDFPage, value: unknown): string {
  const stream = page.doc.context.lookup(value as never);
  if (!(stream instanceof PDFRawStream)) return '';
  return new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode());
}

/** What each glyph of an embedded font stands for, from the map a reader copies text by. */
function readsAs(toUnicode: string): Map<string, string> {
  const pairs = toUnicode.matchAll(/^<([0-9A-F]{4})> <([0-9A-F]+)>$/gim);
  return new Map(
    [...pairs].map(([, glyph, units]) => [
      glyph!.toUpperCase(),
      units!.replace(/.{4}/g, (unit) => String.fromCharCode(parseInt(unit, 16))),
    ])
  );
}

/** The words of a PDF the Worker drew, a line for each piece of text, as a reader copies them. */
export async function pdfText(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const lines: string[] = [];
  for (const page of doc.getPages()) {
    const fonts = page.node.Resources()?.lookup(PDFName.of('Font'), PDFDict);
    const maps = new Map<string, Map<string, string>>();
    for (const [name, ref] of fonts?.entries() ?? []) {
      const font = doc.context.lookup(ref, PDFDict);
      maps.set(name.asString(), readsAs(streamText(page, font.get(PDFName.of('ToUnicode')))));
    }
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
    let font: Map<string, string> | undefined;
    for (const [, name, hex] of streams
      .map((stream) => streamText(page, stream))
      .join('\n')
      .matchAll(/(\/\S+) [\d.]+ Tf|<([0-9A-F]*)> Tj/gi)) {
      if (name !== undefined) font = maps.get(name);
      else lines.push(hex!.replace(/.{4}/g, (glyph) => font?.get(glyph.toUpperCase()) ?? ''));
    }
  }
  return lines.join('\n');
}
