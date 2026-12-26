/** The date ranges every page offers. All are calendar dates ending today. */
export const DATE_PRESETS = [
  "1D",
  "WTD",
  "7D",
  "MTD",
  "LM",
  "30D",
  "90D",
  "YTD",
  "365D",
  "5Y",
  "10Y",
  "All",
] as const

export type DatePreset = (typeof DATE_PRESETS)[number]

export interface DateRange {
  /** Inclusive lower bound, "" when unbounded. */
  from: string
  /** Inclusive upper bound, "" when unbounded. */
  to: string
}

const DAY_MS = 86_400_000
const iso = (time: number) => new Date(time).toISOString().slice(0, 10)

export function presetRange(preset: DatePreset, today: string): DateRange {
  if (preset === "All") return { from: "", to: "" }
  const [year = 0, month = 1, day = 1] = today.split("-").map(Number)
  const now = Date.UTC(year, month - 1, day)
  const lastDays = (count: number) => ({ from: iso(now - (count - 1) * DAY_MS), to: today })
  // The day after the same date some years ago; 29 February falls back a day.
  const lastYears = (count: number) => {
    const length = new Date(Date.UTC(year - count, month, 0)).getUTCDate()
    return {
      from: iso(Date.UTC(year - count, month - 1, Math.min(day, length)) + DAY_MS),
      to: today,
    }
  }
  switch (preset) {
    case "1D":
      return lastDays(1)
    case "WTD":
      // Weeks start on Sunday, as on the bill calendar.
      return lastDays(new Date(now).getUTCDay() + 1)
    case "7D":
      return lastDays(7)
    case "MTD":
      return { from: iso(Date.UTC(year, month - 1, 1)), to: today }
    case "LM":
      return { from: iso(Date.UTC(year, month - 2, 1)), to: iso(Date.UTC(year, month - 1, 0)) }
    case "30D":
      return lastDays(30)
    case "90D":
      return lastDays(90)
    case "YTD":
      return { from: `${year}-01-01`, to: today }
    case "365D":
      return lastDays(365)
    case "5Y":
      return lastYears(5)
    default:
      return lastYears(10)
  }
}

// Some ranges coincide on some days (WTD on a Sunday is 1D), so the commoner
// name is tried first.
const MATCH_ORDER: readonly DatePreset[] = [
  "All",
  "YTD",
  "MTD",
  "LM",
  "1D",
  "WTD",
  "7D",
  "30D",
  "90D",
  "365D",
  "5Y",
  "10Y",
]

export function isPresetRange(range: DateRange, preset: DatePreset, today: string): boolean {
  const expected = presetRange(preset, today)
  return expected.from === range.from && expected.to === range.to
}

/** The preset these bounds are, or null for dates picked by hand. */
export function matchPreset(range: DateRange, today: string): DatePreset | null {
  return MATCH_ORDER.find((preset) => isPresetRange(range, preset, today)) ?? null
}
