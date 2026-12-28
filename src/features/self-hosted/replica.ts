// The local side of sync: reading and writing this device's copy and its
// outbox. Every function takes the database and storage it works on.

import type { Table } from "dexie"

import type { BudgetLensDatabase } from "@/db/database"
import { FINANCE_TABLES } from "@/db/schema"
import { syncConfirmedTransfers } from "@/features/transfers/store"
import { notifyPreferencesChanged } from "@/lib/preference"

import {
  applyingServerSettings,
  groupLockName,
  groupOpenInThisTab,
  type OutboxRecord,
  SYNCED_SETTING_KEYS,
} from "./capture"
import type { BatchOp, Changes } from "./protocol"

export const RECEIPT_SIDECAR_KEY = "budgetlens.receipts.sidecar.v1"

export type BlockReason =
  | "build"
  | "not-writer"
  | "epoch"
  | "revision"
  | "constraint"
  | "invalid"
  | "too-large"
  | "forbidden"
  | "abandoned-group"
  | "lost-change"
  | "apply-failed"
  | "local-differs"

export interface Blocked {
  reason: BlockReason
  message: string
  at: string
}

export interface SyncState {
  key: "state"
  deviceId: string
  /** The server epoch this copy belongs to; null before the first sync. */
  epoch: string | null
  revision: number
  blocked: Blocked | null
  lastSync: string | null
  /** Id of a full upload that may have reached the server; reused on retry. */
  pendingReplace: string | null
}

export function outboxTable(db: BudgetLensDatabase): Table<OutboxRecord, number> {
  return db.table("_outbox")
}

export function syncTable(db: BudgetLensDatabase): Table<SyncState, string> {
  return db.table("_sync")
}

function financeTables(db: BudgetLensDatabase): Table[] {
  return FINANCE_TABLES.map((name) => db.table(name))
}

export async function readState(db: BudgetLensDatabase): Promise<SyncState> {
  const table = syncTable(db)
  const existing = await table.get("state")
  if (existing) return existing
  const fresh: SyncState = {
    key: "state",
    deviceId: crypto.randomUUID(),
    epoch: null,
    revision: 0,
    blocked: null,
    lastSync: null,
    pendingReplace: null,
  }
  // `add` fails if another tab created it first; then use theirs.
  await table.add(fresh).catch(() => undefined)
  return (await table.get("state")) ?? fresh
}

export async function updateState(
  db: BudgetLensDatabase,
  patch: Partial<Omit<SyncState, "key" | "deviceId">>,
): Promise<SyncState> {
  return db.transaction("rw", syncTable(db), async () => {
    const state = await readState(db)
    const next = { ...state, ...patch }
    await syncTable(db).put(next)
    return next
  })
}

export function readSyncedSettings(storage: Storage): Record<string, string> {
  const settings: Record<string, string> = {}
  for (const key of SYNCED_SETTING_KEYS) {
    const value = storage.getItem(key)
    if (value !== null) settings[key] = value
  }
  return settings
}

export async function localCopyIsEmpty(db: BudgetLensDatabase, storage: Storage): Promise<boolean> {
  const counts = await Promise.all(financeTables(db).map((table) => table.count()))
  return (
    counts.every((count) => count === 0) && Object.keys(readSyncedSettings(storage)).length === 0
  )
}

function settingsChanged(): void {
  syncConfirmedTransfers()
  notifyPreferencesChanged()
}

/** Write `next` (key → value or null) and return the previous values, for undo. */
function writeSettings(
  storage: Storage,
  next: ReadonlyArray<readonly [string, string | null]>,
): Array<[string, string | null]> {
  const previous: Array<[string, string | null]> = []
  applyingServerSettings(() => {
    for (const [key, value] of next) {
      if (!SYNCED_SETTING_KEYS.has(key)) continue
      previous.push([key, storage.getItem(key)])
      if (value === null) storage.removeItem(key)
      else storage.setItem(key, value)
    }
  })
  return previous
}

