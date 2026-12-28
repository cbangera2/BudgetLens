import Dexie from "dexie"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { BudgetLensDatabase } from "@/db/database"
import { FINANCE_STORES, SYNC_STORES } from "@/db/schema"
import type { BudgetGoal, Transaction, WealthSnapshot } from "@/domain/models"
import { removePlan } from "@/features/paycheck/reconcile"
import { restoreBackup } from "@/features/settings/backup"

import {
  applyingServerSettings,
  captureMiddleware,
  installSettingsCapture,
  type OutboxRecord,
  withSyncGroup,
} from "./capture"
import { ROLE_KEY, setModeForTests } from "./mode"
import { isReadOnlyError, resetRoleForTests } from "./role"

const RULES = "budgetlens.transaction-rules.v1"
const PLANS = "budgetlens.paycheck-plans.v1"

let db: BudgetLensDatabase
let uninstall: () => void
let counter = 0

function transaction(id: string, extra: Partial<Transaction> = {}): Transaction {
  return {
    id,
    date: "2026-01-02",
    description: "Coffee",
    amountMinor: -450,
    category: null,
    transactionType: null,
    accountName: null,
    accountType: null,
    provider: null,
    labels: [],
    notes: null,
    groupId: null,
    shared: false,
    shareCount: 1,
    importBatchId: "batch",
    fingerprint: `fp-${id}`,
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...extra,
  }
}

function wealth(id: string, date: string): WealthSnapshot {
  return {
    id,
    series: "netWorth",
    date,
    valueMinor: 100,
    importBatchId: "batch",
    fingerprint: `fp-${id}`,
    createdAt: "2026-01-02T00:00:00.000Z",
  }
}

function refused(write: Promise<unknown>): Promise<boolean> {
  return write.then(
    () => false,
    (error: unknown) => isReadOnlyError(error),
  )
}

async function outbox(): Promise<OutboxRecord[]> {
  // Raw writes from the settings path finish on their own transaction.
  await new Promise((resolve) => setTimeout(resolve, 0))
  return db.table<OutboxRecord>("_outbox").toArray()
}

function docs(records: OutboxRecord[]) {
  return records.flatMap((record) =>
    record.kind === "doc"
      ? [{ table: record.table, id: record.id, deleted: record.value === null }]
      : [],
  )
}

async function openDatabase(role: "writer" | "viewer") {
  localStorage.setItem(ROLE_KEY, role)
  resetRoleForTests()
  counter += 1
  db = new BudgetLensDatabase(`capture-test-${counter}`, { sync: true })
  db.use(captureMiddleware())
  uninstall = installSettingsCapture(localStorage, db)
  await db.open()
}

beforeEach(() => {
  setModeForTests("server")
  localStorage.clear()
})

afterEach(async () => {
  uninstall()
  db.close()
  await Dexie.delete(db.name)
  setModeForTests(null)
  resetRoleForTests()
  localStorage.clear()
})

