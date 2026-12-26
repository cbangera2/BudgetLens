import type * as React from "react"

/**
 * Commit/cancel row that stays on screen while its (long) card is being reviewed.
 * Sits above the mobile tab bar below `lg`.
 */
export function ReviewActions({
  summary,
  children,
}: {
  summary?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="sticky bottom-[calc(3rem+env(safe-area-inset-bottom))] z-30 flex flex-wrap items-center gap-3 border-t bg-card py-3 lg:bottom-0">
      {children}
      {summary ? <p className="text-sm text-muted-foreground">{summary}</p> : null}
    </div>
  )
}
