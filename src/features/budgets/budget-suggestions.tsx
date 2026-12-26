import { X } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { repositories } from "@/db/repositories"
import type { BudgetGoal, Transaction } from "@/domain/models"
import { CategoryName } from "@/features/categories/category-icon"
import { formatMoney } from "@/features/dashboard/format"

import { suggestBudgets, type BudgetSuggestion } from "./suggest"

const WINDOWS = [3, 6, 12]

export function BudgetSuggestionsDialog({
  transactions,
  goals,
  today,
  onClose,
}: {
  transactions: readonly Transaction[]
  goals: readonly BudgetGoal[]
  today: string
  onClose: () => void
}) {
  const [window, setWindow] = useState(3)
  // Only what the user changed; everything else follows the suggestion.
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const suggestions = suggestBudgets(transactions, today, window, goals)
  const isPicked = (item: BudgetSuggestion) =>
    picked[item.category] ?? item.monthsSpent * 2 >= item.months
  const amountOf = (item: BudgetSuggestion) =>
    amounts[item.category] ?? String(item.amountMinor / 100)
  const chosen = suggestions.filter((item) => isPicked(item) && Number(amountOf(item)) > 0)

  async function create() {
    setSaving(true)
    const now = new Date().toISOString()
    for (const item of chosen) {
      await repositories.budgets.put({
        id: crypto.randomUUID(),
        category: item.category,
        amountMinor: Math.round(Number(amountOf(item)) * 100),
        period: "monthly",
        createdAt: now,
        updatedAt: now,
      })
    }
    onClose()
  }

  return (
    <Dialog onClose={onClose} className="bg-card p-4 text-card-foreground sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <DialogTitle className="text-lg font-semibold">Budgets from your spending</DialogTitle>
        <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      <fieldset className="mt-2 flex flex-wrap items-center gap-1">
        <legend className="sr-only">Months to average</legend>
        <span className="mr-2 text-sm text-muted-foreground">Average of the last</span>
        {WINDOWS.map((count) => (
          <Button
            key={count}
            type="button"
            size="sm"
            variant={window === count ? "secondary" : "ghost"}
            aria-pressed={window === count}
            onClick={() => {
              setWindow(count)
              setAmounts({})
            }}
          >
            {count} months
          </Button>
        ))}
      </fieldset>
      {suggestions.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          Nothing to suggest. Every category with regular spending has a monthly budget, or there is
          no finished month yet.
        </p>
      ) : (
        <ul className="mt-3 max-h-[50vh] divide-y overflow-y-auto">
          {suggestions.map((item) => (
            <li key={item.category} className="flex items-center gap-3 py-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                aria-label={`Budget ${item.category}`}
                checked={isPicked(item)}
                onChange={(event) =>
                  setPicked({ ...picked, [item.category]: event.target.checked })
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  <CategoryName category={item.category} />
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatMoney(item.averageMinor)} a month · spent in {item.monthsSpent} of{" "}
                  {item.months}
                </span>
              </span>
              <Input
                type="number"
                min="1"
                step="10"
                className="w-28"
                aria-label={`${item.category} monthly amount`}
                value={amountOf(item)}
                onChange={(event) =>
                  setAmounts({ ...amounts, [item.category]: event.target.value })
                }
              />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={chosen.length === 0 || saving}
          onClick={() => void create()}
        >
          Create {chosen.length} budget{chosen.length === 1 ? "" : "s"}
        </Button>
      </div>
    </Dialog>
  )
}
