import type { BudgetGoal, Transaction } from "@/domain/models"

import { suggestBudgets } from "./suggest"

const row = (date: string, amountMinor: number, category: string): Transaction => ({
  id: `${date}${category}`,
  date,
  amountMinor,
  category,
  description: "x",
  transactionType: null,
  accountName: null,
  accountType: null,
  provider: null,
  labels: [],
  notes: null,
  groupId: null,
  shared: false,
  shareCount: 1,
  importBatchId: "test",
  fingerprint: `${date}${amountMinor}${category}`,
  createdAt: `${date}T00:00:00.000Z`,
  updatedAt: `${date}T00:00:00.000Z`,
})

describe("suggestBudgets", () => {
  it("averages finished months, rounds up and skips existing goals", () => {
    const rows = [
      row("2030-01-05", -10_100, "Food"),
      row("2030-02-05", -20_100, "Food"),
      row("2030-02-06", -5_000, "Gas"),
      row("2030-03-01", -99_999, "Food"),
    ]
    const goals: BudgetGoal[] = [
      {
        id: "g",
        category: "gas",
        period: "monthly",
        amountMinor: 1000,
        createdAt: "2030-01-01T00:00:00.000Z",
        updatedAt: "2030-01-01T00:00:00.000Z",
      },
    ]
    expect(suggestBudgets(rows, "2030-03-10", 3, goals)).toEqual([
      { category: "Food", averageMinor: 15_100, amountMinor: 16_000, monthsSpent: 2, months: 2 },
    ])
  })
})
