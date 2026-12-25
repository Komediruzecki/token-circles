/**
 * The benchmark cards (design.md 2.2, guidance.md 5.3): the person's number beside the official
 * figures where they live, under "How you compare" in a circle's view. Each card has a title with
 * the person's own number, a sentence or two that compare it with the region and year named, the
 * band bar, one next step, and "Where this comes from". Both directions get a sentence and a step;
 * no card passes a verdict on anyone.
 *
 * Built behind the benchmarks gate (frontend/src/core/guidanceGate.ts): the app imports this module
 * with `import()` when the first card shows, so it and benchmarks.json are a chunk of their own,
 * never in the entry chunk and never fetched while the gate is closed.
 *
 * Pure, with the money formatter passed in, as the ledger's is. The words are in cards.messages.ts.
 * What benchmarks.json says itself stays in English: the rule behind each band, and the title and the
 * publisher of a source.
 */
import {
  BAND_RULE,
  BENCHMARKS,
  bandFor,
  bandsFor,
  derivationFor,
  gapFor,
  referencesFor,
  sourceFor,
} from './benchmarks';
import { CARDS } from './cards.messages';
import { FIRST_CUSHION_MONTHS, FULL_CUSHION_MONTHS, SORTED_SHARE } from './circles';
import { debtName, flooredMonths, gapOf, monthsText, rateText, shareOf } from './ledger';
import {
  basedOnFinishedMonths,
  percentText,
  principalLine,
  savingsTitle,
  shownRate,
} from './savingsWords';
import { formatDate } from '../dateFormat';
import { formatList, formatNumber, formatPercent } from '../i18n/format';
import { DAYS_IN_A_MONTH, monthName } from '../orientation';
import type { Band, BandEntry, MetricId, Reference, RegionId, Strength } from './benchmarks';
import type { CircleNumber } from './circles';
import type { Debt, GuidanceFacts } from './facts';
import type { Kind } from './kinds';
import type { LedgerWords } from './ledger';

/** A tag on a card: its band, figures borrowed from another region, or a figure that is missing. */
export interface CardTag {
  kind: 'band' | 'borrowed' | 'missing';
  text: string;
}

/** The band bar: low, typical and high on one scale, with the person's mark. */
export interface CardBar {
  from: number;
  to: number;
  bands: { band: Band; from: number; to: number }[];
  /** Where the person is, held to the scale. */
  mark: number;
  /** Labels at the edges between bands. */
  edges: { at: number; text: string }[];
  /** The bar in words, for a screen reader. */
  label: string;
}

export interface CardSource {
  title: string;
  publisher: string;
  year: number;
  url: string;
}

export interface BenchmarkCard {
  id: string;
  metric: MetricId;
  /** The metric's name, over the title. */
  eyebrow: string;
  /** The whole card as a screen reader names it. */
  named: string;
  tags: CardTag[];
  title: string;
  /** One or two paragraphs. */
  body: string[];
  bar: CardBar | null;
  /** Borrowed, missing or thin evidence, in a sentence. */
  note: string | null;
  step: { label: string; hash: string } | null;
  /**
   * "Where this comes from": the band rule, the sources and how strong they are. Null on a card
   * that compares nothing yet.
   */
  where: { title: string; rule: string; sources: CardSource[]; strength: string } | null;
  /** "Based on 5 finished months. It firms up at 12 months tracked.", short of a year on file. */
  provisional: string | null;
  /**
   * Asked on the card while it has no answer: the housing card's "How do you live?", the
   * subscription card's "Who does this space cover?".
   */
  ask?: CardQuestion;
}

/** A question a card asks while its answer would change the comparison. */
export type CardQuestion = 'tenure' | 'household';

/** Where the cards are read. */
export interface CardContext {
  region: RegionId;
  /** The base currency: the unexpected bill is only quoted in its own. */
  currency: string;
  /** The tenure answer; a mortgage counts as a housing loan for the debt-payment lines. */
  tenure: string | null;
  /** The adults the space covers (3 stands for three or more); null until the person says. */
  adults: number | null;
  /**
   * The cards sit in the circle the person is in, whose Your next step and check say the gap to
   * the next cushion: the cushion card leaves it out there.
   */
  current?: boolean;
}

export { percentText };

/** The tag of the band a value is in. Descriptive, never a verdict. */
const bandTag = (band: BandEntry | null): CardTag[] =>
  band ? [{ kind: 'band', text: CARDS.band(band.band) }] : [];

/** A national average, to one decimal as its label prints it: "18.9%", "9.0%". */
const averageText = (value: number): string =>
  formatPercent(value, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });

/** "August 2026" for "2026-08-31". */
const monthYear = (date: string): string => formatDate(date.slice(0, 7), 'monthLong');

/** The publisher as a card cites it. */
const publisherOf = (sourceId: string): string => sourceFor(sourceId)?.publisher ?? '';

/** The sources behind a card, without repeats, in the order given. */
function sourcesOf(ids: readonly string[]): CardSource[] {
  const out: CardSource[] = [];
  for (const id of new Set(ids)) {
    const source = sourceFor(id);
    if (!source || !source.url.startsWith('https://')) continue;
    out.push({
      title: source.title,
      publisher: source.publisher,
      year: source.dataYear,
      url: source.url,
    });
  }
  return out;
}

/**
 * "Where this comes from" for a metric in a region, with the references the card quotes and any
 * other sources its sentences name.
 */
