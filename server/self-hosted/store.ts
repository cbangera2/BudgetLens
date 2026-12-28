// The server's copy: one SQLite file holding finance rows as JSON documents,
// the synced settings, receipt images and the sync bookkeeping.

import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto"
import { mkdirSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { FINANCE_TABLES, type FinanceTable, uniqueIndexes } from "../../src/db/schema.ts"
import type {
  BatchOp,
  BatchRequest,
  Changes,
  DocChange,
  RejectReason,
  ReplaceRequest,
  SettingChange,
  WriteResult,
} from "../../src/features/self-hosted/protocol.ts"
import { BACKED_UP_SETTING_KEYS } from "../../src/features/settings/setting-keys.ts"

const SIDECAR_KEY = "budgetlens.receipts.sidecar.v1"
const SNAPSHOTS_KEPT = 30
const MAX_ID_LENGTH = 512
const TABLES = new Set<string>(FINANCE_TABLES)
const SETTING_KEYS = new Set<string>(BACKED_UP_SETTING_KEYS)

export class StoreRejection extends Error {
  readonly reason: RejectReason
  readonly detail: Record<string, unknown>

  constructor(reason: RejectReason, message: string, detail: Record<string, unknown> = {}) {
    super(message)
    this.name = "StoreRejection"
    this.reason = reason
    this.detail = detail
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function hashCode(code: string): string {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex")
}

/** Readable one-time code, e.g. `K7QM-2XRT-9DFA`. No ambiguous characters. */
function newCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  const bytes = randomBytes(12)
  const chars = Array.from(bytes, (byte) => alphabet[byte % alphabet.length])
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)]
    .map((part) => part.join(""))
    .join("-")
}

function uniqueKeys(table: FinanceTable, value: unknown): Array<[string, string]> {
  if (!isRecord(value)) return []
  const keys: Array<[string, string]> = []
  for (const index of uniqueIndexes(table)) {
    const parts = index.fields.map((field) => value[field])
    // Dexie leaves a row out of an index when any part of the key is missing.
    if (parts.some((part) => part === undefined || part === null)) continue
    keys.push([index.name, JSON.stringify(parts)])
  }
  return keys
}

export interface StoreOptions {
  /** Directory for `VACUUM INTO` snapshots. */
  snapshotDir: string
  now?: () => Date
}

export class SelfHostedStore {
  readonly db: DatabaseSync
  private readonly snapshotDir: string
  private readonly now: () => Date

  constructor(path: string, options: StoreOptions) {
    this.db = new DatabaseSync(path)
    this.snapshotDir = options.snapshotDir
    this.now = options.now ?? (() => new Date())
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS docs (
        tbl TEXT NOT NULL, id TEXT NOT NULL, json TEXT, rev INTEGER NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tbl, id));
      CREATE INDEX IF NOT EXISTS docs_rev ON docs (rev);
      CREATE TABLE IF NOT EXISTS uniq (
        tbl TEXT NOT NULL, idx TEXT NOT NULL, key TEXT NOT NULL, id TEXT NOT NULL,
        PRIMARY KEY (tbl, idx, key));
      CREATE INDEX IF NOT EXISTS uniq_row ON uniq (tbl, id);
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY, value TEXT, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS settings_rev ON settings (rev);
      CREATE TABLE IF NOT EXISTS blobs (
        hash TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL, created TEXT NOT NULL,
        unreferenced TEXT);
      CREATE TABLE IF NOT EXISTS batches (
        id TEXT PRIMARY KEY, epoch TEXT NOT NULL, revision INTEGER NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
    if (this.meta("epoch") === null) {
      this.setMeta("epoch", randomUUID())
      this.setMeta("revision", "0")
    }
  }

  close(): void {
    this.db.close()
  }

  // ------------------------------------------------------------------ meta

