import { Card } from "@/components/ui/card"
import { ActionMenu, MenuCheckboxItem } from "@/components/ui/menu"
import type { Transaction } from "@/domain/models"
import { cashFlowKind } from "@/domain/spending"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { cn } from "@/lib/cn"
import { usePreference, writePreference } from "@/lib/preference"

import { calculateCategorySpending, calculateMetrics } from "./calculations"
import { inWindow, periodWindows, type PeriodWindows } from "./category-focus"
import { formatMoney } from "./format"

export const METRICS_KEY = "budgetlens.metrics.v1"
export const MAX_METRICS = 6

const METRIC_LABELS = {
  income: "Income",
  expenses: "Expenses",
  savings: "Savings",
  savingsRate: "Savings rate",
  transactions: "Transactions",
  average: "Average transaction",
  topCategory: "Highest category",
  categories: "Categories used",
  merchants: "Unique merchants",
} as const

export type MetricId = keyof typeof METRIC_LABELS

const isMetricId = (id: string): id is MetricId => id in METRIC_LABELS
const METRIC_IDS = Object.keys(METRIC_LABELS).filter(isMetricId)
const DEFAULT_METRICS: readonly MetricId[] = ["income", "expenses", "savings", "savingsRate"]

export function parseMetricChoice(raw: string | null): readonly MetricId[] {
  try {
    const value: unknown = JSON.parse(raw ?? "null")
    if (Array.isArray(value)) {
      const chosen = METRIC_IDS.filter((id) => value.includes(id)).slice(0, MAX_METRICS)
      if (chosen.length > 0) return chosen
    }
  } catch {
    // A damaged preference falls back to the defaults.
  }
  return DEFAULT_METRICS
}

interface Metric {
  value: string
  detail?: string | undefined
  tone?: string
  change?: { current: number; previous: number; upIsGood?: boolean } | undefined
}

const money = (raw: number) => ({ raw, value: formatMoney(raw) })
const count = (raw: number) => ({ raw, value: String(raw) })

function compute(rows: readonly Transaction[]): Record<MetricId, Metric & { raw: number }> {
  const totals = calculateMetrics(rows)
  const categories = calculateCategorySpending(rows)
  // Transfers and investments are not spending, so they stay out of the mean.
  const counted = rows.filter((row) => {
    const kind = cashFlowKind(row)
    return kind === "income" || kind === "expense"
  })
  const average =
    counted.length === 0
      ? 0
      : counted.reduce(
          (sum, row) =>
            sum + Math.abs(normalizeTransactionAmountMinor(row.amountMinor, row.transactionType)),
          0,
        ) / counted.length
  const merchants = new Set(rows.map((row) => row.description)).size
  return {
    income: { ...money(totals.incomeMinor), tone: "text-positive" },
    expenses: money(totals.expenseMinor),
    savings: {
      ...money(totals.savingsMinor),
      tone: totals.savingsMinor < 0 ? "text-destructive" : "",
      detail:
        totals.investedMinor === 0 ? undefined : `${formatMoney(totals.investedMinor)} invested`,
    },
    savingsRate: {
      raw: totals.savingsRate ?? 0,
      value: totals.savingsRate === null ? "—" : `${Math.round(totals.savingsRate * 100)}%`,
      detail: totals.savingsRate === null ? "No income in this period" : undefined,
    },
    transactions: count(totals.transactionCount),
    average: money(average),
    topCategory: {
      raw: categories[0]?.amountMinor ?? 0,
      value: categories[0]?.category ?? "—",
      detail: categories[0] ? formatMoney(categories[0].amountMinor) : "No expenses",
    },
    categories: count(categories.length),
    merchants: count(merchants),
  }
}

const UP_IS_GOOD: Partial<Record<MetricId, boolean>> = {
  income: true,
  expenses: false,
  savings: true,
}
const COMPARED: ReadonlySet<MetricId> = new Set(["income", "expenses", "savings", "transactions"])

const monthName = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" })

