import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { isTauriSync } from "@/lib/isTauri"
import { isNative } from "@/lib/native"

import { commitsBehind, HOSTED_ORIGIN, newBuildReady, UPDATE_COMMAND } from "./update"

type Result = { kind: "idle" | "checking" | "reload" | "current" | "unknown" } | { behind: number }

export function WebUpdateCard() {
  const [result, setResult] = useState<Result>({ kind: "idle" })
  if (isTauriSync() || isNative()) return null
  const hosted = window.location.origin === HOSTED_ORIGIN

  async function check() {
    setResult({ kind: "checking" })
    if (await newBuildReady()) return setResult({ kind: "reload" })
    if (hosted) return setResult({ kind: "current" })
    const behind = await commitsBehind()
    if (behind === null) return setResult({ kind: "unknown" })
    setResult(behind === 0 ? { kind: "current" } : { behind })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Updates</CardTitle>
        <CardDescription>
          {hosted
            ? "You get new versions by reloading the page."
            : "For your own copy, checking asks GitHub what has changed since it was built."}{" "}
          Build {__BUILD_SHA__.slice(0, 7) || "unknown"}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <output className="block">
          {"behind" in result ? (
            <>
              Your copy is {result.behind.toLocaleString()} change
              {result.behind === 1 ? "" : "s"} behind. In its folder, run{" "}
              <code>{UPDATE_COMMAND}</code>, then reload.
            </>
          ) : result.kind === "current" ? (
            "You are on the latest version."
          ) : result.kind === "reload" ? (
            "A new version is ready."
          ) : result.kind === "unknown" ? (
            "Could not compare this copy with GitHub. You may be offline or have local changes."
          ) : null}
        </output>
        {"kind" in result && result.kind === "reload" ? (
          <Button type="button" onClick={() => window.location.reload()}>
            Reload to update
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={"kind" in result && result.kind === "checking"}
            onClick={() => void check()}
          >
            Check for updates
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
