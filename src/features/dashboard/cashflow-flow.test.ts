import type { Transaction } from "@/domain/models"

import { calculateMetrics } from "./calculations"
import { buildCashFlowGraph } from "./cashflow-flow"

let next = 0
function row(amountMinor: number, category: string | null, extra: Partial<Transaction> = {}) {
  next += 1
  const base: Transaction = {
    id: String(next),
    date: "2026-03-01",
    description: `Example ${next}`,
    amountMinor,
    category,
    transactionType: null,
    accountName: null,
    accountType: null,
    provider: null,
    labels: [],
    notes: null,
    groupId: null,
    shared: false,
    shareCount: 2,
    importBatchId: "test",
    fingerprint: "test",
    createdAt: "",
    updatedAt: "",
  }
  return { ...base, ...extra }
}

describe("cash flow graph", () => {
  it("balances income against categories and surplus, matching the KPI rules", () => {
    const rows = [
      row(100_000, "Paycheck"),
      row(-40_000, "Rent"),
      row(-20_000, "Groceries"),
      row(-5_000, "Transfer"),
      row(-7_000, "Investments"),
    ]
    const graph = buildCashFlowGraph(rows)
    const metrics = calculateMetrics(rows)
    expect(graph.incomeMinor).toBe(metrics.incomeMinor)
    expect(graph.expenseMinor).toBe(metrics.expenseMinor)
    expect(graph.nodes.map((node) => [node.name, node.valueMinor])).toEqual([
      ["Paycheck", 100_000],
      ["Cash Flow", 100_000],
      ["Rent", 40_000],
      ["Groceries", 20_000],
      ["Surplus", 40_000],
    ])
  })

  it("folds small categories into Other and keeps them filterable", () => {
    const graph = buildCashFlowGraph([
      row(100_000, "Paycheck"),
      row(-90_000, "Rent"),
      row(-1_000, "Pets"),
      row(-2_000, "Taxes"),
    ])
    const other = graph.nodes.find((node) => node.name === "Other")
    expect(other?.valueMinor).toBe(3_000)
    expect(other?.filter).toEqual({ categories: ["Taxes", "Pets"] })
  })

  it("shows where a shortfall came from and splits generic income by payer", () => {
    const graph = buildCashFlowGraph([
      row(10_000, "Income", { description: "Example Payroll" }),
      row(-30_000, "Rent"),
    ])
    expect(graph.nodes.map((node) => node.name)).toEqual([
      "Example Payroll",
      "From savings",
      "Cash Flow",
      "Rent",
    ])
  })

  it("is empty when nothing counts", () => {
    expect(buildCashFlowGraph([row(-500, "Transfer")]).nodes).toEqual([])
  })

  it("recomputes totals and surplus for what is left visible", () => {
    const rows = [row(100_000, "Paycheck"), row(-60_000, "Rent"), row(-10_000, "Pets")]
    const graph = buildCashFlowGraph(rows, {
      hidden: new Set(["category:Rent"]),
      expandOther: false,
    })
    expect(graph.expenseMinor).toBe(10_000)
    expect(graph.nodes.find((node) => node.name === "Surplus")?.valueMinor).toBe(90_000)
    expect(graph.hidden.map((item) => item.name)).toEqual(["Rent"])

    const noSurplus = buildCashFlowGraph(rows, {
      hidden: new Set(["surplus"]),
      expandOther: false,
    })
    expect(noSurplus.nodes.map((node) => node.name)).not.toContain("Surplus")
  })

  it("can list small categories one by one", () => {
    const rows = [row(100_000, "Paycheck"), row(-1_000, "Pets"), row(-2_000, "Taxes")]
    expect(buildCashFlowGraph(rows).groupedCount).toBe(2)
    const open = buildCashFlowGraph(rows, { hidden: new Set(), expandOther: true })
    expect(open.nodes.map((node) => node.name)).toEqual(expect.arrayContaining(["Taxes", "Pets"]))
  })
})
