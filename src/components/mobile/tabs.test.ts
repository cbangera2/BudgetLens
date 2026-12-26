import { normalizeNavigationPreference, splitNavigation } from "./tabs"

const navigation = [
  { to: "/", label: "Overview" },
  { to: "/transactions", label: "Transactions" },
  { to: "/net-worth", label: "Net worth" },
  { to: "/budgets", label: "Budgets" },
  { to: "/groups", label: "Groups" },
  { to: "/trips", label: "Trips" },
  { to: "/settings", label: "Settings" },
] as const
const routes = navigation.map((item) => item.to)

describe("mobile tab membership", () => {
  it("shows the four default tabs and puts the rest in More", () => {
    const { primary, more } = splitNavigation(navigation)
    expect(primary.map((item) => item.to)).toEqual(["/", "/transactions", "/net-worth", "/budgets"])
    expect(more.map((item) => item.to)).toEqual(["/groups", "/trips", "/settings"])
  })

  it("uses the chosen tabs and keeps every destination reachable", () => {
    const { primary, more } = splitNavigation(navigation, ["/trips", "/settings"])
    expect(primary.map((item) => item.to)).toEqual(["/trips", "/settings"])
    expect([...primary, ...more]).toHaveLength(navigation.length)
  })

  it("ignores damaged or unknown preferences and never hides Overview or Settings", () => {
    expect(normalizeNavigationPreference("{", routes).hidden).toEqual([])
    const stored = JSON.stringify({ hidden: ["/", "/settings", "/groups", "/nope"], tabs: [] })
    const preference = normalizeNavigationPreference(stored, routes)
    expect(preference.hidden).toEqual(["/groups"])
    expect(preference.tabs).toHaveLength(4)
  })
})
