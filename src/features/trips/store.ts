import { database, type BudgetLensDatabase } from "@/db/database"
import { GROUP_COLORS, type TransactionGroup, type TripStatus } from "@/domain/models"

import { isTrip, type Trip } from "./assign"
import type { ImportedTrip } from "./trip-file"

export async function listTrips(db: BudgetLensDatabase = database): Promise<Trip[]> {
  return (await db.transactionGroups.toArray()).filter(isTrip)
}

export interface TripInput {
  id?: string
  name: string
  start: string
  end: string
  destinations: string[]
  notes: string
  status: TripStatus
}

function toGroup(input: TripInput, existing: TransactionGroup | undefined): TransactionGroup {
  const now = new Date().toISOString()
  const id = input.id ?? globalThis.crypto.randomUUID()
  let color = 0
  for (let index = 0; index < id.length; index += 1) color += id.charCodeAt(index)
  return {
    id,
    name: input.name,
    description: existing?.description ?? null,
    color: existing?.color ?? GROUP_COLORS[color % GROUP_COLORS.length] ?? "violet",
    startDate: input.start,
    endDate: input.end,
    budgetMinor: existing?.budgetMinor ?? null,
    archived: existing?.archived ?? false,
    trip: {
      destinations: input.destinations.map((place) => place.trim()).filter(Boolean),
      notes: input.notes.trim(),
      status: input.status,
      removedIds: existing?.trip?.removedIds ?? [],
    },
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }
}

export async function saveTrip(input: TripInput, db: BudgetLensDatabase = database) {
  const existing = input.id ? await db.transactionGroups.get(input.id) : undefined
  const group = toGroup(input, existing)
  await db.transactionGroups.put(group)
  return group.id
}

/** Adds new trips and updates known ids, keeping the user's transaction choices. */
export async function importTrips(
  trips: readonly ImportedTrip[],
  db: BudgetLensDatabase = database,
) {
  return db.transaction("rw", db.transactionGroups, async () => {
    const existing = await db.transactionGroups.bulkGet(trips.map((trip) => trip.id))
    await db.transactionGroups.bulkPut(
      trips.map((trip, index) => toGroup({ ...trip, notes: trip.notes ?? "" }, existing[index])),
    )
    const updated = existing.filter(Boolean).length
    return { added: trips.length - updated, updated }
  })
}

async function setRemoved(
  db: BudgetLensDatabase,
  tripId: string,
  transactionId: string,
  removed: boolean,
) {
  const group = await db.transactionGroups.get(tripId)
  if (!group?.trip) return
  const ids = group.trip.removedIds.filter((id) => id !== transactionId)
  await db.transactionGroups.put({
    ...group,
    trip: { ...group.trip, removedIds: removed ? [...ids, transactionId] : ids },
  })
}

export async function addToTrip(
  tripId: string,
  transactionId: string,
  db: BudgetLensDatabase = database,
) {
  await db.transaction("rw", [db.transactionGroups, db.transactions], async () => {
    await setRemoved(db, tripId, transactionId, false)
    await db.transactions.update(transactionId, {
      groupId: tripId,
      updatedAt: new Date().toISOString(),
    })
  })
}

export async function removeFromTrip(
  tripId: string,
  transactionId: string,
  db: BudgetLensDatabase = database,
) {
  await db.transaction("rw", [db.transactionGroups, db.transactions], async () => {
    await setRemoved(db, tripId, transactionId, true)
    const row = await db.transactions.get(transactionId)
    if (row?.groupId === tripId) {
      await db.transactions.update(transactionId, {
        groupId: null,
        updatedAt: new Date().toISOString(),
      })
    }
  })
}
