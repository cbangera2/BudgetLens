import type { BudgetLensDatabase } from "@/db/database"
import type { BudgetLensRepositories } from "@/domain/repositories"
import { clearDemoManifest, readDemoManifest } from "@/features/demo/demo-manifest"
import { isDemoSourceName } from "@/features/demo/demo-templates"
import { ChangedMeanwhileError, createBackup, restoreBackup } from "@/features/settings/backup"

import { sha256 } from "./crypto"
import type { Snapshot } from "./engine"

// How a screen was last looked at. It travels with the data but should not, on
// its own, count as a change that could conflict with another device.
const VIEW_ONLY_SETTINGS = new Set([
  "budgetlens.spending-view.v1",
  "budgetlens.transactions.view.v1",
  "budgetlens.cashflow.view.v1",
  "budgetlens.budget-form-defaults.v1",
  "budgetlens.transaction-form-defaults.v1",
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function rowKey(row: unknown): string {
  if (!isRecord(row)) return ""
  const key = row.id ?? row.hash
  return typeof key === "string" ? key : ""
}

// Code-unit order, so devices in different languages agree.
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

const byKey = (rows: unknown): unknown[] =>
  Array.isArray(rows) ? rows.toSorted((a, b) => compare(rowKey(a), rowKey(b))) : []

/** The same data gives the same fingerprint, whatever order it was read in. */
export async function fingerprint(text: string): Promise<string> {
  const parsed: unknown = JSON.parse(text)
  const backup = isRecord(parsed) ? parsed : {}
  const settings = isRecord(backup.settings) ? backup.settings : {}
  const tables = [
    "transactions",
    "wealth",
    "wealthBreakdown",
    "wealthAccounts",
    "budgets",
    "imports",
    "transactionGroups",
    "receipts",
  ].map((name) => byKey(backup[name]))
  const kept = Object.keys(settings)
    .filter((key) => !VIEW_ONLY_SETTINGS.has(key))
    .toSorted()
    .map((key) => [key, settings[key]])
  return sha256(
    JSON.stringify([tables, kept], (_, value: unknown) =>
      isRecord(value)
        ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => compare(a, b)))
        : value,
    ),
  )
}

// Settings someone wrote by hand, which a synced copy must not silently replace.
const AUTHORED_SETTINGS = [
  "budgetlens.transaction-rules.v1",
  "budgetlens.paycheck-plans.v1",
  "budgetlens.csv-mapping-profiles.v1",
  "budgetlens.custom-charts.v1",
  "budgetlens.savedViews.v1",
]

/** True when anything here did not come from the untouched sample data. */
function holdsOwnData(backup: Awaited<ReturnType<typeof createBackup>>): boolean {
  const demo = new Set(
    backup.imports.filter((batch) => isDemoSourceName(batch.sourceName)).map((batch) => batch.id),
  )
  const manifest = readDemoManifest()
  const seeded = new Set([...(manifest?.budgetIds ?? []), ...(manifest?.groupIds ?? [])])
  const imported = [
    ...backup.transactions,
    ...backup.wealth,
    ...backup.wealthBreakdown,
    ...backup.wealthAccounts,
  ]
  return (
    backup.imports.some((batch) => !demo.has(batch.id)) ||
    imported.some((row) => !demo.has(row.importBatchId)) ||
    [...backup.budgets, ...backup.transactionGroups].some((row) => !seeded.has(row.id)) ||
    AUTHORED_SETTINGS.some((key) => !["[]", "{}", undefined].includes(backup.settings[key]))
  )
}

export async function takeSnapshot(repositories: BudgetLensRepositories): Promise<Snapshot> {
  const backup = await createBackup(repositories)
  const text = JSON.stringify(backup)
  return {
    text,
    hash: await fingerprint(text),
    hasData: holdsOwnData(backup),
  }
}

/** Replaces local data, unless the tables no longer match `seen`. */
export async function applySnapshot(
  db: BudgetLensDatabase,
  text: string,
  seen?: string,
): Promise<boolean> {
  try {
    await restoreBackup(db, JSON.parse(text), seen)
  } catch (error) {
    if (error instanceof ChangedMeanwhileError) return false
    throw error
  }
  // Any sample rows are gone now, so nothing is left to clean up.
  clearDemoManifest()
  return true
}
