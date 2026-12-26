import { useSyncExternalStore } from "react"

/** Fired when stored preferences change in this tab (edit, restore, wipe). */
export const PREFERENCES_EVENT = "budgetlens:preferences"

export function notifyPreferencesChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PREFERENCES_EVENT))
}

export function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writePreference(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage may be unavailable (private mode, quota); the choice just does not persist.
  }
  notifyPreferencesChanged()
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("storage", listener)
  window.addEventListener(PREFERENCES_EVENT, listener)
  return () => {
    window.removeEventListener("storage", listener)
    window.removeEventListener(PREFERENCES_EVENT, listener)
  }
}

/** The stored string for `key`, re-rendering the caller whenever it changes. */
export function usePreference(key: string): string | null {
  return useSyncExternalStore(subscribe, () => readPreference(key))
}
