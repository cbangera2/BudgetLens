import { Link, useNavigate } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { ArrowLeft, Pencil, Trash2, UserPlus, X } from "lucide-react"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select } from "@/components/ui/select"
import { repositories } from "@/db/repositories"
import type { TransactionGroupInput } from "@/domain/repositories"
import { CategoryName } from "@/features/categories/category-icon"
import { useCategoryStyles } from "@/features/categories/store"
import { ChartWorkspace } from "@/features/charts/chart-workspace"
import {
  EditableChartRenderer,
  type ChartDataRow,
  type ChartMetric,
} from "@/features/charts/render"
import { formatMoney } from "@/features/dashboard/format"
import { SettleUpSection } from "@/features/settling/settle-up-section"
import { onlyActiveTransactions } from "@/features/splits/splits"
import { notifyDeletedWithUndo, toastDeleteFailed } from "@/lib/undo-buffer"

import { calculateGroupSummary, groupContributionMinor } from "./calculations"
import { GroupEditorCard, groupColorHex } from "./group-form"

function localeDate(date: string): string {
  const [yearText = "0", monthText = "1", dayText = "1"] = date.split("-")
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText))))
}

const categoryChartSettings = {
  kind: "pie" as const,
  barDirection: "vertical" as const,
  metricKeys: ["amount"],
  palette: "default" as const,
  labelDisplay: "value" as const,
  labelColor: "#475569",
  legend: "right" as const,
  grid: "none" as const,
  pieLabelPosition: "outside" as const,
  areaFill: "solid" as const,
  animationDuration: 0,
  size: "medium" as const,
  height: 320,
  width: { mode: "auto" as const },
}

const dailyChartSettings = {
  kind: "area" as const,
  barDirection: "vertical" as const,
  metricKeys: ["cumulative"],
  palette: "default" as const,
  labelDisplay: "none" as const,
  labelColor: "#475569",
  legend: "bottom" as const,
  grid: "horizontal" as const,
  pieLabelPosition: "outside" as const,
  areaFill: "gradient" as const,
  animationDuration: 0,
  size: "medium" as const,
  height: 320,
  width: { mode: "auto" as const },
}

