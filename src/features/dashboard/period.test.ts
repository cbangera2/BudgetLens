import { periodModeOf, rangeFor } from "./period"

const today = "2030-06-15"
const none = { startDate: "", endDate: "" }

describe("overview periods", () => {
  it("recognises each preset from its own bounds", () => {
    for (const mode of ["month", "year", "ytd", "all"] as const) {
      expect(periodModeOf(rangeFor(mode, none, "2030-06-01", today), today)).toBe(mode)
    }
    expect(periodModeOf({ startDate: "2030-02-03", endDate: "2030-03-04" }, today)).toBe("custom")
  })

  it("keeps the chosen year when switching between month and year", () => {
    const march = { startDate: "2028-03-01", endDate: "2028-03-31" }
    expect(rangeFor("year", march, "2030-06-01", today)).toEqual({
      startDate: "2028-01-01",
      endDate: "2028-12-31",
    })
  })
})