function whereFrom(
  metric: MetricId,
  region: RegionId,
  bands: readonly BandEntry[],
  quoted: readonly Reference[],
  named: readonly string[] = []
): NonNullable<BenchmarkCard['where']> {
  const derivation = derivationFor(metric, region);
  const ids = [
    ...(derivation?.sourceIds ?? []),
    ...bands.flatMap((band) => band.sourceIds),
    ...quoted.map((ref) => ref.sourceId),
    ...named,
  ];
  const strength: Strength = derivation?.strength ?? bands[0]?.strength ?? 'moderate';
  return {
    title: CARDS.where,
    rule: derivation?.text ?? BAND_RULE.text,
    sources: sourcesOf(ids),
    strength: CARDS.strength(strength),
  };
}

/** The bar for `value` on the bands given, from `from` to `to`. */
function barOf(
  bands: readonly BandEntry[],
  value: number,
  scale: { from: number; to: number },
  edgeText: (edge: number) => string,
  label: string
): CardBar | null {
  if (bands.length === 0) return null;
  const clamp = (n: number) => Math.min(scale.to, Math.max(scale.from, n));
  const parts = bands
    .map((band) => ({
      band: band.band,
      from: clamp(band.min ?? scale.from),
      to: clamp(band.max ?? scale.to),
    }))
    .filter((part) => part.to > part.from);
  const edges = parts.slice(1).map((part) => ({ at: part.from, text: edgeText(part.from) }));
  return {
    from: scale.from,
    to: scale.to,
    bands: parts,
    mark: clamp(Number.isFinite(value) ? value : scale.to),
    edges,
    label,
  };
}

/** "Based on 5 finished months. It firms up at 12 months tracked.", short of a year on file. */
function provisionalOf(facts: GuidanceFacts): string | null {
  return facts.firm ? null : basedOnFinishedMonths(facts.months.length);
}

/** The typical band's edges, for the bar's words: "13.9% to 23.9%". */
function typicalText(bands: readonly BandEntry[]): string | null {
  const typical = bands.find((band) => band.band === 'typical');
  if (!typical) return null;
  const { min, max } = typical;
  if (min !== null && max !== null) {
    return CARDS.range({ from: rateText(min), to: rateText(max) });
  }
  if (min !== null) return CARDS.rangeFrom({ from: rateText(min) });
  return max === null ? null : CARDS.rangeUnder({ to: rateText(max) });
}

/** The bar in words: "Typical in Germany: 13.9% to 23.9%. Yours: 15%." */
function barWords(bands: readonly BandEntry[], region: RegionId, value: number): string {
  const range = typicalText(bands);
  const yours = CARDS.yours({ value: percentText(value) });
  return range === null
    ? yours
    : `${CARDS.typical({ inRegion: CARDS.inRegion(region), range })} ${yours}`;
}

/** A card, with what a screen reader calls it. */
const cardOf = (card: Omit<BenchmarkCard, 'named'>): BenchmarkCard => ({
  ...card,
  named: CARDS.named({ card: card.eyebrow, title: card.title }),
});

// ---------------------------------------------------------------------------------------------
// Savings rate (circle 5; the Dashboard gauge carries its band too)

/** The household saving rate the copy quotes: the reference in percent of disposable income. */
function savingRateRef(region: RegionId): Reference | null {
  return (
    referencesFor('savings.rate', region).find((ref) =>
      ref.unit.startsWith('percent of disposable income')
    ) ?? null
  );
}

/** The regions whose evidence the "1 in 4 households" sentence comes from. */
const EUROPEAN: ReadonlySet<RegionId> = new Set(['EU27', 'DE', 'HR']);

/** The largest spending line not needed every month, over the window. */
function flexibleLine(facts: GuidanceFacts): { name: string; perMonth: number } | null {
  const line = (facts.windowCategories ?? []).find(
    (category) => category.type === 'expense' && !category.essential && category.name !== ''
  );
  return line ? { name: line.name, perMonth: line.perMonth } : null;
}

export function savingsCard(
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): BenchmarkCard | null {
  const { rate, cash } = facts.savings;
  if (rate === null || cash === null || facts.income === null || facts.spending === null) {
    return null;
  }
  const region = at.region;
  const inRegion = CARDS.inRegion(region);
  const money = (n: number) => words.money(Math.round(n));
  const ref = savingRateRef(region);
  const bands = bandsFor('savings.rate', region);
  const quoted: Reference[] = ref ? [ref] : [];
  const body: string[] = [];
  let step: BenchmarkCard['step'];
  // The rate shown is the one with loan principal added back (D6, LOAN_PRINCIPAL_IS_SAVING); when
  // cash alone runs below zero, the cash fact leads, as cash is what drains the cushion.
  const value = shownRate(facts) ?? rate;
  const band = bandFor('savings.rate', region, value);
  // The title and the principal line are the Dashboard gauge's too (savingsWords.ts).
  const principalSaid = principalLine(facts, words);
  if (cash < 0) {
    const first = [CARDS.ranAhead(facts.months.length)];
    if (EUROPEAN.has(region)) {
      const dissaving = referencesFor('savings.rate', 'EU27').find(
        (one) => one.sourceId === 'eurostat-icw'
      );
      if (dissaving) quoted.push(dissaving);
      first.push(CARDS.oneInFour);
    }
    const heaviest = facts.heaviestMonth;
    if (heaviest) {
      const month = monthName(heaviest.month);
      first.push(
        heaviest.category
          ? CARDS.heaviestMostly({ month, category: heaviest.category })
          : CARDS.heaviest({ month })
      );
      step = { label: CARDS.seeHeavier({ month }), hash: '#analytics' };
    } else {
      step = { label: CARDS.seeWhereItWent, hash: '#analytics' };
    }
    body.push(first.join(' '));
  } else {
    const average = ref
      ? { whose: CARDS.whose(region), average: averageText(ref.value ?? 0), year: ref.year }
      : null;
    const said: string[] = [];
    if (band?.band === 'high') {
      if (average) said.push(CARDS.savingsAbove(average));
      said.push(CARDS.leads);
      step = { label: CARDS.seeWhereItLeads, hash: '#retirement' };
    } else if (band?.band === 'typical') {
      if (average) said.push(CARDS.savingsClose(average));
      said.push(CARDS.onePoint({ amount: money(Math.max(1, facts.income / 100)) }));
      step = { label: CARDS.tryOnePoint, hash: '#compound' };
    } else {
      const line = flexibleLine(facts);
      if (average) said.push(CARDS.savingsBelow({ ...average, inRegion }));
      if (line) {
        said.push(CARDS.flexible({ category: line.name, amount: money(line.perMonth) }));
      }
      step = {
        label: line ? CARDS.lookAt({ category: line.name }) : CARDS.seeWhereItGoes,
        hash: '#analytics',
      };
    }
    body.push(said.join(' '));
  }
  if (principalSaid) body.push(principalSaid);
  return cardOf({
    id: 'savings-rate',
    metric: 'savings.rate',
    eyebrow: CARDS.savings,
    tags: bandTag(band),
    title: savingsTitle(facts, words) ?? '',
    body: body.filter((one) => one !== ''),
    bar: barOf(bands, value, { from: -10, to: 40 }, rateText, barWords(bands, region, value)),
    note: null,
    step,
    where: whereFrom('savings.rate', region, bands, quoted),
    provisional: provisionalOf(facts),
  });
}

