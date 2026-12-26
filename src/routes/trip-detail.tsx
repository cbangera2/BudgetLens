import { useParams } from "@tanstack/react-router"

import { TripDetailPageContent } from "@/features/trips/trip-detail-page"
import { usePrivacy } from "@/lib/money"

export function TripDetailPage() {
  usePrivacy()
  const { tripId } = useParams({ from: "/trips/$tripId" })
  return <TripDetailPageContent tripId={tripId} />
}
