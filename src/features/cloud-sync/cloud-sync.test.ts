// @vitest-environment node
import { createClient } from "./client"
import { deriveKeys, formatCode, generateCode, open, parseCode, seal, sha256 } from "./crypto"
import { syncOnce, type Choice, type SyncState } from "./engine"
import { handleVault, MAX_BLOB_BYTES, type VaultStorage } from "./vault-server"

function memoryStorage(): VaultStorage {
  const map = new Map<string, unknown>()
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The map holds what was put.
    get: async <T>(key: string) => map.get(key) as T | undefined,
    put: async (entries) => {
      for (const [key, value] of Object.entries(entries)) map.set(key, value)
    },
    delete: async (keys) => {
      for (const key of keys) map.delete(key)
    },
    list: async ({ prefix }) => new Map([...map].filter(([key]) => key.startsWith(prefix))),
  }
}

const serverFor =
  (storage: VaultStorage, maxVaults = 3): typeof fetch =>
  (input, init) =>
    handleVault(new Request(input, init), storage, { maxVaults })

async function device(code: string, server: typeof fetch, data = "") {
  const client = createClient(await deriveKeys(code), "https://sync.test", server)
  const initial: SyncState = { revision: 0, hash: "" }
  const local = { data, state: initial }
  const sync = async (choice?: Choice) => {
    const outcome = await syncOnce(
      local.state,
      {
        snapshot: async () => ({
          text: local.data,
          hash: await sha256(local.data),
          hasData: local.data !== "",
        }),
        fetch: client.fetch,
        push: client.push,
        apply: async (text) => {
          local.data = text
          return true
        },
        hashOf: sha256,
      },
      choice,
    )
    if ("state" in outcome) local.state = outcome.state
    return outcome.kind
  }
  return { local, sync, client }
}

describe("sync code", () => {
  it("round-trips through the grouped form and forgives look-alike letters", () => {
    const code = generateCode()
    expect(code).toHaveLength(32)
    expect(parseCode(` ${formatCode(code).toLowerCase()} `)).toBe(code)
    expect(parseCode("O".repeat(16) + "l".repeat(16))).toBe("0".repeat(16) + "1".repeat(16))
    expect(parseCode("ABCD")).toBeNull()
  })

  it("opens only with the same code", async () => {
    const keys = await deriveKeys(generateCode())
    const sealed = await seal("private ledger", keys)
    expect(new TextDecoder().decode(sealed)).not.toContain("ledger")
    await expect(open(sealed, keys)).resolves.toBe("private ledger")
    await expect(open(sealed, await deriveKeys(generateCode()))).rejects.toHaveProperty(
      "name",
      "OperationError",
    )
  })
})

describe("two devices", () => {
  const code = generateCode()

  it("copies, follows later changes, and asks when both changed", async () => {
    const server = serverFor(memoryStorage())
    const mac = await device(code, server, "january")
    const phone = await device(code, server)

    await expect(phone.sync()).resolves.toBe("empty")
    await expect(mac.sync()).resolves.toBe("pushed")
    await expect(phone.sync()).resolves.toBe("pulled")
    expect(phone.local.data).toBe("january")
    await expect(phone.sync()).resolves.toBe("idle")

    mac.local.data = "february"
    await expect(mac.sync()).resolves.toBe("pushed")
    await expect(phone.sync()).resolves.toBe("pulled")
    expect(phone.local.data).toBe("february")

    mac.local.data = "march on mac"
    phone.local.data = "march on phone"
    await mac.sync()
    await expect(phone.sync()).resolves.toBe("conflict")
    expect(phone.local.data).toBe("march on phone")
    await expect(phone.sync("this-device")).resolves.toBe("pushed")
    await expect(mac.sync()).resolves.toBe("pulled")
    expect(mac.local.data).toBe("march on phone")
  })

  it("takes the other copy when chosen, even one already seen", async () => {
    const server = serverFor(memoryStorage())
    const mac = await device(code, server, "kept")
    await mac.sync()
    mac.local.data = ""
    await expect(mac.sync()).resolves.toBe("conflict")
    await expect(mac.sync("other-device")).resolves.toBe("pulled")
    expect(mac.local.data).toBe("kept")
  })

  it("asks before replacing data a new device already has", async () => {
    const server = serverFor(memoryStorage())
    await (await device(code, server, "theirs")).sync()
    const second = await device(code, server, "mine")
    await expect(second.sync()).resolves.toBe("conflict")
    expect(second.local.data).toBe("mine")
  })

  it("asks when a synced device was emptied and the other changed", async () => {
    const server = serverFor(memoryStorage())
    const mac = await device(code, server, "one")
    const phone = await device(code, server)
    await mac.sync()
    await phone.sync()
    mac.local.data = "two"
    await mac.sync()
    phone.local.data = ""
    await expect(phone.sync()).resolves.toBe("conflict")
  })

  it("never reuses a revision after the cloud copy is deleted", async () => {
    const storage = memoryStorage()
    const server = serverFor(storage, 1)
    const mac = await device(code, server, "old")
    await mac.sync()
    await mac.client.remove()
    const phone = await device(code, server, "new")
    await expect(phone.sync()).resolves.toBe("pushed")
    expect(phone.local.state.revision).toBe(2)
    mac.local.data = "stale edit"
    await expect(mac.sync()).resolves.toBe("conflict")
  })

  it("does not put a deleted cloud copy back", async () => {
    const server = serverFor(memoryStorage())
    const mac = await device(code, server, "data")
    await mac.sync()
    await mac.client.remove()
    await expect(mac.sync()).resolves.toBe("removed")
  })
})

describe("vault server", () => {
  it("refuses another token, stale writes, extra vaults and oversize data", async () => {
    const storage = memoryStorage()
    const id = "a".repeat(32)
    const call = (vault: string, token: string, init: RequestInit, expectedRevision = "0") =>
      handleVault(
        new Request(`https://sync.test/v1/vault/${vault}`, {
          ...init,
          headers: { authorization: `Bearer ${token.repeat(64)}`, "if-match": expectedRevision },
        }),
        storage,
        { maxVaults: 1 },
      )
    const put = (vault: string, token: string, expected: string, body = "x") =>
      call(vault, token, { method: "PUT", body }, expected)

    expect((await put(id, "1", "0")).status).toBe(200)
    expect((await call(id, "2", { method: "GET" })).status).toBe(403)
    expect((await call(id, "2", { method: "DELETE" })).status).toBe(403)
    expect((await put(id, "1", "0")).status).toBe(412)
    expect((await put("b".repeat(32), "1", "0")).status).toBe(429)
    const big = new Uint8Array(MAX_BLOB_BYTES + 1)
    expect((await call(id, "1", { method: "PUT", body: big }, "1")).status).toBe(413)
  })

  it("stores data larger than one chunk and drops the chunks it no longer needs", async () => {
    const storage = memoryStorage()
    const send = serverFor(storage)
    const url = `https://sync.test/v1/vault/${"c".repeat(32)}`
    const headers = { authorization: `Bearer ${"3".repeat(64)}` }
    const large = new Uint8Array(2_500_000).fill(7)
    await send(url, { method: "PUT", headers: { ...headers, "if-match": "0" }, body: large })
    const stored = await (await send(url, { headers })).arrayBuffer()
    expect(stored.byteLength).toBe(large.byteLength)
    await send(url, { method: "PUT", headers: { ...headers, "if-match": "1" }, body: "small" })
    await expect((await send(url, { headers })).text()).resolves.toBe("small")
    expect((await storage.list({ prefix: "chunk:" })).size).toBe(1)
  })
})
