import { z } from "zod"

import type { BudgetLensDatabase } from "@/db/database"
import type { BudgetLensRepositories } from "@/domain/repositories"

import {
  readReceiptImages,
  readUserSettings,
  restoreReceiptImages,
  restoreUserSettings,
} from "./browser-data"

export const BACKUP_VERSION = 3

export async function createBackup(
  repositories: BudgetLensRepositories,
  exportedAt = new Date().toISOString(),
) {
  const [
    transactions,
    wealth,
    wealthBreakdown,
    wealthAccounts,
    budgets,
    imports,
    transactionGroups,
  ] = await Promise.all([
    // As stored: the list view drops a link whose purchase is excluded or deleted for now.
    repositories.transactions.listStored(),
    repositories.wealth.list(),
    repositories.wealthBreakdown.list(),
    repositories.wealthAccounts.list(),
    repositories.budgets.list(),
    repositories.imports.list(),
    repositories.transactionGroups.list({ includeArchived: true }),
  ])

  const backup = {
    format: "budgetlens-backup",
    version: BACKUP_VERSION,
    exportedAt,
    transactions: transactions.toSorted((left, right) => right.date.localeCompare(left.date)),
    wealth,
    wealthBreakdown,
    wealthAccounts,
    budgets,
    imports,
    transactionGroups,
    settings: readUserSettings(),
  } as const
  const receipts = await readReceiptImages()
  return receipts.length ? { ...backup, receipts } : backup
}

export async function clearAllData(repositories: BudgetLensRepositories) {
  await Promise.all([
    repositories.transactions.clear(),
    repositories.wealth.clear(),
    repositories.wealthBreakdown.clear(),
    repositories.wealthAccounts.clear(),
    repositories.budgets.clear(),
    repositories.imports.clear(),
    repositories.transactionGroups.clear(),
  ])
}

const nullableString = z.string().nullable()

/** A real `YYYY-MM-DD` day; anything else would break every dated view. */
const calendarDate = z.string().refine((value) => {
  const time = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}, "Dates must be YYYY-MM-DD calendar dates.")

const backupTransactionSchema = z.object({
  id: z.string().min(1),
  date: calendarDate,
  description: z.string(),
  amountMinor: z.number().int(),
  category: nullableString,
  transactionType: nullableString,
  accountName: nullableString,
  accountType: nullableString,
  provider: nullableString,
  labels: z.array(z.string()),
  notes: nullableString,
  groupId: nullableString,
  shared: z.boolean(),
  shareCount: z.number().int(),
  excluded: z.boolean().optional(),
  reimbursementId: nullableString.optional(),
  paybackForId: nullableString.optional(),
  importBatchId: z.string().min(1),
  fingerprint: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})

const backupWealthSchema = z.object({
  id: z.string().min(1),
  series: z.enum(["netWorth", "investment"]),
  date: calendarDate,
  valueMinor: z.number().int(),
  importBatchId: z.string().min(1),
  fingerprint: z.string().min(1),
  createdAt: z.string().min(1),
})

const backupWealthBreakdownSchema = z.object({
  id: z.string().min(1),
  date: calendarDate,
  section: z.enum(["assets", "debts"]),
  segment: z.enum(["cash", "investments", "property", "creditCards", "loans"]),
  valueMinor: z.number().int(),
  descriptor: nullableString,
  importBatchId: z.string().min(1),
  fingerprint: z.string().min(1),
  createdAt: z.string().min(1),
})

const backupWealthAccountSchema = z.object({
  id: z.string().min(1),
  date: calendarDate,
  accountType: z.enum(["cash", "investments", "property"]),
  sourceLabel: z.string().min(1),
  valueMinor: z.number().int(),
  descriptor: nullableString,
  importBatchId: z.string().min(1),
  fingerprint: z.string().min(1),
  createdAt: z.string().min(1),
})

const backupImportBatchSchema = z.object({
  id: z.string().min(1),
  kind: z.enum([
    "transactions",
    "bundle",
    "wealthBreakdown",
    "wealthAccounts",
    "netWorth",
    "investment",
  ]),
  sourceName: z.string(),
  sourceHash: z.string().min(1),
  rowCount: z.number().int(),
  importedCount: z.number().int(),
  skippedCount: z.number().int(),
  replacedCount: z.number().int(),
  importedAt: z.string().min(1),
})

const backupBudgetSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  amountMinor: z.number().int(),
  period: z.enum(["monthly", "yearly"]),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})

const backupTransactionGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: nullableString,
  color: z.enum(["violet", "blue", "emerald", "amber", "rose", "cyan", "orange", "pink"]),
  startDate: calendarDate.nullable(),
  endDate: calendarDate.nullable(),
  budgetMinor: z.number().int().nullable(),
  archived: z.boolean(),
  trip: z
    .object({
      destinations: z.array(z.string()),
      notes: z.string(),
      status: z.enum(["taken", "planned"]),
      removedIds: z.array(z.string()),
    })
    .optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})