function changeLabelFor(windows: PeriodWindows, datesChosen: boolean): string {
  if (datesChosen) return "vs previous period"
  const name = (date: string) => monthName.format(Date.parse(`${date}T00:00:00Z`))
  return `${name(windows.current[0])} vs ${name(windows.previous[0])}`
}

function ChangeLine({
  current,
  previous,
  upIsGood,
  label,
}: {
  current: number
  previous: number
  upIsGood?: boolean
  label: string
}) {
  const percent = previous === 0 ? null : (current - previous) / Math.abs(previous)
  const direction = percent === null || Math.round(percent * 100) === 0 ? 0 : Math.sign(percent)
  const tone =
    direction === 0 || upIsGood === undefined
      ? "text-muted-foreground"
      : direction > 0 === upIsGood
        ? "text-positive"
        : "text-destructive"
  return (
    <p className="truncate" title={label}>
      <span className={cn("font-medium tabular-nums", tone)}>
        {percent === null
          ? "—"
          : `${direction > 0 ? "↑ " : direction < 0 ? "↓ " : ""}${Math.abs(Math.round(percent * 100))}%`}
      </span>{" "}
      {label}
    </p>
  )
}

/** One card holding the chosen headline figures. */
export function MetricsStrip({
  transactions,
  allDates,
  range,
}: {
  transactions: readonly Transaction[]
  /** Every filter except the date range, for the previous period. */
  allDates: readonly Transaction[]
  range: { startDate: string; endDate: string }
}) {
  const chosen = parseMetricChoice(usePreference(METRICS_KEY))
  const metrics = compute(transactions)
  const latestDate = transactions.reduce(
    (latest, row) => (row.date > latest ? row.date : latest),
    "",
  )
  const windows = periodWindows(range, latestDate)
  const now = windows && compute(inWindow(allDates, windows.current))
  const previousRows = windows ? inWindow(allDates, windows.previous) : []
  const before = previousRows.length > 0 ? compute(previousRows) : null
  const changeLabel =
    windows && before
      ? changeLabelFor(windows, Boolean(range.startDate && range.endDate))
      : undefined

  function toggle(id: MetricId, on: boolean) {
    const next = METRIC_IDS.filter((item) => (item === id ? on : chosen.includes(item)))
    writePreference(METRICS_KEY, next.length > 0 ? JSON.stringify(next) : null)
  }

  return (
    <section aria-label="Financial summary">
      <Card className="flex items-start gap-1 p-(--card-pad)">
        <dl
          className={cn(
            "grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-3",
            chosen.length === 3 || chosen.length > 4 ? "md:grid-cols-3" : "md:grid-cols-4",
          )}
        >
          {chosen.map((id) => {
            const metric = metrics[id]
            const current = now?.[id].raw
            const previous = before?.[id].raw
            const upIsGood = UP_IS_GOOD[id]
            return (
              <div key={id} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{METRIC_LABELS[id]}</dt>
                <dd
                  className={cn("truncate text-2xl font-semibold tabular-nums", metric.tone)}
                  title={metric.value}
                >
                  {metric.value}
                </dd>
                <dd className="text-xs text-muted-foreground">
                  {COMPARED.has(id) &&
                  changeLabel &&
                  current !== undefined &&
                  previous !== undefined ? (
                    <ChangeLine
                      current={current}
                      previous={previous}
                      {...(upIsGood === undefined ? {} : { upIsGood })}
                      label={changeLabel}
                    />
                  ) : null}
                  {metric.detail ? <p className="truncate">{metric.detail}</p> : null}
                </dd>
              </div>
            )
          })}
        </dl>
        <ActionMenu label="Choose metrics" className="-mt-2 -mr-2">
          {METRIC_IDS.map((id) => (
            <MenuCheckboxItem
              key={id}
              checked={chosen.includes(id)}
              disabled={!chosen.includes(id) && chosen.length >= MAX_METRICS}
              onCheckedChange={(on) => toggle(id, on)}
            >
              {METRIC_LABELS[id]}
            </MenuCheckboxItem>
          ))}
        </ActionMenu>
      </Card>
    </section>
  )
}