function undoSettings(storage: Storage, previous: Array<[string, string | null]>): void {
  writeSettings(storage, previous.toReversed())
}

/** Thrown when a pull no longer fits this copy (another tab applied it first). */
export class StalePull extends Error {
  constructor() {
    super("This copy moved on while the pull was in flight.")
    this.name = "StalePull"
  }
}

/**
 * Apply an incremental pull in one transaction. Rows that change are deleted
 * first and then added, so a row moving into a unique key another row is
 * leaving cannot collide. Settings are written at the very end of the
 * transaction (no `await` after them), so rows never show without them.
 */
export async function applyChanges(
  db: BudgetLensDatabase,
  storage: Storage,
  changes: Changes,
  base: { epoch: string | null; revision: number },
): Promise<void> {
  let previous: Array<[string, string | null]> = []
  try {
    await db.transaction("rw", [...financeTables(db), syncTable(db)], async () => {
      const state = await readState(db)
      if (state.epoch !== base.epoch || state.revision !== base.revision) throw new StalePull()
      const byTable = new Map<string, { ids: string[]; values: unknown[] }>()
      for (const change of changes.docs) {
        const entry = byTable.get(change.table) ?? { ids: [], values: [] }
        entry.ids.push(change.id)
        if (change.value !== null) entry.values.push(change.value)
        byTable.set(change.table, entry)
      }
      for (const [name, { ids, values }] of byTable) {
        const table = db.table(name)
        // oxlint-disable-next-line no-await-in-loop -- One table after another in one transaction.
        await table.bulkDelete(ids)
        // oxlint-disable-next-line no-await-in-loop -- One table after another in one transaction.
        if (values.length > 0) await table.bulkAdd(values)
      }
      await syncTable(db).put({
        ...state,
        epoch: changes.epoch,
        revision: changes.revision,
        lastSync: new Date().toISOString(),
      })
      previous = writeSettings(
        storage,
        changes.settings.map((setting) => [setting.key, setting.value] as const),
      )
    })
  } catch (error) {
    undoSettings(storage, previous)
    throw error
  }
  if (changes.settings.length > 0) settingsChanged()
}

/**
 * Replace this copy with a full copy from the server, in one transaction. The
 * download is already in memory, so an interruption leaves the old copy.
 */
export async function replaceLocalCopy(
  db: BudgetLensDatabase,
  storage: Storage,
  copy: Changes,
  options: { clearOutbox?: boolean } = {},
): Promise<void> {
  const tables = [...financeTables(db), syncTable(db)]
  if (options.clearOutbox) tables.push(outboxTable(db))
  let previous: Array<[string, string | null]> = []
  const incoming = new Map(copy.settings.map((setting) => [setting.key, setting.value]))
  try {
    await db.transaction("rw", tables, async () => {
      const state = await readState(db)
      await Promise.all(financeTables(db).map((table) => table.clear()))
      if (options.clearOutbox) await outboxTable(db).clear()
      const byTable = new Map<string, unknown[]>()
      for (const change of copy.docs) {
        if (change.value === null) continue
        byTable.set(change.table, [...(byTable.get(change.table) ?? []), change.value])
      }
      await Promise.all([...byTable].map(([name, values]) => db.table(name).bulkAdd(values)))
      await syncTable(db).put({
        ...state,
        // An empty epoch means "belongs to no server copy yet" (a device reset).
        epoch: copy.epoch || null,
        revision: copy.revision,
        blocked: null,
        lastSync: new Date().toISOString(),
        pendingReplace: null,
      })
      previous = writeSettings(
        storage,
        [...SYNCED_SETTING_KEYS].map((key) => [key, incoming.get(key) ?? null] as const),
      )
    })
  } catch (error) {
    undoSettings(storage, previous)
    throw error
  }
  settingsChanged()
}

