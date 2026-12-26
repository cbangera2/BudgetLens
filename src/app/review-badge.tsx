import { useLiveQuery } from "dexie-react-hooks"

import { repositories } from "@/db/repositories"
import { summarizeReviewQueues } from "@/features/review/summary"
import { onlyActiveTransactions } from "@/features/splits/splits"
import { useTransferFlags } from "@/features/transfers/store"

/** How many items are waiting on Review. */
export function ReviewBadge() {
  const transactions = useLiveQuery(
    async () => onlyActiveTransactions(await repositories.transactions.list()),
    [],
  )
  const { flags } = useTransferFlags()
  if (!transactions) return null
  const counts = summarizeReviewQueues({ transactions, transferFlags: flags, ruleCount: 0 })
  const total = counts.transfersQueue + counts.uncategorized
  if (total === 0) return null
  return (
    <span
      aria-hidden="true"
      className="ml-auto rounded-full bg-muted px-1.5 text-xs text-muted-foreground tabular-nums"
    >
      {total > 99 ? "99+" : total}
    </span>
  )
}
