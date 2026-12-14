import { z } from 'zod';
import { defineTool, guardSize } from './registry';
import { profileArg } from './args';
import { HttpError } from '../http';
import {
  decideTransferReview,
  decideTransferSection,
  listTransferReviews,
  unlinkTransfer,
} from '../transfer-reviews';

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
