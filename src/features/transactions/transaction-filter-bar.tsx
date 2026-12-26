import { ChevronDown } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { IncludeExcludeFilter } from "@/components/ui/include-exclude-filter"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select } from "@/components/ui/select"
import { cn } from "@/lib/cn"

import { activeFilters } from "./active-filter-chips"
import { DatePresetChips } from "./date-preset-chips"
import type { TransactionViewFilters } from "./filtering"
import { isTransactionSort } from "./filtering"
import { SavedViewsBar } from "./saved-views-bar"
import { SearchHintChips } from "./search-hint-chips"

export interface TransactionFilterBarGroups {
  id: string
  name: string
}

interface TransactionFilterBarProps {
  filters: TransactionViewFilters
  groups: readonly TransactionFilterBarGroups[]
  merchantOptions: readonly string[]
  categoryOptions: readonly string[]
  accountOptions: readonly string[]
  providerOptions: readonly string[]
  transactionTypeOptions: readonly string[]
  onPatch: (patch: Partial<TransactionViewFilters>) => void
  onApply: (filters: TransactionViewFilters) => void
  onReset: () => void
}

/**
 * Progressive-disclosure wrapper for the Transactions filter controls.
 *
 * One compact row (search, Filters, sort) stays visible; date presets,
 * operator hints, saved views, and every facet select live behind the
 * "Filters" disclosure so results start above the fold. Open state is
 * session-only React state on purpose. Filtering behavior itself is untouched —
 * this component only reorganizes presentation and forwards patches.
 */
export function TransactionFilterBar({
  filters,
  groups,
  merchantOptions,
  categoryOptions,
  accountOptions,
  providerOptions,
  transactionTypeOptions,
  onPatch,
  onApply,
  onReset,
}: TransactionFilterBarProps) {
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false)

  // Search and sort have their own visible controls, so they are not counted.
  const filterCount = activeFilters(filters, groups).filter(
    (chip) => chip.key !== "search" && chip.key !== "sort",
  ).length

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-64">
          <Label className="sr-only" htmlFor="transaction-search">
            Search
          </Label>
          <Input
            id="transaction-search"
            type="search"
            className="h-9"
            placeholder="Search description, category, account…"
            value={filters.search}
            onChange={(event) => onPatch({ search: event.target.value })}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 flex-1 sm:flex-none"
          aria-expanded={moreFiltersOpen}
          aria-controls="more-filters"
          onClick={() => setMoreFiltersOpen((open) => !open)}
        >
          Filters{filterCount > 0 ? ` (${filterCount})` : ""}
          <ChevronDown
            className={cn("size-4 transition-transform", moreFiltersOpen && "rotate-180")}
            aria-hidden="true"
          />
        </Button>
        <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
          <Select
            id="transaction-sort"
            className="h-9"
            aria-label="Sort"
            value={filters.sort}
            onValueChange={(value) => {
              if (isTransactionSort(value)) onPatch({ sort: value })
            }}
            options={[
              { value: "date-desc", label: "Newest first" },
              { value: "date-asc", label: "Oldest first" },
              { value: "amount-desc", label: "Amount: high to low" },
              { value: "amount-asc", label: "Amount: low to high" },
              { value: "description", label: "Description" },
            ]}
          />
        </div>
      </div>

      {moreFiltersOpen && (
        <div id="more-filters" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div className="min-w-0 sm:col-span-2 xl:col-span-3">
            <DatePresetChips
              from={filters.from}
              to={filters.to}
              onChange={(range) => onPatch(range)}
            />
          </div>
          <div className="sm:col-span-2 xl:col-span-3">
            <SearchHintChips search={filters.search} />
          </div>
          <SavedViewsBar filters={filters} onApply={onApply} />
          <IncludeExcludeFilter
            label="Merchant"
            options={merchantOptions}
            included={filters.merchants}
            excluded={filters.excludedMerchants}
            onIncludedChange={(next) => onPatch({ merchants: next, merchant: "" })}
            onExcludedChange={(next) => onPatch({ excludedMerchants: next })}
          />
          <IncludeExcludeFilter
            label="Category"
            options={categoryOptions}
            included={filters.categories}
            excluded={filters.excludedCategories}
            onIncludedChange={(next) => onPatch({ categories: next, category: "" })}
            onExcludedChange={(next) => onPatch({ excludedCategories: next })}
          />
          <IncludeExcludeFilter
            label="Account"
            options={accountOptions}
            included={filters.accounts}
            excluded={filters.excludedAccounts}
            onIncludedChange={(next) => onPatch({ accounts: next, account: "" })}
            onExcludedChange={(next) => onPatch({ excludedAccounts: next })}
          />
          <IncludeExcludeFilter
            label="Provider"
            options={providerOptions}
            included={filters.providers}
            excluded={filters.excludedProviders}
            onIncludedChange={(next) => onPatch({ providers: next, provider: "" })}
            onExcludedChange={(next) => onPatch({ excludedProviders: next })}
          />
          <IncludeExcludeFilter
            label="Transaction type"
            options={transactionTypeOptions}
            included={filters.transactionTypes}
            excluded={filters.excludedTransactionTypes}
            onIncludedChange={(next) => onPatch({ transactionTypes: next, transactionType: "" })}
            onExcludedChange={(next) => onPatch({ excludedTransactionTypes: next })}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="filter-group">Group</Label>
            <Select
              id="filter-group"
              aria-label="Group"
              value={filters.group || "__all__"}
              onValueChange={(value) => onPatch({ group: value === "__all__" ? "" : value })}
              options={[
                { value: "__all__", label: "All" },
                ...groups.map((group) => ({ value: group.id, label: group.name })),
              ]}
            />
          </div>
          <div className="flex items-end">
            <Button variant="ghost" onClick={onReset}>
              Clear filters
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
