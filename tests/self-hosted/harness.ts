// A real self-hosted server for browser tests: the production build, the
// server on its Unix socket, and a small proxy in front of it that adds the
// Tailscale identity header the way `tailscale serve` does (and strips any copy
// the client sends).

import { type ChildProcess, execFileSync, spawn } from "node:child_process"
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { createServer, request, type Server } from "node:http"
import type { Socket } from "node:net"
import { tmpdir } from "node:os"
import { extname, join, normalize, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "../..")
const MAIN = join(ROOT, "server/self-hosted/main.ts")
export const OWNER = "owner@example.com"

/** Built once per test run and shared by every self-hosted spec. */
export const BUILD_DIR = join(ROOT, "node_modules/.cache/budgetlens-self-hosted-build")

export function buildApp(): void {
  if (existsSync(join(BUILD_DIR, "version.json")) && process.env.SELF_HOSTED_REUSE_BUILD === "1") {
    return
  }
  execFileSync(
    "pnpm",
    ["exec", "vite", "build", "--outDir", BUILD_DIR, "--emptyOutDir", "--base=/"],
    {
      cwd: ROOT,
      stdio: "ignore",
      env: { ...process.env, VITE_BASE: "/" },
    },
  )
}

export class SelfHostedHarness {
  readonly data: string
  readonly port: number
  private server: ChildProcess | null = null
  private proxy: Server | null = null
  private readonly sockets = new Set<Socket>()
  /** Cut the next full-copy download off half-way, like a dropped connection. */
  failNextFullDownload = false

  constructor(port: number) {
    // Short path: Unix socket paths are limited to about 100 characters.
    this.data = mkdtempSync(join(tmpdir(), "blsh-"))
    this.port = port
  }

  get origin(): string {
    return `http://127.0.0.1:${this.port}`
  }

  cli(...args: string[]): string {
    return execFileSync(process.execPath, [MAIN, ...args, "--data", this.data], {
      encoding: "utf8",
    }).trim()
  }

  claimCode(): string {
    return this.cli("claim-code").split("\n").at(-1) ?? ""
  }

  async start(): Promise<void> {
    if (!existsSync(join(this.data, "config.json"))) {
      this.cli(
        "init",
        "--owner",
        OWNER,
        "--host",
        `127.0.0.1:${this.port}`,
        "--origin",
        this.origin,
      )
    }
    await this.startServer()
    await this.startProxy()
  }

  async startServer(): Promise<void> {
    const child = spawn(
      process.execPath,
      [MAIN, "serve", "--data", this.data, "--app", BUILD_DIR],
      {
        stdio: ["ignore", "pipe", "pipe"],
      },
    )
    this.server = child
    // Never leave a server behind, even when a test run dies.
    process.once("exit", () => child.kill())
    await new Promise<void>((done, reject) => {
      child.stdout?.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes("serving build")) done()
      })
      child.stderr?.on("data", (chunk: Buffer) => process.stderr.write(chunk))
      child.once("exit", (code) => reject(new Error(`server exited with ${code}`)))
    })
  }

  async stopServer(): Promise<void> {
    const child = this.server
    if (!child) return
    this.server = null
    const exited = new Promise((done) => child.once("exit", done))
    child.kill("SIGTERM")
    await exited
  }

  /** Like `tailscale serve`: forward to the socket, set identity, keep Host. */
  async startProxy(): Promise<void> {
    const socketPath = join(this.data, "budgetlens.sock")
    const proxy = createServer((incoming, outgoing) => {
      const headers = { ...incoming.headers }
      for (const name of Object.keys(headers)) {
        if (name.startsWith("tailscale-")) delete headers[name]
      }
      headers["tailscale-user-login"] = OWNER
      const cut =
        this.failNextFullDownload && /^\/api\/changes\?since=0(&|$)/.test(incoming.url ?? "")
      if (cut) this.failNextFullDownload = false
      const upstream = request(
        { socketPath, path: incoming.url, method: incoming.method, headers },
        (response) => {
          outgoing.writeHead(response.statusCode ?? 502, response.headers)
          if (!cut) {
            response.pipe(outgoing)
            return
          }
          response.once("data", (chunk: Buffer) => {
            outgoing.write(chunk.subarray(0, Math.floor(chunk.length / 2)))
            outgoing.socket?.destroy()
          })
        },
      )
      upstream.on("error", () => {
        if (!outgoing.headersSent) outgoing.writeHead(502)
        outgoing.end()
      })
      incoming.pipe(upstream)
    })
    proxy.on("connection", (socket) => {
      this.sockets.add(socket)
      socket.on("close", () => this.sockets.delete(socket))
    })
    this.proxy = proxy
    await new Promise<void>((done) => proxy.listen(this.port, "127.0.0.1", done))
  }

  /** As if the Mac went to sleep: nothing answers. */
  async stopProxy(): Promise<void> {
    const proxy = this.proxy
    if (!proxy) return
    this.proxy = null
    for (const socket of this.sockets) socket.destroy()
    await new Promise((done) => proxy.close(done))
  }

  /**
   * The same origin serving the plain build, as a static site would: no
   * server-mode marker, so the app runs in browser mode.
   */
  async startPlainSite(): Promise<void> {
    const site = createServer((incoming, outgoing) => {
      const path = normalize(decodeURIComponent(new URL(incoming.url ?? "/", "http://x").pathname))
      let file = join(BUILD_DIR, path)
      if (!file.startsWith(BUILD_DIR) || !existsSync(file) || !statSync(file).isFile()) {
        file = join(BUILD_DIR, "index.html")
      }
      const types: Record<string, string> = {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
      }
      outgoing.writeHead(200, {
        "Content-Type": types[extname(file)] ?? "application/octet-stream",
      })
      createReadStream(file).pipe(outgoing)
    })
    site.on("connection", (socket) => {
      this.sockets.add(socket)
      socket.on("close", () => this.sockets.delete(socket))
    })
    this.proxy = site
    await new Promise<void>((done) => site.listen(this.port, "127.0.0.1", done))
  }

  async stop(): Promise<void> {
    await this.stopProxy()
    await this.stopServer()
    rmSync(this.data, { recursive: true, force: true })
  }
}
