// Records every change the editor makes, in the order it makes them, so the
// self-hosted server can be brought up to date. Server mode only.
//
// Finance-table writes are caught by a Dexie DBCore middleware and appended to
// `_outbox` on the same IndexedDB transaction, so an aborted transaction leaves
// no record and a committed one always has its records. Synced localStorage
// keys are caught synchronously when they are written and appended in an
// IndexedDB transaction created in the same call, which IndexedDB orders after
// every transaction already created: rows and settings share one stream.

import type {
  DBCore,
  DBCoreMutateRequest,
  DBCoreMutateResponse,
  DBCoreTable,
  DBCoreTransaction,
  Dexie,
  Middleware,
} from "dexie"

import { FINANCE_TABLES } from "@/db/schema"
import { BACKED_UP_SETTING_KEYS } from "@/features/settings/setting-keys"

import { currentRole, notifyReadOnlyBlocked, ReadOnlyError } from "./role"

export type OutboxRecord = {
  seq?: number
  batch: string
  /** Part of a multi-step group, which is only complete with its `end` record. */
  group?: true
} & (
  | { kind: "doc"; table: string; id: string; value: unknown }
  | { kind: "set"; key: string; value: string | null }
  | { kind: "end" }
)

/** Fired after records are added to the outbox, so the flusher can run. */
export const OUTBOX_EVENT = "budgetlens:outbox"
/** Set when a settings change could not be recorded; the server copy then needs a full upload. */
export const LOST_CHANGE_KEY = "budgetlens.selfhost.lost-change.v1"

const SYNCED_TABLES = new Set<string>(FINANCE_TABLES)
export const SYNCED_SETTING_KEYS: ReadonlySet<string> = new Set(BACKED_UP_SETTING_KEYS)
/**
 * Display choices a viewer may still change for itself (hide amounts on the
 * phone, for example). They are never sent; the editor's next change to one of
 * them wins again.
 */
export const VIEWER_LOCAL_KEYS: ReadonlySet<string> = new Set([
  "budgetlens.privacy.v1",
  "budgetlens.density.v1",
  "budgetlens.color-theme.v1",
])

type Handling = "capture" | "block" | "pass"
interface TransactionInfo {
  handling: Handling
  batch: string
  group: boolean
  wrote: boolean
}

const transactions = new WeakMap<DBCoreTransaction, TransactionInfo>()
let activeGroup: string | null = null
const openGroups = new Set<string>()

export function newBatchId(): string {
  return crypto.randomUUID()
}

function notifyOutbox(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OUTBOX_EVENT))
}

function capturing(): boolean {
  return currentRole() === "writer"
}

function infoFor(sync: boolean): TransactionInfo {
  const handling: Handling = sync ? "pass" : capturing() ? "capture" : "block"
  return {
    handling,
    batch: activeGroup ?? newBatchId(),
    group: activeGroup !== null,
    wrote: false,
  }
}

function infoOf(trans: DBCoreTransaction): TransactionInfo {
  const known = transactions.get(trans)
  if (known) return known
  // Upgrade transactions are not created through `transaction()`. Their writes
  // are local migrations: the editor records them so the server and viewers
  // receive the migrated rows; a viewer may run them on its own copy.
  const upgrade = Reflect.get(trans, "mode") === "versionchange"
  const info: TransactionInfo = {
    handling: upgrade && capturing() ? "capture" : "pass",
    batch: newBatchId(),
    group: false,
    wrote: false,
  }
  transactions.set(trans, info)
  return info
}

function primaryKey(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null
  const id: unknown = Reflect.get(value, "id")
  return typeof id === "string" ? id : null
}

function docRecords(
  table: string,
  request: DBCoreMutateRequest,
  response: DBCoreMutateResponse,
  rangeKeys: readonly unknown[] | null,
  info: TransactionInfo,
): OutboxRecord[] {
  const base = { batch: info.batch, ...(info.group ? { group: true as const } : {}) }
  const tombstones = (keys: readonly unknown[]) =>
    keys
      .filter((key): key is string => typeof key === "string")
      .map((id) => ({ ...base, kind: "doc" as const, table, id, value: null }))

  if (request.type === "delete") return tombstones(request.keys)
  if (request.type === "deleteRange") return tombstones(rangeKeys ?? [])

  const failures = response.failures
  const records: OutboxRecord[] = []
  request.values.forEach((value: unknown, index: number) => {
    // A failed position (say, a duplicate key the caller caught) wrote nothing.
    if (Object.hasOwn(failures, index)) return
    const id = primaryKey(value)
    if (id !== null) records.push({ ...base, kind: "doc", table, id, value })
  })
  return records
}