export interface LocalCopy {
  tables: Record<string, unknown[]>
  settings: Record<string, string>
  /** Outbox records up to here are part of the copy. */
  maxSeq: number
}

/** This device's whole copy, read in one transaction, for a full upload. */
export async function readLocalCopy(db: BudgetLensDatabase, storage: Storage): Promise<LocalCopy> {
  return db.transaction("r", [...financeTables(db), outboxTable(db)], async () => {
    const rows = await Promise.all(financeTables(db).map((table) => table.toArray()))
    const last = await outboxTable(db).orderBy("seq").last()
    const tables: Record<string, unknown[]> = {}
    FINANCE_TABLES.forEach((name, index) => {
      tables[name] = rows[index] ?? []
    })
    return { tables, settings: readSyncedSettings(storage), maxSeq: last?.seq ?? 0 }
  })
}

export async function pendingCount(db: BudgetLensDatabase): Promise<number> {
  return outboxTable(db).count()
}

/** Group batches that have no end record yet: still running, or their tab died. */
async function openGroupState(batch: string): Promise<"open" | "abandoned"> {
  if (groupOpenInThisTab(batch)) return "open"
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks
  if (!locks) return "open"
  const held = await locks.query()
  const name = groupLockName(batch)
  return held.held?.some((lock) => lock.name === name) ? "open" : "abandoned"
}

export type NextBatch =
  | { kind: "batch"; id: string; ops: BatchOp[]; seqs: number[] }
  | { kind: "wait" }
  | { kind: "abandoned"; batch: string }

/**
 * The oldest batch, widened to every batch whose records interleave with it
 * (a group runs across several transactions while other tabs keep writing).
 * Sending the widened set as one batch keeps the exact order of changes and
 * still lets a viewer see the group all at once. The id is the oldest batch's,
 * so a retry sends the same id.
 */
export async function nextBatch(db: BudgetLensDatabase): Promise<NextBatch | null> {
  const records = await outboxTable(db).orderBy("seq").toArray()
  const first = records[0]
  if (!first) return null

  const included = new Set([first.batch])
  let end = 0
  for (;;) {
    for (const record of records) {
      if (included.has(record.batch)) end = Math.max(end, record.seq ?? 0)
    }
    const before = included.size
    for (const record of records) {
      if ((record.seq ?? 0) <= end) included.add(record.batch)
    }
    if (included.size === before) break
  }

  const members = records.filter((record) => included.has(record.batch))
  const ended = new Set(members.filter((record) => record.kind === "end").map((r) => r.batch))
  for (const batch of included) {
    const grouped = members.some((record) => record.batch === batch && record.group)
    if (!grouped || ended.has(batch)) continue
    // oxlint-disable-next-line no-await-in-loop -- Rare; at most a few groups.
    const state = await openGroupState(batch)
    return state === "open" ? { kind: "wait" } : { kind: "abandoned", batch }
  }

  const ops: BatchOp[] = []
  for (const record of members) {
    if (record.kind === "doc") {
      ops.push({ t: "doc", table: record.table, id: record.id, value: record.value })
    } else if (record.kind === "set") {
      ops.push({ t: "set", key: record.key, value: record.value })
    }
  }
  return {
    kind: "batch",
    id: first.batch,
    ops,
    seqs: members.map((record) => record.seq ?? 0),
  }
}

/** The receipt hashes a sidecar value refers to. */
export function sidecarHashes(value: string | null | undefined): string[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== "object" || parsed === null) return []
    const hashes = new Set<string>()
    for (const refs of Object.values(parsed)) {
      if (!Array.isArray(refs)) continue
      for (const ref of refs as unknown[]) {
        const hash = typeof ref === "object" && ref !== null ? Reflect.get(ref, "hash") : null
        if (typeof hash === "string") hashes.add(hash)
      }
    }
    return [...hashes]
  } catch {
    return []
  }
}
