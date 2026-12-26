import { GroupsPageContent } from "@/features/groups/groups-page"
import { usePrivacy } from "@/lib/money"

export function GroupsPage() {
  usePrivacy()
  return <GroupsPageContent />
}
