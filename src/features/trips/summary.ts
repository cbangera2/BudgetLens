import { categoryName } from "@/domain/category-style"
import type { Transaction } from "@/domain/models"

import { assignTransactions, tripNights, type Assignment, type Trip } from "./assign"

/** Fewer counted charges than this and the total is probably incomplete. */
const SPARSE_CHARGES = 3

export type Coverage = "ok" | "sparse" | "none" | "upcoming" | "outside"

export interface TripSummary {
  trip: Trip
  assignments: Assignment[]
  totalMinor: number
  reimbursedMinor: number
  nights: number
  perDayMinor: number
  chargeCount: number
  categories: Array<{ name: string; amountMinor: number }>
  coverage: Coverage
}

export function summarizeTrips(
  transactions: readonly Transaction[],
  trips: readonly Trip[],
  today = new Date().toISOString().slice(0, 10),
): TripSummary[] {
  const byTrip = new Map<string, Assignment[]>()
  for (const assignment of assignTransactions(transactions, trips).values()) {
    const list = byTrip.get(assignment.tripId) ?? []
    list.push(assignment)
    byTrip.set(assignment.tripId, list)
  }
  let first = ""
  let last = ""
  for (const { date } of transactions) {
    if (!first || date < first) first = date
    if (date > last) last = date
  }

  return trips.map((trip) => {
    const assignments = (byTrip.get(trip.id) ?? []).toSorted((left, right) =>
      left.transaction.date.localeCompare(right.transaction.date),
    )
    const categories = new Map<string, number>()
    let totalMinor = 0
    let reimbursedMinor = 0
    let chargeCount = 0
    let duringCount = 0
    for (const assignment of assignments) {
      reimbursedMinor += assignment.reimbursedMinor
      if (!assignment.costMinor) continue
      totalMinor += assignment.costMinor
      chargeCount += 1
      if (assignment.transaction.date >= trip.startDate) duringCount += 1
      const name = categoryName(assignment.transaction.category)
      categories.set(name, (categories.get(name) ?? 0) + assignment.costMinor)
    }
    const nights = tripNights(trip)
    let coverage: Coverage = "ok"
    if (trip.startDate > today) coverage = "upcoming"
    else if (!first || trip.endDate < first || trip.startDate > last)
      coverage = chargeCount ? "sparse" : "outside"
    else if (!chargeCount) coverage = "none"
    else if (chargeCount < SPARSE_CHARGES || !duringCount) coverage = "sparse"
    return {
      trip,
      assignments,
      totalMinor,
      reimbursedMinor,
      nights,
      perDayMinor: Math.round(totalMinor / (nights + 1)),
      chargeCount,
      categories: [...categories]
        .map(([name, amountMinor]) => ({ name, amountMinor }))
        .filter((entry) => entry.amountMinor > 0)
        .toSorted((left, right) => right.amountMinor - left.amountMinor),
      coverage,
    }
  })
}

export interface TripRollup {
  name: string
  trips: number
  amountMinor: number
}

function rollup(
  summaries: readonly TripSummary[],
  keys: (summary: TripSummary) => string[],
): TripRollup[] {
  const totals = new Map<string, TripRollup>()
  for (const summary of summaries) {
    for (const name of new Set(keys(summary))) {
      const entry = totals.get(name) ?? { name, trips: 0, amountMinor: 0 }
      entry.trips += 1
      entry.amountMinor += summary.totalMinor
      totals.set(name, entry)
    }
  }
  return [...totals.values()]
}

export function tripOverview(summaries: readonly TripSummary[]) {
  // Averages only make sense over trips that happened and have spending.
  const measured = summaries.filter(
    (summary) => summary.trip.trip.status === "taken" && summary.totalMinor > 0,
  )
  return {
    totalMinor: summaries.reduce((sum, summary) => sum + summary.totalMinor, 0),
    measuredCount: measured.length,
    averageMinor: measured.length
      ? Math.round(measured.reduce((sum, row) => sum + row.totalMinor, 0) / measured.length)
      : 0,
    mostExpensive: measured.toSorted((left, right) => right.totalMinor - left.totalMinor)[0],
    byYear: rollup(summaries, (summary) => [summary.trip.startDate.slice(0, 4)]).toSorted(
      (left, right) => right.name.localeCompare(left.name),
    ),
    byDestination: rollup(summaries, (summary) => summary.trip.trip.destinations).toSorted(
      (left, right) => right.amountMinor - left.amountMinor,
    ),
  }
}
