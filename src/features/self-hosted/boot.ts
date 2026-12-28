// Runs before every other module (first import of main.tsx): settings must be
// swapped to this page's mode before anything reads them.

import { isServerMode, switchStorageMode } from "./mode"

const ONBOARDING_KEY = "budgetlens.onboarding.v1"

function boot(): void {
  let storage: Storage
  try {
    storage = window.localStorage
  } catch {
    return
  }
  const server = isServerMode()
  const switched = switchStorageMode(storage, server ? "server" : "browser")
  // Server mode is off at this origin now: its offline shell must not linger.
  if (switched && !server && "serviceWorker" in navigator) {
    void navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const registration of registrations) {
        if (registration.active?.scriptURL.endsWith("/sw.js")) void registration.unregister()
      }
    })
  }
  // Server mode never offers demo data: the copy belongs to the server.
  if (server && storage.getItem(ONBOARDING_KEY) === null) {
    storage.setItem(
      ONBOARDING_KEY,
      JSON.stringify({ version: 1, choice: "empty", completedAt: new Date().toISOString() }),
    )
  }
}

boot()
