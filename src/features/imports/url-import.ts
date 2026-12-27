import { DEFAULT_IMPORT_LIMITS } from "@/features/imports/types"

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])
const TOO_LARGE = "The linked file exceeds the 10 MB per-file limit."

// A path such as `/files/a.csv` means this site, under whatever address it was opened.
function resolveLink(value: string): URL {
  const link = value.trim()
  const ownPath = link.startsWith("/") && !link.startsWith("//")
  return ownPath ? new URL(link, window.location.origin) : new URL(link)
}

/** A link we are willing to fetch: this site, HTTPS anywhere, or HTTP on this computer. */
export function parseImportUrl(value: string): URL {
  let url: URL
  try {
    url = resolveLink(value)
  } catch {
    throw new Error("That is not a link. Paste the full address, starting with https://.")
  }
  if (url.origin === window.location.origin || url.protocol === "https:") return url
  if (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname)) return url
  throw new Error("Links must start with https:// (http:// only works for this computer).")
}

/** The distinct hosts behind a list of links, to show before anything is fetched. */
export function linkHosts(links: readonly string[]): string {
  const hosts = links.map((link) => {
    try {
      return resolveLink(link).host
    } catch {
      return ""
    }
  })
  return [...new Set(hosts.filter(Boolean))].join(", ")
}

function fileName(url: URL, contentType: string): string {
  const last = url.pathname.split("/").findLast(Boolean) ?? "linked-file"
  let name = last
  try {
    name = decodeURIComponent(last)
  } catch {
    // Keep the encoded name.
  }
  if (/\.(csv|json)$/i.test(name)) return name
  if (contentType.includes("json")) return `${name}.json`
  if (contentType.includes("csv")) return `${name}.csv`
  return name
}

/** Downloads a linked CSV or JSON file so it can go through the normal import preview. */
export async function fetchImportFile(link: string): Promise<File> {
  const url = parseImportUrl(link)
  let response: Response
  try {
    response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" })
  } catch {
    throw new Error(
      `${url.host} could not be reached, or does not allow other sites to read the file. Download it and select it instead.`,
    )
  }
  if (!response.ok) throw new Error(`${url.host} answered ${response.status} for that link.`)
  const type = response.headers.get("content-type") ?? ""
  if (type.includes("text/html")) {
    throw new Error("That link opens a web page, not a file. Use the direct download link.")
  }
  if (Number(response.headers.get("content-length")) > DEFAULT_IMPORT_LIMITS.maxFileBytes) {
    throw new Error(TOO_LARGE)
  }
  const body = await response.blob()
  if (body.size > DEFAULT_IMPORT_LIMITS.maxFileBytes) throw new Error(TOO_LARGE)
  return new File([body], fileName(url, type), { type })
}
