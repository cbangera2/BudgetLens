// The offline shell for server mode, generated per build from sw-template.js.
// Only server-mode pages register it and only this server serves it, so the
// public site and the desktop and iOS apps never get a service worker.

import { readFileSync } from "node:fs"

import type { Build } from "./app-files.ts"

const TEMPLATE = readFileSync(new URL("./sw-template.js", import.meta.url), "utf8")
const NAVIGATION_TIMEOUT_MS = 4_000
const BUILDS_KEPT = 2

export function serviceWorkerSource(build: Build): string {
  const files = build.files.filter((file) => file !== "version.json" && !file.endsWith(".map"))
  return TEMPLATE.replace('"__BUILD__"', JSON.stringify(build.id))
    .replace("__FILES__", JSON.stringify(files))
    .replace("__TIMEOUT__", String(NAVIGATION_TIMEOUT_MS))
    .replace("__KEPT__", String(BUILDS_KEPT))
}
