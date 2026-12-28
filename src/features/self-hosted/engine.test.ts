// The sync engine against a real self-hosted server process.
import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import Dexie from "dexie"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"

import { BudgetLensDatabase } from "@/db/database"
import type { BudgetGoal, WealthSnapshot } from "@/domain/models"

import { captureMiddleware, installSettingsCapture, type OutboxRecord } from "./capture"
import { SelfHostedClient } from "./client"
import { SyncEngine } from "./engine"
import { ROLE_KEY, setModeForTests } from "./mode"
import { readState } from "./replica"
import { resetRoleForTests } from "./role"
import { syncStatus } from "./status"

const MAIN = resolve(__dirname, "../../../server/self-hosted/main.ts")
const OWNER = "owner@example.com"
const RULES = "budgetlens.transaction-rules.v1"

let root: string
let data: string
let port: number
let child: ChildProcess | null = null
let counter = 0

function cli(...args: string[]): string {
  const result = spawnSync(process.execPath, [MAIN, ...args, "--data", data], {
    encoding: "utf8",
    timeout: 30_000,
  })
  if (result.status !== 0) throw new Error(result.stderr)
  return result.stdout.trim()
}

function claimCode(): string {
  return cli("claim-code").split("\n").at(-1) ?? ""
}

async function freePort(): Promise<number> {
  return new Promise((done) => {
    const server = createServer()
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      server.close(() => done(typeof address === "object" && address ? address.port : 0))
    })
  })
}

async function startServer(): Promise<void> {
  const proc = spawn(
    process.execPath,
    [MAIN, "serve", "--data", data, "--tcp", `127.0.0.1:${port}`, "--app", join(root, "build")],
    { stdio: ["ignore", "pipe", "pipe"] },
  )
  child = proc
  await new Promise<void>((done, reject) => {
    proc.stdout?.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("serving build")) done()
    })
    proc.once("exit", () => reject(new Error("server exited")))
  })
}

async function stopServer(): Promise<void> {
  if (!child) return
  const proc = child
  child = null
  const exited = new Promise((done) => proc.once("exit", done))
  proc.kill("SIGTERM")
  await exited
}

/** What `tailscale serve` and the browser add to every same-origin request. */
const browserFetch: typeof fetch = (input, init = {}) => {
  const headers = new Headers(init.headers)
  headers.set("Tailscale-User-Login", OWNER)
  headers.set("Origin", `http://127.0.0.1:${port}`)
  headers.set("Sec-Fetch-Site", "same-origin")
  return fetch(input, { ...init, headers })
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input
  return input instanceof URL ? input.href : input.url
}

function base(): string {
  return `http://127.0.0.1:${port}`
}

function budget(id: string, category = "Food"): BudgetGoal {
  return { id, category, amountMinor: 100, period: "monthly", createdAt: "x", updatedAt: "x" }
}

function wealth(id: string, date: string): WealthSnapshot {
  return {
    id,
    series: "netWorth",
    date,
    valueMinor: 1,
    importBatchId: "b",
    fingerprint: id,
    createdAt: "x",
  }
}

let db: BudgetLensDatabase
let engine: SyncEngine
let uninstall: () => void

async function device(role: "writer" | "viewer", fetcher: typeof fetch = browserFetch) {
  localStorage.setItem(ROLE_KEY, role)
  resetRoleForTests()
  counter += 1
  db = new BudgetLensDatabase(`engine-test-${counter}`, { sync: true })
  db.use(captureMiddleware())
  uninstall = installSettingsCapture(localStorage, db)
  await db.open()
  engine = new SyncEngine({ db, storage: localStorage, fetch: fetcher, base: base(), live: false })
  await engine.start()
}

/** Another device, talking to the server directly. */
async function otherEditor(): Promise<SelfHostedClient> {
  const client = new SelfHostedClient({
    deviceId: `other-device-${counter}`,
    base: base(),
    fetch: browserFetch,
  })
  await client.claim(claimCode(), "Other")
  return client
}

async function serverDocs(): Promise<string[]> {
  const client = new SelfHostedClient({
    deviceId: "reader-device-1",
    base: base(),
    fetch: browserFetch,
  })
  const copy = await client.changes(0, null)
  return copy.docs.map((doc) => `${doc.table}/${doc.id}`).toSorted()
}

async function outbox(): Promise<OutboxRecord[]> {
  return db.table<OutboxRecord>("_outbox").toArray()
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "budgetlens-engine-"))
  mkdirSync(join(root, "build", "assets"), { recursive: true })
  writeFileSync(join(root, "build", "version.json"), JSON.stringify({ id: __BUILD_ID__ }))
  writeFileSync(join(root, "build", "index.html"), "<html><head></head></html>")
  port = await freePort()
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

