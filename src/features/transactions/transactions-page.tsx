import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Download,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Users,
  X,
} from "lucide-react"
import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select } from "@/components/ui/select"
import { repositories } from "@/db/repositories"
import type { Transaction, TransactionDraft } from "@/domain/models"
import { DEFAULT_SHARE_COUNT, effectiveTransactionAmountMinor } from "@/domain/models"
import { cashFlowKind } from "@/domain/spending"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { CategoryPill } from "@/features/categories/category-pill"
import { formatMoney } from "@/features/dashboard/format"
import { pruneReceiptsAfterUndo } from "@/features/receipts/receipts"
import { readReceiptSidecar } from "@/features/receipts/sidecar"
import { linkedCounterparts, REIMBURSEMENT_LABEL } from "@/features/reimbursement/reimbursement"
import { SplitDialog } from "@/features/splits/split-dialog"
import { splitTransaction } from "@/features/splits/split-operations"
import {
  collectSplitParentIds,
  isActiveTransaction,
  isSplitChild,
  isSupersededSplitParent,
  onlyActiveTransactions,
} from "@/features/splits/splits"
import { detectTransferPairs, transferPairIds } from "@/features/transfers/detection"
import { useTransferFlags } from "@/features/transfers/store"
import { TransferBadge } from "@/features/transfers/transfers-section"
import { cn } from "@/lib/cn"
import { notifyDeletedWithUndo, toastDeleteFailed, UNDO_TTL_MS } from "@/lib/undo-buffer"

import { ActiveFilterChips } from "./active-filter-chips"
import {
  buildTransactionsExportFilename,
  downloadCsvFile,
  serializeTransactionsToCsv,
} from "./csv-export"
import { formatDay, totalsByDay } from "./day-groups"
import { FilteredSummary } from "./filtered-summary"
import {
  defaultTransactionFilters,
  filterAndSortTransactions,
  parseTransactionFilters,
  serializeTransactionFilters,
  type TransactionViewFilters,
} from "./filtering"
import { summarizeTransactions } from "./summary"
import { TransactionFilterBar } from "./transaction-filter-bar"
import { TransactionForm } from "./transaction-form"
import {
  areReceiptCountsEqual,
  clampPage,
  computeRunningBalances,
  formatRelativeDate,
  nextColumnSort,
  shouldIgnoreRowClick,
  sortTransactionsByColumn,
  type TransactionColumnKey,
  type TransactionColumnSortState,
} from "./transaction-list-utils"

const pageSize = 50

/** Income is the only coloured amount; neutral money movement is muted. */
function amountTone(transaction: Transaction): string {
  const kind = cashFlowKind(transaction)
  if (kind === "income") return "text-positive"
  return kind === "expense" ? "" : "text-muted-foreground"
}
const EXTRA_COLUMNS_KEY = "budgetlens.transactions.extra-columns.v1"
const RECEIPT_PRUNE_DELAY_MS = UNDO_TTL_MS + 1000

interface PendingBulkChange {
  /** Completes the sentence "Update N transactions: …". */
  label: string
  changes: Partial<TransactionDraft>
}

function readExtraColumns(): boolean {
  try {
    return localStorage.getItem(EXTRA_COLUMNS_KEY) === "shown"
  } catch {
    return false
  }
}

function useReturnFocusOnClose(
  open: boolean,
  triggerRef: React.RefObject<HTMLElement | null>,
  wasOpenRef: React.RefObject<boolean>,
) {
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      triggerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
    } else if (!open && wasOpenRef.current) {
      const target = triggerRef.current
      triggerRef.current = null
      if (target && target.isConnected) {
        requestAnimationFrame(() => target.focus())
      }
    }
    wasOpenRef.current = open
  }, [open, triggerRef, wasOpenRef])
}

function unique(transactions: readonly Transaction[], field: keyof Transaction): string[] {
  return [
    ...new Set(
      transactions
        .map((transaction) => transaction[field])
        .filter((value): value is string => typeof value === "string" && value.length > 0),
    ),
  ].toSorted()
}

async function recategorize(transaction: Transaction, category: string | null) {
  await repositories.transactions.update(transaction.id, { category })
  toast(`Category set to ${category ?? "Uncategorized"}`, {
    duration: UNDO_TTL_MS,
    action: {
      label: "Undo",
      onClick: () => {
        void repositories.transactions
          .restore([transaction])
          .catch(() => toast.error("Could not undo that change"))
      },
    },
  })
}

function DayHeader({ columns, children }: { columns: number; children: React.ReactNode }) {
  return (
    <tr className="bg-muted/60">
      <td colSpan={columns} className="px-2 py-1.5 md:px-3">
        {children}
      </td>
    </tr>
  )
}

