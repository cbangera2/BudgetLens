import { useParams } from "@tanstack/react-router"

import { GroupDetailPageContent } from "@/features/groups/group-detail-page"
import { usePrivacy } from "@/lib/money"

export function GroupDetailPage() {
  usePrivacy()
  const { groupId } = useParams({ from: "/groups/$groupId" })
  return <GroupDetailPageContent groupId={groupId} />
}
