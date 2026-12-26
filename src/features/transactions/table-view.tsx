import { SlidersHorizontal } from "lucide-react"
import { useMemo } from "react"

import { readPreference, usePreference, writePreference } from "@/lib/preference"
import { useDismissableDetails } from "@/lib/use-dismissable-details"

export const TABLE_VIEW_KEY = "budgetlens.transactions.view.v1"
/** The earlier all-or-nothing "More columns" switch, still honoured. */
const LEGACY_EXTRA_KEY = "budgetlens.transactions.extra-columns.v1"

export const OPTIONAL_COLUMNS = [
  ["account", "Account"],
  ["provider", "Provider / type"],
  ["balance", "Running balance"],
  ["shared", "Shared"],
] as const

export type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number][0]

export interface TableView {
  columns: ReadonlySet<OptionalColumn>
  compact: boolean
}

function parse(raw: string | null): TableView {
  try {
    const value: unknown = JSON.parse(raw ?? "")
    if (typeof value === "object" && value !== null && "columns" in value) {
      const columns: unknown = value.columns
      if (Array.isArray(columns)) {
        return {
          columns: new Set(OPTIONAL_COLUMNS.map(([id]) => id).filter((id) => columns.includes(id))),
          compact: "compact" in value && value.compact === true,
        }
      }
    }
  } catch {
    // Nothing chosen yet.
  }
  const extra = readPreference(LEGACY_EXTRA_KEY) === "shown"
  return {
    columns: new Set(extra ? OPTIONAL_COLUMNS.map(([id]) => id) : ["account"]),
    compact: false,
  }
}

export function useTableView() {
  const raw = usePreference(TABLE_VIEW_KEY)
  const view = useMemo(() => parse(raw), [raw])
  const save = (next: TableView) =>
    writePreference(
      TABLE_VIEW_KEY,
      JSON.stringify({ columns: [...next.columns], compact: next.compact }),
    )
  return { view, save }
}

export function TableViewMenu({
  view,
  onChange,
}: {
  view: TableView
  onChange: (view: TableView) => void
}) {
  const menu = useDismissableDetails()
  return (
    <details ref={menu} className="relative">
      <summary className="flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-md px-3 text-xs font-medium hover:bg-accent">
        <SlidersHorizontal className="size-3.5" aria-hidden="true" />
        View
      </summary>
      <div className="absolute right-0 z-20 mt-1 grid w-52 rounded-lg border bg-card p-2 text-sm shadow-lg">
        <div className="hidden md:grid">
          <p className="px-1 py-1 text-xs font-semibold text-muted-foreground">Columns</p>
          {OPTIONAL_COLUMNS.map(([id, label]) => (
            <label key={id} className="flex min-h-9 items-center gap-2 px-1">
              <input
                type="checkbox"
                checked={view.columns.has(id)}
                onChange={(event) => {
                  const columns = new Set(view.columns)
                  if (event.target.checked) columns.add(id)
                  else columns.delete(id)
                  onChange({ ...view, columns })
                }}
              />
              {label}
            </label>
          ))}
        </div>
        <label className="flex min-h-11 items-center gap-2 px-1 md:border-t">
          <input
            type="checkbox"
            checked={view.compact}
            onChange={(event) => onChange({ ...view, compact: event.target.checked })}
          />
          Compact rows
        </label>
      </div>
    </details>
  )
}