/** What the Dashboard gauge adds to the savings rate while the gate is open (design.md 2.3). */
export interface SavingsBand {
  /** The typical band's edges, in percent: the arc on the ring, and the target without a goal. */
  from: number;
  to: number;
  /** "Typical in Croatia: 4% to 14%" */
  legend: string;
  /** The same for a screen reader, among what else the ring shows: "typical range 4% to 14%". */
  said: string;
  /** guidance.md 5.3's sentence for the band the rate is in, as the savings card says it. */
  comparison: string | null;
}

/** The savings rate's typical band where the person lives, and what the card says of their rate. */
export function savingsBand(
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): SavingsBand | null {
  const bands = bandsFor('savings.rate', at.region);
  const typical = bands.find((band) => band.band === 'typical');
  const range = typicalText(bands);
  if (!typical || typical.min === null || typical.max === null || range === null) return null;
  // The card's first paragraph is its sentence for the band: every region has a household saving
  // rate to quote. The principal line, which the gauge says in every build, comes after it.
  const comparison = savingsCard(facts, words, at)?.body[0] ?? null;
  return {
    from: typical.min,
    to: typical.max,
    legend: CARDS.legend({ inRegion: CARDS.inRegion(at.region), range }),
    said: CARDS.legendSaid({ range }),
    comparison,
  };
}

// ---------------------------------------------------------------------------------------------
// Cash cushion (circles 3 and 4)

export function cushionCard(
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): BenchmarkCard | null {
  const months = facts.cushionMonths;
  const liquid = facts.liquid;
  const essentials = facts.essentials;
  if (months === null || liquid === null || essentials === null || !(essentials > 0)) return null;
  if (!Number.isFinite(months)) return null;
  const region = at.region;
  const money = (n: number) => words.money(Math.round(n));
  const bands = bandsFor('cushion.months', region);
  const band = bandFor('cushion.months', region, months);
  const shown = monthsText(months);
  let title = CARDS.coversMonths(flooredMonths(months), { n: shown });
  const said: string[] = [];
  let step: BenchmarkCard['step'];
  // Other holds what no import rule knew, rent and groceries among it, and counts as needed until
  // the person says otherwise (review M1): the card says so, as its months depend on it.
  const counted = facts.catchAlls.filter((one) => (one.unsure ?? 0) > 0);
  if (counted.length > 0) {
    said.push(
      CARDS.countsUnsorted(counted.length, {
        names: formatList(counted.map((one) => one.name)),
        amount: money(counted.reduce((sum, one) => sum + (one.unsure ?? 0), 0)),
      })
    );
  }
  // In the circle the person is in, Your next step and the check say the gap: the card doesn't.
  const gapSaid = at.current !== true;
  if (band?.band === 'low' || months < FIRST_CUSHION_MONTHS) {
    title = CARDS.coversDays(Math.floor(months * DAYS_IN_A_MONTH));
    said.push(CARDS.firstCushion({ amount: money(essentials) }));
    if (gapSaid) said.push(CARDS.away({ gap: money(gapOf(essentials, liquid)) }));
    step = { label: CARDS.startCushion, hash: '#goals' };
  } else if (band?.band === 'high' || months >= FULL_CUSHION_MONTHS) {
    said.push(CARDS.pastSix);
    step = { label: CARDS.planNextGoal, hash: '#goals' };
  } else {
    const milestone = months < 3 ? 3 : FULL_CUSHION_MONTHS;
    said.push(CARDS.threeToSix);
    if (gapSaid) {
      const gap = money(gapOf(milestone * essentials, liquid));
      said.push(CARDS.nextMilestone(milestone, { gap }));
    }
    step = { label: CARDS.openEmergency, hash: '#emergency' };
  }
  const body = [said.join(' ')];
  const quoted = referencesFor('cushion.months', region);
  const tags = bandTag(band);
  let note: string | null = null;
  if (region === 'DE' || region === 'UK') {
    tags.push({ kind: 'missing', text: CARDS.noFigure(region) });
    note = CARDS.cushionNoFigure(region);
  } else {
    body.push(CARDS.cushionContext(region));
  }
  return cardOf({
    id: 'cushion',
    metric: 'cushion.months',
    eyebrow: CARDS.cushion,
    tags,
    title,
    body,
    bar: barOf(
      bands,
      months,
      { from: 0, to: 9 },
      (edge) => CARDS.edgeMonths(edge, { n: formatNumber(edge) }),
      CARDS.cushionBar({ months: shown })
    ),
    note,
    step,
    where: whereFrom('cushion.months', region, bands, quoted),
    provisional: provisionalOf(facts),
  });
}

