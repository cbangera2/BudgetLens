// Request handling: security checks first, then the API and the static app.

import { createReadStream } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { extname } from "node:path"

import {
  API_HEADER,
  BUILD_HEADER,
  DEVICE_HEADER,
  type RejectReason,
  type ServerEvent,
  type Session,
} from "../../src/features/self-hosted/protocol.ts"
import type { AppFiles } from "./app-files.ts"
import { serviceWorkerSource } from "./service-worker.ts"
import { type SelfHostedStore, StoreRejection } from "./store.ts"

export interface ServerConfig {
  /** The Tailscale login allowed in, e.g. `owner@example.com`. */
  owner: string
  /** Accepted `Host` values, e.g. `machine.tailnet.ts.net`. */
  hosts: string[]
  /** This server's own origin, e.g. `https://machine.tailnet.ts.net`. */
  origin: string
}

export interface Limits {
  batch: number
  replace: number
  blob: number
  small: number
  sseClients: number
}

export const DEFAULT_LIMITS: Limits = {
  batch: 16 * 1024 * 1024,
  replace: 256 * 1024 * 1024,
  blob: 20 * 1024 * 1024,
  small: 64 * 1024,
  sseClients: 20,
}

const IDENTITY_HEADER = "tailscale-user-login"
const DEVICE_PATTERN = /^[A-Za-z0-9-]{8,64}$/
const HASH_PATTERN = /^[a-f0-9]{64}$/

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // The assistant and URL import talk to services the user configures.
  "connect-src 'self' https: data: blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ")

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
  ".wasm": "application/wasm",
}

const STATUS: Record<RejectReason, number> = {
  build: 409,
  "not-writer": 403,
  epoch: 409,
  revision: 409,
  constraint: 409,
  invalid: 400,
  "too-large": 413,
  "writer-exists": 409,
  "bad-code": 403,
  forbidden: 403,
}

class HttpError extends Error {
  readonly status: number
  readonly reason: RejectReason

  constructor(status: number, reason: RejectReason, message: string) {
    super(message)
    this.status = status
    this.reason = reason
  }
}

function header(request: IncomingMessage, name: string): string {
  const value = request.headers[name.toLowerCase()]
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "")
}

function baseHeaders(response: ServerResponse): void {
  response.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY)
  response.setHeader("X-Content-Type-Options", "nosniff")
  response.setHeader("Referrer-Policy", "no-referrer")
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin")
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin")
  response.setHeader("X-Frame-Options", "DENY")
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(text),
  })
  response.end(text)
}

function sendText(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  })
  response.end(text)
}

function readBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  const declared = Number(header(request, "content-length") || "0")
  if (declared > limit) {
    return Promise.reject(new HttpError(413, "too-large", "The request is too large."))
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new HttpError(413, "too-large", "The request is too large."))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on("end", () => resolve(Buffer.concat(chunks)))
    request.on("error", reject)
  })
}

async function readJson(request: IncomingMessage, limit: number): Promise<unknown> {
  const body = await readBody(request, limit)
  try {
    return JSON.parse(body.toString("utf8")) as unknown
  } catch {
    throw new HttpError(400, "invalid", "The request is not JSON.")
  }
}

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined
}

export interface Handler {
  (request: IncomingMessage, response: ServerResponse): void
  /** Tell every open event stream about the current state. */
  broadcast(): void
  closeStreams(): void
}

