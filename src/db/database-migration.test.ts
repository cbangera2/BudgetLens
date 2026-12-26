import "fake-indexeddb/auto"
import Dexie from "dexie"
import { describe, expect, it } from "vitest"

import { BudgetLensDatabase } from "./database"

describe("category refinement migration", () => {
  it("recategorizes stored rows and follows the renamed budget", async () => {
    const name = `budgetlens-migration-${crypto.randomUUID()}`
    const old = new Dexie(name)
    old.version(3).stores({ transactions: "&id, category", budgets: "&id, category" })
    await old.table("transactions").bulkAdd([
      { id: "a", category: "Transfer", description: "Zelle to Sample Person" },
      { id: "b", category: "Transfer", description: "To Savings" },
      { id: "c", category: "Auto & transport", description: "Lyft" },
    ])
    await old.table("budgets").add({ id: "g", category: "Auto & transport" })
    old.close()

    const db = new BudgetLensDatabase(name)
    const rows = await db.transactions.orderBy("id").toArray()
    expect(rows.map((row) => row.category)).toEqual([
      "P2P payments",
      "Transfer",
      "Transit & rideshare",
    ])
    expect((await db.budgets.get("g"))?.category).toBe("Auto")
    await db.delete()
  })
})
