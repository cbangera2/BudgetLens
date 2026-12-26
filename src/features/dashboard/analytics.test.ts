import type { Transaction } from "@/domain/models"

import { categoryChanges, spendingPace, spendingPatterns } from "./analytics"

const row = (date: string, amountMinor: number, category = "Food"): Transaction => ({
  id: `${date}-${amountMinor}`,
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

describe("overview analytics", () => {
  it("runs a cumulative total and stops at the newest row", () => {
    const points = spendingPace(
      [row("2030-01-01", -100), row("2030-02-01", -200), row("2030-02-02", -50)],
      ["2030-02-01", "2030-02-04"],
      ["2030-01-01", "2030-01-04"],
      "2030-02-02",
    )
    expect(points.map((point) => point.current)).toEqual([200, 250, null, null])
    expect(points.map((point) => point.previous)).toEqual([100, 100, 100, 100])
  })

  it("ranks categories by the size of the change, ignoring income", () => {
    const changes = categoryChanges(
      [row("2030-02-01", -500, "Travel"), row("2030-02-01", 900, "Pay")],
      [row("2030-01-01", -100, "Food")],
    )
    expect(changes.map((change) => [change.category, change.changeMinor])).toEqual([
      ["Travel", 500],
      ["Food", -100],
    ])
  })

  it("averages over the days shown", () => {
    const patterns = spendingPatterns([row("2030-01-01", -300), row("2030-01-03", -100)], {
      startDate: "2030-01-01",
      endDate: "2030-01-31",
    })
    expect(patterns).toMatchObject({ days: 3, quietDays: 1, medianMinor: 200 })
  })
})
