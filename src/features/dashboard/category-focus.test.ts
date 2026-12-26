import { describe, expect, it } from "vitest"

import type { Transaction } from "@/domain/models"
import { summarizeTransactions } from "@/features/transactions/summary"

import { categoryMeasure, comparePreviousPeriod, topMerchants } from "./category-focus"

function row(
  date: string,
  description: string,
  amountMinor: number,
  category = "Dining",
): Transaction {
  return {
    id: `${date}-${description}`,
    date,
    description,
    amountMinor,
    category,
    transactionType: amountMinor > 0 ? "credit" : "debit",
    accountName: null,
    accountType: null,
    provider: null,
    labels: [],
    notes: null,
    groupId: null,
    shared: false,
    shareCount: 2,
    importBatchId: "batch",
    fingerprint: `${date}-${description}`,
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
  }
}

const rows = [
  row("2026-01-10", "Cafe A", -1000),
  row("2026-02-10", "Cafe B", -3000),
  row("2026-02-12", "Cafe A", -500),
]

describe("category focus", () => {
  it("ranks merchants by amount", () => {
    expect(topMerchants(rows, "spent")).toEqual([
      { merchant: "Cafe B", amountMinor: 3000, count: 1 },
      { merchant: "Cafe A", amountMinor: 1500, count: 2 },
    ])
  })

  it("compares the latest month with the one before, or equal windows", () => {
    expect(
      comparePreviousPeriod(rows, { startDate: "", endDate: "" }, "2026-02-12", "spent"),
    ).toMatchObject({ currentMinor: 3500, previousMinor: 1000 })
    expect(
      comparePreviousPeriod(
        rows,
        { startDate: "2026-02-01", endDate: "2026-02-28" },
        "2026-02-12",
        "spent",
      ),
    ).toMatchObject({ currentMinor: 3500, previousMinor: 1000 })
  })

  it("headlines investments and transfers as their own measure", () => {
    const measure = (category: string) =>
      categoryMeasure(summarizeTransactions([row("2026-01-01", "x", -100, category)]))
    expect(measure("Investments")).toBe("invested")
    expect(measure("Transfer")).toBe("transferred")
    expect(measure("Dining")).toBe("spent")
  })
})
