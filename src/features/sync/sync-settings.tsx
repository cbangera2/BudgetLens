import { useState } from "react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { setSyncEnabled, syncEnabled } from "./preference"

/** Addresses the extension answers without being told about them. */
const BUILT_IN = /^(https:\/\/budgetlens\.cbangera\.com|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/

export function SyncSettings() {
  const [enabled, setEnabled] = useState(syncEnabled)
  const { origin } = window.location

  return (
    <Card>
      <CardHeader>
        <CardTitle>Credit Karma sync</CardTitle>
        <CardDescription>
          Adds a Sync button to Imports that fetches your data through the exporter extension.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => {
              setSyncEnabled(event.target.checked)
              setEnabled(event.target.checked)
            }}
          />
          <span>Show Credit Karma sync</span>
        </label>
        {enabled && !BUILT_IN.test(origin) ? (
          <p className="text-sm text-muted-foreground">
            You are running your own copy. In the extension, open <strong>Advanced</strong> and add{" "}
            <code className="break-all">{origin}</code>, then reload this page.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Self-hosting at another address? Add it in the extension under Advanced.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
