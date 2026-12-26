import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts"

import {
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  chartTooltipClass,
  type ChartConfig,
} from "@/components/ui/chart"
import { formatMoney, formatMonth } from "@/features/dashboard/format"
import { cn } from "@/lib/cn"

import type { MonthTotals } from "./summary"

const config = {
  spent: { label: "Spent", color: "var(--chart-expense)" },
  income: { label: "Income", color: "var(--chart-income)" },
  invested: { label: "Invested", color: "var(--chart-investment)" },
  transferred: { label: "Transferred out", color: "var(--muted-foreground)" },
} satisfies ChartConfig

type SeriesKey = keyof typeof config

const compact = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
})

function MonthTooltip({
  series,
  active,
  payload,
  label,
}: Partial<TooltipContentProps> & { series: readonly SeriesKey[] }) {
  if (!active || !payload?.length) return null
  const row: Partial<Record<SeriesKey, number>> = payload[0]?.payload ?? {}
  return (
    <div className={cn(chartTooltipClass, "gap-0.5")}>
      <p className="font-medium">{formatMonth(String(label))}</p>
      {series.map((key) => (
        <p key={key} className="tabular-nums">
          {config[key].label}: {formatMoney(Math.round((row[key] ?? 0) * 100))}
        </p>
      ))}
    </div>
  )
}

/** Small month-by-month bars for an already filtered set of transactions. */
export function MonthlyTotalsChart({ months }: { months: readonly MonthTotals[] }) {
  const data = months.map((month) => ({
    month: month.month,
    spent: month.spentMinor / 100,
    income: month.incomeMinor / 100,
    invested: month.investedMinor / 100,
    transferred: month.transferOutMinor / 100,
  }))
  const has = (key: SeriesKey) => data.some((row) => row[key] !== 0)
  // Transfers only get bars when they are all there is to show.
  const series: SeriesKey[] = (["spent", "income", "invested"] as const).filter(has)
  if (series.length === 0 && has("transferred")) series.push("transferred")
  if (series.length === 0) return null
  const sameYear = new Set(months.map((month) => month.month.slice(0, 4))).size === 1
  const tick = (month: string) =>
    sameYear ? (formatMonth(month).split(" ")[0] ?? month) : formatMonth(month)

  return (
    <figure className="m-0 min-w-0">
      <ChartContainer config={config} className="h-36 min-h-0" aria-hidden="true">
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 320, height: 144 }}
        >
          <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} tickFormatter={tick} />
            <YAxis
              className="money-axis"
              tickLine={false}
              axisLine={false}
              width={48}
              tickFormatter={(value: number) => compact.format(value)}
            />
            <ChartTooltip content={<MonthTooltip series={series} />} />
            {series.length > 1 && <ChartLegend />}
            {series.map((key) => (
              <Bar
                key={key}
                dataKey={key}
                name={config[key].label}
                fill={config[key].color}
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </ChartContainer>
      <ul className="sr-only" aria-label="Monthly totals">
        {months.map((month, index) => (
          <li key={month.month}>
            {formatMonth(month.month)}:{" "}
            {series
              .map(
                (key) =>
                  `${config[key].label} ${formatMoney(Math.round((data[index]?.[key] ?? 0) * 100))}`,
              )
              .join(", ")}
          </li>
        ))}
      </ul>
    </figure>
  )
}