describe("editor capture", () => {
  beforeEach(() => openDatabase("writer"))

  it("records add, put, update, modify and bulkUpdate with full values", async () => {
    await db.transactions.add(transaction("a"))
    await db.transactions.put(transaction("b"))
    await db.transactions.update("a", { notes: "updated" })
    await db.transactions.where("id").equals("b").modify({ notes: "modified" })
    await db.transactions.bulkUpdate([{ key: "a", changes: { category: "Food" } }])

    const records = await outbox()
    expect(records.map((record) => record.kind === "doc" && record.id)).toEqual([
      "a",
      "b",
      "a",
      "b",
      "a",
    ])
    const last = records.at(-1)
    expect(last?.kind === "doc" && last.value).toMatchObject({
      id: "a",
      notes: "updated",
      category: "Food",
      description: "Coffee",
    })
    // One transaction each, so five batches.
    expect(new Set(records.map((record) => record.batch)).size).toBe(5)
  })

  it("keeps one batch per transaction and skips positions that failed", async () => {
    await db.transactions.add(transaction("dup"))
    await db.transaction("rw", db.transactions, async () => {
      await db.transactions.bulkAdd([transaction("new"), transaction("dup")]).catch(() => undefined)
      await db.transactions.put(transaction("other"))
    })
    const records = (await outbox()).slice(1)
    expect(docs(records).map((doc) => doc.id)).toEqual(["new", "other"])
    expect(new Set(records.map((record) => record.batch)).size).toBe(1)
  })

  it("leaves nothing behind when the transaction aborts", async () => {
    await db
      .transaction("rw", db.transactions, async () => {
        await db.transactions.put(transaction("gone"))
        throw new Error("abort")
      })
      .catch(() => undefined)
    expect(await outbox()).toEqual([])
    expect(await db.transactions.count()).toBe(0)
  })

  it("resolves the keys of range deletes inside the transaction", async () => {
    await db.transactions.bulkPut([
      transaction("paycheck:1:a"),
      transaction("paycheck:1:b"),
      transaction("paycheck:2:a"),
    ])
    await db.table("_outbox").clear()
    let forgotten = false
    await removePlan(
      "1",
      () => {
        forgotten = true
      },
      db,
    )
    expect(forgotten).toBe(true)
    expect(docs(await outbox())).toEqual([
      { table: "transactions", id: "paycheck:1:a", deleted: true },
      { table: "transactions", id: "paycheck:1:b", deleted: true },
    ])

    await db.table("_outbox").clear()
    await db.transactions.clear()
    expect(docs(await outbox())).toEqual([
      { table: "transactions", id: "paycheck:2:a", deleted: true },
    ])
  })

  it("does not record the sync engine's own transactions", async () => {
    await db.transaction("rw", [db.transactions, db.table("_sync")], async () => {
      await db.transactions.put(transaction("from-server"))
    })
    expect(await outbox()).toEqual([])
  })

  it("records settings in the same order as rows", async () => {
    localStorage.setItem(PLANS, "[1]")
    await db.transactions.put(transaction("row"))
    localStorage.setItem(RULES, "[]")
    localStorage.setItem(RULES, "[]")
    localStorage.removeItem(PLANS)
    localStorage.setItem("budgetlens.sidebar.v1", "{}")

    const records = await outbox()
    expect(
      records.map((record) =>
        record.kind === "set" ? `${record.key}=${record.value}` : record.kind,
      ),
    ).toEqual([`${PLANS}=[1]`, "doc", `${RULES}=[]`, `${PLANS}=null`])
    const seqs = records.map((record) => record.seq ?? 0)
    expect(seqs).toEqual(seqs.toSorted((left, right) => left - right))
  })

  it("queues settings written before the database opens", async () => {
    db.close()
    localStorage.setItem(RULES, "early")
    await db.open()
    await db.transactions.put(transaction("later"))
    const records = await outbox()
    expect(records.map((record) => record.kind)).toEqual(["set", "doc"])
  })

  it("groups a restore into one batch closed by an end record", async () => {
    await restoreBackup(db, {
      format: "budgetlens-backup",
      version: 3,
      transactions: [transaction("restored")],
      wealth: [],
      wealthBreakdown: [],
      wealthAccounts: [],
      budgets: [],
      imports: [],
      transactionGroups: [],
      settings: { [RULES]: '["rule"]' },
    })
    const records = await outbox()
    expect(new Set(records.map((record) => record.batch)).size).toBe(1)
    expect(records.every((record) => record.group)).toBe(true)
    expect(records.at(-1)?.kind).toBe("end")
    expect(records.some((record) => record.kind === "set" && record.key === RULES)).toBe(true)
  })

  it("closes a group even when its work fails part-way", async () => {
    await withSyncGroup(async () => {
      await db.transactions.put(transaction("kept"))
      throw new Error("later step failed")
    }).catch(() => undefined)
    const records = await outbox()
    expect(records.map((record) => record.kind)).toEqual(["doc", "end"])
  })

  it("records writes made by a schema upgrade", async () => {
    await db.budgets.put({
      id: "budget",
      category: "Auto & transport",
      amountMinor: 100,
      period: "monthly",
      createdAt: "x",
      updatedAt: "x",
    } satisfies BudgetGoal)
    await db.table("_outbox").clear()
    db.close()

    const upgraded = new Dexie(db.name)
    upgraded.version(4).stores({ ...FINANCE_STORES, ...SYNC_STORES })
    upgraded.version(50).upgrade(async (tx) => {
      await tx
        .table("budgets")
        .toCollection()
        .modify((goal: BudgetGoal) => {
          goal.category = "Upgraded"
        })
    })
    upgraded.use(captureMiddleware())
    await upgraded.open()
    const records = await upgraded.table<OutboxRecord>("_outbox").toArray()
    upgraded.close()
    expect(records).toHaveLength(1)
    expect(records[0]?.kind === "doc" && records[0].value).toMatchObject({ category: "Upgraded" })
  })
})

describe("viewer", () => {
  beforeEach(() => openDatabase("viewer"))

  it("refuses finance writes and records nothing", async () => {
    expect(await refused(db.transactions.put(transaction("x")))).toBe(true)
    expect(await refused(db.wealth.put(wealth("w", "2026-01-01")))).toBe(true)
    expect(await db.transactions.count()).toBe(0)
    expect(await outbox()).toEqual([])
  })

  it("lets the sync engine apply the server's copy", async () => {
    await db.transaction("rw", [db.transactions, db.table("_sync")], async () => {
      await db.transactions.put(transaction("from-server"))
    })
    expect(await db.transactions.count()).toBe(1)
  })

  it("ignores synced settings except while applying the server's copy", () => {
    localStorage.setItem(RULES, "local")
    expect(localStorage.getItem(RULES)).toBeNull()
    localStorage.setItem("budgetlens.sidebar.v1", "{}")
    expect(localStorage.getItem("budgetlens.sidebar.v1")).toBe("{}")
    localStorage.setItem("budgetlens.privacy.v1", "on")
    expect(localStorage.getItem("budgetlens.privacy.v1")).toBe("on")
    applyingServerSettings(() => localStorage.setItem(RULES, "server"))
    expect(localStorage.getItem(RULES)).toBe("server")
    localStorage.removeItem(RULES)
    expect(localStorage.getItem(RULES)).toBe("server")
  })
})
