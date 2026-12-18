/**
 * The response schemas ApiClient checks answers against (core/api.ts), by name.
 *
 * Loaded on demand, in a chunk of its own: zod and the schemas are most of what the typed client
 * would otherwise put in the entry chunk, and the first screen draws before any checked answer
 * arrives. ApiClient.request starts this import alongside its request, so the chunk is on its way
 * while the network answers, and the service worker precaches it like every other chunk.
 */
// Zod's JIT-disable config first, before any schema here is defined (see core/zodConfig.ts).
import './zodConfig'
import { z } from 'zod'
import * as Schemas from '../schemas/models.js'

export const apiSchemas = {
  profiles: z.array(Schemas.ProfileSchema),
  profile: Schemas.ProfileSchema,
  transactionList: z.union([
    z.array(Schemas.TransactionSchema),
    z.object({ rows: z.array(Schemas.TransactionSchema) }).loose(),
  ]),
  transaction: Schemas.TransactionSchema,
  // `GET /api/transactions?keyset=1` (shared/transactionPage.ts), or the old list a server from
  // before keyset paging answers the same request with (transactionPageSource.ts falls back).
  transactionPage: z.union([
    z.object({
      keyset: z.literal(true),
      rows: z.array(Schemas.TransactionSchema),
      next_cursor: z.string().nullable(),
      day_totals: z
        .record(z.string(), z.object({ net: z.number(), flow: z.boolean(), transfers: z.number() }))
        .optional(),
      summary: z
        .object({
          count: z.number(),
          income: z.number(),
          expense: z.number(),
          income_count: z.number(),
          expense_count: z.number(),
          transfer_count: z.number(),
          uncategorised: z.number(),
          uncategorised_all: z.number(),
          reconciled: z.number(),
          scope_count: z.number(),
        })
        .optional(),
    }),
    z.array(z.unknown()),
    z.object({ rows: z.array(z.unknown()) }).loose(),
  ]),
  categories: z.array(Schemas.CategorySchema),
  category: Schemas.CategorySchema,
  accounts: z.array(Schemas.AccountSchema),
  account: Schemas.AccountSchema,
  createdId: z.object({ id: z.number() }),
  budgets: z.array(Schemas.BudgetSchema),
  budget: Schemas.BudgetSchema,
  savingsGoals: z.array(Schemas.SavingsGoalSchema),
  savingsGoal: Schemas.SavingsGoalSchema,
  loans: z.array(Schemas.LoanSchema),
  loan: Schemas.LoanSchema,
  bills: z.array(Schemas.BillSchema),
  bill: Schemas.BillSchema,
  settings: Schemas.SettingsSchema,
  importLogs: z.array(z.looseObject({ id: z.number(), created_at: z.string() })),
} satisfies Record<string, z.ZodType>

export type ApiSchemaName = keyof typeof apiSchemas

/** What a named schema hands back once an answer passes it. */
export type ApiSchemaOutput<K extends ApiSchemaName> = z.output<(typeof apiSchemas)[K]>
