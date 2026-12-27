/**
 * Money payroll takes out before pay reaches the bank (401(k), HSA, ESPP). The
 * bank never shows it, so a plan adds it for every paycheck that matches.
 */
import { z } from "zod"

import type { Transaction } from "@/domain/models"
import { countsInTotals } from "@/domain/spending"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { readPreference, writePreference } from "@/lib/preference"

export const PAYCHECK_PLANS_KEY = "budgetlens.paycheck-plans.v1"
/** Marks the rows a plan added; they are rebuilt from the plan and the paychecks. */
export const PAYCHECK_BATCH_ID = "paycheck"

const planSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Text the paycheck's description contains. */
  paycheck: z.string().min(1),
  amountMinor: z.number().int().positive(),
  matchPercent: z.number().min(0).max(1000),
  /** Most you can put in per calendar year, not counting the match. */
  yearlyLimitMinor: z.number().int().positive().nullable(),
  startDate: z.string().min(1),
  endDate: z.string().nullable(),
})

export type PaycheckPlan = z.infer<typeof planSchema>

export function parsePlans(raw: string | null): PaycheckPlan[] {
  if (!raw) return []
  try {
    const parsed = z.array(planSchema).safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

export function readPlans(): PaycheckPlan[] {
  return parsePlans(readPreference(PAYCHECK_PLANS_KEY))
}

export function writePlans(plans: readonly PaycheckPlan[]): void {
  writePreference(PAYCHECK_PLANS_KEY, plans.length > 0 ? JSON.stringify(plans) : null)
}

export function rowPrefix(planId: string): string {
  return `paycheck:${planId}:`
}

function isPaycheck(row: Transaction, plan: PaycheckPlan): boolean {
  return (
    row.importBatchId !== PAYCHECK_BATCH_ID &&
    countsInTotals(row) &&
    row.date >= plan.startDate &&
    (!plan.endDate || row.date <= plan.endDate) &&
    normalizeTransactionAmountMinor(row.amountMinor, row.transactionType) > 0 &&
    row.description.toLocaleLowerCase().includes(plan.paycheck.trim().toLocaleLowerCase())
  )
}

/** The rows every plan should have added, given the transactions there are. */
export function contributionRows(
  plans: readonly PaycheckPlan[],
  transactions: readonly Transaction[],
): Transaction[] {
  // One contribution per plan and day, even when pay arrives in two deposits.
  const paydays = plans.flatMap((plan) => {
    const days = new Map<string, Transaction>()
    for (const row of transactions) {
      if (!isPaycheck(row, plan)) continue
      const first = days.get(row.date)
      if (!first || row.id < first.id) days.set(row.date, row)
    }
    return [...days.values()].map((pay) => ({ plan, pay }))
  })
  paydays.sort(
    (left, right) =>
      left.pay.date.localeCompare(right.pay.date) || left.plan.id.localeCompare(right.plan.id),
  )

  // Plans with the same name share the yearly limit, as two employers' 401(k)s do.
  const used = new Map<string, number>()
  return paydays.flatMap(({ plan, pay }) => {
    const year = `${plan.name.trim().toLocaleLowerCase()}:${pay.date.slice(0, 4)}`
    const before = used.get(year) ?? 0
    const own =
      plan.yearlyLimitMinor === null
        ? plan.amountMinor
        : Math.max(0, Math.min(plan.amountMinor, plan.yearlyLimitMinor - before))
    used.set(year, before + own)
    const match = Math.round((own * plan.matchPercent) / 100)

    const row = (part: string, description: string, amountMinor: number): Transaction => {
      const id = `${rowPrefix(plan.id)}${pay.date}:${part}`
      const income = amountMinor > 0
      return {
        id,
        date: pay.date,
        description,
        amountMinor,
        category: income ? "Income" : "Investments",
        transactionType: income ? "credit" : "debit",
        accountName: null,
        accountType: null,
        provider: null,
        labels: [],
        notes: "Added by a paycheck contribution",
        groupId: null,
        shared: false,
        shareCount: 1,
        importBatchId: PAYCHECK_BATCH_ID,
        fingerprint: id,
        // Taken from the paycheck so two synced devices build identical rows.
        createdAt: pay.createdAt,
        updatedAt: pay.createdAt,
      }
    }
    if (own === 0) return []
    return [
      row("own", `${plan.name} from your pay`, own),
      ...(match > 0 ? [row("match", `${plan.name} employer match`, match)] : []),
      row("invested", `${plan.name} contribution`, -(own + match)),
    ]
  })
}
