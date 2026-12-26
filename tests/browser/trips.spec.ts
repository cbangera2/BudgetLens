import { expect, test } from "@playwright/test"

const csv = [
  "Date,Description,Amount,Category,Transaction Type",
  "2030-01-15,Example Airlines,-300.00,Travel & vacation,debit",
  "2030-03-11,Harbor Cafe,-20.00,Food & dining,debit",
  "2030-03-12,Tram Ticket,-5.00,Transit & rideshare,debit",
  "2030-03-12,City Power,-90.00,Bills & utilities,debit",
].join("\n")

const trips = {
  format: "budgetlens-trips",
  version: 1,
  trips: [
    {
      id: "sample-trip",
      name: "Sample getaway",
      start: "2030-03-10",
      end: "2030-03-14",
      destinations: ["Lisbon"],
      notes: "",
      status: "taken",
    },
  ],
}

test("imports trips and lets the user correct the suggested transactions", async ({ page }) => {
  await page.goto("/imports")
  await page.getByLabel("CSV or JSON files").setInputFiles({
    name: "trip-spending.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  })
  await page.getByRole("button", { name: "Confirm import" }).click()
  await expect(page.getByText("Imported 4 transactions rows.")).toBeVisible()

  await page.goto("/trips")
  await page.getByLabel("Trips file").setInputFiles({
    name: "trips.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(trips)),
  })
  await expect(page.getByRole("status")).toContainText("Imported 1 new trip")

  await page.getByRole("link", { name: /Sample getaway/ }).click()
  const totals = page.getByRole("region", { name: "Trip totals" })
  await expect(totals).toContainText("$325.00")
  const list = page.getByRole("list", { name: "Trip transactions" })
  await expect(list).not.toContainText("City Power")

  await page.getByRole("button", { name: "Remove Harbor Cafe from trip" }).press("Enter")
  await expect(totals).toContainText("$305.00")
  await page.reload()
  await expect(totals).toContainText("$305.00")
  await page.getByRole("button", { name: "Add Harbor Cafe to trip" }).press("Enter")
  await expect(totals).toContainText("$325.00")

  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(page.viewportSize()!.width)

  await page.getByRole("button", { name: "Hide amounts" }).click()
  await expect(totals).not.toContainText("$325.00")
})