beforeEach(async () => {
  setModeForTests("server")
  localStorage.clear()
  data = join(root, `data-${Date.now()}-${Math.random()}`)
  spawnSync(
    process.execPath,
    [
      MAIN,
      "init",
      "--data",
      data,
      "--owner",
      OWNER,
      "--host",
      `127.0.0.1:${port}`,
      "--origin",
      base(),
    ],
    { encoding: "utf8" },
  )
  await startServer()
})

afterEach(async () => {
  engine?.stop()
  uninstall?.()
  db?.close()
  if (db) await Dexie.delete(db.name)
  await stopServer()
  setModeForTests(null)
  resetRoleForTests()
  localStorage.clear()
}, 30_000)

describe("the editor", () => {
  it("sends each change once, in order, after claiming", async () => {
    await device("viewer")
    await engine.claim(claimCode())
    await db.budgets.put(budget("seed"))
    await db.budgets.put(budget("second"))
    localStorage.setItem(RULES, "[]")
    await db.budgets.delete("seed")
    await engine.sync()
    expect(await serverDocs()).toEqual(["budgets/second"])
    expect(await outbox()).toEqual([])
    expect((await readState(db)).revision).toBe(4)
  }, 30_000)

  it("uploads a copy that belongs to no server to an empty server", async () => {
    await device("viewer")
    await engine.claim(claimCode())
    // As after a reset with data restored while the server was away.
    await db.transaction("rw", [db.budgets, db.table("_sync")], async () => {
      await db.budgets.put(budget("offline"))
      await db.table("_sync").update("state", { epoch: null })
    })
    await engine.sync()
    expect(await serverDocs()).toEqual(["budgets/offline"])
    expect((await readState(db)).epoch).not.toBeNull()
  }, 30_000)

  it("resends a batch whose answer was lost, and the server applies it once", async () => {
    let dropNext = false
    const flaky: typeof fetch = async (input, init) => {
      const response = await browserFetch(input, init)
      if (dropNext && urlOf(input).endsWith("/api/batch")) {
        dropNext = false
        throw new TypeError("connection reset")
      }
      return response
    }
    await device("viewer", flaky)
    await engine.claim(claimCode())
    const before = (await readState(db)).revision
    dropNext = true
    await db.budgets.put(budget("once"))
    await engine.sync()
    expect(syncStatus().online).toBe(false)
    expect((await outbox()).length).toBe(1)
    await engine.sync()
    expect(await outbox()).toEqual([])
    expect((await readState(db)).revision).toBe(before + 1)
  }, 30_000)

  it("stops and keeps its changes when it is no longer the editor, and resumes after a new claim", async () => {
    await device("viewer")
    await engine.claim(claimCode())
    cli("release-writer")
    await db.budgets.put(budget("kept"))
    await engine.sync()
    expect((await readState(db)).blocked?.reason).toBe("not-writer")
    expect((await outbox()).length).toBe(1)
    expect(await db.budgets.get("kept")).toBeDefined()

    await engine.claim(claimCode())
    expect(await serverDocs()).toEqual(["budgets/kept"])
    expect(await outbox()).toEqual([])
  }, 30_000)

  it("notices a restored server and lets the user choose which copy wins", async () => {
    await device("viewer")
    await engine.claim(claimCode())
    await db.budgets.put(budget("before-snapshot"))
    await engine.sync()
    const snapshot = cli("snapshot")
    await db.budgets.put(budget("after-snapshot"))
    await engine.sync()

    await stopServer()
    cli("restore", snapshot)
    await startServer()

    await db.budgets.put(budget("while-restored"))
    await engine.sync()
    expect((await readState(db)).blocked?.reason).toBe("epoch")
    // The restored server was not overwritten, and this device lost nothing.
    expect(await serverDocs()).toEqual(["budgets/before-snapshot"])
    expect((await db.budgets.toArray()).map((row) => row.id).toSorted()).toEqual([
      "after-snapshot",
      "before-snapshot",
      "while-restored",
    ])

    await engine.replaceServerCopy()
    expect(await serverDocs()).toEqual([
      "budgets/after-snapshot",
      "budgets/before-snapshot",
      "budgets/while-restored",
    ])
    expect(await outbox()).toEqual([])
    expect((await readState(db)).blocked).toBeNull()
  }, 60_000)

  it("asks before mixing its own data with a server that already has data", async () => {
    const other = await otherEditor()
    const session = await other.session()
    await other.batch({
      id: "other-1",
      epoch: session.epoch,
      baseRevision: session.revision,
      ops: [{ t: "doc", table: "budgets", id: "theirs", value: budget("theirs") }],
    })
    await other.release(session.revision + 1)

    await device("viewer")
    await db.transaction("rw", [db.budgets, db.table("_sync")], () =>
      db.budgets.put(budget("mine")),
    )
    // A viewer pull would replace "mine"; it belongs to no server epoch, so keep it out of it.
    await db.table("_sync").update("state", { epoch: null })
    await engine.claim(claimCode())
    expect((await readState(db)).blocked?.reason).toBe("local-differs")
    expect(await serverDocs()).toEqual(["budgets/theirs"])
  }, 30_000)
})

