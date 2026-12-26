import { TransactionsPageContent } from "@/features/transactions/transactions-page"
import { usePrivacy } from "@/lib/money"

export function TransactionsPage() {
  usePrivacy()
  return <TransactionsPageContent />
}
