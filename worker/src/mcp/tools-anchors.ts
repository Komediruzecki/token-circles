import { z } from 'zod';
import { defineTool, guardSize } from './registry';
import { DATE, profileArg } from './args';
import { HttpError } from '../http';
import { acceptAnchor, addAnchors, listAnchors, listBalanceChecks, type Answer } from '../anchors';
import { MAX_ANCHORS_PER_REQUEST } from '../../../shared/balanceAnchors';

// Balance anchors (L3), as the anchor routes serve them (anchors.ts). add_anchors runs as a dry
// run unless dryRun: false is sent, so an agent sees the drift each balance would carry first.

function answered({ status, body }: Answer): unknown {
  if (status >= 400) throw new HttpError(status, String((body as { error: string }).error));
  return body;
}

defineTool({
  name: 'list_anchors',
  title: 'List the balance checks of an account',
  description:
    "An account's balance anchors, oldest first: the booked balance at the end of a day, what the rows computed for that day from the anchor before it, the drift between the two, the period it covers, the drift it was saved with, whether it is accepted, holds and the available balance (booked minus holds). The account's balance now is its latest anchor plus the rows after it. The first anchor has no drift. An anchor with source migrated is the opening, worked out from the starting balance.",
  scope: 'read',
  input: z.object({ ...profileArg, accountId: z.number().int().positive() }).strict(),
  handler: async (c, args, profileId) =>
    guardSize(answered(await listAnchors(c.env.DB, profileId, args.accountId))),
});

defineTool({
  name: 'add_anchors',
  title: 'Save balances as balance checks',
  description: `Save up to ${MAX_ANCHORS_PER_REQUEST} booked balances for one account, each at the end of its day: from a statement, a bank or the person. A second balance for a day replaces the first. Each is checked against the rows when saved: a drift past the account's tolerance waits in list_balance_checks until accepted. A balance that matches the rows within the tolerance counts as a check at once, as an accepted one does: changing a row dated on or before it asks first, and an import holds the rows dated there for review. No balance counts as a check on an account with drift_check 0. Holds are shown beside the balance as available = booked minus holds and never count as drift. An account with no anchor yet gets its opening first, worked out from its starting balance, so no balance changes. Runs as a dry run unless dryRun is false: read the drifts, then send it again with dryRun false.`,
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      accountId: z.number().int().positive(),
      anchors: z
        .array(
          z
            .object({
              date: z.string().regex(DATE).describe('The day, YYYY-MM-DD: the balance at its end.'),
              balance: z.number().describe('The booked balance, never the available one.'),
              holds: z.number().min(0).optional().describe('Open holds at that moment.'),
              note: z.string().max(500).optional(),
              source: z.enum(['you', 'statement', 'bank_api']).default('statement'),
            })
            .strict()
        )
        .min(1)
        .max(MAX_ANCHORS_PER_REQUEST),
      dryRun: z.boolean().default(true).describe('Show what saving does without saving.'),
    })
    .strict(),
  handler: async (c, args, profileId) =>
    guardSize(
      answered(
        await addAnchors(
          c.env.DB,
          profileId,
          args.accountId,
          {
            anchors: args.anchors.map((a) => ({
              as_of_date: a.date,
              balance: a.balance,
              holds: a.holds ?? null,
              note: a.note ?? '',
              source: a.source,
            })),
          },
          { dryRun: args.dryRun }
        )
      )
    ),
});

defineTool({
  name: 'accept_anchor',
  title: 'Accept the drift of a balance check',
  description:
    'Accept the drift of one anchor from list_anchors or list_balance_checks: it leaves Balance checks, and the drift stays recorded on the anchor as a dated line in the register, out of spending and income. No transaction is written. The anchor records the drift it has now (drift_at_save) and the rows its period counts now; accepting it again records them again. From then on, changing a row dated on or before it asks first (the change answers 409 with code anchor_check_changes unless it carries confirmCheckChange: true), and an import holds rows dated in its period for review while every row it counted is still there. The opening anchor (source migrated) cannot be accepted.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      accountId: z.number().int().positive(),
      anchorId: z.number().int().positive(),
    })
    .strict(),
  handler: async (c, args, profileId) =>
    answered(await acceptAnchor(c.env.DB, profileId, args.accountId, args.anchorId)),
});

defineTool({
  name: 'list_balance_checks',
  title: 'List balance checks that wait to be accepted',
  description:
    "The profile's anchors whose drift when saved was past their account's tolerance (0.01 unless set), newest first, each with its account, balance, computed balance, drift now and drift when saved. An account with the drift check off (brokerage accounts start that way) never lists one. Explain a drift by adding the missing rows (the drift shrinks), then accept it with accept_anchor.",
  scope: 'read',
  input: z.object({ ...profileArg }).strict(),
  handler: async (c, _args, profileId) =>
    guardSize(answered(await listBalanceChecks(c.env.DB, profileId))),
});
