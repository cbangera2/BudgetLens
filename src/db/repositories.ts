import { database, type BudgetLensDatabase } from "@/db/database"
import type {
  BudgetGoal,
  Transaction,
  TransactionDraft,
  TransactionFilters,
  TransactionGroup,
  TransactionGroupFilters,
  SnapshotDateFilters,
  WealthAccountSnapshot,
  WealthBreakdownSnapshot,
  WealthFilters,
  WealthSnapshot,
} from "@/domain/models"
import { DEFAULT_SHARE_COUNT } from "@/domain/models"
import { withPaybacks } from "@/domain/paybacks"
import type { BudgetLensRepositories, TransactionGroupInput } from "@/domain/repositories"

function identifier(): string {
  return globalThis.crypto.randomUUID()
}

async function digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value)
  const result = await globalThis.crypto.subtle.digest("SHA-256", bytes)
  return [...new Uint8Array(result)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
}

function includes(value: string | null, choices: string[] | undefined): boolean {
  return !choices?.length || (value !== null && choices.includes(value))
}

function withinSnapshotDates(snapshot: { date: string }, filters: SnapshotDateFilters): boolean {
  if (filters.startDate && snapshot.date < filters.startDate) return false
  if (filters.endDate && snapshot.date > filters.endDate) return false
  return true
}

function matchesTransaction(transaction: Transaction, filters: TransactionFilters): boolean {
  if (filters.startDate && transaction.date < filters.startDate) return false
  if (filters.endDate && transaction.date > filters.endDate) return false
  if (!includes(transaction.category, filters.categories)) return false
  if (!includes(transaction.description, filters.descriptions)) return false
  if (!includes(transaction.transactionType, filters.transactionTypes)) return false
  if (!includes(transaction.accountName, filters.accountNames)) return false

  const search = filters.search?.trim().toLocaleLowerCase()
  if (!search) return true

  return [
    transaction.description,
    transaction.category,
    transaction.transactionType,
    transaction.accountName,
    transaction.accountType,
    transaction.provider,
    transaction.notes,
    ...transaction.labels,
  ].some((value) => value?.toLocaleLowerCase().includes(search))
}

function transactionFingerprint(draft: TransactionDraft): Promise<string> {
  return digest(
    JSON.stringify([
      draft.date,
      draft.description,
      draft.amountMinor,
      draft.category,
      draft.transactionType,
      draft.accountName,
      draft.accountType,
      draft.provider,
      draft.labels,
      draft.notes,
    ]),
  )
}

function normalizeGroupFields(
  draft: Pick<TransactionDraft, "groupId" | "shared" | "shareCount">,
): Pick<Transaction, "groupId" | "shared" | "shareCount"> {
  return {
    groupId: draft.groupId ?? null,
    shared: draft.shared ?? false,
    shareCount: draft.shareCount ?? DEFAULT_SHARE_COUNT,
  }
}

/**
 * Merge partial changes onto an existing transaction. Nullable fields use `in`
 * checks so an explicit null clears them; `??` would silently keep the old value.
 */
function mergeTransactionChanges(
  existing: Transaction,
  changes: Partial<TransactionDraft>,
): TransactionDraft {
  const merged: TransactionDraft = {
    date: changes.date ?? existing.date,
    description: changes.description ?? existing.description,
    amountMinor: changes.amountMinor ?? existing.amountMinor,
    category: "category" in changes ? (changes.category ?? null) : existing.category,
    transactionType:
      "transactionType" in changes ? (changes.transactionType ?? null) : existing.transactionType,
    accountName: "accountName" in changes ? (changes.accountName ?? null) : existing.accountName,
    accountType: "accountType" in changes ? (changes.accountType ?? null) : existing.accountType,
    provider: "provider" in changes ? (changes.provider ?? null) : existing.provider,
    labels: changes.labels ?? existing.labels,
    notes: "notes" in changes ? (changes.notes ?? null) : existing.notes,
    ...("excluded" in changes ? { excluded: Boolean(changes.excluded) } : {}),
    ...("reimbursementId" in changes ? { reimbursementId: changes.reimbursementId ?? null } : {}),
    ...("paybackForId" in changes ? { paybackForId: changes.paybackForId ?? null } : {}),
    ...normalizeGroupFields({
      groupId: "groupId" in changes ? (changes.groupId ?? null) : existing.groupId,
      shared: "shared" in changes ? (changes.shared ?? false) : existing.shared,
      shareCount:
        "shareCount" in changes ? (changes.shareCount ?? DEFAULT_SHARE_COUNT) : existing.shareCount,
    }),
  }
  return merged
}

