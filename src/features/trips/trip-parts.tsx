import { useId, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select } from "@/components/ui/select"
import type { TripStatus } from "@/domain/models"
import { useCategoryStyles } from "@/features/categories/store"
import { formatMoney } from "@/features/dashboard/format"

import type { Trip } from "./assign"
import { saveTrip } from "./store"
import type { Coverage, TripSummary } from "./summary"

export function formatDay(date: string, options?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...options,
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`))
}

export function dateRange(trip: Trip): string {
  return `${formatDay(trip.startDate)} – ${formatDay(trip.endDate)}`
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`
}

const COVERAGE_TEXT: Record<Coverage, string | null> = {
  ok: null,
  sparse: "Little transaction data",
  none: "No transaction data",
  upcoming: "Upcoming",
  outside: "Outside your imported transactions",
}

export function CoverageNote({ coverage }: { coverage: Coverage }) {
  const text = COVERAGE_TEXT[coverage]
  return text ? (
    <span className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground">
      {text}
    </span>
  ) : null
}

/** One stacked bar of a trip's spending by category, in the category colours. */
export function CategoryBar({ categories }: { categories: TripSummary["categories"] }) {
  const { colorFor } = useCategoryStyles()
  const total = categories.reduce((sum, entry) => sum + entry.amountMinor, 0)
  if (!total) return <div className="h-2 rounded-full bg-muted" />
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-muted">
      <span className="sr-only">
        {categories.map((entry) => `${entry.name} ${formatMoney(entry.amountMinor)}`).join(", ")}
      </span>
      {categories.map((entry) => (
        <span
          key={entry.name}
          title={`${entry.name} ${formatMoney(entry.amountMinor)}`}
          style={{
            width: `${(entry.amountMinor / total) * 100}%`,
            backgroundColor: colorFor(entry.name),
          }}
        />
      ))}
    </div>
  )
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="truncate text-xl font-semibold tabular-nums">{value}</p>
        {hint && <p className="truncate text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  )
}

const fieldClass =
  "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"

export function TripForm({ trip, onClose }: { trip?: Trip; onClose: () => void }) {
  const id = useId()
  const [name, setName] = useState(trip?.name ?? "")
  const [start, setStart] = useState(trip?.startDate ?? "")
  const [end, setEnd] = useState(trip?.endDate ?? "")
  const [destinations, setDestinations] = useState(trip?.trip.destinations.join("\n") ?? "")
  const [notes, setNotes] = useState(trip?.trip.notes ?? "")
  const [status, setStatus] = useState<TripStatus>(trip?.trip.status ?? "taken")
  const [error, setError] = useState("")

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim() || !start || !end || start > end) {
      setError("Enter a name, and a start date that is not after the end date.")
      return
    }
    try {
      await saveTrip({
        ...(trip ? { id: trip.id } : {}),
        name: name.trim(),
        start,
        end,
        destinations: destinations.split("\n"),
        notes,
        status,
      })
      onClose()
    } catch {
      setError("The trip could not be saved.")
    }
  }

  return (
    <Dialog onClose={onClose}>
      <div className="grid gap-4 p-4 sm:p-6">
        <DialogTitle className="text-lg font-semibold">
          {trip ? "Edit trip" : "New trip"}
        </DialogTitle>
        <form
          className="grid gap-4 sm:grid-cols-2"
          noValidate
          onSubmit={(event) => {
            void submit(event)
          }}
        >
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor={`${id}-name`}>Trip name</Label>
            <Input
              id={`${id}-name`}
              value={name}
              maxLength={100}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-start`}>Start date</Label>
            <DatePicker id={`${id}-start`} value={start} onChange={setStart} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-end`}>End date</Label>
            <DatePicker id={`${id}-end`} value={end} onChange={setEnd} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-places`}>Destinations (one per line)</Label>
            <textarea
              id={`${id}-places`}
              rows={3}
              placeholder={"Austin, TX\nLisbon"}
              className={fieldClass}
              value={destinations}
              onChange={(event) => setDestinations(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-notes`}>Notes</Label>
            <textarea
              id={`${id}-notes`}
              rows={3}
              className={fieldClass}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-status`}>Status</Label>
            <Select
              id={`${id}-status`}
              value={status}
              onValueChange={(value) => setStatus(value === "planned" ? "planned" : "taken")}
              options={[
                { value: "taken", label: "Taken" },
                { value: "planned", label: "Planned" },
              ]}
            />
          </div>
          <div className="flex items-end justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save trip</Button>
          </div>
        </form>
      </div>
    </Dialog>
  )
}
