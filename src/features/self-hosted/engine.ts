// Keeps this device's copy and the server's in step. The editor sends its
// outbox one batch at a time; a viewer pulls. Anything the server refuses stops
// sync with the reason kept, the unsent changes kept, and a choice for the user.

import Dexie from "dexie"

import { BudgetLensDatabase, DATABASE_NAME } from "@/db/database"
import { FINANCE_TABLES } from "@/db/schema"
import { deleteReceiptBlob, loadLocalReceiptBlob } from "@/features/receipts/storage"

import {
  LOST_CHANGE_KEY,
  newBatchId,
  OUTBOX_EVENT,
  SYNCED_SETTING_KEYS,
  withSyncGroup,
} from "./capture"
import { SelfHostedClient, ServerRejection, ServerUnavailable } from "./client"
import { readBrowserStash } from "./mode"
import type { Changes, Session } from "./protocol"
import {
  applyChanges,
  type Blocked,
  type BlockReason,
  localCopyIsEmpty,
  nextBatch,
  outboxTable,
  pendingCount,
  RECEIPT_SIDECAR_KEY,
  readLocalCopy,
  readState,
  replaceLocalCopy,
  sidecarHashes,
  StalePull,
  syncTable,
  type SyncState,
  updateState,
} from "./replica"
import { currentRole, setRole } from "./role"
import { setSyncStatus } from "./status"

const LOCK = "budgetlens-sync"
const POLL_MS = 30_000
const MAX_BACKOFF_MS = 60_000

export const BLOCK_MESSAGES: Record<BlockReason, string> = {
  build: "The server runs a newer version of BudgetLens. Reload to continue.",
  "not-writer": "This device is no longer the one that edits.",
  epoch: "The server copy was replaced (restored or wiped) since this device last synced.",
  revision: "The server copy changed without this device.",
  constraint: "The server refused a change that would duplicate a unique entry.",
  invalid: "The server refused a change it could not read.",
  "too-large": "A change was too large for the server.",
  forbidden: "The server refused this device.",
  "abandoned-group": "A multi-step change (such as a restore) was cut off before it finished.",
  "lost-change": "A settings change could not be recorded for upload.",
  "apply-failed": "This device could not apply the server's copy.",
  "local-differs": "This device and the server both hold data, from different sources.",
}

function blocked(reason: BlockReason, detail?: string): Blocked {
  return {
    reason,
    message: detail ? `${BLOCK_MESSAGES[reason]} (${detail})` : BLOCK_MESSAGES[reason],
    at: new Date().toISOString(),
  }
}

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks
  return locks ? locks.request(LOCK, fn) : fn()
}

export interface EngineOptions {
  db: BudgetLensDatabase
  storage: Storage
  fetch?: typeof fetch | undefined
  base?: string | undefined
  buildId?: string | undefined
  /** Live updates and timers; off in unit tests. */
  live?: boolean
}

export class SyncEngine {
  readonly db: BudgetLensDatabase
  readonly storage: Storage
  private client: SelfHostedClient | null = null
  private readonly options: EngineOptions
  private running: Promise<void> | null = null
  private again = false
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private backoff = 2_000
  private events: EventSource | null = null
  private channel: BroadcastChannel | null = null
  private stopped = false

  constructor(options: EngineOptions) {
    this.db = options.db
    this.storage = options.storage
    this.options = options
  }

  async api(): Promise<SelfHostedClient> {
    if (this.client) return this.client
    const state = await readState(this.db)
    this.client = new SelfHostedClient({
      deviceId: state.deviceId,
      fetch: this.options.fetch,
      base: this.options.base,
      buildId: this.options.buildId,
    })
    setSyncStatus({ deviceId: state.deviceId })
    return this.client
  }

  async start(): Promise<void> {
    await this.db.open()
    const state = await readState(this.db)
    // A reload after a build mismatch is the cure for it.
    if (state.blocked?.reason === "build") await updateState(this.db, { blocked: null })
    setSyncStatus({ started: true, deviceId: state.deviceId })
    // Show the saved copy's age even when the server cannot be reached.
    await this.refreshStatus()
    if (this.options.live !== false) this.listen()
    await this.sync()
  }

  stop(): void {
    this.stopped = true
    this.events?.close()
    this.channel?.close()
    if (this.retryTimer) clearTimeout(this.retryTimer)
  }

