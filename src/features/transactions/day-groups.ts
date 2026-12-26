import type { Transaction } from "@/domain/models"

import { summarizeTransactions } from "./summary"

export interface DayTotal {
  count: number
  /** Income minus spending; transfers, investments, and excluded rows are left out. */
  netMinor: number
}

export function totalsByDay(transactions: readonly Transaction[]): Map<string, DayTotal> {
  const byDay = new Map<string, Transaction[]>()
  for (const transaction of transactions) {
    const rows = byDay.get(transaction.date)
    if (rows) rows.push(transaction)
    else byDay.set(transaction.date, [transaction])
  }
  return new Map(
    [...byDay].map(([date, rows]) => [
      date,
      { count: rows.length, netMinor: summarizeTransactions(rows).netMinor },
    ]),
  )
}

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})

export function formatDay(date: string): string {
  const time = Date.parse(`${date}T00:00:00Z`)
  return Number.isNaN(time) ? date : dayFormat.format(time)
}
