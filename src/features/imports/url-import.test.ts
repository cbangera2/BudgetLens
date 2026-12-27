import { afterEach, describe, expect, it, vi } from "vitest"

import { fetchImportFile, linkHosts, parseImportUrl } from "@/features/imports/url-import"

function respond(body: string, type: string, status = 200) {
  const fetcher = vi.fn<typeof fetch>(
    async () => new Response(body, { status, headers: { "content-type": type } }),
  )
  vi.stubGlobal("fetch", fetcher)
  return fetcher
}

afterEach(() => vi.unstubAllGlobals())

describe("importing from a link", () => {
  it("allows https anywhere and http only on this computer", () => {
    expect(parseImportUrl(" https://example.com/a.csv ").host).toBe("example.com")
    expect(parseImportUrl("http://127.0.0.1:5300/a.csv").port).toBe("5300")
    expect(() => parseImportUrl("http://example.com/a.csv")).toThrow(/https/)
    expect(() => parseImportUrl("file:///etc/passwd")).toThrow(/https/)
    expect(() => parseImportUrl("data:text/csv,a")).toThrow(/https/)
    expect(() => parseImportUrl("a.csv")).toThrow(/not a link/)
  })

  it("reads a path as a file on this site, whatever its address", () => {
    expect(parseImportUrl("/files/a.csv").href).toBe(`${window.location.origin}/files/a.csv`)
    expect(linkHosts(["/files/a.csv"])).toBe(window.location.host)
    expect(() => parseImportUrl("//example.com/a.csv")).toThrow(/not a link/)
  })

  it("names the hosts before anything is fetched", () => {
    expect(linkHosts(["https://a.test/1.csv", "https://a.test/2.csv", "nope"])).toBe("a.test")
  })

  it("returns a named file and sends no cookies or referrer", async () => {
    const fetcher = respond("Date,Amount", "text/csv")
    const file = await fetchImportFile("https://example.com/my%20data?x=1")
    expect(file.name).toBe("my data.csv")
    await expect(file.text()).resolves.toBe("Date,Amount")
    expect(fetcher).toHaveBeenCalledWith(expect.any(URL), {
      credentials: "omit",
      referrerPolicy: "no-referrer",
    })
  })

  it("rejects web pages and error responses", async () => {
    respond("<html>", "text/html; charset=utf-8")
    await expect(fetchImportFile("https://example.com/a.csv")).rejects.toThrow(/web page/)
    respond("", "text/plain", 404)
    await expect(fetchImportFile("https://example.com/a.csv")).rejects.toThrow(/404/)
  })
})
