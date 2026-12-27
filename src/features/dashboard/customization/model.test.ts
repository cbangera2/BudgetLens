import {
  addDashboardModule,
  defaultDashboardCustomization,
  moveDashboardModule,
  normalizeDashboardCustomization,
  removeDashboardModule,
  reorderDashboardModules,
  setDashboardModuleVisibility,
} from "./model"

describe("dashboard customization model", () => {
  it("normalizes unknown, duplicate, removed, and newly introduced modules", () => {
    const normalized = normalizeDashboardCustomization({
      order: ["transactions", "transactions", "not-real"],
      hidden: ["transactions", "imports"],
      removed: ["imports", "not-real"],
    })

    expect(normalized.order[0]).toBe("transactions")
    expect(normalized.order).not.toContain("imports")
    expect(normalized.hidden).toEqual(["transactions"])
    expect(normalized.removed).toEqual(["imports"])
    expect(normalized.order).toContain("netWorth")
  })

  it("moves an untouched version 4 layout to the new arrangement, and keeps a changed one", () => {
    const old = {
      version: 4,
      order:
        "metrics safeToSpend transactions cashflow monthlyTrends categories categoryMonths calendar spendingPace categoryChanges topMerchants largestPurchases habits recurring trips forecast insights customCharts totals budgetGoals imports netWorth yearReview".split(
          " ",
        ),
      hidden: ["forecast", "insights", "customCharts", "totals", "imports", "yearReview"],
      removed: [],
    }
    expect(normalizeDashboardCustomization(old)).toEqual(defaultDashboardCustomization)

    const changed = normalizeDashboardCustomization({ ...old, hidden: ["calendar"] })
    expect(changed.order).toEqual(old.order)
    expect(changed.hidden).toEqual(["calendar"])
  })

  it("moves and drag-reorders modules without losing state", () => {
    const moved = moveDashboardModule(defaultDashboardCustomization, "budgetGoals", -1)
    expect(moved.order.slice(0, 3)).toEqual(["metrics", "budgetGoals", "safeToSpend"])

    const reordered = reorderDashboardModules(moved, "netWorth", "metrics")
    expect(reordered.order[0]).toBe("netWorth")
    expect(reordered.order).toHaveLength(defaultDashboardCustomization.order.length)
  })

  it("hides, shows, removes, and restores modules", () => {
    const hidden = setDashboardModuleVisibility(defaultDashboardCustomization, "netWorth", false)
    expect(hidden.hidden).toContain("netWorth")
    expect(setDashboardModuleVisibility(hidden, "netWorth", true).hidden).not.toContain("netWorth")

    const removed = removeDashboardModule(hidden, "netWorth")
    expect(removed.order).not.toContain("netWorth")
    expect(removed.removed).toContain("netWorth")

    const restored = addDashboardModule(removed, "netWorth")
    expect(restored.order.at(-1)).toBe("netWorth")
    expect(restored.removed).not.toContain("netWorth")
    expect(restored.hidden).not.toContain("netWorth")
  })

  it("moves an untouched earlier layout to the new default but keeps a customized one", () => {
    const earlier = {
      version: 2,
      order: [
        "metrics",
        "customCharts",
        "categories",
        "totals",
        "monthlyTrends",
        "transactions",
        "budgetGoals",
        "imports",
        "netWorth",
        "yearReview",
      ],
      hidden: [],
      removed: [],
    }
    expect(normalizeDashboardCustomization(earlier)).toEqual(defaultDashboardCustomization)
    const customized = normalizeDashboardCustomization({ ...earlier, hidden: ["imports"] })
    expect(customized.hidden).toEqual(["imports"])
    // The cash flow diagram is new, so it slots in under the headline numbers.
    expect(customized.order.slice(0, 3)).toEqual(["metrics", "safeToSpend", "cashflow"])
  })
})
