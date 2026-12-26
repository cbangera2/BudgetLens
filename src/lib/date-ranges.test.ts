import { DATE_PRESETS, matchPreset, presetRange } from "./date-ranges"

// A Wednesday.
const today = "2030-03-13"

describe("date ranges", () => {
  it.each([
    ["1D", "2030-03-13", today],
    ["WTD", "2030-03-10", today],
    ["7D", "2030-03-07", today],
    ["MTD", "2030-03-01", today],
    ["LM", "2030-02-01", "2030-02-28"],
    ["30D", "2030-02-12", today],
    ["90D", "2029-12-14", today],
    ["YTD", "2030-01-01", today],
    ["365D", "2029-03-14", today],
    ["5Y", "2025-03-14", today],
    ["10Y", "2020-03-14", today],
    ["All", "", ""],
  ] as const)("%s", (preset, from, to) => {
    expect(presetRange(preset, today)).toEqual({ from, to })
  })

  it("names each range it produces and nothing else", () => {
    for (const preset of DATE_PRESETS) {
      expect(matchPreset(presetRange(preset, today), today)).toBe(preset)
    }
    expect(matchPreset({ from: "2030-03-02", to: today }, today)).toBeNull()
  })

  it("copes with a leap day", () => {
    expect(presetRange("5Y", "2028-02-29").from).toBe("2023-03-01")
  })
})
