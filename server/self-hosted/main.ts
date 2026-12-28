// budgetlens-server: the optional self-hosted database for BudgetLens.
//
//   node server/self-hosted/main.ts <command> --data <dir> [options]
//
// Commands:
//   init --owner <login> --host <name.tailnet.ts.net> [--origin <url>]
//                       create the data folder and print a claim code
//   serve [--socket <path> | --tcp 127.0.0.1:<port>] [--app <build dir>]
//                       run the server (default: Unix socket <data>/budgetlens.sock)
//   claim-code          print a new one-time code for "Make this device the editor"
//   release-writer      clear the editor (for a lost device)
//   status              print epoch, revision and editor
//   snapshot            write a snapshot now
//   restore <file>      replace the database with a snapshot (server stopped)
//   export [--out <f>]  write a BudgetLens v3 backup file

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { createServer, type Server } from "node:http"
import { connect } from "node:net"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { AppFiles } from "./app-files.ts"
import { createHandler, type ServerConfig } from "./http.ts"
import { SelfHostedStore } from "./store.ts"

const USAGE = readFileSync(new URL(import.meta.url), "utf8")
  .split("\n")
  .filter((line) => line.startsWith("//"))
  .map((line) => line.replace(/^\/\/ ?/, ""))
  .join("\n")

interface Paths {
  data: string
  config: string
  database: string
  snapshots: string
  socket: string
  pid: string
  app: string
}

function paths(data: string): Paths {
  const root = resolve(data)
  return {
    data: root,
    config: join(root, "config.json"),
    database: join(root, "budgetlens.sqlite"),
    snapshots: join(root, "snapshots"),
    socket: join(root, "budgetlens.sock"),
    pid: join(root, "server.pid"),
    app: join(root, "app"),
  }
}

function fail(message: string): never {
  console.error(`budgetlens-server: ${message}`)
  process.exit(1)
}

function readConfig(path: string): ServerConfig {
  if (!existsSync(path)) fail(`no config at ${path}; run init first`)
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"))
  const get = (key: string): unknown =>
    typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, key) : undefined
  const owner = get("owner")
  const hosts = get("hosts")
  const origin = get("origin")
  if (typeof owner !== "string" || !Array.isArray(hosts) || typeof origin !== "string") {
    fail(`${path} is not a valid config`)
  }
  return { owner, hosts: hosts.map(String), origin }
}

function openStore(p: Paths): SelfHostedStore {
  return new SelfHostedStore(p.database, { snapshotDir: p.snapshots })
}

function serverRunning(p: Paths): boolean {
  if (!existsSync(p.pid)) return false
  const pid = Number(readFileSync(p.pid, "utf8"))
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function socketInUse(path: string): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect(path)
    socket.once("connect", () => {
      socket.destroy()
      done(true)
    })
    socket.once("error", () => done(false))
  })
}

function ensurePrivateDirectory(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  if ((statSync(path).mode & 0o077) !== 0) {
    console.warn(`budgetlens-server: tightening permissions on ${path} to 0700`)
    chmodSync(path, 0o700)
  }
}

