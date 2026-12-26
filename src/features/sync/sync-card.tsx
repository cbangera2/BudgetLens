import { useLiveQuery } from "dexie-react-hooks"
import { RefreshCw } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { repositories } from "@/db/repositories"
import { useIsDemoData } from "@/features/demo/demo-seed"
import { toIsoDate } from "@/features/transactions/date-presets"

import { extensionPresent, fetchSyncFile, syncRange, type SyncRange } from "./credit-karma"

export function SyncCard({
  disabled,
  onFile,
}: {
  disabled: boolean
  /** Receives the synced data, to be previewed like any picked file. */
  onFile: (file: File) => void
}) {
  const demo = useIsDemoData()
  const dates = useLiveQuery(
    async () => (await repositories.transactions.list()).map((row) => row.date),
    [],
  )
  // Only dates the user changed; the rest follow the stored data.
  const [chosen, setChosen] = useState<Partial<SyncRange>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const today = toIsoDate(new Date())
  // Sample rows say nothing about where the user's own data ends.
  const suggested = syncRange(demo ? [] : (dates ?? []), today)
  const range = { ...suggested, ...chosen }
  const latest = demo ? undefined : dates?.toSorted().at(-1)

  async function sync() {
    setBusy(true)
    setError("")
    try {
      if (!(await extensionPresent())) {
        throw new Error(
          "The exporter extension did not answer. In Chrome, open chrome://extensions, turn on Developer mode, then Load unpacked (or reload it if it is listed). Reload this page afterwards.",
        )
      }
      onFile(await fetchSyncFile(range))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The sync failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sync from Credit Karma</CardTitle>
        <CardDescription>
          {latest
            ? `Your data ends ${latest}. The dates start a week earlier to catch late charges.`
            : "Fetch your transactions and balances without exporting a file."}{" "}
          Needs desktop Chrome and the exporter extension. You review the preview before anything is
          saved.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-40">
            <DatePicker
              aria-label="Sync from"
              value={range.from}
              onChange={(from) => setChosen({ ...chosen, from })}
            />
          </div>
          <span className="text-sm text-muted-foreground">to</span>
          <div className="w-40">
            <DatePicker
              aria-label="Sync to"
              value={range.to}
              onChange={(to) => setChosen({ ...chosen, to })}
            />
          </div>
          <Button
            type="button"
            disabled={disabled || busy || !dates || !range.from || range.from > range.to}
            onClick={() => void sync()}
          >
            <RefreshCw className={busy ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />
            {busy ? "Syncing…" : "Sync"}
          </Button>
        </div>
        {busy ? (
          <output className="text-sm text-muted-foreground">
            If Credit Karma has signed you out, its tab opens. Sign in there and the sync finishes
            on its own.
          </output>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
