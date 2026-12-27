import { expect, test } from "@playwright/test"

test("a plan adds contributions for imported paychecks and removes them again", async ({
  page,
}) => {
  await page.goto("/imports")
  await page.getByLabel("CSV or JSON files").setInputFiles({
    name: "pay.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,description,amount,category,transaction type\n" +
        "2026-01-02,Acme Payroll,3000.00,Income,credit\n" +
        "2026-01-16,Acme Payroll,3000.00,Income,credit\n",
    ),
  })
  await page.getByRole("button", { name: "Confirm import" }).click()
  await expect(page.getByText(/Imported 2/)).toBeVisible()

  await page.goto("/settings?section=paycheck")
  await page.getByLabel("Paycheck description contains").fill("acme payroll")
  await page.getByLabel("You put in per paycheck ($)").fill("500")
  await page.getByLabel("Employer match (% of yours)").fill("50")
  await page.getByLabel("First paycheck to count").fill("2026-01-01")
  await page.getByRole("button", { name: "Add plan" }).click()
  await expect(page.getByText("2 paychecks · $1,000.00 from you")).toBeVisible()

  await page.goto("/transactions")
  await expect(page.getByText("Showing 8 of 8 matching transactions.")).toBeVisible()
  await page.reload()
  await expect(page.getByText("Showing 8 of 8 matching transactions.")).toBeVisible()

  await page.goto("/settings?section=paycheck")
  const remove = page.getByRole("button", { name: "Delete 401k · acme payroll" })
  await remove.click()
  // Gone from the list once the plan and its rows are.
  await expect(remove).toHaveCount(0)
  await page.goto("/transactions")
  await expect(page.getByText("Showing 2 of 2 matching transactions.")).toBeVisible()
})
