/**
 * Works out which trip each transaction belongs to. Suggestions are computed on
 * the fly; only the user's overrides are stored: an added transaction carries
 * the trip's id as its `groupId`, a removed one is listed on the trip.
 */
import {
  effectiveTransactionAmountMinor,
  type Transaction,
  type TransactionGroup,
  type TripDetails,
} from "@/domain/models"
import { cashFlowKind, spendingAmountMinor } from "@/domain/spending"
import { normalizeTransactionAmountMinor } from "@/domain/transaction-amount"
import { isSupersededSplitParent } from "@/features/splits/splits"
import { detectSubscriptions, normalizeMerchant } from "@/features/subscriptions/detect"

import {
  merchantState,
  mentionsCity,
  normalizeText,
  parseDestination,
  type Destination,
} from "./locations"

export const PREBOOK_DAYS = 120
/** Card posting lag after a trip ends. */
const TRAILING_DAYS = 2
/** Smaller travel charges ahead of a trip are tips or snacks, not bookings. */
const MIN_BOOKING_MINOR = 3000
/** Beyond this many nights, everyday living costs stop counting by default. */
export const EXTENDED_NIGHTS = 21
export const LONG_STAY_NIGHTS = 45
const HOME_MIN_SAMPLES = 10

export type Trip = TransactionGroup & { trip: TripDetails; startDate: string; endDate: string }

export function isTrip(group: TransactionGroup): group is Trip {
  return Boolean(group.trip && group.startDate && group.endDate)
}

export type AssignmentReason = "added" | "during" | "booking" | "refund"

