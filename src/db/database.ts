import Dexie, { type EntityTable } from "dexie"

import { AUTO_CATEGORY, refineImportedCategory } from "@/domain/categorize"
import type {
  BudgetGoal,
  ImportBatch,
  Transaction,
  TransactionGroup,
  WealthAccountSnapshot,
  WealthBreakdownSnapshot,
  WealthSnapshot,
} from "@/domain/models"

export const DATABASE_NAME = "budgetlens"
export const DATABASE_SCHEMA_VERSION = 3
/** Dexie version that rewrites stored categories; the record shapes are unchanged. */
const CATEGORY_REFINEMENT_VERSION = 4

export class BudgetLensDatabase extends Dexie {
  transactions!: EntityTable<Transaction, "id">
  wealth!: EntityTable<WealthSnapshot, "id">
  wealthBreakdown!: EntityTable<WealthBreakdownSnapshot, "id">
  wealthAccounts!: EntityTable<WealthAccountSnapshot, "id">
  imports!: EntityTable<ImportBatch, "id">
  budgets!: EntityTable<BudgetGoal, "id">
  transactionGroups!: EntityTable<TransactionGroup, "id">

  constructor(name = DATABASE_NAME) {
    super(name)

    this.version(DATABASE_SCHEMA_VERSION).stores({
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
    })
    this.version(CATEGORY_REFINEMENT_VERSION).upgrade(async (tx) => {
      await tx
        .table<Transaction>("transactions")
        .toCollection()
        .modify((row) => {
          row.category = refineImportedCategory(row.category, row.description)
        })
      await tx
        .table<BudgetGoal>("budgets")
        .toCollection()
        .modify((goal) => {
          if (goal.category === "Auto & transport") goal.category = AUTO_CATEGORY
        })
    })
  }
}

export const database = new BudgetLensDatabase()
