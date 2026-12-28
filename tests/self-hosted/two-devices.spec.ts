import { type BrowserContext, expect, type Page, test } from "@playwright/test"

import { buildApp, SelfHostedHarness } from "./harness"

// One server for the whole file; the steps build on each other.
test.describe.configure({ mode: "serial" })

const PORT = 4391
let harness: SelfHostedHarness
let editorContext: BrowserContext
let viewerContext: BrowserContext
let editor: Page
let viewer: Page

async function addTransaction(page: Page, description: string, amount: string) {
  await page.goto(`${harness.origin}/transactions`)
  await page.getByRole("button", { name: "Add transaction", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Add transaction" })
  await dialog.getByLabel("Date").fill("2026-03-10")
  await dialog.getByLabel("Description").fill(description)
  await dialog.getByLabel("Amount").fill(amount)
  await dialog.getByRole("button", { name: "Add transaction", exact: true }).click()
  await expect(page.getByRole("rowheader", { name: description })).toBeVisible()
}

async function allSent(page: Page) {
  await page.goto(`${harness.origin}/settings?section=server`)
  await expect(page.getByTestId("self-hosted-pending")).toHaveText(
    "Every change is on the server.",
    {
      timeout: 15_000,
    },
  )
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  buildApp()
  harness = new SelfHostedHarness(PORT)
  await harness.start()
  editorContext = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  viewerContext = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
  })
  editor = await editorContext.newPage()
  viewer = await viewerContext.newPage()
})

test.afterAll(async () => {
  await editorContext?.close()
  await viewerContext?.close()
  await harness?.stop()
})

test("the editor is designated with a claim code", async () => {
  await editor.goto(`${harness.origin}/settings?section=server`)
  await expect(editor.getByTestId("self-hosted-role")).toHaveText("This device only views.")
  await editor.getByLabel("Claim code").fill("WRONG-CODE-0000")
  await editor.getByRole("button", { name: "Make this device the editor" }).click()
  await expect(editor.getByText("That claim code is not right.")).toBeVisible()

  await editor.getByLabel("Claim code").fill(harness.claimCode())
  await editor.getByRole("button", { name: "Make this device the editor" }).click()
  await expect(editor.getByTestId("self-hosted-role")).toHaveText("This device edits.")
})

test("edits reach the viewer, which cannot edit", async () => {
  await addTransaction(editor, "Synthetic groceries", "-42.00")
  await allSent(editor)

  await viewer.goto(`${harness.origin}/transactions`)
  await expect(viewer.getByTestId("self-hosted-banner")).toContainText("View only")
  await expect(viewer.getByRole("rowheader", { name: "Synthetic groceries" })).toBeVisible()
  await expect(viewer.getByRole("button", { name: "Add transaction", exact: true })).toHaveCount(0)

  await viewer.goto(`${harness.origin}/imports`)
  await expect(viewer.getByText("Imports happen on the device that edits")).toBeVisible()

  // A live update, without reloading the viewer.
  await viewer.goto(`${harness.origin}/transactions`)
  await addTransaction(editor, "Synthetic rent", "-1200.00")
  await expect(viewer.getByRole("rowheader", { name: "Synthetic rent" })).toBeVisible({
    timeout: 15_000,
  })
})

test("the server refuses writes from the viewer", async () => {
  const result = await viewer.evaluate(async () => {
    const version = (await (await fetch("/version.json")).json()) as { id: string }
    const response = await fetch("/api/batch", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-BudgetLens": "1",
        "X-BudgetLens-Build": version.id,
        "X-BudgetLens-Device": "forged-viewer-device",
      },
      body: JSON.stringify({ id: "forged", epoch: "x", baseRevision: 0, ops: [] }),
    })
    return { status: response.status, body: (await response.json()) as { error: string } }
  })
  expect(result).toEqual({ status: 403, body: expect.objectContaining({ error: "not-writer" }) })

  // The local copy refuses too, and nothing changes.
  const refused = await viewer.evaluate(() => {
    localStorage.setItem("budgetlens.transaction-rules.v1", '["forged"]')
    return localStorage.getItem("budgetlens.transaction-rules.v1")
  })
  expect(refused).toBeNull()
})

test("a restored server stops the editor until the user chooses", async () => {
  // Snapshot now, add a change, then put the snapshot back.
  const snapshot = harness.cli("snapshot")
  await addTransaction(editor, "Synthetic utilities", "-80.00")
  await allSent(editor)
  await harness.stopServer()
  harness.cli("restore", snapshot)
  await harness.startServer()

  // The viewer starts over from the restored copy.
  await viewer.goto(`${harness.origin}/transactions`)
  await expect(viewer.getByRole("rowheader", { name: "Synthetic rent" })).toBeVisible()
  await expect(viewer.getByRole("rowheader", { name: "Synthetic utilities" })).toHaveCount(0)

  // The editor keeps its copy and stops; it does not overwrite the restore.
  await editor.goto(`${harness.origin}/settings?section=server`)
  await expect(editor.getByTestId("self-hosted-blocked")).toContainText("replaced")
  await editor.getByLabel("Type REPLACE to confirm").fill("REPLACE")
  await editor.getByRole("button", { name: "Replace the server copy" }).click()
  await expect(editor.getByTestId("self-hosted-blocked")).toHaveCount(0)

  await viewer.goto(`${harness.origin}/transactions`)
  await expect(viewer.getByRole("rowheader", { name: "Synthetic utilities" })).toBeVisible({
    timeout: 15_000,
  })
})

test("resetting the viewer leaves the server alone; wiping is the editor's", async () => {
  await viewer.goto(`${harness.origin}/settings?section=server`)
  await expect(viewer.getByRole("button", { name: "Wipe the server copy" })).toHaveCount(0)
  await viewer.getByLabel("Type RESET to confirm").fill("RESET")
  await viewer.getByRole("button", { name: "Reset this device" }).click()
  await expect(viewer.getByText("This device was reset")).toBeVisible()
  await viewer.goto(`${harness.origin}/transactions`)
  await expect(viewer.getByRole("rowheader", { name: "Synthetic utilities" })).toBeVisible()

  await editor.goto(`${harness.origin}/settings?section=server`)
  await editor.getByLabel("Type WIPE to confirm").fill("WIPE")
  await editor.getByRole("button", { name: "Wipe the server copy" }).click()
  await expect(editor.getByText("The server copy was wiped")).toBeVisible()
  await editor.goto(`${harness.origin}/transactions`)
  await expect(editor.getByText("Showing 0 of 0 matching transactions.")).toBeVisible()
  await viewer.goto(`${harness.origin}/transactions`)
  await expect(viewer.getByText("Showing 0 of 0 matching transactions.")).toBeVisible({
    timeout: 15_000,
  })
})
