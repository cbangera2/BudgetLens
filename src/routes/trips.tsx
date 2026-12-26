import { TripsPageContent } from "@/features/trips/trips-page"
import { usePrivacy } from "@/lib/money"

export function TripsPage() {
  usePrivacy()
  return <TripsPageContent />
}
