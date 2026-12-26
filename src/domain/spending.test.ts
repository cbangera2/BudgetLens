import { afterEach, describe, expect, it } from "vitest"

import {
  cashFlowKind,
  incomeAmountMinor,
  setConfirmedTransfers,
  spendingAmountMinor,
} from "./spending"

const row = (category: string | null, amountMinor: number, transactionType = "debit") => ({
  category,
  amountMinor,
  transactionType,
})

describe("cash flow classification", () => {
  it("treats transfers and card payments as neutral in both directions", () => {
    for (const category of ["Transfer", " transfers ", "Credit Card Payment"]) {
      for (const type of ["debit", "credit"]) {
        const transaction = row(category, 5000, type)
        expect(cashFlowKind(transaction)).toBe("transfer")
        expect(spendingAmountMinor(transaction)).toBe(0)
        expect(incomeAmountMinor(transaction)).toBe(0)
      }
    }
  })

  it("treats investments as saved rather than spent or earned", () => {
    expect(cashFlowKind(row("Investments", 900))).toBe("invested")
    expect(spendingAmountMinor(row("Investments", 900))).toBe(0)
    expect(incomeAmountMinor(row("Investments", 900, "credit"))).toBe(0)
  })

  it("splits everything else by signed direction", () => {
    expect(spendingAmountMinor(row("Groceries", 1200))).toBe(1200)
    expect(spendingAmountMinor(row(null, 300))).toBe(300)
    expect(incomeAmountMinor(row("Income", 4000, "credit"))).toBe(4000)
    expect(spendingAmountMinor(row("Income", 4000, "credit"))).toBe(0)
  })
})

describe("user-confirmed transfers", () => {
  afterEach(() => setConfirmedTransfers(new Set()))

  it("drops confirmed rows from spending and income everywhere", () => {
    const out = { id: "out", ...row(null, -500) }
    const incoming = { id: "in", ...row(null, 500, "credit") }
    expect(spendingAmountMinor(out)).toBe(500)
    setConfirmedTransfers(new Set(["out", "in"]))
    expect(cashFlowKind(out)).toBe("transfer")
    expect(spendingAmountMinor(out)).toBe(0)
    expect(incomeAmountMinor(incoming)).toBe(0)
  })
})
