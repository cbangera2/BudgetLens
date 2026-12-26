import { Navigate, useParams } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"

import { repositories } from "@/db/repositories"
import { GroupDetailPageContent } from "@/features/groups/group-detail-page"
import { usePrivacy } from "@/lib/money"

export function GroupDetailPage() {
  usePrivacy()
  const { groupId } = useParams({ from: "/groups/$groupId" })
  const isTrip = useLiveQuery(
    async () => Boolean((await repositories.transactionGroups.get(groupId))?.trip),
    [groupId],
  )
  if (isTrip) return <Navigate to="/trips/$tripId" params={{ tripId: groupId }} replace />
  return <GroupDetailPageContent groupId={groupId} />
}
