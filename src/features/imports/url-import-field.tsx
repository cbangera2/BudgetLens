import { type FormEvent, useEffect, useId, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { fetchImportFile, linkHosts } from "@/features/imports/url-import"

interface UrlImportFieldProps {
  /** Links carried by the page address, loaded as soon as the page opens. */
  linked: readonly string[]
  disabled: boolean
  /** `automatic` is true when nobody clicked, so nothing may be saved yet. */
  onFiles: (files: File[], automatic: boolean) => void
}

export function UrlImportField({ linked, disabled, onFiles }: UrlImportFieldProps) {
  const inputId = useId()
  const [typed, setTyped] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const links = typed.trim() ? typed.trim().split(/\s+/) : [...linked]
  const hosts = linkHosts(links)

  async function load(automatic: boolean) {
    if (links.length === 0) return
    setLoading(true)
    setError("")
    try {
      onFiles(await Promise.all(links.map(fetchImportFile)), automatic)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The link could not be loaded.")
    } finally {
      setLoading(false)
    }
  }

  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    void load(true)
    // Only for the links the page opened with.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    void load(false)
  }

  return (
    <form className="space-y-2" onSubmit={submit}>
      <Label htmlFor={inputId}>Or load from a link</Label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          type="text"
          inputMode="url"
          autoComplete="off"
          value={typed}
          placeholder={
            linked.length > 0
              ? `${linked.length} linked file${linked.length === 1 ? "" : "s"} ready`
              : "https://example.com/transactions.csv"
          }
          disabled={disabled || loading}
          onChange={(event) => setTyped(event.currentTarget.value)}
        />
        <Button type="submit" disabled={disabled || loading || links.length === 0}>
          {loading ? "Loading…" : "Load"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {hosts
          ? `Downloads from ${hosts}. Only open links you trust.`
          : "A direct link to a CSV or JSON file."}{" "}
        Nothing is saved until you confirm, except a trip list you load here.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  )
}