// ---------------------------------------------------------------------------------------------
// The unexpected-bill test (circles 3 and 4)

export function shockCard(
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): BenchmarkCard | null {
  const region = at.region;
  const ref = referencesFor('shock.cover', region).find(
    (one) => one.shareUnable !== undefined && one.value !== null
  );
  const regionInfo = BENCHMARKS.regions.find((one) => one.id === region);
  // Quoted in the region's own currency only: with another base currency the card is left out,
  // and the cushion card covers the ground.
  if (!ref || ref.value === null || !regionInfo || regionInfo.currency !== at.currency) return null;
  const liquid = facts.liquid;
  if (liquid === null) return null;
  const testAmount = ref.value;
  const money = (n: number) => words.money(Math.round(n));
  const bands = bandsFor('shock.cover', region);
  const cover = liquid / testAmount;
  const band = bandFor('shock.cover', region, Math.max(0, cover));
  const others = {
    share: rateText(ref.shareUnable ?? 0),
    inRegion: CARDS.inRegion(region),
    source: publisherOf(ref.sourceId),
    year: ref.year,
  };
  const amount = money(testAmount);
  const low = cover < 1;
  const title = low ? CARDS.billOver({ amount }) : CARDS.billCovered({ amount });
  const body = low
    ? `${CARDS.billOverToo(others)} ${CARDS.billGap({ gap: money(gapOf(testAmount, liquid)) })}`
    : CARDS.billOthers(others);
  const step = low
    ? { label: CARDS.buildToward({ amount }), hash: '#goals' }
    : facts.cushionMonths !== null && facts.cushionMonths < FIRST_CUSHION_MONTHS
      ? { label: CARDS.nextMonth, hash: '#goals' }
      : null;
  return cardOf({
    id: 'shock',
    metric: 'shock.cover',
    eyebrow: CARDS.bill,
    tags: bandTag(band),
    title,
    body: [body],
    bar: barOf(
      bands,
      cover,
      { from: 0, to: 2 },
      () => amount,
      CARDS.billBar({ amount, money: money(Math.max(0, liquid)) })
    ),
    note: null,
    step,
    where: whereFrom('shock.cover', region, bands, [ref]),
    provisional: null,
  });
}

// ---------------------------------------------------------------------------------------------
// The interest rate on each debt (circle 4)

/**
 * The market rates the copy quotes per kind of debt, August 2026, as each region's reference in
 * benchmarks.json words them (a test holds each figure to its label). A kind with no figure for a
 * region is left out of the sentence rather than compared with another kind's.
 */
export const MARKET_RATES: Readonly<
  Record<RegionId, { sourceId: string; loan: number; card?: number; overdraft?: number }>
> = {
  EU27: { sourceId: 'ecb-mir-2026-08', loan: 8.59, card: 16.54 },
  DE: { sourceId: 'ecb-mir-2026-08', loan: 8.99, card: 17.52, overdraft: 9.46 },
  HR: { sourceId: 'ecb-mir-2026-08', loan: 5.41, overdraft: 5.55 },
  UK: { sourceId: 'boe-money-credit-2026-08', loan: 9.96, card: 21.55, overdraft: 20.27 },
  US: { sourceId: 'fed-g19-2026-08', loan: 11.9, card: 21.19 },
};

const MARKET_MONTH = '2026-08';

/**
 * How a rate stands against the market rate for its kind: within 1.5 points it is close; a card at
 * 6% is well below what cards cost, and the sentence says so rather than "close to".
 */
function comparedWith(rate: number, market: number) {
  if (Math.abs(rate - market) <= 1.5) return CARDS.marketClose;
  return rate < market ? CARDS.marketBelow : CARDS.marketAbove;
}

export function debtRateCards(
  facts: GuidanceFacts,
  _words: LedgerWords,
  at: CardContext
): BenchmarkCard[] {
  const region = at.region;
  const bands = bandsFor('debt.rate', region);
  const market = MARKET_RATES[region];
  const quoted = referencesFor('debt.rate', region);
  return facts.debts
    .filter((debt): debt is Debt & { rate: number } => debt.rate !== null && debt.owed > 0)
    .map((debt, index) => {
      const band = bandFor('debt.rate', region, debt.rate);
      const kindRate = debt.kind === 'loan' ? market.loan : market[debt.kind];
      const kind =
        kindRate === undefined
          ? null
          : {
              inRegion: CARDS.inRegion(region),
              rate: rateText(kindRate),
              month: monthYear(MARKET_MONTH),
            };
      const named = { debt: debtName(debt), rate: rateText(debt.rate) };
      const said: string[] = [];
      let loanStep: string;
      if (band?.band === 'high') {
        said.push(CARDS.payFirst);
        if (kind) said.push(CARDS.marketAverage(debt.kind, kind));
        loanStep = CARDS.comparePayoff;
      } else if (band?.band === 'typical') {
        if (kind && kindRate !== undefined) {
          said.push(comparedWith(debt.rate, kindRate)(debt.kind, kind));
        }
        said.push(CARDS.fasterIsAChoice);
        loanStep = CARDS.seePayoff;
      } else {
        said.push(debt.kind === 'loan' ? CARDS.cheapLoan : CARDS.cheap);
        loanStep = CARDS.seeNumbers;
      }
      const loanPage = debt.id === null ? '#loans' : `#loans/${debt.id}`;
      return cardOf({
        id: `debt-rate-${debt.kind}-${debt.id ?? index}`,
        metric: 'debt.rate' as const,
        eyebrow: CARDS.rate,
        tags: bandTag(band),
        title: CARDS.debtCosts(named),
        body: [said.join(' ')],
        bar: barOf(bands, debt.rate, { from: 0, to: 25 }, rateText, CARDS.rateBar(named)),
        note: CARDS.rateNote,
        step:
          debt.kind === 'loan'
            ? { label: loanStep, hash: loanPage }
            : { label: CARDS.openAccounts, hash: '#accounts' },
        where: whereFrom('debt.rate', region, bands, quoted),
        provisional: null,
      });
    });
}