export function createRepositories(db: BudgetLensDatabase): BudgetLensRepositories {
  return {
    transactions: {
      async list(filters = {}) {
        // Before filtering: a payback may fall outside the dates asked for.
        const rows = withPaybacks(await db.transactions.toArray())
        return rows
          .filter((transaction) => matchesTransaction(transaction, filters))
          .toSorted((left, right) => right.date.localeCompare(left.date))
      },
      async listStored() {
        return db.transactions.toArray()
      },
      async get(id) {
        return withPaybacks(await db.transactions.toArray()).find((row) => row.id === id)
      },
      async add(draft) {
        const timestamp = new Date().toISOString()
        const transaction: Transaction = {
          ...draft,
          ...normalizeGroupFields(draft),
          id: identifier(),
          importBatchId: "manual",
          fingerprint: await transactionFingerprint(draft),
          createdAt: timestamp,
          updatedAt: timestamp,
        }
        await db.transactions.add(transaction)
        return transaction
      },
      async update(id, changes) {
        const existing = await db.transactions.get(id)
        if (!existing) throw new Error("Transaction not found.")

        const draft = mergeTransactionChanges(existing, changes)
        const updated: Transaction = {
          ...existing,
          ...draft,
          // The imported identity survives edits and splits, so the same export
          // can be imported again without adding the original a second time.
          fingerprint: existing.fingerprint,
          updatedAt: new Date().toISOString(),
        }
        // Counting one side of a reimbursement again breaks the pair.
        const link = existing.reimbursementId
        if (changes.excluded === false && link) {
          updated.reimbursementId = null
          await db.transactions
            .filter((row) => row.reimbursementId === link && row.id !== id)
            .modify({ excluded: false, reimbursementId: null, updatedAt: updated.updatedAt })
        }
        await db.transactions.put(updated)
        return updated
      },
      async updateMany(ids, changes) {
        // Sequential updates preserve deterministic updatedAt ordering.
        for (const id of ids) {
          // oxlint-disable-next-line no-await-in-loop -- Same-row ordering matters.
          await this.update(id, changes)
        }
      },
      async remove(id) {
        await db.transactions.delete(id)
      },
      async removeMany(ids) {
        await db.transactions.bulkDelete([...ids])
      },
      async restore(rows) {
        // Undo keeps the original ids so receipts, flags and import links survive.
        await db.transactions.bulkPut([...rows])
      },
      async clear() {
        await db.transactions.clear()
      },
    },
    wealth: {
      async list(filters: WealthFilters = {}) {
        const rows = await db.wealth.toArray()
        return rows
          .filter((snapshot: WealthSnapshot) => {
            if (filters.startDate && snapshot.date < filters.startDate) return false
            if (filters.endDate && snapshot.date > filters.endDate) return false
            return !filters.series?.length || filters.series.includes(snapshot.series)
          })
          .toSorted((left, right) => left.date.localeCompare(right.date))
      },
      async clear() {
        await db.wealth.clear()
      },
    },
    wealthBreakdown: {
      async list(filters = {}) {
        return (await db.wealthBreakdown.toArray())
          .filter((snapshot: WealthBreakdownSnapshot) => withinSnapshotDates(snapshot, filters))
          .toSorted((left, right) =>
            left.date === right.date
              ? left.segment.localeCompare(right.segment)
              : left.date.localeCompare(right.date),
          )
      },
      async clear() {
        await db.wealthBreakdown.clear()
      },
    },
    wealthAccounts: {
      async list(filters = {}) {
        return (await db.wealthAccounts.toArray())
          .filter((snapshot: WealthAccountSnapshot) => withinSnapshotDates(snapshot, filters))
          .toSorted((left, right) =>
            left.date === right.date
              ? left.sourceLabel.localeCompare(right.sourceLabel)
              : left.date.localeCompare(right.date),
          )
      },
      async clear() {
        await db.wealthAccounts.clear()
      },
    },
    imports: {
      async list() {
        return (await db.imports.toArray()).toSorted((left, right) =>
          right.importedAt.localeCompare(left.importedAt),
        )
      },
      async clear() {
        await db.imports.clear()
      },
    },
    budgets: {
      async list() {
        return db.budgets.orderBy("category").toArray()
      },
      async put(goal: BudgetGoal) {
        await db.budgets.put(goal)
        return goal
      },
      async remove(id) {
        await db.budgets.delete(id)
      },
      async clear() {
        await db.budgets.clear()
      },
    },
    transactionGroups: {
      async list(filters: TransactionGroupFilters = {}) {
        const groups = await db.transactionGroups.toArray()
        return groups
          .filter((group) => filters.includeArchived || !group.archived)
          .toSorted((left, right) =>
            left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
          )
      },
      async get(id) {
        return db.transactionGroups.get(id)
      },
      async put(input: TransactionGroupInput) {
        const timestamp = new Date().toISOString()
        const existing = input.id ? await db.transactionGroups.get(input.id) : undefined
        const group: TransactionGroup = {
          // A trip keeps its id through delete and undo, so re-importing still matches it.
          id: existing?.id ?? (input.trip ? input.id : undefined) ?? identifier(),
          name: input.name,
          description:
            "description" in input ? (input.description ?? null) : (existing?.description ?? null),
          color: input.color ?? existing?.color ?? "violet",
          startDate:
            "startDate" in input ? (input.startDate ?? null) : (existing?.startDate ?? null),
          endDate: "endDate" in input ? (input.endDate ?? null) : (existing?.endDate ?? null),
          budgetMinor:
            "budgetMinor" in input ? (input.budgetMinor ?? null) : (existing?.budgetMinor ?? null),
          archived: input.archived ?? existing?.archived ?? false,
          ...((input.trip ?? existing?.trip) ? { trip: input.trip ?? existing?.trip } : {}),
          createdAt: existing?.createdAt ?? timestamp,
          updatedAt: timestamp,
        }
        await db.transactionGroups.put(group)
        return group
      },
      async remove(id) {
        // Deleting a group keeps its transactions; they just leave the group.
        await db.transaction("rw", [db.transactionGroups, db.transactions], async () => {
          const members = await db.transactions.where("groupId").equals(id).toArray()
          const now = new Date().toISOString()
          await Promise.all(
            members.map((member) =>
              db.transactions.put({ ...member, groupId: null, updatedAt: now }),
            ),
          )
          await db.transactionGroups.delete(id)
        })
      },
      async members(id) {
        const rows = withPaybacks(await db.transactions.toArray())
        return rows
          .filter((row) => row.groupId === id)
          .toSorted((left, right) => right.date.localeCompare(left.date))
      },
      async clear() {
        await db.transactionGroups.clear()
      },
    },
  }
}

export const repositories: BudgetLensRepositories = createRepositories(database)
