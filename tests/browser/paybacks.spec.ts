import { expect, test } from "@playwright/test"

const CSV = [
  "date,description,amount,category,account,transaction type",
  "2026-03-01,Harbor Dinner,90.00,Dining Out,Checking,debit",
  "2026-03-04,Venmo from Sam,30.00,P2P payments,Checking,credit",
  "2026-03-05,Zelle from Ana,30.00,P2P payments,Checking,credit",
].join("\n")

test("paybacks leave only your share as spending", async ({ page }) => {
  await page.goto("/imports")
  await page.getByLabel("CSV or JSON files").setInputFiles({
    name: "dinner.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CSV),
  })
  await page.getByRole("button", { name: "Confirm import" }).click()

  await page.goto("/transactions")
  await page.getByRole("link", { name: "Harbor Dinner" }).first().click()
  await page.getByRole("button", { name: "Find paybacks" }).click()
  await page.getByRole("button", { name: "Link Venmo from Sam on 2026-03-04" }).click()
  await expect(page.getByText("Your share $60.00 of $90.00")).toBeVisible()
  await page.getByRole("button", { name: "Link Zelle from Ana on 2026-03-05" }).click()
  await expect(page.getByText("Your share $30.00 of $90.00")).toBeVisible()

  await page.getByRole("button", { name: "Unlink Venmo from Sam on 2026-03-04" }).click()
  await expect(page.getByText("Your share $60.00 of $90.00")).toBeVisible()

  // The same link from the list, by selecting both.
  await page.goto("/transactions")
  await page
    .getByRole("checkbox", { name: /Harbor Dinner/ })
    .first()
    .check()
  await page
    .getByRole("checkbox", { name: /Venmo from Sam/ })
    .first()
    .check()
  await page.getByRole("button", { name: "Link as paybacks" }).click()
  await expect(page.getByText("your share -$30.00").first()).toBeVisible()
  // The page totals must agree with the row: nothing paid back is spending or income.
  const figure = (label: string) => page.getByText(label, { exact: true }).locator("xpath=..")
  await expect(figure("Total spent")).toContainText("$30.00")
  await expect(figure("Income")).toContainText("$0.00")
})