// ---------------------------------------------------------------------------------------------
// Debt payments (circle 4)

export function debtPaymentsCard(
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): BenchmarkCard | null {
  const income = facts.income;
  if (income === null || !(income > 0) || !facts.accountsKnown) return null;
  const region = at.region;
  const inRegion = CARDS.inRegion(region);
  const money = (n: number) => words.money(Math.round(n));
  const hasHousingLoan = at.tenure === 'mortgage';
  const bands = bandsFor('debt.serviceShare', region, { hasHousingLoan });
  const payments = facts.debts.reduce((sum, debt) => sum + (debt.payment ?? 0), 0);
  const share = (payments / income) * 100;
  const band = bandFor('debt.serviceShare', region, share, { hasHousingLoan });
  const line = bands.find((one) => one.band === 'typical')?.max ?? null;
  const borrowed = bands.find((one) => one.borrowedFrom !== undefined)?.borrowedFrom;
  const quoted = referencesFor('debt.serviceShare', region);
  // With nothing paid there is nothing to place on a line: no band, no bar, and no line to miss.
  const placed = payments > 0;
  const tags = placed ? bandTag(band) : [];
  if (placed && borrowed) {
    tags.push({ kind: 'borrowed', text: CARDS.figuresOf(borrowed) });
  }
  let note: string | null = null;
  if (placed && bands.length === 0) {
    tags.push({ kind: 'missing', text: CARDS.noLine(region) });
    note = CARDS.noLineNote({ region: CARDS.regionFirst(region) });
  }
  const shareText = percentText(share);
  let title = CARDS.paymentsTake({ share: shareText });
  let body: string[] = [];
  let step: BenchmarkCard['step'] = { label: CARDS.seePayoffs, hash: '#loans' };
  if (!placed) {
    // The title and the households' figure say it all; no step fits a debt that isn't there.
    title = CARDS.noPayments;
    const repaying = quoted.find((ref) => ref.value !== null);
    body = repaying
      ? [
          CARDS.othersRepay({
            share: rateText(repaying.value ?? 0),
            inRegion,
            year: repaying.year,
          }),
        ]
      : [];
    step = null;
  } else if (band?.band === 'high' && line !== null) {
    step = { label: CARDS.seeFirstToEnd, hash: '#loans' };
    if (region === 'HR') body = [CARDS.overLineHR({ line: rateText(line) })];
    else if (region === 'US') body = [CARDS.overLineUS];
    else body = [CARDS.overLineBorrowed({ inRegion, line: rateText(line) })];
  } else if (bands.length > 0) {
    const next = facts.debts
      .filter((debt): debt is Debt & { ends: string } => debt.kind === 'loan' && !!debt.ends)
      .sort((a, b) => a.ends.localeCompare(b.ends))[0];
    if (next) {
      body = [
        CARDS.nextToEnd({
          debt: debtName(next),
          month: monthYear(next.ends),
          amount: money(next.payment ?? 0),
        }),
      ];
    }
  }
  return cardOf({
    id: 'debt-payments',
    metric: 'debt.serviceShare',
    eyebrow: CARDS.payments,
    tags,
    title,
    body,
    bar:
      !placed || line === null
        ? null
        : barOf(
            bands,
            share,
            { from: 0, to: 60 },
            rateText,
            CARDS.paymentsBar({ line: rateText(line), share: shareText })
          ),
    note,
    step,
    where: whereFrom('debt.serviceShare', region, bands, quoted),
    provisional: provisionalOf(facts),
  });
}

// ---------------------------------------------------------------------------------------------
// Subscriptions (circle 2)

const BAND_ORDER: Readonly<Record<Band, number>> = { low: 0, typical: 1, high: 2 };

/** The sentence a subscription card says per band, and the sources it names besides the bands'. */
interface SubscriptionWords {
  said: Record<Band, string>;
  named: readonly string[];
}

/**
 * The US and the UK have figures of their own (guidance.md 5.2, worked for the US). The euro regions
 * compare the count with the UK's (D4) and have no spend figure.
 */
function subscriptionWords(region: RegionId): SubscriptionWords {
  if (region === 'US') {
    return {
      said: { high: CARDS.manyUS, typical: CARDS.usualUS, low: CARDS.fewUS },
      named: ['self-subscriptions-2026', 'cnet-subscriptions-2026'],
    };
  }
  if (region === 'UK') {
    return {
      said: { high: CARDS.manyUK, typical: CARDS.usualUK, low: CARDS.fewUK },
      named: ['dbt-subscription-traps-2023'],
    };
  }
  return {
    said: {
      high: CARDS.manyBorrowed({ region: CARDS.regionFirst(region) }),
      typical: CARDS.usualBorrowed({ region: CARDS.region(region) }),
      low: CARDS.fewBorrowed({ region: CARDS.region(region) }),
    },
    named: ['dbt-subscription-traps-2023', 'ec-digital-fairness-2024'],
  };
}

