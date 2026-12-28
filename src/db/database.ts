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
import { captureMiddleware, installSettingsCapture } from "@/features/self-hosted/capture"
import { isServerMode, SERVER_DATABASE_NAME } from "@/features/self-hosted/mode"

import { FINANCE_STORES, SYNC_STORES } from "./schema"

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

  constructor(name = DATABASE_NAME, options: { sync?: boolean } = {}) {
    super(name)

    this.version(DATABASE_SCHEMA_VERSION).stores(
      options.sync ? { ...FINANCE_STORES, ...SYNC_STORES } : FINANCE_STORES,
    )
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

function openAppDatabase(): BudgetLensDatabase {
  if (!isServerMode()) return new BudgetLensDatabase()
  // Server mode keeps its own copy, so browser-mode data at this origin is never touched.
  const db = new BudgetLensDatabase(SERVER_DATABASE_NAME, { sync: true })
  db.use(captureMiddleware())
  installSettingsCapture(localStorage, db)
  return db
}

export const database = openAppDatabase()
