// Calls to the self-hosted server. Every call names this build and this device;
// writes also carry the custom header the server requires.

import {
  API_HEADER,
  BUILD_HEADER,
  type BatchRequest,
  type Changes,
  DEVICE_HEADER,
  type RejectReason,
  type ReplaceRequest,
  type Session,
  type WriteResult,
} from "./protocol"

/** The server answered and said no. Never retried automatically. */
export class ServerRejection extends Error {
  readonly reason: RejectReason
  readonly detail: Record<string, unknown>

  constructor(reason: RejectReason, message: string, detail: Record<string, unknown>) {
    super(message)
    this.name = "ServerRejection"
    this.reason = reason
    this.detail = detail
  }
}

/** The server could not be reached, or failed; safe to retry later. */
export class ServerUnavailable extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServerUnavailable"
  }
}

const REASONS = new Set<string>([
  "build",
  "not-writer",
  "epoch",
  "revision",
  "constraint",
  "invalid",
  "too-large",
  "writer-exists",
  "bad-code",
  "forbidden",
])

function isReason(value: unknown): value is RejectReason {
  return typeof value === "string" && REASONS.has(value)
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {}
}

function isSession(value: unknown): value is Session {
  const body = asRecord(value)
  return (
    typeof body.epoch === "string" &&
    typeof body.revision === "number" &&
    (body.role === "writer" || body.role === "viewer")
  )
}

function isChanges(value: unknown): value is Changes {
  const body = asRecord(value)
  return (
    typeof body.epoch === "string" &&
    typeof body.revision === "number" &&
    Array.isArray(body.docs) &&
    Array.isArray(body.settings)
  )
}

function isWriteResult(value: unknown): value is WriteResult {
  const body = asRecord(value)
  return typeof body.epoch === "string" && typeof body.revision === "number"
}

function isMissing(value: unknown): value is { missing: string[] } {
  const missing = asRecord(value).missing
  return Array.isArray(missing) && missing.every((hash) => typeof hash === "string")
}

export interface ClientOptions {
  deviceId: string
  buildId?: string | undefined
  base?: string | undefined
  fetch?: typeof fetch | undefined
}

export class SelfHostedClient {
  readonly deviceId: string
  readonly buildId: string
  private readonly base: string
  private readonly fetcher: typeof fetch

  constructor(options: ClientOptions) {
    this.deviceId = options.deviceId
    this.buildId = options.buildId ?? __BUILD_ID__
    this.base = options.base ?? ""
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init))
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set(BUILD_HEADER, this.buildId)
    headers.set(DEVICE_HEADER, this.deviceId)
    if (init.method && init.method !== "GET") headers.set(API_HEADER, "1")
    let response: Response
    try {
      response = await this.fetcher(`${this.base}${path}`, {
        ...init,
        headers,
        cache: "no-store",
        credentials: "same-origin",
      })
    } catch (error) {
      throw new ServerUnavailable(error instanceof Error ? error.message : "Network error")
    }
    if (response.ok) return response
    let body: Record<string, unknown> = {}
    try {
      body = asRecord(await response.json())
    } catch {
      // Not JSON: a proxy error page, for example.
    }
    if (response.status < 500 && isReason(body.error)) {
      const message = typeof body.message === "string" ? body.message : body.error
      throw new ServerRejection(body.error, message, body)
    }
    throw new ServerUnavailable(`Server answered ${response.status}`)
  }

  private async json<T>(path: string, guard: (value: unknown) => value is T, init?: RequestInit) {
    const response = await this.call(path, init)
    const body: unknown = await response.json()
    if (!guard(body)) throw new ServerUnavailable(`Unexpected answer from ${path}`)
    return body
  }

  private post<T>(path: string, body: unknown, guard: (value: unknown) => value is T) {
    return this.json(path, guard, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  session(): Promise<Session> {
    return this.json("/api/session", isSession)
  }

  changes(since: number, epoch: string | null): Promise<Changes> {
    const query = new URLSearchParams({ since: String(since) })
    if (epoch) query.set("epoch", epoch)
    return this.json(`/api/changes?${query.toString()}`, isChanges)
  }

  batch(request: BatchRequest): Promise<WriteResult> {
    return this.post("/api/batch", request, isWriteResult)
  }

  replace(request: ReplaceRequest): Promise<WriteResult> {
    return this.post("/api/replace", request, isWriteResult)
  }

  wipe(epoch: string): Promise<WriteResult> {
    return this.post("/api/wipe", { epoch }, isWriteResult)
  }

  claim(code: string, label: string): Promise<Session> {
    return this.post("/api/claim", { code, label }, isSession)
  }

  release(revision: number): Promise<Session> {
    return this.post("/api/release", { revision }, isSession)
  }

  async missingBlobs(hashes: string[]): Promise<string[]> {
    if (hashes.length === 0) return []
    const result = await this.post("/api/blobs/missing", { hashes }, isMissing)
    return result.missing
  }

  async putBlob(hash: string, blob: Blob): Promise<void> {
    await this.call(`/api/blobs/${hash}`, {
      method: "PUT",
      headers: { "Content-Type": blob.type || "application/octet-stream" },
      body: blob,
    })
  }

  async blob(hash: string): Promise<Blob | null> {
    try {
      const response = await this.call(`/api/blobs/${hash}`)
      return await response.blob()
    } catch {
      return null
    }
  }

  eventsUrl(): string {
    return `${this.base}/api/events?build=${encodeURIComponent(this.buildId)}`
  }
}
