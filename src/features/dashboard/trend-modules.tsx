import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts"

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { useChartTip } from "@/components/ui/chart-tip"
import { shiftMonth } from "@/components/ui/period-control"
import { SectionCard } from "@/components/ui/section-card"
import type { Transaction } from "@/domain/models"
import { useCategoryStyles } from "@/features/categories/store"
import type { TransactionViewFilters } from "@/features/transactions/filtering"

import { categoryMonths, OTHER, spendingCalendar, type CalendarDay } from "./chart-data"
import { formatMoney, formatMonth } from "./format"
import { useOpenTransactions } from "./use-open-transactions"

const dayTitle = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})
const monthShort = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" })
const at = (date: string) => Date.parse(`${date}T00:00:00Z`)

// One hue, light to heavy.
const LEVELS = [0, 25, 45, 70, 100]
const shade = (level: CalendarDay["level"]) =>
  level === 0
    ? "var(--muted)"
    : `color-mix(in oklab, var(--chart-expense) ${LEVELS[level]}%, var(--card))`

export function SpendingCalendarModule({
  transactions,
  end,
  scope,
}: {
  /** Every filter except the dates: the calendar is always a whole year. */
  transactions: readonly Transaction[]
  end: string
  scope: Partial<TransactionViewFilters>
}) {
  const weeks = spendingCalendar(transactions, end)
  const { show, containerProps, tip } = useChartTip()
  const openTransactions = useOpenTransactions()
  const spent = weeks.flat().filter((day) => day.amountMinor > 0)

  return (
    <SectionCard
      title="Daily spending"
      description={`The year to ${dayTitle.format(at(end))}. Select a day to see it.`}
      empty={spent.length === 0 && "No spending in this year."}
    >
      <div className="relative" {...containerProps}>
        <div className="overflow-x-auto pb-1" dir="rtl">
          {/* Scrolls from the newest week on narrow screens. */}
          <div className="flex w-full min-w-[38rem] gap-0.5" dir="ltr">
            {weeks.map((week, index) => {
              const month = week.at(-1)!.date.slice(0, 7)
              // A month needs a few columns of room, so a sliver at the start goes unnamed.
              const starts =
                month !== weeks[index - 1]?.at(-1)!.date.slice(0, 7) &&
                month === weeks[index + 2]?.at(-1)!.date.slice(0, 7)
              return (
                <div key={week[0]!.date} className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="h-4 text-[10px] whitespace-nowrap text-muted-foreground">
                    {starts && index < weeks.length - 2
                      ? monthShort.format(at(week.at(-1)!.date))
                      : ""}
                  </span>
                  {week.map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      // Empty days are not worth a tab stop.
                      tabIndex={day.amountMinor > 0 ? 0 : -1}
                      aria-label={`${dayTitle.format(at(day.date))}: ${formatMoney(day.amountMinor)}`}
                      className="aspect-square w-full rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      style={{ background: shade(day.level) }}
                      onPointerEnter={() =>
                        show({
                          title: dayTitle.format(at(day.date)),
                          color: shade(day.level),
                          value: formatMoney(day.amountMinor),
                        })
                      }
                      onClick={() => openTransactions({ ...scope, from: day.date, to: day.date })}
                    />
                  ))}
                </div>
              )
            })}
          </div>
        </div>
        {tip}
      </div>
      <p className="mt-2 flex items-center justify-end gap-1 text-xs text-muted-foreground">
        Less
        {([0, 1, 2, 3, 4] as const).map((level) => (
          <span
            key={level}
            className="size-2.5 rounded-[2px]"
            style={{ background: shade(level) }}
            aria-hidden="true"
          />
        ))}
        More
      </p>
    </SectionCard>
  )
}

const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))

export function CategoryMonthsModule({
  allDates,
  range,
  latestDate,
}: {
  allDates: readonly Transaction[]
  range: { startDate: string; endDate: string }
  latestDate: string
}) {
  const { colorFor } = useCategoryStyles()
  const end = (range.endDate && range.endDate < latestDate ? range.endDate : latestDate).slice(0, 7)
  const start = range.startDate.slice(0, 7)
  // A single month is not a trend, so show the year leading up to it.
  const span =
    start && end && monthNumber(end) > monthNumber(start)
      ? monthNumber(end) - monthNumber(start) + 1
      : 12
  const months = end
    ? Array.from({ length: Math.min(span, 24) }, (_, index) => shiftMonth(end, -index)).toReversed()
    : []
  const all = categoryMonths(allDates, months)
  const first = all.months.findIndex((item) => item.values.some((value) => value > 0))
  const data = { ...all, months: all.months.slice(Math.max(0, first)) }
  // Series keys are positions: category names are not safe in CSS variables.
  const config: ChartConfig = Object.fromEntries(
    data.categories.map((category, index) => [
      `c${index}`,
      {
        label: category,
        color: category === OTHER ? "var(--muted-foreground)" : colorFor(category),
      },
    ]),
  )
  const rows = data.months.map((item) => ({
    month: formatMonth(item.month),
    ...Object.fromEntries(item.values.map((value, index) => [`c${index}`, value])),
  }))

  return (
    <SectionCard
      title="Spending by month"
      description="The biggest categories, stacked."
      empty={data.categories.length === 0 && "No spending to show."}
    >
      <ChartContainer config={config} className="h-72 min-h-0">
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 320, height: 288 }}
        >
          <BarChart data={rows} margin={{ top: 4, right: 4, left: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} minTickGap={8} />
            <YAxis
              className="money-axis"
              width={72}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => formatMoney(value)}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent hideZero valueFormatter={(value) => formatMoney(value)} />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            {data.categories.map((category, index) => (
              <Bar
                key={category}
                dataKey={`c${index}`}
                name={category}
                stackId="spend"
                fill={`var(--color-c${index})`}
                stroke="var(--card)"
                maxBarSize={40}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </ChartContainer>
    </SectionCard>
  )
}