describe("a viewer", () => {
  it("loads the server copy, then applies changes, unique-key moves and settings", async () => {
    const other = await otherEditor()
    let session = await other.session()
    await other.batch({
      id: "1",
      epoch: session.epoch,
      baseRevision: session.revision,
      ops: [
        { t: "doc", table: "wealth", id: "w1", value: wealth("w1", "2026-01-01") },
        { t: "set", key: RULES, value: '["first"]' },
      ],
    })
    await device("viewer")
    expect((await db.wealth.toArray()).map((row) => row.id)).toEqual(["w1"])
    expect(localStorage.getItem(RULES)).toBe('["first"]')

    session = await other.session()
    await other.batch({
      id: "2",
      epoch: session.epoch,
      baseRevision: session.revision,
      ops: [
        { t: "doc", table: "wealth", id: "w1", value: wealth("w1", "2026-02-01") },
        { t: "doc", table: "wealth", id: "w2", value: wealth("w2", "2026-01-01") },
        { t: "set", key: RULES, value: null },
      ],
    })
    await engine.sync()
    const rows = await db.wealth.toArray()
    expect(rows.map((row) => `${row.id}:${row.date}`).toSorted()).toEqual([
      "w1:2026-02-01",
      "w2:2026-01-01",
    ])
    expect(localStorage.getItem(RULES)).toBeNull()
    // Nothing a viewer applies is ever sent back.
    expect(await outbox()).toEqual([])
  }, 30_000)

  it("falls back to one full reload when a pull does not apply", async () => {
    const other = await otherEditor()
    let session = await other.session()
    await other.batch({
      id: "1",
      epoch: session.epoch,
      baseRevision: session.revision,
      ops: [{ t: "doc", table: "wealth", id: "w1", value: wealth("w1", "2026-01-01") }],
    })
    await device("viewer")
    // Corrupt this copy: a stray row holding the key the next change needs.
    await db.transaction("rw", [db.wealth, db.table("_sync")], () =>
      db.wealth.put(wealth("stray", "2026-03-01")),
    )
    session = await other.session()
    await other.batch({
      id: "2",
      epoch: session.epoch,
      baseRevision: session.revision,
      ops: [{ t: "doc", table: "wealth", id: "w2", value: wealth("w2", "2026-03-01") }],
    })
    await engine.sync()
    expect((await db.wealth.toArray()).map((row) => row.id).toSorted()).toEqual(["w1", "w2"])
    expect((await readState(db)).blocked).toBeNull()
  }, 30_000)

  it("keeps its previous copy when a full load cannot be applied", async () => {
    const other = await otherEditor()
    const session = await other.session()
    await other.batch({
      id: "1",
      epoch: session.epoch,
      baseRevision: session.revision,
      ops: [
        { t: "doc", table: "budgets", id: "b", value: budget("b") },
        { t: "set", key: RULES, value: '["kept"]' },
      ],
    })
    await device("viewer")
    expect(await db.budgets.count()).toBe(1)

    // A server answer that cannot be stored (two rows on one unique key).
    const broken: typeof fetch = async (input, init) => {
      const response = await browserFetch(input, init)
      if (!urlOf(input).includes("/api/changes")) return response
      const body: unknown = await response.json()
      return Response.json({
        ...(typeof body === "object" ? body : {}),
        epoch: "another-epoch",
        full: true,
        docs: [
          { table: "wealth", id: "x", value: wealth("x", "2026-01-01") },
          { table: "wealth", id: "y", value: wealth("y", "2026-01-01") },
        ],
        settings: [{ key: RULES, value: '["replaced"]' }],
      })
    }
    engine.stop()
    engine = new SyncEngine({ db, storage: localStorage, fetch: broken, base: base(), live: false })
    await db.table("_sync").update("state", { epoch: "stale" })
    await engine.start()
    expect((await readState(db)).blocked?.reason).toBe("apply-failed")
    expect(await db.budgets.count()).toBe(1)
    expect(await db.wealth.count()).toBe(0)
    expect(localStorage.getItem(RULES)).toBe('["kept"]')
  }, 30_000)

  it("never sends anything when the device is reset", async () => {
    const other = await otherEditor()
    const session = await other.session()
    await other.batch({
      id: "1",
      epoch: session.epoch,
      baseRevision: session.revision,
      ops: [{ t: "doc", table: "budgets", id: "b", value: budget("b") }],
    })
    await device("viewer")
    const before = (await other.session()).revision
    await engine.resetThisDevice()
    expect((await other.session()).revision).toBe(before)
    expect(await db.budgets.count()).toBe(1)
  }, 30_000)
})