export function createHandler(
  store: SelfHostedStore,
  app: AppFiles,
  config: ServerConfig,
  limits: Limits = DEFAULT_LIMITS,
): Handler {
  const hosts = new Set(config.hosts.map((host) => host.toLowerCase()))
  const streams = new Set<ServerResponse>()
  let lastBuild = ""

  function event(): ServerEvent {
    return { epoch: store.epoch, revision: store.revision, buildId: app.current().id }
  }

  function broadcast(): void {
    const line = `data: ${JSON.stringify(event())}\n\n`
    for (const stream of streams) stream.write(line)
  }

  /** Host first: under DNS rebinding the attacker controls every other header. */
  function checkAccess(request: IncomingMessage): void {
    if (!hosts.has(header(request, "host").toLowerCase())) {
      throw new HttpError(421, "forbidden", "Unknown host.")
    }
    const login = header(request, IDENTITY_HEADER)
    if (!login) throw new HttpError(401, "forbidden", "No Tailscale identity.")
    if (login !== config.owner) throw new HttpError(403, "forbidden", "This login is not allowed.")
  }

  function checkWrite(request: IncomingMessage, contentType: "json" | "bytes"): void {
    if (header(request, "origin") !== config.origin) {
      throw new HttpError(403, "forbidden", "Cross-origin write refused.")
    }
    if (header(request, "sec-fetch-site") !== "same-origin") {
      throw new HttpError(403, "forbidden", "Cross-site write refused.")
    }
    if (header(request, API_HEADER) !== "1") {
      throw new HttpError(403, "forbidden", "Missing API header.")
    }
    const type = header(request, "content-type").toLowerCase()
    const ok =
      contentType === "json"
        ? type.startsWith("application/json")
        : type.startsWith("image/") || type.startsWith("application/octet-stream")
    if (!ok) throw new HttpError(415, "invalid", "Unexpected content type.")
  }

  function checkBuild(request: IncomingMessage, url: URL): void {
    const sent = header(request, BUILD_HEADER) || url.searchParams.get("build") || ""
    const current = app.current().id
    if (sent !== current) {
      throw Object.assign(new HttpError(409, "build", "The server runs another build. Reload."), {
        buildId: current,
      })
    }
  }

  function device(request: IncomingMessage): string {
    const id = header(request, DEVICE_HEADER)
    return DEVICE_PATTERN.test(id) ? id : ""
  }

  function session(request: IncomingMessage): Session {
    const writer = store.writer
    return {
      epoch: store.epoch,
      revision: store.revision,
      buildId: app.current().id,
      role: writer !== null && writer === device(request) ? "writer" : "viewer",
      hasWriter: writer !== null,
      empty: store.isEmpty(),
    }
  }

  async function api(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const method = request.method ?? "GET"
    const path = url.pathname
    checkBuild(request, url)
    const me = device(request)

    if (method === "GET" && path === "/api/session")
      return sendJson(response, 200, session(request))

    if (method === "GET" && path === "/api/changes") {
      const since = Number(url.searchParams.get("since") ?? "0")
      const epoch = url.searchParams.get("epoch")
      return sendJson(response, 200, store.changes(Number.isFinite(since) ? since : 0, epoch))
    }

    if (method === "GET" && path === "/api/events") {
      if (streams.size >= limits.sseClients)
        throw new HttpError(503, "forbidden", "Too many streams.")
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
      })
      response.write(`retry: 5000\ndata: ${JSON.stringify(event())}\n\n`)
      streams.add(response)
      const heartbeat = setInterval(() => response.write(": keep-alive\n\n"), 25_000)
      request.on("close", () => {
        clearInterval(heartbeat)
        streams.delete(response)
      })
      return undefined
    }

    const blobMatch = /^\/api\/blobs\/([a-f0-9]{64})$/.exec(path)
    if (method === "GET" && blobMatch?.[1]) {
      const blob = store.blob(blobMatch[1])
      if (!blob) return sendJson(response, 404, { error: "invalid", message: "No such image." })
      response.writeHead(200, {
        "Content-Type": blob.type || "application/octet-stream",
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Length": blob.bytes.byteLength,
      })
      response.end(Buffer.from(blob.bytes))
      return undefined
    }

    if (method !== "POST" && method !== "PUT") {
      throw new HttpError(404, "invalid", "Not found.")
    }

    if (method === "PUT" && blobMatch?.[1]) {
      checkWrite(request, "bytes")
      if (store.writer !== me) throw new HttpError(403, "not-writer", "Only the editor uploads.")
      const bytes = await readBody(request, limits.blob)
      store.putBlob(blobMatch[1], header(request, "content-type"), new Uint8Array(bytes))
      return sendJson(response, 200, { ok: true })
    }

    checkWrite(request, "json")
    const limit =
      path === "/api/replace" ? limits.replace : path === "/api/batch" ? limits.batch : limits.small
    const body = await readJson(request, limit)

    switch (path) {
      case "/api/batch": {
        const result = store.applyBatch(body, me)
        if (!result.duplicate) broadcast()
        return sendJson(response, 200, result)
      }
      case "/api/replace": {
        const result = store.replace(body, me)
        if (!result.duplicate) broadcast()
        return sendJson(response, 200, result)
      }
      case "/api/wipe": {
        const epoch = field(body, "epoch")
        const result = store.wipe(me, typeof epoch === "string" ? epoch : "")
        broadcast()
        return sendJson(response, 200, result)
      }
      case "/api/claim": {
        const code = field(body, "code")
        const label = field(body, "label")
        if (!me || typeof code !== "string") throw new HttpError(400, "invalid", "Missing code.")
        store.claim(code, me, typeof label === "string" ? label : "")
        return sendJson(response, 200, session(request))
      }
      case "/api/release": {
        store.release(me, Number(field(body, "revision")))
        return sendJson(response, 200, session(request))
      }
      case "/api/blobs/missing": {
        if (store.writer !== me) throw new HttpError(403, "not-writer", "Only the editor uploads.")
        const hashes = field(body, "hashes")
        if (!Array.isArray(hashes) || hashes.length > 10_000) {
          throw new HttpError(400, "invalid", "Bad hash list.")
        }
        const valid = hashes.filter((hash): hash is string => {
          return typeof hash === "string" && HASH_PATTERN.test(hash)
        })
        return sendJson(response, 200, { missing: store.missingBlobs(valid) })
      }
      default:
        throw new HttpError(404, "invalid", "Not found.")
    }
  }

  function serveStatic(request: IncomingMessage, response: ServerResponse, url: URL): void {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return sendText(response, 405, "Method not allowed")
    }
    const build = app.current()
    if (build.id !== lastBuild) {
      lastBuild = build.id
      broadcast()
    }
    if (url.pathname === "/sw.js") {
      response.writeHead(200, {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-cache",
        "Service-Worker-Allowed": "/",
      })
      response.end(request.method === "HEAD" ? undefined : serviceWorkerSource(build))
      return undefined
    }
    const path =
      url.pathname === "/" || url.pathname === "/index.html" ? null : app.resolve(url.pathname)
    if (path === null) {
      // Unknown paths that look like files are missing assets; the rest are app routes.
      if (url.pathname !== "/" && extname(url.pathname) !== "" && url.pathname !== "/index.html") {
        return sendText(response, 404, "Not found")
      }
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      })
      response.end(request.method === "HEAD" ? undefined : build.shell)
      return undefined
    }
    response.writeHead(200, {
      "Content-Type": CONTENT_TYPES[extname(path)] ?? "application/octet-stream",
      "Cache-Control": url.pathname.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    })
    if (request.method === "HEAD") {
      response.end()
      return undefined
    }
    createReadStream(path).pipe(response)
    return undefined
  }

  const handle = (request: IncomingMessage, response: ServerResponse) => {
    baseHeaders(response)
    const fail = (error: unknown) => {
      if (response.headersSent) {
        response.destroy()
        return
      }
      if (error instanceof StoreRejection) {
        return sendJson(response, STATUS[error.reason], {
          error: error.reason,
          message: error.message,
          ...error.detail,
        })
      }
      if (error instanceof HttpError) {
        return sendJson(response, error.status, {
          error: error.reason,
          message: error.message,
          ...(error.reason === "build" ? { buildId: field(error, "buildId") } : {}),
        })
      }
      console.error("budgetlens-server: request failed", error)
      return sendJson(response, 500, { error: "invalid", message: "Server error." })
    }
    try {
      checkAccess(request)
      const url = new URL(request.url ?? "/", "http://server.invalid")
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        api(request, response, url).catch(fail)
      } else {
        serveStatic(request, response, url)
      }
    } catch (error) {
      fail(error)
    }
  }
  return Object.assign(handle, {
    broadcast,
    closeStreams() {
      for (const stream of streams) stream.end()
      streams.clear()
    },
  })
}
