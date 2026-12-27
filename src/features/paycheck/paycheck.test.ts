import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import { summarizeTransactions } from "@/features/transactions/summary"

import { PAYCHECK_BATCH_ID, type PaycheckPlan } from "./model"
import { reconcilePaychecks, removePlan } from "./reconcile"

const PLAN: PaycheckPlan = {
  id: "plan-1",
  name: "401k",
  paycheck: "acme payroll",
  amountMinor: 100_000,
  matchPercent: 50,
  yearlyLimitMinor: 250_000,
  startDate: "2026-01-01",
  endDate: null,
}

let db: BudgetLensDatabase

beforeEach(() => {
  db = new BudgetLensDatabase(`paycheck-${crypto.randomUUID()}`)
})
afterEach(async () => db.delete())

async function pay(date: string, description = "ACME PAYROLL", amountMinor = 300_000) {
  return createRepositories(db).transactions.add({
    date,
    description,
    amountMinor,
    category: "Income",
    transactionType: amountMinor > 0 ? "credit" : "debit",
    accountName: null,
    accountType: null,
    provider: null,
    labels: [],
    notes: null,
  })
}

async function added() {
  const rows = await db.transactions.where("importBatchId").equals(PAYCHECK_BATCH_ID).toArray()
  return rows.toSorted((left, right) => left.id.localeCompare(right.id))
}

async function invested() {
  return summarizeTransactions(await db.transactions.toArray()).investedMinor
}

describe("paycheck contributions", () => {
  it("adds your share, the match and the investment once per payday", async () => {
    await pay("2026-01-02")
    await pay("2026-01-02", "ACME PAYROLL BONUS")
    await pay("2025-12-19")
    await pay("2026-01-05", "Coffee", -500)
    await reconcilePaychecks([PLAN], db)
    await reconcilePaychecks([PLAN], db)

    const rows = await added()
    expect(rows.map((row) => [row.date, row.amountMinor, row.category])).toEqual([
      ["2026-01-02", -150_000, "Investments"],
      ["2026-01-02", 50_000, "Income"],
      ["2026-01-02", 100_000, "Income"],
    ])
    const totals = summarizeTransactions(await db.transactions.toArray())
    expect(totals.incomeMinor).toBe(1_050_000)
    expect(totals.investedMinor).toBe(150_000)
  })

  it("stops at the yearly limit, shared by plans with the same name", async () => {
    await pay("2026-01-02")
    await pay("2026-01-16")
    await pay("2026-01-30", "BETA PAYROLL")
    await pay("2026-02-13", "BETA PAYROLL")
    await pay("2027-01-01", "BETA PAYROLL")
    await reconcilePaychecks([PLAN, { ...PLAN, id: "plan-2", paycheck: "beta payroll" }], db)

    const own = (await added())
      .filter((row) => row.id.endsWith(":own"))
      .map((row) => [row.date, row.amountMinor])
      .toSorted((left, right) => String(left[0]).localeCompare(String(right[0])))
    expect(own).toEqual([
      ["2026-01-02", 100_000],
      ["2026-01-16", 100_000],
      ["2026-01-30", 50_000],
      ["2027-01-01", 100_000],
    ])
  })

  it("follows edits and deleted paychecks, keeping exclusions", async () => {
    const first = await pay("2026-01-02")
    await pay("2026-01-16")
    await reconcilePaychecks([PLAN], db)
    await db.transactions.update("paycheck:plan-1:2026-01-16:invested", { excluded: true })

    await db.transactions.delete(first.id)
    await reconcilePaychecks([{ ...PLAN, amountMinor: 20_000, matchPercent: 0 }], db)

    const rows = await added()
    expect(rows.map((row) => [row.id, row.amountMinor, row.excluded ?? false])).toEqual([
      ["paycheck:plan-1:2026-01-16:invested", -20_000, true],
      ["paycheck:plan-1:2026-01-16:own", 20_000, false],
    ])
  })

  it("puts an edited date back and then stops writing", async () => {
    await pay("2026-01-02")
    await reconcilePaychecks([PLAN], db)
    const id = "paycheck:plan-1:2026-01-02:own"
    await db.transactions.update(id, { date: "2026-03-09" })
    await reconcilePaychecks([PLAN], db)
    const fixed = await db.transactions.get(id)
    expect(fixed?.date).toBe("2026-01-02")
    await reconcilePaychecks([PLAN], db)
    await expect(db.transactions.get(id)).resolves.toEqual(fixed)
  })

  it("leaves rows alone until their plan is removed", async () => {
    await pay("2026-01-02")
    await reconcilePaychecks([PLAN], db)
    await reconcilePaychecks([], db)
    await reconcilePaychecks([{ ...PLAN, id: "other", paycheck: "nobody" }], db)
    expect(await invested()).toBe(150_000)

    let plans = [PLAN]
    await Promise.all([
      removePlan(PLAN.id, () => (plans = []), db),
      reconcilePaychecks(() => plans, db),
    ])
    await expect(added()).resolves.toEqual([])
  })
})
