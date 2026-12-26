import { useState } from "react"
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { Transaction } from "@/domain/models"
import { CategoryIcon } from "@/features/categories/category-icon"
import { useCategoryStyles } from "@/features/categories/store"
import type { TransactionViewFilters } from "@/features/transactions/filtering"

import { calculateCategorySpending } from "./calculations"
import { useChartTip } from "./chart-tip"
import { formatMoney, formatMoneyRounded } from "./format"
import { useOpenTransactions } from "./use-open-transactions"

const VISIBLE_ROWS = 8

export function formatShare(share: number): string {
  const percent = share * 100
  if (percent > 0 && percent < 1) return "<1%"
  return `${Math.round(percent)}%`
}

/** Spending ring with the total in the middle, beside a ranked table. */
export function SpendingBreakdown({
  transactions,
  scope,
  onCustomize,
}: {
  transactions: readonly Transaction[]
  scope: Partial<TransactionViewFilters>
  onCustomize: () => void
}) {
  const categories = calculateCategorySpending(transactions)
  const total = categories.reduce((sum, item) => sum + item.amountMinor, 0)
  const { colorFor } = useCategoryStyles()
  const openTransactions = useOpenTransactions()
  const [showAll, setShowAll] = useState(false)
  const { hovered, show, containerProps, tip } = useChartTip()
  const rows = showAll ? categories : categories.slice(0, VISIBLE_ROWS)
  const open = (category: string) => openTransactions({ ...scope, categories: [category] })

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>Spending by category</CardTitle>
          <CardDescription>Expenses matching the current filters.</CardDescription>
        </div>
        <Button variant="ghost" size="sm" onClick={onCustomize}>
          Custom chart
        </Button>
      </CardHeader>
      <CardContent className="@container">
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No spending in this period.</p>
        ) : (
          <div className="grid items-center gap-4 @xl:grid-cols-[14rem_1fr] @xl:gap-8">
            <div className="relative mx-auto h-56 w-56" {...containerProps}>
              <ResponsiveContainer
                width="100%"
                height="100%"
                initialDimension={{ width: 224, height: 224 }}
              >
                <PieChart>
                  <Pie
                    data={categories}
                    dataKey="amountMinor"
                    nameKey="category"
                    innerRadius="78%"
                    outerRadius="100%"
                    startAngle={90}
                    endAngle={-270}
                    isAnimationActive={false}
                    onMouseEnter={(_datum: unknown, index: number) => {
                      const item = categories[index]
                      if (!item) return
                      show({
                        title: item.category,
                        color: colorFor(item.category),
                        valueMinor: item.amountMinor,
                        share: item.share,
                      })
                    }}
                    onMouseLeave={() => show(null)}
                    onClick={(_datum: unknown, index: number) => {
                      const item = categories[index]
                      if (item) open(item.category)
                    }}
                  >
                    {categories.map((item) => (
                      <Cell
                        key={item.category}
                        fill={colorFor(item.category)}
                        stroke="var(--card)"
                        fillOpacity={hovered && hovered.title !== item.category ? 0.35 : 1}
                        className="cursor-pointer"
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                <span className="text-xs text-muted-foreground">Total spent</span>
                <span className="text-xl font-semibold tabular-nums">
                  {formatMoneyRounded(total)}
                </span>
              </div>
              {tip}
            </div>
            <div className="min-w-0">
              <table className="w-full table-fixed text-sm">
                <thead className="sr-only">
                  <tr>
                    <th>Category</th>
                    <th>Amount</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((item) => (
                    <tr key={item.category}>
                      <th scope="row" className="py-1.5 text-left font-medium">
                        <button
                          type="button"
                          className="flex w-full min-w-0 items-center gap-2 text-left underline-offset-4 hover:underline"
                          onClick={() => open(item.category)}
                        >
                          <CategoryIcon category={item.category} />
                          <span className="truncate">{item.category}</span>
                        </button>
                      </th>
                      <td className="w-28 py-1.5 text-right tabular-nums">
                        {formatMoney(item.amountMinor)}
                      </td>
                      <td className="w-12 py-1.5 text-right text-muted-foreground tabular-nums">
                        {formatShare(item.share)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {categories.length > VISIBLE_ROWS && (
                <Button variant="ghost" size="sm" onClick={() => setShowAll((value) => !value)}>
                  {showAll ? "Show fewer" : `Show all ${categories.length}`}
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
