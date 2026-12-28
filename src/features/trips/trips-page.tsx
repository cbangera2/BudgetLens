import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { Plane, Plus, Upload } from "lucide-react"
import { useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { MenuItem } from "@/components/ui/menu"
import { PageHeader, PageLayout } from "@/components/ui/page-header"
import { Select } from "@/components/ui/select"
import { repositories } from "@/db/repositories"
import { formatMoney } from "@/features/dashboard/format"
import { useCanEdit } from "@/features/self-hosted/role"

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

const ALL = "all"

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
  const canEdit = useCanEdit()
  const data = useLiveQuery(() => Promise.all([repositories.transactions.list(), listTrips()]), [])
  const [adding, setAdding] = useState(false)
  const [year, setYear] = useState(ALL)
  const [destination, setDestination] = useState(ALL)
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
        (year === ALL || row.trip.startDate.startsWith(year)) &&
        (destination === ALL || row.trip.trip.destinations.includes(destination)),
    )
    .toSorted(SORTS[sort]?.compare)
  const overview = tripOverview(visible)

  return (
    <PageLayout>
      <PageHeader
        title="Trips"
        meta="What each trip cost, including travel booked ahead."
        secondaryActions={
          <MenuItem onSelect={() => fileInput.current?.click()}>
            <Upload aria-hidden="true" /> Import trips
          </MenuItem>
        }
        primaryAction={
          canEdit ? (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden="true" /> New trip
            </Button>
          ) : null
        }
      />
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
        <EmptyState
          icon={Plane}
          title="No trips yet"
          action={
            <Button variant="outline" onClick={() => fileInput.current?.click()}>
              <Upload className="size-4" aria-hidden="true" /> Import trips
            </Button>
          }
        >
          Add a trip by hand or import a BudgetLens trips JSON file. Matching transactions are
          suggested automatically.
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Select
              aria-label="Year"
              value={year}
              onValueChange={setYear}
              options={[
                { value: ALL, label: "All years" },
                ...years.map((value) => ({ value, label: value })),
              ]}
            />
            <Select
              aria-label="Destination"
              value={destination}
              onValueChange={setDestination}
              options={[
                { value: ALL, label: "All destinations" },
                ...places.map((value) => ({ value, label: value })),
              ]}
            />
            <div className="col-span-2 sm:col-span-1">
              <Select
                aria-label="Sort trips"
                value={sort}
                onValueChange={setSort}
                options={Object.entries(SORTS).map(([value, option]) => ({
                  value,
                  label: option.label,
                }))}
              />
            </div>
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
                  <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">{row.trip.name}</h2>
                        <p className="truncate text-sm text-muted-foreground">
                          {dateRange(row.trip)} · {plural(row.nights, "night")}
                        </p>
                      </div>
                      <div className="shrink-0 text-right whitespace-nowrap tabular-nums">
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
    </PageLayout>
  )
}