function captureTable(down: DBCore, table: DBCoreTable): DBCoreTable {
  const name = table.name
  return {
    ...table,
    mutate(request) {
      const info = infoOf(request.trans)
      if (info.handling === "pass") return table.mutate(request)
      if (info.handling === "block") {
        notifyReadOnlyBlocked()
        return Promise.reject(new ReadOnlyError())
      }

      const record = (response: DBCoreMutateResponse, rangeKeys: readonly unknown[] | null) => {
        const records = docRecords(name, request, response, rangeKeys, info)
        if (records.length === 0) return response
        info.wrote = true
        return down
          .table("_outbox")
          .mutate({ type: "add", trans: request.trans, values: records })
          .then(() => response)
      }

      if (request.type !== "deleteRange") {
        return table.mutate(request).then((response) => record(response, null))
      }
      // A range delete (`clear()`, `where("id").startsWith(p).delete()`) carries
      // no keys. Read them first, inside the same transaction, so the server is
      // told exactly which rows went.
      return table
        .query({
          trans: request.trans,
          values: false,
          query: { index: table.schema.primaryKey, range: request.range },
        })
        .then(({ result }) =>
          table.mutate(request).then((response) => record(response, result as unknown[])),
        )
    },
  }
}

/** The editor's change capture, and the viewer's write block, for finance tables. */
export function captureMiddleware(): Middleware<DBCore> {
  return {
    stack: "dbcore",
    name: "budgetlens-self-hosted-capture",
    create(down) {
      return {
        ...down,
        transaction(stores, mode, options) {
          if (mode !== "readwrite" || !stores.some((store) => SYNCED_TABLES.has(store))) {
            return down.transaction(stores, mode, options)
          }
          // Transactions that include `_sync` are the sync engine's own: applying
          // the server's copy. They are neither recorded nor blocked.
          const info = infoFor(stores.includes("_sync"))
          const scope =
            info.handling === "capture" && !stores.includes("_outbox")
              ? [...stores, "_outbox"]
              : stores
          const trans = down.transaction(scope, mode, options)
          transactions.set(trans, info)
          if (
            info.handling === "capture" &&
            typeof IDBTransaction !== "undefined" &&
            trans instanceof IDBTransaction
          ) {
            trans.addEventListener("complete", () => {
              if (info.wrote) notifyOutbox()
            })
          }
          return trans
        },
        table(name) {
          const table = down.table(name)
          return SYNCED_TABLES.has(name) ? captureTable(down, table) : table
        },
      }
    },
  }
}

// ---------------------------------------------------------------- settings

let outboxDb: Dexie | null = null
const pendingRecords: OutboxRecord[] = []
let applyingSettings = 0

function markLostChange(): void {
  try {
    originalSetItem?.call(localStorage, LOST_CHANGE_KEY, new Date().toISOString())
  } catch {
    // Nothing more can be done; the next full upload repairs the server copy.
  }
}

/** Append records outside any Dexie transaction, ordered after earlier transactions. */
function appendRecords(records: OutboxRecord[]): void {
  if (!outboxDb?.isOpen()) {
    pendingRecords.push(...records)
    return
  }
  try {
    const idb = outboxDb.backendDB()
    const trans = idb.transaction("_outbox", "readwrite")
    const store = trans.objectStore("_outbox")
    for (const record of records) store.add(record)
    trans.addEventListener("complete", notifyOutbox)
    trans.addEventListener("abort", markLostChange)
  } catch {
    markLostChange()
  }
}

function settingRecord(key: string, value: string | null): OutboxRecord {
  return {
    batch: activeGroup ?? newBatchId(),
    ...(activeGroup ? { group: true as const } : {}),
    kind: "set",
    key,
    value,
  }
}

/**
 * Run `fn` while the sync engine writes the server's settings: allowed on a
 * viewer, and not recorded on the editor.
 */
export function applyingServerSettings<T>(fn: () => T): T {
  applyingSettings += 1
  try {
    return fn()
  } finally {
    applyingSettings -= 1
  }
}

