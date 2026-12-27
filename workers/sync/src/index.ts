import { handleVault, REVISION_HEADER } from "../../../src/features/cloud-sync/vault-server"

// BudgetLens device sync: stores one end-to-end encrypted blob per vault.
// Never log request bodies, ids or tokens.

interface Env {
  VAULTS: {
    idFromName(name: string): unknown
    get(id: unknown): { fetch(request: Request): Promise<Response> }
  }
  ALLOWED_ORIGINS?: string
  /** How many vaults this server will hold. */
  MAX_VAULTS?: string
}

/** One object for every vault, so writes are serialised and vaults can be counted. */
export class Vaults {
  constructor(
    private readonly state: { storage: Parameters<typeof handleVault>[1] },
    private readonly env: Env,
  ) {}

  fetch(request: Request): Promise<Response> {
    return handleVault(request, this.state.storage, {
      maxVaults: Number(this.env.MAX_VAULTS) || 3,
    })
  }
}

function allowedOrigin(origin: string | null, list: string): string | null {
  if (!origin) return null
  const matches = list.split(",").some((entry) => {
    const allowed = entry.trim()
    return allowed.endsWith(":*")
      ? origin === allowed.slice(0, -2) || origin.startsWith(`${allowed.slice(0, -2)}:`)
      : origin === allowed
  })
  return matches ? origin : null
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = allowedOrigin(request.headers.get("origin"), env.ALLOWED_ORIGINS ?? "")
    if (!origin) return new Response(null, { status: 403 })
    const cors = {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, PUT, DELETE, OPTIONS",
      "access-control-allow-headers": "authorization, content-type, if-match",
      "access-control-expose-headers": REVISION_HEADER,
      vary: "origin",
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors })
    const response = await env.VAULTS.get(env.VAULTS.idFromName("all")).fetch(request)
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(cors)) headers.set(name, value)
    return new Response(response.body, { status: response.status, headers })
  },
}
