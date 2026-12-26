import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { Plus, Upload } from "lucide-react"
import { useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { repositories } from "@/db/repositories"
import { formatMoney } from "@/features/dashboard/format"

import { listTrips, importTrips } from "./store"
import { summarizeTrips, tripOverview, type TripRollup, type TripSummary } from "./summary"
import { parseTripFile } from "./trip-file"
import { CategoryBar, CoverageNote, dateRange, plural, Stat, TripForm } from "./trip-parts"

interface SortOption {
  label: string
  compare: (a: TripSummary, b: TripSummary) => number
}

const SORTS: Record<string, SortOption> = {
  newest: {
    label: "Newest first",
    compare: (a, b) => b.trip.startDate.localeCompare(a.trip.startDate),
  },
  oldest: {
    label: "Oldest first",
    compare: (a, b) => a.trip.startDate.localeCompare(b.trip.startDate),
  },
  total: {
    label: "Highest total",
    compare: (a, b) => b.totalMinor - a.totalMinor,
  },
  perDay: {
    label: "Highest per day",
    compare: (a, b) => b.perDayMinor - a.perDayMinor,
  },
  nights: {
    label: "Longest",
    compare: (a, b) => b.nights - a.nights,
  },
}

const selectClass = "h-9 w-full min-w-0 rounded-lg border bg-background px-2 text-sm"

function RollupCard({ title, rows }: { title: string; rows: TripRollup[] }) {
  const [all, setAll] = useState(false)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-1 text-sm">
        {(all ? rows : rows.slice(0, 6)).map((row) => (
          <div key={row.name} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">
              {row.name}{" "}
              <span className="text-muted-foreground">· {plural(row.trips, "trip")}</span>
            </span>
            <span className="tabular-nums">{formatMoney(row.amountMinor)}</span>
          </div>
        ))}
        {rows.length > 6 && (
          <Button variant="ghost" size="sm" onClick={() => setAll((value) => !value)}>
            {all ? "Show fewer" : `Show all ${rows.length}`}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

export function TripsPageContent() {
  const data = useLiveQuery(() => Promise.all([repositories.transactions.list(), listTrips()]), [])
  const [adding, setAdding] = useState(false)
  const [year, setYear] = useState("")
  const [destination, setDestination] = useState("")
  const [sort, setSort] = useState("newest")
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const summaries = useMemo(() => (data ? summarizeTrips(data[0], data[1]) : []), [data])

  if (!data) return <output>Loading trips…</output>

  async function importFile(file: File) {
    try {
      const { added, updated } = await importTrips(parseTripFile(await file.text()))
      setMessage({
        text: `Imported ${plural(added, "new trip")} and updated ${updated}.`,
        error: false,
      })
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : "The trips could not be imported.",
        error: true,
      })
    }
  }

  const years = [...new Set(summaries.map((row) => row.trip.startDate.slice(0, 4)))]
    .toSorted()
    .toReversed()
  const places = [...new Set(summaries.flatMap((row) => row.trip.trip.destinations))].toSorted()
  const visible = summaries
    .filter(
      (row) =>
        (!year || row.trip.startDate.startsWith(year)) &&
        (!destination || row.trip.trip.destinations.includes(destination)),
    )
    .toSorted(SORTS[sort]?.compare)
  const overview = tripOverview(visible)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Trips</h1>
          <p className="mt-1 text-muted-foreground">
            What each trip cost, including travel booked ahead of time.
          </p>
        </div>
        <div className="flex gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            aria-label="Trips file"
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ""
              if (file) void importFile(file)
            }}
          />
          <Button variant="outline" onClick={() => fileInput.current?.click()}>
            <Upload className="size-4" aria-hidden="true" /> Import trips
          </Button>
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden="true" /> New trip
          </Button>
        </div>
      </div>

      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? "text-sm text-destructive" : "text-sm"}
        >
          {message.text}
        </p>
      )}
      {adding && <TripForm onClose={() => setAdding(false)} />}

      {summaries.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <p className="font-medium">No trips yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add a trip by hand or import a BudgetLens trips JSON file. Matching transactions are
              suggested automatically.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <select
              aria-label="Year"
              className={selectClass}
              value={year}
              onChange={(event) => setYear(event.target.value)}
            >
              <option value="">All years</option>
              {years.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <select
              aria-label="Destination"
              className={selectClass}
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
            >
              <option value="">All destinations</option>
              {places.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <select
              aria-label="Sort trips"
              className={`${selectClass} col-span-2`}
              value={sort}
              onChange={(event) => setSort(event.target.value)}
            >
              {Object.entries(SORTS).map(([value, option]) => (
                <option key={value} value={value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <section aria-label="Trip summary" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat
              label="Trip spending"
              value={formatMoney(overview.totalMinor)}
              hint={plural(visible.length, "trip")}
            />
            <Stat
              label="Average per trip"
              value={formatMoney(overview.averageMinor)}
              hint={`${plural(overview.measuredCount, "trip")} with spending`}
            />
            <div className="col-span-2 lg:col-span-1">
              <Stat
                label="Most expensive"
                value={
                  overview.mostExpensive ? formatMoney(overview.mostExpensive.totalMinor) : "—"
                }
                hint={overview.mostExpensive?.trip.name ?? "No spending yet"}
              />
            </div>
          </section>

          <section aria-label="Trips" className="grid grid-cols-[minmax(0,1fr)] gap-3">
            {visible.map((row) => (
              <Link
                key={row.trip.id}
                to="/trips/$tripId"
                params={{ tripId: row.trip.id }}
                className="block rounded-2xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Card className="transition-shadow hover:shadow-md">
                  <CardContent className="grid gap-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">{row.trip.name}</h2>
                        <p className="truncate text-sm text-muted-foreground">
                          {dateRange(row.trip)} · {plural(row.nights, "night")}
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="font-semibold">{formatMoney(row.totalMinor)}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatMoney(row.perDayMinor)} / day
                        </p>
                      </div>
                    </div>
                    <CategoryBar categories={row.categories} />
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <CoverageNote coverage={row.coverage} />
                      {row.trip.trip.status === "planned" && row.coverage !== "upcoming" && (
                        <span>Planned</span>
                      )}
                      {row.reimbursedMinor > 0 && (
                        <span>{formatMoney(row.reimbursedMinor)} reimbursed, not counted</span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
            {visible.length === 0 && (
              <p className="text-sm text-muted-foreground">No trips match these filters.</p>
            )}
          </section>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
            <RollupCard title="By year" rows={overview.byYear} />
            <RollupCard title="By destination" rows={overview.byDestination} />
          </div>
          <p className="text-xs text-muted-foreground">
            A trip with several destinations counts in full under each one.
          </p>
        </>
      )}
    </div>
  )
}
