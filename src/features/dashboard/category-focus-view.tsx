import { Link } from "@tanstack/react-router"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { Transaction } from "@/domain/models"
import { CategoryIcon } from "@/features/categories/category-icon"
import { StatTile } from "@/features/transactions/filtered-summary"
import { MonthlyTotalsChart } from "@/features/transactions/monthly-totals-chart"
import { summarizeTransactions } from "@/features/transactions/summary"

import {
  categoryMeasure,
  comparePreviousPeriod,
  measureMinor,
  topMerchants,
} from "./category-focus"
import { formatMoney } from "./format"

const TOTAL_LABELS = {
  spent: "Total spent",
  invested: "Total invested",
  transferred: "Transferred out",
  income: "Total income",
} as const

/** Overview layout for a single category: totals, trend, and top merchants. */
export function CategoryFocusView({
  category,
  matched,
  inPeriod,
  allDates,
  startDate,
  endDate,
}: {
  category: string
  /** Every filter applied. */
  matched: readonly Transaction[]
  /** Every filter except the category. */
  inPeriod: readonly Transaction[]
  /** Every filter except the dates. */
  allDates: readonly Transaction[]
  startDate: string
  endDate: string
}) {
  const summary = summarizeTransactions(matched)
  const measure = categoryMeasure(summary)
  const total = measureMinor(matched, measure)
  const overall = measureMinor(inPeriod, measure)
  const latestDate = matched.reduce((latest, row) => (row.date > latest ? row.date : latest), "")
  const comparison = comparePreviousPeriod(allDates, { startDate, endDate }, latestDate, measure)
  const merchants = topMerchants(matched, measure)
  const delta = comparison ? comparison.currentMinor - comparison.previousMinor : 0

  return (
    <section aria-label={`${category} summary`} className="grid min-w-0 gap-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2">
            <CategoryIcon category={category} />
            {category}
          </CardTitle>
          <CardDescription>
            <Link
              to="/transactions"
              search={{
                category,
                ...(startDate ? { from: startDate } : {}),
                ...(endDate ? { to: endDate } : {}),
              }}
              className="text-primary underline underline-offset-4"
            >
              View these transactions
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-4">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatTile label={TOTAL_LABELS[measure]} value={formatMoney(total)} />
            {measure === "spent" && (
              <StatTile
                label="Share of all spending"
                value={overall > 0 ? `${Math.round((total / overall) * 100)}%` : "—"}
              />
            )}
            <StatTile
              label="Monthly average"
              value={formatMoney(Math.round(total / Math.max(1, summary.months.length)))}
            />
            <StatTile label="Count" value={String(summary.count)} />
            {comparison && (
              <div className="min-w-0">
                <StatTile
                  label="Change from previous"
                  value={`${delta > 0 ? "+" : ""}${formatMoney(delta)}`}
                />
                <p className="text-xs text-muted-foreground">{comparison.label}</p>
              </div>
            )}
          </dl>
          <MonthlyTotalsChart months={summary.months} />
        </CardContent>
      </Card>
      {merchants.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Top merchants</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {merchants.map((item) => (
                <li key={item.merchant} className="flex justify-between gap-4 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    <Link
                      data-private-name
                      to="/transactions"
                      search={{ category, merchant: item.merchant }}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {item.merchant}
                    </Link>{" "}
                    <span className="text-muted-foreground">×{item.count}</span>
                  </span>
                  <span className="font-medium tabular-nums">{formatMoney(item.amountMinor)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </section>
  )
}
