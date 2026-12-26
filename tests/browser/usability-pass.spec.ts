import path from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Page } from "@playwright/test"

const directory = path.dirname(fileURLToPath(import.meta.url))
const fixture = path.resolve(directory, "../fixtures/current-transactions.csv")

async function importFixture(page: Page) {
  await page.goto("/imports")
  await page.getByLabel("CSV or JSON files").setInputFiles(fixture)
  await page.getByRole("button", { name: "Confirm import" }).click()
  await expect(page.getByText(/Imported 2 .*rows?\./)).toBeVisible()
  await page.goto("/transactions")
  await expect(page.getByRole("rowheader")).toHaveCount(2)
}

test("search drops hidden rows from the selection and bulk delete can be undone", async ({
  page,
}) => {
  await importFixture(page)
  await page.getByLabel("Select all on page").check()
  await expect(page.getByText("2 of 2 selected")).toBeVisible()

  await page.getByRole("searchbox").first().fill("Market")
  await expect(page.getByText("1 of 1 selected")).toBeVisible()
  await page.getByRole("searchbox").first().fill("")
  await expect(page.getByText("1 of 2 selected")).toBeVisible()

  await page.getByLabel("Select all on page").check()
  await page.getByRole("button", { name: "Delete selected" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
  await expect(page.getByRole("rowheader")).toHaveCount(0)

  await page.getByRole("button", { name: "Undo" }).click()
  await expect(page.getByRole("rowheader")).toHaveCount(2)
})

test("transactions does not scroll sideways at tablet width", async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1112 })
  await importFixture(page)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
  await expect(page.getByRole("button", { name: "Add transaction" })).toBeInViewport()
})
