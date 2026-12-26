import type { WealthSeries, WealthSnapshot } from "@/domain/models"
import { presetRange, type DatePreset } from "@/lib/date-ranges"

export interface SeriesSummary {
  first: WealthSnapshot
  latest: WealthSnapshot
  absoluteChangeMinor: number | null
  percentageChange: number | null
}

export interface WealthSummary {
  netWorth: SeriesSummary | null
  investment: SeriesSummary | null
  investmentPercentage: number | null
}

export interface WealthChartPoint {
  date: string
  netWorth?: number
  investment?: number
}

const DAY_MILLISECONDS = 86_400_000

function parseCalendarDate(date: string): Date {
  const [yearText = "0", monthText = "1", dayText = "1"] = date.split("-")
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  return new Date(Date.UTC(year, month - 1, day))
}

export function rangeStartDate(range: DatePreset, today: string): string | undefined {
  return presetRange(range, today).from || undefined
}

export function filterSnapshots(
  snapshots: readonly WealthSnapshot[],
  range: DatePreset,
  today: string,
): WealthSnapshot[] {
  const start = rangeStartDate(range, today)
  return snapshots
    .filter((snapshot) => (!start || snapshot.date >= start) && snapshot.date <= today)
    .toSorted((left, right) =>
      left.date === right.date
        ? left.series.localeCompare(right.series)
        : left.date.localeCompare(right.date),
    )
}

function summarizeSeries(
  snapshots: readonly WealthSnapshot[],
  series: WealthSeries,
): SeriesSummary | null {
  const values = snapshots.filter((snapshot) => snapshot.series === series)
  if (values.length === 0) return null

  const first = values[0]!
  const latest = values.at(-1)!
  if (values.length === 1) {
    return { first, latest, absoluteChangeMinor: null, percentageChange: null }
  }

  const absoluteChangeMinor = latest.valueMinor - first.valueMinor
  return {
    first,
    latest,
    absoluteChangeMinor,
    percentageChange:
      first.valueMinor === 0 ? null : (absoluteChangeMinor / Math.abs(first.valueMinor)) * 100,
  }
}

export function summarizeWealth(snapshots: readonly WealthSnapshot[]): WealthSummary {
  const netWorth = summarizeSeries(snapshots, "netWorth")
  const investment = summarizeSeries(snapshots, "investment")
  return {
    netWorth,
    investment,
    investmentPercentage:
      netWorth && investment && netWorth.latest.valueMinor > 0
        ? (investment.latest.valueMinor / netWorth.latest.valueMinor) * 100
        : null,
  }
}

export function buildChartPoints(snapshots: readonly WealthSnapshot[]): WealthChartPoint[] {
  const byDate = new Map<string, WealthChartPoint>()
  for (const snapshot of snapshots) {
    const point = byDate.get(snapshot.date) ?? { date: snapshot.date }
    point[snapshot.series] = snapshot.valueMinor / 100
    byDate.set(snapshot.date, point)
  }
  return [...byDate.values()].toSorted((left, right) => left.date.localeCompare(right.date))
}

export function daysSince(date: string, today: string): number {
  return Math.max(
    0,
    Math.floor(
      (parseCalendarDate(today).getTime() - parseCalendarDate(date).getTime()) / DAY_MILLISECONDS,
    ),
  )
}
