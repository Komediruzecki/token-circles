/**
 * A print in words, for whoever cannot see it (describe.ts): a sentence or two and one more, each a
 * text of its own.
 */
import { defineCopy } from '../i18n/copy';

const EN = {
  empty: 'An empty seal with twelve places, one for each month you track.',
  whole: 'A seal of twelve petals in a woven band, {from} to {to}.',
  soFar: 'A seal with {n} of its 12 petals so far, {from} to {to}.',
  spent: '{most} spent the most, {least} the least.',
  spentAlike: 'Every month spent about the same.',
  spentNothing: 'None of these months spent anything.',
  keptAll: 'Every month kept money or came out about even.',
  copperOne: 'The band turns copper for {month}, which spent more than came in.',
  copperMany: 'The band turns copper for {months}, which each spent more than came in.',
  // Months of one year, named together: "October and November 2025".
  ofYear: '{months} {year}',
} as const;

export type SealMessages = typeof EN;
export const SEAL = /* @__PURE__ */ defineCopy('i18n:seal', EN);
