import { useEffect } from "react"

import { Button } from "@/components/ui/button"

import { syncNow, useCloudSync } from "./controller"

const EVERY_MS = 60_000

/** Keeps a connected device up to date, and asks when both sides changed. */
export function CloudSyncRunner() {
  const { conflict, busy, code } = useCloudSync()

  useEffect(() => {
    if (!code) return () => undefined
    const sync = () => void syncNow()
    sync()
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") sync()
    }, EVERY_MS)
    // Leaving sends local changes; returning picks up the other device's.
    document.addEventListener("visibilitychange", sync)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", sync)
    }
  }, [code])

  if (!conflict) return null
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-center gap-2 border-b bg-card px-4 py-2 text-sm"
    >
      <span>This device and your synced copy both changed. Which should be kept?</span>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => void syncNow("this-device")}
      >
        Keep this device
      </Button>
      <Button size="sm" disabled={busy} onClick={() => void syncNow("other-device")}>
        Use the synced copy
      </Button>
    </div>
  )
}