export function GroupDetailPageContent({ groupId }: { groupId: string }) {
  const navigate = useNavigate()
  const { colorFor } = useCategoryStyles()
  const data = useLiveQuery(async () => {
    const [group, rows] = await Promise.all([
      repositories.transactionGroups.get(groupId),
      repositories.transactions.list(),
    ])
    const transactions = onlyActiveTransactions(rows)
    return {
      group: group ?? null,
      members: transactions
        .filter((transaction) => transaction.groupId === groupId)
        .toSorted((left, right) => right.date.localeCompare(left.date)),
      transactions,
    }
  }, [groupId])

  const [editing, setEditing] = useState(false)
  const [rangeStart, setRangeStart] = useState("")
  const [rangeEnd, setRangeEnd] = useState("")
  const [query, setQuery] = useState("")
  const [filterCategory, setFilterCategory] = useState("")
  const [filterType, setFilterType] = useState("")

  const filteredMembers = useMemo(() => {
    if (!data) return []
    const q = query.trim().toLocaleLowerCase()
    return data.members.filter(
      (transaction) =>
        (!filterCategory || transaction.category === filterCategory) &&
        (!filterType || transaction.transactionType === filterType) &&
        (!q ||
          [
            transaction.description,
            transaction.category,
            transaction.accountName,
            transaction.provider,
          ]
            .filter((value): value is string => typeof value === "string")
            .some((value) => value.toLocaleLowerCase().includes(q))),
    )
  }, [data, query, filterCategory, filterType])

  const availableCategories = useMemo(() => {
    if (!data) return []
    return [
      ...new Set(
        data.members.map((m) => m.category).filter((value): value is string => Boolean(value)),
      ),
    ].toSorted()
  }, [data])
  const availableTypes = useMemo(() => {
    if (!data) return []
    return [
      ...new Set(
        data.members
          .map((m) => m.transactionType)
          .filter((value): value is string => Boolean(value)),
      ),
    ].toSorted()
  }, [data])

  const summary = useMemo(() => {
    if (!data?.group) return null
    return calculateGroupSummary(data.group, filteredMembers)
  }, [data, filteredMembers])

  const unassignedInRange = useMemo(() => {
    if (!data || !rangeStart || !rangeEnd || rangeStart > rangeEnd) return []
    return data.transactions.filter(
      (transaction) =>
        transaction.groupId == null &&
        transaction.date >= rangeStart &&
        transaction.date <= rangeEnd,
    )
  }, [data, rangeStart, rangeEnd])

  async function save(draft: TransactionGroupInput) {
    await repositories.transactionGroups.put(draft)
    setEditing(false)
  }

  if (!data)
    return (
      <output className="grid gap-4">
        Loading group…
        <Link to="/groups">
          <ArrowLeft className="size-4" /> Back to groups
        </Link>
      </output>
    )
  if (!data.group)
    return (
      <div className="grid gap-4">
        <p role="alert">This group no longer exists.</p>
        <Button variant="outline" asChild>
          <Link to="/groups">
            <ArrowLeft className="size-4" /> Back to groups
          </Link>
        </Button>
      </div>
    )

  const { group, members } = data
  const categoryRows: ChartDataRow[] = (summary?.byCategory ?? []).map((slice) => ({
    id: slice.category,
    label: slice.category,
    color: colorFor(slice.category),
    values: { amount: slice.amountMinor / 100 },
  }))
  const categoryMetrics: readonly ChartMetric[] = [
    { key: "amount", label: "Spent", color: groupColorHex(group.color) },
  ]

  const dailyRows: ChartDataRow[] = (summary?.byDay ?? []).map((point) => ({
    id: point.date,
    label: localeDate(point.date),
    values: { cumulative: point.cumulativeMinor / 100 },
  }))
  const dailyMetrics: readonly ChartMetric[] = [
    { key: "cumulative", label: "Cumulative spend", color: groupColorHex(group.color) },
  ]

  const budgetProgress =
    summary && summary.budgetMinor && summary.budgetMinor > 0
      ? Math.min((summary.netCostMinor / summary.budgetMinor) * 100, 100)
      : null

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Button variant="ghost" className="mb-2 -ml-2" asChild>
            <Link to="/groups">
              <ArrowLeft className="size-4" aria-hidden="true" /> Groups
            </Link>
          </Button>
          <h1 className="flex min-w-0 items-center gap-2 text-2xl font-semibold tracking-tight break-words">
            <span
              aria-hidden="true"
              className="inline-block size-4 shrink-0 rounded-full"
              style={{ backgroundColor: groupColorHex(group.color) }}
            />
            <span className="min-w-0">{group.name}</span>
          </h1>
          {(group.startDate || group.endDate || group.description) && (
            <p className="mt-1 text-muted-foreground">
              {[group.description, group.startDate, group.endDate].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEditing((value) => !value)}>
            <Pencil className="size-4" aria-hidden="true" /> Edit group
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              const snapshot = group
              void (async () => {
                try {
                  // Read members at delete time (not render time) so undo
                  // covers the memberships the removal detaches.
                  const currentMembers = await repositories.transactionGroups.members(snapshot.id)
                  await repositories.transactionGroups.remove(snapshot.id)
                  notifyDeletedWithUndo("Group", {
                    kind: "group",
                    group: snapshot,
                    memberIds: currentMembers.map((member) => member.id),
                  })
                  await navigate({ to: "/groups" })
                } catch {
                  toastDeleteFailed("Group")
                }
              })()
            }}
          >
            <Trash2 className="size-4" aria-hidden="true" /> Delete
          </Button>
        </div>
      </div>

      {editing && (
        <GroupEditorCard group={group} onSubmit={save} onCancel={() => setEditing(false)} />
      )}

      {summary && (
        <section
          aria-label="Group cost summary"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {(
            [
              ["Your net cost", formatMoney(summary.netCostMinor)],
              ["Gross spend", formatMoney(summary.grossExpenseMinor)],
              ["Saved by sharing", formatMoney(summary.savedBySharingMinor)],
              ["Refunds & credits", formatMoney(-summary.refundMinor)],
            ] as const
          ).map(([label, value]) => (
            <Card key={label}>
              <CardContent className="p-5">
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      {budgetProgress !== null && summary?.budgetMinor && (
        <Card>
          <CardContent className="grid gap-2 p-5">
            <div className="flex justify-between text-sm">
              <span>{formatMoney(summary.netCostMinor)} spent</span>
              <span>{formatMoney(summary.budgetMinor)} budget</span>
            </div>
            <progress
              aria-label={`${group.name} budget used`}
              className={`h-3 w-full ${summary.netCostMinor > summary.budgetMinor ? "accent-destructive" : "accent-primary"}`}
              max={100}
              value={budgetProgress}
            />
          </CardContent>
        </Card>
      )}

      <SettleUpSection transactions={members} />

      <Card aria-labelledby="group-filter-title">
        <CardHeader className="sr-only">
          <CardTitle id="group-filter-title">Filter group</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-2 p-3">
          <div className="min-w-0 basis-full sm:min-w-56 sm:flex-[2_1_16rem]">
            <Label className="sr-only" htmlFor="group-filter-search">
              Search members
            </Label>
            <Input
              id="group-filter-search"
              type="search"
              className="h-8"
              placeholder="Search description, category, account…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="min-w-0 flex-1 basis-[9rem]">
            <Label className="sr-only" htmlFor="group-filter-category">
              Category
            </Label>
            <Select
              id="group-filter-category"
              className="h-8"
              aria-label="Category"
              value={filterCategory || "__all__"}
              onValueChange={(value) => setFilterCategory(value === "__all__" ? "" : value)}
              options={[
                { value: "__all__", label: "All categories" },
                ...availableCategories.map((category) => ({ value: category, label: category })),
              ]}
            />
          </div>
          <div className="min-w-0 flex-1 basis-[10rem]">
            <Label className="sr-only" htmlFor="group-filter-type">
              Transaction type
            </Label>
            <Select
              id="group-filter-type"
              className="h-8"
              aria-label="Transaction type"
              value={filterType || "__all__"}
              onValueChange={(value) => setFilterType(value === "__all__" ? "" : value)}
              options={[
                { value: "__all__", label: "All types" },
                ...availableTypes.map((type) => ({ value: type, label: type })),
              ]}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={!query && !filterCategory && !filterType}
            onClick={() => {
              setQuery("")
              setFilterCategory("")
              setFilterType("")
            }}
          >
            Reset
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <EditableChartRenderer
          storageKey={`budgetlens.chart.group-${group.id}-categories.v1`}
          title="Spending by category"
          description="Your share of expenses after splits."
          settingsDescription="Choose the chart style and labels."
          data={categoryRows}
          metrics={categoryMetrics}
          initialSettings={categoryChartSettings}
        />
        <EditableChartRenderer
          storageKey={`budgetlens.chart.group-${group.id}-daily.v1`}
          title="Running cost"
          description="Cumulative share of spending over the group window."
          settingsDescription="Choose the chart style and labels."
          data={dailyRows}
          metrics={dailyMetrics}
          initialSettings={dailyChartSettings}
        />
      </div>

      <ChartWorkspace transactions={filteredMembers} wealth={[]} />

      <Card>
        <CardHeader>
          <CardTitle>Add transactions by date range</CardTitle>
          <CardDescription>
            Preview transactions between two dates that are not yet in any group, then add them all.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid content-start gap-3 sm:grid-cols-[auto_1fr_auto]">
          <UserPlus className="size-5 self-center text-muted-foreground" aria-hidden="true" />
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="range-start">From</Label>
              <DatePicker
                id="range-start"
                value={rangeStart}
                onChange={setRangeStart}
                placeholder="Pick start"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="range-end">To</Label>
              <DatePicker
                id="range-end"
                value={rangeEnd}
                onChange={setRangeEnd}
                placeholder="Pick end"
              />
            </div>
          </div>
          <Button
            className="self-end"
            disabled={!unassignedInRange.length}
            onClick={() => {
              void repositories.transactions
                .updateMany(
                  unassignedInRange.map((transaction) => transaction.id),
                  { groupId: group.id },
                )
                .then(() => {
                  setRangeStart("")
                  setRangeEnd("")
                })
            }}
          >
            Add {unassignedInRange.length || ""} transaction
            {unassignedInRange.length === 1 ? "" : "s"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Members</CardTitle>
          <CardDescription aria-live="polite">
            Showing {filteredMembers.length} of {members.length}{" "}
            {members.length === 1 ? "transaction" : "transactions"} · {summary?.sharedCount ?? 0}{" "}
            shared.
            {filteredMembers.length !== members.length && " (filtered)"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {filteredMembers.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <p className="font-medium">
                {members.length === 0 ? "No transactions in this group yet" : "No matching members"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {members.length === 0
                  ? "Use the date range above, or select rows on the Transactions page and choose this group."
                  : "Adjust the filters above to see more transactions."}
              </p>
            </div>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-left text-sm md:min-w-2xl">
                <thead className="border-b text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 md:p-3">Date</th>
                    <th className="p-2 md:p-3">Description</th>
                    <th className="hidden p-3 sm:table-cell">Category</th>
                    <th className="p-2 text-right md:p-3">Amount</th>
                    <th className="p-2 text-right md:p-3">Your share</th>
                    <th className="p-2 md:p-3">Shared</th>
                    <th className="p-2 md:p-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredMembers.map((member) => {
                    const rawShare = groupContributionMinor(member)
                    return (
                      <tr key={member.id}>
                        <td className="p-2 text-xs whitespace-nowrap md:p-3">{member.date}</td>
                        <th scope="row" className="p-2 font-medium md:p-3">
                          <Link
                            data-private-name
                            to="/transactions/$transactionId"
                            params={{ transactionId: member.id }}
                            className="underline-offset-4 hover:underline"
                          >
                            {member.description}
                          </Link>
                        </th>
                        <td className="hidden p-3 sm:table-cell">
                          {member.category ? (
                            <Link
                              to="/transactions"
                              search={{ category: member.category }}
                              className="text-primary underline-offset-4 hover:underline"
                            >
                              <CategoryName category={member.category} />
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">Uncategorized</span>
                          )}
                        </td>
                        <td className="p-2 text-right tabular-nums md:p-3">
                          {formatMoney(member.amountMinor)}
                        </td>
                        <td className="p-2 text-right font-medium tabular-nums md:p-3">
                          {formatMoney(rawShare)}
                        </td>
                        <td className="p-2 md:p-3">
                          <select
                            value={member.shared ? String(member.shareCount) : "off"}
                            aria-label={`Sharing for ${member.description}`}
                            onChange={(event) => {
                              const value = event.target.value
                              if (value === "off") {
                                void repositories.transactions.update(member.id, {
                                  shared: false,
                                })
                              } else {
                                const parsed = Number(value)
                                if (!Number.isInteger(parsed) || parsed < 2 || parsed > 10) return
                                void repositories.transactions.update(member.id, {
                                  shared: true,
                                  shareCount: parsed,
                                })
                              }
                            }}
                            className="h-8 w-28 rounded-lg border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <option value="off">Not shared</option>
                            <option value="2">Shared ÷2</option>
                            <option value="3">Shared ÷3</option>
                            <option value="4">Shared ÷4</option>
                            <option value="5">Shared ÷5</option>
                            <option value="6">Shared ÷6</option>
                            <option value="7">Shared ÷7</option>
                            <option value="8">Shared ÷8</option>
                            <option value="9">Shared ÷9</option>
                            <option value="10">Shared ÷10</option>
                          </select>
                        </td>
                        <td className="p-1 md:p-3">
                          <div className="flex justify-end">
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Remove ${member.description} from ${group.name}`}
                              onClick={() => {
                                void repositories.transactions.update(member.id, { groupId: null })
                              }}
                            >
                              <X className="size-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
