import { TaxSummaryPageContent } from "@/features/tax-summary/tax-summary-page"
import { usePrivacy } from "@/lib/money"

export function TaxSummaryPage() {
  usePrivacy()
  return <TaxSummaryPageContent />
}
