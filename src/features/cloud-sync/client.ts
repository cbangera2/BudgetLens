import { open, seal, type VaultKeys } from "./crypto"
import type { Remote } from "./engine"
import { REVISION_HEADER } from "./vault-server"

export const SYNC_URL: string =
  import.meta.env.VITE_SYNC_URL || "https://budgetlens-sync.cbangera2.workers.dev"

const MESSAGES: Record<number, string> = {
  403: "That sync code does not match the cloud copy.",
  413: "Your data is too large to sync. Remove some receipt images.",
  429: "This sync server is not accepting new sync codes.",
}

export function createClient(keys: VaultKeys, base = SYNC_URL, send: typeof fetch = fetch) {
  const call = async (
    query: string,
    method: string,
    headers: Record<string, string> = {},
    body: Uint8Array<ArrayBuffer> | null = null,
  ) => {
    let response: Response
    try {
      response = await send(`${base}/v1/vault/${keys.vaultId}${query}`, {
        method,
        headers: { ...headers, authorization: `Bearer ${keys.token}` },
        body,
      })
    } catch {
      throw new Error("Could not reach the sync server. Check your connection.")
    }
    if (!response.ok && response.status !== 404 && response.status !== 412) {
      throw new Error(MESSAGES[response.status] ?? `Sync failed (${response.status}).`)
    }
    return response
  }

  return {
    fetch: async (have: number): Promise<Remote> => {
      const response = await call(`?have=${have}`, "GET")
      if (response.status === 404) return { status: "missing" }
      if (response.status === 204) return { status: "unchanged" }
      const revision = Number(response.headers.get(REVISION_HEADER))
      const data = new Uint8Array(await response.arrayBuffer())
      return { status: "newer", revision, text: await open(data, keys) }
    },
    push: async (text: string, expected: number): Promise<number | null> => {
      const response = await call(
        "",
        "PUT",
        { "content-type": "application/octet-stream", "if-match": String(expected) },
        await seal(text, keys),
      )
      if (response.status === 412) return null
      return Number(response.headers.get(REVISION_HEADER))
    },
    remove: async (): Promise<void> => {
      await call("", "DELETE")
    },
  }
}
