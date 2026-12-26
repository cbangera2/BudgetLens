import { describe, expect, it } from "vitest"

import type { Transaction } from "@/domain/models"

import { summarizeTransactions } from "./summary"

function row(date: string, category: string, amountMinor: number): Transaction {
  return {
    id: `${date}-${category}-${amountMinor}`,
    date,
    description: "Synthetic",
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
    fingerprint: `${date}-${amountMinor}`,
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
  }
}

describe("summarizeTransactions", () => {
  it("totals spending and income, keeping transfers and investments apart", () => {
    const summary = summarizeTransactions([
      row("2026-01-05", "Dining", -1000),
      row("2026-03-09", "Dining", -3000),
      row("2026-03-10", "Income", 10_000),
      row("2026-03-11", "Transfer", -5000),
      row("2026-03-11", "Transfer", 5000),
      row("2026-03-12", "Investments", -2000),
    ])
    expect(summary).toMatchObject({
      count: 6,
      expenseCount: 2,
      spentMinor: 4000,
      incomeMinor: 10_000,
      netMinor: 6000,
      averageMinor: 2000,
      investedMinor: 2000,
      transferOutMinor: 5000,
      transferInMinor: 5000,
    })
    expect(summary.months.map((month) => [month.month, month.spentMinor])).toEqual([
      ["2026-01", 1000],
      ["2026-02", 0],
      ["2026-03", 3000],
    ])
  })

  it("handles no matches and year boundaries", () => {
    expect(summarizeTransactions([])).toMatchObject({ count: 0, averageMinor: 0, months: [] })
    const summary = summarizeTransactions([
      row("2025-12-31", "Dining", -1),
      row("2026-01-01", "Dining", -1),
    ])
    expect(summary.months.map((month) => month.month)).toEqual(["2025-12", "2026-01"])
  })
})
