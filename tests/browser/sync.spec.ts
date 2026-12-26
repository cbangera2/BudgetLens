import { expect, test } from "@playwright/test"

test("syncs through the extension bridge into the import preview", async ({ page }) => {
  // Stands in for the extension's content script.
  await page.addInitScript(() => {
    window.addEventListener("message", (event) => {
      const request = event.data
      if (request?.channel !== "budgetlens-sync" || request.direction !== "request") return
      const bundle = {
        format: "budgetlens",
        version: 1,
        exportedAt: "2030-01-01T00:00:00.000Z",
        dateRange: { start: request.startDate, end: request.endDate },
        transactions: [
          {
            date: "2026-01-05",
            description: "Synced Cafe",
            amount: -4.5,
            category: "Dining",
            transactionType: "debit",
            accountName: "Card",
            accountType: null,
            provider: null,
            labels: [],
            notes: null,
          },
        ],
        netWorthHistory: [],
        investmentHistory: [],
        netWorthBreakdown: [],
        wealthAccounts: [],
      }
      window.postMessage(
        {
          channel: request.channel,
          direction: "response",
          id: request.id,
          ok: true,
          ...(request.type === "sync" ? { bundle } : {}),
        },
        window.location.origin,
      )
    })
  })

  await page.goto("/imports")
  await page.getByRole("button", { name: "Sync", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Import preview" })).toBeVisible()
  await expect(page.getByText("Synced Cafe").first()).toBeVisible()
})

test("sync can be turned off in advanced settings", async ({ page }) => {
  await page.goto("/settings?section=advanced")
  const toggle = page.getByLabel("Show Credit Karma sync")
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await page.goto("/imports")
  await expect(page.getByLabel("CSV or JSON files")).toBeVisible()
  await expect(page.getByRole("button", { name: "Sync", exact: true })).toHaveCount(0)
})
