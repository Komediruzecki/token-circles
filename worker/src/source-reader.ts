// A stored source read again as an import reads its row today: what unlinking a transfer, Separate
// (shared/joinedLines.ts) and undoing an import make a row from. The profile's accounts, categories
// and rules are read once for all the rows that come apart in one request: D1 answers about a
// thousand queries a request, and an undo can take hundreds of rows apart.
import * as db from './db';
import { loadProfileBankImportRules } from './bank-import-rules';
import { resolveProfileBaseCurrency } from './base-currency';
import { planImport } from '../../shared/importPlan';
import type { ImportRowFields, PlannedRow } from '../../shared/importPlan';
import { importOptionsWithRules } from '../../shared/bankImport/rulesSpec';
import { calendarDateIn } from '../../shared/calendarDate';
import { effectiveLinkSettings } from '../../shared/transferLinks';
import type { LinkSettings } from '../../shared/transferLinks';
import { rebuiltRow } from '../../shared/transferReviews';
import type { PlanRefusal } from '../../shared/transferReviews';

/** The columns of a `transaction_sources` row a `ReviewSource` holds. */
export const SOURCE_COLUMNS = `id, transaction_id, side, status, posted_date, raw_amount, raw_currency,
  raw_description, raw_account, raw_counterparty, raw_type, raw_category, import_id`;

export interface SourceReader {
  /** The profile's categories. Who makes one while rows come apart adds it here. */
  readonly categories: { id: number; name: string; type: string | null }[];
  /** How the profile's rules have its transfers linked. */
  readonly linkSettings: LinkSettings;
  /**
   * The row a source makes with the rules of the day, with nothing stored to match, nothing to
   * link and no category made; or why it makes none. `transactionId`: the row it comes off.
   */
  read(fields: ImportRowFields, transactionId: number): PlannedRow | PlanRefusal;
}

async function loadSourceReader(DB: D1Database, pid: number): Promise<SourceReader> {
  const accounts = await db.all<{ id: number; name: string; bank_name: string | null }>(
    DB,
    'SELECT id, name, bank_name FROM accounts WHERE profile_id = ?',
    pid
  );
  const categories = await db.all<{ id: number; name: string; type: string | null }>(
    DB,
    'SELECT id, name, type FROM categories WHERE profile_id = ?',
    pid
  );
  const rules = await loadProfileBankImportRules(DB, pid);
  const fromRules = importOptionsWithRules(rules.spec, {
    handling: { mirroredMoves: 'keep-both' },
  });
  const defaultCurrency = await resolveProfileBaseCurrency(DB, pid, undefined, false);
  return {
    categories,
    linkSettings: effectiveLinkSettings(fromRules.handling),
    read: (fields, transactionId) =>
      rebuiltRow(
        planImport(
          [fields],
          { accounts, categories, transactions: [] },
          {
            accountTypes: fromRules.accountTypes,
            approvedCategories: [],
            today: calendarDateIn('UTC'),
            defaultCurrency,
            preview: false,
            noMeansOfPayment: 'credit-destination',
            handling: { ...fromRules.handling, mirroredMoves: 'keep-both' },
            ruleRoles: fromRules.ruleRoles,
            // The rule set's transfer rules and sub-account wording, as an import reads the row.
            transferRules: rules.effective.transferRules,
            subAccountPhrases: fromRules.subAccountPhrases,
          }
        ),
        transactionId
      ),
  };
}

/** The profile's reader, loaded when the first row needs it and shared by the rest. */
export function sourceReader(DB: D1Database, pid: number): () => Promise<SourceReader> {
  let loaded: Promise<SourceReader> | undefined;
  return () => (loaded ??= loadSourceReader(DB, pid));
}
