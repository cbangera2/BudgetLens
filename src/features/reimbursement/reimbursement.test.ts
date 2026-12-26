import "fake-indexeddb/auto"
import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import type { TransactionDraft } from "@/domain/models"
import { calculateMetrics } from "@/features/dashboard/calculations"

import { findCounterparts, linkReimbursement, unlinkReimbursement } from "./reimbursement"

const draft = (date: string, amountMinor: number): TransactionDraft => ({
  date,
  description: `Example ${date}`,
  amountMinor,
  category: "Travel",
  transactionType: null,
  accountName: null,
  accountType: null,
  provider: null,
  labels: [],
  notes: null,
})

describe("work reimbursements", () => {
  let db: BudgetLensDatabase
  let store: ReturnType<typeof createRepositories>

  beforeEach(() => {
    db = new BudgetLensDatabase(`reimbursement-${crypto.randomUUID()}`)
    store = createRepositories(db)
  })
  afterEach(() => db.delete())

  it("suggests only the exact opposite amount within 120 days, closest first", async () => {
    const expense = await store.transactions.add(draft("2026-01-10", -5_000))
    const near = await store.transactions.add(draft("2026-02-01", 5_000))
    const edge = await store.transactions.add(draft("2026-05-10", 5_000))
    await store.transactions.add(draft("2026-05-11", 5_000))
    await store.transactions.add(draft("2026-01-11", 5_001))
    await store.transactions.add(draft("2026-01-11", -5_000))
    const found = findCounterparts(expense, await store.transactions.list())
    expect(found.map((row) => row.id)).toEqual([near.id, edge.id])
  })

  it("excludes both sides while linked and releases both on unlink", async () => {
    const expense = await store.transactions.add(draft("2026-01-10", -5_000))
    const deposit = await store.transactions.add(draft("2026-01-20", 5_000))
    await linkReimbursement(store, expense.id, deposit.id)

    let rows = await store.transactions.list()
    expect(rows.every((row) => row.excluded && row.reimbursementId)).toBe(true)
    expect(new Set(rows.map((row) => row.reimbursementId)).size).toBe(1)
    expect(calculateMetrics(rows)).toMatchObject({ incomeMinor: 0, expenseMinor: 0 })

    // An unrelated edit keeps the flag and the link.
    await store.transactions.update(expense.id, { category: "Business" })
    expect((await store.transactions.get(expense.id))?.excluded).toBe(true)

    await unlinkReimbursement(store, deposit.id)
    rows = await store.transactions.list()
    expect(rows.every((row) => !row.excluded && !row.reimbursementId)).toBe(true)
    expect(calculateMetrics(rows)).toMatchObject({ incomeMinor: 5_000, expenseMinor: 5_000 })
  })
})