/** A count or a share of one per adult, as the bar and the body write it: "3", "2.5". */
const countText = (value: number): string =>
  formatNumber(Math.round(value * 10) / 10, { maximumFractionDigits: 1, useGrouping: false });

/**
 * The subscriptions on Bills beside the usual count per adult, and in the UK and the US beside the
 * usual spend a month (guidance.md 4.4.1, 5.2): one card, in the higher of the two bands. The
 * spend is compared only in the region's own currency. Until the person says how many adults the
 * space covers, it counts one and asks. It waits for 3 tracked months, and firms up at 12, when the
 * yearly ones have come round (benchmarks.json's minData).
 */
export function subscriptionsCard(
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): BenchmarkCard | null {
  const held = facts.subscriptions;
  if (!held || !facts.averaged) return null;
  const region = at.region;
  const money = (n: number) => words.money(Math.round(n));
  const adults = at.adults !== null && at.adults > 0 ? at.adults : 1;
  const perAdult = held.count / adults;
  const countBands = bandsFor('subscriptions.count', region);
  const typical = countBands.find((one) => one.band === 'typical');
  const high = countBands.find((one) => one.band === 'high');
  if (!typical || typical.min === null || typical.max === null || !high || high.min === null) {
    return null;
  }
  const countBand = bandFor('subscriptions.count', region, perAdult);
  const regionInfo = BENCHMARKS.regions.find((one) => one.id === region);
  const spendShown = regionInfo !== undefined && regionInfo.currency === at.currency;
  const spendBands = spendShown ? bandsFor('subscriptions.monthlySpend', region) : [];
  const spendBand =
    spendBands.length > 0
      ? bandFor('subscriptions.monthlySpend', region, held.perMonth / adults)
      : null;
  const band = [countBand?.band, spendBand?.band]
    .filter((one): one is Band => one !== undefined)
    .sort((a, b) => BAND_ORDER[b] - BAND_ORDER[a])[0];
  const borrowed = typical.borrowedFrom;
  const { said, named } = subscriptionWords(region);
  let body: string;
  let step: { label: string; hash: string };
  if (band === 'high') {
    body = `${CARDS.aYear({ amount: money(held.perMonth * 12) })} ${said.high}`;
    step = { label: CARDS.reviewOnBills, hash: '#bills' };
  } else if (band === 'typical') {
    body = `${said.typical} ${CARDS.keepOrDrop}`;
    step = { label: CARDS.openBills, hash: '#bills' };
  } else {
    body = `${said.low} ${CARDS.notHereYet}`;
    step = { label: CARDS.importAnother, hash: '#import' };
  }
  const paragraphs = [body];
  if (adults > 1) {
    paragraphs.push(CARDS.perAdult(adults >= 3 ? '3' : '2', { count: countText(perAdult) }));
  }
  const tags: CardTag[] = band ? [{ kind: 'band', text: CARDS.band(band) }] : [];
  if (borrowed) {
    tags.push({ kind: 'borrowed', text: CARDS.figuresOf(borrowed) });
  }
  return cardOf({
    id: 'subscriptions',
    metric: 'subscriptions.count',
    eyebrow: CARDS.subscriptions,
    tags,
    title:
      held.count === 0
        ? CARDS.noSubscriptions
        : CARDS.subscriptionsCost(held.count, { amount: money(held.perMonth) }),
    body: paragraphs,
    bar: barOf(
      countBands,
      perAdult,
      { from: 0, to: Math.max(10, Math.ceil(high.min * 1.5)) },
      countText,
      CARDS.subscriptionsBar({
        inRegion: CARDS.inRegion(borrowed ?? region),
        from: countText(typical.min),
        to: countText(typical.max - 1),
        count: countText(perAdult),
      })
    ),
    note:
      gapFor('subscriptions.monthlySpend', region) === null
        ? null
        : CARDS.noSpendFigure({ region: CARDS.regionFirst(region) }),
    step,
    where: whereFrom('subscriptions.count', region, [...countBands, ...spendBands], [], named),
    provisional: provisionalOf(facts),
    ...(at.adults === null ? { ask: 'household' as const } : {}),
  });
}

// ---------------------------------------------------------------------------------------------
// Groceries, eating out and transport, as shares of spending (circle 2)

/** What the sentences of a share card name: the region, and the spread across income groups. */
interface ShareSaid {
  inRegion: string;
  range: string;
  year: number;
}

/** What a share card says, per metric (guidance.md 5.3). */
interface ShareCopy {
  id: string;
  metric: MetricId;
  kind: Kind;
  eyebrow: () => string;
  title: (share: string, perMonth: string, band: Band | undefined) => string;
  high: (said: ShareSaid) => string;
  low: (said: ShareSaid, facts: GuidanceFacts) => string;
  steps: (facts: GuidanceFacts) => Record<Band, { label: string; hash: string }>;
  /** A note on evidence that runs low in some regions. */
  note?: (region: RegionId) => string | null;
}

