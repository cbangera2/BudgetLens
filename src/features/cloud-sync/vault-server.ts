// The sync server's logic, kept here so the app's tests cover it. It holds one
// encrypted blob per vault and cannot read any of them.

export const MAX_BLOB_BYTES = 20 * 1024 * 1024
// Durable Object storage caps a value at 2 MB.
const CHUNK_BYTES = 1024 * 1024
const MAX_RECORDS = 200
export const REVISION_HEADER = "x-vault-revision"

export interface VaultStorage {
  get<T>(key: string): Promise<T | undefined>
  put(entries: Record<string, unknown>): Promise<void>
  delete(keys: string[]): Promise<unknown>
  list(options: { prefix: string }): Promise<Map<string, unknown>>
}

interface VaultMeta {
  tokenHash: string
  revision: number
  chunks: number
  /** Kept after deletion so a new copy cannot reuse a revision a device has seen. */
  deleted?: boolean
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

const chunkKeys = (id: string, from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from) }, (_, index) => `chunk:${id}:${from + index}`)

const reply = (status: number, revision?: number, body?: BodyInit) =>
  new Response(body ?? null, {
    status,
    headers: {
      "cache-control": "no-store",
      ...(revision === undefined ? {} : { [REVISION_HEADER]: String(revision) }),
    },
  })

/** `GET`, `PUT` and `DELETE` on `/v1/vault/:id`. */
export async function handleVault(
  request: Request,
  storage: VaultStorage,
  { maxVaults }: { maxVaults: number },
): Promise<Response> {
  const url = new URL(request.url)
  const id = /^\/v1\/vault\/([0-9a-f]{32})$/.exec(url.pathname)?.[1]
  if (!id) return reply(404)
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1]
  if (!token) return reply(401)

  const metaKey = `meta:${id}`
  // Hash first: nothing may yield between reading the metadata and the chunks.
  const tokenHash = await hashToken(token)
  const meta = await storage.get<VaultMeta>(metaKey)
  if (meta && meta.tokenHash !== tokenHash) return reply(403)

  if (request.method === "GET") {
    if (!meta || meta.deleted) return reply(404)
    if (url.searchParams.get("have") === String(meta.revision)) return reply(204, meta.revision)
    const parts = await Promise.all(
      chunkKeys(id, 0, meta.chunks).map((key) => storage.get<Uint8Array<ArrayBuffer>>(key)),
    )
    return reply(200, meta.revision, new Blob(parts.filter((part) => part !== undefined)))
  }

  if (request.method === "DELETE") {
    if (meta && !meta.deleted) {
      await storage.put({ [metaKey]: { ...meta, chunks: 0, deleted: true } satisfies VaultMeta })
      await storage.delete(chunkKeys(id, 0, meta.chunks))
    }
    return reply(204)
  }

  if (request.method !== "PUT") return reply(405)
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BLOB_BYTES) return reply(413)
  const body = new Uint8Array(await request.arrayBuffer())
  if (body.byteLength > MAX_BLOB_BYTES) return reply(413)

  // Re-read: another device may have written while the body was arriving.
  const current = await storage.get<VaultMeta>(metaKey)
  if (current && current.tokenHash !== tokenHash) return reply(403)
  const revision = current?.revision ?? 0
  const absent = !current || current.deleted
  const expected = absent ? 0 : revision
  if (request.headers.get("if-match") !== String(expected)) return reply(412, expected)
  if (absent) {
    const vaults = await storage.list({ prefix: "meta:" })
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only VaultMeta is put here.
    const held = [...vaults.values()].filter((entry) => !(entry as VaultMeta).deleted)
    // Deleted records are kept, so their number needs a ceiling too.
    if (held.length >= maxVaults || (!current && vaults.size >= MAX_RECORDS)) return reply(429)
  }

  const chunks = Math.ceil(body.byteLength / CHUNK_BYTES)
  const entries: Record<string, unknown> = {
    [metaKey]: { tokenHash, revision: revision + 1, chunks } satisfies VaultMeta,
  }
  chunkKeys(id, 0, chunks).forEach((key, index) => {
    entries[key] = body.slice(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES)
  })
  await storage.put(entries)
  const stale = chunkKeys(id, chunks, current?.chunks ?? 0)
  if (stale.length) await storage.delete(stale)
  return reply(200, revision + 1)
}
