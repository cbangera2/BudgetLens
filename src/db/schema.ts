// Leaf module with no imports: the self-hosted server reads it as well, to know
// which tables exist and which indexes must stay unique.

/** Dexie store definitions of the finance tables. Every table is keyed `&id`. */
export const FINANCE_STORES = {
  transactions:
    "&id, date, fingerprint, importBatchId, category, transactionType, accountName, updatedAt, groupId",
  wealth: "&id, &[series+date], series, date, fingerprint, importBatchId, createdAt",
  wealthBreakdown:
    "&id, &[segment+date], segment, section, date, fingerprint, importBatchId, createdAt",
  wealthAccounts:
    "&id, &[accountType+sourceLabel+date], accountType, sourceLabel, date, fingerprint, importBatchId, createdAt",
  imports: "&id, sourceHash, importedAt, kind",
  budgets: "&id, category, period, updatedAt",
  transactionGroups: "&id, name, archived",
} as const

export type FinanceTable = keyof typeof FINANCE_STORES

export const FINANCE_TABLES: readonly FinanceTable[] = [
  "transactions",
  "wealth",
  "wealthBreakdown",
  "wealthAccounts",
  "imports",
  "budgets",
  "transactionGroups",
]

/**
 * Extra stores in the server-mode database only. `_outbox` holds changes the
 * editor has not sent yet; `_sync` holds this device's sync state.
 */
export const SYNC_STORES = {
  _outbox: "++seq, batch",
  _sync: "&key",
} as const

export interface UniqueIndex {
  name: string
  fields: string[]
}

/** Unique indexes other than the primary key, e.g. `&[series+date]`. */
export function uniqueIndexes(table: FinanceTable): UniqueIndex[] {
  return FINANCE_STORES[table]
    .split(",")
    .map((part) => part.trim())
    .slice(1)
    .filter((part) => part.startsWith("&"))
    .map((part) => {
      const name = part.slice(1)
      const fields = name.startsWith("[") ? name.slice(1, -1).split("+") : [name]
      return { name, fields }
    })
}
