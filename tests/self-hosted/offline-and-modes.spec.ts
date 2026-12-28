import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test"

import { SelfHostedHarness } from "./harness"

async function addTransaction(page: Page, origin: string, description: string) {
  await page.goto(`${origin}/transactions`)
  await page.getByRole("button", { name: "Add transaction", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Add transaction" })
  await dialog.getByLabel("Date").fill("2026-04-02")
  await dialog.getByLabel("Description").fill(description)
  await dialog.getByLabel("Amount").fill("-12.00")
  await dialog.getByRole("button", { name: "Add transaction", exact: true }).click()
  await expect(page.getByRole("rowheader", { name: description })).toBeVisible()
}

async function claim(page: Page, harness: SelfHostedHarness) {
  await page.goto(`${harness.origin}/settings?section=server`)
  await page.getByLabel("Claim code").fill(harness.claimCode())
  await page.getByRole("button", { name: "Make this device the editor" }).click()
  await expect(page.getByTestId("self-hosted-role")).toHaveText("This device edits.")
}

async function allSent(page: Page, origin: string) {
  await page.goto(`${origin}/settings?section=server`)
  await expect(page.getByTestId("self-hosted-pending")).toHaveText(
    "Every change is on the server.",
    {
      timeout: 15_000,
    },
  )
}

function freshContext(browser: Browser, phone = false): Promise<BrowserContext> {
  return browser.newContext({
    storageState: { cookies: [], origins: [] },
    ...(phone ? { viewport: { width: 390, height: 844 } } : {}),
  })
}

test.describe("a viewer while the server sleeps", () => {
  test.describe.configure({ mode: "serial" })
  let harness: SelfHostedHarness
  let contexts: BrowserContext[] = []

  test.beforeAll(async () => {
    harness = new SelfHostedHarness(4393)
    await harness.start()
  })

  test.afterAll(async () => {
    await Promise.all(contexts.map((context) => context.close()))
    contexts = []
    await harness.stop()
  })

  test("opens its own copy offline through the offline shell", async ({ browser }) => {
    const editorContext = await freshContext(browser)
    const viewerContext = await freshContext(browser, true)
    contexts.push(editorContext, viewerContext)
    const editor = await editorContext.newPage()
    const viewer = await viewerContext.newPage()
    await claim(editor, harness)
    await addTransaction(editor, harness.origin, "Synthetic pharmacy")
    await allSent(editor, harness.origin)

    await viewer.goto(`${harness.origin}/transactions`)
    await expect(viewer.getByRole("rowheader", { name: "Synthetic pharmacy" })).toBeVisible()
    await viewer.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, {
      timeout: 30_000,
    })

    // The Mac sleeps: nothing answers at all.
    await harness.stopProxy()
    await viewer.reload()
    await expect(viewer.getByRole("rowheader", { name: "Synthetic pharmacy" })).toBeVisible()
    await expect(viewer.getByTestId("self-hosted-banner")).toContainText(
      "The server cannot be reached",
    )
    await expect(viewer.getByTestId("self-hosted-banner")).toContainText("View only. Data as of")
    await expect(viewer.getByTestId("self-hosted-banner")).not.toContainText("not loaded yet")
    await expect(viewer.getByRole("button", { name: "Add transaction", exact: true })).toHaveCount(
      0,
    )

    // It wakes up again.
    await harness.startProxy()
    await viewer.reload()
    await expect(viewer.getByTestId("self-hosted-banner")).not.toContainText("cannot be reached")
  })

  test("a first load cut off half-way stores nothing, then completes", async ({ browser }) => {
    const context = await freshContext(browser, true)
    contexts.push(context)
    const viewer = await context.newPage()
    harness.failNextFullDownload = true
    await viewer.goto(`${harness.origin}/transactions`)
    // Nothing half-applied: either no rows yet, or (after the retry) all of them.
    await expect(viewer.getByRole("rowheader", { name: "Synthetic pharmacy" })).toBeVisible({
      timeout: 20_000,
    })
    await expect(viewer.getByTestId("self-hosted-blocked")).toHaveCount(0)
  })
})

test("turning server mode on with browser data, off and on again keeps both copies", async ({
  browser,
}) => {
  const harness = new SelfHostedHarness(4394)
  const context = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: harness.origin,
          localStorage: [
            {
              name: "budgetlens.onboarding.v1",
              value: JSON.stringify({ version: 1, choice: "empty", completedAt: "2026-01-01" }),
            },
          ],
        },
      ],
    },
  })
  try {
    const page = await context.newPage()

    // Browser mode at this origin first, as a plain static site.
    await harness.startPlainSite()
    await addTransaction(page, harness.origin, "Browser-only coffee")
    await expect(page.getByTestId("self-hosted-banner")).toHaveCount(0)

    // Server mode on: the browser's data is set aside, not mixed in.
    await harness.stopProxy()
    await harness.start()
    await page.goto(`${harness.origin}/transactions`)
    await expect(page.getByText("Showing 0 of 0 matching transactions.")).toBeVisible()
    await claim(page, harness)
    await page.getByRole("button", { name: "Upload this browser's data" }).click()
    await expect(page.getByText("Browser data uploaded")).toBeVisible({ timeout: 15_000 })
    await page.goto(`${harness.origin}/transactions`)
    await expect(page.getByRole("rowheader", { name: "Browser-only coffee" })).toBeVisible()
    await addTransaction(page, harness.origin, "Server-only rent")
    await allSent(page, harness.origin)

    // Server mode off: the browser's own copy is back, untouched.
    await harness.stopProxy()
    await harness.startPlainSite()
    await page.goto(`${harness.origin}/transactions`)
    await expect(page.getByRole("rowheader", { name: "Browser-only coffee" })).toBeVisible()
    await expect(page.getByRole("rowheader", { name: "Server-only rent" })).toHaveCount(0)
    await expect(page.getByTestId("self-hosted-banner")).toHaveCount(0)

    // And on again: the server-mode copy is back, still the editor.
    await harness.stopProxy()
    await harness.startProxy()
    await page.goto(`${harness.origin}/transactions`)
    await expect(page.getByRole("rowheader", { name: "Server-only rent" })).toBeVisible()
    await expect(page.getByRole("rowheader", { name: "Browser-only coffee" })).toBeVisible()
    await page.goto(`${harness.origin}/settings?section=server`)
    await expect(page.getByTestId("self-hosted-role")).toHaveText("This device edits.")
  } finally {
    await context.close()
    await harness.stop()
  }
})
