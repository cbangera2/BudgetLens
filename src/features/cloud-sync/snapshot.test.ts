import { afterEach, describe, expect, it } from "vitest"

import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import { tableStamp } from "@/features/settings/backup"

import { applySnapshot, takeSnapshot } from "./snapshot"

const db = new BudgetLensDatabase(`snapshot-${crypto.randomUUID()}`)
afterEach(async () => {
  localStorage.clear()
  await Promise.all(db.tables.map((table) => table.clear()))
})

const hasData = async () => (await takeSnapshot(createRepositories(db))).hasData

const budget = {
  id: "b1",
  category: "Dining",
  amountMinor: 100,
  period: "monthly" as const,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
}

describe("what may be replaced without asking", () => {
  it("is an empty store, not one holding anything of your own", async () => {
    localStorage.setItem("budgetlens.transaction-rules.v1", "[]")
    await expect(hasData()).resolves.toBe(false)

    await db.budgets.add(budget)
    await expect(hasData()).resolves.toBe(true)
  })

  it("counts rules written by hand, but not seeded sample budgets", async () => {
    await db.budgets.add(budget)
    localStorage.setItem(
      "budgetlens.demo-manifest.v1",
      JSON.stringify({ budgetIds: ["b1"], groupIds: [] }),
    )
    await expect(hasData()).resolves.toBe(false)

    localStorage.setItem("budgetlens.paycheck-plans.v1", JSON.stringify([{ id: "p" }]))
    localStorage.setItem("budgetlens.transaction-rules.v1", JSON.stringify([{ id: "r" }]))
    await expect(hasData()).resolves.toBe(true)
  })
})

describe("replacing local data", () => {
  it("is abandoned when something was written since the snapshot", async () => {
    const { text } = await takeSnapshot(createRepositories(db))
    const seen = await tableStamp(db)
    await db.budgets.add(budget)
    await expect(applySnapshot(db, text, seen)).resolves.toBe(false)
    await expect(db.budgets.count()).resolves.toBe(1)

    await expect(applySnapshot(db, text, await tableStamp(db))).resolves.toBe(true)
    await expect(db.budgets.count()).resolves.toBe(0)
  })
})