export interface Assignment {
  transaction: Transaction
  tripId: string
  reason: AssignmentReason
  /** Positive is money spent; refunds are negative. 0 when not counted. */
  costMinor: number
  /** Work paid this back: shown on the trip but never part of its cost. */
  reimbursedMinor: number
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export function tripNights(trip: Pick<Trip, "startDate" | "endDate">): number {
  return Math.max(0, daysBetween(trip.startDate, trip.endDate))
}

const BOOKING_PATTERN =
  /\b(flt|htl|airlines?|air lines|airways|delta air|southwest|jetblue|ryanair|hotels?|hostel|inn|suites|hilton|marriott|hyatt|sheraton|westin|doubletree|airbnb|vrbo|booking com|expedia|agoda|priceline|amtrak|eurostar|trainline|flixbus|greyhound|rail|hertz|avis|enterprise rent|car rental|turo)\b/
const TRAVEL_CATEGORY = /travel|vacation|flight|hotel|lodging/i
const FOOD_CATEGORY = /food|dining|restaurant|grocer|coffee/i
const RECURRING_CATEGORY =
  /bills|utilit|mortgage|rent$|& rent|insurance|tax|education|tuition|fees|loan|subscri|p2p|cash & checks|business/i
const RECURRING_MERCHANT =
  /\b(autopay|directpay|auto pay|insurance|geico|loan|monthly|membership)\b/
const ONLINE_MERCHANT = /\b(amazon|amzn|apple com bill|paypal|ebay|google)\b/
/** What still counts on a three-to-six week trip without a local merchant match. */
const EXTENDED_CATEGORY = /travel|vacation|food|dining|restaurant|transit|rideshare|entertain/i
const JOURNEY_CATEGORY = /travel|vacation|food|dining|transit|rideshare|auto/i
const LONG_STAY_CATEGORY = /travel|vacation|entertain/i

function isReimbursed(transaction: Transaction): boolean {
  return (
    Boolean(transaction.reimbursementId) || /reimburs/i.test(transaction.category?.trim() ?? "")
  )
}

function signedShare(transaction: Transaction): number {
  // Linked paybacks say exactly what was yours, so they replace an even split.
  if (transaction.paidBackMinor) return -spendingAmountMinor(transaction)
  return effectiveTransactionAmountMinor(
    normalizeTransactionAmountMinor(transaction.amountMinor, transaction.transactionType),
    transaction.shared,
    transaction.shareCount,
  )
}

function amounts(transaction: Transaction): { costMinor: number; reimbursedMinor: number } {
  const signed = signedShare(transaction)
  if (isReimbursed(transaction)) return { costMinor: 0, reimbursedMinor: Math.max(0, -signed) }
  const kind = cashFlowKind(transaction)
  const counted = kind === "expense" || kind === "income"
  return { costMinor: counted ? -signed || 0 : 0, reimbursedMinor: 0 }
}

/** Merchants that bill on a schedule at a steady price: rent, phone, software. */
function recurringMerchants(transactions: readonly Transaction[]): Set<string> {
  const keys = new Set<string>()
  for (const subscription of detectSubscriptions(transactions).subscriptions) {
    if (subscription.medianIntervalDays < 13) continue
    const own = transactions.filter(
      (row) => normalizeMerchant(row.description) === subscription.key,
    )
    const steady = own.filter(
      (row) =>
        Math.abs(Math.abs(row.amountMinor) - subscription.medianAmountMinor) <=
        subscription.medianAmountMinor * 0.1,
    )
    if (steady.length >= own.length * 0.7) keys.add(subscription.key)
  }
  return keys
}

/** The state most merchants are in; charges there during a trip elsewhere are not the trip. */
function homeState(transactions: readonly Transaction[]): string | null {
  const counts = new Map<string, number>()
  for (const transaction of transactions) {
    const state = merchantState(transaction.description)
    if (state) counts.set(state, (counts.get(state) ?? 0) + 1)
  }
  const [top] = [...counts].toSorted((left, right) => right[1] - left[1])
  return top && top[1] >= HOME_MIN_SAMPLES ? top[0] : null
}

interface Candidate {
  trip: Trip
  destinations: Destination[]
  nights: number
}

export function assignTransactions(
  transactions: readonly Transaction[],
  trips: readonly Trip[],
): Map<string, Assignment> {
  const result = new Map<string, Assignment>()
  if (!trips.length) return result
  const rows = transactions.filter((row) => !isSupersededSplitParent(row))
  const recurring = recurringMerchants(rows)
  const home = homeState(rows)
  const candidates: Candidate[] = trips.map((trip) => ({
    trip,
    destinations: trip.trip.destinations.map(parseDestination),
    nights: tripNights(trip),
  }))
  const byId = new Map(candidates.map((candidate) => [candidate.trip.id, candidate]))

  for (const transaction of rows) {
    const assign = (tripId: string, reason: AssignmentReason) =>
      result.set(transaction.id, { transaction, tripId, reason, ...amounts(transaction) })

    if (transaction.groupId && byId.has(transaction.groupId)) {
      assign(transaction.groupId, "added")
      continue
    }

    const reimbursed = isReimbursed(transaction)
    const signed = signedShare(transaction)
    const category = transaction.category ?? ""
    const text = normalizeText(transaction.description)
    const travelCategory = TRAVEL_CATEGORY.test(category)
    const travel = travelCategory || (!FOOD_CATEGORY.test(category) && BOOKING_PATTERN.test(text))
    const kind = cashFlowKind(transaction)
    const refund = !reimbursed && signed > 0 && travelCategory && kind === "income"
    if (!refund) {
      if (signed >= 0) continue
      if (!reimbursed && kind !== "expense") continue
    }
    if (
      !travel &&
      !reimbursed &&
      (RECURRING_CATEGORY.test(category) ||
        RECURRING_MERCHANT.test(text) ||
        recurring.has(normalizeMerchant(transaction.description)))
    )
      continue

    const state = merchantState(transaction.description)
    const open = candidates.filter(
      (candidate) => !candidate.trip.trip.removedIds.includes(transaction.id),
    )
    const namesCity = (candidate: Candidate) =>
      mentionsCity(transaction.description, candidate.destinations)
    const inState = (candidate: Candidate) =>
      state !== null && candidate.destinations.some((place) => place.state === state)

    const covers = (candidate: Candidate) => {
      const { startDate, endDate } = candidate.trip
      if (transaction.date < startDate || transaction.date > endDate) return false
      if (travel || namesCity(candidate) || inState(candidate)) return true
      if (ONLINE_MERCHANT.test(text)) return false
      // At home while away: only getting to and from the trip can belong to it.
      if (home !== null && state === home) {
        const travelDay = transaction.date === startDate || transaction.date === endDate
        if (!travelDay || !JOURNEY_CATEGORY.test(category)) return false
      }
      if (candidate.nights > LONG_STAY_NIGHTS) return LONG_STAY_CATEGORY.test(category)
      if (candidate.nights > EXTENDED_NIGHTS) return EXTENDED_CATEGORY.test(category)
      return true
    }
    // Location first, then the shorter trip (a weekend inside a long stay), then the earlier.
    const rank = (left: Candidate, right: Candidate) =>
      Number(namesCity(right) || inState(right)) - Number(namesCity(left) || inState(left)) ||
      // A booking on a changeover day is for the trip about to start.
      (travel
        ? Number(right.trip.startDate === transaction.date) -
          Number(left.trip.startDate === transaction.date)
        : 0) ||
      left.nights - right.nights ||
      left.trip.startDate.localeCompare(right.trip.startDate)

    const during = open.filter(covers).toSorted(rank)[0]
    const bookable = travel && Math.abs(signed) >= MIN_BOOKING_MINOR
    const upcoming = bookable
      ? open
          .filter((candidate) => {
            const lead = daysBetween(transaction.date, candidate.trip.startDate)
            return lead > 0 && lead <= PREBOOK_DAYS
          })
          .toSorted(
            (left, right) =>
              Number(namesCity(right)) - Number(namesCity(left)) ||
              left.trip.startDate.localeCompare(right.trip.startDate),
          )
      : []

    const next = upcoming[0]
    const reason = refund ? "refund" : "during"
    // During a long stay, a booking is usually for a shorter trip coming up.
    if (during && !(next && during.nights > LONG_STAY_NIGHTS && !namesCity(during))) {
      assign(during.trip.id, reason)
    } else if (next) {
      assign(next.trip.id, refund ? "refund" : "booking")
    } else if (travel) {
      const [recent] = open
        .filter((candidate) => {
          const lag = daysBetween(candidate.trip.endDate, transaction.date)
          return lag > 0 && lag <= TRAILING_DAYS
        })
        .toSorted(rank)
      if (recent) assign(recent.trip.id, reason)
    }
  }
  return result
}
