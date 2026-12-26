import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import { bringDemoUpToDate, shiftDate } from "@/features/demo/demo-dates"
import { suggestCsvMapping } from "@/features/imports/csv-mapping"
import { ImportService } from "@/features/imports/import-service"
import { parseImportText, parseImportTextWithMapping } from "@/features/imports/parser"
import { looksLikeImage } from "@/features/receipts/image-signature"
import { previewBackup } from "@/features/settings/backup"
import { splitTransaction } from "@/features/splits/split-operations"

const csv = (...rows: string[]) => ["Date,Description,Amount,Category", ...rows].join("\n")
const ORIGINAL = csv(
  "2026-03-01,Warehouse,-100.00,Shopping",
  "2026-03-02,Coffee,-5.00,Dining",
  "2026-03-02,Coffee,-5.00,Dining",
)

describe("bug hunt regressions", () => {
  let db: BudgetLensDatabase
  let service: ImportService

  beforeEach(() => {
    db = new BudgetLensDatabase(`budgetlens-bugs-${crypto.randomUUID()}`)
    service = new ImportService(db)
  })

  afterEach(async () => {
    await db.delete()
  })

  async function importOriginal() {
    const preview = await service.preview(ORIGINAL, "first.csv")
    const receipt = await service.commit(preview)
    const rows = await db.transactions.toArray()
    return {
      receipt,
      warehouse: rows.find((row) => row.description === "Warehouse")!,
      coffee: rows.find((row) => row.description === "Coffee")!,
    }
  }

  it("does not add a split or edited original again on re-import", async () => {
    const repositories = createRepositories(db)
    const { warehouse, coffee } = await importOriginal()
    await splitTransaction(repositories, warehouse.id, [
      { category: "Shopping", amountMinor: -6_000 },
      { category: "Home", amountMinor: -4_000 },
    ])
    await repositories.transactions.update(coffee.id, { category: "Treats" })

    const overlapping = `${ORIGINAL}\n2026-03-03,Books,-12.00,Shopping`
    const preview = await service.preview(overlapping, "second.csv")

    expect(preview.duplicateCount).toBe(3)
    expect(preview.importableCount).toBe(1)
    const many = await service.previewMany([{ sourceName: "second.csv", content: overlapping }])
    expect(many.importableCount).toBe(1)
  })

  it("does not add a charge again because it was filed differently", async () => {
    const header = "Date,Description,Amount,Category"
    const fare = "2026-04-01,Metro,-3.00"
    await service.commit(
      await service.preview(`${header}\n${fare},Work\n${fare},Transport`, "mine.csv"),
    )

    // A fresh export names one category for both, and has a third ride.
    const fresh = `${header}\n${fare},Transport\n${fare},Transport\n${fare},Transport`
    const preview = await service.preview(fresh, "fresh.csv")
    expect(preview).toMatchObject({ duplicateCount: 2, importableCount: 1 })
    await service.commit(preview)
    expect(await db.transactions.count()).toBe(3)
  })

  it("removes split parts together with their import", async () => {
    const repositories = createRepositories(db)
    const { receipt, warehouse } = await importOriginal()
    await splitTransaction(repositories, warehouse.id, [
      { category: "Shopping", amountMinor: -6_000 },
      { category: "Home", amountMinor: -4_000 },
    ])

    const removed = await service.deleteBatch(receipt.batch.id)

    expect(removed.deletedTransactionCount).toBe(5)
    expect(await db.transactions.count()).toBe(0)
  })

  it("clears a group's budget, dates and description", async () => {
    const repositories = createRepositories(db)
    const group = await repositories.transactionGroups.put({
      name: "Trip",
      description: "Coast",
      budgetMinor: 50_000,
      startDate: "2026-03-01",
      endDate: "2026-03-05",
    })

    const cleared = await repositories.transactionGroups.put({
      id: group.id,
      name: "Trip",
      description: null,
      budgetMinor: null,
      startDate: null,
      endDate: null,
    })

    expect(cleared).toMatchObject({
      description: null,
      budgetMinor: null,
      startDate: null,
      endDate: null,
    })
  })

  it("reads separate debit and credit columns with the right signs", async () => {
    const content = [
      "Posting Date,Details,Debit Amount,Credit Amount",
      "2026-03-01,Groceries,25.00,",
      "2026-03-02,Paycheck,,900.00",
    ].join("\n")
    const mapping = suggestCsvMapping(["Posting Date", "Details", "Debit Amount", "Credit Amount"])

    const parsed = await parseImportTextWithMapping(content, "bank.csv", mapping)

    expect(parsed.issues).toEqual([])
    expect(parsed.transactions.map((row) => row.amountMinor)).toEqual([-2_500, 90_000])
  })

  it("treats a lone unsigned withdrawal column as money out", async () => {
    const parsed = await parseImportTextWithMapping(
      "Date,Memo,Money Out\n2026-03-01,Rent,800.00",
      "bank.csv",
      {
        date: "Date",
        amount: "Money Out",
        description: "Memo",
        category: null,
        account: null,
        type: null,
      },
    )

    expect(parsed.transactions[0]?.amountMinor).toBe(-80_000)
  })

  it("accepts a sign before the currency symbol and two-digit years", async () => {
    const parsed = await parseImportText(csv("12/4/26,Snack,-$12.34,Dining"), "bank.csv")

    expect(parsed.issues).toEqual([])
    expect(parsed.transactions[0]).toMatchObject({ date: "2026-12-04", amountMinor: -1_234 })
  })

  it("skips a ragged footer row instead of rejecting the file", async () => {
    const parsed = await parseImportText(csv("2026-03-01,Snack,-1.00,Dining", "Total"), "bank.csv")

    expect(parsed.transactions).toHaveLength(1)
    expect(parsed.issues).toHaveLength(1)
  })

  it("explains empty and header-only files", async () => {
    await expect(service.preview("", "empty.csv")).rejects.toThrow("The file is empty.")
    await expect(service.preview(csv(), "header.csv")).rejects.toThrow("no data rows")
    await expect(service.preview('{"transactions":[]}', "none.json")).rejects.toThrow("no rows")
  })

  it("rejects a backup whose date is not a calendar day", () => {
    const row = {
      id: "row",
      date: "not-a-date",
      description: "Snack",
      amountMinor: -100,
      category: null,
      transactionType: null,
      accountName: null,
      accountType: null,
      provider: null,
      labels: [],
      notes: null,
      groupId: null,
      shared: false,
      shareCount: 2,
      importBatchId: "manual",
      fingerprint: "row",
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
    }
    expect(() =>
      previewBackup({
        format: "budgetlens-backup",
        version: 3,
        exportedAt: "2026-03-01T00:00:00.000Z",
        transactions: [row],
        wealth: [],
        imports: [],
        budgets: [],
      }),
    ).toThrow(/calendar/)
  })

  it("moves the sample data up to the current month without passing today", async () => {
    expect(shiftDate("2026-01-31", 1, "2026-12-26")).toBe("2026-02-28")
    expect(shiftDate("2026-08-30", 4, "2026-12-26")).toBe("2026-12-26")
    const preview = await service.preview(csv("2026-08-05,Snack,-1.00,Dining"), "demo.csv")

    const moved = bringDemoUpToDate(preview, "2026-12-26")

    expect(moved.preview.transactions[0]?.date).toBe("2026-12-05")
  })

  it("tells an image from a text file with an image name", async () => {
    await expect(looksLikeImage(new Blob(["plain text"], { type: "image/png" }))).resolves.toBe(
      false,
    )
    await expect(looksLikeImage(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0])]))).resolves.toBe(
      true,
    )
  })
})