export function TransactionsPageContent() {
  const data = useLiveQuery(
    async () =>
      Promise.all([
        repositories.transactions.list(),
        repositories.transactionGroups.list(),
      ] as const),
    [],
  )
  const transactions = data?.[0]
  const groups = useMemo(() => data?.[1] ?? [], [data])
  // Superseded split parents are excluded: children count as ordinary rows.
  const activeTransactions = useMemo(
    () => onlyActiveTransactions(transactions ?? []),
    [transactions],
  )
  const splitParentIds = useMemo(() => collectSplitParentIds(transactions ?? []), [transactions])
  const [filters, setFilters] = useState(() => parseTransactionFilters(location.search))
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Transaction | "new" | null>(null)
  const [splitting, setSplitting] = useState<Transaction | null>(null)
  const [deleting, setDeleting] = useState<Transaction | null>(null)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [pendingBulk, setPendingBulk] = useState<PendingBulkChange | null>(null)
  const [extraColumns, setExtraColumns] = useState(readExtraColumns)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [columnSort, setColumnSort] = useState<TransactionColumnSortState>(null)
  const [receiptCounts, setReceiptCounts] = useState<ReadonlyMap<string, number>>(
    () =>
      new Map(Object.entries(readReceiptSidecar()).map(([id, refs]) => [id, refs.length] as const)),
  )
  const [lastSplit, setLastSplit] = useState(DEFAULT_SHARE_COUNT)
  const lastSelectedRef = useRef<string | null>(null)
  const editingTriggerRef = useRef<HTMLElement | null>(null)
  const editingWasOpenRef = useRef(false)
  const deletingTriggerRef = useRef<HTMLElement | null>(null)
  const deletingWasOpenRef = useRef(false)
  useReturnFocusOnClose(editing !== null, editingTriggerRef, editingWasOpenRef)
  useReturnFocusOnClose(deleting !== null, deletingTriggerRef, deletingWasOpenRef)

  useEffect(() => {
    const refreshReceipts = () => {
      const next = new Map(
        Object.entries(readReceiptSidecar()).map(([id, refs]) => [id, refs.length] as const),
      )
      // Keep the previous state when nothing changed so the interval tick
      // does not re-render the table every two seconds.
      setReceiptCounts((current) => (areReceiptCountsEqual(current, next) ? current : next))
    }
    refreshReceipts()
    window.addEventListener("storage", refreshReceipts)
    window.addEventListener("focus", refreshReceipts)
    const timer = window.setInterval(refreshReceipts, 2000)
    return () => {
      window.removeEventListener("storage", refreshReceipts)
      window.removeEventListener("focus", refreshReceipts)
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    const query = serializeTransactionFilters(filters)
    history.replaceState(history.state, "", `${location.pathname}${query ? `?${query}` : ""}`)
    setPage(1)
  }, [filters])

  useEffect(() => {
    if (!editing && !deleting && !bulkDeleting && !pendingBulk) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (pendingBulk) setPendingBulk(null)
      else if (bulkDeleting) setBulkDeleting(false)
      else if (deleting) setDeleting(null)
      else setEditing(null)
    }
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [bulkDeleting, deleting, editing, pendingBulk])

  const visible = useMemo(
    () => filterAndSortTransactions(activeTransactions, filters),
    [activeTransactions, filters],
  )
  const ordered = useMemo(
    () => sortTransactionsByColumn(visible, columnSort),
    [visible, columnSort],
  )
  // Bulk actions must only ever touch rows the current search and filters show.
  useEffect(() => {
    setSelected((current) => {
      if (current.size === 0) return current
      const shown = new Set(visible.map((row) => row.id))
      const next = new Set([...current].filter((id) => shown.has(id)))
      return next.size === current.size ? current : next
    })
  }, [visible])
  // Day headers only make sense while rows are in date order.
  const groupedByDay = columnSort ? columnSort.key === "date" : filters.sort.startsWith("date-")
  const dayTotals = useMemo(() => totalsByDay(visible), [visible])
  const columnCount = extraColumns ? 10 : 7
  const balances = useMemo(() => computeRunningBalances(activeTransactions), [activeTransactions])
  const categoryOptions = useMemo(
    () => unique(activeTransactions, "category"),
    [activeTransactions],
  )
  const pages = Math.max(1, Math.ceil(ordered.length / pageSize))
  const pageRows = ordered.slice((page - 1) * pageSize, page * pageSize)

  useEffect(() => {
    // A bulk delete can empty the final page while page still points past
    // it; without clamping the table goes blank with no pager to recover.
    setPage((current) => clampPage(current, pages))
  }, [pages])
  const patchFilter = (patch: Partial<TransactionViewFilters>) =>
    setFilters((current) => ({ ...current, ...patch }))

  const groupsById = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])
  const transactionsById = useMemo(
    () => new Map((transactions ?? []).map((row) => [row.id, row])),
    [transactions],
  )
  // Split parts are never deleted directly (unsplit first); the bulk Delete
  // action stays disabled while any selected row is a split part.
  const selectionHasSplitParts = useMemo(
    () =>
      [...selected].some((id) => {
        const row = transactionsById.get(id)
        return row !== undefined && isSplitChild(row)
      }),
    [selected, transactionsById],
  )
  const transferFlags = useTransferFlags()
  const flaggedTransferIds = useMemo(() => {
    const ids = transferPairIds(detectTransferPairs(transactions ?? []))
    return new Set([...ids].filter((id) => !transferFlags.dismissedIds.has(id)))
  }, [transactions, transferFlags.dismissedIds])

  function toggleRow(
    id: string,
    checked: boolean,
    event?: React.MouseEvent | React.ChangeEvent<HTMLInputElement>,
  ) {
    const shift = Boolean(
      event &&
      "shiftKey" in event &&
      (event as { shiftKey: boolean }).shiftKey &&
      lastSelectedRef.current,
    )
    if (shift) {
      const lastId = lastSelectedRef.current!
      const lastIndex = ordered.findIndex((row) => row.id === lastId)
      const currentIndex = ordered.findIndex((row) => row.id === id)
      if (lastIndex !== -1 && currentIndex !== -1) {
        const [start, end] = [Math.min(lastIndex, currentIndex), Math.max(lastIndex, currentIndex)]
        const rangeIds = ordered.slice(start, end + 1).map((row) => row.id)
        setSelected((current) => {
          const next = new Set(current)
          for (const rangeId of rangeIds) {
            if (checked) next.add(rangeId)
            else next.delete(rangeId)
          }
          return next
        })
        lastSelectedRef.current = id
        return
      }
    }
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
    lastSelectedRef.current = id
  }

  const selectedSummary = useMemo(
    () => summarizeTransactions(visible.filter((row) => selected.has(row.id))),
    [visible, selected],
  )
  const pageSelection = pageRows.filter((row) => selected.has(row.id))
  const allPageSelected = pageRows.length > 0 && pageSelection.length === pageRows.length
  const selectedVisibleCount = useMemo(
    () => visible.filter((row) => selected.has(row.id)).length,
    [visible, selected],
  )
  const allVisibleSelected = visible.length > 0 && selectedVisibleCount === visible.length
  function toggleSelectAll(checked: boolean) {
    setSelected((current) => {
      const next = new Set(current)
      for (const row of pageRows) {
        if (checked) next.add(row.id)
        else next.delete(row.id)
      }
      return next
    })
    if (checked && pageRows[0]) lastSelectedRef.current = pageRows[0].id
  }

  function toggleSelectAllMatching(checked: boolean) {
    if (checked) setSelected(new Set(visible.map((row) => row.id)))
    else setSelected(new Set())
    if (checked && visible[0]) lastSelectedRef.current = visible[0].id
  }

  function handleRowClick(event: React.MouseEvent, id: string) {
    if (shouldIgnoreRowClick(event.target)) return
    const checked = !selected.has(id)
    toggleRow(id, checked, event)
  }

  async function bulkApply({ changes }: PendingBulkChange) {
    const ids = [...selected]
    const chosen = ids.flatMap((id) => transactionsById.get(id) ?? [])
    const before = [...chosen, ...linkedCounterparts(chosen, transactions ?? [])]
    try {
      await repositories.transactions.updateMany(ids, changes)
    } catch {
      // Put back whatever was written before the failure.
      await repositories.transactions.restore(before)
      toast.error("Could not update the selected transactions")
      return
    }
    if (changes.shareCount && Number.isInteger(changes.shareCount)) {
      setLastSplit(changes.shareCount)
    }
    setPendingBulk(null)
    setSelected(new Set())
    toast(`Updated ${ids.length} transaction${ids.length === 1 ? "" : "s"}`, {
      duration: UNDO_TTL_MS,
      action: {
        label: "Undo",
        onClick: () => {
          void repositories.transactions
            .restore(before)
            .then(() => toast.success("Change undone"))
            .catch(() => toast.error("Could not undo that change"))
        },
      },
    })
  }

  async function bulkRemove() {
    // Split members are never removed directly: children would orphan their
    // parent's exact total, and superseded parents would orphan children.
    // Unsplit first. Stale ids (e.g. a parent selected before it was split)
    // are skipped and dropped from the selection.
    const removed = [...selected].flatMap((id) => {
      const row = transactionsById.get(id)
      return row && isActiveTransaction(row) && !isSplitChild(row) ? [row] : []
    })
    try {
      await repositories.transactions.removeMany(removed.map((row) => row.id))
    } catch {
      // Keep the dialog and selection so the delete can be retried.
      toastDeleteFailed("Transactions")
      return
    }
    setBulkDeleting(false)
    setSelected(new Set())
    finishRemoval(removed)
  }

  function finishRemoval(removed: Transaction[]) {
    const [first] = removed
    if (!first) return
    pruneReceiptsAfterUndo(
      removed.map((row) => row.id),
      RECEIPT_PRUNE_DELAY_MS,
    )
    if (removed.length === 1) {
      notifyDeletedWithUndo("Transaction", { kind: "transaction", transaction: first })
    } else {
      notifyDeletedWithUndo(`${removed.length} transactions`, {
        kind: "transactions",
        transactions: removed,
      })
    }
  }

  function toggleExtraColumns() {
    setExtraColumns((current) => {
      try {
        localStorage.setItem(EXTRA_COLUMNS_KEY, current ? "hidden" : "shown")
      } catch {
        // The preference just does not persist.
      }
      return !current
    })
  }

  function sortButtonLabel(key: TransactionColumnKey, label: string): string {
    if (!columnSort || columnSort.key !== key) return `Sort by ${label}`
    return columnSort.direction === "asc"
      ? `Sort by ${label}, currently ascending`
      : `Sort by ${label}, currently descending`
  }

  // Sort direction icons stay hidden below the md breakpoint: even a 12px
  // icon per header adds enough table min-content to push this already-wide
  // page past the mobile layout viewport and break dialog hit-testing.
  function sortIcon(key: TransactionColumnKey) {
    const className = "hidden size-3 md:inline-flex"
    if (!columnSort || columnSort.key !== key) {
      return <ArrowUpDown className={className} aria-hidden="true" />
    }
    return columnSort.direction === "asc" ? (
      <ArrowUp className={className} aria-hidden="true" />
    ) : (
      <ArrowDown className={className} aria-hidden="true" />
    )
  }

  // Active-column styling uses underline variants only: they add no width,
  // so the table keeps its baseline min-content on narrow viewports.
  function sortButtonClassName(key: TransactionColumnKey): string {
    if (!columnSort || columnSort.key !== key) {
      return "inline-flex items-center gap-1 font-medium hover:text-foreground"
    }
    const decoration = columnSort.direction === "asc" ? "decoration-solid" : "decoration-dotted"
    return `inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 ${decoration} hover:text-foreground`
  }

  function ariaSortFor(key: TransactionColumnKey): "ascending" | "descending" | "none" {
    if (!columnSort || columnSort.key !== key) return "none"
    return columnSort.direction === "asc" ? "ascending" : "descending"
  }

  async function toggleSharedSingle(transaction: Transaction, checked: boolean) {
    await repositories.transactions.update(transaction.id, {
      shared: checked,
      shareCount: checked ? (transaction.shareCount ?? lastSplit) : DEFAULT_SHARE_COUNT,
    })
    if (checked) setLastSplit(transaction.shareCount ?? lastSplit)
  }

  const filterByCategory = (value: string) =>
    setFilters((current) => ({ ...current, categories: [value], category: value }))

  async function save(draft: TransactionDraft) {
    if (editing === "new") await repositories.transactions.add(draft)
    else if (editing) await repositories.transactions.update(editing.id, draft)
    setEditing(null)
  }

  function handleExport() {
    const csv = serializeTransactionsToCsv(ordered)
    downloadCsvFile(buildTransactionsExportFilename(filters), csv)
  }

  if (!transactions) return <output>Loading transactions…</output>
  return (
    <div className="grid grid-cols-1 gap-3 sm:gap-4">
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight">Transactions</h1>
          <p className="mt-1 hidden text-muted-foreground sm:block">
            Search, filter, and maintain your locally stored activity.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" onClick={handleExport}>
            <Download className="size-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Export CSV</span>
          </Button>
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Add transaction</span>
          </Button>
        </div>
      </div>

      {editing && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-foreground/35 p-4 backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditing(null)
          }}
        >
          <dialog
            open
            aria-modal="true"
            aria-labelledby="transaction-form-title"
            className="relative m-0 max-h-[calc(100vh-2rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border bg-background p-0 text-foreground shadow-2xl"
          >
            <Card className="border-0 shadow-none">
              <CardHeader className="pr-16">
                <CardTitle id="transaction-form-title">
                  {editing === "new" ? "Add transaction" : `Edit ${editing.description}`}
                </CardTitle>
                <CardDescription>
                  Expenses use negative amounts; income and refunds use positive amounts.
                </CardDescription>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="absolute top-4 right-4"
                  aria-label="Close transaction form"
                  onClick={() => setEditing(null)}
                >
                  <X className="size-4" />
                </Button>
              </CardHeader>
              <CardContent>
                {editing !== "new" &&
                  !isSupersededSplitParent(editing) &&
                  !isSplitChild(editing) &&
                  !splitParentIds.has(editing.id) && (
                    <div className="mb-4 flex justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSplitting(editing)
                          setEditing(null)
                        }}
                      >
                        Split…
                      </Button>
                    </div>
                  )}
                <TransactionForm
                  key={editing === "new" ? "new" : editing.id}
                  {...(editing === "new" ? {} : { transaction: editing })}
                  groups={groups}
                  fieldOptions={{
                    category: unique(activeTransactions, "category"),
                    transactionType: unique(activeTransactions, "transactionType"),
                    accountName: unique(activeTransactions, "accountName"),
                    accountType: unique(activeTransactions, "accountType"),
                    provider: unique(activeTransactions, "provider"),
                  }}
                  onSubmit={save}
                  onCancel={() => setEditing(null)}
                />
              </CardContent>
            </Card>
          </dialog>
        </div>
      )}
      {splitting && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-foreground/35 p-4 backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSplitting(null)
          }}
        >
          <dialog
            open
            aria-modal="true"
            aria-labelledby="split-form-title"
            className="relative m-0 max-h-[calc(100vh-2rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border bg-background p-0 text-foreground shadow-2xl"
          >
            <Card className="border-0 shadow-none">
              <CardHeader className="pr-16">
                <CardTitle id="split-form-title">Split {splitting.description}</CardTitle>
                <CardDescription>
                  One part per category; amounts must total{" "}
                  {formatMoney(
                    normalizeTransactionAmountMinor(
                      splitting.amountMinor,
                      splitting.transactionType,
                    ),
                  )}
                  .
                </CardDescription>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="absolute top-4 right-4"
                  aria-label="Close split form"
                  onClick={() => setSplitting(null)}
                >
                  <X className="size-4" />
                </Button>
              </CardHeader>
              <CardContent>
                <SplitDialog
                  parent={splitting}
                  existingCategories={categoryOptions}
                  onClose={() => setSplitting(null)}
                  onSplit={async (parts) => {
                    const splitId = splitting.id
                    await splitTransaction(repositories, splitId, parts)
                    // The parent leaves the visible list; drop it from the
                    // selection so a later bulk delete cannot orphan children.
                    setSelected((current) => {
                      if (!current.has(splitId)) return current
                      const next = new Set(current)
                      next.delete(splitId)
                      return next
                    })
                    setSplitting(null)
                  }}
                />
              </CardContent>
            </Card>
          </dialog>
        </div>
      )}

      <Card>
        <CardContent className="p-3">
          <TransactionFilterBar
            filters={filters}
            groups={groups}
            merchantOptions={unique(activeTransactions, "description")}
            categoryOptions={unique(activeTransactions, "category")}
            accountOptions={unique(activeTransactions, "accountName")}
            providerOptions={unique(activeTransactions, "provider")}
            transactionTypeOptions={unique(activeTransactions, "transactionType")}
            onPatch={patchFilter}
            onApply={setFilters}
            onReset={() => setFilters(defaultTransactionFilters)}
          />
        </CardContent>
      </Card>

      <ActiveFilterChips
        filters={filters}
        groups={groups}
        onRemove={patchFilter}
        onClear={() => setFilters(defaultTransactionFilters)}
      />

      <FilteredSummary transactions={visible} />

      {selected.size > 0 && (
        <Card aria-label="Bulk actions">
          <CardContent className="flex flex-wrap items-center gap-3 p-3">
            <span className="flex items-center gap-2 text-sm font-medium">
              <Users className="size-4 text-muted-foreground" aria-hidden="true" />
              {selectedVisibleCount} of {visible.length} selected
              {selected.size !== selectedVisibleCount ? ` (${selected.size} total)` : ""}
            </span>
            <span className="text-sm tabular-nums">
              Selected spent {formatMoney(selectedSummary.spentMinor)}
              {selectedSummary.incomeMinor > 0 &&
                ` · income ${formatMoney(selectedSummary.incomeMinor)}`}
            </span>
            <span className="hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
            <div className="flex items-center gap-2">
              <Select
                id="bulk-group"
                aria-label="Add to group"
                value=""
                onValueChange={(value) => {
                  if (value) {
                    const name = groupsById.get(value)?.name ?? "group"
                    setPendingBulk({ label: `add to ${name}`, changes: { groupId: value } })
                  }
                }}
                options={[
                  { value: "__placeholder__", label: "Add to group…", disabled: true },
                  ...groups.map((group) => ({ value: group.id, label: group.name })),
                ]}
                placeholder="Add to group…"
                className="h-9 w-44"
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setPendingBulk({ label: "remove from group", changes: { groupId: null } })
                }
                aria-label="Remove from group"
              >
                Remove
              </Button>
            </div>
            <span className="hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
            <div className="flex items-center gap-2">
              <Select
                id="bulk-category"
                aria-label="Recategorize"
                value=""
                onValueChange={(value) => {
                  if (!value || value === "__placeholder__") return
                  const category = value === "__uncategorized__" ? null : value
                  setPendingBulk({
                    label: `set category to ${category ?? "Uncategorized"}`,
                    changes: { category },
                  })
                }}
                options={[
                  { value: "__placeholder__", label: "Recategorize…", disabled: true },
                  ...categoryOptions
                    .filter((category) => category !== "Uncategorized")
                    .map((category) => ({ value: category, label: category })),
                  { value: "__uncategorized__", label: "Uncategorized" },
                ]}
                placeholder="Recategorize…"
                className="h-9 w-44"
              />
            </div>
            <span className="hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
            <div className="flex items-center gap-2">
              <Select
                id="bulk-share"
                aria-label="Sharing"
                value=""
                onValueChange={(value) => {
                  if (!value || value === "__placeholder__") return
                  if (value === "off") {
                    setPendingBulk({
                      label: "mark as not shared",
                      changes: { shared: false, shareCount: DEFAULT_SHARE_COUNT },
                    })
                  } else {
                    const split = Number(value)
                    if (Number.isInteger(split) && split >= 2 && split <= 10) {
                      setPendingBulk({
                        label: `share the cost ${split} ways`,
                        changes: { shared: true, shareCount: split },
                      })
                    }
                  }
                }}
                options={[
                  { value: "__placeholder__", label: "Sharing…", disabled: true },
                  { value: "off", label: "Not shared" },
                  { value: "2", label: `Shared ÷2${lastSplit === 2 ? " •" : ""}` },
                  { value: "3", label: `Shared ÷3${lastSplit === 3 ? " •" : ""}` },
                  { value: "4", label: `Shared ÷4${lastSplit === 4 ? " •" : ""}` },
                  { value: "5", label: `Shared ÷5${lastSplit === 5 ? " •" : ""}` },
                  { value: "6", label: `Shared ÷6${lastSplit === 6 ? " •" : ""}` },
                  { value: "10", label: `Shared ÷10${lastSplit === 10 ? " •" : ""}` },
                ]}
                placeholder="Sharing…"
                className="h-9 w-36"
              />
            </div>
            <Select
              id="bulk-totals"
              aria-label="Totals"
              value=""
              onValueChange={(value) => {
                if (value === "exclude") {
                  setPendingBulk({ label: "exclude from totals", changes: { excluded: true } })
                } else if (value === "include") {
                  setPendingBulk({ label: "include in totals", changes: { excluded: false } })
                }
              }}
              options={[
                { value: "__placeholder__", label: "Totals…", disabled: true },
                { value: "exclude", label: "Exclude from totals" },
                { value: "include", label: "Include in totals" },
              ]}
              placeholder="Totals…"
              className="h-9 w-32"
            />
            <Button
              variant="ghost"
              size="sm"
              aria-label="Delete selected"
              disabled={selectionHasSplitParts}
              title={
                selectionHasSplitParts ? "Unsplit split parts before deleting them." : undefined
              }
              onClick={() => setBulkDeleting(true)}
            >
              <Trash2 className="size-4" aria-hidden="true" /> Delete
            </Button>
            {selectionHasSplitParts && (
              <span className="text-xs text-muted-foreground">
                Split parts selected — unsplit first to delete.
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              aria-label="Clear selection"
              onClick={() => setSelected(new Set())}
            >
              <X className="size-4" aria-hidden="true" /> Clear
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Activity</CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="hidden md:inline-flex"
              aria-pressed={extraColumns}
              onClick={toggleExtraColumns}
            >
              <Columns3 className="size-4" aria-hidden="true" />
              {extraColumns ? "Fewer columns" : "More columns"}
            </Button>
          </div>
          <CardDescription aria-live="polite">
            Showing {pageRows.length} of {visible.length} matching transactions.
            {selected.size > 0 && !allVisibleSelected && visible.length > pageSize && (
              <button
                type="button"
                className="ml-2 text-primary underline"
                onClick={() => toggleSelectAllMatching(true)}
              >
                Select all {visible.length} matching
              </button>
            )}
            {allVisibleSelected && visible.length > pageSize && (
              <button
                type="button"
                className="ml-2 text-primary underline"
                onClick={() => toggleSelectAllMatching(false)}
              >
                Clear selection
              </button>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0 px-2 sm:px-6">
          {visible.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <p className="font-medium">No matching transactions</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Adjust the filters, add a transaction, or{" "}
                <Link to="/imports" className="text-primary underline underline-offset-4">
                  upload a CSV file
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs text-muted-foreground">
                  <tr>
                    <th className="p-1 sm:p-2 md:p-3">
                      <input
                        type="checkbox"
                        aria-label="Select all on page"
                        checked={allPageSelected}
                        onChange={(event) => toggleSelectAll(event.target.checked)}
                      />
                    </th>
                    <th className="p-2 md:p-3" aria-sort={ariaSortFor("date")}>
                      <button
                        type="button"
                        aria-label={sortButtonLabel("date", "date")}
                        onClick={() => setColumnSort(nextColumnSort(columnSort, "date"))}
                        className={sortButtonClassName("date")}
                      >
                        Date {sortIcon("date")}
                      </button>
                    </th>
                    <th className="p-2 md:p-3" aria-sort={ariaSortFor("merchant")}>
                      <button
                        type="button"
                        aria-label={sortButtonLabel("merchant", "merchant")}
                        onClick={() => setColumnSort(nextColumnSort(columnSort, "merchant"))}
                        className={sortButtonClassName("merchant")}
                      >
                        Description {sortIcon("merchant")}
                      </button>
                    </th>
                    <th className="hidden p-3 sm:table-cell">Category</th>
                    <th className="hidden p-3 lg:table-cell">Account</th>
                    {extraColumns && <th className="hidden p-3 md:table-cell">Provider / type</th>}
                    <th className="p-2 text-right md:p-3" aria-sort={ariaSortFor("amount")}>
                      <button
                        type="button"
                        aria-label={sortButtonLabel("amount", "amount")}
                        onClick={() => setColumnSort(nextColumnSort(columnSort, "amount"))}
                        className={sortButtonClassName("amount")}
                      >
                        Amount {sortIcon("amount")}
                      </button>
                    </th>
                    {extraColumns && (
                      <>
                        <th className="hidden p-3 text-right md:table-cell">Balance</th>
                        <th className="hidden p-3 text-center md:table-cell">Shared</th>
                      </>
                    )}
                    <th className="p-2 md:p-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {pageRows.map((transaction, index) => {
                    const group = transaction.groupId
                      ? groupsById.get(transaction.groupId)
                      : undefined
                    const normalized = normalizeTransactionAmountMinor(
                      transaction.amountMinor,
                      transaction.transactionType,
                    )
                    const effective = effectiveTransactionAmountMinor(
                      normalized,
                      transaction.shared,
                      transaction.shareCount,
                    )
                    const day = dayTotals.get(transaction.date)
                    const startsDay = groupedByDay && pageRows[index - 1]?.date !== transaction.date
                    const pill = {
                      category: transaction.category,
                      label: `Category for ${transaction.description}`,
                      options: categoryOptions,
                      onChange: (category: string | null) => {
                        void recategorize(transaction, category)
                      },
                      onFilter: filterByCategory,
                    }
                    return (
                      <Fragment key={transaction.id}>
                        {startsDay && day && (
                          <DayHeader columns={columnCount}>
                            <span className="flex justify-between gap-2 text-xs">
                              <span>
                                <span className="font-semibold">{formatDay(transaction.date)}</span>
                                <span className="text-muted-foreground">
                                  {" "}
                                  · {day.count} {day.count === 1 ? "transaction" : "transactions"}
                                </span>
                                {formatRelativeDate(transaction.date) && (
                                  <span className="text-muted-foreground">
                                    {" · "}
                                    <span>{formatRelativeDate(transaction.date)}</span>
                                  </span>
                                )}
                              </span>
                              <span className="font-semibold tabular-nums">
                                <span className="sr-only">Day total </span>
                                {formatMoney(day.netMinor)}
                              </span>
                            </span>
                          </DayHeader>
                        )}
                        <tr
                          className={
                            (selected.has(transaction.id) ? "bg-accent " : "") +
                            "cursor-pointer hover:bg-muted/50"
                          }
                          onClick={(event) => handleRowClick(event, transaction.id)}
                        >
                          <td className="p-1 sm:p-2 md:p-3">
                            <input
                              type="checkbox"
                              aria-label={`Select ${transaction.description}`}
                              checked={selected.has(transaction.id)}
                              onChange={(event) =>
                                toggleRow(transaction.id, event.target.checked, event)
                              }
                              onClick={(event) => event.stopPropagation()}
                            />
                          </td>
                          <td className="p-1 text-xs whitespace-nowrap sm:p-2 md:px-3 md:text-sm">
                            {groupedByDay ? (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="grid size-7 place-items-center rounded-full bg-muted text-xs font-semibold uppercase"
                                >
                                  {transaction.description.match(/[\p{L}\p{N}]/u)?.[0] ?? "?"}
                                </span>
                                <span className="sr-only">{transaction.date}</span>
                              </>
                            ) : (
                              <>
                                <span className="hidden sm:block">{transaction.date}</span>
                                <span className="sm:hidden" aria-hidden="true">
                                  {transaction.date.slice(5)}
                                  <span className="block text-[11px] text-muted-foreground">
                                    {transaction.date.slice(0, 4)}
                                  </span>
                                </span>
                                <span className="sr-only sm:hidden">{transaction.date}</span>
                                {formatRelativeDate(transaction.date) && (
                                  <span className="hidden text-[11px] text-muted-foreground sm:block 2xl:hidden">
                                    {formatRelativeDate(transaction.date)}
                                  </span>
                                )}
                              </>
                            )}
                          </td>
                          <th scope="row" className="w-full max-w-0 p-1 font-medium sm:p-2 md:px-3">
                            <Link
                              to="/transactions/$transactionId"
                              params={{ transactionId: transaction.id }}
                              className="block truncate underline-offset-4 hover:underline"
                              title={transaction.description}
                            >
                              {transaction.description}
                            </Link>
                            <span className="mt-0.5 flex min-w-0 sm:hidden">
                              <CategoryPill {...pill} />
                            </span>
                            {transaction.accountName && (
                              <span className="block truncate text-[11px] font-normal text-muted-foreground lg:hidden">
                                {transaction.accountName}
                              </span>
                            )}
                            {(group ||
                              transaction.excluded ||
                              transaction.shared ||
                              splitParentIds.has(transaction.id) ||
                              isSplitChild(transaction) ||
                              flaggedTransferIds.has(transaction.id) ||
                              receiptCounts.has(transaction.id)) && (
                              <span className="mt-1 flex flex-wrap items-center gap-1">
                                {transaction.excluded && (
                                  <Badge variant="secondary">
                                    {transaction.reimbursementId ? REIMBURSEMENT_LABEL : "Excluded"}
                                  </Badge>
                                )}
                                {splitParentIds.has(transaction.id) && (
                                  <Badge variant="secondary">Split</Badge>
                                )}
                                {isSplitChild(transaction) && (
                                  <Badge variant="outline">Split part</Badge>
                                )}
                                {group && (
                                  <Link
                                    to="/groups/$groupId"
                                    params={{ groupId: group.id }}
                                    className="max-w-40 truncate"
                                  >
                                    <Badge variant="outline" className="max-w-40 truncate">
                                      {group.name}
                                    </Badge>
                                  </Link>
                                )}
                                {transaction.shared && (
                                  <Badge variant="secondary">
                                    shared ÷{transaction.shareCount}
                                  </Badge>
                                )}
                                {flaggedTransferIds.has(transaction.id) &&
                                  (transferFlags.confirmedIds.has(transaction.id) ? (
                                    <TransferBadge />
                                  ) : (
                                    <Badge variant="outline" title="Confirm or dismiss on Review">
                                      Possible transfer
                                    </Badge>
                                  ))}
                                {receiptCounts.has(transaction.id) && (
                                  <Link
                                    to="/transactions/$transactionId"
                                    params={{ transactionId: transaction.id }}
                                    aria-label={`View receipt for ${transaction.description}`}
                                    className="inline-flex"
                                  >
                                    <Badge
                                      variant="outline"
                                      className="inline-flex items-center gap-1"
                                    >
                                      <Receipt className="size-3" aria-hidden="true" />
                                      {(receiptCounts.get(transaction.id) ?? 1) > 1
                                        ? `${receiptCounts.get(transaction.id)} receipts`
                                        : "Receipt"}
                                    </Badge>
                                  </Link>
                                )}
                              </span>
                            )}
                          </th>
                          <td className="hidden px-3 py-2 sm:table-cell">
                            <CategoryPill {...pill} className="max-w-48" />
                          </td>
                          <td className="hidden px-3 py-2 lg:table-cell">
                            {transaction.accountName ? (
                              <button
                                type="button"
                                className="block max-w-44 truncate text-left text-muted-foreground underline-offset-4 hover:underline"
                                title={[transaction.accountName, transaction.accountType]
                                  .filter(Boolean)
                                  .join(" · ")}
                                onClick={() => {
                                  const value = transaction.accountName
                                  if (value)
                                    setFilters((current) => ({
                                      ...current,
                                      accounts: [value],
                                      account: value,
                                    }))
                                }}
                              >
                                {transaction.accountName}
                              </button>
                            ) : (
                              <span className="block text-muted-foreground">—</span>
                            )}
                          </td>
                          {extraColumns && (
                            <td className="hidden px-3 py-2 md:table-cell">
                              {transaction.provider ? (
                                <span className="block">{transaction.provider}</span>
                              ) : transaction.transactionType ? null : (
                                <span className="block text-muted-foreground">—</span>
                              )}
                              {transaction.transactionType && (
                                <Badge variant="outline">{transaction.transactionType}</Badge>
                              )}
                            </td>
                          )}
                          <td
                            className={cn(
                              "p-2 text-right text-xs font-medium whitespace-nowrap tabular-nums md:px-3 md:text-sm",
                              amountTone(transaction),
                            )}
                          >
                            {formatMoney(normalized)}
                            {effective !== normalized && (
                              <span className="block text-[11px] text-muted-foreground">
                                your share {formatMoney(effective)}
                              </span>
                            )}
                          </td>
                          {extraColumns && (
                            <>
                              <td className="hidden px-3 py-2 text-right tabular-nums md:table-cell">
                                <span
                                  title={`Running balance for ${transaction.accountName ?? "unspecified account"}`}
                                >
                                  {formatMoney(balances.get(transaction.id) ?? normalized)}
                                </span>
                              </td>
                              <td className="hidden px-3 py-2 text-center md:table-cell">
                                <input
                                  type="checkbox"
                                  aria-label={`Mark ${transaction.description} shared`}
                                  checked={transaction.shared}
                                  onChange={(event) => {
                                    event.stopPropagation()
                                    void toggleSharedSingle(transaction, event.target.checked)
                                  }}
                                  onClick={(event) => event.stopPropagation()}
                                />
                              </td>
                            </>
                          )}
                          <td className="p-0 sm:p-1 md:px-2">
                            <div className="flex justify-end">
                              <Button
                                size="icon"
                                variant="ghost"
                                className="size-8"
                                aria-label={`Edit ${transaction.description}`}
                                disabled={isSplitChild(transaction)}
                                title={
                                  isSplitChild(transaction) ? "Unsplit to edit parts." : undefined
                                }
                                onClick={() => setEditing(transaction)}
                              >
                                <Pencil className="size-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="size-8"
                                aria-label={`Delete ${transaction.description}`}
                                disabled={isSplitChild(transaction)}
                                title={
                                  isSplitChild(transaction) ? "Unsplit to delete parts." : undefined
                                }
                                onClick={() => setDeleting(transaction)}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 && (
            <nav
              aria-label="Transaction pages"
              className="mt-4 flex items-center justify-end gap-3"
            >
              <Button
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous
              </Button>
              <span className="text-sm">
                Page {page} of {pages}
              </span>
              <Button
                variant="outline"
                disabled={page >= pages}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </Button>
            </nav>
          )}
        </CardContent>
      </Card>

      {deleting && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-foreground/35 p-4 backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeleting(null)
          }}
        >
          <dialog
            open
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-title"
            aria-describedby="delete-description"
            className="relative m-0 w-full max-w-md rounded-2xl border bg-background p-0 text-foreground shadow-2xl"
          >
            <Card className="border-0 shadow-none">
              <CardHeader>
                <CardTitle id="delete-title">Delete transaction?</CardTitle>
                <CardDescription id="delete-description">
                  This removes {deleting.description} from this browser. You can undo for a few
                  seconds.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex justify-end gap-2">
                <Button variant="ghost" autoFocus onClick={() => setDeleting(null)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    const snapshot = deleting
                    void (async () => {
                      try {
                        await repositories.transactions.removeMany([snapshot.id])
                      } catch {
                        toastDeleteFailed("Transaction")
                        return
                      }
                      setDeleting(null)
                      finishRemoval([snapshot])
                    })()
                  }}
                >
                  Delete
                </Button>
              </CardContent>
            </Card>
          </dialog>
        </div>
      )}
      {pendingBulk && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-foreground/35 p-4 backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPendingBulk(null)
          }}
        >
          <dialog
            open
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="bulk-change-title"
            aria-describedby="bulk-change-description"
            className="relative m-0 w-full max-w-md rounded-2xl border bg-background p-0 text-foreground shadow-2xl"
          >
            <Card className="border-0 shadow-none">
              <CardHeader>
                <CardTitle id="bulk-change-title">
                  Update {selected.size} transaction{selected.size === 1 ? "" : "s"}?
                </CardTitle>
                <CardDescription id="bulk-change-description">
                  This will {pendingBulk.label} on every selected row.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex justify-end gap-2">
                <Button variant="ghost" autoFocus onClick={() => setPendingBulk(null)}>
                  Cancel
                </Button>
                <Button onClick={() => void bulkApply(pendingBulk)}>Apply</Button>
              </CardContent>
            </Card>
          </dialog>
        </div>
      )}
      {bulkDeleting && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-foreground/35 p-4 backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setBulkDeleting(false)
          }}
        >
          <dialog
            open
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="bulk-delete-title"
            aria-describedby="bulk-delete-description"
            className="relative m-0 w-full max-w-md rounded-2xl border bg-background p-0 text-foreground shadow-2xl"
          >
            <Card className="border-0 shadow-none">
              <CardHeader>
                <CardTitle id="bulk-delete-title">
                  Delete {selected.size} transaction{selected.size === 1 ? "" : "s"}?
                </CardTitle>
                <CardDescription id="bulk-delete-description">
                  This removes {selected.size} selected transaction
                  {selected.size === 1 ? "" : "s"} from this browser. You can undo for a few
                  seconds.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex justify-end gap-2">
                <Button variant="ghost" autoFocus onClick={() => setBulkDeleting(false)}>
                  Cancel
                </Button>
                <Button variant="destructive" onClick={() => void bulkRemove()}>
                  Delete
                </Button>
              </CardContent>
            </Card>
          </dialog>
        </div>
      )}
    </div>
  )
}
