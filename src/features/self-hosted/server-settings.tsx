import { Download } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { repositories } from "@/db/repositories"
import { createBackup } from "@/features/settings/backup"
import { backupFilename, shareBackupFile } from "@/lib/native"

import { selfHostedEngine } from "./engine"
import { RECEIPT_SIDECAR_KEY, sidecarHashes } from "./replica"
import { useCanEdit } from "./role"
import { useSyncStatus } from "./status"

/**
 * Download a backup of this device's copy. On a viewer, images are fetched from
 * the server first; any that cannot be fetched are counted, never hidden.
 */
export async function downloadDeviceBackup(): Promise<{ missingReceipts: number }> {
  const backup = await createBackup(repositories)
  await shareBackupFile(backupFilename(), JSON.stringify(backup, null, 2))
  const included = "receipts" in backup ? backup.receipts.length : 0
  const referenced = sidecarHashes(localStorage.getItem(RECEIPT_SIDECAR_KEY)).length
  return { missingReceipts: Math.max(0, referenced - included) }
}

export async function downloadBackupWithNotice(): Promise<boolean> {
  try {
    const { missingReceipts } = await downloadDeviceBackup()
    if (missingReceipts > 0) {
      toast.warning(
        `Backup exported without ${missingReceipts} receipt ${missingReceipts === 1 ? "image" : "images"}: ` +
          "the server could not be reached to fetch them.",
      )
    } else {
      toast.success("Backup exported")
    }
    return true
  } catch {
    toast.error("Could not create the backup")
    return false
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong."
}

function Confirmed({
  id,
  word,
  label,
  description,
  disabled,
  onConfirm,
  destructive,
}: {
  id: string
  word: string
  label: string
  description: string
  disabled?: boolean
  destructive?: boolean
  onConfirm: () => Promise<void>
}) {
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="text-sm">{description}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={id}>Type {word} to confirm</Label>
          <Input
            id={id}
            value={typed}
            autoComplete="off"
            className="w-40"
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        <Button
          type="button"
          variant={destructive ? "destructive" : "default"}
          disabled={disabled || busy || typed !== word}
          onClick={() => {
            setBusy(true)
            void onConfirm()
              .then(() => setTyped(""))
              .catch((error: unknown) => toast.error(errorText(error)))
              .finally(() => setBusy(false))
          }}
        >
          {label}
        </Button>
      </div>
    </div>
  )
}

function run(action: (() => Promise<void>) | undefined, success: string): void {
  if (!action) return
  void action()
    .then(() => toast.success(success))
    .catch((error: unknown) => toast.error(errorText(error)))
}

