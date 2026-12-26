import { periodModeOf, rangeFor } from "./period"

const today = "2030-06-15"
const none = { startDate: "", endDate: "" }

describe("overview periods", () => {
  it("remembers the choice when two names share the same dates", () => {
    const may = { startDate: "2030-05-01", endDate: "2030-05-31" }
    expect(periodModeOf(may, today)).toBe("LM")
    expect(periodModeOf(may, today, "Month")).toBe("Month")
    expect(periodModeOf({ startDate: "2030-02-03", endDate: "2030-03-04" }, today)).toBeNull()
  })

  it("keeps the chosen year when switching between month and year", () => {
    const march = { startDate: "2028-03-01", endDate: "2028-03-31" }
    expect(rangeFor("Year", march, "2030-06-01", today)).toEqual({
      startDate: "2028-01-01",
      endDate: "2028-12-31",
    })
    expect(rangeFor("All", march, "2030-06-01", today)).toEqual(none)
  })
})