async function serve(p: Paths, options: { socket?: string; tcp?: string; app?: string }) {
  ensurePrivateDirectory(p.data)
  const config = readConfig(p.config)
  if (serverRunning(p)) fail("a server is already running for this data folder")
  const store = openStore(p)
  const app = new AppFiles(options.app ? resolve(options.app) : p.app, Boolean(options.app))
  const build = app.current()
  const handler = createHandler(store, app, config)
  const server: Server = createServer(handler)
  server.headersTimeout = 30_000
  server.requestTimeout = 10 * 60_000

  let listening: string
  if (options.tcp) {
    const match = /^(127\.0\.0\.1|localhost|\[::1\]):(\d+)$/.exec(options.tcp)
    if (!match) fail("--tcp only accepts a loopback address, e.g. 127.0.0.1:8787")
    const host = match[1] === "[::1]" ? "::1" : (match[1] ?? "127.0.0.1")
    await new Promise<void>((done) => server.listen(Number(match[2]), host, done))
    listening = `http://${options.tcp}`
    console.warn(
      "budgetlens-server: listening on TCP. Any local user or process can reach it and forge " +
        "identity headers; prefer the Unix socket.",
    )
  } else {
    const socketPath = resolve(options.socket ?? p.socket)
    if (existsSync(socketPath)) {
      if (await socketInUse(socketPath)) fail(`${socketPath} is in use`)
      rmSync(socketPath)
    }
    // Created owner-only from the start, then made explicit.
    const previous = process.umask(0o177)
    await new Promise<void>((done) => server.listen(socketPath, done))
    process.umask(previous)
    chmodSync(socketPath, 0o600)
    listening = `unix:${socketPath}`
  }
  writeFileSync(p.pid, String(process.pid), { mode: 0o600 })
  console.log(`budgetlens-server: serving build ${build.id.slice(0, 12)} on ${listening}`)
  console.log(`budgetlens-server: allowed hosts ${config.hosts.join(", ")}`)

  const maintenance = () => {
    try {
      store.dailyMaintenance()
    } catch (error) {
      console.error("budgetlens-server: daily snapshot failed", error)
    }
  }
  maintenance()
  const timer = setInterval(maintenance, 60 * 60_000)

  const stop = () => {
    clearInterval(timer)
    handler.closeStreams()
    server.close(() => {
      store.close()
      rmSync(p.pid, { force: true })
      if (!options.tcp) rmSync(resolve(options.socket ?? p.socket), { force: true })
      process.exit(0)
    })
    server.closeAllConnections()
  }
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      data: { type: "string" },
      owner: { type: "string" },
      host: { type: "string", multiple: true },
      origin: { type: "string" },
      socket: { type: "string" },
      tcp: { type: "string" },
      app: { type: "string" },
      out: { type: "string" },
      help: { type: "boolean" },
    },
  })
  const [command, argument] = positionals
  if (values.help || !command) {
    console.log(USAGE)
    return
  }
  if (!values.data) fail("--data <dir> is required")
  const p = paths(values.data)

  switch (command) {
    case "init": {
      if (!values.owner || !values.host?.length) fail("init needs --owner and --host")
      ensurePrivateDirectory(p.data)
      const hosts = values.host
      const config: ServerConfig = {
        owner: values.owner,
        hosts,
        origin: values.origin ?? `https://${hosts[0]}`,
      }
      writeFileSync(p.config, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
      const store = openStore(p)
      const code = store.newClaimCode()
      store.close()
      console.log(`Created ${p.data}`)
      console.log(`Claim code (open BudgetLens on the Mac, Settings → Server): ${code}`)
      return
    }
    case "serve":
      return serve(p, { socket: values.socket, tcp: values.tcp, app: values.app })
    case "claim-code": {
      const store = openStore(p)
      if (store.writer) console.log("Note: a device already edits; release it first to claim.")
      console.log(store.newClaimCode())
      store.close()
      return
    }
    case "release-writer": {
      const store = openStore(p)
      store.clearWriter()
      store.close()
      console.log("No device edits now. Claim with a new code from claim-code.")
      return
    }
    case "status": {
      const store = openStore(p)
      console.log(
        JSON.stringify(
          {
            epoch: store.epoch,
            revision: store.revision,
            hasEditor: store.writer !== null,
            empty: store.isEmpty(),
            running: serverRunning(p),
          },
          null,
          2,
        ),
      )
      store.close()
      return
    }
    case "snapshot": {
      const store = openStore(p)
      console.log(store.snapshot("manual"))
      store.close()
      return
    }
    case "restore": {
      if (!argument) fail("restore needs a snapshot file")
      if (serverRunning(p)) fail("stop the server first")
      const source = resolve(argument)
      if (!existsSync(source)) fail(`${source} does not exist`)
      const current = openStore(p)
      const saved = current.snapshot("before-restore")
      current.close()
      for (const suffix of ["", "-wal", "-shm"]) rmSync(`${p.database}${suffix}`, { force: true })
      copyFileSync(source, p.database)
      const restored = openStore(p)
      // Revision numbers repeat after a restore; a new epoch makes every device notice.
      const epoch = restored.newEpoch()
      restored.close()
      console.log(`Restored ${source} (previous copy saved as ${saved}); new epoch ${epoch}`)
      return
    }
    case "export": {
      const store = openStore(p)
      const text = `${JSON.stringify(store.exportBackup(), null, 2)}\n`
      store.close()
      if (values.out) writeFileSync(values.out, text, { mode: 0o600 })
      else process.stdout.write(text)
      return
    }
    default:
      fail(`unknown command ${command}\n\n${USAGE}`)
  }
}

void main()
