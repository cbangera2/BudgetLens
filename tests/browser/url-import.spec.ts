import { expect, test } from "@playwright/test"

test("a link to a file is previewed as soon as it opens", async ({ page }) => {
  let requests = 0
  await page.route("https://files.example.test/**", (route) => {
    requests += 1
    return route.fulfill({
      contentType: "text/csv",
      headers: { "access-control-allow-origin": "*" },
      body: "Date,Description,Amount,Category\n2026-01-05,Linked Coffee,-4.50,Dining\n",
    })
  })
  await page.goto("/imports?from=https%3A%2F%2Ffiles.example.test%2Fcoffee.csv")

  await expect(page.getByText("Preview ready. Review the counts before importing.")).toBeVisible()
  await expect(page.getByText("Downloads from files.example.test.")).toBeVisible()
  expect(requests).toBe(1)
})

test.describe("on a first visit", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("choosing to import keeps the link", async ({ page }) => {
    await page.goto("/imports?from=https%3A%2F%2Ffiles.example.test%2Fcoffee.csv")
    await page.getByRole("button", { name: "Import my files" }).click()
    await expect(page.getByText("Downloads from files.example.test.")).toBeVisible()
  })
})
