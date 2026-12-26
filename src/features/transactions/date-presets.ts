// Calendar-date helpers for the Transactions filters; dates are local `YYYY-MM-DD`.

export function toIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}`
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false
  const [year = 0, month = 0, day = 0] = value.split("-").map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  // Reject impossible calendar dates such as 2026-02-30.
  const roundTripped = toIsoDate(new Date(year, month - 1, day))
  return roundTripped === value
}
