/**
 * Every translation there is, gathered into one file that loads when the page is in one of those
 * languages (language.ts), so that nobody who reads English downloads it. Each file registers its
 * texts as it loads (shared/i18n/copy.ts), and a new one is found by its name.
 *
 * One file for all of them while Croatian is the only one. A second language needs one each.
 */
export const translations = import.meta.glob(
  ['../**/*.messages.hr.ts', '../../../shared/**/*.messages.hr.ts'],
  { eager: true }
)