const backupFileSchema = z.object({
  format: z.literal("budgetlens-backup"),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.string().optional(),
  transactions: z.array(backupTransactionSchema),
  wealth: z.array(backupWealthSchema),
  wealthBreakdown: z.array(backupWealthBreakdownSchema),
  wealthAccounts: z.array(backupWealthAccountSchema),
  budgets: z.array(backupBudgetSchema),
  imports: z.array(backupImportBatchSchema),
  transactionGroups: z.array(backupTransactionGroupSchema),
  // Optional so backups written before these were included still restore.
  settings: z.record(z.string(), z.string()).optional(),
  receipts: z
    .array(z.object({ hash: z.string().min(1), type: z.string(), base64: z.string() }))
    .optional(),
})

export interface RestoreReceipt {
  transactions: number
  wealth: number
  wealthBreakdown: number
  wealthAccounts: number
  budgets: number
  imports: number
  transactionGroups: number
}

export interface BackupPreview {
  exportedAt: string | undefined
  counts: RestoreReceipt
}

function invalidBackupError(detail?: string): Error {
  const hint =
    'Invalid BudgetLens backup: expected format "budgetlens-backup" ' +
    `version ${BACKUP_VERSION}. Version-1 bundles restore through Imports.`
  return new Error(detail ? `${hint} ${detail}` : hint)
}

function parseBackupFile(backup: unknown) {
  const parsed = backupFileSchema.safeParse(backup)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    throw invalidBackupError(
      first ? `(${first.path.join(".") || "root"}: ${first.message})` : undefined,
    )
  }
  return parsed.data
}

/**
 * Validate a v3 backup without writing anything. Used for the pre-restore
 * summary so the user sees what a file holds before confirming.
 */
export function previewBackup(backup: unknown): BackupPreview {
  const data = parseBackupFile(backup)
  return {
    exportedAt: data.exportedAt,
    counts: {
      transactions: data.transactions.length,
      wealth: data.wealth.length,
      wealthBreakdown: data.wealthBreakdown.length,
      wealthAccounts: data.wealthAccounts.length,
      budgets: data.budgets.length,
      imports: data.imports.length,
      transactionGroups: data.transactionGroups.length,
    },
  }
}

function financeTables(db: BudgetLensDatabase) {
  return [
    db.transactions,
    db.wealth,
    db.wealthBreakdown,
    db.wealthAccounts,
    db.budgets,
    db.imports,
    db.transactionGroups,
  ]
}

/** The stored rows and settings as one string, to tell whether anything has changed since. */
export async function tableStamp(db: BudgetLensDatabase): Promise<string> {
  const tables = await Promise.all(financeTables(db).map((table) => table.toArray()))
  return JSON.stringify([tables, readUserSettings()])
}

export class ChangedMeanwhileError extends Error {}

/**
 * Exact snapshot restore for v3 backups written by createBackup.
 *
 * Semantics are replace, not merge: every finance table is cleared inside one
 * Dexie transaction and the validated rows are written back with their
 * original ids, so group membership and import-batch links survive intact.
 * Repeating the same restore is idempotent (bulkPut upserts by id).
 * Version-1 bundles keep flowing through the Imports pipeline, not here.
 */
export async function restoreBackup(
  db: BudgetLensDatabase,
  backup: unknown,
  /** A `tableStamp`; the restore is abandoned if the tables no longer match it. */
  unchangedSince?: string,
): Promise<RestoreReceipt> {
  const data = parseBackupFile(backup)

  // Images first: they are addressed by content, so a failure here leaves the data as it was.
  if (data.receipts) await restoreReceiptImages(data.receipts)

  await db.transaction("rw", financeTables(db), async () => {
    // Inside the transaction, so nothing can be written between the check and the clear.
    if (unchangedSince !== undefined && (await tableStamp(db)) !== unchangedSince) {
      throw new ChangedMeanwhileError()
    }
    await Promise.all([
      db.transactions.clear(),
      db.wealth.clear(),
      db.wealthBreakdown.clear(),
      db.wealthAccounts.clear(),
      db.budgets.clear(),
      db.imports.clear(),
      db.transactionGroups.clear(),
    ])
    await Promise.all([
      db.transactions.bulkPut(data.transactions),
      db.wealth.bulkPut(data.wealth),
      db.wealthBreakdown.bulkPut(data.wealthBreakdown),
      db.wealthAccounts.bulkPut(data.wealthAccounts),
      db.budgets.bulkPut(data.budgets),
      db.imports.bulkPut(data.imports),
      db.transactionGroups.bulkPut(data.transactionGroups),
    ])
  })

  if (data.settings) restoreUserSettings(data.settings)

  return {
    transactions: data.transactions.length,
    wealth: data.wealth.length,
    wealthBreakdown: data.wealthBreakdown.length,
    wealthAccounts: data.wealthAccounts.length,
    budgets: data.budgets.length,
    imports: data.imports.length,
    transactionGroups: data.transactionGroups.length,
  }
}