  meta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key)
    return row && typeof row.value === "string" ? row.value : null
  }

  private setMeta(key: string, value: string | null): void {
    if (value === null) this.db.prepare("DELETE FROM meta WHERE key = ?").run(key)
    else
      this.db
        .prepare(
          "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run(key, value)
  }

  get epoch(): string {
    return this.meta("epoch") ?? ""
  }

  get revision(): number {
    return Number(this.meta("revision") ?? "0")
  }

  get writer(): string | null {
    return this.meta("writer")
  }

  isEmpty(): boolean {
    const docs = this.db.prepare("SELECT 1 FROM docs WHERE deleted = 0 LIMIT 1").get()
    const settings = this.db.prepare("SELECT 1 FROM settings WHERE deleted = 0 LIMIT 1").get()
    return !docs && !settings
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const result = fn()
      this.db.exec("COMMIT")
      return result
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  // ------------------------------------------------------------ the editor

  /** A new one-time claim code; the previous one stops working. */
  newClaimCode(): string {
    const code = newCode()
    this.setMeta("claim_code", hashCode(code))
    return code
  }

  claim(code: string, deviceId: string, label: string): void {
    this.transaction(() => {
      if (this.writer !== null) {
        throw new StoreRejection("writer-exists", "Another device already edits.")
      }
      const expected = this.meta("claim_code")
      const given = Buffer.from(hashCode(code), "hex")
      if (!expected || !timingSafeEqual(Buffer.from(expected, "hex"), given)) {
        throw new StoreRejection("bad-code", "That claim code is not right.")
      }
      this.setMeta("writer", deviceId)
      this.setMeta("writer_label", label.slice(0, 80))
      this.setMeta("writer_since", this.now().toISOString())
      // One use only.
      this.setMeta("claim_code", null)
    })
  }

  /** The editor stops editing; it must have sent everything first. */
  release(deviceId: string, revision: number): void {
    this.transaction(() => {
      this.requireWriter(deviceId)
      if (revision !== this.revision) {
        throw new StoreRejection("revision", "Send the remaining changes first.", {
          revision: this.revision,
        })
      }
      this.clearWriter()
    })
  }

  /** From the command line, for a lost editor. */
  clearWriter(): void {
    this.setMeta("writer", null)
    this.setMeta("writer_label", null)
    this.setMeta("writer_since", null)
  }

  private requireWriter(deviceId: string): void {
    if (!deviceId || this.writer !== deviceId) {
      throw new StoreRejection("not-writer", "This device is not the one that edits.")
    }
  }

  // ----------------------------------------------------------------- reads

  changes(since: number, epoch: string | null): Changes {
    // One read transaction: the result is exactly the server state at `revision`.
    this.db.exec("BEGIN")
    try {
      const current = this.epoch
      const full = since <= 0 || epoch !== current
      const docs: DocChange[] = (
        full
          ? this.db.prepare("SELECT tbl, id, json FROM docs WHERE deleted = 0 ORDER BY rev").all()
          : this.db.prepare("SELECT tbl, id, json FROM docs WHERE rev > ? ORDER BY rev").all(since)
      ).map((row) => ({
        table: String(row.tbl),
        id: String(row.id),
        value: typeof row.json === "string" ? (JSON.parse(row.json) as unknown) : null,
      }))
      const settings: SettingChange[] = (
        full
          ? this.db.prepare("SELECT key, value FROM settings WHERE deleted = 0").all()
          : this.db.prepare("SELECT key, value FROM settings WHERE rev > ?").all(since)
      ).map((row) => ({
        key: String(row.key),
        value: typeof row.value === "string" ? row.value : null,
      }))
      return { epoch: current, revision: this.revision, full, docs, settings }
    } finally {
      this.db.exec("COMMIT")
    }
  }

  // ---------------------------------------------------------------- writes

  private storedResult(id: string): WriteResult | null {
    const row = this.db.prepare("SELECT epoch, revision FROM batches WHERE id = ?").get(id)
    if (!row) return null
    return { epoch: String(row.epoch), revision: Number(row.revision), duplicate: true }
  }

  private recordBatch(id: string, revision: number): void {
    this.db
      .prepare("INSERT INTO batches (id, epoch, revision, at) VALUES (?, ?, ?, ?)")
      .run(id, this.epoch, revision, this.now().toISOString())
    this.setMeta("revision", String(revision))
  }

  private currentDoc(table: string, id: string): unknown {
    const row = this.db
      .prepare("SELECT json FROM docs WHERE tbl = ? AND id = ? AND deleted = 0")
      .get(table, id)
    return row && typeof row.json === "string" ? (JSON.parse(row.json) as unknown) : null
  }

  private applyDoc(table: FinanceTable, id: string, value: unknown, revision: number): void {
    const previous = this.currentDoc(table, id)
    if (previous !== null) {
      this.db.prepare("DELETE FROM uniq WHERE tbl = ? AND id = ?").run(table, id)
    }
    if (value === null) {
      this.db
        .prepare(
          `INSERT INTO docs (tbl, id, json, rev, deleted) VALUES (?, ?, NULL, ?, 1)
           ON CONFLICT(tbl, id) DO UPDATE SET json = NULL, rev = excluded.rev, deleted = 1`,
        )
        .run(table, id, revision)
      return
    }
    for (const [index, key] of uniqueKeys(table, value)) {
      const holder = this.db
        .prepare("SELECT id FROM uniq WHERE tbl = ? AND idx = ? AND key = ?")
        .get(table, index, key)
      if (holder) {
        throw new StoreRejection(
          "constraint",
          `${table}: ${index} ${key} already belongs to another row.`,
        )
      }
      this.db
        .prepare("INSERT INTO uniq (tbl, idx, key, id) VALUES (?, ?, ?, ?)")
        .run(table, index, key, id)
    }
    this.db
      .prepare(
        `INSERT INTO docs (tbl, id, json, rev, deleted) VALUES (?, ?, ?, ?, 0)
         ON CONFLICT(tbl, id) DO UPDATE SET json = excluded.json, rev = excluded.rev, deleted = 0`,
      )
      .run(table, id, JSON.stringify(value), revision)
  }

  private applySetting(key: string, value: string | null, revision: number): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value, rev, deleted) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, rev = excluded.rev, deleted = excluded.deleted`,
      )
      .run(key, value, revision, value === null ? 1 : 0)
  }

  /** Apply one batch from the editor, all or nothing. */
  applyBatch(batch: unknown, deviceId: string): WriteResult {
    validateBatch(batch)
    return this.transaction(() => {
      // A batch seen before returns its first result: a retry after a lost
      // response must not apply twice, and must not look like a conflict.
      const seen = this.storedResult(batch.id)
      if (seen) return seen
      this.requireWriter(deviceId)
      if (batch.epoch !== this.epoch) {
        throw new StoreRejection("epoch", "The server copy was replaced.", {
          epoch: this.epoch,
          revision: this.revision,
        })
      }
      if (batch.baseRevision !== this.revision) {
        throw new StoreRejection("revision", "The server copy changed outside this device.", {
          epoch: this.epoch,
          revision: this.revision,
        })
      }
      const revision = this.revision + 1
      for (const op of batch.ops) {
        if (op.t === "doc" && isFinanceTable(op.table))
          this.applyDoc(op.table, op.id, op.value, revision)
        else if (op.t === "doc") throw new StoreRejection("invalid", "Unknown table.")
        else this.applySetting(op.key, op.value, revision)
      }
      this.recordBatch(batch.id, revision)
      return { epoch: this.epoch, revision }
    })
  }

  /** Replace the whole server copy with the editor's, under a new epoch. */
  replace(request: unknown, deviceId: string): WriteResult {
    validateReplace(request)
    const seen = this.storedResult(request.id)
    if (seen) return seen
    this.requireWriter(deviceId)
    if (request.epoch !== this.epoch) {
      throw new StoreRejection("epoch", "The server copy changed; look again before replacing.", {
        epoch: this.epoch,
      })
    }
    if (!this.isEmpty()) this.snapshot("before-replace")
    return this.transaction(() => {
      const again = this.storedResult(request.id)
      if (again) return again
      this.clearData()
      this.setMeta("epoch", randomUUID())
      const revision = this.revision + 1
      for (const table of FINANCE_TABLES) {
        for (const row of request.tables[table] ?? []) {
          const id = isRecord(row) ? row.id : undefined
          if (typeof id !== "string")
            throw new StoreRejection("invalid", `${table}: row without id`)
          this.applyDoc(table, id, row, revision)
        }
      }
      for (const [key, value] of Object.entries(request.settings)) {
        this.applySetting(key, value, revision)
      }
      this.recordBatch(request.id, revision)
      return { epoch: this.epoch, revision }
    })
  }

  /** Empty the server copy (after a snapshot) under a new epoch. */
  wipe(deviceId: string, epoch: string): WriteResult {
    this.requireWriter(deviceId)
    if (epoch !== this.epoch) throw new StoreRejection("epoch", "The server copy was replaced.")
    this.snapshot("before-wipe")
    return this.transaction(() => {
      this.clearData()
      this.setMeta("epoch", randomUUID())
      const revision = this.revision + 1
      this.setMeta("revision", String(revision))
      return { epoch: this.epoch, revision }
    })
  }

  private clearData(): void {
    this.db.exec("DELETE FROM docs; DELETE FROM uniq; DELETE FROM settings;")
  }

  /** After restoring a snapshot file: revisions repeat, so every device must start over. */
  newEpoch(): string {
    const epoch = randomUUID()
    this.setMeta("epoch", epoch)
    return epoch
  }

  // ----------------------------------------------------------------- blobs

  missingBlobs(hashes: readonly string[]): string[] {
    const statement = this.db.prepare("SELECT 1 FROM blobs WHERE hash = ?")
    return hashes.filter((hash) => !statement.get(hash))
  }

  putBlob(hash: string, type: string, bytes: Uint8Array): void {
    const actual = createHash("sha256").update(bytes).digest("hex")
    if (actual !== hash) throw new StoreRejection("invalid", "The image does not match its hash.")
    this.db
      .prepare(
        "INSERT INTO blobs (hash, type, bytes, created) VALUES (?, ?, ?, ?) ON CONFLICT(hash) DO NOTHING",
      )
      .run(hash, type.slice(0, 100), bytes, this.now().toISOString())
  }

  blob(hash: string): { type: string; bytes: Uint8Array } | null {
    const row = this.db.prepare("SELECT type, bytes FROM blobs WHERE hash = ?").get(hash)
    if (!row || !(row.bytes instanceof Uint8Array)) return null
    return { type: String(row.type), bytes: row.bytes }
  }

  private referencedHashes(): Set<string> {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key = ? AND deleted = 0")
      .get(SIDECAR_KEY)
    const hashes = new Set<string>()
    if (!row || typeof row.value !== "string") return hashes
    try {
      const parsed: unknown = JSON.parse(row.value)
      if (!isRecord(parsed)) return hashes
      for (const refs of Object.values(parsed)) {
        if (!Array.isArray(refs)) continue
        for (const ref of refs)
          if (isRecord(ref) && typeof ref.hash === "string") hashes.add(ref.hash)
      }
    } catch {
      // An unreadable sidecar refers to nothing; nothing is deleted below until a day passes.
    }
    return hashes
  }

  /** Delete images no sidecar has referred to for a day (snapshots keep their own copies). */
  collectBlobs(): number {
    const referenced = this.referencedHashes()
    const now = this.now()
    const dayAgo = new Date(now.getTime() - 86_400_000).toISOString()
    let deleted = 0
    for (const row of this.db.prepare("SELECT hash, unreferenced FROM blobs").all()) {
      const hash = String(row.hash)
      if (referenced.has(hash)) {
        if (row.unreferenced !== null)
          this.db.prepare("UPDATE blobs SET unreferenced = NULL WHERE hash = ?").run(hash)
      } else if (row.unreferenced === null) {
        this.db
          .prepare("UPDATE blobs SET unreferenced = ? WHERE hash = ?")
          .run(now.toISOString(), hash)
      } else if (String(row.unreferenced) < dayAgo) {
        this.db.prepare("DELETE FROM blobs WHERE hash = ?").run(hash)
        deleted += 1
      }
    }
    return deleted
  }

  // ------------------------------------------------------------- snapshots

  snapshot(reason: string): string {
    mkdirSync(this.snapshotDir, { recursive: true, mode: 0o700 })
    const stamp = this.now()
      .toISOString()
      .replaceAll(":", "-")
      .replace(/\.\d+Z$/, "Z")
    const path = join(this.snapshotDir, `${stamp}-${reason.replaceAll(/[^a-z-]/g, "")}.sqlite`)
    rmSync(path, { force: true })
    this.db.prepare("VACUUM INTO ?").run(path)
    const files = readdirSync(this.snapshotDir)
      .filter((name) => name.endsWith(".sqlite"))
      .toSorted()
    for (const name of files.slice(0, Math.max(0, files.length - SNAPSHOTS_KEPT))) {
      rmSync(join(this.snapshotDir, name), { force: true })
    }
    return path
  }

  /** Once a day: a snapshot and image clean-up. Returns true when it ran. */
  dailyMaintenance(): boolean {
    const last = this.meta("last_daily")
    const now = this.now()
    if (last && now.getTime() - Date.parse(last) < 86_400_000) return false
    this.snapshot("daily")
    this.collectBlobs()
    this.setMeta("last_daily", now.toISOString())
    return true
  }

  // ---------------------------------------------------------------- export

  /** A v3 backup file, as the app's Settings → Backup writes it. */
  exportBackup(): Record<string, unknown> {
    const tables: Record<string, unknown[]> = {}
    for (const table of FINANCE_TABLES) tables[table] = []
    for (const row of this.db.prepare("SELECT tbl, json FROM docs WHERE deleted = 0").all()) {
      if (typeof row.json === "string") tables[String(row.tbl)]?.push(JSON.parse(row.json))
    }
    const settings: Record<string, string> = {}
    for (const row of this.db.prepare("SELECT key, value FROM settings WHERE deleted = 0").all()) {
      if (typeof row.value === "string") settings[String(row.key)] = row.value
    }
    const receipts = [...this.referencedHashes()].flatMap((hash) => {
      const blob = this.blob(hash)
      return blob
        ? [{ hash, type: blob.type, base64: Buffer.from(blob.bytes).toString("base64") }]
        : []
    })
    return {
      format: "budgetlens-backup",
      version: 3,
      exportedAt: this.now().toISOString(),
      ...tables,
      settings,
      ...(receipts.length > 0 ? { receipts } : {}),
    }
  }
}

function isFinanceTable(table: string): table is FinanceTable {
  return TABLES.has(table)
}

function validId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= MAX_ID_LENGTH
}

function validateOp(op: unknown): asserts op is BatchOp {
  if (!isRecord(op)) throw new StoreRejection("invalid", "An operation is not an object.")
  if (op.t === "doc") {
    if (typeof op.table !== "string" || !TABLES.has(op.table)) {
      throw new StoreRejection("invalid", `Unknown table ${String(op.table)}.`)
    }
    if (!validId(op.id)) throw new StoreRejection("invalid", "A row id is missing or too long.")
    if (op.value !== null && (!isRecord(op.value) || op.value.id !== op.id)) {
      throw new StoreRejection("invalid", "A row does not match its id.")
    }
    return
  }
  if (op.t === "set") {
    if (typeof op.key !== "string" || !SETTING_KEYS.has(op.key)) {
      throw new StoreRejection("invalid", `Unknown setting ${String(op.key)}.`)
    }
    if (op.value !== null && typeof op.value !== "string") {
      throw new StoreRejection("invalid", "A setting value is not text.")
    }
    return
  }
  throw new StoreRejection("invalid", "Unknown operation.")
}

function validateBatch(batch: unknown): asserts batch is BatchRequest {
  if (!isRecord(batch) || !validId(batch.id) || typeof batch.epoch !== "string") {
    throw new StoreRejection("invalid", "Malformed batch.")
  }
  if (typeof batch.baseRevision !== "number" || !Array.isArray(batch.ops)) {
    throw new StoreRejection("invalid", "Malformed batch.")
  }
  for (const op of batch.ops) validateOp(op)
}

function validateReplace(request: unknown): asserts request is ReplaceRequest {
  if (!isRecord(request) || !validId(request.id) || typeof request.epoch !== "string") {
    throw new StoreRejection("invalid", "Malformed upload.")
  }
  if (!isRecord(request.tables) || !isRecord(request.settings)) {
    throw new StoreRejection("invalid", "Malformed upload.")
  }
  for (const [table, rows] of Object.entries(request.tables)) {
    if (!TABLES.has(table) || !Array.isArray(rows)) {
      throw new StoreRejection("invalid", `Unknown table ${table}.`)
    }
    for (const row of rows) {
      if (!isRecord(row) || !validId(row.id))
        throw new StoreRejection("invalid", `${table}: bad row`)
    }
  }
  for (const [key, value] of Object.entries(request.settings)) {
    if (!SETTING_KEYS.has(key) || typeof value !== "string") {
      throw new StoreRejection("invalid", `Unknown setting ${key}.`)
    }
  }
}
