// The one running sync for this browser, and what it last reported.

import { useSyncExternalStore } from "react"

import { database } from "@/db/database"
import { repositories } from "@/db/repositories"
import { recordOnboardingChoice } from "@/features/onboarding/onboarding-storage"
import { readUserSettings } from "@/features/settings/browser-data"

import { createClient } from "./client"
import { deriveKeys, generateCode, parseCode } from "./crypto"
import { syncOnce, type Choice, type SyncState } from "./engine"
import { applySnapshot, fingerprint, takeSnapshot } from "./snapshot"

// Not part of backups, and removed by "Delete everything".
export const CLOUD_SYNC_KEY = "budgetlens.cloud-sync.v1"

interface Stored extends SyncState {
  code: string
  syncedAt: string | null
}

export interface CloudSyncView {
  code: string | null
  syncedAt: string | null
  busy: boolean
  conflict: boolean
  error: string | null
}

function isStored(value: unknown): value is Stored {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof value.code === "string" &&
    "revision" in value &&
    typeof value.revision === "number" &&
    "hash" in value &&
    typeof value.hash === "string"
  )
}

function read(): Stored | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CLOUD_SYNC_KEY) ?? "null")
    return isStored(value) ? value : null
  } catch {
    return null
  }
}

const write = (stored: Stored) => localStorage.setItem(CLOUD_SYNC_KEY, JSON.stringify(stored))

let view: CloudSyncView = {
  code: null,
  syncedAt: null,
  busy: false,
  conflict: false,
  error: null,
}
let loaded = false
const listeners = new Set<() => void>()

function publish(changes: Partial<CloudSyncView> = {}) {
  const stored = read()
  view = { ...view, ...changes, code: stored?.code ?? null, syncedAt: stored?.syncedAt ?? null }
  for (const listener of listeners) listener()
}

export function useCloudSync(): CloudSyncView {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => {
      if (!loaded) {
        loaded = true
        publish()
      }
      return view
    },
  )
}

async function run(choice?: Choice): Promise<void> {
  const stored = read()
  if (!stored) return
  publish({ busy: true })
  try {
    const client = createClient(await deriveKeys(stored.code))
    const before = JSON.stringify(readUserSettings())
    const outcome = await syncOnce(
      stored,
      {
        snapshot: () => takeSnapshot(repositories),
        fetch: client.fetch,
        push: client.push,
        apply: (text) => applySnapshot(database, text),
        hashOf: fingerprint,
      },
      choice,
    )
    // Turned off while this run was in flight.
    if (read()?.code !== stored.code) return publish({ busy: false })
    if (outcome.kind === "removed") {
      localStorage.removeItem(CLOUD_SYNC_KEY)
      return publish({
        busy: false,
        conflict: false,
        error: "The cloud copy was deleted from another device, so sync was turned off here.",
      })
    }
    if ("state" in outcome) {
      write({ code: stored.code, ...outcome.state, syncedAt: new Date().toISOString() })
    }
    publish({ busy: false, conflict: outcome.kind === "conflict", error: null })
    // Some screens read their settings once, so start them again with the new ones.
    if (outcome.kind === "pulled" && JSON.stringify(readUserSettings()) !== before) {
      window.location.reload()
    }
  } catch (error) {
    publish({ busy: false, error: error instanceof Error ? error.message : "Sync failed." })
  }
}

let queue: Promise<void> = Promise.resolve()

/** Runs one sync after any already going, here or in another tab. */
export function syncNow(choice?: Choice): Promise<void> {
  queue = queue.then(() =>
    navigator.locks ? navigator.locks.request(CLOUD_SYNC_KEY, () => run(choice)) : run(choice),
  )
  return queue
}

function connect(code: string): Promise<void> {
  write({ code, revision: 0, hash: "", syncedAt: null })
  // A new device should not be seeded with sample data afterwards.
  recordOnboardingChoice(localStorage, "empty")
  publish({ conflict: false, error: null })
  return syncNow()
}

export const createSync = () => connect(generateCode())

export async function joinSync(input: string): Promise<void> {
  const code = parseCode(input)
  if (!code) throw new Error("That is not a complete sync code.")
  // A mistyped code must not quietly start a second, separate copy.
  const found = await createClient(await deriveKeys(code)).fetch(-1)
  if (found.status === "missing") {
    throw new Error("Nothing is synced under that code. Check it against the first device.")
  }
  return connect(code)
}

export function disconnectSync(): void {
  localStorage.removeItem(CLOUD_SYNC_KEY)
  publish({ conflict: false, error: null })
}

export async function deleteCloudCopy(): Promise<void> {
  const stored = read()
  if (!stored) return
  await createClient(await deriveKeys(stored.code)).remove()
  disconnectSync()
}
