import { expect, test, type Page } from "@playwright/test"

import { handleVault, type VaultStorage } from "../../src/features/cloud-sync/vault-server"

/** The real server logic over memory, shared by both browsers. */
function server() {
  const map = new Map<string, unknown>()
  const storage: VaultStorage = {
    get: async <T>(key: string) => map.get(key) as T | undefined,
    put: async (entries) => {
      for (const [key, value] of Object.entries(entries)) map.set(key, value)
    },
    delete: async (keys) => {
      for (const key of keys) map.delete(key)
    },
    list: async ({ prefix }) => new Map([...map].filter(([key]) => key.startsWith(prefix))),
  }
  return async (page: Page) => {
    await page.route("https://budgetlens-sync.cbangera2.workers.dev/**", async (route) => {
      const request = route.request()
      const cors = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "*",
        "access-control-expose-headers": "x-vault-revision",
      }
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors })
      const body = request.postDataBuffer()
      const response = await handleVault(
        new Request(request.url(), {
          method: request.method(),
          headers: await request.allHeaders(),
          body: body ? new Uint8Array(body) : null,
        }),
        storage,
        { maxVaults: 3 },
      )
      await route.fulfill({
        status: response.status,
        headers: { ...cors, ...Object.fromEntries(response.headers) },
        body: Buffer.from(await response.arrayBuffer()),
      })
    })
  }
}

test("a second device receives the first one's data with the sync code", async ({ browser }) => {
  const connect = server()
  const first = await (await browser.newContext()).newPage()
  const second = await (await browser.newContext()).newPage()
  await connect(first)
  await connect(second)

  await first.goto("/imports")
  await first.getByLabel("CSV or JSON files").setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,description,amount,category,account\n2026-03-02,Synced Coffee Shop,-4.50,Dining Out,Checking",
    ),
  })
  await first.getByRole("button", { name: "Confirm import" }).click()
  await first.goto("/settings?section=data")
  await first.getByRole("button", { name: "Turn on sync" }).click()
  await expect(first.getByText(/Last synced/)).toBeVisible()
  await first.getByRole("button", { name: "Show code" }).click()
  const code = await first.locator("p.font-mono").innerText()

  await second.goto("/settings?section=data")
  await second.getByLabel(/Enter its code/).fill(code)
  await second.getByRole("button", { name: "Connect" }).click()
  await expect(second.getByText(/Last synced/)).toBeVisible()
  // The new settings arrive with a reload, which can interrupt a navigation.
  await expect(async () => {
    await second.goto("/transactions")
    await expect(second.getByText("Synced Coffee Shop").first()).toBeVisible()
  }).toPass()
})
