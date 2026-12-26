import { ChevronRight } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/cn"

/** A closed-by-default section for detail that is useful but not the answer. */
export function Disclosure({
  title,
  children,
  className,
}: {
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <details className={cn("group rounded-xl border bg-card text-card-foreground", className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        {title}
      </summary>
      <div className="border-t p-4">{children}</div>
    </details>
  )
}
