/** Adding a holding, and changing one (portfolioRedesign/HoldingDialog.tsx, holdingForm.ts). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  add: 'Add holding',
  edit: 'Edit holding',
  close: 'Close holding dialog',
  ticker: 'Ticker symbol',
  shares: 'Shares',
  price: 'Price per share',
  // Under the price, worked out from the two. {amount} is "€1,012.50".
  cost: '{amount} in all',
  date: 'Purchase date',
  notes: 'Notes',
  // Asked of a buy of a ticker one holds already, with these two answers. {shares} is "10", or "2.5".
  held: 'With the {shares} you hold',
  merge: 'Merge',
  separate: 'Keep separate',
  // Beside "Merge": what the two make together. {price} is "€103.40".
  together: '{shares} at {price}',
  choose: 'Merge it with the shares you hold, or keep it separate.',
  // {ticker} is "VWCE".
  added: 'Added "{ticker}" to your portfolio.',
  saved: 'Saved your changes to "{ticker}".',
  // {n} is how many there are now, {price} what one cost on average.
  merged: plural({
    one: 'Merged the buy into "{ticker}": {n} share at an average of {price}.',
    other: 'Merged the buy into "{ticker}": {n} shares at an average of {price}.',
  }),
  failure: "Couldn't save the holding. Try again.",
} as const

export type HoldingFormMessages = typeof EN
export const HOLDING_FORM = /* @__PURE__ */ defineCopy('i18n:holdingForm', EN)
