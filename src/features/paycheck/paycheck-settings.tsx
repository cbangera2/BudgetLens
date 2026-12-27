import { type FormEvent, useEffect, useId, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { repositories } from "@/db/repositories"
import type { Transaction } from "@/domain/models"
import { formatMoney } from "@/features/dashboard/format"
import { usePreference } from "@/lib/preference"

import {
  contributionRows,
  parsePlans,
  PAYCHECK_PLANS_KEY,
  type PaycheckPlan,
  readPlans,
  writePlans,
} from "./model"
import { removePlan } from "./reconcile"

const EMPTY = {
  name: "401k",
  paycheck: "",
  amount: "",
  match: "0",
  limit: "24500",
  start: "",
  end: "",
}
type Form = typeof EMPTY

const FIELDS: readonly {
  key: keyof Form
  label: string
  type?: string
  placeholder?: string
  required?: boolean
}[] = [
  { key: "name", label: "Name", placeholder: "401k, HSA, ESPP", required: true },
  { key: "paycheck", label: "Paycheck description contains", required: true },
  { key: "amount", label: "You put in per paycheck ($)", type: "number", required: true },
  { key: "match", label: "Employer match (% of yours)", type: "number", required: true },
  { key: "limit", label: "Your yearly limit ($, optional)", type: "number" },
  { key: "start", label: "First paycheck to count", type: "date", required: true },
  { key: "end", label: "Stops after (optional)", type: "date" },
]

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

function today(): string {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function toForm(plan: PaycheckPlan): Form {
  return {
    name: plan.name,
    paycheck: plan.paycheck,
    amount: String(plan.amountMinor / 100),
    match: String(plan.matchPercent),
    limit: plan.yearlyLimitMinor === null ? "" : String(plan.yearlyLimitMinor / 100),
    start: plan.startDate,
    end: plan.endDate ?? "",
  }
}

export function PaycheckSettings() {
  const id = useId()
  const plans = parsePlans(usePreference(PAYCHECK_PLANS_KEY))
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState<Form>(() => ({ ...EMPTY, start: today() }))
  const [rows, setRows] = useState<Transaction[]>([])
  const [error, setError] = useState("")

  useEffect(() => {
    void repositories.transactions.list().then(setRows)
  }, [])

  function reset() {
    setEditing(null)
    setForm({ ...EMPTY, start: today() })
    setError("")
  }

  function save(event: FormEvent) {
    event.preventDefault()
    const amountMinor = Math.round(Number(form.amount) * 100)
    const matchPercent = Number(form.match)
    const yearlyLimitMinor = form.limit ? Math.round(Number(form.limit) * 100) : null
    if (!form.name.trim() || !form.paycheck.trim() || !form.start) {
      setError("Fill in the name, the paycheck text and the first date.")
    } else if (!(amountMinor > 0) || !(matchPercent >= 0 && matchPercent <= 1000)) {
      setError("Enter an amount above zero and a match of 0 or more.")
    } else if (yearlyLimitMinor !== null && !(yearlyLimitMinor > 0)) {
      setError("Leave the yearly limit empty, or enter an amount above zero.")
    } else {
      const plan: PaycheckPlan = {
        id: editing ?? crypto.randomUUID(),
        name: form.name.trim(),
        paycheck: form.paycheck.trim(),
        amountMinor,
        matchPercent,
        yearlyLimitMinor,
        startDate: form.start,
        endDate: form.end || null,
      }
      writePlans(
        editing ? plans.map((entry) => (entry.id === editing ? plan : entry)) : [...plans, plan],
      )
      reset()
    }
  }

  async function remove(plan: PaycheckPlan) {
    await removePlan(plan.id, () => writePlans(readPlans().filter((entry) => entry.id !== plan.id)))
    if (editing === plan.id) reset()
  }

  function summary(plan: PaycheckPlan): string {
    const mine = contributionRows(plans, rows).filter((row) =>
      row.id.startsWith(`paycheck:${plan.id}:`),
    )
    const own = mine.filter((row) => row.id.endsWith(":own"))
    const total = own.reduce((sum, row) => sum + row.amountMinor, 0)
    return own.length === 0
      ? "No matching paychecks yet."
      : `${own.length} paycheck${own.length === 1 ? "" : "s"} · ${formatMoney(total)} from you`
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Paycheck contributions</CardTitle>
        <CardDescription>
          Money taken out of your pay before it reaches the bank. For each matching paycheck,
          BudgetLens adds it as income and as money invested, including your employer's match.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {plans.length > 0 ? (
          <ul className="divide-y">
            {plans.map((plan) => (
              <li key={plan.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {plan.name} · {plan.paycheck}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatMoney(plan.amountMinor)} per paycheck, {plan.matchPercent}% match.{" "}
                    {summary(plan)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Edit ${plan.name} · ${plan.paycheck}`}
                    onClick={() => {
                      setEditing(plan.id)
                      setForm(toForm(plan))
                      setError("")
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete ${plan.name} · ${plan.paycheck}`}
                    onClick={() => void remove(plan)}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={save} noValidate>
          {FIELDS.map((field) => (
            <div key={field.key} className="space-y-1">
              <Label htmlFor={`${id}-${field.key}`}>{field.label}</Label>
              <Input
                id={`${id}-${field.key}`}
                type={field.type ?? "text"}
                placeholder={field.placeholder}
                required={field.required}
                min={field.type === "number" ? 0 : undefined}
                step={field.type === "number" ? "any" : undefined}
                value={form[field.key]}
                onChange={(event) => setForm({ ...form, [field.key]: event.currentTarget.value })}
              />
            </div>
          ))}
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Start after any entries you added by hand, so nothing counts twice. For a raise or a new
            job, set the date this plan stops and add another; plans with the same name share the
            yearly limit. To leave one paycheck out, exclude its entries. Deleting a plan removes
            everything it added.
          </p>
          {error ? (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit">{editing ? "Save changes" : "Add plan"}</Button>
            {editing ? (
              <Button type="button" variant="outline" onClick={reset}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
