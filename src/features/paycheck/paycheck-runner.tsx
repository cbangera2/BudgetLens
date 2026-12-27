import { liveQuery } from "dexie"
import { useEffect } from "react"

import { database } from "@/db/database"
import { PREFERENCES_EVENT } from "@/lib/preference"

import { readPlans } from "./model"
import { reconcilePaychecks } from "./reconcile"

/** Adds contributions whenever paychecks or plans change (import, sync, edit). */
export function PaycheckRunner() {
  useEffect(() => {
    let queue = Promise.resolve()
    const run = () => {
      queue = queue
        .then(() => reconcilePaychecks(readPlans()))
        .catch((error: unknown) => console.error("Paycheck contributions failed", error))
    }
    const subscription = liveQuery(() => database.transactions.toArray()).subscribe(run)
    window.addEventListener(PREFERENCES_EVENT, run)
    window.addEventListener("storage", run)
    return () => {
      subscription.unsubscribe()
      window.removeEventListener(PREFERENCES_EVENT, run)
      window.removeEventListener("storage", run)
    }
  }, [])
  return null
}
