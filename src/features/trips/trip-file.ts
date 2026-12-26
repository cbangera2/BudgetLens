import { z } from "zod"

export const TRIP_FILE_FORMAT = "budgetlens-trips"

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const time = Date.parse(`${value}T00:00:00Z`)
    return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value)
  }, "not a real date")

const tripSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1),
    start: isoDate,
    end: isoDate,
    destinations: z.array(z.string()).default([]),
    notes: z.string().nullish(),
    status: z.enum(["taken", "planned"]),
  })
  .refine((trip) => trip.start <= trip.end, { message: "ends before it starts", path: ["end"] })

const fileSchema = z.object({
  format: z.literal(TRIP_FILE_FORMAT),
  version: z.literal(1),
  trips: z.array(tripSchema),
})

export type ImportedTrip = z.infer<typeof tripSchema>

export function parseTripFile(text: string): ImportedTrip[] {
  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error("This file is not valid JSON.")
  }
  const parsed = fileSchema.safeParse(payload)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(
      `Not a BudgetLens trips file (${issue?.path.join(".") || "root"}: ${issue?.message}).`,
    )
  }
  const ids = new Set(parsed.data.trips.map((trip) => trip.id))
  if (ids.size !== parsed.data.trips.length) throw new Error("Trip ids must be unique.")
  return parsed.data.trips
}
