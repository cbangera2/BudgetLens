// @vitest-environment node
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { createServer, request as httpRequest, type Server } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { AppFiles } from "./app-files.ts"
import { createHandler, DEFAULT_LIMITS, type Handler } from "./http.ts"
import { SelfHostedStore } from "./store.ts"

const HOST = "budget.example.ts.net"
const ORIGIN = `https://${HOST}`
const OWNER = "owner@example.com"
const BUILD = "build-1"
const EDITOR = "device-editor-0001"
const VIEWER = "device-viewer-0001"
const MAIN = join(import.meta.dirname, "main.ts")

let dir: string
let store: SelfHostedStore
let handler: Handler
let server: Server
let port: number

interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  text: string
  json: () => Record<string, unknown>
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) throw new Error("not an object")
  return Object.fromEntries(Object.entries(value))
}

function writeBuild(root: string, id: string, asset: string): void {
  mkdirSync(join(root, "assets"), { recursive: true })
  writeFileSync(join(root, "version.json"), JSON.stringify({ id }))
  writeFileSync(
    join(root, "index.html"),
    "<!doctype html><html><head><title>t</title></head></html>",
  )
  writeFileSync(join(root, "assets", asset), "console.log(1)")
}

function call(
  method: string,
  path: string,
  options: { headers?: Record<string, string>; body?: unknown; raw?: Buffer } = {},
): Promise<Reply> {
  const body =
    options.raw ??
    (options.body === undefined ? undefined : Buffer.from(JSON.stringify(options.body)))
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: "127.0.0.1", port, method, path, headers: { ...options.headers } },
      (res) => {
        const chunks: Buffer[] = []
        res.on("data", (chunk: Buffer) => chunks.push(chunk))
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8")
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            json: () => asRecord(JSON.parse(text)),
          })
        })
      },
    )
    req.on("error", reject)
    req.end(body)
  })
}

function reads(device = VIEWER): Record<string, string> {
  return {
    Host: HOST,
    "Tailscale-User-Login": OWNER,
    "X-BudgetLens-Build": BUILD,
    "X-BudgetLens-Device": device,
  }
}

function writes(device = EDITOR): Record<string, string> {
  return {
    ...reads(device),
    Origin: ORIGIN,
    "Sec-Fetch-Site": "same-origin",
    "X-BudgetLens": "1",
    "Content-Type": "application/json",
  }
}

function claim(device = EDITOR) {
  const code = store.newClaimCode()
  return call("POST", "/api/claim", { headers: writes(device), body: { code, label: "Mac" } })
}

function batch(id: string, baseRevision: number, ops: unknown[], epoch = store.epoch) {
  return call("POST", "/api/batch", { headers: writes(), body: { id, epoch, baseRevision, ops } })
}

function wealthRow(id: string, date: string) {
  return { id, series: "netWorth", date, valueMinor: 1 }
}

async function start(limits = DEFAULT_LIMITS) {
  store = new SelfHostedStore(join(dir, "db.sqlite"), { snapshotDir: join(dir, "snapshots") })
  handler = createHandler(
    store,
    new AppFiles(join(dir, "build"), true),
    {
      owner: OWNER,
      hosts: [HOST],
      origin: ORIGIN,
    },
    limits,
  )
  server = createServer(handler)
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  const address = server.address()
  port = typeof address === "object" && address ? address.port : 0
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "budgetlens-server-"))
  writeBuild(join(dir, "build"), BUILD, "app-1.js")
  await start()
})

