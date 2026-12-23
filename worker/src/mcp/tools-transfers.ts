import { z } from 'zod';
import { defineTool, guardSize } from './registry';
import { profileArg } from './args';
import { HttpError } from '../http';
import {
  decideTransferReview,
  decideTransferSection,
  listTransferReviews,
  scanTransferReviews,
  unlinkTransfer,
} from '../transfer-reviews';
import { importCheckedPeriod, listCheckedPeriod, skipCheckedPeriod } from '../checked-period';
import { requestTimeZone } from '../local-date';
import { MAX_CHECKED_PERIOD_IDS, readCheckedPeriodRequest } from '../../../shared/checkedPeriod';

// Transfers to check and linked transfers (shared/transferReviews.ts), as the review routes serve
// them. The two tools that change data run as a dry run unless dryRun: false is sent, so an agent
// sees what a decision does before it makes it.

defineTool({
  name: 'list_transfer_reviews',
  title: 'List transfers to check',
  description:
    'Pairs of rows an import thought may be one move between two accounts, but not surely enough to link on its own: rows days apart, a row that could pair with more than one other, a pair filed under a category that counts in totals, pairs before the day linking starts, and card top-ups the bank booked to one account while another recorded the money arriving. Each item names both rows, the transfer linking would make, the reason in words, and whether linking the section "as suggested" takes it. Both rows are in the app as they are until someone decides. A "waiting" item names one row: money moved to or from a sub-account (a pocket, a vault) the profile has no account for, kept out of totals under Sub-account moves until an import brings the move that funded it; that import links them.',
  scope: 'read',
  input: z.object({ ...profileArg }).strict(),
  handler: async (c, _args, profileId) => guardSize(await listTransferReviews(c.env.DB, profileId)),
});

defineTool({
  name: 'decide_transfer_review',
  title: 'Link, keep apart or dismiss transfers to check',
  description:
    'Decide one item from list_transfer_reviews by id, or every item of one section ("pair" or "card_wallet") as suggested. link makes the two rows one transfer: the first row is kept and takes both rows\' sources, the second row is deleted. keep_apart stores that the rows are two moves, and no import proposes the pair again. dismiss closes the item without a decision. A card top-up needs "to", the id of the account that got the money, unless it has a suggested one; sameRoute: true decides the other open card top-ups on the same route the same way. A waiting item has one row, so it cannot be linked: keep it apart or dismiss it. Runs as a dry run unless dryRun is false.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      id: z.number().int().positive().optional().describe('The item to decide.'),
      section: z
        .enum(['pair', 'card_wallet'])
        .optional()
        .describe('Decide every open item of this section as suggested, instead of one item.'),
      action: z.enum(['link', 'keep_apart', 'dismiss']),
      to: z
        .number()
        .int()
        .positive()
        .optional()
        .describe('For a card top-up: the id of the account the money reached.'),
      sameRoute: z
        .boolean()
        .default(false)
        .describe('For a card top-up: decide the open items on the same route the same way.'),
      dryRun: z.boolean().default(true).describe('Show what the decision does without doing it.'),
    })
    .strict()
    .refine((args) => (args.id === undefined) !== (args.section === undefined), {
      message: 'Give either id or section.',
    }),
  handler: async (c, args, profileId) => {
    const { status, body } =
      args.id !== undefined
        ? await decideTransferReview(c.env.DB, profileId, args.id, {
            action: args.action,
            to: args.to ?? null,
            sameRoute: args.sameRoute,
            dryRun: args.dryRun,
          })
        : await decideTransferSection(c.env.DB, profileId, {
            kind: args.section!,
            action: args.action,
            dryRun: args.dryRun,
          });
    if (status !== 200) throw new HttpError(status, String((body as { error: string }).error));
    return body;
  },
});

defineTool({
  name: 'scan_transfer_reviews',
  title: 'Scan stored transactions for unlinked transfers',
  description:
    'Run the transfer matcher over stored transactions that each have one active source record and are not part of a cross-profile transfer. Unique clear pairs auto-link into one transfer when link is true (default), or open in list_transfer_reviews when link is false. Ambiguous, late, counted-category, before-auto-link and card/wallet pairs open in list_transfer_reviews; previously dismissed pairs whose proposal changed resurface, while kept_apart pairs are never proposed again. Runs as a dry run unless dryRun is false.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      link: z
        .boolean()
        .default(true)
        .describe(
          'Auto-link clear unique pairs into one transfer; false opens them for review instead.'
        ),
      dryRun: z
        .boolean()
        .default(true)
        .describe('Show what the scan would link or open without changing anything.'),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const { status, body } = await scanTransferReviews(c.env.DB, profileId, {
      dryRun: args.dryRun,
      link: args.link,
    });
    if (status !== 200) throw new HttpError(status, String((body as { error: string }).error));
    return guardSize(body);
  },
});

defineTool({
  name: 'unlink_transfer',
  title: 'Split a linked transfer back into two rows',
  description:
    'A transfer that holds two source records (one move recorded by both accounts, linked at import or from list_transfer_reviews) splits back into two rows: the kept row as it was before linking, wherever it still reads as linking left it, and the second row read again from its source with the rules of today. The pair is kept apart from then on: no import proposes it again. A row that comes back as a sub-account row (a pocket or vault move the profile has no account for) files under Sub-account moves and waits again in list_transfer_reviews. Runs as a dry run unless dryRun is false.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      transactionId: z.number().int().positive(),
      dryRun: z.boolean().default(true).describe('Show the two rows without splitting.'),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const { status, body } = await unlinkTransfer(
      c.env.DB,
      profileId,
      args.transactionId,
      args.dryRun
    );
    if (status !== 200) throw new HttpError(status, String((body as { error: string }).error));
    return body;
  },
});

