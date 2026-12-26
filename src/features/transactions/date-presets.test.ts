import { isIsoDate, toIsoDate } from "./date-presets"

describe("calendar dates", () => {
  it("validates ISO calendar dates, including leap days", () => {
    expect(isIsoDate("2026-09-07")).toBe(true)
    expect(isIsoDate("2024-02-29")).toBe(true)
    expect(isIsoDate("2026-02-30")).toBe(false)
    expect(isIsoDate("2026-13-01")).toBe(false)
    expect(isIsoDate("2026-9-7")).toBe(false)
    expect(isIsoDate("not-a-date")).toBe(false)
    expect(isIsoDate("")).toBe(false)
  })

  it("formats local dates without UTC shifting", () => {
    expect(toIsoDate(new Date(2026, 0, 1))).toBe("2026-01-01")
    expect(toIsoDate(new Date(2025, 11, 31))).toBe("2025-12-31")
  })
})
