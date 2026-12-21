/**
 * The categories that say nothing about a row. Whole names only: "Other income" is a category of
 * its own.
 */
import { foldText } from './words';

const CATCH_ALL = new Set([
  'other',
  'others',
  'misc',
  'miscellaneous',
  'general',
  'ostalo',
  'ostali',
  'razno',
  'sonstiges',
  'sonstige',
  'verschiedenes',
  'diverses',
]);

const NO_CATEGORY = new Set([
  'none',
  'n/a',
  'na',
  'no category',
  'uncategorized',
  'uncategorised',
  'not categorized',
  'not categorised',
  'bez kategorije',
  'nekategorizirano',
  'nerazvrstano',
  'ohne kategorie',
  'keine kategorie',
  'nicht kategorisiert',
  'unkategorisiert',
]);

const nameOf = (name: string): string => foldText(name).replace(/\s+/g, ' ').trim();

/** A sheet's word for a row that fits nowhere. The row keeps it, and is offered better ones. */
export function isCatchAllName(name: string): boolean {
  return CATCH_ALL.has(nameOf(name));
}

/** A sheet's way to say that a row has no category yet. Read as a blank cell. */
export function saysNoCategory(name: string): boolean {
  const said = nameOf(name);
  return said === '' || /^[-–—?./]+$/.test(said) || NO_CATEGORY.has(said);
}
