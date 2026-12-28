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
  switchStorageMode(storage, server ? "server" : "browser")
  // Server mode never offers demo data: the copy belongs to the server.
  if (server && storage.getItem(ONBOARDING_KEY) === null) {
    storage.setItem(
      ONBOARDING_KEY,
      JSON.stringify({ version: 1, choice: "empty", completedAt: new Date().toISOString() }),
    )
  }
}

boot()
