import { database } from "@/db/database"
import { setRemoteReceiptLoader } from "@/features/receipts/storage"

import { startSelfHosted } from "./engine"

/** Server mode only: start sync and fetch receipt images this device lacks. */
export function startServerMode(): void {
  const engine = startSelfHosted(database)
  setRemoteReceiptLoader(async (hash) => (await engine.api()).blob(hash))
  // The offline shell: lets the phone open its copy while the server sleeps.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
      console.warn("BudgetLens: offline shell unavailable", error)
    })
  }
}
