import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

import {
  createSync,
  deleteCloudCopy,
  disconnectSync,
  joinSync,
  syncNow,
  useCloudSync,
} from "./controller"
import { formatCode } from "./crypto"

const report = (error: unknown) =>
  toast.error(error instanceof Error ? error.message : "Sync failed.")

export function CloudSyncCard() {
  const { code, syncedAt, busy, error } = useCloudSync()
  const [input, setInput] = useState("")
  const [shown, setShown] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sync between devices</CardTitle>
        <CardDescription>
          See the same data on your computer and phone. It is encrypted on this device before it is
          stored online, and only your sync code can open it.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {code ? (
          <>
            <p className="text-muted-foreground" aria-live="polite">
              {busy
                ? "Syncing…"
                : syncedAt
                  ? `Last synced ${new Date(syncedAt).toLocaleString()}.`
                  : "Waiting for the first sync. Import some data, or add it on your other device."}
            </p>
            {shown ? (
              <div className="space-y-1 rounded-lg border p-3">
                <p data-private-name className="font-mono text-base break-all select-all">
                  {formatCode(code)}
                </p>
                <p className="text-muted-foreground">
                  On the other device, open Settings → Data &amp; backup and enter this code. Anyone
                  who has it can read your data, and it cannot be recovered if you lose it.
                </p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => void syncNow()}>
                Sync now
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShown(!shown)}>
                {shown ? "Hide code" : "Show code"}
              </Button>
              {shown ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(formatCode(code))
                      .then(() => toast.success("Code copied"), report)
                  }
                >
                  Copy
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={disconnectSync}>
                Turn off on this device
              </Button>
              <Button
                size="sm"
                variant={confirmingDelete ? "destructive" : "ghost"}
                onClick={() => {
                  if (!confirmingDelete) return setConfirmingDelete(true)
                  setConfirmingDelete(false)
                  void deleteCloudCopy().catch(report)
                }}
              >
                {confirmingDelete ? "Confirm: delete cloud copy" : "Delete cloud copy"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button size="sm" onClick={() => void createSync()}>
              Turn on sync
            </Button>
            <form
              className="space-y-1"
              onSubmit={(event) => {
                event.preventDefault()
                void joinSync(input).then(() => setInput(""), report)
              }}
            >
              <Label htmlFor="sync-code">Already syncing on another device? Enter its code</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="sync-code"
                  className="max-w-md font-mono"
                  autoComplete="off"
                  spellCheck={false}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                />
                <Button type="submit" size="sm" variant="outline" disabled={!input.trim()}>
                  Connect
                </Button>
              </div>
            </form>
          </>
        )}
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
