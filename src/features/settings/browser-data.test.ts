import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import { createThread, listThreads } from "@/features/assistant/thread-store"
import { sha256HexBytes } from "@/features/receipts/hash"
import { loadReceiptBlob, saveReceiptBlob } from "@/features/receipts/storage"

import { createBackup, restoreBackup } from "./backup"
import { wipeBrowserData } from "./browser-data"

const SIDECAR = "budgetlens.receipts.sidecar.v1"
const RULES = "budgetlens.transaction-rules.v1"
const FLAGS = "budgetlens.transfers.v1"

async function seedReceipt(): Promise<string> {
  const bytes = new TextEncoder().encode("synthetic-receipt")
  const hash = await sha256HexBytes(bytes)
  await saveReceiptBlob(hash, new Blob([bytes], { type: "image/jpeg" }))
  localStorage.setItem(
    SIDECAR,
    JSON.stringify({
      "transaction-1": [
        {
          hash,
          mimeType: "image/jpeg",
          sizeBytes: bytes.length,
          width: 1,
          height: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    }),
  )
  return hash
}

describe("browser data outside the finance tables", () => {
  let db: BudgetLensDatabase

  beforeEach(() => {
    db = new BudgetLensDatabase(`budgetlens-browser-data-${crypto.randomUUID()}`)
  })

  afterEach(async () => {
    await db.delete()
  })

  it("round-trips settings and receipt images through a backup", async () => {
    const hash = await seedReceipt()
    localStorage.setItem(RULES, "synthetic-rules")
    const backup = JSON.parse(JSON.stringify(await createBackup(createRepositories(db))))

    await wipeBrowserData()
    localStorage.setItem(FLAGS, "added-after-backup")
    await restoreBackup(db, backup)

    expect(localStorage.getItem(RULES)).toBe("synthetic-rules")
    expect(localStorage.getItem(FLAGS)).toBeNull()
    expect(await loadReceiptBlob(hash)).not.toBeNull()
  })

  it("wipes settings, receipts and assistant chats", async () => {
    const hash = await seedReceipt()
    localStorage.setItem(RULES, "synthetic-rules")
    localStorage.setItem("budgetlens.assistant.v1", "{}")
    localStorage.setItem("budgetlens-theme", "dark")
    await createThread({ title: "Synthetic chat", provider: "ollama", model: "sample" })

    await wipeBrowserData()

    expect(localStorage.getItem(RULES)).toBeNull()
    expect(localStorage.getItem(SIDECAR)).toBeNull()
    expect(localStorage.getItem("budgetlens.assistant.v1")).toBeNull()
    expect(localStorage.getItem("budgetlens-theme")).toBe("dark")
    expect(await loadReceiptBlob(hash)).toBeNull()
    expect(await listThreads()).toEqual([])
  })
})
