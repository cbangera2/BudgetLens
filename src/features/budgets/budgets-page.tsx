import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { Pencil, Plus, Target, Trash2, Wand2, X } from "lucide-react"
import { useState, type FormEvent } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MenuItem } from "@/components/ui/menu"
import { PageHeader, PageLayout } from "@/components/ui/page-header"
import { monthBounds, PeriodControl, shiftMonth } from "@/components/ui/period-control"
import { repositories } from "@/db/repositories"
import type { BudgetGoal } from "@/domain/models"
import { CategoryName } from "@/features/categories/category-icon"
import { calculateBudgetProgress } from "@/features/dashboard/calculations"
import { formatMoney } from "@/features/dashboard/format"
import { useCanEdit } from "@/features/self-hosted/role"
import { onlyActiveTransactions } from "@/features/splits/splits"
import { notifyDeletedWithUndo, toastDeleteFailed } from "@/lib/undo-buffer"

import { loadBudgetFormDefaults, saveBudgetFormDefaults } from "./budget-form-defaults"
import { BudgetSuggestionsDialog } from "./budget-suggestions"
import { suggestBudgets } from "./suggest"
import { TemplatesSection } from "./templates/templates-section"

const selectClass =
  "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"

function localToday(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

export function budgetPeriodPrefix(period: BudgetGoal["period"], referenceDate: string): string {
  return period === "monthly" ? referenceDate.slice(0, 7) : referenceDate.slice(0, 4)
}

export function budgetValues(
  category: string,
  amount: string,
  period: string,
): Pick<BudgetGoal, "category" | "amountMinor" | "period"> | null {
  const numericAmount = Number(amount)
  if (
    !category.trim() ||
    !Number.isFinite(numericAmount) ||
    numericAmount <= 0 ||
    (period !== "monthly" && period !== "yearly")
  )
    return null
  return { category: category.trim(), amountMinor: Math.round(numericAmount * 100), period }
}

export function BudgetsPageContent() {
  const canEdit = useCanEdit()
  const data = useLiveQuery(
    async () => Promise.all([repositories.budgets.list(), repositories.transactions.list()]),
    [],
  )
  const [month, setMonth] = useState(() => localToday().slice(0, 7))
  const referenceDate = `${month}-01`
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [editing, setEditing] = useState<BudgetGoal | "new" | null>(null)
  const [category, setCategory] = useState("")
  const [amount, setAmount] = useState("")
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly")
  const [error, setError] = useState("")

  function begin(goal: BudgetGoal | "new") {
    setEditing(goal)
    setCategory(goal === "new" ? "" : goal.category)
    setAmount(goal === "new" ? "" : String(goal.amountMinor / 100))
    // Create form remembers the last-used period; editing an existing goal
    // always shows that goal's own period. Clearing site data wipes the stored
    // period (falls back to "monthly").
    setPeriod(goal === "new" ? (loadBudgetFormDefaults() ?? "monthly") : goal.period)
    setError("")
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const values = budgetValues(category, amount, period)
    if (!values) return setError("Enter a category and an amount greater than zero.")
    const taken = data?.[0].some(
      (goal) =>
        goal.id !== (editing === "new" || !editing ? "" : editing.id) &&
        goal.period === values.period &&
        goal.category.toLocaleLowerCase() === values.category.toLocaleLowerCase(),
    )
    if (taken) {
      return setError(`${values.category} already has a ${values.period} goal. Edit that one.`)
    }
    const now = new Date().toISOString()
    await repositories.budgets.put({
      id: editing === "new" || !editing ? crypto.randomUUID() : editing.id,
      createdAt: editing === "new" || !editing ? now : editing.createdAt,
      updatedAt: now,
      ...values,
    })
    // Create-only: editing an existing goal never rewrites the default that
    // the next new-goal form pre-fills.
    if (editing === "new") saveBudgetFormDefaults(period)
    setEditing(null)
  }

  if (!data) return <output>Loading budgets…</output>
  const [goals, rows] = data
  const transactions = onlyActiveTransactions(rows)
  const progress = goals.map((goal) => calculateBudgetProgress(goal, transactions, referenceDate))
  const existingCategories = [
    ...new Set(
      transactions
        .map((transaction) => transaction.category)
        .filter((value): value is string => typeof value === "string" && value.length > 0),
    ),
  ].toSorted()

  // What the typed category has been costing, to fill the amount from.
  const typed = category.trim().toLocaleLowerCase()
  const average = editing
    ? suggestBudgets(transactions, localToday(), 3).find(
        (item) => item.category.toLocaleLowerCase() === typed,
      )
    : undefined

  return (
    <PageLayout>
      <PageHeader
        title="Budgets"
        secondaryActions={
          <MenuItem onSelect={() => setTemplatesOpen(true)}>Start from a template</MenuItem>
        }
        controls={
          <Button type="button" variant="outline" onClick={() => setSuggesting(true)}>
            <Wand2 className="size-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Fill from spending</span>
          </Button>
        }
        primaryAction={
          canEdit ? (
            <Button onClick={() => begin("new")}>
              <Plus className="size-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Add goal</span>
            </Button>
          ) : null
        }
      >
        <PeriodControl
          unit="month"
          label={month}
          month={month}
          onMonth={setMonth}
          onStep={(direction) => setMonth((current) => shiftMonth(current, direction))}
          onReset={
            month === localToday().slice(0, 7)
              ? undefined
              : () => setMonth(localToday().slice(0, 7))
          }
          resetLabel="Today"
        />
      </PageHeader>

      {suggesting && (
        <BudgetSuggestionsDialog
          transactions={transactions}
          goals={goals}
          today={localToday()}
          onClose={() => setSuggesting(false)}
        />
      )}

      {templatesOpen && (
        <Dialog label="Start from a template" onClose={() => setTemplatesOpen(false)}>
          <div className="flex justify-end p-2 pb-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close templates"
              onClick={() => setTemplatesOpen(false)}
            >
              <X className="size-4" />
            </Button>
          </div>
          <TemplatesSection goals={goals} transactions={transactions} />
        </Dialog>
      )}

      {editing && (
        <Card aria-labelledby="goal-form-title">
          <CardHeader>
            <CardTitle id="goal-form-title">
              {editing === "new" ? "Add budget goal" : `Edit ${editing.category}`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4 sm:grid-cols-3"
              onSubmit={(event) => {
                void submit(event)
              }}
              noValidate
            >
              {error && (
                <p className="text-sm text-destructive sm:col-span-3" role="alert">
                  {error}
                </p>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="goal-category">Category</Label>
                <Input
                  id="goal-category"
                  required
                  maxLength={100}
                  list="goal-category-options"
                  autoComplete="off"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                />
                <datalist id="goal-category-options">
                  {existingCategories.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </datalist>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="goal-amount">Goal amount</Label>
                <Input
                  id="goal-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
                {average && (
                  <button
                    type="button"
                    className="justify-self-start text-left text-xs text-primary underline underline-offset-4"
                    onClick={() =>
                      setAmount(
                        String((average.amountMinor * (period === "yearly" ? 12 : 1)) / 100),
                      )
                    }
                  >
                    Use recent average: {formatMoney(average.averageMinor)} a month
                  </button>
                )}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="goal-period">Period</Label>
                <select
                  id="goal-period"
                  className={selectClass}
                  value={period}
                  onChange={(event) => {
                    if (event.target.value === "monthly" || event.target.value === "yearly")
                      setPeriod(event.target.value)
                  }}
                >
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 sm:col-span-3">
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button type="submit">Save goal</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <section aria-label="Budget goals" className="grid gap-4 md:grid-cols-2">
        {progress.length === 0 ? (
          <div className="md:col-span-2">
            <EmptyState
              icon={Target}
              title="No budget goals yet"
              action={
                <>
                  <Button onClick={() => setSuggesting(true)}>Fill from spending</Button>
                  <Button variant="outline" onClick={() => setTemplatesOpen(true)}>
                    Start from a template
                  </Button>
                  <Button variant="outline" onClick={() => begin("new")}>
                    Add a goal
                  </Button>
                </>
              }
            >
              Add a goal for a category to start tracking progress.
            </EmptyState>
          </div>
        ) : (
          progress.map((item) => {
            const capped = Math.min(item.progress * 100, 100)
            const periodPrefix = budgetPeriodPrefix(item.goal.period, referenceDate)
            const range =
              item.goal.period === "monthly"
                ? monthBounds(periodPrefix)
                : { startDate: `${periodPrefix}-01-01`, endDate: `${periodPrefix}-12-31` }
            const periodSearch = {
              category: item.goal.category,
              from: range.startDate,
              to: range.endDate,
            }
            return (
              <Card key={item.goal.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <CardTitle>
                        <Link
                          to="/transactions"
                          search={periodSearch}
                          className="underline-offset-4 hover:underline"
                        >
                          <CategoryName category={item.goal.category} />
                        </Link>
                      </CardTitle>
                      <CardDescription>
                        {periodPrefix} · {item.goal.period}
                      </CardDescription>
                    </div>
                    <Badge variant={item.status === "on-track" ? "secondary" : "outline"}>
                      {item.status.replace("-", " ")}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="grid gap-3">
                  <Link
                    to="/transactions"
                    search={periodSearch}
                    aria-label={`View ${item.goal.category} transactions for ${periodPrefix}`}
                    className="grid gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="flex justify-between text-sm">
                      <span>{formatMoney(item.spentMinor)} spent</span>
                      <span>{formatMoney(item.goal.amountMinor)} goal</span>
                    </span>
                    <progress
                      className={`h-3 w-full accent-primary ${item.status === "over-budget" ? "accent-destructive" : ""}`}
                      aria-label={`${item.goal.category} budget used`}
                      max={100}
                      value={capped}
                    />
                    <span className="text-sm">
                      {item.remainingMinor >= 0
                        ? `${formatMoney(item.remainingMinor)} remaining`
                        : `${formatMoney(Math.abs(item.remainingMinor))} over budget`}
                    </span>
                  </Link>
                  <div className="flex justify-end">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${item.goal.category} budget`}
                      onClick={() => begin(item.goal)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${item.goal.category} budget`}
                      onClick={() => {
                        const snapshot = item.goal
                        void (async () => {
                          try {
                            await repositories.budgets.remove(snapshot.id)
                          } catch {
                            toastDeleteFailed("Budget")
                            return
                          }
                          notifyDeletedWithUndo("Budget", { kind: "budget", budget: snapshot })
                        })()
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })
        )}
      </section>
    </PageLayout>
  )
}