// Rows waiting at a balance check (L4a, shared/checkedPeriod.ts), as the review routes serve them.
// Import anyway and Skip run as a dry run unless dryRun: false is sent.

const waitingChoice = {
  ids: z
    .array(z.number().int().positive())
    .min(1)
    .max(MAX_CHECKED_PERIOD_IDS)
    .optional()
    .describe('The rows to act on, by their ids from list_rows_waiting_at_checks.'),
  accountId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Act on every row waiting at one of this account's checks, instead of ids."),
  asOfDate: z
    .string()
    .optional()
    .describe('With accountId: only the rows waiting at the check of this day (YYYY-MM-DD).'),
};

function waitingRequest(args: {
  ids?: number[];
  accountId?: number;
  asOfDate?: string;
  dryRun: boolean;
  confirmCheckChange?: boolean;
  check?: 'keep' | 'move';
}) {
  const request = readCheckedPeriodRequest({
    ids: args.ids,
    account_id: args.accountId,
    as_of_date: args.asOfDate,
    dryRun: args.dryRun,
    confirmCheckChange: args.confirmCheckChange === true,
    check: args.check,
  });
  if (!request.ok) throw new HttpError(400, Object.values(request.fields).join(' '));
  return request.value;
}

defineTool({
  name: 'list_rows_waiting_at_checks',
  title: 'List rows waiting at a balance check',
  description:
    "Rows an import left out because they are dated inside a checked period: after an account's first check and on or before its latest check that matched the count or was accepted, so importing them would change a check. Each row names its date, description, amount, accounts and the checks it waits at, what it does to that account's balance (effect), and a transaction already in the app it may be (twin). The checks list says how many rows wait at each; the accounts list gives each account's balance now, its checks from the earliest waiting row on, and whether moving them can be asked (asks: every one of them is the person's own). Nothing of these rows is in the balances until import_rows_waiting_at_checks imports them, or skip_rows_waiting_at_checks skips them for good. accountId lists only the rows waiting at that account's checks.",
  scope: 'read',
  input: z
    .object({
      ...profileArg,
      accountId: z.number().int().positive().optional().describe("Only this account's rows."),
    })
    .strict(),
  handler: async (c, args, profileId) =>
    guardSize(await listCheckedPeriod(c.env.DB, profileId, args.accountId ?? null)),
});

defineTool({
  name: 'import_rows_waiting_at_checks',
  title: 'Import rows waiting at a balance check anyway',
  description:
    "Import rows from list_rows_waiting_at_checks, by ids, or every row waiting at one account's checks (accountId, with asOfDate for one check). Each row is planned again against the data of today, as its import read it: it may link with a stored row as the other record of a transfer, or turn out to be in the app already. Before choosing check, ask the person what their bank shows now, and offer the two balances: the account's balance now (check: keep) and that plus the rows' effects (check: move). check: move is for rows their typed balance did not have yet: every check on or after the rows' day moves with them, no difference changes and nothing asks; it is refused when a check that would move came from a statement or their bank. check: keep (the default) is for rows the balance had already: importing changes the checks' differences, so without confirmCheckChange the call refuses with the change in words, such as \"This changes your 30 Nov 2026 check by 12.40. Change it anyway?\". A row with a twin may be a payment that is in the app already: ask before importing it, and skip it if it is. A dry run lists every check change or move it would make. The answer gives each account's balance after. The counts are of the rows acted on. Runs as a dry run unless dryRun is false.",
  scope: 'import',
  input: z
    .object({
      ...profileArg,
      ...waitingChoice,
      confirmCheckChange: z
        .boolean()
        .default(false)
        .describe('With check: keep, go ahead although importing changes a balance check.'),
      check: z
        .enum(['keep', 'move'])
        .default('keep')
        .describe(
          "keep: the checks stay as they are and their differences change. move: the checks move with the rows, for rows the person's typed balance did not have yet."
        ),
      dryRun: z.boolean().default(true).describe('Show what importing does without doing it.'),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const { status, body } = await importCheckedPeriod(
      c.env.DB,
      profileId,
      waitingRequest(args),
      requestTimeZone(c)
    );
    if (status !== 200) throw new HttpError(status, String((body as { error: string }).error));
    return body;
  },
});

defineTool({
  name: 'skip_rows_waiting_at_checks',
  title: 'Skip rows waiting at a balance check',
  description:
    "Skip rows from list_rows_waiting_at_checks, by ids, or every row waiting at one account's checks (accountId, with asOfDate for one check). A skipped row is not imported, and later imports of its file skip it too: it is listed by list_deleted_sources, and restore_deleted_sources lets it come back with the next import. The counts are of the rows skipped. Runs as a dry run unless dryRun is false.",
  scope: 'import',
  input: z
    .object({
      ...profileArg,
      ...waitingChoice,
      dryRun: z.boolean().default(true).describe('Show what skipping does without doing it.'),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const { status, body } = await skipCheckedPeriod(c.env.DB, profileId, waitingRequest(args));
    if (status !== 200) throw new HttpError(status, String((body as { error: string }).error));
    return body;
  },
});
