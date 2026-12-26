import { ChevronDown } from "lucide-react"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type { Transaction } from "@/domain/models"
import { formatMoney } from "@/features/dashboard/format"
import { cn } from "@/lib/cn"

import { MonthlyTotalsChart } from "./monthly-totals-chart"
import { summarizeTransactions } from "./summary"

export const SUMMARY_CHART_STORAGE_KEY = "budgetlens.transactions.summary-chart.v1"

function readChartOpen(): boolean {
  try {
    const saved = localStorage.getItem(SUMMARY_CHART_STORAGE_KEY)
    // Without a choice, phones start collapsed so the rows stay on screen.
    if (saved === null) return !window.matchMedia("(max-width: 639.98px)").matches
    return saved !== "hidden"
  } catch {
    return true
  }
}

export function StatTile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-sm font-semibold break-words tabular-nums sm:text-xl", tone)}>
        {value}
      </dd>
    </div>
  )
}

/** Totals and monthly bars over every filtered match, not only the current page. */
export function FilteredSummary({ transactions }: { transactions: readonly Transaction[] }) {
  const summary = useMemo(() => summarizeTransactions(transactions), [transactions])
  const [chartOpen, setChartOpen] = useState(readChartOpen)
  const notes = [
    summary.investedMinor !== 0 &&
      `Invested ${formatMoney(summary.investedMinor)} (saved, not spent)`,
    (summary.transferOutMinor !== 0 || summary.transferInMinor !== 0) &&
      `Transfers not counted: ${formatMoney(summary.transferOutMinor)} out, ${formatMoney(summary.transferInMinor)} in`,
  ].filter(Boolean)

  function toggleChart() {
    const next = !chartOpen
    setChartOpen(next)
    try {
      localStorage.setItem(SUMMARY_CHART_STORAGE_KEY, next ? "shown" : "hidden")
    } catch {
      // Storage may be unavailable; the toggle still works for this visit.
    }
  }

  return (
    <section aria-label="Filtered totals" className="min-w-0">
      <Card>
        <CardContent className="grid min-w-0 gap-2 p-3 sm:p-4">
          <dl className="grid grid-cols-3 gap-x-3 gap-y-2 lg:grid-cols-5">
            <StatTile label="Total spent" value={formatMoney(summary.spentMinor)} />
            <StatTile
              label="Income"
              value={formatMoney(summary.incomeMinor)}
              tone="text-positive"
            />
            <StatTile label="Net" value={formatMoney(summary.netMinor)} />
            <StatTile label="Count" value={String(summary.count)} />
            <StatTile label="Average spend" value={formatMoney(summary.averageMinor)} />
          </dl>
          {notes.length > 0 && <p className="text-xs text-muted-foreground">{notes.join(" · ")}</p>}
          {summary.months.length > 0 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 justify-self-start px-2 text-xs"
                aria-expanded={chartOpen}
                onClick={toggleChart}
              >
                Monthly chart
                <ChevronDown
                  className={cn("size-3 transition-transform", chartOpen && "rotate-180")}
                  aria-hidden="true"
                />
              </Button>
              {chartOpen && <MonthlyTotalsChart months={summary.months} />}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