const SHARES: readonly ShareCopy[] = [
  {
    id: 'groceries',
    metric: 'spending.foodAtHome',
    kind: 'groceries',
    eyebrow: () => CARDS.groceries,
    title: (share) => CARDS.groceriesTake({ share }),
    high: (said) => CARDS.groceriesHigh(said),
    low: (said) => CARDS.groceriesLow(said),
    steps: () => ({
      high: { label: CARDS.groceryBudget, hash: '#budgets' },
      typical: { label: CARDS.lastYear, hash: '#analytics' },
      low: { label: CARDS.checkFood, hash: '#transactions' },
    }),
  },
  {
    id: 'eating-out',
    metric: 'spending.eatingOut',
    kind: 'eating_out',
    eyebrow: () => CARDS.eatingOut,
    title: (share, amount, band) =>
      band === 'high'
        ? CARDS.eatingOutTakesMuch({ share, amount })
        : CARDS.eatingOutTakes({ share }),
    high: (said) => CARDS.eatingOutHigh(said),
    low: (said) => CARDS.eatingOutLow(said),
    steps: () => ({
      high: { label: CARDS.eatingOutBudget, hash: '#budgets' },
      typical: { label: CARDS.monthByMonth, hash: '#analytics' },
      low: { label: CARDS.checkSorting, hash: '#transactions' },
    }),
    note: (region) => (region === 'HR' || region === 'EU27' ? CARDS.eatingOutNote : null),
  },
  {
    id: 'transport',
    metric: 'spending.transport',
    kind: 'transport',
    eyebrow: () => CARDS.transport,
    title: (share) => CARDS.transportTakes({ share }),
    high: (said) => CARDS.transportHigh(said),
    low: (said, facts) => (facts.firm ? CARDS.transportLow(said) : CARDS.transportLowEarly(said)),
    steps: (facts) => {
      const byMonth = { label: CARDS.transportByMonth, hash: '#analytics' };
      return {
        high: byMonth,
        typical: byMonth,
        low: facts.firm ? byMonth : { label: CARDS.importRest, hash: '#import' },
      };
    },
  },
];

/** The spread across income groups the copy quotes: "11.7% to 14.7%" and its year. */
function groupRangeOf(metric: MetricId, region: RegionId): Reference | null {
  return (
    referencesFor(metric, region).find(
      (ref) => ref.kind === 'groupRange' && ref.min !== undefined && ref.max !== undefined
    ) ?? null
  );
}

function shareCard(
  copy: ShareCopy,
  perMonth: number,
  spending: number,
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): BenchmarkCard | null {
  const region = at.region;
  const range = groupRangeOf(copy.metric, region);
  const bands = bandsFor(copy.metric, region);
  const typical = bands.find((one) => one.band === 'typical');
  if (!range || !typical || typical.max === null) return null;
  const share = (perMonth / spending) * 100;
  const band = bandFor(copy.metric, region, share);
  const said: ShareSaid = {
    inRegion: CARDS.inRegion(region),
    range: CARDS.range({ from: averageText(range.min ?? 0), to: averageText(range.max ?? 0) }),
    year: range.year,
  };
  let body: string;
  if (band?.band === 'high') body = copy.high(said);
  else if (band?.band === 'typical') body = CARDS.shareTypical(said);
  else body = copy.low(said, facts);
  return cardOf({
    id: copy.id,
    metric: copy.metric,
    eyebrow: copy.eyebrow(),
    tags: bandTag(band),
    title: copy.title(percentText(share), words.money(Math.round(perMonth)), band?.band),
    body: [body],
    bar: barOf(
      bands,
      share,
      { from: 0, to: Math.max(10, Math.ceil((typical.max * 1.6) / 5) * 5) },
      rateText,
      barWords(bands, region, share)
    ),
    note: copy.note?.(region) ?? null,
    step: copy.steps(facts)[band?.band ?? 'low'],
    where: whereFrom(copy.metric, region, bands, [range]),
    provisional: provisionalOf(facts),
  });
}

/**
 * Groceries, eating out and transport as shares of spending, once the averages run and enough of
 * the spending has a category to be shared out (`SORTED_SHARE`, the file's minimum): before that,
 * one card in their place says how much has one.
 */
export function spendingShareCards(
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): BenchmarkCard[] {
  const byKind = facts.spendingByKind;
  const spending = facts.spending;
  if (!byKind || spending === null || !(spending > 0)) return [];
  const sorted = facts.sortedShare ?? 0;
  if (sorted < SORTED_SHARE) {
    return [
      cardOf({
        id: 'spending-unsorted',
        metric: 'spending.foodAtHome',
        eyebrow: CARDS.shares,
        tags: [],
        title: CARDS.sorted({ share: formatPercent(shareOf(sorted, 100, false)) }),
        body: [
          CARDS.sortedNeeds({
            inRegion: CARDS.inRegion(at.region),
            share: formatPercent(SORTED_SHARE),
          }),
        ],
        bar: null,
        note: null,
        step: { label: CARDS.sortEntries, hash: '#transactions?uncategorised=1' },
        where: null,
        provisional: null,
      }),
    ];
  }
  return SHARES.map((copy) =>
    shareCard(copy, byKind[copy.kind] ?? 0, spending, facts, words, at)
  ).filter((card): card is BenchmarkCard => card !== null);
}

// ---------------------------------------------------------------------------------------------
// Housing costs, as a share of take-home pay (circle 2)

/** The kinds a home costs: rent or the mortgage, and its energy, water and charges. */
const HOUSING_KINDS: readonly Kind[] = ['housing', 'utilities'];

const RENTING: ReadonlySet<string> = new Set(['rentPrivate', 'rentSocial']);

/** The regions Eurostat's overburden figures cover. */
const EUROSTAT_HOUSING: ReadonlySet<RegionId> = new Set(['EU27', 'DE', 'HR']);

