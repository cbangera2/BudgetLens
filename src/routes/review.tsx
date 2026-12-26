import { ReviewPageContent } from "@/features/review/review-page"
import { usePrivacy } from "@/lib/money"

export function ReviewPage() {
  usePrivacy()
  return <ReviewPageContent />
}
