import { syncRange } from "./credit-karma"

describe("syncRange", () => {
  it("starts a week before the newest transaction and ignores future ones", () => {
    expect(syncRange(["2030-01-02", "2030-03-03", "2031-01-01"], "2030-03-20")).toEqual({
      from: "2030-02-24",
      to: "2030-03-20",
    })
  })

  it("starts at last year when there is nothing yet", () => {
    expect(syncRange([], "2030-03-20")).toEqual({ from: "2029-01-01", to: "2030-03-20" })
  })
})