let originalSetItem: Storage["setItem"] | null = null
let uninstall: (() => void) | null = null

/**
 * Wrap `storage` so synced keys are recorded (editor) or left alone (viewer).
 * A real `Storage` is patched on its prototype: assigning `setItem` on the
 * object would store an item called "setItem".
 */
export function installSettingsCapture(storage: Storage, db: Dexie): () => void {
  uninstall?.()
  outboxDb = db
  // Sticky, so it also runs when the database is opened again.
  db.on(
    "ready",
    () => {
      if (pendingRecords.length > 0) appendRecords(pendingRecords.splice(0))
    },
    true,
  )

  const target: Storage =
    typeof Storage !== "undefined" && storage instanceof Storage ? Storage.prototype : storage
  // oxlint-disable-next-line typescript/unbound-method -- Called with the original receiver.
  const setItem = target.setItem
  // oxlint-disable-next-line typescript/unbound-method -- Called with the original receiver.
  const removeItem = target.removeItem
  // oxlint-disable-next-line typescript/unbound-method -- Called with the original receiver.
  const clear = target.clear
  originalSetItem = setItem

  // The sync engine writing the server's values is not a change to send back.
  const recording = () => capturing() && applyingSettings === 0
  const allowed = (key: string) => {
    if (capturing() || applyingSettings > 0 || VIEWER_LOCAL_KEYS.has(key)) return true
    notifyReadOnlyBlocked()
    return false
  }

  target.setItem = function (this: Storage, key: string, value: string) {
    if (this !== storage || !SYNCED_SETTING_KEYS.has(key)) return setItem.call(this, key, value)
    if (!allowed(key)) return undefined
    const before = storage.getItem(key)
    setItem.call(this, key, value)
    if (recording() && before !== value) appendRecords([settingRecord(key, value)])
    return undefined
  }
  target.removeItem = function (this: Storage, key: string) {
    if (this !== storage || !SYNCED_SETTING_KEYS.has(key)) return removeItem.call(this, key)
    if (!allowed(key)) return undefined
    const before = storage.getItem(key)
    removeItem.call(this, key)
    if (recording() && before !== null) appendRecords([settingRecord(key, null)])
    return undefined
  }
  target.clear = function (this: Storage) {
    if (this !== storage) return clear.call(this)
    const kept = new Map<string, string>()
    const removed: OutboxRecord[] = []
    for (const key of SYNCED_SETTING_KEYS) {
      const value = storage.getItem(key)
      if (value === null) continue
      if (recording()) removed.push(settingRecord(key, null))
      else if (!capturing() && applyingSettings === 0) kept.set(key, value)
    }
    clear.call(this)
    for (const [key, value] of kept) setItem.call(this, key, value)
    if (removed.length > 0) appendRecords(removed)
    return undefined
  }

  uninstall = () => {
    target.setItem = setItem
    target.removeItem = removeItem
    target.clear = clear
    outboxDb = null
    originalSetItem = null
    pendingRecords.length = 0
    uninstall = null
  }
  return uninstall
}

// ------------------------------------------------------------------ groups

const GROUP_LOCK_PREFIX = "budgetlens-sync-group-"

export function groupLockName(batch: string): string {
  return `${GROUP_LOCK_PREFIX}${batch}`
}

/** True when a group with this id is still running in this tab. */
export function groupOpenInThisTab(batch: string): boolean {
  return openGroups.has(batch)
}

/**
 * Send everything `fn` changes (several transactions, settings) as one batch,
 * so a viewer sees the state before or after it and never a mixture. The group
 * holds a Web Lock while it runs; a group whose tab died never gets its `end`
 * record and is never sent in part.
 */
export async function withSyncGroup<T>(fn: () => Promise<T>): Promise<T> {
  if (activeGroup !== null || !outboxDb || !capturing()) return fn()
  const batch = newBatchId()
  const run = async () => {
    activeGroup = batch
    openGroups.add(batch)
    try {
      return await fn()
    } finally {
      activeGroup = null
      // Closed even when `fn` failed part-way: the records describe exactly
      // what changed on this device, and the server should match it.
      appendRecords([{ batch, group: true, kind: "end" }])
      openGroups.delete(batch)
    }
  }
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks
  if (!locks) return run()
  return locks.request(groupLockName(batch), run)
}
