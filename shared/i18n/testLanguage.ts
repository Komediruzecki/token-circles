/**
 * The test language, `en-XA`: English with every letter accented, a third longer, in brackets. It
 * answers two questions before anyone translates a word:
 *
 * - Did this text move into the texts' layer? One that still reads as plain English did not.
 * - Does the page hold a longer language? A text its box cuts off has lost its closing bracket.
 *
 * Its numbers have marks no code types: `٫` before the decimals, `٬` between thousands, `٪` for a
 * percentage. So a plain "0.9" or "45%" on a page in it was written past format.ts, and would read so
 * in every language.
 *
 * A page loads this file only when its address asks for the test language, and a production page has
 * none of it. The Worker starts it for a request that names it, which production's never does.
 */
import { offerTestLanguage, type TestWriter } from './languages.ts';

const PLAIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ACCENTED = 'àƀçďéƒĝĥîĵķļɱñöþɋŕšţûṽŵẋýžÀƁÇĎÉƑĜĤÎĴĶĻṀÑÖÞɊŔŜŢÛṼŴẊÝŽ';

/** How much longer than the English, and by how much at least, so that "Go" grows too. */
const GROWTH = 0.35;
const LEAST = 2;
/** Dots in a row before a space lets the line wrap. */
const RUN = 5;

const MARKS = { decimal: '٫', group: '٬', percent: '٪' } as const;

/** A number `Intl` took apart, put together with those marks. */
export function testNumber(parts: readonly Intl.NumberFormatPart[]): string {
  return parts
    .map(({ type, value }) => {
      if (type === 'decimal' || type === 'group') return MARKS[type];
      return value === '%' ? MARKS.percent : value;
    })
    .join('');
}

/** The same marks in the numbers a text writes itself: "4.5", "100%", "10,000". */
const marked = (text: string): string =>
  text
    .replace(/(\d)\.(?=\d)/gu, `$1${MARKS.decimal}`)
    .replace(/(\d),(?=\d{3})/gu, `$1${MARKS.group}`)
    .replaceAll('%', MARKS.percent);

function accented(text: string): string {
  let out = '';
  for (const letter of marked(text)) {
    const at = PLAIN.indexOf(letter);
    out += at === -1 ? letter : ACCENTED[at];
  }
  return out;
}

/** At least `length` characters of dots, in runs, never ending on a space. */
function padding(length: number): string {
  let out = '';
  while (out.length < length || out.endsWith(' '))
    out += out.length % (RUN + 1) === RUN ? ' ' : '·';
  return out;
}

/** A text in the test language. Its `{places}` stay as they are, to be filled after. */
export function testText(text: string): string {
  if (text === '') return '';
  const shown = text
    .split(/(\{\w+\})/u)
    .map((part, index) => (index % 2 === 1 ? part : accented(part)))
    .join('');
  return `⟦${shown}${padding(Math.max(LEAST, Math.ceil(text.length * GROWTH)))}⟧`;
}

const TEST_WRITER: TestWriter = {
  text: testText,
  mark: (text) => `⟦${accented(text)}⟧`,
  number: testNumber,
};

/** Offer the test language in this build: copy.ts, format.ts and dateFormat.ts write it with this. */
export const startTestLanguage = (): void => offerTestLanguage(TEST_WRITER);
