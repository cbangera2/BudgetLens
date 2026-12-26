import { BudgetsPageContent } from "@/features/budgets/budgets-page"
import { usePrivacy } from "@/lib/money"

export function BudgetsPage() {
  usePrivacy()
  return <BudgetsPageContent />
}