  private listen(): void {
    const poke = () => void this.sync()
    window.addEventListener(OUTBOX_EVENT, () => {
      this.channel?.postMessage("outbox")
      poke()
    })
    window.addEventListener("focus", poke)
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") poke()
    })
    window.setInterval(() => {
      if (document.visibilityState !== "hidden") poke()
    }, POLL_MS)
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel("budgetlens-sync")
      this.channel.addEventListener("message", poke)
    }
    void this.api().then((client) => {
      if (typeof EventSource === "undefined" || this.stopped) return
      this.events = new EventSource(client.eventsUrl())
      this.events.addEventListener("message", poke)
    })
  }

  /** Run one sync pass; calls made while one runs fold into a single follow-up. */
  sync(): Promise<void> {
    if (this.stopped) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      do {
        this.again = false
        // oxlint-disable-next-line no-await-in-loop -- Passes are sequential by design.
        await withLock(() => this.pass())
      } while (this.again && !this.stopped)
    })().finally(() => {
      this.running = null
    })
    return this.running
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.stopped) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.sync()
    }, this.backoff)
    this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
  }

  private async refreshStatus(state?: SyncState): Promise<void> {
    const current = state ?? (await readState(this.db))
    setSyncStatus({
      pending: await pendingCount(this.db),
      blocked: current.blocked,
      lastSync: current.lastSync,
    })
  }

  private async block(reason: BlockReason, detail?: string): Promise<void> {
    const state = await updateState(this.db, { blocked: blocked(reason, detail) })
    if (reason === "build") setSyncStatus({ reloadNeeded: true })
    await this.refreshStatus(state)
  }

  private async pass(): Promise<void> {
    const state = await readState(this.db)
    if (state.blocked) {
      await this.refreshStatus(state)
      return
    }
    const client = await this.api()
    let session: Session
    try {
      session = await client.session()
    } catch (error) {
      await this.handleError(error)
      return
    }
    setSyncStatus({
      online: true,
      hasWriter: session.hasWriter,
      serverEmpty: session.empty,
      reloadNeeded: false,
    })
    setRole(session.role)
    try {
      if (session.role === "writer") await this.writerPass(session, state)
      else await this.viewerPass(session, state)
      this.backoff = 2_000
    } catch (error) {
      await this.handleError(error)
    }
    await this.refreshStatus()
  }

  private async handleError(error: unknown): Promise<void> {
    if (error instanceof ServerRejection) {
      const reason: BlockReason =
        error.reason === "writer-exists" || error.reason === "bad-code" ? "forbidden" : error.reason
      await this.block(reason, error.message)
      return
    }
    if (error instanceof ServerUnavailable || error instanceof TypeError) {
      setSyncStatus({ online: false })
      this.scheduleRetry()
      return
    }
    console.error("BudgetLens sync failed", error)
    setSyncStatus({ online: false })
    this.scheduleRetry()
  }

  // ------------------------------------------------------------- editor

  private async writerPass(session: Session, state: SyncState): Promise<void> {
    if (this.storage.getItem(LOST_CHANGE_KEY)) {
      await this.block("lost-change")
      return
    }
    const pending = await pendingCount(this.db)
    if (state.epoch === null) {
      const empty = (await localCopyIsEmpty(this.db, this.storage)) && pending === 0
      if (empty) {
        // A new editor with nothing of its own takes the server's copy.
        const copy = await (await this.api()).changes(0, null)
        await replaceLocalCopy(this.db, this.storage, copy, { clearOutbox: true })
        return
      }
      if (session.empty) {
        // First upload: the server has nothing to lose.
        await this.uploadLocalCopy(session.epoch)
        return
      }
      await this.block("local-differs")
      return
    }
    if (state.epoch !== session.epoch) {
      await this.block("epoch")
      return
    }
    if (pending === 0 && state.revision !== session.revision) {
      await this.block("revision")
      return
    }
    await this.flush(state)
  }

  private async uploadReceipts(values: Array<string | null | undefined>): Promise<void> {
    const client = await this.api()
    const hashes = [...new Set(values.flatMap((value) => sidecarHashes(value)))]
    const missing = await client.missingBlobs(hashes)
    for (const hash of missing) {
      // oxlint-disable-next-line no-await-in-loop -- One image at a time keeps memory low.
      const blob = await loadLocalReceiptBlob(hash)
      // Gone locally means a later change removed it again.
      // oxlint-disable-next-line no-await-in-loop -- One image at a time keeps memory low.
      if (blob) await client.putBlob(hash, blob)
    }
  }

  private async flush(initial: SyncState): Promise<void> {
    const client = await this.api()
    let state = initial
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- One batch in flight at a time.
      const next = await nextBatch(this.db)
      if (!next || next.kind === "wait") return
      if (next.kind === "abandoned") {
        // oxlint-disable-next-line no-await-in-loop -- Stops the loop.
        await this.block("abandoned-group")
        return
      }
      // oxlint-disable-next-line no-await-in-loop -- Images go before the batch that needs them.
      await this.uploadReceipts(
        next.ops.flatMap((op) =>
          op.t === "set" && op.key === RECEIPT_SIDECAR_KEY ? [op.value] : [],
        ),
      )
      // oxlint-disable-next-line no-await-in-loop -- One batch in flight at a time.
      const result = await client.batch({
        id: next.id,
        epoch: state.epoch ?? "",
        baseRevision: state.revision,
        ops: next.ops,
      })
      // oxlint-disable-next-line no-await-in-loop -- Acknowledge before the next batch.
      state = await this.db.transaction(
        "rw",
        [outboxTable(this.db), syncTable(this.db)],
        async () => {
          await outboxTable(this.db).bulkDelete(next.seqs)
          const current = await readState(this.db)
          const updated = {
            ...current,
            epoch: result.epoch,
            revision: result.revision,
            lastSync: new Date().toISOString(),
          }
          await syncTable(this.db).put(updated)
          return updated
        },
      )
      // oxlint-disable-next-line no-await-in-loop -- Keep the counter current.
      await this.refreshStatus(state)
    }
  }

  /** Upload this device's whole copy as the server copy (server snapshots first). */
  private async uploadLocalCopy(epoch: string): Promise<void> {
    const client = await this.api()
    const copy = await readLocalCopy(this.db, this.storage)
    const outbox = await outboxTable(this.db).toArray()
    const ended = new Set(outbox.filter((r) => r.kind === "end").map((r) => r.batch))
    if (outbox.some((record) => record.group && !ended.has(record.batch))) {
      throw new Error("A multi-step change is still running; try again when it finishes.")
    }
    await this.uploadReceipts([copy.settings[RECEIPT_SIDECAR_KEY]])
    const state = await readState(this.db)
    const id = state.pendingReplace ?? newBatchId()
    if (!state.pendingReplace) await updateState(this.db, { pendingReplace: id })
    const result = await client.replace({
      id,
      epoch,
      tables: copy.tables,
      settings: copy.settings,
    })
    await this.db.transaction("rw", [outboxTable(this.db), syncTable(this.db)], async () => {
      await outboxTable(this.db).where("seq").belowOrEqual(copy.maxSeq).delete()
      const current = await readState(this.db)
      await syncTable(this.db).put({
        ...current,
        epoch: result.epoch,
        revision: result.revision,
        blocked: null,
        pendingReplace: null,
        lastSync: new Date().toISOString(),
      })
    })
    this.storage.removeItem(LOST_CHANGE_KEY)
  }

  // ------------------------------------------------------------- viewer

  private async viewerPass(session: Session, state: SyncState): Promise<void> {
    if ((await pendingCount(this.db)) > 0) {
      // A former editor with unsent changes: never pull over them.
      await this.block("not-writer")
      return
    }
    if (state.epoch === session.epoch && state.revision === session.revision) return
    await this.pull(state)
  }

  private async pull(state: SyncState): Promise<void> {
    const client = await this.api()
    const changes = await client.changes(state.revision, state.epoch)
    try {
      if (changes.full) await replaceLocalCopy(this.db, this.storage, changes)
      else await applyChanges(this.db, this.storage, changes, state)
      return
    } catch (error) {
      if (error instanceof StalePull) {
        this.again = true
        return
      }
      console.warn("BudgetLens: applying changes failed; loading the full copy", error)
    }
    // One full reload, then stop: never loop on a copy that will not apply.
    let full: Changes
    try {
      full = await client.changes(0, null)
    } catch (error) {
      await this.handleError(error)
      return
    }
    try {
      await replaceLocalCopy(this.db, this.storage, full)
    } catch (error) {
      await this.block("apply-failed", error instanceof Error ? error.message : undefined)
    }
  }

  // ------------------------------------------------------------ actions

  private async action<T>(fn: () => Promise<T>): Promise<T> {
    setSyncStatus({ busy: true })
    try {
      return await withLock(fn)
    } finally {
      setSyncStatus({ busy: false })
      await this.refreshStatus()
    }
  }

  /** Become the editor with a claim code from `budgetlens-server claim-code`. */
  async claim(code: string): Promise<void> {
    await this.action(async () => {
      const session = await (await this.api()).claim(code, "Editing device")
      setRole(session.role)
      const state = await readState(this.db)
      // Pending changes from before belong to this device; let the next pass decide.
      if (state.blocked?.reason === "not-writer" || state.blocked?.reason === "forbidden") {
        await updateState(this.db, { blocked: null })
      }
    })
    await this.sync()
    setSyncStatus({ browserDataAvailable: await this.browserDataAvailable() })
  }

  /** Stop editing on this device, after sending everything. */
  async release(): Promise<void> {
    await this.sync()
    await this.action(async () => {
      if ((await pendingCount(this.db)) > 0) {
        throw new Error("Some changes are not on the server yet.")
      }
      const state = await readState(this.db)
      const session = await (await this.api()).release(state.revision)
      setRole(session.role)
    })
  }

  /** Replace the server copy with this device's (after the user confirmed). */
  async replaceServerCopy(): Promise<void> {
    await this.action(async () => {
      const client = await this.api()
      const session = await client.session()
      if (session.role !== "writer") throw new Error("Only the device that edits can do this.")
      await this.uploadLocalCopy(session.epoch)
    })
    await this.sync()
  }

  /** Replace this device's copy with the server's. Callers download a backup first. */
  async useServerCopy(): Promise<void> {
    await this.action(async () => {
      const copy = await (await this.api()).changes(0, null)
      await replaceLocalCopy(this.db, this.storage, copy, { clearOutbox: true })
      this.storage.removeItem(LOST_CHANGE_KEY)
    })
    await this.sync()
  }

  /** Clear a stop that a reload or a retry can cure. */
  async retry(): Promise<void> {
    await updateState(this.db, { blocked: null })
    await this.sync()
  }

  /** Empty the server copy (it snapshots first); this device follows. */
  async wipeServer(): Promise<void> {
    await this.action(async () => {
      const client = await this.api()
      const state = await readState(this.db)
      const session = await client.session()
      if (session.role !== "writer") throw new Error("Only the device that edits can do this.")
      const result = await client.wipe(state.epoch ?? session.epoch)
      await this.forgetReceipts()
      await replaceLocalCopy(
        this.db,
        this.storage,
        { epoch: result.epoch, revision: result.revision, full: true, docs: [], settings: [] },
        { clearOutbox: true },
      )
    })
  }

  private async forgetReceipts(): Promise<void> {
    const hashes = sidecarHashes(this.storage.getItem(RECEIPT_SIDECAR_KEY))
    await Promise.allSettled(hashes.map((hash) => deleteReceiptBlob(hash)))
  }

  /**
   * Forget this device's copy and load it again from the server. Sends nothing.
   * Refused on the editor while changes are unsent, unless `force`.
   */
  async resetThisDevice(force = false): Promise<void> {
    await this.action(async () => {
      if (!force && currentRole() === "writer" && (await pendingCount(this.db)) > 0) {
        throw new Error("Some changes are not on the server yet.")
      }
      await this.forgetReceipts()
      await replaceLocalCopy(
        this.db,
        this.storage,
        { epoch: "", revision: 0, full: true, docs: [], settings: [] },
        { clearOutbox: true },
      )
      await updateState(this.db, { lastSync: null })
      this.storage.removeItem(LOST_CHANGE_KEY)
    })
    await this.sync()
  }

  /** Whether the browser-mode copy at this origin has anything to move in. */
  async browserDataAvailable(): Promise<boolean> {
    if (Object.keys(readBrowserStash(this.storage)).some((key) => SYNCED_SETTING_KEYS.has(key))) {
      return true
    }
    if (!(await Dexie.exists(DATABASE_NAME))) return false
    const browser = new BudgetLensDatabase(DATABASE_NAME)
    try {
      const counts = await Promise.all(FINANCE_TABLES.map((name) => browser.table(name).count()))
      return counts.some((count) => count > 0)
    } finally {
      browser.close()
    }
  }

  /** Copy the browser-mode data at this origin into this (editor's) copy. */
  async uploadBrowserData(): Promise<void> {
    if (currentRole() !== "writer") throw new Error("Only the device that edits can do this.")
    if (!(await localCopyIsEmpty(this.db, this.storage))) {
      throw new Error("This device already holds data in server mode.")
    }
    const browser = new BudgetLensDatabase(DATABASE_NAME)
    let rows: unknown[][]
    try {
      rows = await Promise.all(FINANCE_TABLES.map((name) => browser.table(name).toArray()))
    } finally {
      browser.close()
    }
    const stash = readBrowserStash(this.storage)
    await withSyncGroup(async () => {
      const tables = FINANCE_TABLES.map((name) => this.db.table(name))
      await this.db.transaction("rw", tables, async () => {
        await Promise.all(
          FINANCE_TABLES.map((name, index) => this.db.table(name).bulkPut(rows[index] ?? [])),
        )
      })
      for (const [key, value] of Object.entries(stash)) {
        if (SYNCED_SETTING_KEYS.has(key)) this.storage.setItem(key, value)
      }
    })
    setSyncStatus({ browserDataAvailable: false })
    await this.sync()
  }
}

let engine: SyncEngine | null = null

export function selfHostedEngine(): SyncEngine | null {
  return engine
}

/** Start sync for this page (server mode only). */
export function startSelfHosted(db: BudgetLensDatabase): SyncEngine {
  engine ??= new SyncEngine({ db, storage: localStorage })
  void engine.start().then(async () => {
    const available = currentRole() === "writer" && (await engine?.browserDataAvailable())
    setSyncStatus({ browserDataAvailable: Boolean(available) })
  })
  return engine
}
