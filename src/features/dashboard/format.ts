import { maskMoney } from "@/lib/money"

export function formatMoney(amountMinor: number): string {
  return maskMoney(
    new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(
      (amountMinor || 0) / 100,
    ),
  )
}

/** Whole dollars, for chart labels. */
export function formatMoneyRounded(amountMinor: number): string {
  return maskMoney(
    new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format((amountMinor || 0) / 100),
  )
}

export function formatMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number)
  if (year === undefined || monthNumber === undefined) return month
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)))
}

/** A part of a whole, 0 to 1, as a percentage. */
export function formatShare(share: number): string {
  const percent = share * 100
  if (percent > 0 && percent < 1) return "<1%"
  return `${Math.round(percent)}%`
}
