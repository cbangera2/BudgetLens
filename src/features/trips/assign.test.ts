import type { Transaction } from "@/domain/models"
import { buildTransaction } from "@/test/factories"

import { assignTransactions, type Trip } from "./assign"
import { summarizeTrips, tripOverview } from "./summary"
import { parseTripFile } from "./trip-file"

function trip(
  id: string,
  start: string,
  end: string,
  destinations: string[] = [],
  removedIds: string[] = [],
): Trip {
  return {
    id,
    name: id,
    description: null,
    color: "blue",
    startDate: start,
    endDate: end,
    budgetMinor: null,
    archived: false,
    trip: { destinations, notes: "", status: "taken", removedIds },
    createdAt: "2030-01-01T00:00:00.000Z",
    updatedAt: "2030-01-01T00:00:00.000Z",
  }
}

let next = 0
function charge(
  date: string,
  description: string,
  category: string,
  dollars = 50,
  extra: Partial<Transaction> = {},
) {
  next += 1
  return buildTransaction({
    id: `t${next}`,
    date,
    description,
    category,
    amountMinor: -dollars * 100,
    transactionType: "debit",
    ...extra,
  })
}

const tripOf = (rows: ReturnType<typeof charge>[], trips: Trip[]) => {
  const assigned = assignTransactions(rows, trips)
  return rows.map((row) => assigned.get(row.id)?.tripId ?? null)
}

describe("assignTransactions", () => {
  const lisbon = trip("lisbon", "2030-03-10", "2030-03-14", ["Lisbon"])

  it("takes purchases made during the trip and leaves out bills and non-spending", () => {
    const rows = [
      charge("2030-03-11", "Corner Cafe", "Food & dining"),
      charge("2030-03-11", "Power Company", "Bills & utilities"),
      charge("2030-03-11", "Brokerage", "Investments"),
      charge("2030-03-11", "Card Payment", "Transfer"),
      charge("2030-03-11", "Hidden", "Shopping", 5, { excluded: true }),
      charge("2030-03-11", "Amazon.com", "Shopping"),
      charge("2030-03-20", "Corner Cafe", "Food & dining"),
    ]
    expect(tripOf(rows, [lisbon])).toEqual(["lisbon", null, null, null, null, null, null])
  })

  it("takes travel booked up to 120 days ahead, but not earlier or everyday purchases", () => {
    const rows = [
      charge("2030-01-05", "Example Airlines", "Travel & vacation", 400),
      charge("2029-10-01", "Example Airlines", "Travel & vacation", 400),
      charge("2030-02-01", "Corner Cafe", "Food & dining", 400),
    ]
    expect(tripOf(rows, [lisbon])).toEqual(["lisbon", null, null])
  })

  it("skips steady monthly charges", () => {
    const rows = ["2030-01-12", "2030-02-12", "2030-03-12"].map((date) =>
      charge(date, "Streaming Service", "Entertainment", 12),
    )
    expect(tripOf(rows, [lisbon])).toEqual([null, null, null])
  })

  it("splits back-to-back trips by place, and gives bookings to the trip starting", () => {
    const first = trip("first", "2030-05-01", "2030-05-05", ["Austin, TX"])
    const second = trip("second", "2030-05-05", "2030-05-09", ["Denver, CO"])
    const rows = [
      charge("2030-05-05", "Taco Stand Austin TX", "Food & dining"),
      charge("2030-05-05", "Bagels Denver CO", "Food & dining"),
      charge("2030-05-05", "Example Hotel", "Travel & vacation", 200),
    ]
    expect(tripOf(rows, [first, second])).toEqual(["first", "second", "second"])
  })

  it("counts only travel and entertainment on a multi-month stay, and nests short trips", () => {
    const stay = trip("stay", "2030-06-01", "2030-08-31", ["Portland, OR"])
    const weekend = trip("weekend", "2030-07-05", "2030-07-07", ["Reno, NV"])
    const rows = [
      charge("2030-06-10", "Grocer", "Groceries"),
      charge("2030-06-11", "Museum", "Entertainment"),
      charge("2030-07-06", "Diner Reno NV", "Food & dining"),
      charge("2030-06-20", "Example Airlines", "Travel & vacation", 250),
    ]
    expect(tripOf(rows, [stay, weekend])).toEqual([null, "stay", "weekend", "weekend"])
  })

  it("respects removals and additions", () => {
    const removed = charge("2030-03-11", "Corner Cafe", "Food & dining")
    const added = charge("2030-04-20", "Late Souvenir", "Shopping", 50, { groupId: "lisbon" })
    const custom = trip("lisbon", "2030-03-10", "2030-03-14", ["Lisbon"], [removed.id])
    expect(tripOf([removed, added], [custom])).toEqual([null, "lisbon"])
  })

  it("notes reimbursed work charges without adding them to the cost", () => {
    const rows = [
      charge("2030-03-11", "Client Dinner", "Work (reimbursed)", 80, { excluded: true }),
      charge("2030-03-11", "Corner Cafe", "Food & dining", 20),
      charge("2030-03-12", "Split Cab", "Transit & rideshare", 30, {
        shared: true,
        shareCount: 2,
      }),
    ]
    const [summary] = summarizeTrips(rows, [lisbon], "2031-01-01")
    expect(summary).toMatchObject({ totalMinor: 3500, reimbursedMinor: 8000, nights: 4 })
    expect(summary?.perDayMinor).toBe(700)
    expect(tripOverview([summary!]).byDestination).toEqual([
      { name: "Lisbon", trips: 1, amountMinor: 3500 },
    ])
  })

  it("flags trips without data", () => {
    const rows = [charge("2030-01-01", "Corner Cafe", "Food & dining")]
    const summaries = summarizeTrips(
      rows,
      [lisbon, trip("later", "2031-05-01", "2031-05-03")],
      "2030-12-01",
    )
    expect(summaries.map((row) => row.coverage)).toEqual(["outside", "upcoming"])
  })
})

const file = (trips: unknown[]) => JSON.stringify({ format: "budgetlens-trips", version: 1, trips })

describe("parseTripFile", () => {
  const entry = { id: "a", name: "A", start: "2030-01-01", end: "2030-01-02", status: "taken" }
  it("reads valid trips and rejects bad ones", () => {
    expect(parseTripFile(file([entry]))).toMatchObject([{ id: "a", destinations: [] }])
    expect(() => parseTripFile(file([{ ...entry, end: "2029-01-01" }]))).toThrow(/end/)
    expect(() => parseTripFile(file([{ ...entry, start: "2030-02-30" }]))).toThrow(/start/)
    expect(() => parseTripFile(file([entry, entry]))).toThrow(/unique/)
    expect(() => parseTripFile("{")).toThrow(/JSON/)
  })
})
