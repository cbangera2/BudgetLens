import { Link } from "@tanstack/react-router"
import { useEffect } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { isServerMode } from "./mode"
import { READ_ONLY_BLOCKED_EVENT, useCanEdit } from "./role"
import { useSyncStatus } from "./status"

function asOf(iso: string | null): string {
  if (!iso) return "not loaded yet"
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

/** Tells the user, once in a while, that this device only views. */
function useReadOnlyToast(): void {
  useEffect(() => {
    let last = 0
    const onBlocked = () => {
      if (Date.now() - last < 5_000) return
      last = Date.now()
      toast.info("This device only views. Edits are made on the device that edits.")
    }
    window.addEventListener(READ_ONLY_BLOCKED_EVENT, onBlocked)
    return () => window.removeEventListener(READ_ONLY_BLOCKED_EVENT, onBlocked)
  }, [])
}

function Banner({ tone, children }: { tone: "info" | "warn"; children: React.ReactNode }) {
  return (
    <div
      aria-live="polite"
      data-testid="self-hosted-banner"
      className={
        tone === "warn"
          ? "border-b border-amber-500/40 bg-amber-500/10 text-sm"
          : "border-b bg-muted/50 text-sm text-muted-foreground"
      }
    >
      <div className="mx-auto flex max-w-(--shell-max) flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6">
        {children}
      </div>
    </div>
  )
}

function ServerBanner() {
  const status = useSyncStatus()
  const canEdit = useCanEdit()
  useReadOnlyToast()

  if (status.reloadNeeded) {
    return (
      <Banner tone="warn">
        <span>The server runs a newer version of BudgetLens.</span>
        <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </Banner>
    )
  }
  if (status.blocked) {
    return (
      <Banner tone="warn">
        <span>
          {status.pending > 0
            ? `${status.pending} ${status.pending === 1 ? "change" : "changes"} on this device ${status.pending === 1 ? "is" : "are"} not on the server.`
            : "Sync with the server stopped."}{" "}
          {status.blocked.message}
        </span>
        <Link to="/settings" search={{ section: "server" }} className="font-medium underline">
          Review in Settings
        </Link>
      </Banner>
    )
  }
  if (!canEdit) {
    return (
      <Banner tone="info">
        <span>View only. Data as of {asOf(status.lastSync)}.</span>
        {status.online === false ? <span>The server cannot be reached right now.</span> : null}
      </Banner>
    )
  }
  if (status.pending > 0 && status.online === false) {
    return (
      <Banner tone="info">
        <span>
          {status.pending} {status.pending === 1 ? "change" : "changes"} waiting for the server.
        </span>
      </Banner>
    )
  }
  return null
}

/** Sync status for server mode; renders nothing in browser mode. */
export function SelfHostedBanner() {
  return isServerMode() ? <ServerBanner /> : null
}
