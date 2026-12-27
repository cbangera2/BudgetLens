import Dexie from "dexie"

import { database, type BudgetLensDatabase } from "@/db/database"
import type { Transaction } from "@/domain/models"

import { contributionRows, PAYCHECK_BATCH_ID, type PaycheckPlan, rowPrefix } from "./model"

function sameRow(left: Transaction, right: Transaction): boolean {
  return (
    left.date === right.date &&
    left.description === right.description &&
    left.amountMinor === right.amountMinor
  )
}

type Plans = readonly PaycheckPlan[]

/**
 * Brings the added rows in line with the plans. Rows of a plan that is not in
 * the list are left alone: during a restore or sync the rows can arrive before
 * the plans do. `removePlanRows` deletes them when the user removes a plan.
 */
export async function reconcilePaychecks(
  /** A function is read once the rows are in hand, so a plan just removed is not used. */
  source: Plans | (() => Plans),
  db: BudgetLensDatabase = database,
): Promise<void> {
  await db.transaction("rw", db.transactions, async () => {
    // Read first: it only returns once earlier writers are done, so the plans are current.
    const all = await db.transactions.toArray()
    const plans = typeof source === "function" ? source() : source
    if (plans.length === 0) return
    const wanted = new Map(contributionRows(plans, all).map((row) => [row.id, row]))
    const stale: string[] = []
    for (const row of all) {
      if (row.importBatchId !== PAYCHECK_BATCH_ID) continue
      if (!plans.some((plan) => row.id.startsWith(rowPrefix(plan.id)))) continue
      const next = wanted.get(row.id)
      if (!next) stale.push(row.id)
      // Keep what the user changed on a row (exclusion, group, notes).
      else if (sameRow(row, next)) wanted.delete(row.id)
      else
        wanted.set(row.id, {
          ...row,
          date: next.date,
          description: next.description,
          amountMinor: next.amountMinor,
          updatedAt: new Date().toISOString(),
        })
    }
    if (stale.length > 0) await db.transactions.bulkDelete(stale)
    if (wanted.size > 0) await db.transactions.bulkPut([...wanted.values()])
  })
}

/** Deletes a plan's rows and then the plan, so neither can be left without the other. */
export async function removePlan(
  planId: string,
  forget: () => void,
  db: BudgetLensDatabase = database,
): Promise<void> {
  await db.transaction("rw", db.transactions, async () => {
    await db.transactions.where("id").startsWith(rowPrefix(planId)).delete()
    // Still holding the table, so nothing can add the rows back in between.
    Dexie.ignoreTransaction(forget)
  })
}
