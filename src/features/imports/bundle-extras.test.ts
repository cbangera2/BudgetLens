import "fake-indexeddb/auto"
import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import { CATEGORY_STYLES_KEY, readCategoryStyles } from "@/features/categories/store"
import { createBackup, restoreBackup } from "@/features/settings/backup"
import { wipeBrowserData } from "@/features/settings/browser-data"
import { isPrivacyOn, maskMoney, PRIVACY_KEY } from "@/lib/money"

import { ImportService } from "./import-service"

const bundle = JSON.stringify({
  format: "budgetlens",
  version: 1,
  transactions: [
    {
      date: "2026-02-01",
      description: "Example Airline",
      amount: -120,
      category: "Travel",
      labels: ["conference"],
      excluded: true,
      reimbursementId: "trip-1",
    },
    {
      date: "2026-02-20",
      description: "Example Employer",
      amount: 120,
      category: "Income",
      excluded: true,
      reimbursementId: "trip-1",
    },
    { date: "2026-02-21", description: "Example Market", amount: -9, category: "Groceries" },
  ],
  netWorthHistory: [],
  investmentHistory: [],
  netWorthBreakdown: [],
  wealthAccounts: [],
  categoryStyles: { Travel: { color: "rose", icon: "plane" } },
})

describe("bundle and backup round trips", () => {
  let db: BudgetLensDatabase

  beforeEach(() => {
    localStorage.clear()
    db = new BudgetLensDatabase(`bundle-${crypto.randomUUID()}`)
  })
  afterEach(() => db.delete())

  it("imports flags, links, labels, and category styles, and restores them", async () => {
    const service = new ImportService(db)
    await service.commit(await service.preview(bundle, "example.json"))
    const repositories = createRepositories(db)
    const rows = await repositories.transactions.list()
    const linked = rows.filter((row) => row.reimbursementId === "trip-1")
    expect(linked).toHaveLength(2)
    expect(linked.every((row) => row.excluded)).toBe(true)
    expect(rows.find((row) => row.description === "Example Airline")?.labels).toEqual([
      "conference",
    ])
    expect(rows.find((row) => row.description === "Example Market")?.excluded).toBeUndefined()
    expect(readCategoryStyles()).toEqual({ Travel: { color: "rose", icon: "plane" } })

    const backup: unknown = JSON.parse(JSON.stringify(await createBackup(repositories)))
    await repositories.transactions.clear()
    localStorage.removeItem(CATEGORY_STYLES_KEY)
    await restoreBackup(db, backup)
    expect(
      (await repositories.transactions.list()).filter((row) => row.excluded && row.reimbursementId),
    ).toHaveLength(2)
    expect(readCategoryStyles()).toEqual({ Travel: { color: "rose", icon: "plane" } })
  })

  it("forgets the new preferences on delete everything", async () => {
    localStorage.setItem(CATEGORY_STYLES_KEY, "{}")
    localStorage.setItem(PRIVACY_KEY, "on")
    localStorage.setItem("budgetlens.color-theme.v1", "classic")
    localStorage.setItem("budgetlens.cashflow.view.v1", "{}")
    expect(maskMoney("$1.00")).not.toContain("1")
    await wipeBrowserData()
    expect(isPrivacyOn()).toBe(false)
    expect(localStorage.getItem(CATEGORY_STYLES_KEY)).toBeNull()
    expect(localStorage.getItem("budgetlens.color-theme.v1")).toBeNull()
    expect(localStorage.getItem("budgetlens.cashflow.view.v1")).toBeNull()
  })
})
