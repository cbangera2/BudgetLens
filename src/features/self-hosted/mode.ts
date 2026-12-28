// Which storage mode this page runs in, decided once and synchronously.
//
// The self-hosted server marks the pages it serves with
// <meta name="budgetlens-server" content="1">. Nothing else does, so the public
// site and the desktop and iOS apps always run in the default browser mode.
// Leaf module: only the setting-key list is imported, so it can run first.

import { BACKED_UP_SETTING_KEYS } from "@/features/settings/setting-keys"

export type StorageMode = "browser" | "server"

/** The Dexie database server mode keeps its copy in; `budgetlens` stays untouched. */
export const SERVER_DATABASE_NAME = "budgetlens-server"

let override: StorageMode | null = null
let detected: StorageMode | null = null

export function currentMode(): StorageMode {
  if (override) return override
  if (detected) return detected
  detected =
    typeof document !== "undefined" &&
    document.querySelector('meta[name="budgetlens-server"]')?.getAttribute("content") === "1"
      ? "server"
      : "browser"
  return detected
}

export function isServerMode(): boolean {
  return currentMode() === "server"
}

/** Tests only. */
export function setModeForTests(mode: StorageMode | null): void {
  override = mode
}

// Keys that describe one mode's data and must not leak into the other mode at
// the same origin: the backed-up settings, plus onboarding and demo state.
export const SWAPPED_KEYS: readonly string[] = [
  ...BACKED_UP_SETTING_KEYS,
  "budgetlens.onboarding.v1",
  "budgetlens.demo-manifest.v1",
  "budgetlens.demo-template.v1",
]

/** `browser`, `server`, or `to:<mode>` while a swap is running. */
export const MODE_MARKER_KEY = "budgetlens.selfhost.mode.v1"

export function stashKey(mode: StorageMode): string {
  return `budgetlens.selfhost.stash.${mode}.v1`
}

function readStash(storage: Storage, mode: StorageMode): Record<string, string> {
  const raw = storage.getItem(stashKey(mode))
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== "object" || parsed === null) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => {
        return typeof entry[1] === "string"
      }),
    )
  } catch {
    return {}
  }
}

function markerMode(value: string | null): StorageMode {
  return value === "server" ? "server" : "browser"
}

/**
 * Make localStorage hold `target`'s settings. A page that has never run in
 * server mode has no marker and nothing changes. The steps are journaled so a
 * swap cut short (tab closed, crash) is completed on the next start instead of
 * overwriting a stash with half-swapped values:
 *
 * 1. save the current mode's values into its stash (marker still says it),
 * 2. set the marker to `to:<target>`,
 * 3. replace the keys with `target`'s stash (repeatable),
 * 4. set the marker to `target` and drop the consumed stash.
 */
export function switchStorageMode(storage: Storage, target: StorageMode): boolean {
  const marker = storage.getItem(MODE_MARKER_KEY)
  if (marker === null && target === "browser") return false
  if (marker === target) return false

  if (marker !== `to:${target}`) {
    const from = marker?.startsWith("to:") ? markerMode(marker.slice(3)) : markerMode(marker)
    const current: Record<string, string> = {}
    for (const key of SWAPPED_KEYS) {
      const value = storage.getItem(key)
      if (value !== null) current[key] = value
    }
    // A swap toward the other mode that was cut short has already moved its
    // values; the stash for `from` is then the good copy and stays.
    if (!marker?.startsWith("to:")) storage.setItem(stashKey(from), JSON.stringify(current))
    storage.setItem(MODE_MARKER_KEY, `to:${target}`)
  }

  const next = readStash(storage, target)
  for (const key of SWAPPED_KEYS) {
    const value = next[key]
    if (value === undefined) storage.removeItem(key)
    else storage.setItem(key, value)
  }
  storage.setItem(MODE_MARKER_KEY, target)
  storage.removeItem(stashKey(target))
  return true
}

/** The browser-mode settings set aside while this origin runs in server mode. */
export function readBrowserStash(storage: Storage): Record<string, string> {
  return readStash(storage, "browser")
}

export type Role = "writer" | "viewer"

export const ROLE_KEY = "budgetlens.selfhost.role.v1"

/** The role the server last reported for this device; unknown counts as viewer. */
export function readCachedRole(storage: Pick<Storage, "getItem"> = localStorage): Role {
  try {
    return storage.getItem(ROLE_KEY) === "writer" ? "writer" : "viewer"
  } catch {
    return "viewer"
  }
}
