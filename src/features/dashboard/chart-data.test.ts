import type { Transaction } from "@/domain/models"

import { categoryMonths, spendingCalendar } from "./chart-data"

const row = (date: string, amountMinor: number, category: string): Transaction => ({
  id: `${date}${category}${amountMinor}`,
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
  fingerprint: `${date}${amountMinor}`,
  createdAt: `${date}T00:00:00.000Z`,
  updatedAt: `${date}T00:00:00.000Z`,
})

describe("spendingCalendar", () => {
  it("lays out a year of Sunday-first weeks with heavier days shaded darker", () => {
    const weeks = spendingCalendar(
      [row("2030-03-11", -100, "A"), row("2030-03-12", -900, "A"), row("2030-03-12", -100, "B")],
      "2030-03-13",
    )
    const days = weeks.flat()
    expect(new Date(`${days[0]!.date}T00:00:00Z`).getUTCDay()).toBe(0)
    expect(days.at(-1)!.date).toBe("2030-03-13")
    expect(days.length).toBeGreaterThanOrEqual(365)
    expect(days.find((day) => day.date === "2030-03-12")).toMatchObject({
      amountMinor: 1000,
      level: 4,
    })
    expect(days.find((day) => day.date === "2030-03-11")!.level).toBe(2)
  })
})

describe("categoryMonths", () => {
  it("keeps the biggest categories and folds the rest into Other", () => {
    const result = categoryMonths(
      [row("2030-01-02", -500, "A"), row("2030-02-02", -300, "B"), row("2030-02-03", -100, "C")],
      ["2030-01", "2030-02"],
      2,
    )
    expect(result.categories).toEqual(["A", "B", "Other"])
    expect(result.months.map((month) => month.values)).toEqual([
      [500, 0, 0],
      [0, 300, 100],
    ])
  })
})
