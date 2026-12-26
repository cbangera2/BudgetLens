import { afterEach, describe, expect, it, vi } from "vitest"

import { commitsBehind } from "./update"

afterEach(() => vi.unstubAllGlobals())

describe("commitsBehind", () => {
  it("reports how far main has moved past this build", async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () =>
      Response.json({ ahead_by: 3 }),
    )
    vi.stubGlobal("fetch", fetch)
    expect(await commitsBehind("abc123")).toBe(3)
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/compare/abc123...main"))
  })

  it("says it does not know for a commit GitHub has never seen", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }))
    expect(await commitsBehind("abc123")).toBeNull()
    expect(await commitsBehind("")).toBeNull()
  })
})
