// BudgetLens offline shell for server mode. The server fills in the build id
// and its file list (see service-worker.ts).
//
// - install: cache the shell ("/") and every file of this build;
// - navigations: network first with a short timeout, then the cached shell, so
//   the phone opens while the Mac sleeps;
// - hashed assets: cache first (any kept build), so an old tab still loads;
// - /api: never cached; the data lives in IndexedDB.

const BUILD = "__BUILD__"
const FILES = __FILES__
const NAVIGATION_TIMEOUT_MS = __TIMEOUT__
const BUILDS_KEPT = __KEPT__
const PREFIX = "budgetlens-shell-"
const CACHE = PREFIX + BUILD
const BUILDS = "budgetlens-builds"

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await cache.addAll([
        "/",
        ...FILES.filter((file) => file !== "index.html").map((file) => `/${file}`),
      ])
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const list = await caches.open(BUILDS)
      const stored = await list.match("/builds")
      const known = stored ? await stored.json() : []
      const next = [...known.filter((id) => id !== BUILD), BUILD].slice(-BUILDS_KEPT)
      await list.put("/builds", new Response(JSON.stringify(next)))
      const stale = (await caches.keys()).filter(
        (name) => name.startsWith(PREFIX) && !next.includes(name.slice(PREFIX.length)),
      )
      await Promise.all(stale.map((name) => caches.delete(name)))
      await self.clients.claim()
    })(),
  )
})

async function fromNetwork(request) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), NAVIGATION_TIMEOUT_MS)
  try {
    return await fetch(request, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function cachedShell() {
  const own = await (await caches.open(CACHE)).match("/")
  return own ?? (await caches.match("/")) ?? new Response("Offline", { status: 503 })
}

async function navigate(request) {
  try {
    const response = await fromNetwork(request)
    return response.status >= 500 ? await cachedShell() : response
  } catch {
    return cachedShell()
  }
}

async function asset(request) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) await (await caches.open(CACHE)).put(request, response.clone())
  return response
}

async function other(request) {
  try {
    return await fetch(request)
  } catch {
    return (await caches.match(request)) ?? new Response("Offline", { status: 503 })
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return
  if (url.pathname.startsWith("/api/")) return
  if (request.mode === "navigate") event.respondWith(navigate(request))
  else if (url.pathname.startsWith("/assets/")) event.respondWith(asset(request))
  else event.respondWith(other(request))
})