/** Who England's figures compare a household with, by tenure: the survey's groups. */
const englandGroup = (tenure: string | null) =>
  tenure === 'rentPrivate' || tenure === 'rentSocial' ? tenure : 'mortgage';

export function housingCard(
  facts: GuidanceFacts,
  _words: LedgerWords,
  at: CardContext
): BenchmarkCard | null {
  const income = facts.income;
  const byKind = facts.spendingByKind;
  if (!byKind || income === null || !(income > 0)) return null;
  const housing = HOUSING_KINDS.reduce((sum, kind) => sum + (byKind[kind] ?? 0), 0);
  if (!(housing > 0)) return null;
  const region = at.region;
  const inRegion = CARDS.inRegion(region);
  const tenure = at.tenure;
  const renting = tenure !== null && RENTING.has(tenure);
  const bands = bandsFor('housing.share', region, { tenure });
  const typical = bands.find((one) => one.band === 'typical');
  const share = (housing / income) * 100;
  const band = bandFor('housing.share', region, share, { tenure });
  const refs = referencesFor('housing.share', region);
  const byUnit = (unit: string) => refs.find((ref) => ref.unit === unit && ref.value !== null);
  const average = byUnit('percent of disposable income');
  const quoted: Reference[] = [];
  const quote = (ref: Reference | undefined): number | null => {
    if (!ref || ref.value === null) return null;
    quoted.push(ref);
    return ref.value;
  };
  // England's figures are by tenure: the typical band starts at its group's own share.
  const england = { share: rateText(typical?.min ?? 0), year: typical?.year ?? 0 };
  const said: string[] = [];
  let step: { label: string; hash: string };
  if (band?.band === 'high') {
    step = { label: CARDS.seeTheRest, hash: '#analytics' };
    if (region === 'US') {
      said.push(CARDS.housingOverUS);
    } else {
      const over = EUROSTAT_HOUSING.has(region)
        ? byUnit(renting ? 'percent of market-rate renters' : 'percent of people')
        : undefined;
      const overShare = quote(over);
      if (overShare === null || !over) {
        said.push(CARDS.housingOver);
      } else {
        const others = { share: rateText(overShare), inRegion, year: over.year };
        said.push(renting ? CARDS.housingOverRenters(others) : CARDS.housingOverToo(others));
      }
    }
  } else if (band?.band === 'typical') {
    step = { label: CARDS.compareRentBuy, hash: '#rentBuy' };
    if (region === 'US') {
      const renters = byUnit('percent of renter households');
      said.push(
        renting && renters && quote(renters) !== null
          ? CARDS.housingUSRenters({ year: renters.year })
          : CARDS.housingUS
      );
    } else if (region === 'UK') {
      said.push(CARDS.housingEngland(englandGroup(tenure), england));
    } else {
      const value = quote(average);
      if (value !== null && average) {
        const figure = { inRegion, average: averageText(value), year: average.year };
        said.push(CARDS.housingAverage(figure));
      }
      if (renting && region === 'HR') {
        const over = quote(byUnit('percent of market-rate renters'));
        if (over !== null) said.push(CARDS.housingRentersHR({ share: rateText(over) }));
      } else if (renting && region === 'DE') {
        const rent = byUnit('percent of net income');
        const rentShare = quote(rent);
        if (rentShare !== null && rent) {
          said.push(CARDS.housingRentersDE({ share: rateText(rentShare), year: rent.year }));
        }
      }
    }
  } else {
    step = { label: CARDS.putToCushion, hash: '#goals' };
    if (region === 'US') {
      said.push(CARDS.housingUnderUS);
    } else if (region === 'UK') {
      said.push(CARDS.housingUnderEngland(englandGroup(tenure), england));
    } else {
      const value = quote(average);
      if (value !== null && average) {
        const figure = { average: averageText(value), year: average.year };
        said.push(CARDS.housingUnder({ ...figure, whose: CARDS.whose(region) }));
      }
    }
    said.push(CARDS.roomLeft);
  }
  return cardOf({
    id: 'housing',
    metric: 'housing.share',
    eyebrow: CARDS.housing,
    tags: bandTag(band),
    title: CARDS.housingTakes({ share: percentText(share) }),
    body: [said.join(' ')],
    bar: barOf(bands, share, { from: 0, to: 60 }, rateText, barWords(bands, region, share)),
    note: null,
    step,
    where: whereFrom('housing.share', region, bands, quoted),
    provisional: provisionalOf(facts),
    ...(tenure === null ? { ask: 'tenure' as const } : {}),
  });
}

// ---------------------------------------------------------------------------------------------

/**
 * The cards one circle's view shows under How you compare (guidance.md 3.3). The circles that have
 * any are `CARD_CIRCLES` (circleView.ts), which the view reads without loading this module.
 */
export function circleCards(
  circle: CircleNumber,
  facts: GuidanceFacts,
  words: LedgerWords,
  at: CardContext
): BenchmarkCard[] {
  const cards: (BenchmarkCard | null)[] = [];
  switch (circle) {
    case 2:
      cards.push(
        subscriptionsCard(facts, words, at),
        ...spendingShareCards(facts, words, at),
        housingCard(facts, words, at)
      );
      break;
    case 3:
      cards.push(cushionCard(facts, words, at), shockCard(facts, words, at));
      break;
    case 4:
      cards.push(
        cushionCard(facts, words, at),
        shockCard(facts, words, at),
        ...debtRateCards(facts, words, at),
        debtPaymentsCard(facts, words, at)
      );
      break;
    case 5:
      cards.push(savingsCard(facts, words, at));
      break;
    default:
      break;
  }
  return cards.filter((card): card is BenchmarkCard => card !== null);
}
