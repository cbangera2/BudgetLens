import type { BudgetLensDatabase } from "@/db/database"
import type { BudgetLensRepositories } from "@/domain/repositories"
import { clearDemoManifest } from "@/features/demo/demo-manifest"
import { isDemoDataOnly } from "@/features/demo/demo-seed"
import { isBackupEmpty } from "@/features/settings/auto-backup"
import { createBackup, restoreBackup } from "@/features/settings/backup"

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

const byKey = (rows: unknown): unknown[] =>
  Array.isArray(rows) ? rows.toSorted((a, b) => rowKey(a).localeCompare(rowKey(b))) : []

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
        ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b)))
        : value,
    ),
  )
}

export async function takeSnapshot(repositories: BudgetLensRepositories): Promise<Snapshot> {
  const backup = await createBackup(repositories)
  const text = JSON.stringify(backup)
  return {
    text,
    hash: await fingerprint(text),
    hasData: !isBackupEmpty(backup) && !isDemoDataOnly(backup.imports),
  }
}

export async function applySnapshot(db: BudgetLensDatabase, text: string): Promise<void> {
  await restoreBackup(db, JSON.parse(text))
  // Any sample rows are gone now, so nothing is left to clean up.
  clearDemoManifest()
}
