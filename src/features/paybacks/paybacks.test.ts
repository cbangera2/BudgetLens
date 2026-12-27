import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import type { TransactionDraft } from "@/domain/models"
import { calculateMetrics } from "@/features/dashboard/calculations"
import { topMerchants } from "@/features/dashboard/category-focus"
import { groupContributionMinor } from "@/features/groups/calculations"
import { createBackup, previewBackup, restoreBackup } from "@/features/settings/backup"
import { summarizeTransactions } from "@/features/transactions/summary"

import {
  linkPaybacks,
  paybackSelection,
  suggestPaybacks,
  suggestPurchases,
  unlinkPayback,
} from "./paybacks"

const draft = (date: string, description: string, dollars: number): TransactionDraft => ({
  date,
  description,
  amountMinor: Math.round(Math.abs(dollars) * 100),
  category: dollars < 0 ? "Dining" : "P2P payments",
  transactionType: dollars < 0 ? "debit" : "credit",
  accountName: "Checking",
  accountType: null,
  provider: null,
  labels: [],
  notes: null,
})

async function setup() {
  const db = new BudgetLensDatabase(`paybacks-${crypto.randomUUID()}`)
  const repositories = createRepositories(db)
  const dinner = await repositories.transactions.add(draft("2026-03-01", "Dinner", -90))
  const sam = await repositories.transactions.add(draft("2026-03-04", "Venmo from Sam", 30))
  const ana = await repositories.transactions.add(draft("2026-04-02", "Zelle from Ana", 30))
  const pay = await repositories.transactions.add(draft("2026-03-03", "Payroll", 2000))
  const totals = async () => {
    const { incomeMinor, expenseMinor } = calculateMetrics(await repositories.transactions.list())
    return [incomeMinor / 100, expenseMinor / 100]
  }
  return { db, repositories, dinner, sam, ana, pay, totals }
}

describe("paybacks", () => {
  it("counts only your share, across months, and undoes cleanly", async () => {
    const { repositories, dinner, sam, ana, totals } = await setup()
    await expect(totals()).resolves.toEqual([2060, 90])

    await linkPaybacks(repositories, dinner.id, [sam.id, ana.id])
    await expect(totals()).resolves.toEqual([2000, 30])
    // The payback dated in April still lowers March's purchase.
    const march = await repositories.transactions.list({ endDate: "2026-03-31" })
    expect(calculateMetrics(march).expenseMinor).toBe(3000)

    await unlinkPayback(repositories, sam.id)
    await expect(totals()).resolves.toEqual([2030, 60])
  })

  it("agrees across the list, merchant and group totals", async () => {
    const { repositories, dinner, sam } = await setup()
    await linkPaybacks(repositories, dinner.id, [sam.id])
    const rows = await repositories.transactions.list()
    expect(summarizeTransactions(rows).spentMinor).toBe(6000)
    expect(topMerchants(rows, "spent")[0]!.amountMinor).toBe(6000)
    const linked = rows.filter((row) => row.id === dinner.id || row.id === sam.id)
    expect(linked.reduce((sum, row) => sum + groupContributionMinor(row), 0)).toBe(-6000)
  })

  it("keeps the link in backups while the purchase is left out", async () => {
    const { repositories, dinner, sam } = await setup()
    await linkPaybacks(repositories, dinner.id, [sam.id])
    await repositories.transactions.update(dinner.id, { excluded: true })
    const backup = await createBackup(repositories)
    expect(backup.transactions.find((row) => row.id === sam.id)?.paybackForId).toBe(dinner.id)
  })

  it("counts the money as income again when its purchase is deleted, and relinks on undo", async () => {
    const { repositories, dinner, sam, totals } = await setup()
    await linkPaybacks(repositories, dinner.id, [sam.id])
    const removed = (await repositories.transactions.list()).find((row) => row.id === dinner.id)
    await repositories.transactions.remove(dinner.id)
    await expect(totals()).resolves.toEqual([2060, 0])
    await repositories.transactions.restore([removed!])
    await expect(totals()).resolves.toEqual([2030, 60])
  })

  it("survives a backup and restore without saving the derived total", async () => {
    const { db, repositories, dinner, sam, totals } = await setup()
    await linkPaybacks(repositories, dinner.id, [sam.id])
    const backup = JSON.parse(JSON.stringify(await createBackup(repositories))) as unknown
    expect(JSON.stringify(backup)).not.toContain("paidBackMinor")
    expect(previewBackup(backup).counts.transactions).toBe(4)
    await restoreBackup(db, backup)
    await expect(totals()).resolves.toEqual([2030, 60])
  })

  it("suggests even shares first, in both directions", async () => {
    const { repositories, dinner, sam, pay } = await setup()
    const rows = await repositories.transactions.list()
    expect(suggestPaybacks(dinner, rows).map((row) => row.description)).toEqual([
      "Venmo from Sam",
      "Zelle from Ana",
    ])
    expect(suggestPurchases(sam, rows).map((row) => row.id)).toEqual([dinner.id])
    expect(suggestPurchases(pay, rows)).toEqual([])
  })

  it("reads a selection only as one purchase and money back", async () => {
    const { dinner, sam, ana } = await setup()
    expect(paybackSelection([dinner, sam, ana])).toEqual({
      purchaseId: dinner.id,
      paybackIds: [sam.id, ana.id],
    })
    expect(paybackSelection([sam, ana])).toBeNull()
    expect(paybackSelection([dinner])).toBeNull()
  })
})
