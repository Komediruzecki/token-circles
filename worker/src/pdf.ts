import { PDFDocument, rgb } from 'pdf-lib';
import { reportFooter } from '../../shared/reportFooter';
import regularFile from './fonts/Inter-Regular.ttf';
import boldFile from './fonts/Inter-SemiBold.ttf';
import { readTrueType } from './trueType';

type Fontkit = Parameters<PDFDocument['registerFontkit']>[0];

// Worker-native PDF generation with pdf-lib (pure JS — no PDFKit/Puppeteer/Node).
// Enough for clean, structured financial reports: title, period, labeled value rows,
// and simple section tables. Returns the PDF bytes to stream back.

export interface PdfSection {
  heading?: string;
  /** [label, value] pairs; value is right-aligned and bold. */
  rows: string[][];
}

export interface PdfReport {
  title: string;
  subtitle?: string;
  sections: PdfSection[];
  /** The footer's "Generated" date, YYYY-MM-DD: today on the reader's calendar (localToday). */
  generatedOn: string;
}

const A4: [number, number] = [595.28, 841.89];

const FONTS = { regular: new Uint8Array(regularFile), bold: new Uint8Array(boldFile) };

/** What the font has a letter for. Both weights are cut from the same letters (fonts/README.md). */
let letters: ReadonlySet<number> | undefined;

/**
 * A text as the report can print it: on one line, with accents joined to their letters, and "?" for
 * each run of characters the font has no letter for, an emoji or Chinese.
 */
function printable(text: string): string {
  letters ??= new Set(readTrueType(FONTS.regular).characterSet);
  let out = '';
  let missing = false;
  const line = text.normalize('NFC').replace(/[\t\n\v\f\r]+|\p{Z}/gu, ' ');
  for (const character of line) {
    if (letters.has(character.codePointAt(0)!)) {
      out += character;
      missing = false;
    } else if (!missing && !/[\p{M}\p{C}]/u.test(character)) {
      // Marks and joiners draw nothing of their own, so a family emoji is one "?", not three.
      out += '?';
      missing = true;
    }
  }
  return out;
}

export async function buildReportPdf(report: PdfReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // Not Helvetica, which needs no file and has no č, ć or đ: a category called "Kuća" ended every
  // report in an error.
  doc.registerFontkit({ create: readTrueType } as unknown as Fontkit);
  const font = await doc.embedFont(FONTS.regular, { customName: 'Inter-Regular' });
  const bold = await doc.embedFont(FONTS.bold, { customName: 'Inter-SemiBold' });

  const margin = 50;
  const ink = rgb(0.1, 0.12, 0.15);
  const muted = rgb(0.45, 0.48, 0.52);
  const rule = rgb(0.85, 0.87, 0.9);

  let page = doc.addPage(A4);
  const pageWidth = page.getWidth();
  let y = page.getHeight() - margin;

  const newPageIfNeeded = (need: number) => {
    if (y - need < margin) {
      page = doc.addPage(A4);
      y = page.getHeight() - margin;
    }
  };
  const left = (s: string, size: number, f = font, color = ink) =>
    page.drawText(printable(s), { x: margin, y, size, font: f, color });
  const right = (s: string, size: number, f = bold, color = ink) => {
    const text = printable(s);
    page.drawText(text, {
      x: pageWidth - margin - f.widthOfTextAtSize(text, size),
      y,
      size,
      font: f,
      color,
    });
  };

  left(report.title, 20, bold);
  y -= 26;
  if (report.subtitle) {
    left(report.subtitle, 11, font, muted);
    y -= 20;
  }
  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 1,
    color: rule,
  });
  y -= 24;

  for (const section of report.sections) {
    newPageIfNeeded(40);
    if (section.heading) {
      left(section.heading, 13, bold);
      y -= 20;
    }
    for (const [label, value] of section.rows) {
      newPageIfNeeded(18);
      left(label, 11, font, ink);
      right(value, 11, bold, ink);
      y -= 17;
    }
    y -= 12;
  }

  newPageIfNeeded(20);
  // The browser's PDFs end with the same line.
  left(reportFooter(report.generatedOn), 8, font, muted);
  return doc.save();
}
