// Documents the backup contract for receipt photos: a backup is a complete copy,
// so attached images travel with it, and only the images that are referenced.

import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import { addReceiptForTransaction, listTransactionReceipts } from "@/features/receipts/receipts"
import { syntheticPngBytes } from "@/features/receipts/synthetic-image"
import { createBackup } from "@/features/settings/backup"

const IMAGE_MARKER = "RECEIPT-IMAGE-MARKER-7f3a9c1e"

function markedImageFile(): File {
  const png = syntheticPngBytes()
  const marker = new TextEncoder().encode(IMAGE_MARKER)
  const combined = new Uint8Array(png.length + marker.length)
  combined.set(png, 0)
  combined.set(marker, png.length)
  return new File([combined.buffer], "receipt.png", { type: "image/png" })
}

describe("receipts in backups", () => {
  it("carries attached images so a restore brings them back", async () => {
    const db = new BudgetLensDatabase(`budgetlens-receipts-backup-${crypto.randomUUID()}`)
    try {
      const target = createRepositories(db)
      const transaction = await target.transactions.add({
        date: "2026-08-15",
        description: "Synthetic Market",
        amountMinor: -2500,
        category: "Groceries",
        transactionType: "Debit",
        accountName: "Sample Checking",
        accountType: "Checking",
        provider: "Sample Bank",
        labels: [],
        notes: null,
      })
      const ref = await addReceiptForTransaction(transaction.id, markedImageFile())
      expect(listTransactionReceipts(transaction.id)).toHaveLength(1)

      const backup = await createBackup(target, "2026-08-15T12:00:00.000Z")

      expect("receipts" in backup && backup.receipts.map((image) => image.hash)).toEqual([ref.hash])
    } finally {
      await db.delete()
    }
  })
})
