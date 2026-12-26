import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { isTauriSync } from "@/lib/isTauri"
import { isNative } from "@/lib/native"

import { newBuildReady } from "./update"

const EVERY_MS = 30 * 60_000

/** Web only: the installed apps have their own updaters. */
export function UpdateBanner() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (isTauriSync() || isNative()) return () => undefined
    const check = () => {
      if (document.visibilityState === "visible") {
        void newBuildReady().then((next) => next && setReady(true))
      }
    }
    check()
    const timer = setInterval(check, EVERY_MS)
    document.addEventListener("visibilitychange", check)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", check)
    }
  }, [])

  if (!ready) return null
  return (
    <output className="flex flex-wrap items-center justify-center gap-3 border-b bg-muted px-4 py-2 text-sm">
      <span>A new version of BudgetLens is ready.</span>
      <Button type="button" size="sm" onClick={() => window.location.reload()}>
        Reload to update
      </Button>
    </output>
  )
}
