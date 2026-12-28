import { useSyncExternalStore } from "react"

import type { Blocked } from "./replica"

export interface SyncStatus {
  started: boolean
  deviceId: string
  /** null until the server has answered once. */
  online: boolean | null
  pending: number
  blocked: Blocked | null
  lastSync: string | null
  /** The server runs another build than this page. */
  reloadNeeded: boolean
  hasWriter: boolean
  serverEmpty: boolean
  busy: boolean
  /** The browser-mode database at this origin holds data that could be uploaded. */
  browserDataAvailable: boolean
}

let status: SyncStatus = {
  started: false,
  deviceId: "",
  online: null,
  pending: 0,
  blocked: null,
  lastSync: null,
  reloadNeeded: false,
  hasWriter: false,
  serverEmpty: false,
  busy: false,
  browserDataAvailable: false,
}
const listeners = new Set<() => void>()

export function syncStatus(): SyncStatus {
  return status
}

export function setSyncStatus(patch: Partial<SyncStatus>): void {
  const next = { ...status, ...patch }
  if (Object.entries(patch).every(([key, value]) => Object.is(Reflect.get(status, key), value))) {
    return
  }
  status = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribe, syncStatus)
}
