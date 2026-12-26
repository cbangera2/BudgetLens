import { useState } from "react"

import { Button } from "@/components/ui/button"

import type { WealthChartPoint } from "./calculations"

const PAGE_SIZE = 50

/** The last observation of each month, carrying a series forward within it. */
export function monthlyPoints(points: readonly WealthChartPoint[]): WealthChartPoint[] {
  const months = new Map<string, WealthChartPoint>()
  for (const point of points) {
    const month = point.date.slice(0, 7)
    months.set(month, { ...months.get(month), ...point })
  }
  return [...months.values()]
}

export function WealthHistoryTable({
  points,
  formatDate,
  formatValue,
}: {
  points: readonly WealthChartPoint[]
  formatDate: (date: string) => string
  formatValue: (value: number) => string
}) {
  const [daily, setDaily] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const rows = (daily ? [...points] : monthlyPoints(points)).toReversed()
  const cell = (value: number | undefined) => (value === undefined ? "—" : formatValue(value))

  return (
    <div className="grid gap-3">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        aria-pressed={daily}
        onClick={() => {
          setDaily((current) => !current)
          setLimit(PAGE_SIZE)
        }}
      >
        Show daily
      </Button>
      <div className="relative overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Net worth and investment values by observation date</caption>
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-2 py-2 font-medium">Date</th>
              <th className="px-2 py-2 text-right font-medium">Net worth</th>
              <th className="px-2 py-2 text-right font-medium">Investments</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((point) => (
              <tr key={point.date} className="border-b last:border-0">
                <th scope="row" className="px-2 py-2 text-left font-normal">
                  {formatDate(point.date)}
                </th>
                <td className="px-2 py-2 text-right tabular-nums">{cell(point.netWorth)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{cell(point.investment)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="justify-self-center"
          onClick={() => setLimit((current) => current + PAGE_SIZE)}
        >
          Show more ({rows.length - limit} remaining)
        </Button>
      )}
    </div>
  )
}