export function ServerSettings() {
  const status = useSyncStatus()
  const canEdit = useCanEdit()
  const engine = selfHostedEngine()
  const [code, setCode] = useState("")
  const blocked = status.blocked
  const reason = blocked?.reason

  const useServerCopy = async () => {
    // Never replace this copy without a backup of it.
    if (!(await downloadBackupWithNotice())) throw new Error("No backup, so nothing was replaced.")
    await engine?.useServerCopy()
  }

  const canReplaceServer =
    canEdit &&
    reason !== undefined &&
    [
      "epoch",
      "revision",
      "local-differs",
      "constraint",
      "invalid",
      "too-large",
      "abandoned-group",
      "lost-change",
    ].includes(reason)

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Server</CardTitle>
          <CardDescription>
            This copy of BudgetLens is served by your own server. One device edits; every other
            device keeps a read-only copy that works while the server sleeps.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p data-testid="self-hosted-role">
            {canEdit ? "This device edits." : "This device only views."}
          </p>
          <p>
            {status.online === null
              ? "Connecting to the server…"
              : status.online
                ? "The server is reachable."
                : "The server cannot be reached right now."}
            {status.lastSync
              ? ` Last synced ${new Date(status.lastSync).toLocaleString()}.`
              : " Not synced yet."}
          </p>
          {canEdit ? (
            <p data-testid="self-hosted-pending">
              {status.pending === 0
                ? "Every change is on the server."
                : `${status.pending} ${status.pending === 1 ? "change is" : "changes are"} waiting to be sent.`}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Device id {status.deviceId.slice(0, 8) || "…"}
          </p>
        </CardContent>
      </Card>

      {blocked ? (
        <Card className="border-amber-500/50" data-testid="self-hosted-blocked">
          <CardHeader>
            <CardTitle>Sync stopped</CardTitle>
            <CardDescription>
              {blocked.message} Nothing has been discarded:{" "}
              {status.pending > 0
                ? `${status.pending} unsent ${status.pending === 1 ? "change stays" : "changes stay"} on this device`
                : "this device keeps its copy"}{" "}
              until you choose what to do.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void downloadBackupWithNotice()}
              >
                <Download className="size-4" aria-hidden="true" />
                Download a backup of this device
              </Button>
              {reason === "build" ? (
                <Button type="button" onClick={() => window.location.reload()}>
                  Reload
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => run(engine?.retry.bind(engine), "Trying again")}
                >
                  Try again
                </Button>
              )}
            </div>
            {canReplaceServer ? (
              <Confirmed
                id="replace-server"
                word="REPLACE"
                label="Replace the server copy"
                description="Make the server hold exactly this device's copy. The server saves a snapshot of its current copy first, and every viewer reloads."
                onConfirm={async () => {
                  await engine?.replaceServerCopy()
                  toast.success("The server now holds this device's copy")
                }}
              />
            ) : null}
            {reason !== "build" ? (
              <Confirmed
                id="use-server"
                word="USE SERVER"
                label="Use the server's copy"
                description="Replace this device's copy with the server's. A backup of this device's copy is downloaded first."
                onConfirm={async () => {
                  await useServerCopy()
                  toast.success("This device now holds the server's copy")
                }}
              />
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Editing</CardTitle>
          <CardDescription>
            Only one device edits at a time. To make this device the editor, run{" "}
            <code>pnpm self-hosted claim-code --data &lt;folder&gt;</code> on the server and enter
            the code here.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {canEdit ? (
            <Button
              type="button"
              variant="outline"
              disabled={status.busy}
              onClick={() => run(engine?.release.bind(engine), "This device now only views")}
            >
              Stop editing on this device
            </Button>
          ) : status.hasWriter ? (
            <p className="text-sm">
              Another device edits. Stop editing there first, or run{" "}
              <code>pnpm self-hosted release-writer</code> on the server if that device is lost.
            </p>
          ) : (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                run(
                  engine ? () => engine.claim(code).then(() => setCode("")) : undefined,
                  "This device now edits",
                )
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="claim-code">Claim code</Label>
                <Input
                  id="claim-code"
                  value={code}
                  autoComplete="off"
                  className="w-48"
                  onChange={(event) => setCode(event.target.value)}
                />
              </div>
              <Button type="submit" disabled={status.busy || code.trim() === ""}>
                Make this device the editor
              </Button>
            </form>
          )}
          {canEdit && status.browserDataAvailable && status.serverEmpty ? (
            <div className="space-y-2 rounded-lg border p-3 text-sm">
              <p>
                This browser also holds BudgetLens data from before server mode. Upload it to the
                empty server?
              </p>
              <Button
                type="button"
                onClick={() => run(engine?.uploadBrowserData.bind(engine), "Browser data uploaded")}
              >
                Upload this browser's data
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle>Delete data</CardTitle>
          <CardDescription>
            Wiping the server and resetting this device are separate. Data that this browser kept
            before server mode is never touched.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {canEdit ? (
            <Confirmed
              id="wipe-server"
              word="WIPE"
              destructive
              label="Wipe the server copy"
              description="Empty the server copy. The server saves a snapshot first. This device and every viewer become empty too."
              onConfirm={async () => {
                await engine?.wipeServer()
                toast.success("The server copy was wiped")
              }}
            />
          ) : null}
          <Confirmed
            id="reset-device"
            word="RESET"
            destructive
            label="Reset this device"
            disabled={canEdit && status.pending > 0}
            description={
              canEdit && status.pending > 0
                ? "This device has changes the server does not have yet. Send them first, or download a backup and use the server's copy."
                : "Forget this device's copy and load it again from the server. Nothing is sent to the server."
            }
            onConfirm={async () => {
              await engine?.resetThisDevice()
              toast.success("This device was reset")
            }}
          />
        </CardContent>
      </Card>
    </>
  )
}