afterEach(async () => {
  handler.closeStreams()
  server.closeAllConnections()
  await new Promise((done) => server.close(done))
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

describe("access checks", () => {
  it("checks Host before identity on every kind of route", async () => {
    const forged = { ...reads(), Host: "attacker.example" }
    const paths = ["/", "/assets/app-1.js", "/api/session", `/api/events?build=${BUILD}`]
    const replies = await Promise.all(paths.map((path) => call("GET", path, { headers: forged })))
    expect(replies.map((reply) => reply.status)).toEqual([421, 421, 421, 421])
    expect(
      (await call("POST", "/api/claim", { headers: { ...writes(), Host: "x" }, body: {} })).status,
    ).toBe(421)
  })

  it("needs the owner's Tailscale identity, also for static files", async () => {
    const { "Tailscale-User-Login": _login, ...anonymous } = reads()
    expect((await call("GET", "/", { headers: anonymous })).status).toBe(401)
    const stranger = { ...reads(), "Tailscale-User-Login": "someone@example.com" }
    expect((await call("GET", "/", { headers: stranger })).status).toBe(403)
    expect((await call("GET", "/api/session", { headers: stranger })).status).toBe(403)
  })

  it("refuses writes without same-origin proof", async () => {
    await claim()
    const ok = writes()
    const cases: Array<[string, Record<string, string>, number]> = [
      ["origin", { ...ok, Origin: "https://attacker.example" }, 403],
      [
        "no origin",
        Object.fromEntries(Object.entries(ok).filter(([key]) => key !== "Origin")),
        403,
      ],
      ["cross-site", { ...ok, "Sec-Fetch-Site": "cross-site" }, 403],
      [
        "no fetch site",
        Object.fromEntries(Object.entries(ok).filter(([key]) => key !== "Sec-Fetch-Site")),
        403,
      ],
      [
        "no api header",
        Object.fromEntries(Object.entries(ok).filter(([key]) => key !== "X-BudgetLens")),
        403,
      ],
      ["form post", { ...ok, "Content-Type": "application/x-www-form-urlencoded" }, 415],
    ]
    const replies = await Promise.all(
      cases.map(([name, headers]) =>
        call("POST", "/api/batch", {
          headers,
          body: { id: `b-${name}`, epoch: store.epoch, baseRevision: 0, ops: [] },
        }),
      ),
    )
    expect(replies.map((reply, index) => [cases[index]?.[0], reply.status])).toEqual(
      cases.map(([name, , status]) => [name, status]),
    )
    expect(store.revision).toBe(0)
  })

  it("refuses another app build", async () => {
    const reply = await call("GET", "/api/session", {
      headers: { ...reads(), "X-BudgetLens-Build": "old" },
    })
    expect(reply.status).toBe(409)
    expect(reply.json()).toMatchObject({ error: "build", buildId: BUILD })
  })

  it("limits request sizes", async () => {
    handler.closeStreams()
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
    store.close()
    await start({ ...DEFAULT_LIMITS, batch: 1024 })
    await claim()
    const ops = Array.from({ length: 50 }, (_, index) => ({
      t: "doc",
      table: "budgets",
      id: `budget-${index}`,
      value: { id: `budget-${index}`, category: "x".repeat(20) },
    }))
    expect((await batch("big", 0, ops)).status).toBe(413)
  })

  it("sends security headers and no CORS headers", async () => {
    const reply = await call("GET", "/", { headers: reads() })
    expect(reply.headers["content-security-policy"]).toContain("frame-ancestors 'none'")
    expect(reply.headers["x-content-type-options"]).toBe("nosniff")
    expect(reply.headers["access-control-allow-origin"]).toBeUndefined()
  })
})

describe("static app", () => {
  it("marks the shell for server mode and serves assets", async () => {
    const shell = await call("GET", "/transactions", { headers: reads() })
    expect(shell.text).toContain('<meta name="budgetlens-server" content="1" />')
    expect(shell.headers["cache-control"]).toBe("no-cache")
    const asset = await call("GET", "/assets/app-1.js", { headers: reads() })
    expect(asset.status).toBe(200)
    expect(asset.headers["cache-control"]).toContain("immutable")
  })

  it("never leaves the build directory", async () => {
    writeFileSync(join(dir, "secret.txt"), "secret")
    const paths = [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/assets/..%2f..%2fsecret.txt",
      "/missing.js",
    ]
    const replies = await Promise.all(paths.map((path) => call("GET", path, { headers: reads() })))
    for (const reply of replies) {
      expect(reply.text).not.toContain("secret")
      expect(reply.status).not.toBe(200)
    }
  })

  it("switches builds through the current symlink and keeps old assets reachable", () => {
    const app = join(dir, "app")
    writeBuild(join(app, "builds", "one"), "one", "old.js")
    writeBuild(join(app, "builds", "two"), "two", "new.js")
    symlinkSync(join(app, "builds", "one"), join(app, "current"))
    const files = new AppFiles(app)
    expect(files.current().id).toBe("one")
    rmSync(join(app, "current"))
    symlinkSync(join(app, "builds", "two"), join(app, "current"))
    expect(files.current().id).toBe("two")
    expect(files.resolve("/assets/old.js")).toContain(join("builds", "one"))
    expect(files.resolve("/version.json")).toContain(join("builds", "two"))
  })
})

describe("the editor", () => {
  it("is designated with a one-time claim code, one device at a time", async () => {
    const wrong = await call("POST", "/api/claim", {
      headers: writes(),
      body: { code: "NOPE-NOPE-NOPE" },
    })
    expect(wrong.status).toBe(403)
    const code = store.newClaimCode()
    const first = await call("POST", "/api/claim", { headers: writes(), body: { code } })
    expect(first.json()).toMatchObject({ role: "writer", hasWriter: true })
    const reuse = await call("POST", "/api/claim", { headers: writes(VIEWER), body: { code } })
    expect(reuse.json()).toMatchObject({ error: "writer-exists" })
    const second = await claim(VIEWER)
    expect(second.json()).toMatchObject({ error: "writer-exists" })
    const session = await call("GET", "/api/session", { headers: reads(VIEWER) })
    expect(session.json()).toMatchObject({ role: "viewer", hasWriter: true })
  })

  it("hands over only after everything is sent", async () => {
    await claim()
    await batch("b1", 0, [{ t: "set", key: "budgetlens.privacy.v1", value: "on" }])
    const early = await call("POST", "/api/release", { headers: writes(), body: { revision: 0 } })
    expect(early.json()).toMatchObject({ error: "revision", revision: 1 })
    const viewer = await call("POST", "/api/release", {
      headers: writes(VIEWER),
      body: { revision: 1 },
    })
    expect(viewer.status).toBe(403)
    const done = await call("POST", "/api/release", { headers: writes(), body: { revision: 1 } })
    expect(done.json()).toMatchObject({ role: "viewer", hasWriter: false })
    expect((await claim(VIEWER)).json()).toMatchObject({ role: "writer" })
    // The old editor's writes are refused from now on.
    expect((await batch("b2", 1, [])).json()).toMatchObject({ error: "not-writer" })
  })
})

describe("batches", () => {
  beforeEach(async () => {
    await claim()
  })

  it("refuses writes from anything but the editor", async () => {
    const reply = await call("POST", "/api/batch", {
      headers: writes(VIEWER),
      body: { id: "v", epoch: store.epoch, baseRevision: 0, ops: [] },
    })
    expect(reply.status).toBe(403)
    expect(reply.json()).toMatchObject({ error: "not-writer" })
  })

  it("applies in order and answers retries with the first result", async () => {
    const ops = [
      { t: "doc", table: "budgets", id: "b", value: { id: "b", category: "Food" } },
      { t: "set", key: "budgetlens.paycheck-plans.v1", value: "[]" },
    ]
    const first = await batch("batch-1", 0, ops)
    expect(first.json()).toMatchObject({ revision: 1 })
    const retry = await batch("batch-1", 0, ops)
    expect(retry.json()).toMatchObject({ revision: 1, duplicate: true })
    expect(store.revision).toBe(1)
    expect((await batch("batch-2", 0, [])).json()).toMatchObject({ error: "revision", revision: 1 })
    expect((await batch("batch-3", 1, [], "old-epoch")).json()).toMatchObject({ error: "epoch" })
  })

  it("keeps unique indexes and applies nothing of a batch that breaks one", async () => {
    await batch("a", 0, [
      { t: "doc", table: "wealth", id: "w1", value: wealthRow("w1", "2026-01-01") },
    ])
    const clash = await batch("b", 1, [
      { t: "doc", table: "budgets", id: "x", value: { id: "x" } },
      { t: "doc", table: "wealth", id: "w2", value: wealthRow("w2", "2026-01-01") },
    ])
    expect(clash.status).toBe(409)
    expect(clash.json()).toMatchObject({ error: "constraint" })
    expect(store.changes(0, null).docs.map((doc) => doc.id)).toEqual(["w1"])
    // A row may take a key another row gives up in the same batch.
    const move = await batch("c", 1, [
      { t: "doc", table: "wealth", id: "w1", value: wealthRow("w1", "2026-02-01") },
      { t: "doc", table: "wealth", id: "w2", value: wealthRow("w2", "2026-01-01") },
    ])
    expect(move.json()).toMatchObject({ revision: 2 })
  })

  it("refuses rows for unknown tables, mismatched ids and unknown settings", async () => {
    const ops = [
      { t: "doc", table: "secrets", id: "a", value: { id: "a" } },
      { t: "doc", table: "budgets", id: "a", value: { id: "b" } },
      { t: "set", key: "budgetlens.app-lock.v1", value: "x" },
    ]
    const replies = await Promise.all(ops.map((op, index) => batch(`bad-${index}`, 0, [op])))
    expect(replies.map((reply) => reply.status)).toEqual([400, 400, 400])
  })

  it("serves changes with tombstones, and a full copy for another epoch", async () => {
    await batch("1", 0, [
      { t: "doc", table: "budgets", id: "a", value: { id: "a" } },
      { t: "doc", table: "budgets", id: "b", value: { id: "b" } },
    ])
    await batch("2", 1, [
      { t: "doc", table: "budgets", id: "a", value: null },
      { t: "set", key: "budgetlens.privacy.v1", value: "on" },
    ])
    const since1 = (
      await call("GET", `/api/changes?since=1&epoch=${store.epoch}`, { headers: reads() })
    ).json()
    expect(since1).toMatchObject({
      revision: 2,
      full: false,
      docs: [{ table: "budgets", id: "a", value: null }],
      settings: [{ key: "budgetlens.privacy.v1", value: "on" }],
    })
    const other = (
      await call("GET", "/api/changes?since=1&epoch=other", { headers: reads() })
    ).json()
    expect(other).toMatchObject({ full: true, docs: [{ id: "b" }] })
  })

  it("tells open event streams about every change", async () => {
    const events: string[] = []
    const stream = httpRequest({
      host: "127.0.0.1",
      port,
      path: `/api/events?build=${BUILD}`,
      headers: reads(),
    })
    const opened = new Promise<void>((done) => {
      stream.on("response", (res) => {
        res.on("data", (chunk: Buffer) => {
          events.push(chunk.toString())
          done()
        })
      })
    })
    stream.end()
    await opened
    await batch("e", 0, [])
    await expect.poll(() => events.join("")).toContain('"revision":1')
    stream.destroy()
  })
})

describe("replacing and wiping", () => {
  beforeEach(async () => {
    await claim()
    await batch("1", 0, [{ t: "doc", table: "budgets", id: "old", value: { id: "old" } }])
  })

  it("replaces the whole copy under a new epoch, after a snapshot", async () => {
    const before = store.epoch
    const body = {
      id: "replace-1",
      epoch: before,
      tables: { budgets: [{ id: "new" }] },
      settings: { "budgetlens.privacy.v1": "on" },
    }
    const reply = await call("POST", "/api/replace", { headers: writes(), body })
    expect(reply.status).toBe(200)
    expect(store.epoch).not.toBe(before)
    expect(store.changes(0, null).docs.map((doc) => doc.id)).toEqual(["new"])
    expect(
      readdirSync(join(dir, "snapshots")).some((name) => name.includes("before-replace")),
    ).toBe(true)
    const retry = await call("POST", "/api/replace", { headers: writes(), body })
    expect(retry.json()).toMatchObject({ duplicate: true, epoch: store.epoch })
    const stale = await call("POST", "/api/replace", {
      headers: writes(),
      body: { ...body, id: "r2" },
    })
    expect(stale.json()).toMatchObject({ error: "epoch" })
  })

  it("wipes the copy after a snapshot", async () => {
    const before = store.epoch
    const viewer = await call("POST", "/api/wipe", {
      headers: writes(VIEWER),
      body: { epoch: before },
    })
    expect(viewer.status).toBe(403)
    const reply = await call("POST", "/api/wipe", { headers: writes(), body: { epoch: before } })
    expect(reply.status).toBe(200)
    expect(store.isEmpty()).toBe(true)
    expect(store.epoch).not.toBe(before)
    expect(readdirSync(join(dir, "snapshots")).some((name) => name.includes("before-wipe"))).toBe(
      true,
    )
  })
})

describe("receipt images", () => {
  const bytes = Buffer.from("image bytes")
  const hash = createHash("sha256").update(bytes).digest("hex")
  const put = (device: string, body: Buffer, name = hash) =>
    call("PUT", `/api/blobs/${name}`, {
      headers: { ...writes(device), "Content-Type": "image/png" },
      raw: body,
    })

  it("stores images under their hash, from the editor only", async () => {
    await claim()
    expect((await put(VIEWER, bytes)).status).toBe(403)
    expect((await put(EDITOR, Buffer.from("other"))).status).toBe(400)
    const missing = await call("POST", "/api/blobs/missing", {
      headers: writes(),
      body: { hashes: [hash] },
    })
    expect(missing.json()).toEqual({ missing: [hash] })
    expect((await put(EDITOR, bytes)).status).toBe(200)
    const image = await call("GET", `/api/blobs/${hash}`, { headers: reads() })
    expect(image.text).toBe("image bytes")
    expect(image.headers["content-type"]).toBe("image/png")
  })
})

describe("command line", () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [MAIN, ...args], { encoding: "utf8", timeout: 30_000 })

  it("initialises, restores with a new epoch and exports a v3 backup", () => {
    const data = join(dir, "data")
    const init = run("init", "--data", data, "--owner", OWNER, "--host", HOST)
    expect(init.stderr).toBe("")
    expect(init.status).toBe(0)
    expect(init.stdout).toMatch(/Claim code .*: [A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/)
    expect(statSync(data).mode & 0o777).toBe(0o700)
    expect(statSync(join(data, "config.json")).mode & 0o777).toBe(0o600)

    const snapshot = run("snapshot", "--data", data).stdout.trim()
    const status = (): Record<string, unknown> =>
      asRecord(JSON.parse(run("status", "--data", data).stdout))
    const epoch = status().epoch
    const restored = run("restore", "--data", data, snapshot)
    expect(restored.stderr).toBe("")
    expect(restored.status).toBe(0)
    expect(status().epoch).not.toBe(epoch)

    const exported = asRecord(JSON.parse(run("export", "--data", data).stdout))
    expect(exported).toMatchObject({ format: "budgetlens-backup", version: 3, transactions: [] })
  })

  it("serves on an owner-only Unix socket", async () => {
    const data = join(dir, "data")
    run("init", "--data", data, "--owner", OWNER, "--host", HOST)
    const child = spawn(
      process.execPath,
      [MAIN, "serve", "--data", data, "--app", join(dir, "build")],
      {
        stdio: ["ignore", "pipe", "pipe"],
      },
    )
    try {
      await new Promise<void>((done, reject) => {
        child.stdout.on("data", (chunk: Buffer) => {
          if (chunk.toString().includes("serving build")) done()
        })
        child.once("exit", () => reject(new Error("server exited")))
      })
      const socket = join(data, "budgetlens.sock")
      expect(statSync(socket).mode & 0o777).toBe(0o600)
      const reply = await new Promise<number>((done, reject) => {
        const req = httpRequest(
          { socketPath: socket, path: "/api/session", headers: reads() },
          (res) => {
            res.resume()
            done(res.statusCode ?? 0)
          },
        )
        req.on("error", reject)
        req.end()
      })
      expect(reply).toBe(200)
    } finally {
      const exited = new Promise((done) => child.once("exit", done))
      child.kill("SIGTERM")
      await exited
    }
  }, 30_000)
})
