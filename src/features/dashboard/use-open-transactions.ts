import { useRouter } from "@tanstack/react-router"

import {
  defaultTransactionFilters,
  serializeTransactionFilters,
  type TransactionViewFilters,
} from "@/features/transactions/filtering"
import { withBase } from "@/features/transactions/links"

/** Open Transactions with multi-value filters, which `<Link search>` cannot express. */
export function useOpenTransactions() {
  const router = useRouter()
  return (filters: Partial<TransactionViewFilters>) => {
    const query = serializeTransactionFilters({ ...defaultTransactionFilters, ...filters })
    router.history.push(withBase(`/transactions${query ? `?${query}` : ""}`))
  }
}
