import "fake-indexeddb/auto"
import { BudgetLensDatabase } from "@/db/database"
import { createRepositories } from "@/db/repositories"
import { clearAllData, createBackup, restoreBackup } from "@/features/settings/backup"

import { addToTrip, importTrips, listTrips, removeFromTrip } from "./store"

const imported = {
  id: "trip-1",
  name: "Sample",
  start: "2030-03-10",
  end: "2030-03-14",
  destinations: ["Lisbon"],
  status: "taken" as const,
}

describe("trip store", () => {
  it("re-imports by id, keeps overrides, and round-trips through backup", async () => {
    const db = new BudgetLensDatabase("trips-store-test")
    const repositories = createRepositories(db)
    const row = await repositories.transactions.add({
      date: "2030-03-11",
      description: "Corner Cafe",
      amountMinor: -500,
      category: null,
      transactionType: "debit",
      accountName: null,
      accountType: null,
      provider: null,
      labels: [],
      notes: null,
    })

    expect(await importTrips([imported], db)).toEqual({ added: 1, updated: 0 })
    await addToTrip("trip-1", row.id, db)
    await removeFromTrip("trip-1", row.id, db)
    expect(await importTrips([{ ...imported, name: "Renamed" }], db)).toEqual({
      added: 0,
      updated: 1,
    })
    const [trip] = await listTrips(db)
    expect(trip).toMatchObject({ name: "Renamed", trip: { removedIds: [row.id] } })
    expect((await db.transactions.get(row.id))?.groupId).toBeNull()

    const backup: unknown = JSON.parse(JSON.stringify(await createBackup(repositories)))
    await clearAllData(repositories)
    expect(await listTrips(db)).toEqual([])
    await restoreBackup(db, backup)
    expect(await listTrips(db)).toEqual([trip])
    const [restored] = await listTrips(db)
    await repositories.transactionGroups.remove("trip-1")
    await repositories.transactionGroups.put({ ...restored!, id: "trip-1" })
    expect((await listTrips(db))[0]?.id).toBe("trip-1")
    await db.delete()
  })
})
