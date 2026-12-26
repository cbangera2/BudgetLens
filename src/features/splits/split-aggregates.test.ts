import { describe, expect, it } from "vitest"

import type { BudgetGoal, Transaction } from "@/domain/models"
import { calculateBudgetProgress, calculateMetrics } from "@/features/dashboard/calculations"
import { buildSplitChildren } from "@/features/splits/splits"

const parent: Transaction = {
  id: "parent",
  date: "2026-03-10",
  description: "Warehouse run",
  amountMinor: -10_000,
  category: "Groceries",
  transactionType: null,
  accountName: null,
  accountType: null,
  provider: null,
  labels: [],
  notes: null,
  groupId: null,
  shared: false,
  shareCount: 2,
  importBatchId: "batch",
  fingerprint: "parent",
  createdAt: "2026-03-10T00:00:00.000Z",
  updatedAt: "2026-03-10T00:00:00.000Z",
}

const split = buildSplitChildren(parent, [
  { category: "Groceries", amountMinor: -6_000 },
  { category: "Home", amountMinor: -4_000 },
])

const rows: Transaction[] = [
  { ...parent, labels: split.parentLabels },
  ...split.children.map((child, index) => ({
    ...parent,
    ...child,
    id: `child-${index}`,
    groupId: null,
    shared: false,
    shareCount: 2,
  })),
]

function goal(category: string): BudgetGoal {
  return {
    id: category,
    category,
    amountMinor: 20_000,
    period: "monthly",
    createdAt: parent.createdAt,
    updatedAt: parent.updatedAt,
  }
}

describe("split purchases in totals", () => {
  it("counts the parts and not the original row", () => {
    expect(calculateMetrics(rows).expenseMinor).toBe(10_000)
    expect(calculateBudgetProgress(goal("Groceries"), rows, "2026-03-31").spentMinor).toBe(6_000)
  })

  it("leaves transfers and investments out of budget progress", () => {
    for (const category of ["Transfer", "Investments"]) {
      const moved = { ...parent, category }
      expect(calculateBudgetProgress(goal(category), [moved], "2026-03-31").spentMinor).toBe(0)
    }
  })
})
