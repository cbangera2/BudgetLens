import { useSyncExternalStore } from "react"

import { isServerMode, readCachedRole, ROLE_KEY, type Role } from "./mode"

/** Fired when a write is refused because this device only views. */
export const READ_ONLY_BLOCKED_EVENT = "budgetlens:read-only-blocked"
const ROLE_EVENT = "budgetlens:selfhost-role"

let role: Role | null = null

/** This device's role in server mode. Browser mode always edits. */
export function currentRole(): Role {
  if (!isServerMode()) return "writer"
  role ??= readCachedRole()
  return role
}

export function setRole(next: Role): void {
  if (role === next) return
  role = next
  try {
    localStorage.setItem(ROLE_KEY, next)
  } catch {
    // The cache only speeds up the next start; the server stays the authority.
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ROLE_EVENT))
}

/** Tests only. */
export function resetRoleForTests(): void {
  role = null
}

export function notifyReadOnlyBlocked(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(READ_ONLY_BLOCKED_EVENT))
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(ROLE_EVENT, listener)
  return () => window.removeEventListener(ROLE_EVENT, listener)
}

/** False on a server-mode viewer; edit and import controls hide when it is. */
export function useCanEdit(): boolean {
  return useSyncExternalStore(subscribe, () => currentRole() === "writer")
}

export class ReadOnlyError extends Error {
  constructor() {
    super("This device only views. Edits are made on the device that edits.")
    this.name = "ReadOnlyError"
  }
}

/** Dexie wraps errors from its middleware, keeping the name. */
export function isReadOnlyError(error: unknown): boolean {
  return error instanceof Error && error.name === "ReadOnlyError"
}
