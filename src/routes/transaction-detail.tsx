import { useParams } from "@tanstack/react-router"

import { TransactionDetailPageContent } from "@/features/transactions/transaction-detail-page"
import { usePrivacy } from "@/lib/money"

export function TransactionDetailPage() {
  usePrivacy()
  const { transactionId } = useParams({ from: "/transactions/$transactionId" })
  return <TransactionDetailPageContent transactionId={transactionId} />
}
